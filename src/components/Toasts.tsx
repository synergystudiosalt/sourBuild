import { store, useStore } from "../lib/store";
import { IconX } from "./Icons";

/** Transient status messages, bottom-right, newest last. */
export function Toasts() {
  const { toasts } = useStore();
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col gap-1.5">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex max-w-sm items-start gap-2 border-l-2 bg-elevated py-2 pr-2 pl-3 text-xs shadow-xl ${
            t.kind === "error"
              ? "border-bad text-bad"
              : t.kind === "success"
                ? "border-good text-ink"
                : "border-accent text-ink"
          }`}
        >
          <span className="flex-1">{t.message}</span>
          <button
            type="button"
            onClick={() => store.dismissToast(t.id)}
            className="text-faint transition-colors hover:text-ink"
          >
            <IconX size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
