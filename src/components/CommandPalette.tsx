import { useEffect, useMemo, useRef, useState } from "react";
import { store, useStore } from "../lib/store";
import type { FileNode } from "../lib/types";
import type { WorkspaceTab } from "./TopBar";
import { IconCode, IconFile, IconMonitor, IconTerminal } from "./Icons";

interface Command {
  id: string;
  label: string;
  hint?: string;
  Icon: typeof IconFile;
  run: () => void;
}

/**
 * ⌘K palette over files and workspace actions.
 *
 * Ranking is a simple subsequence match — good enough for a few hundred files
 * and it keeps the whole thing dependency-free.
 */
export function CommandPalette({
  onClose,
  onTab,
  onSettings,
}: {
  onClose: () => void;
  onTab: (tab: WorkspaceTab) => void;
  onSettings: () => void;
}) {
  const { files } = useStore();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const commands = useMemo<Command[]>(() => {
    const flatten = (nodes: FileNode[]): string[] =>
      nodes.flatMap((n) => (n.type === "file" ? [n.path] : flatten(n.children ?? [])));

    const fileCommands: Command[] = flatten(files).map((path) => ({
      id: `file:${path}`,
      label: path,
      Icon: IconFile,
      run: () => {
        void store.openFile(path);
        onTab("code");
      },
    }));

    const actions: Command[] = [
      {
        id: "go:preview",
        label: "Go to Preview",
        Icon: IconMonitor,
        run: () => onTab("preview"),
      },
      { id: "go:code", label: "Go to Code", Icon: IconCode, run: () => onTab("code") },
      {
        id: "go:shell",
        label: "Go to Shell",
        Icon: IconTerminal,
        run: () => onTab("shell"),
      },
      {
        id: "act:save",
        label: "Save all files",
        Icon: IconFile,
        run: () => void store.saveAll(),
      },
      {
        id: "act:download",
        label: "Download project as zip",
        Icon: IconFile,
        run: () => void store.downloadProject(),
      },
      {
        id: "act:refresh",
        label: "Refresh file tree",
        Icon: IconFile,
        run: () => void store.refreshFiles(),
      },
      {
        id: "act:settings",
        label: "Open settings",
        Icon: IconFile,
        run: onSettings,
      },
      {
        id: "act:clear",
        label: "Clear chat history",
        Icon: IconFile,
        run: () => store.clearChat(),
      },
    ];

    return [...actions, ...fileCommands];
  }, [files, onTab, onSettings]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 40);

    return commands
      .map((c) => ({ command: c, score: score(c.label.toLowerCase(), q) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((r) => r.command);
  }, [commands, query]);

  // Reset the cursor whenever the result set changes under it.
  useEffect(() => setIndex(0), [query]);

  // Keep the highlighted row in view during keyboard navigation.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    command.run();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[14vh]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="w-[560px] max-w-[92vw] border border-line bg-elevated shadow-2xl"
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(results[index]);
            } else if (e.key === "Escape") {
              onClose();
            }
          }}
          placeholder="Search files and commands…"
          className="w-full border-b border-line bg-transparent px-4 py-3 text-sm outline-none placeholder:text-faint"
        />

        <div ref={listRef} className="max-h-80 overflow-y-auto py-1">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-xs text-faint">No matches.</p>
          ) : (
            results.map((command, i) => (
              <button
                key={command.id}
                data-index={i}
                type="button"
                onMouseEnter={() => setIndex(i)}
                onClick={() => choose(command)}
                className={`flex w-full items-center gap-2.5 border-l-2 px-3.5 py-1.5 text-left transition-colors ${
                  i === index
                    ? "border-accent bg-hover text-ink"
                    : "border-transparent text-muted"
                }`}
              >
                <command.Icon size={12} className="shrink-0 text-faint" />
                <span className="truncate font-mono text-xs">{command.label}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Subsequence score: every query character must appear in order. Consecutive
 * matches and matches right after a separator score higher, which floats
 * filename hits above deep-path coincidences.
 */
function score(text: string, query: string): number {
  let ti = 0;
  let total = 0;
  let streak = 0;

  for (const ch of query) {
    const found = text.indexOf(ch, ti);
    if (found === -1) return 0;

    streak = found === ti && ti > 0 ? streak + 1 : 0;
    let point = 1 + streak * 2;
    const prev = text[found - 1];
    if (found === 0 || prev === "/" || prev === "." || prev === "-" || prev === "_") {
      point += 3;
    }
    total += point;
    ti = found + 1;
  }

  // Prefer shorter targets when scores tie.
  return total + Math.max(0, 20 - text.length) / 20;
}
