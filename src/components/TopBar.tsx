import { useEffect, useRef, useState } from "react";
import { useStore } from "../lib/store";
import { hasOwnKey } from "../lib/settings";
import { Logo } from "./Logo";
import {
  IconChevron,
  IconCode,
  IconDownload,
  IconHistory,
  IconKey,
  IconLink,
  IconMonitor,
  IconPanel,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSpark,
  IconTerminal,
  IconWrench,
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
  onUpgrade,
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
  onUpgrade: () => void;
  narrow: boolean;
}) {
  const { busy, phase, previews } = useStore();
  const working = busy || phase === "booting";
  // With a personal key there is nothing left to upgrade to.
  const ownKey = hasOwnKey();

  const actions = [
    { label: "Secrets", Icon: IconKey, run: onSecrets },
    { label: "Checkpoints", Icon: IconHistory, run: onCheckpoints },
    { label: "Download project", Icon: IconDownload, run: onDownload },
    { label: "Settings", Icon: IconSettings, run: onSettings },
  ];

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-canvas px-2.5">
      <span className="shrink-0 text-ink">
        <Logo size={19} active={working} />
      </span>

      <ProjectMenu actions={actions} />

      {!narrow && !ownKey && (
        <button
          type="button"
          onClick={onUpgrade}
          title="Use your own API key for full rate limits"
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
        >
          <IconSpark size={13} />
          Upgrade
        </button>
      )}

      <div className="ml-auto flex min-w-0 items-center gap-1">
        <button
          type="button"
          title="Tools"
          onClick={onCheckpoints}
          className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <IconWrench size={14} />
          <span className="hidden sm:inline">Tools</span>
        </button>

        <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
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
              active={tab === id && !(narrow && chatOpen)}
              onClick={() => onTab(id)}
            />
          ))}
        </nav>

        <button
          type="button"
          title="New tab"
          onClick={() => onTab("preview")}
          className="shrink-0 rounded-lg p-1.5 text-faint transition-colors hover:bg-hover hover:text-ink"
        >
          <IconPlus size={15} />
        </button>

        <button
          type="button"
          title="Search (⌘K)"
          onClick={() =>
            window.dispatchEvent(
              new KeyboardEvent("keydown", { key: "k", ctrlKey: true }),
            )
          }
          className="shrink-0 rounded-lg p-1.5 text-faint transition-colors hover:bg-hover hover:text-ink"
        >
          <IconSearch size={15} />
        </button>

        <button
          type="button"
          onClick={onPublish}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink transition-colors hover:bg-hover"
        >
          <IconMonitor size={13} className="text-muted" />
          {previews.length > 0 ? "Republish" : "Publish"}
        </button>

        {!narrow && previews.length > 0 && (
          <a
            href={previews.at(-1)!.url}
            target="_blank"
            rel="noopener noreferrer"
            title="Open the live URL"
            className="shrink-0 rounded-lg p-1.5 text-faint transition-colors hover:bg-hover hover:text-ink"
          >
            <IconLink size={15} />
          </a>
        )}

        <button
          type="button"
          title={chatOpen ? "Hide chat (⌘B)" : "Show chat (⌘B)"}
          onClick={onToggleChat}
          className={`shrink-0 rounded-lg border p-1.5 transition-colors ${
            chatOpen
              ? "border-line text-ink"
              : "border-transparent text-faint hover:bg-hover"
          }`}
        >
          <IconPanel size={15} />
        </button>
      </div>
    </header>
  );
}

function ProjectMenu({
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
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-sm font-medium transition-colors hover:bg-hover"
      >
        sourBuild
        <IconChevron size={14} className="text-faint" />
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-elevated py-1 shadow-lg">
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
              <Icon size={14} className="text-faint" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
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
      title={label}
      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
        active
          ? "border border-line bg-elevated text-ink shadow-sm"
          : "border border-transparent text-muted hover:bg-hover hover:text-ink"
      }`}
    >
      <Icon size={14} />
      {label}
    </button>
  );
}
