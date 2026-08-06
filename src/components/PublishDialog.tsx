import { useState } from "react";
import { store, useStore } from "../lib/store";
import { Modal } from "./Modal";
import { IconExternal, IconSpinner } from "./Icons";

/**
 * Two honest paths to a URL.
 *
 * A Portal link is live but only while this tab is open, because the server
 * runs in the browser. A static build is permanent and free to host — that is
 * the one that becomes a real deployment.
 */
export function PublishDialog({ onClose }: { onClose: () => void }) {
  const { previews } = useStore();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; detail: string } | null>(null);

  const live = previews.at(-1);

  const publish = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await store.publish());
    } catch (err) {
      setResult({ ok: false, detail: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Publish" onClose={onClose} width={540}>
      <section className="mb-6">
        <h3 className="mb-1 text-xs text-ink">Share the live link</h3>
        <p className="mb-2 text-[11px] text-faint">
          Your server runs in this browser tab, so this link works for anyone —
          but only while the tab stays open.
        </p>
        {live ? (
          <a
            href={live.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 border border-line bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-accent transition-colors hover:bg-hover"
          >
            <span className="min-w-0 flex-1 truncate">{live.url}</span>
            <IconExternal size={12} />
          </a>
        ) : (
          <p className="border border-line bg-canvas px-2.5 py-1.5 text-[11px] text-faint">
            Nothing is running yet.
          </p>
        )}
      </section>

      <section className="border-t border-line pt-5">
        <h3 className="mb-1 text-xs text-ink">Deploy a permanent site</h3>
        <p className="mb-3 text-[11px] text-faint">
          Runs <code className="font-mono">npm run build</code> and downloads the
          output. Drop the folder at{" "}
          <a
            href="https://dash.cloudflare.com/?to=/:account/pages/new/upload"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent underline"
          >
            Cloudflare Pages
          </a>{" "}
          for free hosting on your own domain. This works for front-end projects;
          a Node backend has no free always-on host.
        </p>

        <button
          type="button"
          onClick={() => void publish()}
          disabled={busy}
          className="flex items-center gap-2 bg-accent px-3 py-1.5 text-xs text-canvas transition-opacity disabled:opacity-40"
        >
          {busy && <IconSpinner size={13} />}
          {busy ? "Building…" : "Build and download"}
        </button>

        {result && (
          <pre
            className={`mt-3 max-h-48 overflow-auto border-l-2 px-3 py-2 font-mono text-[11px] whitespace-pre-wrap ${
              result.ok ? "border-good text-muted" : "border-bad text-bad"
            }`}
          >
            {result.detail}
          </pre>
        )}
      </section>
    </Modal>
  );
}
