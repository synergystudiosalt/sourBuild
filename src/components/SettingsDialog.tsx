import { useState } from "react";
import { getSettings, updateSettings } from "../lib/settings";
import { store, useStore } from "../lib/store";
import { Field, Modal, TextInput, Toggle } from "./Modal";

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { phase } = useStore();
  const initial = getSettings();
  const [key, setKey] = useState(initial.browserpodKey);
  const [persist, setPersist] = useState(initial.persistFilesystem);
  const [autoOpen, setAutoOpen] = useState(initial.autoOpenPreview);
  const [wrap, setWrap] = useState(initial.wordWrap);

  const save = () => {
    const keyChanged = key.trim() !== initial.browserpodKey;
    updateSettings({
      browserpodKey: key.trim(),
      persistFilesystem: persist,
      autoOpenPreview: autoOpen,
      wordWrap: wrap,
    });
    // A new key only takes effect on the next boot, so retry immediately if
    // the sandbox never came up.
    if (keyChanged && phase !== "ready") void store.boot();
    onClose();
  };

  return (
    <Modal title="Settings" onClose={onClose}>
      <Field
        label="BrowserPod API key"
        hint="Runs the sandbox in your browser. Free at console.browserpod.io — no card required."
      >
        <TextInput
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="bp_…"
          spellCheck={false}
          autoComplete="off"
        />
      </Field>

      <div className="mb-4 border-t border-line pt-4">
        <Toggle
          checked={persist}
          onChange={setPersist}
          label="Persist the filesystem"
          hint="Keep project files between visits. Takes effect on next boot."
        />
        <Toggle
          checked={autoOpen}
          onChange={setAutoOpen}
          label="Open the preview automatically"
          hint="Switch to Preview when a server starts."
        />
        <Toggle
          checked={wrap}
          onChange={setWrap}
          label="Wrap long lines in the editor"
        />
      </div>

      <div className="flex items-center gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={save}
          className="bg-accent px-3 py-1.5 text-xs text-canvas transition-opacity hover:opacity-90"
        >
          Save
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 text-xs text-faint transition-colors hover:text-ink"
        >
          Cancel
        </button>
      </div>
    </Modal>
  );
}
