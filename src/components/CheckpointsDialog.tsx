import { store, useStore } from "../lib/store";
import { Modal } from "./Modal";
import { IconHistory, IconTrash } from "./Icons";

export function CheckpointsDialog({ onClose }: { onClose: () => void }) {
  const { checkpoints, files } = useStore();

  return (
    <Modal title="Checkpoints" onClose={onClose} width={520}>
      <p className="mb-4 text-[11px] text-faint">
        A snapshot is taken before each request, so any change the agent makes
        can be undone. node_modules is excluded and left in place on restore.
      </p>

      <button
        type="button"
        disabled={files.length === 0}
        onClick={() => void store.snapshot("Manual checkpoint")}
        className="mb-4 border border-line px-2.5 py-1.5 text-xs text-ink transition-colors hover:bg-hover disabled:opacity-40"
      >
        Snapshot now
      </button>

      {checkpoints.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-xs text-faint">
          <IconHistory size={20} />
          No checkpoints yet.
        </div>
      ) : (
        <ul className="border-t border-line">
          {checkpoints.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 border-b border-line py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs text-ink">{c.label}</div>
                <div className="text-[11px] text-faint">
                  {new Date(c.createdAt).toLocaleString()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  void store.restoreCheckpoint(c.id);
                  onClose();
                }}
                className="shrink-0 border border-line px-2 py-1 text-[11px] text-ink transition-colors hover:bg-hover"
              >
                Restore
              </button>
              <button
                type="button"
                title="Delete"
                onClick={() => void store.deleteCheckpoint(c.id)}
                className="shrink-0 p-1 text-faint transition-colors hover:text-bad"
              >
                <IconTrash size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
