import type {
  ModelTier,
  SubAgentRun,
  ToolName,
  WireMessage,
} from "../types";
import type { DiffLine } from "../diff";
import { SYSTEM_PROMPT, runTool, type ToolContext } from "./tools";
import { streamCompletion } from "./stream";
import { runSubAgent, type SubAgentBrief } from "./subagent";

/**
 * Generous, because one prompt is expected to produce a whole app: scaffold,
 * install, write a dozen files, start a server, then fix whatever broke.
 * The real runaway guard is repeat detection below, not this ceiling.
 */
const MAX_STEPS = 60;

/** How many identical calls before we intervene. */
const REPEAT_LIMIT = 3;

export interface AgentEvents {
  onText: (chunk: string) => void;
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
  /** A delegated batch started, or any worker's state changed. */
  onSubAgents: (batchId: string, runs: SubAgentRun[]) => void;
  onStep: () => void;
}

export interface AgentRunOptions {
  tier: ModelTier;
  history: WireMessage[];
  ctx: ToolContext;
  events: AgentEvents;
}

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

  // Fingerprint -> count, to catch a model stuck re-running one call.
  const seen = new Map<string, number>();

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

      // A silent turn is a stalled model, not a finished one.
      if (!text.trim()) {
        messages.push({
          role: "user",
          content:
            "You returned nothing. If the app is finished, say so in one or " +
            "two sentences. Otherwise continue with the next concrete step.",
        });
        continue;
      }
      break;
    }

    messages.push({ role: "assistant", content: text, tool_calls: toolCalls });

    for (const call of toolCalls) {
      ctx.signal.throwIfAborted();

      const name = call.function.name as ToolName;
      let args: Record<string, unknown> = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content:
            `ERROR: arguments were not valid JSON: ${call.function.arguments}. ` +
            "Re-send this call with valid JSON.",
        });
        continue;
      }

      // Identical call, three times over: the model is looping, so say so
      // rather than letting it burn the step budget.
      const fingerprint = `${name}:${JSON.stringify(args)}`;
      const count = (seen.get(fingerprint) ?? 0) + 1;
      seen.set(fingerprint, count);
      if (count > REPEAT_LIMIT) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content:
            `ERROR: you have already made this exact call ${count - 1} times ` +
            "and the result will not change. Read the earlier output, then do " +
            "something different.",
        });
        continue;
      }

      if (name === "delegate") {
        const result = await handleDelegate(args, tier, ctx, events);
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: result,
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

  return messages.slice(1);
}

/**
 * Runs a batch of sub-agents concurrently and reports back as one tool result.
 *
 * Concurrency is safe on the command side because the Pod serialises exec();
 * file collisions are prevented by briefing, not by locking, so the schema
 * tells the planner to hand each worker its own files.
 */
async function handleDelegate(
  args: Record<string, unknown>,
  tier: ModelTier,
  ctx: ToolContext,
  events: AgentEvents,
): Promise<string> {
  const rawTasks = Array.isArray(args.tasks) ? args.tasks : [];
  const context = String(args.context ?? "");

  const briefs: SubAgentBrief[] = rawTasks
    .slice(0, 4) // more than four workers on one small project just collide
    .map((task, i) => {
      const t = task as { title?: unknown; brief?: unknown };
      return {
        id: `sub_${Date.now().toString(36)}_${i}`,
        title: String(t.title ?? `Task ${i + 1}`),
        brief: String(t.brief ?? ""),
      };
    })
    .filter((b) => b.brief);

  if (briefs.length === 0) {
    return "ERROR: delegate needs a `tasks` array of { title, brief } objects.";
  }

  const batchId = `batch_${Date.now().toString(36)}`;
  const runs = new Map<string, SubAgentRun>(
    briefs.map((b) => [
      b.id,
      { id: b.id, title: b.title, status: "running", activity: "Starting…", steps: 0 },
    ]),
  );
  const publish = () => events.onSubAgents(batchId, [...runs.values()]);
  publish();

  const patch = (id: string, next: Partial<SubAgentRun>) => {
    const current = runs.get(id);
    if (!current) return;
    runs.set(id, { ...current, ...next });
    publish();
  };

  const results = await Promise.all(
    briefs.map(async (brief) => {
      const result = await runSubAgent(brief, tier, ctx, {
        onActivity: (id, activity) => patch(id, { activity }),
        onStep: (id) =>
          patch(id, { steps: (runs.get(id)?.steps ?? 0) + 1 }),
      }, context);

      patch(brief.id, {
        status: result.ok ? "ok" : "error",
        activity: result.ok ? "Done" : "Failed",
        summary: result.summary,
      });
      return result;
    }),
  );

  ctx.onFilesChanged();

  const failed = results.filter((r) => !r.ok);
  return [
    `${results.length} sub-agents finished, ${failed.length} failed.`,
    "",
    ...results.map((r) => `- [${r.ok ? "ok" : "FAILED"}] ${r.title}: ${r.summary}`),
    "",
    failed.length
      ? "Fix the failed parts yourself, then start the dev server."
      : "All parts are written. Start the dev server and confirm it serves.",
  ].join("\n");
}
