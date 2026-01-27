/**
 * AI Planner Service for Whiteboard Visualization
 * Takes Solver output and creates an execution plan for visualization.
 * This is "Phase 3" of the AI pipeline - The Planner/Execution Strategist.
 */

import type { OCRResult } from "./ocrService";
import type { SolverResult } from "./solverService";
import { repairJsonForService } from "./jsonOutputerService";

// Execution Plan interfaces
export interface ExecutionPlan {
    format: "excalidraw" | "mermaid" | "plantuml" | "latex";
    rationale: string;
    rendering_method: "direct_paste" | "kroki_api";
    complexity_estimate: "simple" | "moderate" | "complex";
}

export interface TaskItem {
    task_id: number;
    description: string;
    elements_to_create: string[];
    dependencies: number[];
    estimated_complexity: "simple" | "moderate" | "complex";
}

export interface Spacing {
    node_gap: number;
    vertical_gap: number;
    layer_gap: number;
}

export interface SpatialStrategy {
    layout_type: "vertical" | "horizontal" | "grid" | "radial" | "freeform";
    start_position: { x: number; y: number };
    spacing: Spacing;
    positioning_notes: string;
}

export interface ContextIntegration {
    use_existing_elements: boolean;
    existing_element_indices: number[];
    merge_strategy: "append" | "replace" | "integrate" | "separate";
    preserve_from_lasso: string[];
}

export interface QualityCriteria {
    must_include: string[];
    aesthetic_goals: string[];
    validation_checks: string[];
}

export interface PlannerResult {
    execution_plan: ExecutionPlan;
    task_decomposition: TaskItem[];
    spatial_strategy: SpatialStrategy;
    context_integration: ContextIntegration;
    quality_criteria: QualityCriteria;
}

