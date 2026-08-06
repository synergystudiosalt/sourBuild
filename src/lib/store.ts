import { useSyncExternalStore } from "react";
import { Pod, shellQuote } from "./runtime/pod";
import { createZip, downloadBlob } from "./zip";
import type { DiffLine } from "./diff";
import {
  createCheckpoint,
  deleteCheckpoint,
  listCheckpoints,
  restoreCheckpoint,
  type Checkpoint,
} from "./runtime/checkpoints";
import { runAgent } from "./agent/loop";
import { browserpodKey, getSettings } from "./settings";
import type {
  ChatMessage,
  FileNode,
  ModelTier,
  PodPhase,
  PreviewTab,
  SubAgentRun,
  ToolCall,
  ToolName,
  WireMessage,
} from "./types";

export interface Buffer {
  text: string;
  dirty: boolean;
  loading: boolean;
}

export interface Toast {
  id: string;
  message: string;
  kind: "info" | "error" | "success";
}

export interface AppState {
  toasts: Toast[];
  messages: ChatMessage[];
  phase: PodPhase;
  podError: string | null;
  files: FileNode[];
  /** Open editor tabs, in tab-bar order. */
  openTabs: string[];
  activeFile: string | null;
  buffers: Record<string, Buffer>;
  previews: PreviewTab[];
  activePreview: string | null;
  tier: ModelTier;
  busy: boolean;
  checkpoints: Checkpoint[];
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
    toasts: [],
    messages: [],
    phase: "idle",
    podError: null,
    files: [],
    openTabs: [],
    activeFile: null,
    buffers: {},
    previews: [],
    activePreview: null,
    tier: "economy",
    busy: false,
    checkpoints: [],
  };

  private listeners = new Set<() => void>();
  private terminalListeners = new Set<(chunk: string) => void>();
  /** Buffered so a terminal mounted later still shows earlier output. */
  private terminalBacklog = "";
  private history: WireMessage[] = [];
  private abort: AbortController | null = null;

  readonly pod: Pod;

  constructor() {
    this.pod = new Pod(browserpodKey, "sourbuild-project");
    this.restore();
    this.state = { ...this.state, checkpoints: listCheckpoints() };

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
        tier: saved.tier ?? "economy",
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
          // Diffs are dropped: they're the bulkiest part of a message and
          // would blow the storage quota within a few sessions. The +/− counts
          // survive, so a restored transcript still reads correctly.
          messages: this.state.messages.slice(-60).map(stripDiffs),
          history: this.history.slice(-80),
          tier: this.state.tier,
        }),
      );
    } catch {
      /* quota exceeded — the session still works, it just won't resume */
    }
  }

  /* ---------------------------------------------------------------- *
   * toasts
   * ---------------------------------------------------------------- */

  toast(message: string, kind: Toast["kind"] = "info") {
    const entry: Toast = { id: uid("toast"), message, kind };
    this.set({ toasts: [...this.state.toasts, entry] });
    setTimeout(() => this.dismissToast(entry.id), kind === "error" ? 8000 : 4000);
  }

  dismissToast(id: string) {
    this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) });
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
    const focus = getSettings().autoOpenPreview;
    const existing = this.state.previews.find((p) => p.port === port);
    if (existing) {
      // A restarted server gets a fresh portal URL on the same port.
      this.set({
        previews: this.state.previews.map((p) =>
          p.id === existing.id ? { ...p, url } : p,
        ),
        activePreview: focus ? existing.id : this.state.activePreview,
      });
      return;
    }
    const tab: PreviewTab = {
      id: uid("preview"),
      title: `:${port}`,
      url,
      port,
    };
    this.set({
      previews: [...this.state.previews, tab],
      activePreview: focus || !this.state.activePreview ? tab.id : this.state.activePreview,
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
    const alreadyOpen = this.state.openTabs.includes(path);
    this.set({
      activeFile: path,
      openTabs: alreadyOpen ? this.state.openTabs : [...this.state.openTabs, path],
      buffers: this.state.buffers[path]
        ? this.state.buffers
        : { ...this.state.buffers, [path]: { text: "", dirty: false, loading: true } },
    });
    if (alreadyOpen && this.state.buffers[path]) return;
    await this.loadBuffer(path);
  }

  private async loadBuffer(path: string) {
    try {
      const text = await this.pod.readFile(path);
      this.putBuffer(path, { text, dirty: false, loading: false });
    } catch (err) {
      this.putBuffer(path, {
        text: `Could not open ${path}\n${(err as Error).message}`,
        dirty: false,
        loading: false,
      });
    }
  }

  private putBuffer(path: string, buffer: Buffer) {
    this.set({ buffers: { ...this.state.buffers, [path]: buffer } });
  }

  closeTab(path: string) {
    const openTabs = this.state.openTabs.filter((p) => p !== path);
    const buffers = { ...this.state.buffers };
    delete buffers[path];

    // Focus the neighbour that took its place, mirroring editor convention.
    const wasActive = this.state.activeFile === path;
    const index = this.state.openTabs.indexOf(path);
    this.set({
      openTabs,
      buffers,
      activeFile: wasActive
        ? (openTabs[Math.min(index, openTabs.length - 1)] ?? null)
        : this.state.activeFile,
    });
  }

  editFile(path: string, text: string) {
    const current = this.state.buffers[path];
    if (!current || current.text === text) return;
    this.putBuffer(path, { text, dirty: true, loading: false });
  }

  async saveFile(path = this.state.activeFile) {
    if (!path) return;
    const buffer = this.state.buffers[path];
    if (!buffer?.dirty) return;
    await this.pod.writeFile(path, buffer.text);
    this.putBuffer(path, { ...buffer, dirty: false });
    void this.refreshFiles();
  }

  async saveAll() {
    for (const [path, buffer] of Object.entries(this.state.buffers)) {
      if (buffer.dirty) await this.pod.writeFile(path, buffer.text);
    }
    this.set({
      buffers: Object.fromEntries(
        Object.entries(this.state.buffers).map(([p, b]) => [p, { ...b, dirty: false }]),
      ),
    });
  }

  /**
   * Re-read open files after the agent touches the filesystem. Buffers with
   * unsaved edits are left alone so we never discard the user's typing.
   */
  private async syncOpenBuffers() {
    for (const path of this.state.openTabs) {
      if (this.state.buffers[path]?.dirty) continue;
      try {
        const text = await this.pod.readFile(path);
        const buffer = this.state.buffers[path];
        if (buffer && !buffer.dirty && buffer.text !== text) {
          this.putBuffer(path, { text, dirty: false, loading: false });
        }
      } catch {
        // The agent may have deleted it; the tab stays until the user closes it.
      }
    }
  }

  /* ---------------------------------------------------------------- *
   * project-level file operations
   * ---------------------------------------------------------------- */

  async createFile(path: string) {
    if (!path.trim()) return;
    if (await this.pod.exists(path)) {
      this.toast(`${path} already exists.`, "error");
      return;
    }
    await this.pod.writeFile(path, "");
    await this.refreshFiles();
    await this.openFile(path);
  }

  async createFolder(path: string) {
    if (!path.trim()) return;
    // No mkdir on the Pod API; writing a placeholder is the portable way to
    // make an empty directory visible, and `find` needs something to list.
    await this.pod.writeFile(`${path.replace(/\/$/, "")}/.gitkeep`, "");
    await this.refreshFiles();
  }

  async deletePath(path: string) {
    await this.pod.deleteFile(path);
    // Close the tab for the deleted file, and for anything under a deleted dir.
    for (const open of this.state.openTabs) {
      if (open === path || open.startsWith(`${path}/`)) this.closeTab(open);
    }
    await this.refreshFiles();
    this.toast(`Deleted ${path}.`);
  }

  async renamePath(from: string, to: string) {
    if (!to.trim() || from === to) return;
    const { exitCode, output } = await this.pod.exec(
      `mkdir -p "$(dirname ${shellQuote(to)})" && mv ${shellQuote(from)} ${shellQuote(to)}`,
    );
    if (exitCode !== 0) {
      this.toast(output || `Could not rename ${from}.`, "error");
      return;
    }
    if (this.state.activeFile === from) await this.openFile(to);
    await this.refreshFiles();
  }

  /**
   * Runs the project's build and downloads the output directory.
   *
   * This is the honest half of "publish": a static bundle that drops straight
   * into Cloudflare Pages. A running Node server can't be hosted for free —
   * its only public address is the Portal URL, which lives as long as the tab.
   */
  async publish(): Promise<{ ok: boolean; detail: string }> {
    if (!this.pod.isBooted) {
      return { ok: false, detail: "The sandbox isn't running yet." };
    }

    let pkg: { scripts?: Record<string, string> } = {};
    try {
      pkg = JSON.parse(await this.pod.readFile("package.json"));
    } catch {
      return {
        ok: false,
        detail: "No package.json found, so there's no build to run.",
      };
    }

    if (!pkg.scripts?.build) {
      return {
        ok: false,
        detail:
          "This project has no `build` script. Static files can still be " +
          "downloaded with Download project.",
      };
    }

    this.toast("Running the build…");
    const { exitCode, output } = await this.pod.exec("npm run build", {
      onOutput: this.writeTerminal,
      timeoutMs: 10 * 60_000,
    });
    if (exitCode !== 0) {
      return { ok: false, detail: `The build failed.\n\n${output.slice(-1200)}` };
    }

    // Vite writes dist/, Next and CRA write build/, some tools write out/.
    const candidates = ["dist", "build", "out", "public"];
    let outputDir: string | null = null;
    for (const dir of candidates) {
      if (await this.pod.exists(dir)) {
        outputDir = dir;
        break;
      }
    }
    if (!outputDir) {
      return {
        ok: false,
        detail: `The build succeeded but no output directory (${candidates.join(", ")}) was found.`,
      };
    }

    const { output: listing } = await this.pod.exec(
      `find ${shellQuote(outputDir)} -type f | head -500`,
    );
    const paths = listing.split("\n").map((l) => l.trim()).filter(Boolean);

    const entries = [];
    for (const path of paths) {
      try {
        entries.push({
          // Strip the output dir so the zip unpacks as a site root.
          path: path.slice(outputDir.length + 1),
          contents: await this.pod.readFile(path),
        });
      } catch {
        // Binary assets can't round-trip through the text file API.
      }
    }

    if (entries.length === 0) {
      return { ok: false, detail: `${outputDir}/ came out empty.` };
    }

    downloadBlob(createZip(entries), "sourbuild-site.zip");
    return {
      ok: true,
      detail: `Built ${outputDir}/ and downloaded ${entries.length} files as sourbuild-site.zip.`,
    };
  }

  /** Zips every project file and hands it to the browser. */
  async downloadProject() {
    if (!this.pod.isBooted) {
      this.toast("The sandbox isn't running yet.", "error");
      return;
    }
    this.toast("Packaging project…");

    const flatten = (nodes: FileNode[]): string[] =>
      nodes.flatMap((n) => (n.type === "file" ? [n.path] : flatten(n.children ?? [])));

    const paths = flatten(this.state.files);
    if (paths.length === 0) {
      this.toast("There are no files to download.", "error");
      return;
    }

    const entries = [];
    for (const path of paths) {
      try {
        entries.push({ path, contents: await this.pod.readFile(path) });
      } catch {
        // Binary or unreadable files are skipped rather than corrupting the zip.
      }
    }

    downloadBlob(createZip(entries), "sourbuild-project.zip");
    this.toast(`Downloaded ${entries.length} files.`, "success");
  }

  /* ---------------------------------------------------------------- *
   * checkpoints
   * ---------------------------------------------------------------- */

  refreshCheckpoints() {
    this.set({ checkpoints: listCheckpoints() });
  }

  async restoreCheckpoint(id: string) {
    this.toast("Restoring checkpoint…");
    const ok = await restoreCheckpoint(this.pod, id);
    if (!ok) {
      this.toast("Could not restore that checkpoint.", "error");
      return;
    }
    await this.refreshFiles();
    await this.syncOpenBuffers();
    this.toast("Checkpoint restored.", "success");
  }

  async deleteCheckpoint(id: string) {
    await deleteCheckpoint(this.pod, id);
    this.refreshCheckpoints();
  }

  async snapshot(label: string) {
    const entry = await createCheckpoint(this.pod, label);
    if (entry) this.refreshCheckpoints();
    return entry;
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

    // Snapshot before the agent touches anything, so this turn is reversible.
    // Best-effort: a failed snapshot shouldn't block the user's request.
    if (this.state.files.length > 0) {
      await this.snapshot(text.slice(0, 60)).catch(() => null);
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
          onFilesChanged: () => {
            void this.refreshFiles();
            void this.syncOpenBuffers();
          },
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
          onSubAgents: (batchId, runs) =>
            this.upsertSubAgents(assistantMessage.id, batchId, runs),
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

  /**
   * Adds or refreshes a batch of sub-agent runs in place. Workers report
   * progress continuously, so the block is keyed by batch and replaced rather
   * than appended to.
   */
  private upsertSubAgents(
    messageId: string,
    batchId: string,
    runs: SubAgentRun[],
  ) {
    this.set({
      messages: this.state.messages.map((m) => {
        if (m.id !== messageId) return m;

        const index = m.blocks.findIndex(
          (b) => b.kind === "subagents" && b.batchId === batchId,
        );
        const block = { kind: "subagents" as const, runs, batchId };
        return index === -1
          ? { ...m, blocks: [...m.blocks, block] }
          : {
              ...m,
              blocks: m.blocks.map((b, i) => (i === index ? block : b)),
            };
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
      diff?: DiffLine[];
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
                    diff: outcome.diff,
                  },
                }
              : b,
          ),
        };
      }),
    });
  }
}

/** Copy of a message with tool diffs removed, for persistence. */
function stripDiffs(message: ChatMessage): ChatMessage {
  if (!message.blocks.some((b) => b.kind === "tool" && b.call.diff)) {
    return message;
  }
  return {
    ...message,
    blocks: message.blocks.map((b) =>
      b.kind === "tool" && b.call.diff
        ? { ...b, call: { ...b.call, diff: undefined } }
        : b,
    ),
  };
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
