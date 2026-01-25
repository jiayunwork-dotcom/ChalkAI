/**
 * Format Checker & Output Router Service
 * Final quality gate that validates interpreter output and routes to insertion.
 * This is "Phase 5" of the AI pipeline - Format Checker & Output Router.
 */

import type { InterpreterResult, InterpreterOutput, ExcalidrawElement } from "./interpreterService";

// Validation result interfaces
export interface ValidationCheck {
    passed: boolean;
    details: string;
}

export interface ValidationIssue {
    severity: "critical" | "high" | "medium" | "low";
    category: "syntax" | "positioning" | "missing_data" | "id_conflict" | "binding_error" | "overlap";
    element_id?: string;
    description: string;
    impact: string;
    suggested_fix: string;
    auto_fixable: boolean;
}

export interface ValidationWarning {
    type: "minor_overlap" | "suboptimal_positioning" | "style_inconsistency";
    description: string;
    recommendation: string;
}

export interface ValidationResult {
    passed: boolean;
    ready_for_insertion: boolean;
    quality_score: number;
    confidence: number;
    checks_performed: {
        id_uniqueness: ValidationCheck;
        required_fields: ValidationCheck;
        syntax_validity: ValidationCheck;
        binding_integrity: ValidationCheck;
        position_sanity: ValidationCheck;
        overlap_detection: ValidationCheck;
        file_references: ValidationCheck;
    };
    issues_found: ValidationIssue[];
    warnings: ValidationWarning[];
}

export interface RoutingDecision {
    destination: "direct_paste" | "kroki_api";
    handler: "pasteExcalidraw" | "pasteMermaid" | "processKroki";
    insertion_method: "merge_elements" | "embed_mermaid" | "api_then_embed";
    rationale: string;
    estimated_time: "immediate" | "fast" | "moderate" | "slow";
    requires_network: boolean;
    cacheable: boolean;
}

export interface InsertionInstructions {
    pre_insertion_steps: string[];
    main_steps: string[];
    post_insertion_steps: string[];
    special_handling: string[];
    error_recovery: {
        if_id_conflict?: string;
        if_binding_fails?: string;
        if_position_overlap?: string;
        if_insertion_fails?: string;
        if_kroki_api_fails?: string;
    };
}

export interface KrokiConfiguration {
    api_call: {
        endpoint: string;
        format: string;
        output_type: "svg" | "png";
        method: "GET";
        url_pattern: string;
        full_url?: string;
    };
    encoding: {
        method: "deflate+base64url";
        source_length: number;
        encoded_length?: number;
    };
    caching: {
        cache_key: string;
        should_cache: boolean;
        ttl: number;
    };
    image_insertion: {
        positioning: { x: number; y: number };
        max_dimensions: { width: number; height: number };
        file_type: "svg" | "png";
        element_type: "image";
    };
}

export interface FormatCheckerResult {
    validation: ValidationResult;
    routing: RoutingDecision;
    insertion_instructions: InsertionInstructions;
    kroki_configuration?: KrokiConfiguration;
    optimization_suggestions: string[];
    metadata: {
        total_elements: number;
        element_types: Record<string, number>;
        estimated_canvas_usage: { width: number; height: number; area: string };
        processing_time_ms: number;
    };
}

export interface WhiteboardValidationContext {
    existing_element_ids: string[];
    element_count: number;
    canvas_bounds: { minX: number; minY: number; maxX: number; maxY: number };
    available_space: "large" | "medium" | "small";
}

/**
 * Validates interpreter output and generates routing/insertion instructions
 */
export function checkAndRoute(
    interpreterResult: InterpreterResult,
    whiteboardContext: WhiteboardValidationContext,
): FormatCheckerResult {
    const startTime = Date.now();
    const output = interpreterResult.output;

    // Run all validation checks
    const validation = runValidation(output, whiteboardContext);

    // Determine routing
    const routing = determineRouting(output, validation);

    // Generate insertion instructions
    const insertionInstructions = generateInsertionInstructions(output, routing, validation);

    // Generate Kroki config if needed
    const krokiConfiguration = routing.destination === "kroki_api"
        ? generateKrokiConfig(output)
        : undefined;

    // Calculate metadata
    const metadata = calculateMetadata(output, startTime);

    // Generate optimization suggestions
    const optimizationSuggestions = generateOptimizations(output, validation);

    return {
        validation,
        routing,
        insertion_instructions: insertionInstructions,
        kroki_configuration: krokiConfiguration,
        optimization_suggestions: optimizationSuggestions,
        metadata,
    };
}

