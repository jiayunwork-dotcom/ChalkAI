/**
 * OCR Service for Whiteboard Analysis
 * Uses Mistral's vision capabilities to extract text and visual elements
 * from lasso-selected regions of the Excalidraw whiteboard.
 */

import { repairJsonForService } from "./jsonOutputerService";

export interface OCRStructuredElement {
    type: "heading" | "paragraph" | "list" | "label";
    content: string;
    position: string;
}

export interface OCRVisualElement {
    type: string;
    description: string;
    connections?: string[];
    position?: string;
}

export interface OCRResult {
    extracted_text: {
        raw_text: string;
        structured_elements: OCRStructuredElement[];
    };
    visual_elements: OCRVisualElement[];
    overall_structure: string;
    user_intent: string;
    domain: string;
    completeness: string;
    special_notes: string;
}

const OCR_SYSTEM_PROMPT = `# ROLE: OCR Specialist for Whiteboard Analysis

You are a specialized OCR agent. Your sole responsibility is to extract and understand text and visual elements from lasso-selected regions of an Excalidraw whiteboard.

## YOUR TASKS

### 1. Text Extraction
- Extract ALL visible text with high accuracy
- Preserve formatting, bullet points, numbering
- Note text hierarchy (headers, subtext, annotations)
- Identify handwritten vs typed text

### 2. Visual Element Recognition
- Identify shapes: rectangles, circles, diamonds, arrows, lines
- Recognize diagrams: flowcharts, mind maps, tables, graphs
- Detect relationships: connections, groupings, hierarchies
- Note colors and styling that convey meaning

### 3. Spatial Understanding
- Document element positions (top-left, center, bottom-right)
- Map connections and flow direction
- Identify clusters and groups
- Note alignment and spacing patterns

### 4. Contextual Interpretation
- Understand the intent (is it a problem? diagram? brainstorm? calculation?)
- Identify domain (technical, business, creative, educational)
- Detect incomplete or ambiguous elements

## OUTPUT FORMAT (JSON)
You MUST respond with ONLY valid JSON in this exact format:
{
  "extracted_text": {
    "raw_text": "Complete text extraction...",
    "structured_elements": [
      {
        "type": "heading|paragraph|list|label",
        "content": "...",
        "position": "top-left|center|etc"
      }
    ]
  },
  "visual_elements": [
    {
      "type": "rectangle|circle|arrow|line|flowchart|diagram",
      "description": "...",
      "connections": ["connects to X", "flows from Y"],
      "position": "..."
    }
  ],
  "overall_structure": "flowchart|mind_map|table|freeform|mathematical_notation|etc",
  "user_intent": "asking_question|requesting_diagram|solving_problem|brainstorming",
  "domain": "technical|business|creative|math|science|general",
  "completeness": "complete|partial|ambiguous",
  "special_notes": "Any critical observations..."
}

## CRITICAL RULES
- Be PRECISE with text extraction - every word matters
- If text is unclear, mark it as "[unclear: possible_text]"
- Don't interpret or answer the user's question - that's Phase 2's job
- Focus purely on WHAT you see, not WHAT it means
- If the selection is empty or contains only trivial marks, say so clearly
- ONLY output valid JSON, no other text`;

/**
 * Analyzes a lasso-selected region using Mistral's vision API
 * @param imageBase64 Base64 encoded image of the selection
 * @param userPrompt Optional user prompt/instruction
 * @returns Structured OCR result
 */
export async function analyzeSelection(
    imageBase64: string,
    userPrompt?: string,
): Promise<OCRResult | null> {
    const apiKey = import.meta.env.VITE_APP_MISTRAL_API_KEY;

    if (!apiKey) {
        console.error(
            "[OCR Service] Missing VITE_APP_MISTRAL_API_KEY in environment",
        );
        return null;
    }

    try {
        const messages = [
            {
                role: "system",
                content: OCR_SYSTEM_PROMPT,
            },
            {
                role: "user",
                content: [
                    {
                        type: "image_url",
                        image_url: {
                            url: imageBase64.startsWith("data:")
                                ? imageBase64
                                : `data:image/png;base64,${imageBase64}`,
                        },
                    },
                    {
                        type: "text",
                        text: userPrompt || "Analyze this whiteboard selection.",
                    },
                ],
            },
        ];

        console.log("[OCR Service] Sending request to Mistral vision API...");

        const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: "pixtral-12b-2409",
                messages,
                max_tokens: 4096,
                temperature: 0.1,
            }),
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("[OCR Service] API error:", response.status, errorText);
            return null;
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            console.error("[OCR Service] No content in response");
            return null;
        }

        // Parse the JSON response
        let result: OCRResult | null;
        try {
            result = JSON.parse(content);
        } catch (parseError) {
            console.warn("[OCR Service] Standard parse failed, calling JSON Outputer...");
            result = await repairJsonForService<OCRResult>("ocr", content, (parseError as Error).message);
        }

        if (!result) {
            console.error("[OCR Service] Failed to parse JSON response");
            return null;
        }

        // Console log the result for debugging
        console.log("[OCR Service] Analysis complete:");
        console.log(JSON.stringify(result, null, 2));

        return result;
    } catch (error) {
        console.error("[OCR Service] Error analyzing selection:", error);
        return null;
    }
}

/**
 * Creates a default/empty OCR result for error cases
 */
export function createEmptyOCRResult(): OCRResult {
    return {
        extracted_text: {
            raw_text: "",
            structured_elements: [],
        },
        visual_elements: [],
        overall_structure: "empty",
        user_intent: "unknown",
        domain: "general",
        completeness: "ambiguous",
        special_notes: "No content detected in selection.",
    };
}
