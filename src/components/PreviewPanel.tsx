import { useState } from "react";
import { store, useStore } from "../lib/store";
import { AgentAvatar } from "./AgentAvatar";
import {
  IconBack,
  IconChevron,
  IconExternal,
  IconForward,
  IconLink,
  IconMonitor,
  IconPhone,
  IconReload,
  IconWrench,
  IconX,
} from "./Icons";

export function PreviewPanel() {
  const { previews, activePreview, phase, busy } = useStore();
  // Remounting the iframe is the only reliable reload — the portal URL is
  // cross-origin, so we can't touch contentWindow.location.
  const [nonce, setNonce] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const active = previews.find((p) => p.id === activePreview) ?? null;

  return (
    <div className="flex h-full min-w-0 flex-col bg-canvas">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line px-3">
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            disabled={previews.length === 0}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink transition-colors hover:bg-hover disabled:text-faint"
          >
            <IconMonitor size={15} className="text-muted" />
            {active ? active.title : "Preview"}
            <IconChevron size={13} className="text-faint" />
          </button>

          {menuOpen && previews.length > 0 && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
              <div className="absolute left-0 z-20 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-elevated py-1 shadow-lg">
                {previews.map((p) => (
                  <div
                    key={p.id}
                    className={`group flex items-center gap-2 px-3 py-2 text-[13px] transition-colors hover:bg-hover ${
                      p.id === activePreview ? "text-accent" : "text-ink"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        store.selectPreview(p.id);
                        setMenuOpen(false);
                      }}
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      {p.title}
                    </button>
                    <button
                      type="button"
                      title="Close"
                      onClick={() => store.closePreview(p.id)}
                      className="text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink"
                    >
                      <IconX size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {active && (
          <>
            {/* Back and forward stay disabled: the portal URL is cross-origin,
                so the iframe's history isn't reachable from here. */}
            <button
              type="button"
              disabled
              title="Back (unavailable for cross-origin previews)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-faint opacity-40"
            >
              <IconBack size={16} />
            </button>
            <button
              type="button"
              disabled
              title="Forward (unavailable for cross-origin previews)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-faint opacity-40"
            >
              <IconForward size={16} />
            </button>
            <button
              type="button"
              title="Reload"
              onClick={() => setNonce((n) => n + 1)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <IconReload size={16} />
            </button>

            <div className="mx-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-muted">
              <IconLink size={13} className="shrink-0 text-faint" />
              <span className="truncate font-mono">{active.url}</span>
            </div>

            <button
              type="button"
              title="Developer tools run in the app's own tab"
              onClick={() =>
                store.toast("Open the preview in a new tab for devtools.")
              }
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <IconWrench size={16} />
            </button>
            <button
              type="button"
              title={mobile ? "Desktop width" : "Mobile width"}
              onClick={() => setMobile((v) => !v)}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-hover ${
                mobile ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
              }`}
            >
              <IconPhone size={16} />
            </button>
            <a
              href={active.url}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in a new tab"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <IconExternal size={16} />
            </a>
          </>
        )}
      </div>

      <div className="relative min-h-0 flex-1 bg-panel">
        {active ? (
          <div className="mx-auto h-full" style={{ maxWidth: mobile ? 420 : "100%" }}>
            <iframe
              key={`${active.id}:${nonce}`}
              src={active.url}
              title={active.title}
              className="h-full w-full border-0 bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
            />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-[15px] text-faint">
            {phase === "booting" ? (
              <>
                <AgentAvatar size={38} thinking />
                Booting the sandbox…
              </>
            ) : busy ? (
              <>
                <AgentAvatar size={38} thinking />
                Waiting for a server…
              </>
            ) : (
              <>
                <IconMonitor size={24} />
                Nothing running yet.
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
