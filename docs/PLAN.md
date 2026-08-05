# sour.ai BUILD — an agent-driven app builder on Cloudflare's free tier

## Context

`synergystudiosalt/sourbuild` is empty. The goal is a coding-focused competitor to
Replit, hosted entirely within Cloudflare free-tier limits, at ~5 users/day.

The user's Replit screenshots reframed the target. This is **not** a bare code editor —
it is an agent that builds working apps with a live preview beside it. The reference
flow: a prompt produces a React Three Fiber 3D Minecraft game in 8 minutes, with the
agent narrating, self-correcting, presenting an openable artifact card, and proposing
follow-up work. That is the experience to match.

Crucially, the reference app is a **client-side React/Vite app**. That is exactly the
workload a browser-based runtime executes best — which makes the free-tier constraint a
strategic fit rather than a compromise.

## The constraint, and the inversion

**Cloudflare's free tier cannot execute untrusted server-side code.** Containers require
Workers Paid ($5/mo); Dynamic Workers (isolate sandboxing) are also paid-only. So user
code runs **in the visitor's own browser** via WASM.

This inverts the cost model in our favor:

| | Replit | sour.ai BUILD |
|---|---|---|
| Execution cost | Metered container compute | **$0** — user's own CPU |
| Boot | Container cold start | Milliseconds |
| Preview GPU | **Headless, no GPU** | User's real GPU |
| Scaling | Costs grow per user | Free at any user count |

The GPU line is a real, observed advantage, not a theoretical one. In the user's own
screenshot Replit's agent reports: *"The WebGL error is only in the screenshot tool's
headless environment — it has no GPU."* It shipped a 3D game it could never actually
see. Our preview runs in the user's real browser, so WebGL/Canvas/3D genuinely work and
**the agent can verify against a real GPU.** For games, shaders, and visual apps this is
a category advantage.

**Honest limits:** no Docker, no Postgres, no long-running server with a public URL.

## Decisions locked

1. **Execution:** browser WASM, $0 forever.
2. **Runtime:** Node projects (`npm install`, Vite, Express). Python arrives free via Vivari.
3. **AI:** BYOK + shared free pool capped at 100k tokens/day.

## Runtime selection — the go/no-go dependency

All Node-in-browser runtimes carry licensing constraints. This was the plan's biggest risk:

Verified against the npm registry, not just vendor claims:

| Runtime | npm | License | Verdict |
|---|---|---|---|
| **BrowserPod** | `browserpod@2.18.0`, **52 releases** since 2025-11 | Proprietary; free for personal/OSS, **$20/mo Pro** for commercial | **Chosen.** By Leaning Technologies (CheerpX). Free tier covers 1,000 h/month — we need ~300. |
| StackBlitz WebContainer | `@webcontainer/api@1.6.4` | Package MIT; commercial license is **"contact sales"** | Most proven (powers bolt.new), but an unbudgetable license. Fallback. |
| Vivari | `@vivari/core@1.0.0`, 2 releases in one day | MIT — clean | **Rejected on evidence.** Everything passed except the preview port proxy (see gate result). Revisit if it matures. |
| Nodepod | **not published to npm** | MIT + Commons Clause | Ruled out — unpublished *and* cannot be sold. |

**Why BrowserPod over the more proven WebContainer:** both are free at our scale today,
so the decision is about the *second* bill, not the first. BrowserPod publishes it —
$20/mo when we go commercial. WebContainer's is an enterprise sales conversation with no
public number, which a solo builder cannot budget for. A known $20 beats an unknown quote.

**Usage math:** 5 users × ~2 h/day ≈ 300 h/month against 1,000 free. Comfortable, but the
free tier is explicitly *non-commercial*, so the $20/mo Pro plan starts the day we charge.

### What this costs us architecturally

BrowserPod is **proprietary and service-dependent**: it requires an API key from
`console.browserpod.io`, and the package is 10 KB because the runtime streams from their
infrastructure. Consequences to accept deliberately:

- **A third-party runtime dependency.** If BrowserPod is down, execution stops. This is a
  real departure from the self-contained MIT position Vivari offered, and it partly
  undercuts the "no vendor" story. It buys maturity — 52 releases against Vivari's one.
