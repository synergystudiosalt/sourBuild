import { useEffect, useRef, useState } from "react";
import { store, useStore } from "../lib/store";
import { TerminalPanel } from "./TerminalPanel";
import { IconTerminal } from "./Icons";

type ShellView = "log" | "shell";

/**
 * Two views over the same sandbox: the agent's command log (our own xterm,
 * fed by the store) and a real interactive bash session.
 *
 * They can't be merged — BrowserPod's interactive terminal renders into a DOM
 * node it owns, so agent output can't be written into it.
 */
export function ShellPanel() {
  const [view, setView] = useState<ShellView>("log");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center border-b border-line">
        {(
          [
            ["log", "Agent log"],
            ["shell", "Shell"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={`border-b px-3 py-1.5 text-[11px] transition-colors ${
              view === id
                ? "border-accent text-ink"
                : "border-transparent text-faint hover:text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Both stay mounted so scrollback and the bash session survive toggling. */}
      <div className="relative min-h-0 flex-1">
        <div className={view === "log" ? "h-full" : "hidden"}>
          <TerminalPanel />
        </div>
        <div className={view === "shell" ? "h-full" : "hidden"}>
          <InteractiveShell active={view === "shell"} />
        </div>
      </div>
    </div>
  );
}

function InteractiveShell({ active }: { active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const { phase } = useStore();
  const [error, setError] = useState<string | null>(null);

  // Start bash the first time the tab is actually opened, not on mount.
  useEffect(() => {
    if (!active || started.current || !host.current) return;
    started.current = true;

    store.pod
      .attachShell(host.current)
      .catch((err) => {
        started.current = false;
        setError((err as Error).message);
      });
  }, [active]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-bad">
        {error}
        <button
          type="button"
          onClick={() => {
            setError(null);
            started.current = false;
          }}
          className="border border-line px-2 py-1 text-faint transition-colors hover:text-ink"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      {phase !== "ready" && !started.current && (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-faint">
          <IconTerminal size={20} />
          The sandbox starts with your first message.
        </div>
      )}
      <div ref={host} className="h-full w-full overflow-hidden" />
    </div>
  );
}
