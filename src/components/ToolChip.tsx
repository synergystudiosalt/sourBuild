import { useState } from "react";
import type { ToolCall } from "../lib/types";
import type { DiffLine } from "../lib/diff";
import {
  IconChevron,
  IconFile,
  IconFiles,
  IconMonitor,
  IconTerminal,
  IconTrash,
  IconX,
} from "./Icons";

const VERBS: Record<ToolCall["name"], string> = {
  write_file: "Edited",
  read_file: "Read",
  list_files: "Listed",
  delete_file: "Deleted",
  run_command: "Ran",
  start_dev_server: "Started",
  // Handled by the loop, never rendered as a chip — kept for exhaustiveness.
  delegate: "Delegated",
};

export function ToolIcon({ name }: { name: ToolCall["name"] }) {
  switch (name) {
    case "run_command":
      return <IconTerminal size={13} />;
    case "start_dev_server":
      return <IconMonitor size={13} />;
    case "delete_file":
      return <IconTrash size={13} />;
    case "list_files":
      return <IconFiles size={13} />;
    default:
      return <IconFile size={13} />;
  }
}

/** Unified diff, gutter line numbers on the left. */
function DiffView({ lines }: { lines: DiffLine[] }) {
  return (
    <div className="mt-px max-h-80 overflow-auto border-l-2 border-line bg-canvas py-2 font-mono text-[12px] leading-relaxed">
      {lines.map((line, i) => (
        <div
          key={i}
          className={`flex ${
            line.kind === "add"
              ? "bg-good/10 text-good"
              : line.kind === "remove"
                ? "bg-bad/10 text-bad"
                : "text-faint"
          }`}
        >
          <span className="w-9 shrink-0 pr-2 text-right text-faint select-none">
            {line.number || ""}
          </span>
          <span className="w-3 shrink-0 select-none">
            {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
          </span>
          <span className="pr-3 whitespace-pre-wrap">{line.text || " "}</span>
        </div>
      ))}
    </div>
  );
}

/** One tool invocation: a single line, expandable to its output. */
export function ToolChip({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false);
  const hasBody = Boolean(call.result);
  const running = call.status === "running";

  return (
    <div className="my-1.5">
      <button
        type="button"
        onClick={() => hasBody && setOpen(!open)}
        className={`relative flex w-full items-center gap-2.5 overflow-hidden border-l-2 py-1.5 pr-2.5 pl-3 text-left text-[13px] transition-colors ${
          call.status === "error"
            ? "border-bad bg-bad/5"
            : running
              ? "border-accent"
              : "border-line"
        } ${hasBody ? "cursor-pointer hover:bg-hover" : "cursor-default"}`}
      >
        {/* A light sweeps across the row for as long as the tool runs. */}
        {running && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-accent/12 to-transparent"
            style={{ animation: "scan 1.4s ease-in-out infinite" }}
          />
        )}

        <span
          className={
            call.status === "error"
              ? "text-bad"
              : running
                ? "text-accent"
                : "text-faint"
          }
        >
          {call.status === "error" ? <IconX size={13} /> : <ToolIcon name={call.name} />}
        </span>

        <span className="shrink-0 text-[13px] text-faint">{VERBS[call.name]}</span>

        <span className="truncate font-mono text-[13px] text-muted">{call.subject}</span>

        {(call.added ?? 0) > 0 && (
          <span className="shrink-0 font-mono text-[13px] text-good">+{call.added}</span>
        )}
        {(call.removed ?? 0) > 0 && (
          <span className="shrink-0 font-mono text-[13px] text-bad">−{call.removed}</span>
        )}

        {hasBody && (
          <IconChevron
            size={12}
            className={`ml-auto shrink-0 text-faint transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
      </button>

      {open &&
        (call.diff?.length ? (
          <DiffView lines={call.diff} />
        ) : call.result ? (
          <pre className="mt-px max-h-80 overflow-auto border-l-2 border-line bg-canvas px-3 py-2.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-muted">
            {call.result}
          </pre>
        ) : null)}
    </div>
  );
}
