import type { ModelTier, ToolName, WireMessage, WireToolCall } from "../types";
import type { DiffLine } from "../diff";
import { SYSTEM_PROMPT, TOOL_SCHEMAS, runTool, type ToolContext } from "./tools";

/** Stops a confused model from looping forever on the user's dime. */
const MAX_STEPS = 24;

export interface AgentEvents {
  /** A chunk of assistant prose. */
  onText: (chunk: string) => void;
  /** A tool call started; returns an id used to settle it later. */
  onToolStart: (call: {
    id: string;
    name: ToolName;
    args: Record<string, unknown>;
  }) => void;
  onToolEnd: (
    id: string,
    outcome: {
      result: string;
      subject: string;
      added?: number;
      removed?: number;
      diff?: DiffLine[];
      isError?: boolean;
    },
  ) => void;
  /** Between steps, so the UI can start a fresh bubble. */
  onStep: () => void;
}

export interface AgentRunOptions {
  tier: ModelTier;
  history: WireMessage[];
  ctx: ToolContext;
  events: AgentEvents;
}

/**
 * Drives one user turn to completion: call the model, run whatever tools it
 * asks for, feed the results back, repeat until it answers in plain prose.
 * Returns the updated history so the caller can persist it.
 */
export async function runAgent({
  tier,
  history,
  ctx,
  events,
}: AgentRunOptions): Promise<WireMessage[]> {
  const messages: WireMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...history,
  ];

  for (let step = 0; step < MAX_STEPS; step++) {
    ctx.signal.throwIfAborted();

    const { text, toolCalls } = await streamCompletion({
      tier,
      messages,
      signal: ctx.signal,
      onText: events.onText,
    });

    // No tools requested — the model is done talking.
    if (toolCalls.length === 0) {
      messages.push({ role: "assistant", content: text });
      break;
    }

    messages.push({
      role: "assistant",
      content: text,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      ctx.signal.throwIfAborted();

      const name = call.function.name as ToolName;
      let args: Record<string, unknown> = {};
      try {
        args = call.function.arguments
          ? JSON.parse(call.function.arguments)
          : {};
      } catch {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: `ERROR: arguments were not valid JSON: ${call.function.arguments}`,
        });
        continue;
      }

      events.onToolStart({ id: call.id, name, args });

      let outcome;
      try {
        outcome = await runTool(name, args, ctx);
      } catch (err) {
        outcome = {
          subject: name,
          result: `ERROR: ${(err as Error).message}`,
          isError: true,
        };
      }

      events.onToolEnd(call.id, outcome);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: outcome.result,
      });
    }

    events.onStep();
  }

  // Hand back everything except the system prompt we prepended.
  return messages.slice(1);
}

/* ------------------------------------------------------------------ *
 * SSE streaming
 * ------------------------------------------------------------------ */

interface StreamResult {
  text: string;
  toolCalls: WireToolCall[];
}

async function streamCompletion(opts: {
  tier: ModelTier;
  messages: WireMessage[];
  signal: AbortSignal;
  onText: (chunk: string) => void;
}): Promise<StreamResult> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      tier: opts.tier,
      messages: opts.messages,
      tools: TOOL_SCHEMAS,
    }),
  });

  if (!response.ok || !response.body) {
    const detail = await response.json().catch(() => null);
    const message =
      (detail as { error?: string } | null)?.error ??
      `Model request failed (${response.status}).`;
    throw new Error(message);
  }

  let text = "";
  // Keyed by the delta index the provider assigns, since fragments of
  // different calls interleave across chunks.
  const partials = new Map<number, WireToolCall>();

  await readSSE(response.body, opts.signal, (payload) => {
    const delta = payload?.choices?.[0]?.delta;
    if (!delta) return;

    if (typeof delta.content === "string" && delta.content) {
      text += delta.content;
      opts.onText(delta.content);
    }

    for (const fragment of delta.tool_calls ?? []) {
      const index = fragment.index ?? 0;
      let call = partials.get(index);
      if (!call) {
        call = {
          id: fragment.id || `call_${index}_${Date.now()}`,
          type: "function",
          function: { name: "", arguments: "" },
        };
        partials.set(index, call);
      }
      if (fragment.id) call.id = fragment.id;
      if (fragment.function?.name) call.function.name = fragment.function.name;
      if (fragment.function?.arguments) {
        call.function.arguments += fragment.function.arguments;
      }
    }
  });

  return {
    text,
    toolCalls: [...partials.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => call)
      .filter((c) => c.function.name),
  };
}

interface SSEDelta {
  content?: string;
  tool_calls?: {
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }[];
}

interface SSEPayload {
  choices?: { delta?: SSEDelta }[];
}

/** Minimal `text/event-stream` reader: splits on blank lines, parses `data:`. */
async function readSSE(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onPayload: (payload: SSEPayload) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const abort = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", abort, { once: true });

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Events are separated by a blank line; keep the trailing partial.
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";

      for (const event of events) {
        for (const line of event.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            onPayload(JSON.parse(data));
          } catch {
            // A provider occasionally emits a keep-alive or a partial line.
            // Dropping it is better than aborting the stream.
          }
        }
      }
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}
