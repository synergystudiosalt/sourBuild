import { store, useStore } from "../lib/store";
import { IconCircleDot, IconPlus, IconSidebar, IconSquares } from "./Icons";

/**
 * The far-left strip: session-level affordances that outrank the workspace,
 * so it sits outside the top bar and spans the full window height.
 */
export function IconRail({
  chatOpen,
  onToggleChat,
}: {
  chatOpen: boolean;
  onToggleChat: () => void;
}) {
  const { busy, phase } = useStore();
  const working = busy || phase === "booting";

  return (
    <nav className="flex w-14 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-panel py-2.5">
      <RailButton
        Icon={IconCircleDot}
        title={working ? "Session — the agent is working" : "Current session"}
        active
        accent={working}
        onClick={() => {
          if (!chatOpen) onToggleChat();
        }}
      />
      <RailButton
        Icon={IconSquares}
        title="All projects"
        onClick={() => store.toast("Multiple projects aren't supported yet.")}
      />
      <RailButton
        Icon={IconPlus}
        title="New session"
        onClick={() =>
          // A session is bound to this tab: the Pod and its Portal URLs die
          // with it, so a second project means a second browser tab.
          store.toast("Open a new browser tab to start a second session.")
        }
      />

      <RailButton
        className="mt-auto"
        Icon={IconSidebar}
        title={chatOpen ? "Hide chat (⌘B)" : "Show chat (⌘B)"}
        onClick={onToggleChat}
      />
    </nav>
  );
}

function RailButton({
  Icon,
  title,
  active = false,
  accent = false,
  className = "",
  onClick,
}: {
  Icon: typeof IconPlus;
  title: string;
  active?: boolean;
  accent?: boolean;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
        active ? "bg-elevated shadow-sm" : "hover:bg-hover"
      } ${accent ? "text-accent" : active ? "text-ink" : "text-faint"} ${className}`}
    >
      <Icon size={18} />
    </button>
  );
}
