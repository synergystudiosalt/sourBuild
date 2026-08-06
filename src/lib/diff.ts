/**
 * Line diff for reviewing what the agent changed.
 *
 * Standard LCS, with a size guard: whole-file rewrites are common here and an
 * O(n·m) table over two large files would block the main thread. Past the
 * threshold we report a wholesale replacement instead, which is honest and
 * cheap.
 */

export interface DiffLine {
  kind: "add" | "remove" | "context";
  text: string;
  /** Line number in the new file for adds/context, old file for removes. */
  number: number;
}

const MAX_CELLS = 4_000_000; // ~2000x2000 lines
const CONTEXT = 2;

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");

  if (a.length * b.length > MAX_CELLS) {
    return [
      ...a.map((text, i) => ({ kind: "remove" as const, text, number: i + 1 })),
      ...b.map((text, i) => ({ kind: "add" as const, text, number: i + 1 })),
    ];
  }

  // lcs[i][j] = length of the longest common subsequence of a[i:] and b[j:].
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "context", text: a[i], number: j + 1 });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ kind: "remove", text: a[i], number: i + 1 });
      i++;
    } else {
      out.push({ kind: "add", text: b[j], number: j + 1 });
      j++;
    }
  }
  while (i < a.length) out.push({ kind: "remove", text: a[i], number: ++i });
  while (j < b.length) out.push({ kind: "add", text: b[j], number: ++j });

  return collapse(out);
}

/** Drops runs of unchanged lines far from any edit. */
function collapse(lines: DiffLine[]): DiffLine[] {
  const keep = new Set<number>();
  lines.forEach((line, index) => {
    if (line.kind === "context") return;
    for (
      let k = Math.max(0, index - CONTEXT);
      k <= Math.min(lines.length - 1, index + CONTEXT);
      k++
    ) {
      keep.add(k);
    }
  });

  const out: DiffLine[] = [];
  let skipping = false;
  lines.forEach((line, index) => {
    if (keep.has(index)) {
      out.push(line);
      skipping = false;
    } else if (!skipping) {
      // One marker per elided run.
      out.push({ kind: "context", text: "⋯", number: 0 });
      skipping = true;
    }
  });
  return out;
}

export function countChanges(lines: DiffLine[]) {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "add") added++;
    else if (line.kind === "remove") removed++;
  }
  return { added, removed };
}
