import { useState } from "react";
import { getSecrets, setSecrets } from "../lib/settings";
import { store } from "../lib/store";
import { Modal, TextInput } from "./Modal";
import { IconKey, IconTrash } from "./Icons";

const VALID_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Environment variables for the user's app. They are injected into the Pod's
 * process environment on each command, so nothing is written to disk and
 * nothing lands in a project export.
 */
export function SecretsDialog({ onClose }: { onClose: () => void }) {
  const [secrets, setLocal] = useState(() => getSecrets());
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [revealed, setRevealed] = useState<string | null>(null);

  const commit = (next: Record<string, string>) => {
    setLocal(next);
    setSecrets(next);
  };

  const add = () => {
    const key = name.trim();
    if (!VALID_NAME.test(key)) {
      store.toast("Names must look like MY_API_KEY.", "error");
      return;
    }
    commit({ ...secrets, [key]: value });
    setName("");
    setValue("");
  };

  const entries = Object.entries(secrets);

  return (
    <Modal title="Secrets" onClose={onClose} width={520}>
      <p className="mb-4 text-[11px] text-faint">
        Available to your app as environment variables. Stored in this browser
        only — they are never uploaded and never included in a download. Restart
        a running server for changes to apply.
      </p>

      <div className="mb-4 flex gap-2">
        <div className="flex-1">
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="STRIPE_SECRET_KEY"
            spellCheck={false}
          />
        </div>
        <div className="flex-1">
          <TextInput
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="value"
            spellCheck={false}
          />
        </div>
        <button
          type="button"
          onClick={add}
          disabled={!name.trim()}
          className="shrink-0 bg-accent px-3 text-xs text-canvas transition-opacity disabled:opacity-30"
        >
          Add
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-xs text-faint">
          <IconKey size={20} />
          No secrets yet.
        </div>
      ) : (
        <ul className="border-t border-line">
          {entries.map(([key, secret]) => (
            <li key={key} className="flex items-center gap-3 border-b border-line py-2">
              <span className="w-44 shrink-0 truncate font-mono text-xs text-ink">
                {key}
              </span>
              <button
                type="button"
                onClick={() => setRevealed(revealed === key ? null : key)}
                className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-faint transition-colors hover:text-muted"
                title="Click to reveal"
              >
                {revealed === key ? secret : "•".repeat(Math.min(secret.length, 18))}
              </button>
              <button
                type="button"
                title="Remove"
                onClick={() => {
                  const next = { ...secrets };
                  delete next[key];
                  commit(next);
                }}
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
