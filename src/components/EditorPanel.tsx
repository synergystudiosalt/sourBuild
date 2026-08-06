import { useEffect, useRef } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import { bracketMatching, indentOnInput, foldGutter } from "@codemirror/language";
import { oneDark } from "@codemirror/theme-one-dark";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { store, useStore } from "../lib/store";
import { getSettings } from "../lib/settings";
import { FileTree } from "./FileTree";
import { IconCode, IconX } from "./Icons";

function languageFor(path: string): Extension[] {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (["ts", "tsx", "mts"].includes(ext)) {
    return [javascript({ typescript: true, jsx: ext === "tsx" })];
  }
  if (["js", "jsx", "mjs", "cjs"].includes(ext)) {
    return [javascript({ jsx: ext === "jsx" })];
  }
  if (["html", "htm", "svg", "vue"].includes(ext)) return [html()];
  if (["css", "scss", "less"].includes(ext)) return [css()];
  if (["json", "jsonc", "webmanifest"].includes(ext)) return [json()];
  return [];
}

export function EditorPanel() {
  const { activeFile, openTabs, buffers } = useStore();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // Distinguishes "user typed" from "we set the doc programmatically".
  const applying = useRef(false);
  // Read inside the update listener without making it a dependency.
  const pathRef = useRef(activeFile);
  pathRef.current = activeFile;

  const buffer = activeFile ? buffers[activeFile] : undefined;

  // Rebuild when the file changes — the language extension is per-file.
  useEffect(() => {
    if (!host.current || !activeFile) return;

    const state = EditorState.create({
      doc: buffer?.text ?? "",
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        foldGutter(),
        history(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        ...(getSettings().wordWrap ? [EditorView.lineWrapping] : []),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              void store.saveFile();
              return true;
            },
          },
        ]),
        oneDark,
        EditorView.theme({
          "&": { height: "100%", fontSize: "13px", background: "transparent" },
          ".cm-scroller": { fontFamily: "var(--font-mono)" },
          ".cm-gutters": {
            background: "transparent",
            border: "none",
            color: "var(--color-faint)",
          },
          ".cm-activeLine": { background: "#ffffff06" },
          ".cm-activeLineGutter": { background: "transparent", color: "var(--color-muted)" },
          "&.cm-focused": { outline: "none" },
        }),
        ...languageFor(activeFile),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applying.current && pathRef.current) {
            store.editFile(pathRef.current, update.state.doc.toString());
          }
        }),
      ],
    });

    view.current = new EditorView({ state, parent: host.current });
    return () => {
      view.current?.destroy();
      view.current = null;
    };
    // buffer.text only seeds the doc here; later changes are reconciled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile]);

  // Pull in external writes (the agent editing an open file) without
  // disturbing the cursor when the text already matches.
  useEffect(() => {
    const v = view.current;
    const text = buffer?.text;
    if (!v || text == null) return;
    const current = v.state.doc.toString();
    if (current === text) return;

    applying.current = true;
    v.dispatch({ changes: { from: 0, to: current.length, insert: text } });
    applying.current = false;
  }, [buffer?.text]);

  return (
    <div className="flex h-full min-h-0">
      <FileTree />
      <div className="flex min-w-0 flex-1 flex-col">
        {openTabs.length > 0 && (
          <div className="flex h-8 shrink-0 items-stretch overflow-x-auto border-b border-line">
            {openTabs.map((path) => {
              const dirty = buffers[path]?.dirty;
              const isActive = path === activeFile;
              return (
                <div
                  key={path}
                  className={`group flex shrink-0 items-center gap-1.5 border-r border-line px-3 text-xs transition-colors ${
                    isActive
                      ? "bg-elevated text-ink"
                      : "text-faint hover:bg-hover hover:text-muted"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void store.openFile(path)}
                    className="font-mono"
                    title={path}
                  >
                    {path.slice(path.lastIndexOf("/") + 1)}
                  </button>
                  {dirty ? (
                    <span
                      title="Unsaved changes"
                      className="h-1.5 w-1.5 shrink-0 bg-accent"
                    />
                  ) : null}
                  <button
                    type="button"
                    title="Close"
                    onClick={() => store.closeTab(path)}
                    className={`text-faint transition-opacity hover:text-ink ${
                      isActive ? "" : "opacity-0 group-hover:opacity-100"
                    }`}
                  >
                    <IconX size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {activeFile ? (
          <>
            <div ref={host} className="min-h-0 flex-1 overflow-hidden" />
            <div className="flex h-6 shrink-0 items-center gap-3 border-t border-line px-3 text-[11px] text-faint">
              <span className="font-mono">{activeFile}</span>
              {buffer?.dirty && (
                <button
                  type="button"
                  onClick={() => void store.saveFile()}
                  className="ml-auto text-accent transition-opacity hover:opacity-80"
                >
                  Unsaved — ⌘S to save
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-faint">
            <IconCode size={20} />
            Select a file to edit
          </div>
        )}
      </div>
    </div>
  );
}
