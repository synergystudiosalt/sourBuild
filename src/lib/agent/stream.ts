import type { ModelTier, WireMessage, WireToolCall } from "../types";
import { TOOL_SCHEMAS } from "./tools";
import { getProviderKeys } from "../settings";

/**
 * One streamed model call against /api/chat.
 *
 * Shared by the coordinator loop and by sub-agents, which is why it lives
 * apart from either.
 */

export interface StreamResult {
  text: string;
  toolCalls: WireToolCall[];
}

export async function streamCompletion(opts: {
  tier: ModelTier;
  messages: WireMessage[];
  signal: AbortSignal;
  onText: (chunk: string) => void;
  /** Defaults to the full toolset; sub-agents pass a narrowed list. */
  tools?: unknown[];
}): Promise<StreamResult> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      tier: opts.tier,
      messages: opts.messages,
      tools: opts.tools ?? TOOL_SCHEMAS,
      // Personal keys are tried ahead of the deployment's pool.
      userKeys: getProviderKeys(),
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
