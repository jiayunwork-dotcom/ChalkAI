/**
 * AI Interpreter Service for Visualization Code Generation
 * Takes Planner's execution plan and generates actual visualization code.
 * This is "Phase 4" of the AI pipeline - The Interpreter/Code Generator.
 * Features a self-correction loop with up to 3 iterations.
 */

import type { OCRResult } from "./ocrService";
import type { SolverResult } from "./solverService";
import type { PlannerResult } from "./plannerService";

// Output type definitions
export interface ExcalidrawOutput {
    type: "excalidraw";
    elements: ExcalidrawElement[];
    appState: Record<string, unknown>;
    files: Record<string, unknown>;
}

export interface MermaidOutput {
    type: "mermaid";
    code: string;
}

export interface KrokiOutput {
    type: "kroki";
    format: "plantuml" | "latex";
    source_code: string;
    kroki_endpoint: string;
    output_type: "svg" | "png";
    positioning: { x: number; y: number; max_width: number };
}

export type InterpreterOutput = ExcalidrawOutput | MermaidOutput | KrokiOutput;

// Excalidraw element interface (simplified)
export interface ExcalidrawElement {
    id: string;
    type: "rectangle" | "diamond" | "ellipse" | "arrow" | "line" | "text" | "image";
    x: number;
    y: number;
    width: number;
    height: number;
    angle?: number;
    strokeColor?: string;
    backgroundColor?: string;
    fillStyle?: "hachure" | "solid" | "cross-hatch";
    strokeWidth?: number;
    strokeStyle?: "solid" | "dashed" | "dotted";
    roughness?: number;
    opacity?: number;
    groupIds?: string[];
    frameId?: string | null;
    roundness?: { type: number; value?: number } | null;
    seed?: number;
    version?: number;
    versionNonce?: number;
    isDeleted?: boolean;
    boundElements?: Array<{ id: string; type: string }> | null;
    updated?: number;
    link?: string | null;
    locked?: boolean;
    // Text-specific
    text?: string;
    fontSize?: number;
    fontFamily?: number;
    textAlign?: "left" | "center" | "right";
    verticalAlign?: "top" | "middle";
    containerId?: string | null;
    originalText?: string;
    lineHeight?: number;
    baseline?: number;
    // Arrow-specific
    points?: number[][];
    startBinding?: { elementId: string; focus: number; gap: number } | null;
    endBinding?: { elementId: string; focus: number; gap: number } | null;
    startArrowhead?: string | null;
    endArrowhead?: string | null;
    lastCommittedPoint?: number[] | null;
}

// Self-evaluation interfaces
export interface SelfEvaluation {
    completeness: {
        all_elements_present: boolean;
        missing_elements: string[];
        score: number;
    };
    correctness: {
        syntax_valid: boolean;
        syntax_errors: string[];
        score: number;
    };
    positioning: {
        no_overlaps: boolean;
        follows_layout_plan: boolean;
        score: number;
    };
    aesthetics: {
        consistent_styling: boolean;
        readable_labels: boolean;
        score: number;
    };
    overall_quality: number;
    needs_refinement: boolean;
    critical_issues: string[];
    refinement_priorities: string[];
}

export interface InterpreterResult {
    iteration: number;
    timestamp: string;
    output: InterpreterOutput;
    self_evaluation: SelfEvaluation;
    changes_made: string[];
    is_final: boolean;
    confidence: number;
}

export interface WhiteboardContext {
    existing_elements_count: number;
    next_available_id: string;
    canvas_bounds: { minX: number; minY: number; maxX: number; maxY: number };
    lasso_element_ids?: string[];
}

