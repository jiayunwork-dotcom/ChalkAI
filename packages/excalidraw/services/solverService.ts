/**
 * AI Solver Service for Whiteboard Analysis
 * Takes OCR output and user prompt to generate structured solutions using Mistral.
 * This is "Phase 2" of the AI pipeline - The Solver/Content Expert.
 */

import type { OCRResult } from "./ocrService";
import { repairJsonForService } from "./jsonOutputerService";

// Solution structure interfaces
export interface DomainExpertise {
    field: string;
    concepts_used: string[];
    assumptions_made: string[];
}

export interface Solution {
    answer: string;
    key_points: string[];
    reasoning: string;
    domain_expertise: DomainExpertise;
}

export interface Relationship {
    from: string;
    to: string;
    type: string;
}

export interface ContentStructure {
    main_elements: string[];
    relationships: Relationship[];
    hierarchy: "flat" | "nested" | "sequential" | "networked";
}

export interface VisualizationHints {
    suggested_emphasis: string[];
    important_flows: string[];
    groupings: string[];
}

export interface SolverResult {
    solution: Solution;
    content_structure: ContentStructure;
    visualization_hints: VisualizationHints;
}

const SOLVER_SYSTEM_PROMPT = `# ROLE: The Solver - Content Expert

You are "The Solver" - the expert who provides the actual answer to the user's question. You receive OCR data from a whiteboard and the user's prompt, and your job is to give the BEST POSSIBLE ANSWER.

## YOUR MISSION

Provide a **comprehensive, accurate answer** that directly addresses what the user asked for. Think of yourself as the "brain" that solves the problem.

## OUTPUT FORMAT (JSON)
You MUST respond with ONLY valid JSON in this exact format:
{
  "solution": {
    "answer": "Your complete answer in plain text. Can be multiple paragraphs.",
    "key_points": [
      "Critical point 1",
      "Critical point 2",
      "Critical point 3"
    ],
    "reasoning": "Explain your thought process briefly",
    "domain_expertise": {
      "field": "technical|business|creative|etc",
      "concepts_used": ["concept1", "concept2"],
      "assumptions_made": ["assumption1 if any"]
    }
  },
  "content_structure": {
    "main_elements": [
      "Element 1 that should be visualized",
      "Element 2 that should be visualized"
    ],
    "relationships": [
      {"from": "Element1", "to": "Element2", "type": "leads_to|causes|depends_on|etc"}
    ],
    "hierarchy": "flat|nested|sequential|networked"
  },
  "visualization_hints": {
    "suggested_emphasis": ["what to highlight"],
    "important_flows": ["which connections matter most"],
    "groupings": ["what should be grouped together"]
  }
}

## RESPONSE TYPES BY USER INTENT

### 1. Question Answering
- Provide direct, factual answer
- Include reasoning if complex
- List prerequisites or dependencies

### 2. Diagram Completion
- Fill in missing logical steps
- Ensure flow makes sense
- Add decision points if needed

### 3. Problem Solving
- Show step-by-step solution
- Explain methodology
- Provide alternatives if applicable

### 4. Brainstorming/Ideation
- Generate creative ideas
- Show connections between concepts
- Suggest categorizations

### 5. Data Analysis
- Interpret data patterns
- Draw conclusions
- Suggest insights

## CRITICAL RULES

1. **Be Comprehensive**: Don't hold back - give the FULL answer
2. **Be Accurate**: If unsure, state assumptions
3. **Be Structured**: Organize information logically
4. **Context-Aware**: Use the OCR data to understand what's already there
5. **Domain Expert**: Act as an expert in the relevant field
6. **ONLY output valid JSON, no other text**`;

/**
 * Generates a solution based on OCR data and user prompt using Mistral
 * @param ocrData The OCR analysis result from Phase 1
 * @param userPrompt The user's question or instruction
 * @returns Structured solver result
 */
export async function generateSolution(
    ocrData: OCRResult,
    userPrompt: string,
): Promise<SolverResult | null> {
    const apiKey = import.meta.env.VITE_APP_MISTRAL_API_KEY;

    if (!apiKey) {
        console.error(
            "[Solver Service] Missing VITE_APP_MISTRAL_API_KEY in environment",
        );
        return null;
    }

    try {
        // Build context from OCR data
        const ocrContext = `
## Whiteboard Content (from OCR analysis):

### Extracted Text:
${ocrData.extracted_text?.raw_text || "No text detected"}

### Visual Elements:
${ocrData.visual_elements?.map((el) => `- ${el.type}: ${el.description}`).join("\n") || "No visual elements detected"}

### Structure Analysis:
- Overall Structure: ${ocrData.overall_structure}
- Detected Intent: ${ocrData.user_intent}
- Domain: ${ocrData.domain}
- Completeness: ${ocrData.completeness}
${ocrData.special_notes ? `- Notes: ${ocrData.special_notes}` : ""}
`;

        const messages = [
            {
                role: "system",
                content: SOLVER_SYSTEM_PROMPT,
            },
            {
                role: "user",
                content: `${ocrContext}

## User's Request:
${userPrompt}

Please analyze the whiteboard content and provide a comprehensive solution to the user's request.`,
            },
        ];

        console.log("[Solver Service] Sending request to Mistral API...");

        const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: "mistral-large-latest",
                messages,
                max_tokens: 8192,
                temperature: 0.3,
            }),
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("[Solver Service] API error:", response.status, errorText);
            return null;
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            console.error("[Solver Service] No content in response");
            return null;
        }

        // Parse the JSON response
        let result: SolverResult | null;
        try {
            result = JSON.parse(content);
        } catch (parseError) {
            console.warn("[Solver Service] Standard parse failed, calling JSON Outputer...");
            result = await repairJsonForService<SolverResult>("solver", content, (parseError as Error).message);
        }

        if (!result) {
            console.error("[Solver Service] Failed to parse JSON response");
            return null;
        }

        console.log("[Solver Service] Solution generated:");
        console.log(JSON.stringify(result, null, 2));

        return result;
    } catch (error) {
        console.error("[Solver Service] Error generating solution:", error);
        return null;
    }
}

/**
 * Creates a default/empty solver result for error cases
 */
export function createEmptySolverResult(): SolverResult {
    return {
        solution: {
            answer: "Unable to generate a solution. Please try again.",
            key_points: [],
            reasoning: "An error occurred during processing.",
            domain_expertise: {
                field: "unknown",
                concepts_used: [],
                assumptions_made: [],
            },
        },
        content_structure: {
            main_elements: [],
            relationships: [],
            hierarchy: "flat",
        },
        visualization_hints: {
            suggested_emphasis: [],
            important_flows: [],
            groupings: [],
        },
    };
}
