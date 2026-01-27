/**
 * Code Fixer Service
 *
 * Specialized AI agent that attempts to fix broken code or JSON output.
 * It runs in a loop (max N retries) to self-correct syntax errors without
 * falling back to a different format.
 */

interface FixerInput {
  originalPrompt: string;
  brokenCode: string;
  errorMessage: string;
  format: "json" | "mermaid" | "excalidraw" | "kroki" | "latex" | "plantuml";
}

interface FixerOutput {
  fixed_code: string;
  explanation: string;
}

const FIXER_SYSTEM_PROMPT = `# ROLE: Code Fixer Specialist

You are an expert debugger and code repair agent. Your ONLY job is to fix syntax errors in code or JSON.

## INPUT
You will receive:
1. The intended format (e.g., JSON, Mermaid, Excalidraw)
2. The broken code that failed validation
3. The specific error message
4. The original context

## YOUR TASK
1. Analyze the error message to understand what broke.
2. Fix the syntax error in the provided code.
3. DO NOT change the logic or content unless necessary to fix the structure.
4. DO NOT change the format (e.g., if Mermaid was requested, return valid Mermaid).

## OUTPUT FORMAT (JSON)
You MUST respond with valid JSON:
{
  "fixed_code": "The repaired code string",
  "explanation": "Brief description of what you fixed"
}
`;

/**
 * Attempts to fix broken code using Mistral API
 */
export async function fixCode(input: FixerInput): Promise<string | null> {
  const apiKey = import.meta.env.VITE_APP_MISTRAL_API_KEY;

  if (!apiKey) {
    console.error("[Code Fixer] Missing API key");
    return null;
  }

  try {
    console.log(
      `[Code Fixer] Attempting to fix ${input.format} error: ${input.errorMessage}`,
    );

    const messages = [
      {
        role: "system",
        content: FIXER_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: `
## DETECTED ERROR:
${input.errorMessage}

## TARGET FORMAT:
${input.format}

## BROKEN CODE:
${input.brokenCode}

## ORIGINAL CONTEXT:
${input.originalPrompt}

Please fix this code so it parses correctly.`,
      },
    ];

    const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "mistral-large-latest",
        messages,
        max_tokens: 4096,
        temperature: 0.1, // Low temp for precision
      }),
    });

    if (!response.ok) {
      console.error("[Code Fixer] API error:", response.status);
      return null;
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      console.error("[Code Fixer] Empty response");
      return null;
    }

    let result: FixerOutput;
    try {
      result = JSON.parse(content);
    } catch (parseError) {
      console.error("[Code Fixer] Failed to parse fixer output:", content.substring(0, 300));
      return null;
    }

    if (!result.fixed_code) {
      console.error("[Code Fixer] No fixed_code in response");
      return null;
    }

    console.log(`[Code Fixer] Fix applied: ${result.explanation}`);
    return result.fixed_code;
  } catch (error) {
    console.error("[Code Fixer] Error:", error);
    return null;
  }
}
