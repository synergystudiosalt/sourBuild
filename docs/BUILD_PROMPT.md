# Build prompt — sour.ai BUILD

Self-contained prompt for a fresh coding agent working from an empty repository.
Paste everything below the line.

---

Build **sour.ai BUILD**, a coding-focused competitor to Replit that runs on Cloudflare's free tier. Read every constraint before writing code — several are counterintuitive, and violating them silently destroys the product's economics.

Work through the build order at the end, in order. Do not skip ahead to UI.

## What this is

A browser IDE where a user describes an app in chat, an AI agent writes it, and a live preview renders beside the conversation. It is the Replit Agent experience narrowed to **coding only** — no slides, no video, no mobile app targets, no non-coder onboarding. Expect ~5 users/day. Running cost must be $0/month plus a domain.

## The constraint that determines the architecture

**Cloudflare's free tier cannot execute untrusted server-side code.** Cloudflare Containers require the Workers Paid plan ($5/mo). Dynamic Workers (V8 isolate sandboxing) are Paid-only too. Do not design around either — they are not available.

Therefore **user code executes in the visitor's own browser via WebAssembly.** This is a deliberate inversion, not a workaround: execution costs $0 regardless of user count, boots in under a second instead of cold-starting a container, and renders on the user's real GPU.

Limits to accept honestly rather than engineer around: no Docker, no Postgres, no native binaries, and nothing that must stay running after the user closes the tab.

## Runtime: BrowserPod

Use `browserpod` (v2.18.0, by Leaning Technologies — the CheerpX team; 52 releases since November 2025). It runs real Node.js compiled to WebAssembly, entirely client-side.

Get an API key first: register at `console.browserpod.io` with GitHub and create one. The free tier covers 1,000 hours/month and 5 origin domains; this project needs roughly 300.

Known API surface — **verify against `browserpod.io/docs/reference/BrowserPod` before writing the adapter and follow the docs over this sketch if they disagree:**

```ts
BrowserPod.boot({ apiKey })      // API key required
pod.run(...)                     // run a program inside the Pod
pod.onPortal(url => …)           // ← the preview URL arrives here
pod.createFile() · pod.createDirectory() · pod.openFile()
pod.createDefaultTerminal()
```

Three things about it that shape the design:

1. **There is no bulk `mount(FileSystemTree)`.** Files are created individually. Still use a `FileSystemTree` as the interface type — it is the right shape — and make the adapter walk it, calling `createDirectory`/`createFile` per node. Handle nested directories and binary contents (`Uint8Array`).
2. **Preview URLs arrive via `onPortal`, never by string-building.** When a service listens on a port inside a Pod, BrowserPod creates a **Portal**: a randomly generated, publicly accessible URL routing to it. Treat that callback as the only source of truth.
3. **It is a network dependency.** The npm package is ~10 KB because the runtime streams from BrowserPod's infrastructure, and it requires an API key. If BrowserPod is down, code cannot run. Do not claim offline support anywhere in the UI. The API key is origin-locked rather than secret — treat it like a Maps key: scoped and rotatable, not a server secret.

**Licensing:** the free tier is *non-commercial*. The $20/mo Pro plan starts the day this charges money. Note that in the README so it is not discovered at launch.

## What a previous attempt already established

Do not re-litigate these. A prior run built this gate against a different runtime (Vivari) and measured, in a real Chromium session:

- Cross-origin isolation — works
- Runtime boot — 467 ms
- Node execution with fs and core modules — works, 64 ms
- **`npm install` of react + three + vite in the browser — works**, 108 s cold, 6.1 s warm
- Preview via that runtime's port proxy — **failed**, which is why the runtime changed

So browser-based execution is proven, including the riskiest part. **Do not use `@vivari/core`** — its service-worker port proxy drops the port from the kernel's listener table after `server-ready` fires. Do not use Nodepod (unpublished, Commons Clause). WebContainer works but needs an opaque commercial license for for-profit use.

## Step 1: a go/no-go gate

**Build this before any IDE work and do not proceed until it passes.** A single page that runs these checks in order and reports pass/fail with timings:

