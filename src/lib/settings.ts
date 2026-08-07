/**
 * User settings, persisted locally.
 *
 * The BrowserPod key lives here rather than only in a build-time env var so
 * the app is usable without a rebuild. It is a public client-side key by
 * design — the Pod runs in the visitor's own browser — but it is still scoped
 * to an account, so it is never sent anywhere except BrowserPod itself.
 */

import type { ProviderId } from "./types";

const KEY = "sourbuild.settings.v1";

export interface Settings {
  browserpodKey: string;
  /** Persist the sandbox filesystem across reloads. */
  persistFilesystem: boolean;
  /** Auto-open the preview when a server starts. */
  autoOpenPreview: boolean;
  /** Wrap long lines in the editor. */
  wordWrap: boolean;
}

const DEFAULTS: Settings = {
  browserpodKey: "",
  persistFilesystem: true,
  autoOpenPreview: true,
  wordWrap: false,
};

let cache: Settings | null = null;

export function getSettings(): Settings {
  if (cache) return cache;
  let stored: Partial<Settings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    /* unreadable storage falls back to defaults */
  }
  cache = { ...DEFAULTS, ...stored };
  return cache;
}

const listeners = new Set<() => void>();

export function onSettingsChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updateSettings(patch: Partial<Settings>) {
  cache = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* non-fatal: settings just won't survive the session */
  }
  for (const fn of listeners) fn();
}

/** Settings value wins; the build-time env var is the fallback. */
export function browserpodKey(): string {
  return getSettings().browserpodKey || (import.meta.env.VITE_BROWSERPOD_KEY ?? "");
}

/* ------------------------------------------------------------------ *
 * Secrets
 *
 * Environment variables for the user's own app (Stripe keys, API tokens).
 * Kept apart from settings so they are never bundled into an export, and
 * injected into the Pod's process environment rather than written to disk.
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * Bring-your-own model keys
 *
 * Without one, requests use the deployment's pooled keys and share their
 * rate limits with everyone else. A personal key is sent with the request
 * and used ahead of the pool, so it gets that provider's full quota.
 * Stored in this browser only.
 * ------------------------------------------------------------------ */

const PROVIDER_KEYS = "sourbuild.providerkeys.v1";

export type ProviderKeys = Partial<Record<ProviderId, string>>;

export function getProviderKeys(): ProviderKeys {
  try {
    return JSON.parse(localStorage.getItem(PROVIDER_KEYS) ?? "{}");
  } catch {
    return {};
  }
}

export function setProviderKeys(keys: ProviderKeys) {
  try {
    localStorage.setItem(PROVIDER_KEYS, JSON.stringify(keys));
  } catch {
    /* non-fatal */
  }
  for (const fn of listeners) fn();
}

export function hasOwnKey(): boolean {
  return Object.values(getProviderKeys()).some((k) => k && k.trim());
}

const SECRETS_KEY = "sourbuild.secrets.v1";

export type Secrets = Record<string, string>;

export function getSecrets(): Secrets {
  try {
    return JSON.parse(localStorage.getItem(SECRETS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function setSecrets(secrets: Secrets) {
  try {
    localStorage.setItem(SECRETS_KEY, JSON.stringify(secrets));
  } catch {
    /* non-fatal */
  }
  for (const fn of listeners) fn();
}

/** `KEY=value` pairs in the form BrowserPod's `run` expects. */
export function secretsAsEnv(): string[] {
  return Object.entries(getSecrets())
    // A name with '=' or whitespace would corrupt the env array.
    .filter(([name]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    .map(([name, value]) => `${name}=${value}`);
}
