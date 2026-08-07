import type { Checkpoint } from "../lib/runtime/checkpoints";
import { IconCheckCircle } from "./Icons";

/** Coarse on purpose — the row is a reassurance, not a timestamp. */
export function relativeTime(at: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 30) return plural(days, "day");
  const months = Math.floor(days / 30);
  if (months < 12) return plural(months, "month");
  return plural(Math.floor(months / 12), "year");
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

/** Marks the snapshot taken before the turn, and offers to go back to it. */
export function CheckpointRow({
  checkpoint,
  onRestore,
}: {
  checkpoint: Checkpoint;
  onRestore: () => void;
}) {
  return (
    <div className="group mt-3 flex items-center gap-2.5 text-[13px] text-faint">
      <IconCheckCircle size={13} />
      <span>Checkpoint made {relativeTime(checkpoint.createdAt)}</span>
      <button
        type="button"
        onClick={onRestore}
        className="opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink"
      >
        Restore
      </button>
    </div>
  );
}
