import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { analyzeSelection } from "./ocrService";
import { RUNTIME_AI_CONFIG_GLOBAL } from "./aiGateway";

/**
 * Regression coverage for the secret-boundary fix:
 * box/lasso selection recognition must talk to the public AI gateway and must
 * never forward a private Mistral key (the key only exists server-side).
 */
describe("analyzeSelection secret boundary", () => {
  const originalConfig = window[RUNTIME_AI_CONFIG_GLOBAL];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window[RUNTIME_AI_CONFIG_GLOBAL] = {
      VITE_APP_AI_BACKEND: "http://127.0.0.1:4101",
    };
    fetchMock = vi.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    if (originalConfig === undefined) {
      delete window[RUNTIME_AI_CONFIG_GLOBAL];
    } else {
      window[RUNTIME_AI_CONFIG_GLOBAL] = originalConfig;
    }
    vi.restoreAllMocks();
  });

  const ocrPayload = {
    extracted_text: {
      raw_text: "A + B = C",
      structured_elements: [
        { type: "text" as const, content: "A + B = C", position: "center" },
      ],
    },
    visual_elements: [],
    overall_structure: "mathematical_notation",
    user_intent: "solving_problem",
    domain: "math",
    completeness: "complete",
    special_notes: "",
  };

  it("sends the selection image to the public gateway with no API key", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(ocrPayload) } }],
      }),
    });

    const result = await analyzeSelection("QUJDREVGRw==");

    expect(result).not.toBeNull();
    expect(result?.extracted_text.raw_text).toBe("A + B = C");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe("http://127.0.0.1:4101/v1/ai/mistral/chat/completions");
    expect(init.method).toBe("POST");

    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    // No Authorization header and no bearer secret may leave the browser.
    expect(headers).not.toHaveProperty("Authorization");
    expect(JSON.stringify(headers)).not.toContain("Bearer");

    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("pixtral-12b-2409");
    const imagePart = body.messages[1].content[0];
    expect(imagePart.type).toBe("image_url");
    expect(imagePart.image_url.url).toBe("data:image/png;base64,QUJDREVGRw==");
  });

  it("returns null when the gateway responds with an error", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      text: async () => "gateway unavailable",
    });

    const result = await analyzeSelection("QUJDREVGRw==");
    expect(result).toBeNull();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
