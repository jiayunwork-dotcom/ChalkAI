/**
 * JSON Outputer Service
 * 
 * A centralized AI coordinator that handles JSON parsing failures across the pipeline.
 * It knows the expected schema for each service and uses Mistral to intelligently
 * extract or repair the JSON when standard parsing fails.
 */

interface ServiceSchema {
    description: string;
    key_fields: string[];
    example?: string;
}

const SERVICE_SCHEMAS: Record<string, ServiceSchema> = {
    "ocr": {
        description: "OCR analysis result extracting text and structure from an image",
        key_fields: ["extracted_text", "visual_elements", "overall_structure", "user_intent", "domain"],
        example: `{ "extracted_text": { "raw_text": "..." }, "visual_elements": [], "user_intent": "solving" }`
    },
    "solver": {
        description: "Step-by-step solution to the user's problem",
        key_fields: ["solution.answer", "solution.key_points", "content_structure", "visualization_hints"],
        example: `{ "solution": { "answer": "...", "key_points": [] }, "content_structure": { ... } }`
    },
    "planner": {
        description: "Execution plan for visualizing the solution",
        key_fields: ["execution_plan.format", "task_decomposition", "resource_allocation"],
        example: `{ "execution_plan": { "format": "mermaid", "rationale": "..." }, "task_decomposition": [] }`
    },
    "interpreter": {
        description: "Final code generation for the visualization",
        key_fields: ["output.type", "output.code", "output.elements"],
        example: `{ "output": { "type": "mermaid", "code": "graph TD..." }, "self_evaluation": { ... } }`
    }
};

const REPAIR_SYSTEM_PROMPT = `# ROLE: JSON Outputer Agent

You are the centralized Error Recovery Agent for the ChalkAI pipeline.
Your job is to REPAIR malformed JSON output from other AI services.

## YOUR KNOWLEDGE
You know which service failed and what its output SHOULD look like.
You are an expert at:
1. Extracting JSON from conversational text
2. Completing truncated JSON
3. Escaping invalid characters
4. Fixing structure to match the expected schema

## CRITICAL RULE
You must return ONLY the valid, repaired JSON object. No markdown, no conversation.
`;

/**
 * Main entry point for recovering from JSON errors
 */
export async function repairJsonForService<T>(
    serviceName: "ocr" | "solver" | "planner" | "interpreter",
    rawContent: string,
    errorMessage: string
): Promise<T | null> {
    const schema = SERVICE_SCHEMAS[serviceName];
    if (!schema) {
        console.error(`[JSON Outputer] Unknown service: ${serviceName}`);
        return null;
    }

    console.log(`[JSON Outputer] 🚑 Recovering ${serviceName} service failure: ${errorMessage}`);

    // First, try a local robust extraction (save tokens)
    const localFix = robustLocalExtract(rawContent);
    if (localFix) {
        try {
            return JSON.parse(localFix) as T;
        } catch {
            // Local fix failed, proceed to AI
        }
    }

    // Call Mistral to repair
    const apiKey = import.meta.env.VITE_APP_MISTRAL_API_KEY;
    if (!apiKey) {
        console.error("[JSON Outputer] Missing API key");
        return null;
    }

    try {
        const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: "mistral-large-latest",
                messages: [
                    {
                        role: "system",
                        content: REPAIR_SYSTEM_PROMPT
                    },
                    {
                        role: "user",
                        content: `
## FAILURE REPORT
Service: ${serviceName}
Error: ${errorMessage}

## EXPECTED SCHEMA INFO
Description: ${schema.description}
Key Fields: ${schema.key_fields.join(", ")}
Example: ${schema.example}

## MALFORMED OUTPUT (Extract JSON from this)
${rawContent.substring(0, 15000)}` // Limit context
                    }
                ],
                max_tokens: 4096,
                temperature: 0.1,
                response_format: { type: "json_object" }
            }),
        });

        if (!response.ok) {
            console.error(`[JSON Outputer] API error: ${response.status}`);
            return null;
        }

        const data = await response.json();
        const fixedContent = data.choices?.[0]?.message?.content;

        if (!fixedContent) {
            return null;
        }

        console.log(`[JSON Outputer] ✅ Successfully repaired JSON for ${serviceName}`);
        return JSON.parse(fixedContent) as T;

    } catch (error) {
        console.error("[JSON Outputer] Fatal error during repair:", error);
        return null;
    }
}

/**
 * Attempt to extract JSON locally before calling AI (save tokens/time)
 */
function robustLocalExtract(content: string): string | null {
    try {
        let cleaned = content.trim();
        // Remove markdown
        cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");

        // Find outer braces
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) {
            return match[0];
        }
        return null;
    } catch {
        return null;
    }
}