- **The API key ships to the browser.** Protection is origin-locking (5 origins on free),
  so treat it like a Maps key: scoped, rotatable, not a secret.
- **Offline stops working.** Drop "works offline" from the pitch.

### Integration contract (from BrowserPod's API reference)

```ts
BrowserPod.boot({ apiKey })         // API key required
pod.run(...)                        // run a program inside the Pod
pod.onPortal(url => …)              // ← preview URL arrives here
pod.createFile() · createDirectory() · openFile()   // no bulk mount()
pod.createDefaultTerminal()
```

Differences that shape the adapter, not just rename methods:

- **There is no `mount(FileSystemTree)`.** Vivari and WebContainer both take a tree;
  BrowserPod does not. The adapter must walk our `FileSystemTree` and call
  `createDirectory`/`createFile` per node. Keep the tree as our interface type — it is
  the right shape — and make the walker the adapter's job.
- **Preview arrives via `onPortal`, not a port→URL function.** Same conclusion as before:
  `ExecutionBackend` must treat the callback as the source of truth, and any
  `previewUrl(port)` becomes optional and capability-gated. Never string-build a URL.

### Portals: a stated limitation is now partly wrong

A Portal is "a randomly generated, **publicly accessible** URL" routing external traffic
to a service inside the Pod. The plan's claim that a browser backend can never expose a
running server to other people is therefore too strong — set `publicServerUrl: true`, with
the caveat that it lives only while the tab is open. That is ngrok-shaped, not hosting: it
makes *sharing a running dev server* real, but it does not replace the R2 publish path for
anything that must stay up.

Keep the build-based preview (`vite build` → serve `dist/`) on the roadmap regardless: the
R2 publish path needs that pipeline anyway, and it doubles as a preview fallback that
depends on no port forwarding at all.

## Gate result — 2026-08-06: 5 of 6 passed, previews failed

The gate was run in a real Chromium session. **The browser-execution thesis survived;
one Vivari subsystem did not.**

| Gate | Result |
|---|---|
| Cross-origin isolation | pass |
| `Vivari.boot()` | pass — 467 ms cold |
| Node exec (fs + core modules) | pass — 64 ms |
| **`npm install` react + three + vite** | **pass** — 108 s cold, 6.1 s warm |
| Vite `server-ready` | pass warm (932 ms); timed out on the cold run |
| WebGL in preview | **fail** — `/preview/5173/` returned "No server listening on port 5173" |

Diagnosis: the Vite process stays alive after `server-ready` fires, but Vivari's kernel
has already dropped the port from its listener table. Reproduces with plain `vite` and
with `--host 0.0.0.0`, so it is not host-binding or process lifetime.

**What this does and does not invalidate.** The riskiest capability in the whole plan —
`npm install` of a real dependency tree in the browser — *passed*, in six seconds warm.
Execution, filesystem, and isolation all passed. The failure is confined to the
service-worker port proxy: the newest, least-proven part of a package that is 12 days
old, has one real release, and has **zero reported issues**. WebContainer ships this same
capability in production (StackBlitz, bolt.new), so this is a library defect, not a
browser-platform limit.

That distinction matters because it changes the decision. Jumping to Containers to fix
one library's port table would surrender every advantage the architecture was chosen for
— GPU preview, $0 scaling, millisecond boot — and cost $5/mo to do it.

### Decision: swap the runtime, keep the architecture

**Move to BrowserPod.** Its Portals mechanism is purpose-built for exactly what failed —
exposing a service listening inside the sandbox — and at 52 releases it is far past
Vivari's maturity. Every architectural advantage is retained: GPU preview, $0 cost at our
scale, sub-second boot. Cloudflare Containers stay off the table.

What carries over unchanged: the COOP/COEP setup, the gate harness, the R3F fixture, the
`FileSystemTree` mount shape, and `ExecutionBackend` itself. What changes: the adapter,
plus two interface consequences — single-instance-per-page and no `previewUrl(port)`.