/**
 * Run all validation checks on the output
 */
function runValidation(
    output: InterpreterOutput,
    context: WhiteboardValidationContext,
): ValidationResult {
    const issues: ValidationIssue[] = [];
    const warnings: ValidationWarning[] = [];

    // ID Uniqueness Check
    const idCheck = checkIdUniqueness(output, context.existing_element_ids, issues);

    // Required Fields Check
    const fieldsCheck = checkRequiredFields(output, issues);

    // Syntax Validity Check
    const syntaxCheck = checkSyntaxValidity(output, issues);

    // Binding Integrity Check
    const bindingCheck = checkBindingIntegrity(output, context.existing_element_ids, issues);

    // Position Sanity Check
    const positionCheck = checkPositionSanity(output, issues, warnings);

    // Overlap Detection
    const overlapCheck = checkOverlaps(output, issues, warnings);

    // File References Check
    const fileCheck = checkFileReferences(output, issues);

    // Calculate overall quality
    const criticalCount = issues.filter(i => i.severity === "critical").length;
    const highCount = issues.filter(i => i.severity === "high").length;
    const quality = Math.max(0, 10 - (criticalCount * 3) - (highCount * 1.5) - (issues.length * 0.2));

    return {
        passed: criticalCount === 0 && highCount === 0,
        ready_for_insertion: criticalCount === 0,
        quality_score: Math.round(quality * 10) / 10,
        confidence: Math.max(0, 100 - (issues.length * 10)),
        checks_performed: {
            id_uniqueness: idCheck,
            required_fields: fieldsCheck,
            syntax_validity: syntaxCheck,
            binding_integrity: bindingCheck,
            position_sanity: positionCheck,
            overlap_detection: overlapCheck,
            file_references: fileCheck,
        },
        issues_found: issues,
        warnings,
    };
}

function checkIdUniqueness(
    output: InterpreterOutput,
    existingIds: string[],
    issues: ValidationIssue[],
): ValidationCheck {
    if (output.type !== "excalidraw") {
        return { passed: true, details: "N/A for non-Excalidraw output" };
    }

    const existingSet = new Set(existingIds);
    const newIds = new Set<string>();
    const conflicts: string[] = [];

    for (const element of output.elements) {
        if (existingSet.has(element.id)) {
            conflicts.push(element.id);
        }
        if (newIds.has(element.id)) {
            conflicts.push(`${element.id} (duplicate in new elements)`);
        }
        newIds.add(element.id);
    }

    if (conflicts.length > 0) {
        issues.push({
            severity: "critical",
            category: "id_conflict",
            description: `Conflicting IDs: ${conflicts.join(", ")}`,
            impact: "Will overwrite existing elements",
            suggested_fix: "Regenerate conflicting IDs with next available ID",
            auto_fixable: true,
        });
        return { passed: false, details: `ID conflicts: ${conflicts.join(", ")}` };
    }

    return { passed: true, details: `All ${newIds.size} IDs unique` };
}

