import { useState } from "react";
import { store, useStore } from "../lib/store";
import { Logo } from "./Logo";
import {
  IconBack,
  IconExternal,
  IconForward,
  IconMonitor,
  IconReload,
  IconX,
} from "./Icons";

export function PreviewPanel() {
  const { previews, activePreview, phase, busy } = useStore();
  // Remounting the iframe is the only reliable reload — the portal URL is
  // cross-origin, so we can't touch contentWindow.location.
  const [nonce, setNonce] = useState(0);

  const active = previews.find((p) => p.id === activePreview) ?? null;

  return (
    <div className="flex h-full min-w-0 flex-col bg-canvas">
      {previews.length > 1 && (
        <div className="flex h-8 shrink-0 items-center overflow-x-auto border-b border-line">
          {previews.map((p) => (
            <div
              key={p.id}
              className={`group flex shrink-0 items-center gap-1.5 border-r border-line px-3 py-1.5 text-xs transition-colors ${
                p.id === activePreview
                  ? "bg-elevated text-ink"
                  : "text-faint hover:text-muted"
              }`}
            >
              <button type="button" onClick={() => store.selectPreview(p.id)}>
                {p.title}
              </button>
              <button
                type="button"
                title="Close"
                onClick={() => store.closePreview(p.id)}
                className="text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink"
              >
                <IconX size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {active && (
        <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-line px-2">
          <button type="button" disabled title="Back" className="p-1 text-faint opacity-30">
            <IconBack size={14} />
          </button>
          <button
            type="button"
            disabled
            title="Forward"
            className="p-1 text-faint opacity-30"
          >
            <IconForward size={14} />
          </button>
          <button
            type="button"
            title="Reload"
            onClick={() => setNonce((n) => n + 1)}
            className="p-1 text-faint transition-colors hover:text-ink"
          >
            <IconReload size={14} />
          </button>
          <div className="mx-1.5 min-w-0 flex-1 truncate bg-elevated px-2 py-1 font-mono text-[11px] text-faint">
            {active.url}
          </div>
          <a
            href={active.url}
            target="_blank"
            rel="noopener noreferrer"
            title="Open in new tab"
            className="p-1 text-faint transition-colors hover:text-ink"
          >
            <IconExternal size={14} />
          </a>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {active ? (
          <iframe
            key={`${active.id}:${nonce}`}
            src={active.url}
            title={active.title}
            className="h-full w-full border-0 bg-white"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-xs text-faint">
            {phase === "booting" ? (
              <>
                <span className="text-accent">
                  <Logo size={26} active />
                </span>
                Booting the sandbox…
              </>
            ) : busy ? (
              <>
                <span className="text-accent">
                  <Logo size={26} active />
                </span>
                Waiting for a server…
              </>
            ) : (
              <>
                <IconMonitor size={20} />
                Nothing running yet.
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
