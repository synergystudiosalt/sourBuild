import { BrowserPod } from "browserpod";
import type { FileNode } from "../types";
import { getSettings, secretsAsEnv } from "../settings";

/**
 * Thin wrapper over a BrowserPod instance.
 *
 * The published API is intentionally small: `run()` hands back a Process with
 * no exit code and no completion promise, and there is no directory listing
 * call at all. Both are recovered here by running everything through
 * `bash -lc` and watching a dedicated terminal for a sentinel line, which is
 * also how we learn the exit status.
 *
 * Everything the app touches goes through this class so the execution backend
 * stays swappable (a server-side container would implement the same surface).
 */

const SENTINEL = "__SOURBUILD_DONE__";

export const PROJECT_DIR = "/project";

export interface ExecResult {
  output: string;
  exitCode: number;
}

export interface ExecOptions {
  cwd?: string;
  /** Mirror output into the user-visible terminal as it arrives. */
  onOutput?: (chunk: string) => void;
  signal?: AbortSignal;
  /** Commands like `npm install` legitimately take minutes. */
  timeoutMs?: number;
}

type PodHandle = Awaited<ReturnType<typeof BrowserPod.boot>>;

export class Pod {
  private pod: PodHandle | null = null;
  private booting: Promise<PodHandle> | null = null;
  private decoder = new TextDecoder();
  private portalListeners = new Set<(p: { url: string; port: number }) => void>();
  /** Serialises exec() — one bash at a time keeps output attribution honest. */
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * `getApiKey` is a callback rather than a value so a key entered in
   * Settings is picked up without reconstructing the Pod.
   */
  constructor(
    private getApiKey: () => string,
    private storageKey: string,
  ) {}

  get isBooted() {
    return this.pod !== null;
  }

  /** Boots on first use; concurrent callers share the one boot. */
  async boot(): Promise<PodHandle> {
    if (this.pod) return this.pod;
    if (this.booting) return this.booting;

    if (!BrowserPod) {
      throw new Error(
        "BrowserPod failed to load. It is fetched from rt.browserpod.io at " +
          "runtime — check the network tab and any content-security-policy.",
      );
    }
    if (!globalThis.crossOriginIsolated) {
      throw new Error(
        "This page is not cross-origin isolated, so SharedArrayBuffer is " +
          "unavailable and the Pod cannot boot. Serve it with " +
          "Cross-Origin-Opener-Policy: same-origin and " +
          "Cross-Origin-Embedder-Policy: require-corp.",
      );
    }
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new Error(
        "No BrowserPod API key. Add one in Settings — get a free key at " +
          "console.browserpod.io.",
      );
    }

    this.booting = (async () => {
      const pod = await BrowserPod.boot({
        apiKey,
        // Omitting storageKey keeps the filesystem in memory for the session.
        ...(getSettings().persistFilesystem ? { storageKey: this.storageKey } : {}),
        nodeVersion: "22",
      });
      pod.onPortal((p) => {
        for (const fn of this.portalListeners) fn(p);
      });
      await pod.createDirectory(PROJECT_DIR, { recursive: true });
      this.pod = pod;
      return pod;
    })();

