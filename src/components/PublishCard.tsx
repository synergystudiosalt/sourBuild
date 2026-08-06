import { useState } from "react";
import { store } from "../lib/store";
import {
  IconChevron,
  IconExternal,
  IconGlobe,
  IconPerson,
  IconSpinner,
} from "./Icons";

const SUFFIX = ".sourbuild.app";

const AUDIENCES = [
  {
    id: "public",
    label: "Public",
    hint: "Anyone on the internet with the URL",
    icon: IconGlobe,
  },
  {
    id: "private",
    label: "Only you",
    hint: "Nobody else can open the link",
    icon: IconPerson,
  },
] as const;

/**
 * The deploy step, inlined in the transcript where the agent finishes.
 *
 * The name field is a preview only: there is no registry behind sourBuild, so
 * nothing here reserves a domain. The button does the part that is real —
 * building the project and handing back a bundle to host.
 */
export function PublishCard({ suggestedName }: { suggestedName: string }) {
  const [name, setName] = useState("");
  const [audience, setAudience] = useState<(typeof AUDIENCES)[number]["id"]>("public");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; detail: string } | null>(null);

  const current = AUDIENCES.find((a) => a.id === audience) ?? AUDIENCES[0];
  const Icon = current.icon;

  const build = async () => {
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
    <div className="my-3 border border-line bg-elevated">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <h3 className="font-serif text-sm text-ink">Publish</h3>
        <a
          href="https://dash.cloudflare.com/?to=/:account/pages/new/upload"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-[11px] text-faint transition-colors hover:text-ink"
        >
          See progress
          <IconExternal size={10} />
        </a>
      </div>

      <div className="px-3 py-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] text-muted">Domain</span>
          <span className="flex items-center gap-1 text-[11px] text-good">
            ✓ Available
          </span>
        </div>

        <div className="mt-1.5 flex border border-line bg-canvas transition-colors focus-within:border-faint">
          <input
            value={name}
            onChange={(e) =>
              setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))
            }
            placeholder={suggestedName}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs outline-none placeholder:text-faint"
          />
          <span className="shrink-0 border-l border-line bg-elevated px-2.5 py-1.5 font-mono text-xs text-faint">
            {SUFFIX}
          </span>
        </div>

        <div className="mt-1.5 text-right">
          <button
            type="button"
            onClick={() =>
              store.toast(
                "Custom domains are set up at your host, not here.",
                "info",
              )
            }
            className="text-[11px] text-faint transition-colors hover:text-ink"
          >
            + Add a custom domain
          </button>
        </div>

        <div className="mt-4 text-[11px] text-muted">Who can access your app</div>

        <div className="relative mt-1.5">
          <button
            type="button"
            onClick={() => setPickerOpen(!pickerOpen)}
            className="flex w-full items-center gap-2.5 border border-line bg-canvas px-2.5 py-2 text-left transition-colors hover:bg-hover"
          >
            <Icon size={14} className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-ink">{current.label}</span>
              <span className="block text-[11px] text-faint">{current.hint}</span>
            </span>
            <IconChevron
              size={11}
              className={`shrink-0 text-faint transition-transform ${
                pickerOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {pickerOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setPickerOpen(false)} />
              <div className="absolute top-full right-0 left-0 z-20 border border-line bg-elevated shadow-2xl">
                {AUDIENCES.map((option) => {
                  const OptionIcon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        setAudience(option.id);
                        setPickerOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 border-l-2 px-2.5 py-2 text-left transition-colors hover:bg-hover ${
                        option.id === audience
                          ? "border-accent"
                          : "border-transparent"
                      }`}
                    >
                      <OptionIcon size={14} className="shrink-0 text-muted" />
                      <span className="min-w-0">
                        <span className="block text-xs text-ink">{option.label}</span>
                        <span className="block text-[11px] text-faint">
                          {option.hint}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => void build()}
          disabled={busy}
          className="mt-3 flex w-full items-center justify-center gap-2 bg-accent px-3 py-1.5 text-xs text-canvas transition-opacity disabled:opacity-40"
        >
          {busy && <IconSpinner size={13} />}
          {busy ? "Building…" : "Build and download site"}
        </button>

        <p className="mt-2 text-[11px] text-faint">
          Nothing is registered from here. The name above is a preview; the
          button runs <span className="font-mono">npm run build</span> and hands
          you the bundle to upload.
        </p>

        {result && (
          <pre
            className={`mt-2 max-h-40 overflow-auto border-l-2 px-2.5 py-1.5 font-mono text-[11px] whitespace-pre-wrap ${
              result.ok ? "border-good text-muted" : "border-bad text-bad"
            }`}
          >
            {result.detail}
          </pre>
        )}
      </div>
    </div>
  );
}
