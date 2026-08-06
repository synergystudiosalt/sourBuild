import type { ModelTier, ToolName, WireMessage, WireToolCall } from "../types";
import { runTool, type ToolContext } from "./tools";
import { streamCompletion } from "./stream";

/**
 * A delegated worker: its own tool loop, over the same sandbox.
 *
 * Sub-agents exist because one model turn can only hold so much in its head.
 * Splitting "build the game" into "world generation", "player controls" and
 * "HUD" gives each worker a small brief and a small context, which raises the
 * hit rate on the weak free-tier models this runs on.
 *
 * They share one filesystem, which is safe by construction rather than by
 * convention: the Pod serialises every exec() through a single queue, so
 * commands can't interleave. File writes are still last-writer-wins, so the
 * planner is instructed to give each worker disjoint files.
 */

/** Lower than the parent's: a worker with a narrow brief shouldn't need many. */
const MAX_SUBAGENT_STEPS = 20;

/** Sub-agents can't delegate — that's what stops the recursion. */
const FORBIDDEN: ToolName[] = [];

export interface SubAgentBrief {
  id: string;
  title: string;
  brief: string;
}

export interface SubAgentProgress {
  onActivity: (id: string, activity: string) => void;
  onStep: (id: string) => void;
}

export interface SubAgentResult {
  id: string;
  title: string;
  ok: boolean;
  summary: string;
}

export async function runSubAgent(
  brief: SubAgentBrief,
  tier: ModelTier,
  ctx: ToolContext,
  progress: SubAgentProgress,
  /** Shared context so workers don't contradict each other. */
  sharedContext: string,
): Promise<SubAgentResult> {
  const messages: WireMessage[] = [
    { role: "system", content: subAgentPrompt(brief, sharedContext) },
    { role: "user", content: brief.brief },
  ];

  let lastText = "";

  for (let step = 0; step < MAX_SUBAGENT_STEPS; step++) {
    if (ctx.signal.aborted) {
      return { id: brief.id, title: brief.title, ok: false, summary: "Cancelled." };
    }

    let result: { text: string; toolCalls: WireToolCall[] };
    try {
      result = await streamCompletion({
        tier,
        messages,
        signal: ctx.signal,
        // A worker's prose is progress, not conversation — it never reaches
        // the transcript, only the activity line.
        onText: () => undefined,
      });
    } catch (err) {
      return {
        id: brief.id,
        title: brief.title,
        ok: false,
        summary: `Failed: ${(err as Error).message}`,
      };
    }

    if (result.text.trim()) lastText = result.text.trim();

    if (result.toolCalls.length === 0) {
      return {
        id: brief.id,
        title: brief.title,
        ok: true,
        summary: lastText || "Done.",
      };
    }

    messages.push({
      role: "assistant",
      content: result.text,
      tool_calls: result.toolCalls,
    });

    for (const call of result.toolCalls) {
      if (ctx.signal.aborted) break;

      const name = call.function.name as ToolName;
      let args: Record<string, unknown> = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: `ERROR: arguments were not valid JSON: ${call.function.arguments}`,
        });
        continue;
      }

      if (FORBIDDEN.includes(name)) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: "ERROR: that tool is not available to a sub-agent.",
        });
        continue;
      }

      progress.onActivity(brief.id, describe(name, args));
      progress.onStep(brief.id);

      try {
        const outcome = await runTool(name, args, ctx);
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: outcome.result,
        });
      } catch (err) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: `ERROR: ${(err as Error).message}`,
        });
      }
    }
  }

  return {
    id: brief.id,
    title: brief.title,
    ok: false,
    summary: `Hit the ${MAX_SUBAGENT_STEPS}-step limit. ${lastText}`.trim(),
  };
}

function describe(name: ToolName, args: Record<string, unknown>): string {
  const target =
    typeof args.path === "string"
      ? args.path
      : typeof args.command === "string"
        ? args.command
        : "";
  switch (name) {
    case "write_file":
      return `Writing ${target}`;
    case "read_file":
      return `Reading ${target}`;
    case "run_command":
      return `Running ${target}`;
    case "start_dev_server":
      return `Starting ${target}`;
    case "delete_file":
      return `Deleting ${target}`;
    case "list_files":
      return "Listing files";
    default:
      return "Working";
  }
}

function subAgentPrompt(brief: SubAgentBrief, sharedContext: string): string {
  return `You are a sub-agent inside sourBuild, working on one part of a larger build. Other sub-agents are working on other parts at the same time, in the same project directory.

## Your assignment
${brief.title}

## What the whole project is
${sharedContext}

## Rules
- Do ONLY your assignment. Do not fix, refactor or reformat files outside it — another worker owns those and your changes would be overwritten.
- Do not start a dev server. The coordinator does that once, after everyone finishes.
- Do not run \`npm install\` for packages outside your part; the coordinator has already installed the shared ones.
- Write complete, working files. No TODOs and no placeholder logic.
- Read a file before you rewrite it — someone else may have created it already.
- When your part is done, reply with one or two sentences describing what you built and the names of the files you touched. Do not call any more tools after that.`;
}
