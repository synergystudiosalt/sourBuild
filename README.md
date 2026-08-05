# sour.ai BUILD

An agent-driven app builder — describe an app in chat, an AI agent writes it, a live
preview renders beside the conversation. A coding-focused competitor to Replit, running
entirely inside Cloudflare's free tier.

**Status:** planning. No implementation yet.

## Documents

| File | What it is |
|---|---|
| [`docs/PLAN.md`](docs/PLAN.md) | The full plan — constraints, architecture, risks, phases, verification |
| [`docs/BUILD_PROMPT.md`](docs/BUILD_PROMPT.md) | The plan rewritten as a self-contained prompt for a coding agent |

## The short version

Cloudflare's free tier cannot execute untrusted server-side code — Containers and
Dynamic Workers both require Workers Paid. So user code runs **in the visitor's own
browser** via WebAssembly ([`@vivari/core`](https://www.npmjs.com/package/@vivari/core),
MIT). Execution therefore costs $0 at any user count, boots in milliseconds rather than
cold-starting a container, and renders on the user's real GPU.

That last point is a genuine edge. Replit's agent builds visual apps it cannot see — its
screenshot tool is headless with no GPU. Ours renders where the user is, so the agent can
verify what it built.

Total running cost: a domain. Everything else is free-tier.

**Known limits, stated up front:** no Docker, no Postgres, no native binaries, and no
publicly reachable URL for a running backend. Client-side apps still publish normally —
built in-browser, uploaded to R2, served from a subdomain at zero cost.

Before any IDE work, a go/no-go gate has to pass: `npm install` and a Vite dev server
running in-browser, with WebGL live in the preview. If it fails, the fallback is $5/mo
for Cloudflare Containers behind the same `ExecutionBackend` interface — not a redesign.