1. `crossOriginIsolated === true`
2. `BrowserPod.boot({ apiKey })` succeeds — record cold-start time
3. Create a small project, run `node index.js`, assert correct stdout and exit code 0
4. Create a React Three Fiber + Vite project, run `npm install`, assert success
5. Run `npm run dev` and wait for the Portal URL
6. **Fetch the Portal URL and require a successful HTTP response before mounting the iframe.** Then load it and confirm the app reports a live WebGL context via `postMessage` to the parent.

Step 6's ordering matters: a preview event alone is not proof. The previous attempt failed exactly here, and only a real HTTP check caught it. If gate 6 fails, stop and report it — do not add fallbacks, retries, or a synthetic preview to make the board green. A truthful NO-GO is worth more.

## Step 2: study Replit's UI in a live browser

Before designing any UI, open Replit in a real browser. Do not work from memory or documentation — docs describe features, not interaction design.

Drive a real browser (`npm i -D playwright && npx playwright install chromium`), navigate, screenshot, and read the rendered DOM. `replit.com` and `replit.com/pricing` are public; the **workspace and agent UI require a logged-in account** — if you have no credentials, say which parts you could not see rather than inventing them.

Study and reproduce:

1. **Two-pane layout** — agent chat left, live preview right with its own URL bar, reload, and open-external controls
2. **Collapsed action groups** in the transcript — "3 actions", "17 actions" — expanding to labelled steps like "Verifying build and reviewing tasks", "Refreshed logs", "Proposing follow-up tasks…". The best idea in their UI: it keeps a long agent run readable.
3. **The artifact card** on completion — a named deliverable with an Open button, distinct from chat output
4. **The composer** — attachments, element-picker, mode selector, Plan toggle, mic, send
5. **The agent-modes menu** — Lite / Economy / Power, with a nested model picker and a Low→Max effort slider
6. **"Worked for 8 minutes"** — elapsed-time indicator
7. **Top bar** — Design | Build toggle, usage meter, Tools, Preview, Invite, Publish
8. **"Select an element to edit"** — the preview-side element picker

Then note where it is *worse* — slow, noisy, in the way. Copy the structure; do not copy the drift toward non-coders.

## Architecture

```
Browser (does the real work)          Cloudflare (thin, free)
├── CodeMirror 6 editor               ├── Worker: static assets (free, unlimited)
├── BrowserPod (npm install, Vite)    ├── Worker: /api — auth, files, AI proxy
├── Preview iframe + agent bridge     ├── Durable Object: session, CRDT, quota meter
├── isomorphic-git                    ├── D1: users, projects, checkpoints
└── OPFS (file persistence)           ├── R2: file blobs + published sites
                                      └── AI Gateway → Groq/Cerebras/Gemini/BYOK
```

**Write `ExecutionBackend` first, before any UI.** It is the seam between the IDE and whatever runs code, and it is what keeps a later swap to Cloudflare Containers cheap. Expose only `boot`, `mount`, `spawn`, `onServerReady`, `teardown`, and a `capabilities` object. Put anything backends cannot both do into capabilities — `nativeBinaries`, `publicServerUrl`, `persistentProcesses`, `gpu`, `requiresNetwork`, `languages`, `costPerUserHourUsd` — and have the UI read those flags. **Never branch on a backend id.** Any port→URL lookup must be optional and capability-gated, because BrowserPod has no such method.

For BrowserPod specifically: `publicServerUrl` is `true` (Portals are publicly reachable), but only while the tab is open. That makes sharing a running dev server real; it does not replace publishing.

## Free-tier budget — verified, August 2026

| Resource | Free allowance | Notes |
|---|---|---|
| Workers requests | 100k/day | 20k per user/day at 5 users |
| Workers CPU | 10 ms per invocation | CPU only, not I/O wait — LLM streaming is fine |
| Static assets | free and unlimited | Exempt from request caps |
| Durable Objects | 100k req/day, 13,000 GB-s/day, 5 GB SQLite | Each WebSocket message counts as a request |
| D1 | 5 GB, 5M row reads/day, 100k row writes/day | Fine if you never write per keystroke |
| Workers KV | 100k reads/day, **1,000 writes/day** | Effectively unusable for writes |
| R2 | 10 GB, 1M Class A, 10M Class B ops/mo, zero egress | Ideal for blobs and publishing |
| Workers AI | 10,000 neurons/day | Free embeddings for codebase search |

