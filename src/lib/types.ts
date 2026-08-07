/** Shared vocabulary for the workspace, the agent, and the runtime. */

import type { DiffLine } from "./diff";

export type ProviderId = "gemini" | "cerebras" | "groq" | "mistral";

/** What the model is asked to do, mapped to a provider/model pair server-side. */
export type ModelTier = "lite" | "economy" | "powerhouse";

export interface ModelOption {
  tier: ModelTier;
  label: string;
  hint: string;
}

export const MODEL_OPTIONS: ModelOption[] = [
  { tier: "lite", label: "Lite", hint: "Fastest. Small edits and quick fixes." },
  { tier: "economy", label: "Economy", hint: "Default. Solid at most builds." },
  {
    tier: "powerhouse",
    label: "PowerHouse",
    hint: "Slowest, strongest reasoning.",
  },
];

/* ------------------------------------------------------------------ *
 * Chat
 * ------------------------------------------------------------------ */

export type ToolName =
  | "write_file"
  | "read_file"
  | "list_files"
  | "delete_file"
  | "run_command"
  | "start_dev_server"
  /** Handled by the coordinator loop, not runTool — it spawns sub-agents. */
  | "delegate";

export type ToolStatus = "running" | "ok" | "error";

/** One tool invocation, rendered in chat as a chip that expands. */
export interface ToolCall {
  id: string;
  name: ToolName;
  /** Short human label, e.g. `src/App.tsx` or `npm install`. */
  subject: string;
  args: Record<string, unknown>;
  status: ToolStatus;
  result?: string;
  /** Line counts for file writes, so the chip can show `+42 −3`. */
  added?: number;
  removed?: number;
  /** Line diff for write_file, rendered when the chip is expanded. */
  diff?: DiffLine[];
}

/** One delegated worker, running its own tool loop against the same sandbox. */
export interface SubAgentRun {
  id: string;
  title: string;
  status: "running" | "ok" | "error";
  /** Latest thing it did, shown as live progress. */
  activity: string;
  /** Tools it has run, for the progress meter. */
  steps: number;
  summary?: string;
}

export type MessageBlock =
  | { kind: "text"; text: string }
  | { kind: "tool"; call: ToolCall }
  | { kind: "subagents"; batchId: string; runs: SubAgentRun[] };

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  blocks: MessageBlock[];
  /** Set while the assistant is still streaming this message. */
  pending?: boolean;
  /** Wall-clock seconds the turn took, shown as "Worked for 8 minutes". */
  durationMs?: number;
  error?: string;
}

/* ------------------------------------------------------------------ *
 * Runtime
 * ------------------------------------------------------------------ */

export type PodPhase =
  | "idle"
  | "booting"
  | "ready"
  | "installing"
  | "running"
  | "error";

export interface PreviewTab {
  id: string;
  title: string;
  url: string;
  port: number;
}

export interface FileNode {
  path: string;
  name: string;
  type: "file" | "dir";
  children?: FileNode[];
}

/* ------------------------------------------------------------------ *
 * Wire format for /api/chat
 * ------------------------------------------------------------------ */

export interface WireMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: WireToolCall[];
}

export interface WireToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatRequestBody {
  tier: ModelTier;
  messages: WireMessage[];
  tools: unknown[];
}
