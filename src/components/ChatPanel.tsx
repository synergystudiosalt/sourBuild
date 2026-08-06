import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { store, useStore } from "../lib/store";
import { renderMarkdown } from "../lib/markdown";
import { MODEL_OPTIONS, type ChatMessage, type ModelTier } from "../lib/types";
import { AgentAvatar } from "./AgentAvatar";
import { ActionGroup } from "./ActionGroup";
import { ToolChip } from "./ToolChip";
import { SubAgents } from "./SubAgents";
import { PublishCard } from "./PublishCard";
import { CheckpointRow, relativeTime } from "./CheckpointRow";
import {
  IconArrowUp,
  IconChevron,
  IconFrame,
  IconMic,
  IconPlus,
  IconSquares,
  IconStop,
} from "./Icons";

export function ChatPanel() {
  const { messages, busy, checkpoints, previews } = useStore();
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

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
  const latestCheckpoint = checkpoints[0];

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <div
        ref={scroller}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto px-4 py-5"
      >
        {messages.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="mx-auto max-w-2xl">
            {previews.length > 0 && <PublishedRow />}

            {messages.map((m) => (
              <MessageView
                key={m.id}
                message={m}
                streaming={busy && m.pending === true}
              />
            ))}

            {thinking && (
              <div className="flex items-center gap-2.5 py-1.5">
                <AgentAvatar size={28} thinking />
                <span className="text-[15px] text-muted">Thinking..</span>
              </div>
            )}

            {latestCheckpoint && !busy && (
              <CheckpointRow
                checkpoint={latestCheckpoint}
                onRestore={() => void store.restoreCheckpoint(latestCheckpoint.id)}
              />
            )}
          </div>
        )}
      </div>
      <Composer />
    </div>
  );
}