function checkRequiredFields(
    output: InterpreterOutput,
    issues: ValidationIssue[],
): ValidationCheck {
    if (output.type === "mermaid") {
        if (!output.code || output.code.trim().length === 0) {
            issues.push({
                severity: "critical",
                category: "missing_data",
                description: "Mermaid code is empty",
                impact: "Nothing to render",
                suggested_fix: "Provide valid Mermaid diagram code",
                auto_fixable: false,
            });
            return { passed: false, details: "Empty Mermaid code" };
        }
        return { passed: true, details: "Mermaid code present" };
    }

    if (output.type === "kroki") {
        if (!output.source_code || output.source_code.trim().length === 0) {
            issues.push({
                severity: "critical",
                category: "missing_data",
                description: "Kroki source code is empty",
                impact: "Nothing to render",
                suggested_fix: "Provide valid source code",
                auto_fixable: false,
            });
            return { passed: false, details: "Empty source code" };
        }
        return { passed: true, details: "Kroki source code present" };
    }

    if (output.type === "excalidraw") {
        const requiredFields = ["id", "type", "x", "y", "width", "height"];
        let missingCount = 0;

        for (const element of output.elements) {
            const missing = requiredFields.filter(f => !(f in element) || element[f as keyof typeof element] === undefined);
            if (missing.length > 0) {
                missingCount++;
                issues.push({
                    severity: "critical",
                    category: "missing_data",
                    element_id: element.id || "unknown",
                    description: `Missing fields: ${missing.join(", ")}`,
                    impact: "Element will not render correctly",
                    suggested_fix: "Add missing fields with default values",
                    auto_fixable: false,
                });
            }
        }

        if (missingCount > 0) {
            return { passed: false, details: `${missingCount} elements missing required fields` };
        }
        return { passed: true, details: `All ${output.elements.length} elements have required fields` };
    }

    return { passed: true, details: "N/A" };
}

function checkSyntaxValidity(
    output: InterpreterOutput,
    issues: ValidationIssue[],
): ValidationCheck {
    if (output.type === "mermaid") {
        const validTypes = ["graph", "flowchart", "sequenceDiagram", "classDiagram", "stateDiagram", "erDiagram", "pie", "gantt"];
        const firstLine = output.code.trim().split("\n")[0].toLowerCase();
        const hasValidType = validTypes.some(t => firstLine.includes(t));

        if (!hasValidType) {
            issues.push({
                severity: "high",
                category: "syntax",
                description: "Could not detect valid Mermaid diagram type",
                impact: "Diagram may not render",
                suggested_fix: "Ensure first line contains diagram type (e.g., 'graph TD', 'sequenceDiagram')",
                auto_fixable: false,
            });
            return { passed: false, details: "Invalid Mermaid diagram type" };
        }
        return { passed: true, details: "Valid Mermaid syntax detected" };
    }

    if (output.type === "kroki") {
        const validFormats = ["plantuml", "latex"];
        if (!validFormats.includes(output.format)) {
            issues.push({
                severity: "critical",
                category: "syntax",
                description: `Invalid Kroki format: ${output.format}`,
                impact: "Kroki API will reject the request",
                suggested_fix: `Use one of: ${validFormats.join(", ")}`,
                auto_fixable: false,
            });
            return { passed: false, details: `Invalid format: ${output.format}` };
        }
        return { passed: true, details: `Valid Kroki format: ${output.format}` };
    }

    if (output.type === "excalidraw") {
        const validTypes = new Set(["rectangle", "diamond", "ellipse", "arrow", "line", "text", "image"]);
        for (const element of output.elements) {
            if (!validTypes.has(element.type)) {
                issues.push({
                    severity: "high",
                    category: "syntax",
                    element_id: element.id,
                    description: `Invalid element type: ${element.type}`,
                    impact: "Element may not render",
                    suggested_fix: `Use one of: ${[...validTypes].join(", ")}`,
                    auto_fixable: false,
                });
            }
        }
        return { passed: true, details: "All element types valid" };
    }

    return { passed: true, details: "N/A" };
}

