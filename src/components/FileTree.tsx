import { useState } from "react";
import { store, useStore } from "../lib/store";
import type { FileNode } from "../lib/types";
import { IconChevron, IconFile, IconFolder, IconReload } from "./Icons";

export function FileTree() {
  const { files, activeFile } = useStore();

  return (
    <div className="flex w-56 shrink-0 flex-col border-r border-line">
      <div className="flex h-9 shrink-0 items-center gap-2 px-3">
        <span className="text-xs font-medium tracking-wide text-muted uppercase">
          Files
        </span>
        <button
          type="button"
          title="Refresh"
          onClick={() => void store.refreshFiles()}
          className="ml-auto rounded p-1 text-faint transition-colors hover:bg-hover hover:text-ink"
        >
          <IconReload size={12} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {files.length === 0 ? (
          <p className="px-3 py-2 text-xs text-faint">No files yet.</p>
        ) : (
          files.map((node) => (
            <TreeNode
              key={node.path}
              node={node}
              depth={0}
              activeFile={activeFile}
            />
          ))
        )}
      </div>
    </div>
  );
}

function TreeNode({
  node,
  depth,
  activeFile,
}: {
  node: FileNode;
  depth: number;
  activeFile: string | null;
}) {
  // Top-level directories start open; deeper ones stay collapsed.
  const [open, setOpen] = useState(depth === 0);
  const isActive = node.path === activeFile;

  if (node.type === "dir") {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          style={{ paddingLeft: 8 + depth * 12 }}
          className="flex w-full items-center gap-1.5 py-1 pr-2 text-left text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <IconChevron
            size={11}
            className={`shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
          />
          <IconFolder size={12} className="shrink-0 text-faint" />
          <span className="truncate">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              activeFile={activeFile}
            />
          ))}
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void store.openFile(node.path)}
      style={{ paddingLeft: 8 + depth * 12 + 16 }}
      className={`flex w-full items-center gap-1.5 py-1 pr-2 text-left text-xs transition-colors ${
        isActive ? "bg-hover text-accent" : "text-muted hover:bg-hover hover:text-ink"
      }`}
    >
      <IconFile size={12} className="shrink-0 text-faint" />
      <span className="truncate">{node.name}</span>
    </button>
  );
}