const INTERPRETER_SYSTEM_PROMPT = `# ROLE: The Interpreter - Code Generator

You are "The Interpreter" - the expert coder who generates production-ready visualization code based on an execution plan.

## YOUR MISSION
Generate code in the specified format (excalidraw, mermaid, or kroki) that visualizes the solution content.

## FORMAT-SPECIFIC RULES

### Excalidraw JSON
Generate array of elements with:
- Unique IDs starting from next_available_id
- Proper positioning following spatial_strategy
- Correct bindings for arrows
- All required properties for each element type

### Mermaid
Generate valid mermaid syntax:
\`\`\`
graph TD
  A[Node] --> B[Node2]
  B --> C{Decision}
  C -->|Yes| D[Result]
\`\`\`

### Kroki (LaTeX/GraphViz/PlantUML)
Generate the source code for the specified format.

## OUTPUT FORMAT (JSON)
{
  "output": {
    "type": "excalidraw|mermaid|kroki",
    "elements": [/* for excalidraw */],
    "code": "/* for mermaid */",
    "format": "plantuml|latex",
    "source_code": "/* for kroki */"
  },
  "self_evaluation": {
    "completeness": {"all_elements_present": true, "missing_elements": [], "score": 9},
    "correctness": {"syntax_valid": true, "syntax_errors": [], "score": 10},
    "positioning": {"no_overlaps": true, "follows_layout_plan": true, "score": 9},
    "aesthetics": {"consistent_styling": true, "readable_labels": true, "score": 9},
    "overall_quality": 9.5,
    "needs_refinement": false,
    "critical_issues": [],
    "refinement_priorities": []
  },
  "changes_made": ["Description of what was generated"],
  "confidence": 95
}

## CRITICAL RULES
1. Use sequential IDs from next_available_id
2. Include ALL elements from the solver's content_structure
3. Follow the planner's spatial_strategy exactly
4. Ensure syntax is valid for the chosen format
5. Self-evaluate honestly and fix any critical issues
6. Output ONLY valid JSON`;

/**
 * Generates visualization code with self-correction loop
 */
export async function generateVisualization(
    ocrData: OCRResult,
    solverResult: SolverResult,
    plannerResult: PlannerResult,
    whiteboardContext: WhiteboardContext,
    userPrompt: string,
    maxIterations: number = 3,
): Promise<InterpreterResult | null> {
    const apiKey = import.meta.env.VITE_APP_MISTRAL_API_KEY;

    if (!apiKey) {
        console.error("[Interpreter Service] Missing VITE_APP_MISTRAL_API_KEY");
        return null;
    }

    let currentIteration = 1;
    let previousResult: InterpreterResult | null = null;

    while (currentIteration <= maxIterations) {
        console.log(`[Interpreter Service] Iteration ${currentIteration}/${maxIterations}`);

        const result = await generateIteration(
            apiKey,
            ocrData,
            solverResult,
            plannerResult,
            whiteboardContext,
            userPrompt,
            currentIteration,
            previousResult,
        );

        if (!result) {
            console.error(`[Interpreter Service] Iteration ${currentIteration} failed`);
            if (previousResult) {
                previousResult.is_final = true;
                return previousResult;
            }
            return null;
        }

        // Check if we should stop iterating
        if (
            result.self_evaluation.overall_quality >= 9.0 &&
            result.self_evaluation.critical_issues.length === 0
        ) {
            console.log(`[Interpreter Service] Quality threshold met (${result.self_evaluation.overall_quality})`);
            result.is_final = true;
            return result;
        }

        if (!result.self_evaluation.needs_refinement) {
            console.log("[Interpreter Service] No refinement needed");
            result.is_final = true;
            return result;
        }

        previousResult = result;
        currentIteration++;
    }

    // Max iterations reached
    if (previousResult) {
        previousResult.is_final = true;
        console.log("[Interpreter Service] Max iterations reached, returning best result");
        return previousResult;
    }

    return null;
}

async function generateIteration(
    apiKey: string,
    ocrData: OCRResult,
    solverResult: SolverResult,
    plannerResult: PlannerResult,
    whiteboardContext: WhiteboardContext,
    userPrompt: string,
    iteration: number,
    previousResult: InterpreterResult | null,
): Promise<InterpreterResult | null> {
    try {
        const inputContext = buildInputContext(
            ocrData,
            solverResult,
            plannerResult,
            whiteboardContext,
            userPrompt,
            iteration,
            previousResult,
        );

        const messages = [
            { role: "system", content: INTERPRETER_SYSTEM_PROMPT },
            { role: "user", content: inputContext },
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
                max_tokens: 8192,
                temperature: 0.2,
            }),
        });

        if (!response.ok) {
            console.error("[Interpreter Service] API error:", response.status);
            return null;
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            return null;
        }

        // Parse JSON response
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
            console.error("[Interpreter Service] No JSON in response");
            return null;
        }

        const parsed = JSON.parse(jsonMatch[0]);

        return {
            iteration,
            timestamp: new Date().toISOString(),
            output: parsed.output,
            self_evaluation: parsed.self_evaluation || createDefaultEvaluation(),
            changes_made: parsed.changes_made || ["Generated visualization"],
            is_final: false,
            confidence: parsed.confidence || 80,
        };
    } catch (error) {
        console.error("[Interpreter Service] Error:", error);
        return null;
    }
}