Worth doing anyway, cheaply: **file the Vivari bug upstream** (MIT, active author, zero
open issues; the repro is precise). And **re-test the port collision theory** — the in-VM
server used 5173, the same port Vite defaults to for the host page. If that turns out to
be the cause, Vivari becomes viable again as the license-free option, and the finding
costs ten minutes either way.

The `ExecutionBackend` seam did exactly what it was designed to do: this is a runtime
swap, not a redesign.

## Verified free-tier budget (Aug 2026)

| Resource | Free allowance | Binding? |
|---|---|---|
| Workers requests | 100k/day | No — 20k/user/day at 5 users |
| Workers CPU | **10 ms/invocation** | No — CPU only, not I/O wait; LLM streaming is fine |
| Static assets | **free + unlimited**, exempt from request caps | No — IDE shell and published sites serve free |
| Durable Objects | 100k req/day, 13,000 GB-s/day, 5 GB SQLite | Watch — each WS message is a request |
| D1 | 5 GB, 5M row reads/day, 100k row writes/day | No, if we never write per keystroke |
| Workers KV | 100k reads/day, **1,000 writes/day** | **Yes — unusable for writes** |
| R2 | 10 GB, 1M Class A, 10M Class B ops/mo, **zero egress** | No — ideal for blobs and publishing |
| Workers AI | 10,000 neurons/day | Free embeddings for codebase search |

**Rules that follow:** all mutable state → D1 or DO, never KV. Debounce CRDT/WS traffic;
use the DO **Hibernation API** so idle sessions accrue no GB-s. Free-plan overage returns
hard 429s until midnight UTC — surface remaining quota in the UI.

## Architecture

```
Browser (does the real work)            Cloudflare (thin, free)
├── CodeMirror 6 editor                 ├── Worker: static assets (free/unlimited)
├── Vivari  ← npm install, Vite, exec   ├── Worker: /api (auth, files, AI proxy)
├── Preview iframe + agent bridge       ├── Durable Object: session, CRDT, quota meter
├── isomorphic-git                      ├── D1: users, projects, checkpoints
└── OPFS (offline persistence)          ├── R2: file blobs + published sites
                                        └── AI Gateway → Groq/Cerebras/Gemini/BYOK
```

### Publishing — full parity, still free

Replit's `.replit.dev` URL is the one feature the browser model appears to lose. It does
not, for client-side apps: **build in-browser → upload `dist/` to R2 → serve at
`<project>.sour.ai` via a Worker.** Static asset requests are free and unlimited and R2
egress is $0, so publishing costs nothing at any traffic level. Apps needing a real
backend get a generated Cloudflare Worker + D1 deployed to *the user's own* account.

### Critical files

- `apps/web/src/runtime/ExecutionBackend.ts` — **interface first.** Vivari is the first
  implementation; a Containers backend must drop in later without an IDE rewrite. Highest-
  leverage abstraction in the codebase.
- `apps/web/src/runtime/vivari/` — runtime adapter, virtual FS, dev-server plumbing
- `apps/web/src/preview/bridge.ts` — injected into the preview: streams console/errors to
  the agent, powers the element selector
- `apps/web/src/agent/` — loop, tool definitions, checkpoints, plan mode
- `workers/api/src/ai/gateway.ts` — provider routing, BYOK decrypt, SSE streaming
- `workers/api/src/ai/quota.ts` — 100k tokens/day meter (**Durable Object**, not KV)
- `workers/api/src/do/ProjectRoom.ts` — hibernating WebSockets, Yjs sync
- `workers/publish/src/index.ts` — serves published sites from R2
- `schema/d1.sql`, `wrangler.jsonc`

### Non-obvious requirements

- **Cross-origin isolation is mandatory.** In-browser Node needs `SharedArrayBuffer`,
  requiring `COOP: same-origin` + `COEP: require-corp` on every response. Decide in
  Phase 1 — retrofitting is painful and it constrains third-party embeds.
- **Element selector** (from the screenshots — "Select an element to edit"): a Vite plugin
  stamps JSX source location onto DOM nodes; the bridge maps a click back to `file:line`
  so the agent edits the exact node. This is the highest-value UI feature to copy.
