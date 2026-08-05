# Follow-up prompt — swap the runtime to BrowserPod

Paste everything below the line into the same agent that ran the gate. It assumes the
Phase 1 repository already exists.

---

The gate result is accepted and your diagnosis was right. Do **not** rebuild the repository, and do **not** move to Cloudflare Containers. The README's conclusion — "Cloudflare Containers at $5/month or a later Vivari release" — is too narrow, for one specific reason:

**Only one subsystem failed.** Cross-origin isolation, kernel boot, Node execution, and `npm install` of react + three + vite all passed — the last in 6 seconds warm, which was the riskiest capability in the entire plan. The single failure is Vivari's service-worker port proxy, in a package that is 12 days old, has one real release, and has zero reported issues. Other runtimes ship that capability in production. This is a library defect, not a limit of browser-based execution.

Moving to Containers would surrender the GPU preview, $0 scaling, and millisecond boot to work around one library's port table. Instead: **swap the runtime, keep the architecture.**

## The new runtime: BrowserPod

`browserpod` (v2.18.0, by Leaning Technologies — the CheerpX team). 52 releases since November 2025, against Vivari's one. Its **Portals** mechanism exists precisely to expose a service listening inside the sandbox, which is the thing that failed.

Get an API key first: register at `console.browserpod.io` with GitHub and create a key. Free tier covers 1,000 hours/month and 5 origin domains; we need roughly 300 hours.

## What you keep

Everything except the adapter. Do not regenerate these — they are proven:

- The COOP/COEP isolation setup, dev/preview headers, and `public/_headers`
- The gate harness and its step/timing reporting
- The React Three Fiber fixture and its `postMessage` WebGL report
- `src/execution/ExecutionBackend.ts` and its capability flags
- `FileSystemTree` as the interface type for project contents

**Keep your hardened gate criterion.** Requiring a successful HTTP response from the preview before mounting the iframe, rather than trusting an event alone, was the correct call — it is what makes gate 6 meaningful. Preserve it exactly.

## What you change

Install `browserpod` and add `src/execution/BrowserPodBackend.ts` implementing the existing interface. Delete the Vivari adapter only after the new one passes; keep it around until then so the two can be compared.

Known API surface — **verify against `browserpod.io/docs/reference/BrowserPod` before writing the adapter, and follow the docs over this sketch if they disagree:**

```ts
BrowserPod.boot({ apiKey })      // API key required
pod.run(...)                     // run a program inside the Pod
pod.onPortal(url => …)           // ← the preview URL arrives here
pod.createFile() · pod.createDirectory() · pod.openFile()
pod.createDefaultTerminal()
```

Three differences are real design work, not renames:

1. **There is no bulk `mount(FileSystemTree)`.** Vivari took a tree; BrowserPod does not. Keep `FileSystemTree` as our interface type — it is the right shape — and make the adapter walk it, calling `createDirectory`/`createFile` per node. Handle nested directories and binary contents (`Uint8Array`) correctly.

2. **Preview arrives through `onPortal`, not a port→URL function.** Make that callback the source of truth in `ExecutionBackend`, and turn any `previewUrl(port)` into an optional, capability-gated method. **Do not string-build a preview URL** — that is what produced a plausible-looking but dead preview on the Vivari run.

3. **Update the capability flags.** A Portal is a randomly generated, publicly accessible URL, so `publicServerUrl` becomes `true` — with the caveat that it lives only while the tab is open. Also set whatever flag reflects that offline no longer works: BrowserPod streams its runtime from their infrastructure and requires an API key, so it is a network dependency. Be accurate here rather than optimistic; the UI reads these.

## Definition of done

Re-run the existing gate unchanged against the new backend, cold and warm, and report the same table of steps and timings. **Gate 6 must flip from fail to pass** — the preview must return a real HTTP response and the fixture must report a live WebGL context.

If gate 6 still fails, stop and report it. Do not add fallbacks, retries, or a synthetic preview to make it look green. A truthful NO-GO is worth more than a green board.

## Two cheap side tasks, if time permits

- **File the Vivari bug upstream** at `github.com/maitrungduc1410/vivari/issues` — MIT, active author, zero open issues, and your repro is precise (`server-ready` fires, then the port is absent from the kernel's listener table; reproduces with plain `vite` and with `--host 0.0.0.0`).
- **Test the port-collision theory.** The in-VM server used 5173, which is also Vite's default for the *host* page. Re-run the Vivari path once with the in-VM server pinned to 3000 and `--strictPort`. If that fixes it, Vivari becomes viable again as the license-free, self-contained option — which is strictly better than a proprietary dependency. Ten minutes either way.

## Record in the README

- Free tier is **non-commercial**; the **$20/mo Pro plan** starts the day this charges money. Note it so it is not discovered at launch.
- The API key is origin-locked, not secret — treat it like a Maps key: scoped and rotatable.
- Execution now depends on a third-party service. If BrowserPod is down, the IDE cannot run code. State this plainly; it is the price paid for maturity over Vivari's self-contained MIT position.
