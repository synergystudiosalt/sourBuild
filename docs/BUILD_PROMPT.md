# Build prompt — sour.ai BUILD

Paste everything below the line into a coding agent working from an empty repository.

---

Build **sour.ai BUILD**, a coding-focused competitor to Replit that runs entirely inside Cloudflare's free tier. Read every constraint before writing code — several are counterintuitive, and violating them silently destroys the economics of the product.

## What this is

A browser IDE where a user describes an app in chat, an AI agent writes it, and a live preview renders beside the conversation. It is the Replit Agent experience narrowed to **coding only** — no slides, no video, no mobile app targets, no non-coder onboarding. Expect ~5 users/day. Total running cost must be $0/month plus a domain.

## The constraint that determines the architecture

**Cloudflare's free tier cannot execute untrusted server-side code.** Cloudflare Containers require the Workers Paid plan ($5/mo). Dynamic Workers (V8 isolate sandboxing) are also Paid-only. Do not design around either — they are not available.

Therefore **user code executes in the visitor's own browser via WebAssembly.** This is a deliberate inversion, not a workaround: execution costs us $0 regardless of user count, boots in milliseconds instead of cold-starting a container, and renders on the user's real GPU.

Accept these limits honestly and do not try to engineer around them: no Docker, no Postgres, no native binaries, no long-running server process with a publicly reachable URL.

## Runtime: `@vivari/core`

Use `@vivari/core` (v1.0.0, MIT, zero dependencies, ~4.35 MB) as the browser runtime. It runs Node projects — `npm install`, Vite, Express — fully client-side, and also supports Python.

It was chosen on **licensing**, which is the binding constraint for a commercial product:

- StackBlitz WebContainer — most mature, but requires a paid commercial license for for-profit use
- Nodepod — MIT + Commons Clause (cannot sell a service deriving its value from it), and not published to npm
- BrowserPod — `$0.01/hr` for commercial compute
- **Vivari — plain MIT, no restrictions**

Vivari is new (1.0.0, published July 2026, only two releases ever). Treat it as pre-production.

Its API is deliberately WebContainer-shaped:

```ts
Vivari.boot(opts?)                    // opts: compress, serviceWorkerUrl, workerName, devtools
vivari.mount(tree, { mountPoint? })   // WebContainer-compatible FileSystemTree
vivari.spawn(cmd, args?, { cwd?, env? })  // → { output, input, exit, kill() }
vivari.on("server-ready" | "port" | "error", listener)  // → unsubscribe
vivari.previewUrl(port) · vivari.fs · vivari.teardown()
isCrossOriginIsolated()               // exported; boot() throws early if page is not isolated
```

Two gotchas that will each cost a day if missed:

1. The SDK **ships its own `sw.js`** inside the package. Copy it out of `node_modules` and serve it same-origin at scope `/`. Do not write your own.
2. `devtools: true` requires self-hosting `/vv-devtools/chobitsu.js`, or every preview 404s on it. Leave it off.

## Before designing any UI: study the real thing in a live browser

Open Replit in an actual browser and study it. Do not work from memory or from documentation — docs describe features, not interaction design, and everything that matters here is in the interaction.

Drive a real browser rather than fetching HTML. Playwright is the straightforward path:

```bash
npm i -D playwright && npx playwright install chromium
```

Navigate, screenshot, and read the rendered DOM. Two things to know before you start:

- `replit.com` and `replit.com/pricing` are public.
- The **workspace and agent UI require a logged-in account.** If you are not given credentials, do not fake it — work from the screenshots the user provides and say which parts you could not see for yourself.

Capture and reproduce these specifics:

1. **Two-pane layout** — agent chat on the left, live preview on the right with its own URL bar, reload, and open-external controls.
2. **Collapsed action groups** in the transcript — "3 actions", "17 actions", "6 actions" — expanding to labelled steps like "Verifying build and reviewing tasks", "Refreshed logs", "Proposing follow-up tasks…". This is the single best idea in their UI: it keeps a long agent run readable.
3. **The artifact card** the agent emits on completion — a named deliverable ("Minecraft 3D / Website") with an Open button, distinct from ordinary chat output.
4. **The composer** — attachments, an element-picker button, mode selector, Plan toggle, mic, send.
5. **The agent-modes menu** — Lite / Economy / Power, with a nested model picker and a Low→Max effort slider.
6. **"Worked for 8 minutes"** — the elapsed-time indicator shown after a run.
7. **Top bar** — Design | Build toggle, usage meter, Upgrade, Tools, Preview, Invite, Publish.
8. **"Select an element to edit"** — the preview-side element picker.

Then write down where it is *worse* — where it feels slow, noisy, or gets in the way. Copy the structure; do not copy the drift toward non-coders.

If your environment blocks browser traffic, say so plainly and fall back to fetching the public pages as text. Do not silently skip this step, and do not invent what the UI looks like.

## Start here: a go/no-go gate

**Do not build the IDE until this passes.** Build a single page that runs these checks in order and reports pass/fail with timings on screen:

1. `crossOriginIsolated === true`
2. `Vivari.boot()` succeeds — record cold-start time
3. Mount a tiny project, `spawn("node", ["index.js"])`, assert correct stdout and exit code 0
4. Mount a React Three Fiber + Vite project, run `npm install`, assert exit 0
5. Run `npm run dev`, wait for the `server-ready` event, load the URL in an iframe
6. The preview reports a live WebGL context via `postMessage` to the parent