    try {
      return await this.booting;
    } catch (err) {
      this.booting = null; // let the user retry
      throw err;
    }
  }

  /** Fires whenever a server inside the Pod binds a port. */
  onPortal(fn: (p: { url: string; port: number }) => void): () => void {
    this.portalListeners.add(fn);
    return () => this.portalListeners.delete(fn);
  }

  /**
   * Runs a shell command to completion and returns its combined output.
   *
   * Completion is detected by appending `echo SENTINEL$?` to the command and
   * scanning the stream for that line — `Process` exposes neither an exit code
   * nor a finished promise.
   */
  exec(command: string, opts: ExecOptions = {}): Promise<ExecResult> {
    const run = () => this.execNow(command, opts);
    const next = this.queue.then(run, run);
    // Keep the chain alive even when a command rejects.
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async execNow(
    command: string,
    opts: ExecOptions,
  ): Promise<ExecResult> {
    const pod = await this.boot();
    const { cwd = PROJECT_DIR, onOutput, signal, timeoutMs = 10 * 60_000 } = opts;

    let settled = false;
    let buffer = "";
    let visible = "";

    return new Promise<ExecResult>((resolve, reject) => {
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        fn();
      };

      const timer = setTimeout(
        () =>
          finish(() =>
            reject(
              new Error(
                `Command timed out after ${Math.round(timeoutMs / 1000)}s: ${command}`,
              ),
            ),
          ),
        timeoutMs,
      );

      const onAbort = () =>
        finish(() => reject(new DOMException("Aborted", "AbortError")));
      signal?.addEventListener("abort", onAbort, { once: true });

      pod
        .createCustomTerminal({
          cols: 120,
          rows: 40,
          onOutput: (raw: ArrayBuffer) => {
            const chunk = this.decoder.decode(raw, { stream: true });
            buffer += chunk;

            const at = buffer.indexOf(SENTINEL);
            if (at === -1) {
              visible += chunk;
              onOutput?.(chunk);
              return;
            }

            // Emit only the part before the sentinel, then read the status.
            const beforeLen = at - (buffer.length - chunk.length);
            if (beforeLen > 0) {
              const tail = chunk.slice(0, beforeLen);
              visible += tail;
              onOutput?.(tail);
            }
            const code = Number.parseInt(
              buffer.slice(at + SENTINEL.length).trim(),
              10,
            );
            finish(() =>
              resolve({
                output: stripAnsi(visible).trimEnd(),
                exitCode: Number.isNaN(code) ? 0 : code,
              }),
            );
          },
        })
        .then((terminal) =>
          pod.run("/bin/bash", ["-lc", `${command}\necho "${SENTINEL}$?"`], {
            terminal,
            cwd,
            echo: false,
            env: [
              "HOME=/root",
              "TERM=xterm-256color",
              "CI=1",
              "FORCE_COLOR=0",
              ...secretsAsEnv(),
            ],
          }),
        )
        .catch((err) => finish(() => reject(err)));
    });
  }

  /** Interactive terminal bound to a DOM element, for the Shell tab. */
  async attachShell(el: HTMLElement) {
    const pod = await this.boot();
    const terminal = await pod.createDefaultTerminal(el);
    return pod.run("/bin/bash", ["-i"], {
      terminal,
      cwd: PROJECT_DIR,
      echo: true,
      env: ["HOME=/root", "TERM=xterm-256color", ...secretsAsEnv()],
    });
  }

  async readFile(path: string): Promise<string> {
    const pod = await this.boot();
    const file = await pod.openFile(this.abs(path), "r");
    try {
      const size = await file.getSize();
      const data = await file.read(size);
      return typeof data === "string" ? data : new TextDecoder().decode(data);
    } finally {
      await file.close();
    }
  }

  async writeFile(path: string, contents: string): Promise<void> {
    const pod = await this.boot();
    const full = this.abs(path);
    const dir = full.slice(0, full.lastIndexOf("/"));
    if (dir && dir !== full) {
      await pod.createDirectory(dir, { recursive: true });
    }
    const file = await pod.createFile(full, "w");
    try {
      // createFile resolves to a TextFile for text mode; guard anyway so a
      // binary handle still writes correctly.
      if ("write" in file) {
        const anyFile = file as { write(d: string | ArrayBuffer): Promise<number> };
        await anyFile.write(contents);
      }
    } finally {
      await file.close();
    }
  }

  async deleteFile(path: string): Promise<void> {
    await this.exec(`rm -rf ${shellQuote(this.abs(path))}`);
  }

  async exists(path: string): Promise<boolean> {
    const { exitCode } = await this.exec(`test -e ${shellQuote(this.abs(path))}`);
    return exitCode === 0;
  }

  /**
   * Project file tree, minus the directories nobody wants to scroll past.
   * `find` is the listing API we don't otherwise have.
   */
  async listFiles(): Promise<FileNode[]> {
    const { output } = await this.exec(
      "find . \\( -name node_modules -o -name .git -o -name dist -o -name .cache \\)" +
        " -prune -o -print 2>/dev/null | head -800",
    );
    const paths = output
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && l !== ".")
      .map((l) => (l.startsWith("./") ? l.slice(2) : l))
      .sort();
    return buildTree(paths);
  }

  private abs(path: string) {
    if (path.startsWith("/")) return path;
    return `${PROJECT_DIR}/${path.replace(/^\.\//, "")}`;
  }
}

/* ------------------------------------------------------------------ *
 * helpers
 * ------------------------------------------------------------------ */

/** Turns a flat path list into a nested tree, directories first. */
export function buildTree(paths: string[]): FileNode[] {
  const root: FileNode[] = [];
  const dirs = new Map<string, FileNode>();

  // A path is a directory if some other path is nested inside it.
  const dirPaths = new Set<string>();
  for (const p of paths) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i++) {
      dirPaths.add(parts.slice(0, i).join("/"));
    }
  }

  const ensureDir = (path: string): FileNode => {
    const existing = dirs.get(path);
    if (existing) return existing;

    const name = path.slice(path.lastIndexOf("/") + 1);
    const node: FileNode = { path, name, type: "dir", children: [] };
    dirs.set(path, node);

    const slash = path.lastIndexOf("/");
    if (slash === -1) root.push(node);
    else ensureDir(path.slice(0, slash)).children!.push(node);
    return node;
  };

  for (const path of paths) {
    if (dirPaths.has(path)) {
      ensureDir(path);
      continue;
    }
    const name = path.slice(path.lastIndexOf("/") + 1);
    const node: FileNode = { path, name, type: "file" };
    const slash = path.lastIndexOf("/");
    if (slash === -1) root.push(node);
    else ensureDir(path.slice(0, slash)).children!.push(node);
  }

  const sort = (nodes: FileNode[]) => {
    nodes.sort((a, b) =>
      a.type === b.type
        ? a.name.localeCompare(b.name)
        : a.type === "dir"
          ? -1
          : 1,
    );
    for (const n of nodes) if (n.children) sort(n.children);
  };
  sort(root);
  return root;
}

const ANSI = /[][[\]()#;?]*(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-ntqry=><~]/g;

export function stripAnsi(s: string) {
  return s.replace(ANSI, "");
}

export function shellQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
