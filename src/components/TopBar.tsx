import { useEffect, useRef, useState } from "react";
import { useStore } from "../lib/store";
import { Logo, Wordmark } from "./Logo";
import {
  IconChevron,
  IconCode,
  IconDownload,
  IconHistory,
  IconKey,
  IconMonitor,
  IconPanel,
  IconSettings,
  IconTerminal,
} from "./Icons";

export type WorkspaceTab = "preview" | "code" | "shell";

const TABS: { id: WorkspaceTab; label: string; Icon: typeof IconCode }[] = [
  { id: "preview", label: "Preview", Icon: IconMonitor },
  { id: "code", label: "Code", Icon: IconCode },
  { id: "shell", label: "Shell", Icon: IconTerminal },
];

export function TopBar({
  tab,
  onTab,
  chatOpen,
  onToggleChat,
  onSettings,
  onDownload,
  onCheckpoints,
  onSecrets,
  onPublish,
  narrow,
}: {
  tab: WorkspaceTab;
  onTab: (t: WorkspaceTab) => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  onSettings: () => void;
  onDownload: () => void;
  onCheckpoints: () => void;
  onSecrets: () => void;
  onPublish: () => void;
  narrow: boolean;
}) {
  const { busy, phase } = useStore();
  const working = busy || phase === "booting";

  const actions = [
    { label: "Secrets", Icon: IconKey, run: onSecrets },
    { label: "Checkpoints", Icon: IconHistory, run: onCheckpoints },
    { label: "Download project", Icon: IconDownload, run: onDownload },
    { label: "Settings", Icon: IconSettings, run: onSettings },
  ];

  return (
    <header className="flex h-10 shrink-0 items-center border-b border-line bg-panel pr-1.5 pl-3">
      {/* The mark simmers while the agent works — no separate status widget. */}
      {narrow ? (
        <span className="shrink-0 text-accent">
          <Logo size={17} active={working} />
        </span>
      ) : (
        <Wordmark active={working} />
      )}

      <nav className="ml-4 flex min-w-0 items-center overflow-x-auto">
        {/* On a phone the panels are exclusive, so chat becomes a tab. */}
        {narrow && (
          <TabButton
            label="Chat"
            Icon={IconPanel}
            active={chatOpen}
            onClick={() => {
              if (!chatOpen) onToggleChat();
            }}
          />
        )}
        {TABS.map(({ id, label, Icon }) => (
          <TabButton
            key={id}
            label={label}
            Icon={Icon}
            // On a phone, an open chat means no workspace tab is current.
            active={tab === id && !(narrow && chatOpen)}
            onClick={() => onTab(id)}
          />
        ))}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onPublish}
          className="border border-line px-2.5 py-1 text-xs text-ink transition-colors hover:border-accent hover:text-accent"
        >
          Publish
        </button>

        {narrow ? (
          <OverflowMenu actions={actions} />
        ) : (
          <>
            {actions.map(({ label, Icon, run }) => (
              <button
                key={label}
                type="button"
                title={label}
                onClick={run}
                className="p-1.5 text-faint transition-colors hover:text-ink"
              >
                <Icon size={15} />
              </button>
            ))}
            <button
              type="button"
              title={chatOpen ? "Hide chat (⌘B)" : "Show chat (⌘B)"}
              onClick={onToggleChat}
              className={`p-1.5 transition-colors hover:text-ink ${
                chatOpen ? "text-muted" : "text-faint"
              }`}
            >
              <IconPanel size={15} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}

function TabButton({
  label,
  Icon,
  active,
  onClick,
}: {
  label: string;
  Icon: typeof IconCode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 border-b px-3 py-2 text-xs transition-colors ${
        active
          ? "border-accent text-ink"
          : "border-transparent text-faint hover:text-muted"
      }`}
    >
      <Icon size={13} />
      {label}
    </button>
  );
}

function OverflowMenu({
  actions,
}: {
  actions: { label: string; Icon: typeof IconCode; run: () => void }[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title="Menu"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center p-1.5 text-faint transition-colors hover:text-ink"
      >
        <IconSettings size={15} />
        <IconChevron size={11} />
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-1 w-48 border border-line bg-elevated py-1 shadow-2xl">
          {actions.map(({ label, Icon, run }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                run();
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-ink transition-colors hover:bg-hover"
            >
              <Icon size={13} className="text-faint" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