Step 6 is the product thesis, so measure it rather than assume it. If the gate fails, the decision is $5/mo for Cloudflare Containers — not a redesign, because of the interface below.

## Architecture

```
Browser (does the real work)          Cloudflare (thin, free)
├── CodeMirror 6 editor               ├── Worker: static assets (free, unlimited)
├── Vivari (npm install, Vite, exec)  ├── Worker: /api — auth, files, AI proxy
├── Preview iframe + agent bridge     ├── Durable Object: session, CRDT, quota meter
├── isomorphic-git                    ├── D1: users, projects, checkpoints
└── OPFS (offline persistence)        ├── R2: file blobs + published sites
                                      └── AI Gateway → Groq/Cerebras/Gemini/BYOK
```

**Write `ExecutionBackend` first**, before any UI. It is the seam between the IDE and whatever runs code, and it is what makes a future swap to Cloudflare Containers cheap. Model it on the Vivari/WebContainer shape (`boot`, `mount`, `spawn`, `onServerReady`, `previewUrl`, `teardown`). Put anything the backends cannot both do into a `capabilities` object — `nativeBinaries`, `publicServerUrl`, `persistentProcesses`, `gpu`, `languages`, `costPerUserHourUsd` — and have the UI read those flags. Never branch on a backend id.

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

Every response must carry `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, in dev and in production. Vivari needs `SharedArrayBuffer`, which browsers only expose on a cross-origin isolated page. Decide this on day one — retrofitting is painful, and it blocks every cross-origin resource that doesn't opt in via CORP/CORS.

## Publishing

A browser-run server has no public URL, but that only matters for backends. For client-side apps, achieve full parity: **build in the browser, upload `dist/` to R2, serve it at `<project>.sour.ai` from a Worker.** Static asset requests are free and unlimited and R2 egress is $0, so publishing costs nothing at any traffic level. For apps that genuinely need a server, generate a Cloudflare Worker + D1 and deploy it to *the user's own* Cloudflare account.

## The agent

Match the Replit Agent interaction model:

- Streaming transcript with **collapsible action groups** ("17 actions") rather than a wall of tool calls
- A **Plan toggle** that produces an ordered task list for approval before any code is written
- **Checkpoints and rollback** — the single most-loved Replit feature. Implement as content-addressed file snapshots in R2 plus a D1 pointer per agent turn. Cheap and fast.
- An **element selector**: a Vite plugin stamps JSX source locations onto DOM nodes, and a bridge script injected into the preview maps a click back to `file:line` so the agent edits the exact node. Highest-value UI feature to copy.
- A bridge that streams console output and runtime errors from the preview back to the agent, so it can self-correct against what actually happened
- Elapsed-time indicator, and proposed follow-up tasks when a build completes

## AI model tiering

Three modes, backed by different providers:

| Mode | Backing | Use |
|---|---|---|
| Lite | Groq / Cerebras (30 RPM free) | Autocomplete, renames, sub-second edits |
| Economy | Gemini 3 Flash (1,500 req/day free) | Default build mode |
| Power | User's own key (BYOK) | Frontier models |

Put **Cloudflare AI Gateway** (free) in front of all providers for caching, automatic failover, and rate limiting. Do not hand-roll key rotation.

Free access is BYOK plus a shared pool capped at **100k tokens/day**. Meter that pool in a **Durable Object**, not KV. Encrypt BYOK keys with AES-GCM via WebCrypto under a Worker secret, store only ciphertext in D1, and decrypt exclusively inside the Worker. **No provider key may ever reach the browser** — proxy all inference.

## Do not build

Hosted databases, background jobs or cron for user apps, custom domains for published sites, multi-agent parallelism, and anything non-coding (slides, video, mobile targets). Each quietly requires a paid backend, and none is needed to beat Replit at coding.

## Build order

1. Runtime gate (above) — nothing else starts until it passes
2. IDE core — CodeMirror 6, file tree, virtual FS, R2 + D1 persistence, GitHub OAuth
3. Preview and bridge — live preview, console/error streaming, element selector
4. Agent — tool-calling loop, transcript, Plan mode, checkpoints, follow-ups
5. Publish — in-browser build → R2 → subdomain
6. Git and collaboration — isomorphic-git push/pull, Yjs multiplayer over the Durable Object
7. Hardening — quota dashboard, 429 handling, error boundaries

Phases 1–5 are the MVP: prompt → agent writes a Vite/React app → live preview on a real GPU → published URL.

## Definition of done

- The gate passes in a real browser: `npm install` and a Vite dev server both work in-browser, and the preview renders WebGL.
- A CI test simulates 5 users for a day and asserts Workers requests, Durable Object requests, and D1 row writes all land under free-tier caps. This is the test that proves the architecture holds.
- BYOK keys survive an encrypt/decrypt round-trip, and the shared pool hard-stops at 100k tokens/day.
- A published app loads from its subdomain with $0 recorded usage.

Use TypeScript throughout. Prefer small, readable modules over cleverness. When a free-tier limit and a feature conflict, the limit wins — say so rather than quietly exceeding it.
