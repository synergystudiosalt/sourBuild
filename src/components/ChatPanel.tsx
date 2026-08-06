import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { store, useStore } from "../lib/store";
import { renderMarkdown } from "../lib/markdown";
import { MODEL_OPTIONS, type ChatMessage, type ModelTier } from "../lib/types";
import { Logo } from "./Logo";
import { ToolChip } from "./ToolChip";
import { IconArrowUp, IconChevron, IconPlus, IconStop } from "./Icons";

export function ChatPanel() {
  const { messages, busy } = useStore();
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follow the stream, but stop fighting the user once they scroll up.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  const last = messages.at(-1);
  const thinking = busy && last?.role === "assistant" && last.blocks.length === 0;

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <div
        ref={scroller}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto px-5 py-5"
      >
        {messages.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="mx-auto max-w-2xl">
            {messages.map((m) => (
              <MessageView key={m.id} message={m} streaming={busy && m.pending === true} />
            ))}
            {thinking && <Thinking />}
          </div>
        )}
      </div>
      <Composer />
    </div>
  );
}

/** The bowl simmers while we wait for the first token. */
function Thinking() {
  return (
    <div className="flex items-center gap-2 py-1 text-xs text-faint">
      <span className="text-accent">
        <Logo size={15} active />
      </span>
      Thinking
      <span className="flex gap-0.5">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-0.5 w-0.5 bg-faint"
            style={{
              animation: "simmer 1.4s ease-in-out infinite",
              animationDelay: `${i * 0.18}s`,
            }}
          />
        ))}
      </span>
    </div>
  );
}

const STARTERS = [
  "Build a snake game with a scoreboard",
  "An Express API with three CRUD routes",
  "A markdown notes app that saves locally",
];

function EmptyState() {
  return (
    <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center text-center">
      <span className="text-accent">
        <Logo size={34} />
      </span>
      <h1 className="mt-4 text-xl">What should we build?</h1>
      <p className="mt-1 text-xs text-faint">
        It gets written, installed and run right here in your browser.
      </p>
      <div className="mt-7 flex w-full flex-col items-stretch">
        {STARTERS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void store.send(s)}
            className="border-l-2 border-transparent py-1.5 pl-3 text-left text-xs text-faint transition-colors hover:border-accent hover:text-ink"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageView({
  message,
  streaming,
}: {
  message: ChatMessage;
  streaming: boolean;
}) {
  if (message.role === "user") {
    const text = message.blocks
      .map((b) => (b.kind === "text" ? b.text : ""))
      .join("");
    return (
      <div className="mb-5 border-l-2 border-accent pl-3 text-sm whitespace-pre-wrap">
        {text}
      </div>
    );
  }

  const lastBlock = message.blocks.at(-1);

  return (
    <div className="mb-6 text-sm">
      {message.blocks.map((block, i) =>
        block.kind === "text" ? (
          block.text.trim() ? (
            <div
              key={i}
              // Caret only on the block currently being written into.
              className={`msg-prose ${
                streaming && block === lastBlock ? "streaming" : ""
              }`}
              // renderMarkdown escapes its input before adding any markup.
              dangerouslySetInnerHTML={{ __html: renderMarkdown(block.text) }}
            />
          ) : null
        ) : (
          <ToolChip key={block.call.id} call={block.call} />
        ),
      )}

      {message.error && (
        <div className="mt-2 border-l-2 border-bad bg-bad/5 px-3 py-2 text-xs text-bad">
          {message.error}
        </div>
      )}

      {!message.pending && message.durationMs != null && (
        <div className="mt-2 text-xs text-faint">
          Worked for {formatDuration(message.durationMs)}
        </div>
      )}
    </div>
  );
}

function formatDuration(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
}

/* ------------------------------------------------------------------ *
 * Composer
 * ------------------------------------------------------------------ */

function Composer() {
  const { busy, tier } = useStore();
  const [value, setValue] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  // Focus the composer from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "/") {
        e.preventDefault();
        textarea.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = () => {
    const text = value.trim();
    if (!text || busy) return;
    setValue("");
    void store.send(text);
  };

  return (
    <div className="px-5 pb-5">
      <div className="mx-auto max-w-2xl border border-line bg-elevated transition-colors focus-within:border-faint">
        <textarea
          ref={textarea}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          placeholder="Describe what to build…"
          className="w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-sm outline-none placeholder:text-faint"
        />

        <div className="flex items-center gap-1 px-1.5 pb-1.5">
          <button
            type="button"
            title="New session"
            onClick={() => store.clearChat()}
            className="p-1.5 text-faint transition-colors hover:text-ink"
          >
            <IconPlus size={14} />
          </button>

          <TierPicker tier={tier} />

          <div className="ml-auto">
            {busy ? (
              <button
                type="button"
                onClick={() => store.stop()}
                title="Stop"
                className="bg-hover p-1.5 text-ink transition-colors hover:bg-line"
              >
                <IconStop size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!value.trim()}
                title="Send"
                className="bg-accent p-1.5 text-canvas transition-opacity disabled:opacity-25"
              >
                <IconArrowUp size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TierPicker({ tier }: { tier: ModelTier }) {
  const [open, setOpen] = useState(false);
  const current = MODEL_OPTIONS.find((o) => o.tier === tier) ?? MODEL_OPTIONS[1];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 px-1.5 py-1.5 text-xs text-faint transition-colors hover:text-ink"
      >
        {current.label}
        <IconChevron size={11} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-0 z-20 mb-1 w-52 border border-line bg-elevated shadow-2xl">
            {MODEL_OPTIONS.map((o) => (
              <button
                key={o.tier}
                type="button"
                onClick={() => {
                  store.setTier(o.tier);
                  setOpen(false);
                }}
                className={`block w-full border-l-2 px-2.5 py-1.5 text-left transition-colors hover:bg-hover ${
                  o.tier === tier
                    ? "border-accent text-ink"
                    : "border-transparent text-muted"
                }`}
              >
                <div className="text-xs">{o.label}</div>
                <div className="text-[11px] text-faint">{o.hint}</div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
