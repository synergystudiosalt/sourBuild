import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { store } from "../lib/store";

/**
 * Read-only view of what the agent is running.
 *
 * It renders the store's output stream rather than owning a shell, so the log
 * survives tab switches and lines up with the tool chips in chat.
 */
export function TerminalPanel() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;

    const term = new Terminal({
      convertEol: true,
      cursorBlink: false,
      disableStdin: true,
      fontFamily:
        'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace',
      fontSize: 12,
      lineHeight: 1.35,
      scrollback: 6000,
      theme: {
        background: "#0c0b0a",
        foreground: "#c9c5c1",
        cursor: "#f0913a",
        selectionBackground: "#3a3734",
        black: "#1b1a18",
        brightBlack: "#5f5b57",
        red: "#d9534f",
        green: "#4ba573",
        yellow: "#f0913a",
        blue: "#5b8fd9",
        magenta: "#b07cd9",
        cyan: "#4fb3bf",
        white: "#e8e6e3",
      },
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current);
    fit.fit();

    const unsubscribe = store.onTerminal((chunk) => term.write(chunk));

    // The panel is inside a resizable split, so track the element, not window.
    const observer = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        /* fires once while the element is detached during tab switches */
      }
    });
    observer.observe(host.current);

    return () => {
      unsubscribe();
      observer.disconnect();
      term.dispose();
    };
  }, []);

  return <div ref={host} className="h-full w-full overflow-hidden px-2 py-1" />;
}
