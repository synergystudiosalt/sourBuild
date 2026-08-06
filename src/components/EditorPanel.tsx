import { useEffect, useRef } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { bracketMatching, indentOnInput, foldGutter } from "@codemirror/language";
import { oneDark } from "@codemirror/theme-one-dark";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { store, useStore } from "../lib/store";
import { FileTree } from "./FileTree";
import { IconCode } from "./Icons";

function languageFor(path: string): Extension[] {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (["ts", "tsx"].includes(ext)) {
    return [javascript({ typescript: true, jsx: ext === "tsx" })];
  }
  if (["js", "jsx", "mjs", "cjs"].includes(ext)) {
    return [javascript({ jsx: ext === "jsx" })];
  }
  if (["html", "htm", "svg"].includes(ext)) return [html()];
  if (["css", "scss"].includes(ext)) return [css()];
  if (["json", "jsonc"].includes(ext)) return [json()];
  return [];
}

export function EditorPanel() {
  const { activeFile, fileText, fileDirty } = useStore();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // Lets the update listener tell "user typed" apart from "we set the doc".
  const applying = useRef(false);

  // Rebuild the view when the file (and therefore the language) changes.
  useEffect(() => {
    if (!host.current || !activeFile) return;

    const state = EditorState.create({
      doc: fileText,
      extensions: [
        lineNumbers(),
        foldGutter(),
        history(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        highlightActiveLine(),
        highlightSelectionMatches(),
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
          ".cm-gutters": { background: "transparent", border: "none" },
        }),
        ...languageFor(activeFile),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applying.current) {
            store.editFile(update.state.doc.toString());
          }
        }),
      ],
    });

    view.current = new EditorView({ state, parent: host.current });
    return () => {
      view.current?.destroy();
      view.current = null;
    };
    // fileText is intentionally omitted: it seeds the doc, and later changes
    // are reconciled by the effect below rather than by rebuilding the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile]);

  // Pull in external writes (the agent editing the open file) without
  // clobbering the cursor when the text already matches.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const current = v.state.doc.toString();
    if (current === fileText) return;

    applying.current = true;
    v.dispatch({
      changes: { from: 0, to: current.length, insert: fileText },
    });
    applying.current = false;
  }, [fileText]);

  return (
    <div className="flex h-full min-h-0">
      <FileTree />
      <div className="flex min-w-0 flex-1 flex-col">
        {activeFile ? (
          <>
            <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
              <span className="font-mono text-xs text-ink">{activeFile}</span>
              {fileDirty && (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                  <button
                    type="button"
                    onClick={() => void store.saveFile()}
                    className="ml-auto rounded px-2 py-0.5 text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
                  >
                    Save ⌘S
                  </button>
                </>
              )}
            </div>
            <div ref={host} className="min-h-0 flex-1 overflow-hidden" />
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-faint">
            <IconCode size={22} />
            Select a file to edit
          </div>
        )}
      </div>
    </div>
  );
}
