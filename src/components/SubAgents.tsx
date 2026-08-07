import type { SubAgentRun } from "../lib/types";
import { IconCheckCircle, IconX } from "./Icons";

/**
 * Live view of delegated workers.
 *
 * Each row is its own progress track: the bar has no meaningful percentage
 * (a worker doesn't know how many steps it needs), so it animates as an
 * indeterminate sweep and the step count carries the real information.
 */
export function SubAgents({ runs }: { runs: SubAgentRun[] }) {
  const done = runs.filter((r) => r.status !== "running").length;

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-line bg-elevated">
      <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
        <span className="flex items-center gap-1.5">
          {/* Three dots orbiting: the batch is alive. */}
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-2 w-2 rounded-full bg-accent"
              style={{
                animation: "simmer 1.3s ease-in-out infinite",
                animationDelay: `${i * 0.16}s`,
                opacity: done === runs.length ? 0.3 : 1,
              }}
            />
          ))}
        </span>
        <span className="text-[13px] text-ink">
          {done === runs.length
            ? `${runs.length} agents finished`
            : `${runs.length} agents working in parallel`}
        </span>
        <span className="ml-auto text-[12px] text-faint">
          {done}/{runs.length}
        </span>
      </div>

      <div>
        {runs.map((run) => (
          <SubAgentRow key={run.id} run={run} />
        ))}
      </div>
    </div>
  );
}

function SubAgentRow({ run }: { run: SubAgentRun }) {
  const running = run.status === "running";

  return (
    <div className="border-b border-line px-3.5 py-2.5 last:border-b-0">
      <div className="flex items-center gap-2.5">
        <span
          className={
            run.status === "error"
              ? "text-bad"
              : running
                ? "text-accent"
                : "text-good"
          }
        >
          {run.status === "error" ? (
            <IconX size={13} />
          ) : running ? (
            <span
              className="block h-2.5 w-2.5 rounded-full border-2 border-current border-t-transparent"
              style={{ animation: "spin 0.9s linear infinite" }}
            />
          ) : (
            <IconCheckCircle size={13} />
          )}
        </span>

        <span className="truncate text-[13px] text-ink">{run.title}</span>

        <span className="ml-auto shrink-0 font-mono text-[12px] text-faint">
          {run.steps} {run.steps === 1 ? "step" : "steps"}
        </span>
      </div>

      <div className="mt-1.5 truncate pl-6 font-mono text-[12px] text-faint">
        {run.summary ?? run.activity}
      </div>

      {running && (
        <div className="relative mt-2 ml-6 h-px overflow-hidden bg-line">
          <span
            className="absolute inset-y-0 w-1/3 bg-accent"
            style={{ animation: "scan 1.6s ease-in-out infinite" }}
          />
        </div>
      )}
    </div>
  );
}
