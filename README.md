<h1>sourBuild</h1>

Describe an app in chat; an agent writes it, installs its dependencies, runs
it, and the result appears in a preview pane beside the conversation.

The difference from Replit is where the code runs. There is no build server
and no container: the sandbox is a Node 22 runtime compiled to WebAssembly
that boots **inside the visitor's browser**. Execution costs nothing per user,
starts in about a second, and the user's code never leaves their machine.

---

## Running it

```bash
npm install
cp .env.example .env.local   # add a BrowserPod key, or enter one in Settings
npm run dev
```

Then open the printed URL. The sandbox boots on your first message.

Two kinds of key are involved, and they are handled differently:

| Key | Where it lives | Why |
|---|---|---|
| **BrowserPod** | The browser | The Pod runs client-side, so this key is public by design. Settable at runtime in Settings. |
| **Model providers** | Cloudflare only | Read by the Pages Function; never sent to the browser. |

## Deploying

```bash
npm run build
npx wrangler pages deploy dist
```

Then attach the provider keys, each a comma-separated list:

```bash
npx wrangler pages secret put GEMINI_KEYS
npx wrangler pages secret put CEREBRAS_KEYS
npx wrangler pages secret put GROQ_KEYS
npx wrangler pages secret put MISTRAL_KEYS
```

Requests round-robin across every key in a list and fail over to the next key —
then the next provider — when one is rate-limited. Static assets are unmetered
on Pages; only `/api/chat` counts against the Workers request quota, and one
chat turn is a handful of requests.

## How it works

```
Browser                                   Cloudflare
┌────────────────────────────┐            ┌──────────────────┐
│  React UI                  │            │                  │
│    │                       │  /api/chat │  Pages Function  │
│    ├── agent loop ─────────┼───────────►│  key rotation    │──► Gemini
│    │      │                │    SSE     │  failover        │──► Cerebras
│    │      ▼                │            │                  │──► Groq
│    │   tool calls          │            └──────────────────┘──► Mistral
│    │      │                │
│    ▼      ▼                │
│  BrowserPod (WASM)         │
│    Node 22 · npm · bash    │
│    virtual filesystem      │
│    Portal ──► public URL ──┼──► preview iframe
└────────────────────────────┘
```

The agent has six tools: read, write, list and delete files, run a command,
and start a dev server. A server that binds a port inside the Pod is given a
public **Portal** URL, which is what the preview pane loads — so the preview is
the real application, not a screenshot.

### Things worth knowing

**Cross-origin isolation is mandatory.** The Pod needs `SharedArrayBuffer`,
which browsers only expose to a document served with `Cross-Origin-Opener-Policy:
same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Those are set in
`public/_headers` for production and in `vite.config.ts` for dev. The same
constraint is why the fonts are self-hosted — `require-corp` blocks any
cross-origin subresource that doesn't send a CORP header, and Google Fonts
doesn't.

**Commands are wrapped, not called directly.** BrowserPod's `run()` returns a
process with no exit code and no completion promise, and the API has no
directory listing. Both are recovered in `src/lib/runtime/pod.ts` by running
everything through `bash -lc` with a sentinel line appended, then watching a
terminal for it.

**Checkpoints live in the sandbox.** A snapshot is a `tar` copy inside the
Pod's own filesystem, taken before every agent turn. It costs no browser
storage quota, and `node_modules` is excluded and left in place on restore so
undoing an edit doesn't force a reinstall.

## What it can't do

Stated plainly, because these are structural rather than unfinished:

- **No Docker, no Postgres, no native binaries.** Anything needing compilation
  against system libraries won't install. Pure-JS packages are fine.
- **No always-on hosting for a backend.** A Node server's only public address
  is its Portal URL, which lives as long as the browser tab. Front-end projects
  publish permanently — `Publish` builds them and hands back a bundle that
  drops straight into Cloudflare Pages.
- **Binary files don't round-trip.** Reads go through a text API, so images
  added by the agent are skipped by download and publish.

## Licensing

The application code here is the repository's own. **BrowserPod is proprietary
and free only for personal and open-source use** — running this commercially
needs an arrangement with [Leaning Technologies](https://browserpod.io). The
runtime sits behind the `Pod` class in `src/lib/runtime/pod.ts`, so swapping in
a server-side container is a single-file change if that becomes necessary.

Fonts are [iA Writer Quattro](https://github.com/iaolo/iA-Fonts) and
[IBM Plex Serif](https://github.com/IBM/plex), both SIL Open Font License.

## Layout

```
src/
  lib/
    agent/        tool schemas, system prompt, the streaming loop
    runtime/      BrowserPod wrapper, checkpoints
    store.ts      workspace state
  components/     UI
functions/
  api/chat.ts     the only server-side code
```
