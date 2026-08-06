import { Pod, PROJECT_DIR, shellQuote } from "./pod";

/**
 * Project snapshots, taken before each agent turn so a bad run can be undone.
 *
 * Snapshots are copied inside the Pod's own filesystem rather than pulled into
 * browser storage: a copy is one `cp` and costs no quota, and the data never
 * has to cross the JS boundary. node_modules is excluded — it is large and
 * reproducible from a lockfile.
 */

const CHECKPOINT_DIR = "/checkpoints";
const META_KEY = "sourbuild.checkpoints.v1";
const MAX_CHECKPOINTS = 12;

export interface Checkpoint {
  id: string;
  label: string;
  createdAt: number;
}

export function listCheckpoints(): Checkpoint[] {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function saveMeta(entries: Checkpoint[]) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(entries));
  } catch {
    /* non-fatal */
  }
}

export async function createCheckpoint(
  pod: Pod,
  label: string,
): Promise<Checkpoint | null> {
  if (!pod.isBooted) return null;

  const id = `cp_${Date.now().toString(36)}`;
  const target = `${CHECKPOINT_DIR}/${id}`;

  const { exitCode } = await pod.exec(
    `mkdir -p ${shellQuote(target)} && ` +
      `cd ${shellQuote(PROJECT_DIR)} && ` +
      // tar is the portable way to copy a tree with exclusions in one pass.
      `tar -cf - --exclude=node_modules --exclude=.git --exclude=dist . | ` +
      `tar -xf - -C ${shellQuote(target)}`,
    { timeoutMs: 120_000 },
  );
  if (exitCode !== 0) return null;

  const entry: Checkpoint = { id, label, createdAt: Date.now() };
  const entries = [entry, ...listCheckpoints()];

  // Drop the oldest beyond the cap, and reclaim their disk.
  const kept = entries.slice(0, MAX_CHECKPOINTS);
  for (const stale of entries.slice(MAX_CHECKPOINTS)) {
    await pod.exec(`rm -rf ${shellQuote(`${CHECKPOINT_DIR}/${stale.id}`)}`);
  }

  saveMeta(kept);
  return entry;
}

export async function restoreCheckpoint(pod: Pod, id: string): Promise<boolean> {
  const source = `${CHECKPOINT_DIR}/${id}`;
  const { exitCode } = await pod.exec(
    `test -d ${shellQuote(source)} && ` +
      // Clear the project (including dotfiles) but keep node_modules, so a
      // restore doesn't force a full reinstall.
      `cd ${shellQuote(PROJECT_DIR)} && ` +
      `find . -mindepth 1 -maxdepth 1 -not -name node_modules -exec rm -rf {} + && ` +
      `cp -a ${shellQuote(source)}/. ${shellQuote(PROJECT_DIR)}/`,
    { timeoutMs: 120_000 },
  );
  return exitCode === 0;
}

export async function deleteCheckpoint(pod: Pod, id: string) {
  await pod.exec(`rm -rf ${shellQuote(`${CHECKPOINT_DIR}/${id}`)}`);
  saveMeta(listCheckpoints().filter((c) => c.id !== id));
}