Rules that follow, and must be respected:

- **All mutable state goes in D1 or a Durable Object, never KV** — 1,000 writes/day is a hard wall.
- Debounce and batch CRDT/WebSocket traffic. Never send a message per keystroke.
- Use the Durable Objects **WebSocket Hibernation API** so idle sessions accrue no duration charges.
- Free-plan overage returns hard 429s until midnight UTC, with no burst headroom. Surface remaining quota in the UI.

## Cross-origin isolation

Every response must carry `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, in dev and production, because the runtime needs `SharedArrayBuffer`. Decide this on day one — retrofitting is painful, and it blocks every cross-origin resource that does not opt in via CORP/CORS. Production must be served over HTTPS.

## Publishing

Portals expose a *running* server while the tab is open; that is sharing, not hosting. For real publishing: **build in the browser, upload `dist/` to R2, serve it at `<project>.sour.ai` from a Worker.** Static asset requests are free and unlimited and R2 egress is $0, so this costs nothing at any traffic level. Apps that genuinely need a server get a generated Cloudflare Worker + D1 deployed to *the user's own* account.

Build this pipeline early — it doubles as a preview fallback that depends on no port forwarding at all.

## The agent

- Streaming transcript with **collapsible action groups**, not a wall of tool calls
- A **Plan toggle** producing an ordered task list for approval before code is written
- **Checkpoints and rollback** — Replit's most-loved feature. Content-addressed file snapshots in R2 plus a D1 pointer per agent turn. Cheap and fast.
- An **element selector**: a Vite plugin stamps JSX source locations onto DOM nodes, and a bridge script in the preview maps a click back to `file:line` so the agent edits the exact node.
- A bridge streaming console output and runtime errors from the preview back to the agent so it can self-correct against what actually happened
- Elapsed-time indicator; proposed follow-up tasks on completion

## AI model tiering

| Mode | Backing | Use |
|---|---|---|
| Lite | Groq / Cerebras (30 RPM free) | Autocomplete, renames, sub-second edits |
| Economy | Gemini 3 Flash (1,500 req/day free) | Default build mode |
| Power | User's own key (BYOK) | Frontier models |

Put **Cloudflare AI Gateway** (free) in front of all providers for caching, automatic failover, and rate limiting. Do not hand-roll key rotation.

Free access is BYOK plus a shared pool capped at **100k tokens/day**, metered in a **Durable Object**, not KV. Encrypt BYOK keys with AES-GCM via WebCrypto under a Worker secret, store only ciphertext in D1, decrypt exclusively inside the Worker. **No provider key may ever reach the browser** — proxy all inference.

## Do not build

Hosted databases, background jobs or cron for user apps, custom domains for published sites, multi-agent parallelism, and anything non-coding (slides, video, mobile targets). Each quietly requires a paid backend, and none is needed to beat Replit at coding.

## Build order

1. **Runtime gate** — nothing else starts until it passes
2. **Study Replit's UI** in a live browser
3. **IDE core** — CodeMirror 6, file tree, virtual FS, R2 + D1 persistence, GitHub OAuth
4. **Preview and bridge** — live preview, console/error streaming, element selector
5. **Agent** — tool-calling loop, transcript, Plan mode, checkpoints, follow-ups
6. **Publish** — in-browser build → R2 → subdomain
7. **Git and collaboration** — isomorphic-git push/pull, Yjs multiplayer over the Durable Object
8. **Hardening** — quota dashboard, 429 handling, error boundaries

Steps 1–6 are the MVP: prompt → agent writes a Vite/React app → live preview on a real GPU → published URL.

## Definition of done

- The gate passes in a real browser, with gate 6 verified by a real HTTP response, not an event.
- A CI test simulates 5 users for a day and asserts Workers requests, Durable Object requests, and D1 row writes all land under free-tier caps. This is the test that proves the architecture holds.
- BYOK keys survive an encrypt/decrypt round-trip, and the shared pool hard-stops at 100k tokens/day.
- A published app loads from its subdomain with $0 recorded usage.

Use TypeScript throughout. Prefer small, readable modules over cleverness. When a free-tier limit and a feature conflict, the limit wins — say so rather than quietly exceeding it. When something does not work, report it plainly instead of building a fallback that hides it.
