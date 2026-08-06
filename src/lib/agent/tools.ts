import { Pod, PROJECT_DIR } from "../runtime/pod";
import type { ToolName } from "../types";
import { countChanges, diffLines, type DiffLine } from "../diff";

/** JSON-schema tool definitions sent to the model. */
export const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a file. Always writes the complete file — there " +
        "is no patch mode, so include every line you want to keep.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path relative to the project root, e.g. src/App.tsx",
          },
          contents: { type: "string", description: "Full file contents." },
        },
        required: ["path", "contents"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a file's contents. Read before editing.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description:
        "List every project file, excluding node_modules, .git and dist.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_file",
      description: "Delete a file or directory.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Run a shell command and wait for it to exit. Use for npm install, " +
        "builds, tests, scaffolding. Do NOT use for dev servers or anything " +
        "that runs forever — use start_dev_server instead.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "e.g. npm install express" },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "start_dev_server",
      description:
        "Start a long-running server in the background and return its public " +
        "preview URL once it binds a port. Use this for `npm run dev`, " +
        "`node server.js`, and similar.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "e.g. npm run dev" },
        },
        required: ["command"],
      },
    },
  },
];

export interface ToolContext {
  pod: Pod;
  signal: AbortSignal;
  onTerminalOutput: (chunk: string) => void;
  onPreview: (p: { url: string; port: number }) => void;
  onFilesChanged: () => void;
}

export interface ToolOutcome {
  /** Text handed back to the model. */
  result: string;
  /** Short label for the chat chip. */
  subject: string;
  added?: number;
  removed?: number;
  /** Present for write_file, so the chat chip can show the change. */
  diff?: DiffLine[];
  isError?: boolean;
}

/** Caps tool output so a chatty build log can't blow the context window. */
function clamp(text: string, max = 4000): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max * 0.3);
  const tail = text.slice(-max * 0.7);
  return `${head}\n\n…[${text.length - max} characters trimmed]…\n\n${tail}`;
}

export async function runTool(
  name: ToolName,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const { pod, signal } = ctx;

  switch (name) {
    case "write_file": {
      const path = String(args.path ?? "");
      const contents = String(args.contents ?? "");
      if (!path) return fail("write_file needs a `path`.", "write_file");

      // Diff against the old version so the chip can show +/− counts.
      let previous = "";
      try {
        previous = await pod.readFile(path);
      } catch {
        /* new file */
      }
      await pod.writeFile(path, contents);
      ctx.onFilesChanged();

      const diff = diffLines(previous, contents);
      const { added, removed } = countChanges(diff);
      return {
        subject: path,
        result: `Wrote ${path} (${contents.split("\n").length} lines).`,
        added,
        removed,
        diff,
      };
    }

    case "read_file": {
      const path = String(args.path ?? "");
      try {
        const text = await pod.readFile(path);
        return { subject: path, result: clamp(text) };
      } catch (err) {
        return fail(`Could not read ${path}: ${(err as Error).message}`, path);
      }
    }

    case "list_files": {
      const tree = await pod.listFiles();
      const flat: string[] = [];
      const walk = (nodes: typeof tree, prefix = "") => {
        for (const n of nodes) {
          flat.push(prefix + n.name + (n.type === "dir" ? "/" : ""));
          if (n.children) walk(n.children, prefix + "  ");
        }
      };
      walk(tree);
      return {
        subject: `${flat.length} files`,
        result: flat.length ? clamp(flat.join("\n")) : "(project is empty)",
      };
    }

    case "delete_file": {
      const path = String(args.path ?? "");
      await pod.deleteFile(path);
      ctx.onFilesChanged();
      return { subject: path, result: `Deleted ${path}.` };
    }

    case "run_command": {
      const command = String(args.command ?? "");
      if (!command) return fail("run_command needs a `command`.", "run_command");

      ctx.onTerminalOutput(`\r\n\x1b[38;5;208m$\x1b[0m ${command}\r\n`);
      const { output, exitCode } = await pod.exec(command, {
        signal,
        onOutput: ctx.onTerminalOutput,
      });
      ctx.onFilesChanged();

      return {
        subject: command,
        isError: exitCode !== 0,
        result: clamp(
          `exit ${exitCode}\n${output || "(no output)"}`,
          exitCode === 0 ? 2500 : 6000, // failures deserve more room
        ),
      };
    }

    case "start_dev_server": {
      const command = String(args.command ?? "");
      if (!command) {
        return fail("start_dev_server needs a `command`.", "start_dev_server");
      }

      ctx.onTerminalOutput(`\r\n\x1b[38;5;208m$\x1b[0m ${command}\r\n`);

      // The server never exits, so don't await it — wait for a Portal instead.
      const portal = new Promise<{ url: string; port: number } | null>(
        (resolve) => {
          const stop = pod.onPortal((p) => {
            stop();
            ctx.onPreview(p);
            resolve(p);
          });
          setTimeout(() => {
            stop();
            resolve(null);
          }, 60_000);
        },
      );

      let log = "";
      void pod
        .exec(command, {
          signal,
          timeoutMs: 24 * 60 * 60_000,
          onOutput: (chunk) => {
            log += chunk;
            ctx.onTerminalOutput(chunk);
          },
        })
        .catch(() => undefined);

      const found = await portal;
      if (!found) {
        return {
          subject: command,
          isError: true,
          result:
            `Started \`${command}\` but no port was bound within 60s. ` +
            `Recent output:\n${clamp(log, 2000)}`,
        };
      }
      return {
        subject: command,
        result:
          `Server is live on port ${found.port}. Public preview URL: ` +
          `${found.url}\nThe preview pane is already showing it.`,
      };
    }

    default:
      return fail(`Unknown tool: ${name}`, String(name));
  }
}

function fail(message: string, subject: string): ToolOutcome {
  return { subject, result: `ERROR: ${message}`, isError: true };
}

export const SYSTEM_PROMPT = `You are the sourBuild agent. You build and run real software inside a sandboxed Node.js 22 environment that lives in the user's own browser.

## Environment
- Working directory is ${PROJECT_DIR}. All paths you pass to tools are relative to it.
- Node 22 and npm are available. Network access works, so npm install works.
- The filesystem persists between sessions.
- There is no Docker, no Postgres, and no native binary compilation. Prefer
  SQLite (better-sqlite3 is unavailable — use a pure-JS store or a JSON file),
  in-memory data, or a hosted API.
- A server listening on a port is automatically given a public URL and shown in
  the preview pane.

## How to work
1. Call list_files first unless you already know the project layout.
2. Read a file before you edit it. write_file replaces the whole file.
3. Install dependencies with run_command before importing them.
4. Start servers with start_dev_server, never with run_command — run_command
   waits for exit and a server never exits.
5. After a failure, read the actual error output and fix it. Do not guess twice
   at the same problem; investigate instead.
6. When the work is done, stop calling tools and reply with a short summary of
   what you built and how to use it.

## Style
- Prefer a small number of well-chosen dependencies over hand-rolling.
- Vite is the default for front-end projects; Express for APIs.
- Write complete, working files. No TODOs, no placeholder comments standing in
  for real logic.
- Keep chat replies short. The user can see the diffs and the preview; describe
  what changed and what they can do now, not every step you took.`;
