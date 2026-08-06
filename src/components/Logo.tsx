/**
 * The sourBuild mark: a bowl of soup.
 *
 * When `active`, the steam rises and a bubble simmers — the app's single
 * "something is happening" signal, reused in the top bar and the empty state.
 */
export function Logo({
  size = 20,
  active = false,
}: {
  size?: number;
  active?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ overflow: "visible" }}
    >
      <g
        style={
          active
            ? { animation: "steam 2.6s ease-in-out infinite", transformOrigin: "12px 8px" }
            : undefined
        }
        opacity={active ? 1 : 0.9}
      >
        <path d="M12 9c1.4-1.2-1.4-2.6 0-3.8" />
      </g>
      <g
        style={
          active
            ? {
                animation: "steam 2.6s ease-in-out infinite",
                animationDelay: "0.9s",
                transformOrigin: "20px 8px",
              }
            : undefined
        }
        opacity={active ? 1 : 0.9}
      >
        <path d="M20 9c1.4-1.2-1.4-2.6 0-3.8" />
      </g>

      {/* broth */}
      <path d="M6.5 14.5h19" />
      {/* bowl */}
      <path d="M5 14.5a11 11 0 0 0 22 0" fill="currentColor" fillOpacity={0.16} />

      {active && (
        <circle
          cx="16"
          cy="18"
          r="1.5"
          fill="currentColor"
          stroke="none"
          style={{ animation: "simmer 1.8s ease-in-out infinite" }}
        />
      )}
    </svg>
  );
}

export function Wordmark({ active = false }: { active?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-sm tracking-tight">
      <span className="text-accent">
        <Logo size={17} active={active} />
      </span>
      <span className="font-serif">
        sour<span className="text-muted">Build</span>
      </span>
    </span>
  );
}
