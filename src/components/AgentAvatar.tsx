/**
 * The agent's face.
 *
 * A rosette of bubbles rather than a logo: it ties back to the soup-bowl mark,
 * and because it is drawn from primitives it can carry state. Idle it sits
 * still and desaturated; thinking, the whole rosette turns while each bubble
 * swells on a staggered wave and one rises out of the centre.
 */

const BUBBLES = [
  { cx: 12, cy: 5.6, r: 2.5, delay: 0 },
  { cx: 18.1, cy: 9.2, r: 2.2, delay: 0.14 },
  { cx: 18.1, cy: 16.2, r: 2.5, delay: 0.28 },
  { cx: 12, cy: 19.8, r: 2.2, delay: 0.42 },
  { cx: 5.9, cy: 16.2, r: 2.5, delay: 0.56 },
  { cx: 5.9, cy: 9.2, r: 2.2, delay: 0.7 },
];

export function AgentAvatar({
  size = 26,
  thinking = false,
}: {
  size?: number;
  thinking?: boolean;
}) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg"
      style={{
        width: size,
        height: size,
        background: thinking
          ? "color-mix(in srgb, var(--color-agent) 14%, transparent)"
          : "var(--color-panel)",
        transition: "background 300ms ease",
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        width={size * 0.74}
        height={size * 0.74}
        style={{
          color: "var(--color-agent)",
          transformOrigin: "50% 50%",
          animation: thinking ? "spin 6s linear infinite" : undefined,
          opacity: thinking ? 1 : 0.55,
          transition: "opacity 300ms ease",
        }}
      >
        {BUBBLES.map((b, i) => (
          <circle
            key={i}
            cx={b.cx}
            cy={b.cy}
            r={b.r}
            fill="currentColor"
            style={{
              transformOrigin: `${b.cx}px ${b.cy}px`,
              animation: thinking
                ? `simmer 1.5s ease-in-out ${b.delay}s infinite`
                : undefined,
              opacity: thinking ? undefined : 0.75,
            }}
          />
        ))}

        {/* The centre bubble rises and fades, like something coming to a boil. */}
        {thinking && (
          <circle
            cx="12"
            cy="12.7"
            r="2"
            fill="currentColor"
            style={{ animation: "rise 2.1s ease-in-out infinite" }}
          />
        )}
      </svg>
    </span>
  );
}