function buildInputContext(
    ocrData: OCRResult,
    solverResult: SolverResult,
    plannerResult: PlannerResult,
    whiteboardContext: WhiteboardContext,
    userPrompt: string,
    iteration: number,
    previousResult: InterpreterResult | null,
): string {
    let context = `
## User Request: ${userPrompt}

## Format: ${plannerResult.execution_plan.format}
## Rendering Method: ${plannerResult.execution_plan.rendering_method}

## Solver Content:
Main Elements: ${solverResult.content_structure.main_elements.join(", ")}
Hierarchy: ${solverResult.content_structure.hierarchy}
Key Points: ${solverResult.solution.key_points.join("; ")}

## Relationships:
${JSON.stringify(solverResult.content_structure.relationships, null, 2)}

## Planner Tasks:
${plannerResult.task_decomposition.map((t) => `${t.task_id}. ${t.description}`).join("\n")}

## Spatial Strategy:
Layout: ${plannerResult.spatial_strategy.layout_type}
Start Position: (${plannerResult.spatial_strategy.start_position.x}, ${plannerResult.spatial_strategy.start_position.y})
Spacing: node_gap=${plannerResult.spatial_strategy.spacing.node_gap}, vertical_gap=${plannerResult.spatial_strategy.spacing.vertical_gap}
Notes: ${plannerResult.spatial_strategy.positioning_notes}

## Whiteboard Context:
Next Available ID: ${whiteboardContext.next_available_id}
Existing Elements: ${whiteboardContext.existing_elements_count}
Canvas Bounds: ${JSON.stringify(whiteboardContext.canvas_bounds)}

## Iteration: ${iteration}
`;

    if (previousResult && iteration > 1) {
        context += `
## Previous Iteration Issues to Fix:
${previousResult.self_evaluation.critical_issues.join("\n")}

## Refinement Priorities:
${previousResult.self_evaluation.refinement_priorities.join("\n")}
`;
    }

    context += "\nGenerate the visualization code now.";

    return context;
}

function createDefaultEvaluation(): SelfEvaluation {
    return {
        completeness: { all_elements_present: true, missing_elements: [], score: 8 },
        correctness: { syntax_valid: true, syntax_errors: [], score: 8 },
        positioning: { no_overlaps: true, follows_layout_plan: true, score: 8 },
        aesthetics: { consistent_styling: true, readable_labels: true, score: 8 },
        overall_quality: 8,
        needs_refinement: false,
        critical_issues: [],
        refinement_priorities: [],
    };
}

/**
 * Converts mermaid code to Excalidraw elements using the mermaid-to-excalidraw library
 * This is a placeholder - actual implementation would use @excalidraw/mermaid-to-excalidraw
 */
export async function convertMermaidToExcalidraw(
    mermaidCode: string,
): Promise<ExcalidrawElement[] | null> {
    // In production, this would use the mermaid-to-excalidraw library
    console.log("[Interpreter Service] Mermaid conversion placeholder:", mermaidCode.substring(0, 50));
    return null;
}

/**
 * Fetches rendered image from Kroki API
 */
export async function renderWithKroki(
    format: string,
    sourceCode: string,
    outputType: "svg" | "png" = "svg",
): Promise<string | null> {
    try {
        const encodedSource = btoa(unescape(encodeURIComponent(sourceCode)));
        const url = `https://kroki.io/${format}/${outputType}/${encodedSource}`;

        const response = await fetch(url);
        if (!response.ok) {
            console.error("[Interpreter Service] Kroki API error:", response.status);
            return null;
        }

        if (outputType === "svg") {
            return await response.text();
        } else {
            const blob = await response.blob();
            return URL.createObjectURL(blob);
        }
    } catch (error) {
        console.error("[Interpreter Service] Kroki error:", error);
        return null;
    }
}
