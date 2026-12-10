/**
 * Browser-side client for the public ChalkAI AI gateway.
 *
 * The Mistral API key is a private, server-side secret. It must never be
 * read from a `VITE_*` build variable (Vite inlines every such reference into
 * the shipped entry chunk) and it must never be attached to a request coming
 * from the browser. The browser talks only to the public AI backend
 * (`VITE_APP_AI_BACKEND`), which holds the credential and proxies the request
 * to Mistral.
 *
 * The backend base URL is resolved at request time from the runtime bootstrap
 * config that `index.html` injects as
 * `window.__CHALKAI_RUNTIME_CONFIG__`. The value is produced by the Vite
 * config from the build environment, so rebuilding the same source with only
 * `VITE_APP_AI_BACKEND` changed does not alter the hashed entry JS (same
 * relative path and bytes, and a page that is already open keeps using the
 * backend its own bootstrap script published).
 *
 * The fallback below is intentionally a literal constant rather than
 * `import.meta.env.VITE_APP_AI_BACKEND`: a static env reference would be
 * replaced at build time and would make the entry chunk differ between
 * backend-only releases.
 */

export const DEFAULT_PUBLIC_AI_BACKEND = "https://oss-ai.excalidraw.com";

export const RUNTIME_AI_CONFIG_GLOBAL = "__CHALKAI_RUNTIME_CONFIG__";

/**
 * Gateway path for the OpenAI-compatible chat completions endpoint.
 * The public AI backend injects the private Mistral key server-side.
 */
export const MISTRAL_CHAT_COMPLETIONS_PATH = "/v1/ai/mistral/chat/completions";

export interface ChalkAIRuntimeConfig {
  VITE_APP_AI_BACKEND?: string;
}

declare global {
  interface Window {
    [RUNTIME_AI_CONFIG_GLOBAL]?: ChalkAIRuntimeConfig;
  }
}

/**
 * Returns the public AI backend base URL (without a trailing slash) that the
 * current page should talk to.
 *
 * Resolution order:
 * 1. Runtime bootstrap config injected by the served `index.html` (this is
 *    what pins an already-open tab to the release it loaded).
 * 2. The pinned production public address.
 */
export function getPublicAIBackendBaseURL(): string {
  const runtimeValue =
    typeof window !== "undefined"
      ? window[RUNTIME_AI_CONFIG_GLOBAL]?.VITE_APP_AI_BACKEND
      : undefined;

  const raw =
    typeof runtimeValue === "string" && runtimeValue.trim().length > 0
      ? runtimeValue
      : DEFAULT_PUBLIC_AI_BACKEND;

  return raw.trim().replace(/\/+$/, "");
}

/**
 * Builds an absolute URL for an AI backend API path. When no backend is
 * configured this still yields the pinned public address.
 */
export function buildPublicAIBackendURL(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${getPublicAIBackendBaseURL()}${normalizedPath}`;
}

export interface MistralChatCompletionPayload {
  model: string;
  messages: unknown[];
  max_tokens?: number;
  temperature?: number;
  response_format?: { type: string };
  [key: string]: unknown;
}

/**
 * POSTs an OpenAI/Mistral-compatible chat completion payload through the
 * public AI gateway. No credentials are attached by the client.
 */
export async function postMistralChatCompletion(
  payload: MistralChatCompletionPayload,
  options: { signal?: AbortSignal } = {},
): Promise<Response> {
  return fetch(buildPublicAIBackendURL(MISTRAL_CHAT_COMPLETIONS_PATH), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}