- **Keys never reach the browser.** BYOK keys encrypted AES-GCM via WebCrypto under a
  Worker secret, stored as ciphertext in D1, decrypted only inside the Worker.
- **Checkpoints** = content-addressed file snapshots in R2 + a D1 pointer per agent turn.
  Cheap, and delivers Replit's most-loved feature (rollback).

## AI tiering — maps onto the keys already held

Replit's Lite / Economy / Power selector maps cleanly onto the user's existing providers:

| Mode | Backing | Why |
|---|---|---|
| **Lite** | Groq / Cerebras (30 RPM free) | Sub-second edits, autocomplete, renames |
| **Economy** | Gemini 3 Flash (1,500 req/day free) | Default build mode |
| **Power** | User's own key (BYOK) | Frontier models, no cost or quota exposure to us |

Cloudflare **AI Gateway** (free) fronts all providers for caching, automatic failover, and
rate limiting — this replaces hand-rolled key rotation entirely.

**On the 30 Gemini keys: don't.** One project already allows 1,500 Flash requests/day —
300 per user per day at 5 users. Google's terms explicitly prohibit rotating projects to
evade quotas, enforcement is per-project, and mass rotation risks losing every key at once
and taking the product down. Two or three keys across *different providers* buy real
redundancy; 30 keys at one provider buy correlated failure.

## Phases

1. **Re-run the existing gate against BrowserPod.** The harness, fixture, and isolation
   setup already exist and are proven; only the adapter is new. Gate 6 (WebGL in preview)
   is the one that must flip from fail to pass. Nothing else starts until it does.
2. **IDE core.** CodeMirror 6, file tree, VFS, R2+D1 persistence, GitHub OAuth.
3. **Preview + bridge.** Live preview, console/error streaming, element selector.
4. **Agent.** Tool-calling loop, streaming transcript with collapsible action groups,
   Plan toggle, checkpoints/rollback, follow-up proposals, elapsed-time indicator.
5. **Publish.** In-browser build → R2 → `<project>.sour.ai`.
6. **Git + collab.** isomorphic-git push/pull; Yjs multiplayer via the DO.
7. **Hardening.** Quota dashboard, 429 handling, error boundaries.

## Scope discipline and cost

**Total running cost: a domain (~$10/yr). Everything else is $0** at 5 users/day, and
the two genuinely uncapped pieces — static assets and R2 egress — are the two that
would normally scale with traffic.

**Deliberately not built**, because each one quietly drags in a paid backend and none is
needed to beat Replit at coding: hosted databases, background jobs/cron for user apps,
custom domains for published sites, multi-agent parallelism, and the non-coding surfaces
Replit now sells (slides, videos, mobile app targets).

**MVP cut** — the smallest thing worth showing: Phases 1–5. Prompt → agent writes a
Vite/React app → live preview on a real GPU → Publish to a public URL. Git and
multiplayer (Phase 6) are what make it a daily driver, not what make the demo land.

The riskiest work is deliberately first. Phase 1 is a few days and can invalidate the
architecture; Phases 2–4 are the bulk of the build; Phase 5 is small because Cloudflare
does the work. If Phase 1 fails, the decision is $5/mo for Containers — not a redesign,
because `ExecutionBackend` is the seam that keeps that swap cheap.

## Verification

- **Phase 1 gate:** scaffold a Vite + React Three Fiber app in-browser, `npm install`, boot
  the dev server, confirm the preview renders WebGL. This reproduces the user's exact
  Replit example and is the honest acceptance test for the whole premise.
- **Quota test in CI:** simulate 5 users for a day; assert Workers requests, DO requests,
  and D1 row writes all land under free-tier caps. This is the test that decides whether
  the architecture holds.
- **AI:** BYOK encrypt/decrypt round-trip; shared pool hard-stops at 100k tokens/day.
- **Publish:** deploy a built app to R2, load it at its subdomain, confirm $0 usage.
- Local: `npm run dev` + `wrangler dev`. Deploy: `wrangler deploy` to `workers.dev`.