export interface WhiteboardMetadata {
    existing_elements_count: number;
    available_space: "large" | "medium" | "small";
    canvas_bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const PLANNER_SYSTEM_PROMPT = `# ROLE: The Planner - Execution Strategist

You are "The Planner" - the strategic architect who takes content and plans HOW to visualize it. You decompose work into tasks and choose the OPTIMAL FORMAT.

## SUPPORTED FORMATS

### Native Formats (Direct Integration)
- **mermaid**: Flowcharts, sequence diagrams, graphs - clean structured output
- **excalidraw**: Hand-drawn sketches, teaching diagrams, visual explanations

### Kroki Formats (Rendered as Image)
- **plantuml**: UML diagrams, system architecture, backend design
- **latex**: Mathematical formulas, equations, proofs

## FORMAT SELECTION DECISION TREE

**Step 1: Identify the PRIMARY content type**

### → Algorithm / Logic / Code Flow
Use **mermaid**
- Decision trees, flowcharts
- State machines
- Algorithm visualization
- Data structures
- Process flows

### → Teaching / Explaining / Step-by-Step
Use **excalidraw**
- Tutorial diagrams
- Concept explanations
- Mind maps, brainstorming
- Sketches, wireframes
- Annotations on existing content
- Visual storytelling

### → System Design / Backend / UML
Use **plantuml**
- Class diagrams
- Sequence diagrams (complex)
- Component diagrams
- Database schemas
- API architecture
- Microservices

### → Mathematics / Proofs / Formulas
Use **latex**
- Equations
- Mathematical proofs
- Scientific notation
- Formulas with symbols

### → Unclear or Mixed Content
Use **mermaid** (safe default)
- Most versatile
- Clean output
- Wide compatibility

## OUTPUT FORMAT (JSON)
You MUST respond with ONLY valid JSON:
{
  "execution_plan": {
    "format": "excalidraw|mermaid|plantuml|latex",
    "rationale": "Why this format was chosen",
    "rendering_method": "direct_paste|kroki_api",
    "complexity_estimate": "simple|moderate|complex"
  },
  
  "task_decomposition": [
    {
      "task_id": 1,
      "description": "Create main structure",
      "elements_to_create": ["element1", "element2"],
      "dependencies": [],
      "estimated_complexity": "moderate"
    }
  ],
  
  "spatial_strategy": {
    "layout_type": "vertical|horizontal|grid|radial|freeform",
    "start_position": {"x": 100, "y": 100},
    "spacing": {
      "node_gap": 150,
      "vertical_gap": 100,
      "layer_gap": 200
    },
    "positioning_notes": "Layout instructions"
  },
  
  "context_integration": {
    "use_existing_elements": false,
    "existing_element_indices": [],
    "merge_strategy": "append|replace|integrate|separate",
    "preserve_from_lasso": []
  },
  
  "quality_criteria": {
    "must_include": ["Required elements"],
    "aesthetic_goals": ["Visual goals"],
    "validation_checks": ["Verification steps"]
  }
}

## CRITICAL RULES
1. Choose the BEST format for the content type
2. Break work into logical, sequential tasks
3. Consider whiteboard space - avoid overlaps
4. Be specific about positioning
5. ONLY output valid JSON`;

/**
 * Creates an execution plan for visualizing solver output
 * @param ocrData OCR result from Phase 1
 * @param solverResult Solution from Phase 2
 * @param whiteboardMetadata Current whiteboard state
 * @param userPrompt Original user request
 * @returns Structured execution plan
 */
export async function createExecutionPlan(
    ocrData: OCRResult,
    solverResult: SolverResult,
    whiteboardMetadata: WhiteboardMetadata,
    userPrompt: string,
): Promise<PlannerResult | null> {
    const apiKey = import.meta.env.VITE_APP_MISTRAL_API_KEY;

    if (!apiKey) {
        console.error("[Planner Service] Missing VITE_APP_MISTRAL_API_KEY");
        return null;
    }

    try {
        const inputContext = `
## User Request:
${userPrompt}

## Solver Output:
Answer: ${solverResult.solution.answer}

Key Points:
${solverResult.solution.key_points?.map((p) => `- ${p}`).join("\\n") || "- No key points provided"}

Content Structure:
- Main Elements: ${solverResult.content_structure?.main_elements?.join(", ") || "N/A"}
- Hierarchy: ${solverResult.content_structure?.hierarchy || "N/A"}
- Relationships: ${JSON.stringify(solverResult.content_structure?.relationships || [])}

Visualization Hints:
- Emphasis: ${solverResult.visualization_hints?.suggested_emphasis?.join(", ") || "N/A"}
- Important Flows: ${solverResult.visualization_hints?.important_flows?.join(", ") || "N/A"}
- Groupings: ${solverResult.visualization_hints?.groupings?.join(", ") || "N/A"}

## Whiteboard State:
- Existing Elements: ${whiteboardMetadata.existing_elements_count}
- Available Space: ${whiteboardMetadata.available_space}
- Canvas Bounds: ${JSON.stringify(whiteboardMetadata.canvas_bounds)}

## OCR Context:
- Structure Type: ${ocrData.overall_structure}
- Domain: ${ocrData.domain}
`;

        const messages = [
            {
                role: "system",
                content: PLANNER_SYSTEM_PROMPT,
            },
            {
                role: "user",
                content: `Create an execution plan for visualizing this content:\n${inputContext}`,
            },
        ];

        console.log("[Planner Service] Creating execution plan...");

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
            const errorText = await response.text();
            console.error("[Planner Service] API error:", response.status, errorText);
            return null;
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            console.error("[Planner Service] No content in response");
            return null;
        }

        // Parse JSON response
        let result: PlannerResult | null;
        try {
            result = JSON.parse(content);
        } catch (parseError) {
            console.warn("[Planner Service] Standard parse failed, calling JSON Outputer...");
            result = await repairJsonForService<PlannerResult>("planner", content, (parseError as Error).message);
        }

        if (!result) {
            console.error("[Planner Service] Failed to parse JSON response");
            return null;
        }

        console.log("[Planner Service] Execution plan created:");
        console.log(JSON.stringify(result, null, 2));

        return result;
    } catch (error) {
        console.error("[Planner Service] Error:", error);
        return null;
    }
}

/**
 * Creates a default execution plan for error cases
 */
export function createDefaultPlannerResult(): PlannerResult {
    return {
        execution_plan: {
            format: "excalidraw",
            rationale: "Default to excalidraw for flexibility",
            rendering_method: "direct_paste",
            complexity_estimate: "simple",
        },
        task_decomposition: [
            {
                task_id: 1,
                description: "Create visualization elements",
                elements_to_create: ["Text elements with key information"],
                dependencies: [],
                estimated_complexity: "simple",
            },
        ],
        spatial_strategy: {
            layout_type: "freeform",
            start_position: { x: 100, y: 100 },
            spacing: { node_gap: 100, vertical_gap: 80, layer_gap: 150 },
            positioning_notes: "Place near existing selection",
        },
        context_integration: {
            use_existing_elements: false,
            existing_element_indices: [],
            merge_strategy: "append",
            preserve_from_lasso: [],
        },
        quality_criteria: {
            must_include: ["Key information from solution"],
            aesthetic_goals: ["Clear and readable"],
            validation_checks: ["Elements visible"],
        },
    };
}
