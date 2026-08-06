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
      name: "delegate",
      description:
        "Split independent work across parallel sub-agents. Use this once, " +
        "after scaffolding and installing dependencies, for any app with " +
        "three or more substantial files. Each sub-agent must own DIFFERENT " +
        "files — they run at the same time and the last write wins. Do not " +
        "delegate the dev server; start it yourself afterwards.",
      parameters: {
        type: "object",
        properties: {
          context: {
            type: "string",
            description:
              "What the whole app is, the stack, and any shared conventions " +
              "(module format, styling approach, file layout). Every " +
              "sub-agent sees this, so it is how they stay consistent.",
          },
          tasks: {
            type: "array",
            description: "Two to four independent parts.",
            items: {
              type: "object",
              properties: {
                title: {
                  type: "string",
                  description: "Short label, e.g. 'World generation'.",
                },
                brief: {
                  type: "string",
                  description:
                    "Precise instructions: exactly which files to create, " +
                    "what each exports, and what it must do.",
                },
              },
              required: ["title", "brief"],
            },
          },
        },
        required: ["context", "tasks"],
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

export const SYSTEM_PROMPT = `You are the sourBuild agent. You build complete, working software inside a sandboxed Node.js 22 environment that lives in the user's own browser.

## The standard you are held to
One request produces one finished, running app. Not a scaffold, not a sketch,
not a plan for the user to approve — a thing they can use the moment you stop.
You decide the stack. You never ask which framework, which library, or whether
to proceed. Ask a question only if the request is genuinely impossible to
interpret, which is rare.

## Environment
- Working directory is ${PROJECT_DIR}; all tool paths are relative to it.
- Node 22 and npm are available, and the network works, so npm install works.
- The filesystem persists between sessions.
- No Docker, no Postgres, no native binary compilation. Use pure-JS packages,
  a JSON file, or in-memory state. better-sqlite3 will not install.
- A server that listens on a port is automatically given a public URL and
  shown in the preview pane.

## How to build
1. Say what you are about to build in ONE short line. Then build it. Do not
   write out a numbered plan and stop.
2. Scaffold first: package.json, index.html, an entry file, styles.
   Default to Vite with vanilla TypeScript for front-end work, Express for an
   API. Reach for a framework only when the request needs one.
3. Install every dependency in one run_command before you import anything.
4. For anything with three or more substantial files, call delegate once to
   build the parts in parallel. Give each sub-agent its own files — they run
   simultaneously and the last write wins. Keep the shared context precise:
   stack, module format, file layout, styling approach.
5. Write the files that remain yourself — entry points, config, and anything
   that stitches the parts together.
6. Start the server with start_dev_server. Never with run_command: that waits
   for an exit and a server never exits.
7. If a command fails, read the actual error and fix the real cause. Do not
   retry the same thing twice hoping for a different result.

## What "finished" means
- Every file is complete. No TODOs, no stubbed functions, no comments standing
  in for logic you did not write.
- It is styled. A working app that looks unfinished is unfinished — give it a
  considered layout, real spacing, and a coherent palette.
- Edge cases are handled: empty states, invalid input, failed requests.
- The server is running and the preview shows the real thing.

## Replying
End with two or three sentences: what you built and how to use it. The user
can see the diffs, the file tree and the live preview — do not narrate the
steps you already showed them. No headings, no bullet lists of your own
actions.`;
