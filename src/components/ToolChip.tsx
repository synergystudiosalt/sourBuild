import { useState } from "react";
import type { ToolCall } from "../lib/types";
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
};

function ToolIcon({ name }: { name: ToolCall["name"] }) {
  switch (name) {
    case "run_command":
      return <IconTerminal size={12} />;
    case "start_dev_server":
      return <IconMonitor size={12} />;
    case "delete_file":
      return <IconTrash size={12} />;
    case "list_files":
      return <IconFiles size={12} />;
    default:
      return <IconFile size={12} />;
  }
}

/** One tool invocation: a single line, expandable to its output. */
export function ToolChip({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false);
  const hasBody = Boolean(call.result);
  const running = call.status === "running";

  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => hasBody && setOpen(!open)}
        className={`relative flex w-full items-center gap-2 overflow-hidden border-l-2 py-1 pr-2 pl-2.5 text-left transition-colors ${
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
          {call.status === "error" ? <IconX size={12} /> : <ToolIcon name={call.name} />}
        </span>

        <span className="shrink-0 text-xs text-faint">{VERBS[call.name]}</span>

        <span className="truncate font-mono text-xs text-muted">{call.subject}</span>

        {(call.added ?? 0) > 0 && (
          <span className="shrink-0 font-mono text-xs text-good">+{call.added}</span>
        )}
        {(call.removed ?? 0) > 0 && (
          <span className="shrink-0 font-mono text-xs text-bad">−{call.removed}</span>
        )}

        {hasBody && (
          <IconChevron
            size={11}
            className={`ml-auto shrink-0 text-faint transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
      </button>

      {open && call.result && (
        <pre className="mt-px max-h-80 overflow-auto border-l-2 border-line bg-canvas px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted">
          {call.result}
        </pre>
      )}
    </div>
  );
}
