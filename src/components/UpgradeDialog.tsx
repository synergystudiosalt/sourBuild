import { useState } from "react";
import { getProviderKeys, setProviderKeys, type ProviderKeys } from "../lib/settings";
import { store } from "../lib/store";
import type { ProviderId } from "../lib/types";
import { Modal, TextInput } from "./Modal";

const PROVIDERS: {
  id: ProviderId;
  label: string;
  where: string;
  url: string;
  placeholder: string;
}[] = [
  {
    id: "gemini",
    label: "Google Gemini",
    where: "aistudio.google.com/apikey",
    url: "https://aistudio.google.com/apikey",
    placeholder: "AIza…",
  },
  {
    id: "cerebras",
    label: "Cerebras",
    where: "cloud.cerebras.ai",
    url: "https://cloud.cerebras.ai",
    placeholder: "csk-…",
  },
  {
    id: "groq",
    label: "Groq",
    where: "console.groq.com/keys",
    url: "https://console.groq.com/keys",
    placeholder: "gsk_…",
  },
  {
    id: "mistral",
    label: "Mistral",
    where: "console.mistral.ai",
    url: "https://console.mistral.ai",
    placeholder: "…",
  },
];

/**
 * "Upgrade" here means bring your own key, not a paid plan.
 *
 * Without one you share this deployment's pooled keys — and their rate limits
 * — with every other visitor. Your own key is tried first, so you get that
 * provider's full free quota to yourself.
 */
export function UpgradeDialog({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<ProviderKeys>(() => getProviderKeys());

  const save = () => {
    const cleaned: ProviderKeys = {};
    for (const [id, value] of Object.entries(keys)) {
      const trimmed = value?.trim();
      if (trimmed) cleaned[id as ProviderId] = trimmed;
    }
    setProviderKeys(cleaned);
    const count = Object.keys(cleaned).length;
    store.toast(
      count
        ? `Using your own key for ${count} provider${count === 1 ? "" : "s"}.`
        : "Cleared. Back to the shared pool.",
      "success",
    );
    onClose();
  };

  return (
    <Modal title="Use your own API key" onClose={onClose} width={540}>
      <p className="mb-5 text-[13px] text-muted">
        Right now you share this deployment's keys, and its rate limits, with
        everyone else using it. Add your own and it gets tried first, giving you
        that provider's full free quota. All of these have a free tier with no
        card required.
      </p>

      <div className="mb-6">
        {PROVIDERS.map((p) => (
          <label key={p.id} className="mb-4 block">
            <span className="flex items-baseline justify-between">
              <span className="text-[13px] font-medium text-ink">{p.label}</span>
              <a
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] text-accent hover:underline"
              >
                {p.where}
              </a>
            </span>
            <div className="mt-1">
              <TextInput
                value={keys[p.id] ?? ""}
                onChange={(e) =>
                  setKeys({ ...keys, [p.id]: e.target.value })
                }
                placeholder={p.placeholder}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
          </label>
        ))}
      </div>

      <p className="mb-5 text-[12px] text-faint">
        Stored in this browser only. Keys are sent with each request so the
        server can call the provider on your behalf; they are never logged or
        saved server-side.
      </p>

      <div className="flex items-center gap-2 border-t border-line pt-5">
        <button
          type="button"
          onClick={save}
          className="flex h-8 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          Save keys
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 items-center rounded-lg px-4 text-sm text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          Cancel
        </button>
      </div>
    </Modal>
  );
}
