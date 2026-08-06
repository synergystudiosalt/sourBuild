/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** BrowserPod API key from console.browserpod.io. Public by design. */
  readonly VITE_BROWSERPOD_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * Minimal Pages Functions typing so `functions/` typechecks without pulling in
 * the full workers runtime types.
 */
declare type PagesFunction<Env = unknown> = (context: {
  request: Request;
  env: Env;
  params: Record<string, string | string[]>;
  waitUntil: (promise: Promise<unknown>) => void;
}) => Response | Promise<Response>;
