import { useState } from "react";
import type { ToolCall } from "../lib/types";
import { ToolChip, ToolIcon } from "./ToolChip";
import { IconChevron } from "./Icons";

/**
 * A run of consecutive tool calls, folded into one line.
 *
 * A turn can fire a dozen tools; showing each one inline buries the prose that
 * matters. The stack of icons keeps the shape of the work visible while it
 * stays out of the way, and expands to the full rows on demand.
 */
export function ActionGroup({ calls }: { calls: ToolCall[] }) {
  const [open, setOpen] = useState(false);
  const running = calls.some((c) => c.status === "running");
  // Live tools stay visible without a click; the scan animation is the signal.
  const expanded = open || running;
  const failed = calls.filter((c) => c.status === "error").length;

  if (calls.length === 1) return <ToolChip call={calls[0]} />;

  return (
    <div className="my-1.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="group flex w-full items-center gap-2 py-0.5 text-left"
      >
        <span className="flex shrink-0 items-center">
          {calls.slice(0, 8).map((call, i) => (
            <span
              key={call.id}
              className={`flex h-5 w-5 items-center justify-center border border-line bg-elevated ${
                i > 0 ? "-ml-px" : ""
              } ${call.status === "error" ? "text-bad" : "text-faint"}`}
            >
              <ToolIcon name={call.name} />
            </span>
          ))}
        </span>

        <span className="text-xs text-faint transition-colors group-hover:text-muted">
          {calls.length} actions
          {failed > 0 && (
            <span className="ml-1.5 text-bad">· {failed} failed</span>
          )}
        </span>

        <IconChevron
          size={11}
          className={`shrink-0 text-faint transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-1">
          {calls.map((call) => (
            <ToolChip key={call.id} call={call} />
          ))}
        </div>
      )}
    </div>
  );
}
