/**
 * POST /api/chat — the only server-side component.
 *
 * Keys never reach the browser. Every provider here speaks the OpenAI
 * chat-completions dialect, so one request path covers all of them; the tier
 * picks an ordered chain of candidates and we walk it, rotating keys on
 * rate-limit and falling through to the next provider when one is exhausted.
 *
 * Configure as Pages secrets, comma-separated:
 *   GEMINI_KEYS, CEREBRAS_KEYS, GROQ_KEYS, MISTRAL_KEYS
 */

interface Env {
  GEMINI_KEYS?: string;
  CEREBRAS_KEYS?: string;
  GROQ_KEYS?: string;
  MISTRAL_KEYS?: string;
  /** Optional per-tier model overrides, e.g. MODEL_POWERHOUSE="gemini-2.5-pro". */
  MODEL_LITE?: string;
  MODEL_ECONOMY?: string;
  MODEL_POWERHOUSE?: string;
}

type ProviderId = "gemini" | "cerebras" | "groq" | "mistral";

const ENDPOINTS: Record<ProviderId, string> = {
  gemini:
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  cerebras: "https://api.cerebras.ai/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
  mistral: "https://api.mistral.ai/v1/chat/completions",
};

const KEY_VAR: Record<ProviderId, keyof Env> = {
  gemini: "GEMINI_KEYS",
  cerebras: "CEREBRAS_KEYS",
  groq: "GROQ_KEYS",
  mistral: "MISTRAL_KEYS",
};

interface Candidate {
  provider: ProviderId;
  model: string;
}

/**
 * Ordered fallback chains.
 *
 * Groq is deliberately absent: its free tier throttles hard enough mid-build
 * that a turn stalls. Its endpoint and key handling stay wired up, so adding
 * it back is a one-line change here if that ever improves.
 *
 * Providers rename models often. Every tier is overridable with a MODEL_* var,
 * which is the escape hatch when an ID here goes stale.
 */
const CHAINS: Record<string, Candidate[]> = {
  lite: [
    { provider: "cerebras", model: "llama-3.3-70b" },
    { provider: "gemini", model: "gemini-2.5-flash-lite" },
    { provider: "mistral", model: "mistral-small-latest" },
  ],
  economy: [
    { provider: "gemini", model: "gemini-2.5-flash" },
    // Cerebras serves a coding-tuned Qwen very fast, which suits this workload.
    { provider: "cerebras", model: "qwen-3-coder-480b" },
    { provider: "mistral", model: "codestral-latest" },
  ],
  powerhouse: [
    { provider: "gemini", model: "gemini-3.1-pro" },
    { provider: "gemini", model: "gemini-2.5-flash" },
    { provider: "mistral", model: "mistral-large-latest" },
  ],
};

/**
 * Round-robin cursor. Per-isolate rather than global, which is fine: it only
 * needs to spread load across keys, not to be exact.
 */
const cursor = new Map<ProviderId, number>();

function keysFor(env: Env, provider: ProviderId): string[] {
  const raw = env[KEY_VAR[provider]];
  if (!raw) return [];
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

/**
 * Keys to try for this provider, in order: the caller's own key first, then
 * the pooled keys starting at the rotation cursor.
 */
function rotated(
  env: Env,
  provider: ProviderId,
  userKeys?: Partial<Record<ProviderId, string>>,
): string[] {
  const own = userKeys?.[provider]?.trim();
  const keys = keysFor(env, provider);

  if (keys.length > 1) {
    const start = (cursor.get(provider) ?? 0) % keys.length;
    cursor.set(provider, start + 1);
    keys.push(...keys.splice(0, start));
  }
  return own ? [own, ...keys] : keys;
}

function modelOverride(env: Env, tier: string): string | undefined {
  if (tier === "lite") return env.MODEL_LITE;
  if (tier === "economy") return env.MODEL_ECONOMY;
  if (tier === "powerhouse") return env.MODEL_POWERHOUSE;
  return undefined;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let payload: {
    tier?: string;
    messages?: unknown[];
    tools?: unknown[];
    /** Caller's own provider keys, tried before the pooled ones. */
    userKeys?: Partial<Record<ProviderId, string>>;
  };

  try {
    payload = await request.json();
  } catch {
    return json({ error: "Malformed JSON body." }, 400);
  }

  const tier = payload.tier ?? "economy";
  const messages = payload.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    return json({ error: "`messages` must be a non-empty array." }, 400);
  }

  const chain = CHAINS[tier] ?? CHAINS.economy;
  const override = modelOverride(env, tier);
  const attempts: string[] = [];

  for (const candidate of chain) {
    const keys = rotated(env, candidate.provider, payload.userKeys);
    if (keys.length === 0) {
      attempts.push(`${candidate.provider}: no keys configured`);
      continue;
    }

    const model = override ?? candidate.model;

    for (const key of keys) {
      let upstream: Response;
      try {
        upstream = await fetch(ENDPOINTS[candidate.provider], {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model,
            messages,
            tools: payload.tools?.length ? payload.tools : undefined,
            tool_choice: payload.tools?.length ? "auto" : undefined,
            stream: true,
            temperature: 0.2,
            max_tokens: 8192,
          }),
        });
      } catch (err) {
        attempts.push(
          `${candidate.provider}/${model}: network ${(err as Error).message}`,
        );
        continue;
      }

      if (upstream.ok && upstream.body) {
        return new Response(upstream.body, {
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
            "x-sourbuild-provider": candidate.provider,
            "x-sourbuild-model": model,
          },
        });
      }

      const detail = (await upstream.text().catch(() => "")).slice(0, 300);
      attempts.push(`${candidate.provider}/${model}: ${upstream.status} ${detail}`);

      // 429/5xx are worth another key; anything else is our fault, not the
      // key's, so stop hammering this provider.
      if (upstream.status !== 429 && upstream.status < 500) break;
    }
  }

  return json(
    {
      error:
        "Every provider and key was exhausted or rate-limited. Try again shortly.",
      attempts,
    },
    503,
  );
};