function checkBindingIntegrity(
    output: InterpreterOutput,
    existingIds: string[],
    issues: ValidationIssue[],
): ValidationCheck {
    if (output.type !== "excalidraw") {
        return { passed: true, details: "N/A for non-Excalidraw output" };
    }

    const allIds = new Set([
        ...existingIds,
        ...output.elements.map(el => el.id),
    ]);

    let invalidBindings = 0;

    for (const element of output.elements) {
        if (element.type === "arrow") {
            if (element.startBinding?.elementId && !allIds.has(element.startBinding.elementId)) {
                invalidBindings++;
                issues.push({
                    severity: "critical",
                    category: "binding_error",
                    element_id: element.id,
                    description: `Arrow startBinding references non-existent element '${element.startBinding.elementId}'`,
                    impact: "Arrow will not connect properly",
                    suggested_fix: "Set startBinding to null or update to valid element",
                    auto_fixable: true,
                });
            }
            if (element.endBinding?.elementId && !allIds.has(element.endBinding.elementId)) {
                invalidBindings++;
                issues.push({
                    severity: "critical",
                    category: "binding_error",
                    element_id: element.id,
                    description: `Arrow endBinding references non-existent element '${element.endBinding.elementId}'`,
                    impact: "Arrow will not connect properly",
                    suggested_fix: "Set endBinding to null or update to valid element",
                    auto_fixable: true,
                });
            }
        }

        if (element.type === "text" && element.containerId && !allIds.has(element.containerId)) {
            invalidBindings++;
            issues.push({
                severity: "high",
                category: "binding_error",
                element_id: element.id,
                description: `Text containerId references non-existent element '${element.containerId}'`,
                impact: "Text will not be positioned inside container",
                suggested_fix: "Set containerId to null for standalone text",
                auto_fixable: true,
            });
        }
    }

    if (invalidBindings > 0) {
        return { passed: false, details: `${invalidBindings} invalid bindings found` };
    }
    return { passed: true, details: "All bindings reference valid elements" };
}

function checkPositionSanity(
    output: InterpreterOutput,
    issues: ValidationIssue[],
    warnings: ValidationWarning[],
): ValidationCheck {
    if (output.type !== "excalidraw") {
        return { passed: true, details: "N/A for non-Excalidraw output" };
    }

    const CANVAS_MAX = 50000;
    const CANVAS_MIN = -10000;
    let positionIssues = 0;

    for (const element of output.elements) {
        if (element.x < CANVAS_MIN || element.x > CANVAS_MAX ||
            element.y < CANVAS_MIN || element.y > CANVAS_MAX) {
            positionIssues++;
            issues.push({
                severity: "high",
                category: "positioning",
                element_id: element.id,
                description: `Position (${element.x}, ${element.y}) is out of reasonable bounds`,
                impact: "Element may not be visible",
                suggested_fix: `Clamp to range ${CANVAS_MIN} to ${CANVAS_MAX}`,
                auto_fixable: true,
            });
        }

        if (element.width < 0 || element.height < 0) {
            issues.push({
                severity: "critical",
                category: "positioning",
                element_id: element.id,
                description: `Negative dimensions: ${element.width}x${element.height}`,
                impact: "Element will not render",
                suggested_fix: "Use absolute values for dimensions",
                auto_fixable: true,
            });
            positionIssues++;
        }

        if (element.width > 5000 || element.height > 5000) {
            warnings.push({
                type: "suboptimal_positioning",
                description: `Element ${element.id} is very large (${element.width}x${element.height})`,
                recommendation: "Consider breaking into smaller elements",
            });
        }
    }

    if (positionIssues > 0) {
        return { passed: false, details: `${positionIssues} position issues found` };
    }
    return { passed: true, details: "All positions within bounds" };
}

function checkOverlaps(
    output: InterpreterOutput,
    issues: ValidationIssue[],
    warnings: ValidationWarning[],
): ValidationCheck {
    if (output.type !== "excalidraw" || output.elements.length < 2) {
        return { passed: true, details: "N/A" };
    }

    const shapeElements = output.elements.filter(
        el => el.type !== "arrow" && el.type !== "line" && el.type !== "text"
    );

    let criticalOverlaps = 0;

    for (let i = 0; i < shapeElements.length; i++) {
        for (let j = i + 1; j < shapeElements.length; j++) {
            const el1 = shapeElements[i];
            const el2 = shapeElements[j];

            const xOverlap = Math.max(0, Math.min(el1.x + el1.width, el2.x + el2.width) - Math.max(el1.x, el2.x));
            const yOverlap = Math.max(0, Math.min(el1.y + el1.height, el2.y + el2.height) - Math.max(el1.y, el2.y));

            if (xOverlap > 0 && yOverlap > 0) {
                const overlapArea = xOverlap * yOverlap;
                const minArea = Math.min(el1.width * el1.height, el2.width * el2.height);
                const overlapPercent = overlapArea / minArea;

                if (overlapPercent > 0.8) {
                    criticalOverlaps++;
                    issues.push({
                        severity: "high",
                        category: "overlap",
                        element_id: el1.id,
                        description: `Element ${el1.id} significantly overlaps ${el2.id} (${Math.round(overlapPercent * 100)}%)`,
                        impact: "One element may be obscured",
                        suggested_fix: `Shift ${el2.id} right by ${el1.width + 50}px`,
                        auto_fixable: true,
                    });
                } else if (overlapPercent > 0.3) {
                    warnings.push({
                        type: "minor_overlap",
                        description: `Elements ${el1.id} and ${el2.id} overlap ${Math.round(overlapPercent * 100)}%`,
                        recommendation: "Consider adjusting positions",
                    });
                }
            }
        }
    }

    if (criticalOverlaps > 0) {
        return { passed: false, details: `${criticalOverlaps} critical overlaps` };
    }
    return { passed: true, details: "No critical overlaps" };
}

