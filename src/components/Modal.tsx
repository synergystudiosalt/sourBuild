import { useEffect, type ReactNode } from "react";
import { IconX } from "./Icons";

/** Centred dialog. Escape closes; the backdrop click closes. */
export function Modal({
  title,
  onClose,
  children,
  width = 480,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width, maxWidth: "92vw" }}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[76vh] overflow-y-auto border border-line bg-elevated shadow-2xl"
      >
        <div className="flex items-center border-b border-line px-4 py-3">
          <h2 className="font-serif text-[16px] font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto text-faint transition-colors hover:text-ink"
          >
            <IconX size={15} />
          </button>
        </div>
        <div className="px-4 py-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="mb-4 block">
      <span className="text-xs text-ink">{label}</span>
      {hint && <span className="mt-0.5 block text-[11px] text-faint">{hint}</span>}
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink outline-none transition-colors focus:border-accent placeholder:text-faint"
    />
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="mb-3 flex w-full items-start gap-2.5 text-left"
    >
      <span
        className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center border transition-colors ${
          checked ? "border-accent bg-accent" : "border-line"
        }`}
      >
        {checked && (
          <svg viewBox="0 0 12 12" className="h-2.5 w-2.5 text-canvas" aria-hidden>
            <path
              d="M2.5 6.2 5 8.5l4.5-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      <span>
        <span className="block text-xs text-ink">{label}</span>
        {hint && <span className="block text-[11px] text-faint">{hint}</span>}
      </span>
    </button>
  );
}
