import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ChatPanel } from "./components/ChatPanel";
import { PreviewPanel } from "./components/PreviewPanel";
import { TopBar, type WorkspaceTab } from "./components/TopBar";
import { store, useStore } from "./lib/store";
import { IconSpinner, IconX } from "./components/Icons";
import { CheckpointsDialog } from "./components/CheckpointsDialog";
import { CommandPalette } from "./components/CommandPalette";
import { SecretsDialog } from "./components/SecretsDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { Toasts } from "./components/Toasts";

// CodeMirror and xterm are ~700kB together and neither is on the first screen,
// so they load when their tab is first opened.
const EditorPanel = lazy(() =>
  import("./components/EditorPanel").then((m) => ({ default: m.EditorPanel })),
);
const ShellPanel = lazy(() =>
  import("./components/ShellPanel").then((m) => ({ default: m.ShellPanel })),
);

function PanelFallback() {
  return (
    <div className="flex h-full items-center justify-center text-faint">
      <IconSpinner size={18} />
    </div>
  );
}

export default function App() {
  const { podError, previews } = useStore();
  const [tab, setTab] = useState<WorkspaceTab>("preview");
  // Lazy panels mount on first visit and stay mounted, so the terminal keeps
  // its scrollback and the editor keeps its view.
  const [visited, setVisited] = useState<Set<WorkspaceTab>>(
    () => new Set<WorkspaceTab>(["preview"]),
  );
  const selectTab = useCallback((next: WorkspaceTab) => {
    setTab(next);
    setVisited((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  }, []);
  const [chatOpen, setChatOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  const [secretsOpen, setSecretsOpen] = useState(false);
  const [split, setSplit] = useState(42); // chat width, percent
  const container = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  // Jump to the preview the first time something actually starts serving.
  const seen = useRef(0);
  useEffect(() => {
    if (previews.length > seen.current) setTab("preview");
    seen.current = previews.length;
  }, [previews.length]);

  // Global shortcuts. ⌘S saves the open file rather than the browser page;
  // CodeMirror handles it when focused, this covers everywhere else.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      if (e.key === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "s") {
        e.preventDefault();
        void store.saveAll();
      } else if (e.key === "b") {
        e.preventDefault();
        setChatOpen((v) => !v);
      } else if (e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging.current || !container.current) return;
    const rect = container.current.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setSplit(Math.min(70, Math.max(22, pct)));
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    dragging.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TopBar
        tab={tab}
        onTab={selectTab}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((v) => !v)}
        onSettings={() => setSettingsOpen(true)}
        onDownload={() => void store.downloadProject()}
        onCheckpoints={() => setCheckpointsOpen(true)}
        onSecrets={() => setSecretsOpen(true)}
      />

      {podError && <PodErrorBanner message={podError} />}

      <div ref={container} className="flex min-h-0 flex-1">
        {chatOpen && (
          <>
            <div style={{ width: `${split}%` }} className="min-w-0">
              <ChatPanel />
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              className="w-px shrink-0 cursor-col-resize bg-line transition-colors hover:bg-accent"
              // Widen the grab target without widening the visual line.
              style={{ boxShadow: "0 0 0 3px transparent" }}
            />
          </>
        )}

        <div className="min-w-0 flex-1">
          {/* All three stay mounted: the terminal keeps its scrollback and the
              preview iframe keeps its page state across tab switches. */}
          <div className={tab === "preview" ? "h-full" : "hidden"}>
            <PreviewPanel />
          </div>
          {visited.has("code") && (
            <div className={tab === "code" ? "h-full" : "hidden"}>
              <Suspense fallback={<PanelFallback />}>
                <EditorPanel />
              </Suspense>
            </div>
          )}
          {visited.has("shell") && (
            <div className={tab === "shell" ? "h-full" : "hidden"}>
              <Suspense fallback={<PanelFallback />}>
                <ShellPanel />
              </Suspense>
            </div>
          )}
        </div>
      </div>

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {checkpointsOpen && (
        <CheckpointsDialog onClose={() => setCheckpointsOpen(false)} />
      )}
      {secretsOpen && <SecretsDialog onClose={() => setSecretsOpen(false)} />}
      {paletteOpen && (
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onTab={selectTab}
          onSettings={() => setSettingsOpen(true)}
        />
      )}
      <Toasts />
    </div>
  );
}

function PodErrorBanner({ message }: { message: string }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div className="flex items-start gap-3 border-b border-bad/40 bg-bad/10 px-4 py-2 text-xs text-bad">
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={() => void store.boot()}
        className="rounded border border-bad/40 px-2 py-0.5 transition-colors hover:bg-bad/20"
      >
        Retry
      </button>
      <button type="button" onClick={() => setDismissed(true)} title="Dismiss">
        <IconX size={13} />
      </button>
    </div>
  );
}