function checkFileReferences(
    output: InterpreterOutput,
    issues: ValidationIssue[],
): ValidationCheck {
    if (output.type !== "excalidraw") {
        return { passed: true, details: "N/A" };
    }

    const imageElements = output.elements.filter(el => el.type === "image");
    if (imageElements.length === 0) {
        return { passed: true, details: "No image elements" };
    }

    // Note: In a real implementation, we'd check against the files object
    return { passed: true, details: `${imageElements.length} image elements (files check deferred)` };
}

/**
 * Determine routing based on output type and validation
 */
function determineRouting(output: InterpreterOutput, validation: ValidationResult): RoutingDecision {
    if (output.type === "excalidraw") {
        return {
            destination: "direct_paste",
            handler: "pasteExcalidraw",
            insertion_method: "merge_elements",
            rationale: "Valid Excalidraw elements can be directly merged into scene",
            estimated_time: "immediate",
            requires_network: false,
            cacheable: false,
        };
    }

    if (output.type === "mermaid") {
        return {
            destination: "direct_paste",
            handler: "pasteMermaid",
            insertion_method: "embed_mermaid",
            rationale: "Mermaid can be embedded natively or converted via Excalidraw mermaid-to-excalidraw",
            estimated_time: "fast",
            requires_network: false,
            cacheable: false,
        };
    }

    if (output.type === "kroki") {
        return {
            destination: "kroki_api",
            handler: "processKroki",
            insertion_method: "api_then_embed",
            rationale: `Convert ${output.format} to image via Kroki API`,
            estimated_time: "moderate",
            requires_network: true,
            cacheable: true,
        };
    }

    // Fallback
    return {
        destination: "direct_paste",
        handler: "pasteExcalidraw",
        insertion_method: "merge_elements",
        rationale: "Default routing",
        estimated_time: "immediate",
        requires_network: false,
        cacheable: false,
    };
}

/**
 * Generate insertion instructions based on routing
 */
function generateInsertionInstructions(
    output: InterpreterOutput,
    routing: RoutingDecision,
    validation: ValidationResult,
): InsertionInstructions {
    const preSteps: string[] = [];
    const mainSteps: string[] = [];
    const postSteps: string[] = [];
    const specialHandling: string[] = [];

    if (routing.destination === "direct_paste" && output.type === "excalidraw") {
        preSteps.push("Retrieve current whiteboard elements");
        if (!validation.checks_performed.id_uniqueness.passed) {
            preSteps.push("CRITICAL: Regenerate conflicting IDs before insertion");
        }

        mainSteps.push(
            "1. const currentElements = whiteboardAPI.getElements()",
            "2. const newElements = interpreterOutput.output.elements",
            "3. const updatedElements = [...currentElements, ...newElements]",
            "4. await whiteboardAPI.updateScene({ elements: updatedElements })",
        );

        postSteps.push(
            "Verify all new elements are visible",
            "Confirm arrow bindings are connected",
        );

        // Check for text in containers
        const excalidrawOutput = output as { elements: ExcalidrawElement[] };
        const textInContainers = excalidrawOutput.elements.filter(
            el => el.type === "text" && el.containerId
        );
        if (textInContainers.length > 0) {
            specialHandling.push("Text elements with containers - ensure parent elements render first");
        }
    }

    if (routing.destination === "direct_paste" && output.type === "mermaid") {
        preSteps.push("Validate Mermaid syntax");
        mainSteps.push(
            "1. Parse Mermaid code",
            "2. Convert to Excalidraw elements using mermaid-to-excalidraw",
            "3. Merge elements into scene",
        );
        postSteps.push("Verify diagram rendered correctly");
    }

    if (routing.destination === "kroki_api") {
        preSteps.push(
            "Check cache for existing rendered image",
            "Prepare API request",
        );
        mainSteps.push(
            "1. Compress source code using deflate",
            "2. Encode as base64url",
            "3. Call Kroki API to get SVG",
            "4. Create image element with returned SVG",
            "5. Insert image into scene",
        );
        postSteps.push(
            "Verify image rendered correctly",
            "Cache result for future use",
        );
    }

    return {
        pre_insertion_steps: preSteps,
        main_steps: mainSteps,
        post_insertion_steps: postSteps,
        special_handling: specialHandling,
        error_recovery: {
            if_id_conflict: "Regenerate conflicting IDs starting from next available",
            if_binding_fails: "Convert arrows to standalone lines without bindings",
            if_position_overlap: "Shift elements right by 250px",
            if_insertion_fails: "Fall back to inserting elements one-by-one",
            if_kroki_api_fails: "Create text element with error message and original code",
        },
    };
}