/** Mirrors the reference UI's deploy banner at the top of the transcript. */
function PublishedRow() {
  const { checkpoints } = useStore();
  const [open, setOpen] = useState(false);
  const at = checkpoints.at(-1)?.createdAt;

  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-elevated px-3.5 py-3 text-left transition-colors hover:bg-hover"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-good/12 text-good">
          <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden>
            <path
              d="M5 12.5 10 17.5 19 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="min-w-0 flex-1 truncate text-[15px] text-ink">
          Your app is running{at ? ` — started ${relativeTime(at)}` : ""}
        </span>
        <IconChevron
          size={14}
          className={`shrink-0 text-faint transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <PublishCard suggestedName="awesome-wow" />}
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
      <AgentAvatar size={50} />
      <h1 className="mt-4 text-xl font-semibold text-ink">What should we build?</h1>
      <p className="mt-2 text-[15px] text-muted">
        It gets written, installed and run right here in your browser.
      </p>
      <div className="mt-7 flex w-full flex-col gap-2">
        {STARTERS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void store.send(s)}
            className="rounded-xl border border-line bg-elevated px-3.5 py-3 text-left text-[15px] text-muted transition-colors hover:bg-hover hover:text-ink"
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
      <div className="mb-1 flex flex-col items-end">
        <div className="max-w-[80%] rounded-2xl bg-accent-soft px-4 py-2.5 text-[15px] whitespace-pre-wrap text-ink">
          {text}
        </div>
        <span className="mt-1.5 mb-5 text-[13px] text-faint">Just now</span>
      </div>
    );
  }

  // Consecutive tool calls collapse into one "N actions" row.
  const groups = groupBlocks(message.blocks);
  const lastBlock = message.blocks.at(-1);

  return (
    <div className="mb-6 text-[15px]">
      {groups.map((group, i) => {
        if (group.kind === "text") {
          if (!group.block.text.trim()) return null;
          // A short gerund line is a status beat, not prose.
          if (isStepLine(group.block.text)) {
            return (
              <div
                key={i}
                className="flex items-center gap-2.5 py-1.5 text-[15px] text-muted"
              >
                <AgentAvatar size={22} thinking={streaming} />
                {group.block.text.trim()}
              </div>
            );
          }
          return (
            <div
              key={i}
              className={`msg-prose ${
                streaming && group.block === lastBlock ? "streaming" : ""
              }`}
              // renderMarkdown escapes its input before adding any markup.
              dangerouslySetInnerHTML={{
                __html: renderMarkdown(group.block.text),
              }}
            />
          );
        }
        if (group.kind === "subagents") {
          return <SubAgents key={i} runs={group.block.runs} />;
        }
        return group.calls.length === 1 ? (
          <ToolChip key={i} call={group.calls[0]} />
        ) : (
          <ActionGroup key={i} calls={group.calls} />
        );
      })}

      {message.error && (
        <div className="mt-2.5 rounded-lg border border-bad/30 bg-bad/6 px-3 py-2 text-[13px] text-bad">
          {message.error}
        </div>
      )}

      {!message.pending && message.durationMs != null && (
        <div className="mt-2.5 text-[13px] text-faint">
          Worked for {formatDuration(message.durationMs)}
        </div>
      )}
    </div>
  );
}

type Group =
  | { kind: "text"; block: Extract<ChatMessage["blocks"][number], { kind: "text" }> }
  | {
      kind: "subagents";
      block: Extract<ChatMessage["blocks"][number], { kind: "subagents" }>;
    }
  | { kind: "tools"; calls: Extract<ChatMessage["blocks"][number], { kind: "tool" }>["call"][] };

/** Folds runs of consecutive tool blocks together. */
function groupBlocks(blocks: ChatMessage["blocks"]): Group[] {
  const out: Group[] = [];
  for (const block of blocks) {
    if (block.kind === "tool") {
      const last = out.at(-1);
      if (last?.kind === "tools") last.calls.push(block.call);
      else out.push({ kind: "tools", calls: [block.call] });
    } else if (block.kind === "subagents") {
      out.push({ kind: "subagents", block });
    } else {
      out.push({ kind: "text", block });
    }
  }
  return out;
}

const STEP_LINE = /^[A-Z][a-z]+ing\b[^.!?\n]{0,60}$/;

function isStepLine(text: string) {
  const trimmed = text.trim();
  return !trimmed.includes("\n") && STEP_LINE.test(trimmed);
}

function formatDuration(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/* ------------------------------------------------------------------ *
 * Composer
 * ------------------------------------------------------------------ */

function Composer() {
  const { busy, tier } = useStore();
  const [value, setValue] = useState("");
  const [plan, setPlan] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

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
    // Plan mode asks for the approach first instead of building straight away.
    store.send(
      plan
        ? `${text}\n\n(Plan mode: outline your approach and wait for approval before writing any files.)`
        : text,
    );
  };

  return (
    <div className="px-4 pb-4">
      <div className="mx-auto max-w-2xl rounded-2xl border border-line bg-elevated shadow-sm transition-colors focus-within:border-faint">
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
          placeholder="Message Agent..."
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-[15px] outline-none placeholder:text-faint"
        />

        <div className="flex items-center gap-1 px-2.5 pb-2.5">
          <IconButton title="New session" onClick={() => store.clearChat()}>
            <IconPlus size={18} />
          </IconButton>
          <IconButton
            title="Attach a screenshot"
            onClick={() =>
              store.toast("Image input isn't wired up yet.", "info")
            }
          >
            <IconFrame size={17} />
          </IconButton>

          <div className="ml-auto flex items-center gap-2">
            <TierPicker tier={tier} />

            <button
              type="button"
              onClick={() => setPlan((v) => !v)}
              title="Plan first, then build"
              className={`flex h-7 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${
                plan
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line text-muted hover:bg-hover"
              }`}
            >
              <span
                className={`h-3.5 w-3.5 rounded-full border transition-colors ${
                  plan ? "border-accent bg-accent" : "border-faint"
                }`}
              />
              Plan
            </button>

            <IconButton
              title="Dictate"
              onClick={() => store.toast("Voice input isn't wired up yet.", "info")}
            >
              <IconMic size={17} />
            </IconButton>

            {busy ? (
              <button
                type="button"
                onClick={() => store.stop()}
                title="Stop"
                className="flex h-7.5 w-7.5 items-center justify-center rounded-lg bg-ink text-canvas transition-opacity hover:opacity-85"
              >
                <IconStop size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!value.trim()}
                title="Send"
                className="flex h-7.5 w-7.5 items-center justify-center rounded-lg bg-ink text-canvas transition-opacity disabled:opacity-25"
              >
                <IconArrowUp size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function IconButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="rounded-lg p-1.5 text-faint transition-colors hover:bg-hover hover:text-ink"
    >
      {children}
    </button>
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
        title="Agent model"
        className="flex h-7 items-center gap-1.5 rounded-full bg-panel px-3 text-[13px] text-muted transition-colors hover:bg-hover hover:text-ink"
      >
        <IconSquares size={12} className="text-faint" />
        {current.label}
        <IconChevron size={12} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 bottom-full z-20 mb-1.5 w-56 overflow-hidden rounded-xl border border-line bg-elevated shadow-lg">
            {MODEL_OPTIONS.map((o) => (
              <button
                key={o.tier}
                type="button"
                onClick={() => {
                  store.setTier(o.tier);
                  setOpen(false);
                }}
                className={`block w-full px-3 py-2 text-left transition-colors hover:bg-hover ${
                  o.tier === tier ? "bg-accent-soft" : ""
                }`}
              >
                <div
                  className={`text-xs font-medium ${
                    o.tier === tier ? "text-accent" : "text-ink"
                  }`}
                >
                  {o.label}
                </div>
                <div className="text-[11px] text-muted">{o.hint}</div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
