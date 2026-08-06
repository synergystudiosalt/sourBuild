import { useStore } from "../lib/store";
import { Wordmark } from "./Logo";
import {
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
}: {
  tab: WorkspaceTab;
  onTab: (t: WorkspaceTab) => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  onSettings: () => void;
  onDownload: () => void;
  onCheckpoints: () => void;
  onSecrets: () => void;
}) {
  const { busy, phase } = useStore();
  const working = busy || phase === "booting";

  return (
    <header className="flex h-10 shrink-0 items-center border-b border-line bg-panel px-3">
      {/* The mark simmers while the agent works — no separate status widget. */}
      <Wordmark active={working} />

      <nav className="ml-5 flex items-center">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onTab(id)}
            className={`flex items-center gap-1.5 border-b px-3 py-2 text-xs transition-colors ${
              tab === id
                ? "border-accent text-ink"
                : "border-transparent text-faint hover:text-muted"
            }`}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </nav>

      <div className="ml-auto flex items-center">
        <button
          type="button"
          title="Secrets"
          onClick={onSecrets}
          className="p-1.5 text-faint transition-colors hover:text-ink"
        >
          <IconKey size={15} />
        </button>
        <button
          type="button"
          title="Checkpoints"
          onClick={onCheckpoints}
          className="p-1.5 text-faint transition-colors hover:text-ink"
        >
          <IconHistory size={15} />
        </button>
        <button
          type="button"
          title="Download project"
          onClick={onDownload}
          className="p-1.5 text-faint transition-colors hover:text-ink"
        >
          <IconDownload size={15} />
        </button>
        <button
          type="button"
          title="Settings"
          onClick={onSettings}
          className="p-1.5 text-faint transition-colors hover:text-ink"
        >
          <IconSettings size={15} />
        </button>
        <button
          type="button"
          title={chatOpen ? "Hide chat" : "Show chat"}
          onClick={onToggleChat}
          className={`p-1.5 transition-colors hover:text-ink ${
            chatOpen ? "text-muted" : "text-faint"
          }`}
        >
          <IconPanel size={15} />
        </button>
      </div>
    </header>
  );
}