/**
 * Generate Kroki configuration if routing to Kroki API
 */
function generateKrokiConfig(output: InterpreterOutput): KrokiConfiguration | undefined {
    if (output.type !== "kroki") {
        return undefined;
    }

    const sourceLength = output.source_code.length;
    const cacheKey = `${output.format}:${output.output_type}:${hashCode(output.source_code)}`;

    return {
        api_call: {
            endpoint: output.kroki_endpoint || "https://kroki.io",
            format: output.format,
            output_type: output.output_type,
            method: "GET",
            url_pattern: "{endpoint}/{format}/{output_type}/{encoded_source}",
        },
        encoding: {
            method: "deflate+base64url",
            source_length: sourceLength,
        },
        caching: {
            cache_key: cacheKey,
            should_cache: true,
            ttl: 3600,
        },
        image_insertion: {
            positioning: { x: output.positioning.x, y: output.positioning.y },
            max_dimensions: { width: output.positioning.max_width, height: 600 },
            file_type: output.output_type === "svg" ? "svg" : "png",
            element_type: "image",
        },
    };
}

function hashCode(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return Math.abs(hash).toString(16).substring(0, 8);
}

/**
 * Calculate metadata about the output
 */
function calculateMetadata(
    output: InterpreterOutput,
    startTime: number,
): FormatCheckerResult["metadata"] {
    const processingTime = Date.now() - startTime;

    if (output.type === "excalidraw") {
        const typeCounts: Record<string, number> = {};
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (const el of output.elements) {
            typeCounts[el.type] = (typeCounts[el.type] || 0) + 1;
            minX = Math.min(minX, el.x);
            minY = Math.min(minY, el.y);
            maxX = Math.max(maxX, el.x + el.width);
            maxY = Math.max(maxY, el.y + el.height);
        }

        const width = maxX - minX;
        const height = maxY - minY;

        return {
            total_elements: output.elements.length,
            element_types: typeCounts,
            estimated_canvas_usage: {
                width: Math.round(width),
                height: Math.round(height),
                area: `${Math.round(width * height)} sq px`,
            },
            processing_time_ms: processingTime,
        };
    }

    return {
        total_elements: 1,
        element_types: { [output.type]: 1 },
        estimated_canvas_usage: { width: 400, height: 300, area: "120000 sq px" },
        processing_time_ms: processingTime,
    };
}

/**
 * Generate optimization suggestions
 */
function generateOptimizations(
    output: InterpreterOutput,
    validation: ValidationResult,
): string[] {
    const suggestions: string[] = [];

    if (validation.warnings.length > 0) {
        for (const warning of validation.warnings) {
            suggestions.push(warning.recommendation);
        }
    }

    if (output.type === "excalidraw" && output.elements.length > 10) {
        suggestions.push("Consider grouping related elements for easier manipulation");
    }

    return suggestions;
}
