import { useEffect, useState } from "react";
import { store, useStore } from "../lib/store";
import type { FileNode } from "../lib/types";
import {
  IconChevron,
  IconFile,
  IconFilePlus,
  IconFolder,
  IconReload,
} from "./Icons";

interface MenuState {
  x: number;
  y: number;
  path: string;
  type: "file" | "dir";
}

export function FileTree() {
  const { files, activeFile, phase } = useStore();
  const [menu, setMenu] = useState<MenuState | null>(null);
  /** Inline input for a new file: the directory it will be created in. */
  const [creating, setCreating] = useState<string | null>(null);

  const openMenu = (e: React.MouseEvent, node: FileNode) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, path: node.path, type: node.type });
  };

  return (
    <div className="flex w-56 shrink-0 flex-col border-r border-line">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2.5">
        <span className="text-[11px] tracking-wider text-faint uppercase">Files</span>
        <button
          type="button"
          title="New file"
          onClick={() => setCreating("")}
          className="ml-auto p-1 text-faint transition-colors hover:text-ink"
        >
          <IconFilePlus size={12} />
        </button>
        <button
          type="button"
          title="Refresh"
          onClick={() => void store.refreshFiles()}
          className="p-1 text-faint transition-colors hover:text-ink"
        >
          <IconReload size={12} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {creating !== null && (
          <NewFileInput
            directory={creating}
            onDone={() => setCreating(null)}
          />
        )}

        {files.length === 0 ? (
          <p className="px-3 py-2 text-[11px] text-faint">
            {phase === "ready" ? "No files yet." : "Sandbox not started."}
          </p>
        ) : (
          files.map((node) => (
            <TreeNode
              key={node.path}
              node={node}
              depth={0}
              activeFile={activeFile}
              onContextMenu={openMenu}
            />
          ))
        )}
      </div>

      {menu && (
        <ContextMenu
          menu={menu}
          onClose={() => setMenu(null)}
          onNewFile={(dir) => setCreating(dir)}
        />
      )}
    </div>
  );
}

function NewFileInput({
  directory,
  onDone,
}: {
  directory: string;
  onDone: () => void;
}) {
  const [value, setValue] = useState("");

  const commit = () => {
    const name = value.trim();
    if (name) {
      const path = directory ? `${directory}/${name}` : name;
      // A trailing slash means the user wants a directory.
      if (name.endsWith("/")) void store.createFolder(path.replace(/\/$/, ""));
      else void store.createFile(path);
    }
    onDone();
  };

  return (
    <div className="px-2 py-1">
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") onDone();
        }}
        placeholder={directory ? `${directory}/name.ts` : "name.ts"}
        spellCheck={false}
        className="w-full border border-accent bg-canvas px-1.5 py-0.5 font-mono text-[11px] outline-none placeholder:text-faint"
      />
    </div>
  );
}

function TreeNode({
  node,
  depth,
  activeFile,
  onContextMenu,
}: {
  node: FileNode;
  depth: number;
  activeFile: string | null;
  onContextMenu: (e: React.MouseEvent, node: FileNode) => void;
}) {
  const [open, setOpen] = useState(depth === 0);

  if (node.type === "dir") {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          onContextMenu={(e) => onContextMenu(e, node)}
          style={{ paddingLeft: 8 + depth * 11 }}
          className="flex w-full items-center gap-1.5 py-0.5 pr-2 text-left text-[11px] text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <IconChevron
            size={10}
            className={`shrink-0 text-faint transition-transform ${open ? "" : "-rotate-90"}`}
          />
          <IconFolder size={11} className="shrink-0 text-faint" />
          <span className="truncate">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              activeFile={activeFile}
              onContextMenu={onContextMenu}
            />
          ))}
      </>
    );
  }

  const isActive = node.path === activeFile;
  return (
    <button
      type="button"
      onClick={() => void store.openFile(node.path)}
      onContextMenu={(e) => onContextMenu(e, node)}
      style={{ paddingLeft: 8 + depth * 11 + 15 }}
      className={`flex w-full items-center gap-1.5 border-l-2 py-0.5 pr-2 text-left text-[11px] transition-colors ${
        isActive
          ? "border-accent bg-hover text-ink"
          : "border-transparent text-muted hover:bg-hover hover:text-ink"
      }`}
    >
      <IconFile size={11} className="shrink-0 text-faint" />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

function ContextMenu({
  menu,
  onClose,
  onNewFile,
}: {
  menu: MenuState;
  onClose: () => void;
  onNewFile: (directory: string) => void;
}) {
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener("click", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("resize", close);
    };
  }, [onClose]);

  const parent = menu.path.includes("/")
    ? menu.path.slice(0, menu.path.lastIndexOf("/"))
    : "";

  const items: { label: string; run: () => void; danger?: boolean }[] = [
    {
      label: "New file here",
      run: () => onNewFile(menu.type === "dir" ? menu.path : parent),
    },
    {
      label: "Rename…",
      run: () => {
        const next = window.prompt("Rename to", menu.path);
        if (next) void store.renamePath(menu.path, next.trim());
      },
    },
    {
      label: "Delete",
      danger: true,
      run: () => {
        if (window.confirm(`Delete ${menu.path}?`)) void store.deletePath(menu.path);
      },
    },
  ];

  return (
    <div
      style={{
        // Keep the menu on screen near the right/bottom edges.
        left: Math.min(menu.x, window.innerWidth - 170),
        top: Math.min(menu.y, window.innerHeight - 110),
      }}
      className="fixed z-50 w-40 border border-line bg-elevated py-1 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={() => {
            item.run();
            onClose();
          }}
          className={`block w-full px-3 py-1.5 text-left text-[11px] transition-colors hover:bg-hover ${
            item.danger ? "text-bad" : "text-ink"
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
