import { useSyncExternalStore } from "react";
import { Pod } from "./runtime/pod";
import { runAgent } from "./agent/loop";
import type {
  ChatMessage,
  FileNode,
  ModelTier,
  PodPhase,
  PreviewTab,
  ToolCall,
  ToolName,
  WireMessage,
} from "./types";

export interface AppState {
  messages: ChatMessage[];
  phase: PodPhase;
  podError: string | null;
  files: FileNode[];
  activeFile: string | null;
  fileText: string;
  fileDirty: boolean;
  previews: PreviewTab[];
  activePreview: string | null;
  tier: ModelTier;
  busy: boolean;
}

const STORAGE_KEY = "sourbuild.workspace.v1";

let counter = 0;
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${counter++}`;

/**
 * Single source of truth for the workspace.
 *
 * Plain observable rather than a state library: the tree is small, and the
 * agent mutates it from outside React anyway.
 */
export class Store {
  private state: AppState = {
    messages: [],
    phase: "idle",
    podError: null,
    files: [],
    activeFile: null,
    fileText: "",
    fileDirty: false,
    previews: [],
    activePreview: null,
    tier: "balanced",
    busy: false,
  };

  private listeners = new Set<() => void>();
  private terminalListeners = new Set<(chunk: string) => void>();
  /** Buffered so a terminal mounted later still shows earlier output. */
  private terminalBacklog = "";
  private history: WireMessage[] = [];
  private abort: AbortController | null = null;

  readonly pod: Pod;

  constructor() {
    this.pod = new Pod(
      import.meta.env.VITE_BROWSERPOD_KEY ?? "",
      "sourbuild-project",
    );
    this.restore();

    this.pod.onPortal(({ url, port }) => this.addPreview(url, port));
  }

  /* ---------------------------------------------------------------- *
   * subscription
   * ---------------------------------------------------------------- */

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.state;

  private set(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Terminal output bypasses React — xterm owns its own DOM. */
  onTerminal(fn: (chunk: string) => void) {
    this.terminalListeners.add(fn);
    if (this.terminalBacklog) fn(this.terminalBacklog);
    return () => this.terminalListeners.delete(fn);
  }

  writeTerminal = (chunk: string) => {
    this.terminalBacklog = (this.terminalBacklog + chunk).slice(-100_000);
    for (const fn of this.terminalListeners) fn(chunk);
  };

  /* ---------------------------------------------------------------- *
   * persistence — chat survives reload; the filesystem persists in the Pod
   * ---------------------------------------------------------------- */

  private restore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        messages?: ChatMessage[];
        history?: WireMessage[];
        tier?: ModelTier;
      };
      this.state = {
        ...this.state,
        messages: saved.messages ?? [],
        tier: saved.tier ?? "balanced",
      };
      this.history = saved.history ?? [];
    } catch {
      /* corrupt or unavailable storage is not worth failing a boot over */
    }
  }

  private persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          messages: this.state.messages.slice(-60),
          history: this.history.slice(-80),
          tier: this.state.tier,
        }),
      );
    } catch {
      /* quota exceeded — the session still works, it just won't resume */
    }
  }

  /* ---------------------------------------------------------------- *
   * runtime
   * ---------------------------------------------------------------- */

  async boot() {
    if (this.pod.isBooted || this.state.phase === "booting") return;
    this.set({ phase: "booting", podError: null });
    try {
      await this.pod.boot();
      this.set({ phase: "ready" });
      this.writeTerminal(
        "\x1b[38;5;208msourBuild\x1b[0m — Node 22 sandbox ready.\r\n",
      );
      await this.refreshFiles();
    } catch (err) {
      this.set({ phase: "error", podError: (err as Error).message });
    }
  }

  async refreshFiles() {
    if (!this.pod.isBooted) return;
    try {
      this.set({ files: await this.pod.listFiles() });
    } catch {
      /* a listing failure shouldn't take the UI down */
    }
  }

  private addPreview(url: string, port: number) {
    const existing = this.state.previews.find((p) => p.port === port);
    if (existing) {
      this.set({ activePreview: existing.id });
      return;
    }
    const tab: PreviewTab = {
      id: uid("preview"),
      title: `localhost:${port}`,
      url,
      port,
    };
    this.set({
      previews: [...this.state.previews, tab],
      activePreview: tab.id,
    });
  }

  selectPreview(id: string) {
    this.set({ activePreview: id });
  }

  closePreview(id: string) {
    const previews = this.state.previews.filter((p) => p.id !== id);
    this.set({
      previews,
      activePreview:
        this.state.activePreview === id
          ? (previews.at(-1)?.id ?? null)
          : this.state.activePreview,
    });
  }

  /* ---------------------------------------------------------------- *
   * editor
   * ---------------------------------------------------------------- */

  async openFile(path: string) {
    this.set({ activeFile: path, fileText: "", fileDirty: false });
    try {
      const text = await this.pod.readFile(path);
      // Guard against a slower read landing after the user moved on.
      if (this.state.activeFile === path) {
        this.set({ fileText: text, fileDirty: false });
      }
    } catch (err) {
      if (this.state.activeFile === path) {
        this.set({ fileText: `// Could not open ${path}\n// ${(err as Error).message}` });
      }
    }
  }

  editFile(text: string) {
    this.set({ fileText: text, fileDirty: true });
  }

  async saveFile() {
    const { activeFile, fileText, fileDirty } = this.state;
    if (!activeFile || !fileDirty) return;
    await this.pod.writeFile(activeFile, fileText);
    this.set({ fileDirty: false });
  }

  setTier(tier: ModelTier) {
    this.set({ tier });
    this.persist();
  }

  /* ---------------------------------------------------------------- *
   * chat
   * ---------------------------------------------------------------- */

  stop() {
    this.abort?.abort();
    this.abort = null;
    this.set({ busy: false });
    this.patchMessage((m) => m.pending === true, { pending: false });
  }

  clearChat() {
    this.history = [];
    this.set({ messages: [] });
    this.persist();
  }

  async send(prompt: string) {
    const text = prompt.trim();
    if (!text || this.state.busy) return;

    const userMessage: ChatMessage = {
      id: uid("msg"),
      role: "user",
      blocks: [{ kind: "text", text }],
    };
    const assistantMessage: ChatMessage = {
      id: uid("msg"),
      role: "assistant",
      blocks: [],
      pending: true,
    };

    this.set({
      messages: [...this.state.messages, userMessage, assistantMessage],
      busy: true,
    });
    this.history = [...this.history, { role: "user", content: text }];

    const controller = new AbortController();
    this.abort = controller;
    const startedAt = Date.now();

    // Booting on demand keeps the first paint fast for people who are just
    // looking around.
    if (!this.pod.isBooted) {
      await this.boot();
      if (this.state.phase === "error") {
        this.finishTurn(assistantMessage.id, startedAt, this.state.podError);
        return;
      }
    }

    try {
      this.history = await runAgent({
        tier: this.state.tier,
        history: this.history,
        ctx: {
          pod: this.pod,
          signal: controller.signal,
          onTerminalOutput: this.writeTerminal,
          onPreview: ({ url, port }) => this.addPreview(url, port),
          onFilesChanged: () => void this.refreshFiles(),
        },
        events: {
          onText: (chunk) => this.appendText(assistantMessage.id, chunk),
          onToolStart: ({ id, name, args }) =>
            this.appendTool(assistantMessage.id, {
              id,
              name: name as ToolName,
              subject: describeArgs(name, args),
              args,
              status: "running",
            }),
          onToolEnd: (id, outcome) =>
            this.settleTool(assistantMessage.id, id, outcome),
          onStep: () => this.persist(),
        },
      });
      this.finishTurn(assistantMessage.id, startedAt, null);
    } catch (err) {
      const aborted = (err as Error).name === "AbortError";
      this.finishTurn(
        assistantMessage.id,
        startedAt,
        aborted ? null : (err as Error).message,
      );
    } finally {
      this.abort = null;
      void this.refreshFiles();
    }
  }

  private finishTurn(id: string, startedAt: number, error: string | null) {
    this.patchMessage((m) => m.id === id, {
      pending: false,
      durationMs: Date.now() - startedAt,
      ...(error ? { error } : {}),
    });
    this.set({ busy: false });
    this.persist();
  }

  /* ----- message mutation helpers ----- */

  private patchMessage(
    match: (m: ChatMessage) => boolean,
    patch: Partial<ChatMessage>,
  ) {
    this.set({
      messages: this.state.messages.map((m) =>
        match(m) ? { ...m, ...patch } : m,
      ),
    });
  }

  private appendText(id: string, chunk: string) {
    this.set({
      messages: this.state.messages.map((m) => {
        if (m.id !== id) return m;
        const last = m.blocks.at(-1);
        // Extend the trailing text block, or start one after a tool chip.
        if (last?.kind === "text") {
          return {
            ...m,
            blocks: [
              ...m.blocks.slice(0, -1),
              { kind: "text" as const, text: last.text + chunk },
            ],
          };
        }
        return { ...m, blocks: [...m.blocks, { kind: "text" as const, text: chunk }] };
      }),
    });
  }

  private appendTool(id: string, call: ToolCall) {
    this.set({
      messages: this.state.messages.map((m) =>
        m.id === id ? { ...m, blocks: [...m.blocks, { kind: "tool", call }] } : m,
      ),
    });
  }

  private settleTool(
    messageId: string,
    callId: string,
    outcome: {
      result: string;
      subject: string;
      added?: number;
      removed?: number;
      isError?: boolean;
    },
  ) {
    this.set({
      messages: this.state.messages.map((m) => {
        if (m.id !== messageId) return m;
        return {
          ...m,
          blocks: m.blocks.map((b) =>
            b.kind === "tool" && b.call.id === callId
              ? {
                  ...b,
                  call: {
                    ...b.call,
                    status: outcome.isError ? ("error" as const) : ("ok" as const),
                    result: outcome.result,
                    subject: outcome.subject || b.call.subject,
                    added: outcome.added,
                    removed: outcome.removed,
                  },
                }
              : b,
          ),
        };
      }),
    });
  }
}

/** Short chip label derived from the tool's arguments. */
function describeArgs(name: string, args: Record<string, unknown>): string {
  if (typeof args.path === "string") return args.path;
  if (typeof args.command === "string") return args.command;
  return name.replace(/_/g, " ");
}

export const store = new Store();

export function useStore(): AppState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
