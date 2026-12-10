import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildPublicAIBackendURL,
  DEFAULT_PUBLIC_AI_BACKEND,
  getPublicAIBackendBaseURL,
  MISTRAL_CHAT_COMPLETIONS_PATH,
  postMistralChatCompletion,
  RUNTIME_AI_CONFIG_GLOBAL,
} from "./aiGateway";

describe("ChalkAI public AI runtime configuration", () => {
  const originalConfig = window[RUNTIME_AI_CONFIG_GLOBAL];

  beforeEach(() => {
    delete window[RUNTIME_AI_CONFIG_GLOBAL];
  });

  afterEach(() => {
    if (originalConfig === undefined) {
      delete window[RUNTIME_AI_CONFIG_GLOBAL];
    } else {
      window[RUNTIME_AI_CONFIG_GLOBAL] = originalConfig;
    }
    vi.restoreAllMocks();
  });

  it("falls back to the pinned public service address", () => {
    expect(getPublicAIBackendBaseURL()).toBe(DEFAULT_PUBLIC_AI_BACKEND);
    expect(DEFAULT_PUBLIC_AI_BACKEND).toBe("https://oss-ai.excalidraw.com");
  });

  it("uses the runtime bootstrap value injected by index.html", () => {
    window[RUNTIME_AI_CONFIG_GLOBAL] = {
      VITE_APP_AI_BACKEND: "http://127.0.0.1:4101/",
    };

    expect(getPublicAIBackendBaseURL()).toBe("http://127.0.0.1:4101");
    expect(
      buildPublicAIBackendURL("/v1/ai/text-to-diagram/chat-streaming"),
    ).toBe("http://127.0.0.1:4101/v1/ai/text-to-diagram/chat-streaming");
  });

  it("reads the current window global on every call so an open tab stays pinned to its release", () => {
    // Simulates release v1's index.html bootstrap in the already-open tab.
    window[RUNTIME_AI_CONFIG_GLOBAL] = {
      VITE_APP_AI_BACKEND: "http://127.0.0.1:4101",
    };
    expect(buildPublicAIBackendURL(MISTRAL_CHAT_COMPLETIONS_PATH)).toBe(
      "http://127.0.0.1:4101/v1/ai/mistral/chat/completions",
    );

    // A second release is published elsewhere; the open tab's window global
    // is untouched (the browser never reloads it).
    expect(getPublicAIBackendBaseURL()).toBe("http://127.0.0.1:4101");

    // A freshly opened page gets the new bootstrap value.
    window[RUNTIME_AI_CONFIG_GLOBAL] = {
      VITE_APP_AI_BACKEND: "http://127.0.0.1:4102",
    };
    expect(buildPublicAIBackendURL(MISTRAL_CHAT_COMPLETIONS_PATH)).toBe(
      "http://127.0.0.1:4102/v1/ai/mistral/chat/completions",
    );
  });

  it("ignores empty or whitespace-only bootstrap values", () => {
    window[RUNTIME_AI_CONFIG_GLOBAL] = { VITE_APP_AI_BACKEND: "   " };
    expect(getPublicAIBackendBaseURL()).toBe(DEFAULT_PUBLIC_AI_BACKEND);
  });

  it("posts chat completions to the gateway without any private credential header", async () => {
    window[RUNTIME_AI_CONFIG_GLOBAL] = {
      VITE_APP_AI_BACKEND: "http://127.0.0.1:4101",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("{}", { status: 200 }));
    global.fetch = fetchMock;

    await postMistralChatCompletion({
      model: "mistral-large-latest",
      messages: [{ role: "user", content: "hi" }],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:4101/v1/ai/mistral/chat/completions");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    // The private key must never be attached by the browser client.
    expect(init.headers).not.toHaveProperty("Authorization");
    expect(JSON.parse(init.body)).toMatchObject({
      model: "mistral-large-latest",
      messages: [{ role: "user", content: "hi" }],
    });
  });
});
