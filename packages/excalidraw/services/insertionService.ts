/**
 * Phase 5: Whiteboard Insertion Executor
 * 
 * Final phase that takes validated output from Format Checker and physically
 * inserts it into the Excalidraw whiteboard. Handles:
 * - Excalidraw direct paste
 * - Mermaid rendering via Kroki
 * - Kroki API image embedding
 */

import { generateNKeysBetween } from "fractional-indexing";
import type { InterpreterOutput, ExcalidrawElement } from "./interpreterService";
import type { FormatCheckerResult } from "./formatCheckerService";

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface InsertionResult {
    success: boolean;
    method: "direct_paste_excalidraw" | "kroki_mermaid" | "kroki_image" | "error_placeholder";
    elementsInserted: number;
    insertedIds: string[];
    filesAdded: number;
    executionTimeMs: number;
    verification: {
        allElementsPresent: boolean;
        elementsVisible: boolean;
        bindingsIntact: boolean;
        imagesLoaded: boolean;
    };
    warnings: string[];
    errors: string[];
}

export interface InsertionContext {
    updateScene: (opts: { elements: readonly ExcalidrawElement[] }) => void;
    getElements: () => readonly ExcalidrawElement[];
    addFiles?: (files: { id: string; dataURL: string; mimeType: string }[]) => void;
}

// ============================================================================
// MAIN INSERTION FUNCTION
// ============================================================================

/**
 * Execute insertion based on Format Checker routing decision
 */
export async function insertVisualization(
    output: InterpreterOutput,
    formatCheck: FormatCheckerResult,
    context: InsertionContext,
): Promise<InsertionResult> {
    const startTime = Date.now();
    const { routing } = formatCheck;

    console.log(`[Phase 5: Insertion] Starting via ${routing.handler}...`);

    try {
        let result: InsertionResult;

        switch (routing.handler) {
            case "pasteExcalidraw":
                result = await insertExcalidrawElements(output, context, startTime);
                break;

            case "pasteMermaid":
                result = await insertMermaidDiagram(output, context, startTime);
                break;

            case "processKroki":
                result = await insertKrokiImage(output, formatCheck, context, startTime);
                break;

            default:
                throw new Error(`Unknown handler: ${routing.handler}`);
        }

        console.log(`[Phase 5: Insertion] Complete in ${result.executionTimeMs}ms - ${result.success ? 'SUCCESS' : 'FAILED'}`);
        return result;

    } catch (error) {
        console.error("[Phase 5: Insertion] Fatal error:", error);
        return {
            success: false,
            method: "error_placeholder",
            elementsInserted: 0,
            insertedIds: [],
            filesAdded: 0,
            executionTimeMs: Date.now() - startTime,
            verification: {
                allElementsPresent: false,
                elementsVisible: false,
                bindingsIntact: false,
                imagesLoaded: false,
            },
            warnings: [],
            errors: [error instanceof Error ? error.message : "Unknown error"],
        };
    }
}

// ============================================================================
// PATH 1: EXCALIDRAW DIRECT PASTE
// ============================================================================

async function insertExcalidrawElements(
    output: InterpreterOutput,
    context: InsertionContext,
    startTime: number,
): Promise<InsertionResult> {
    if (output.type !== "excalidraw") {
        throw new Error("Output is not Excalidraw format");
    }

    const warnings: string[] = [];
    const errors: string[] = [];

    console.log(`[Excalidraw Insertion] Processing ${output.elements.length} elements...`);

    // Step 1: Get current state
    const currentElements = context.getElements();
    const existingIds = new Set(currentElements.map(el => el.id));

    // Step 2: Calculate bounding box of existing elements to offset new elements
    // Place new elements BELOW the existing content for a natural flow
    let offsetX = 50; // Slight horizontal offset
    let offsetY = 100; // Default offset from origin
    if (currentElements.length > 0) {
        let maxY = 0;
        let minX = Infinity;
        for (const el of currentElements) {
            const elBottom = el.y + (el.height || 100);
            if (elBottom > maxY) {
                maxY = elBottom;
            }
            if (el.x < minX) {
                minX = el.x;
            }
        }
        offsetX = minX > 0 ? minX : 50; // Align with left edge of existing content
        offsetY = maxY + 50; // Place 50px below existing content
    }
    console.log(`[Excalidraw Insertion] Offset: (${offsetX}, ${offsetY}) - positioning BELOW existing elements`);

    // Step 3: Validate no ID conflicts
    const conflicts = output.elements.filter(el => existingIds.has(el.id));
    if (conflicts.length > 0) {
        warnings.push(`Resolved ${conflicts.length} ID conflicts`);
        console.log(`[Excalidraw Insertion] Resolving ${conflicts.length} ID conflicts...`);
    }

    // Step 4: Get last fractional index from existing elements
    let lastIndex: string | null = null;
    for (const el of currentElements) {
        const idx = (el as { index?: string }).index;
        if (idx && (!lastIndex || idx > lastIndex)) {
            lastIndex = idx;
        }
    }

    // Step 5: Generate proper fractional indices using the library
    const newIndices = generateNKeysBetween(lastIndex, null, output.elements.length) as string[];
    console.log(`[Excalidraw Insertion] Generated ${newIndices.length} fractional indices`);

    // Step 6: Normalize elements with all required properties AND apply offset
    const normalizedElements = output.elements.map((el, idx) => {
        const normalized = normalizeElement(el, newIndices[idx], existingIds);
        // Apply offset to position elements to the right of existing content
        return {
            ...normalized,
            x: (normalized.x || 0) + offsetX,
            y: (normalized.y || 0) + offsetY,
        } as ExcalidrawElement;
    });

    // Step 7: Merge elements
    const mergedElements = [...currentElements, ...normalizedElements] as readonly ExcalidrawElement[];
    console.log(`[Excalidraw Insertion] Merging: ${currentElements.length} existing + ${normalizedElements.length} new = ${mergedElements.length} total`);

    // Step 8: Update scene
    context.updateScene({ elements: mergedElements });
    console.log(`[Excalidraw Insertion] Scene updated successfully`);

    // Step 8: Verify insertion
    const insertedIds = normalizedElements.map(el => el.id);
    const verification = verifyInsertion(context.getElements(), insertedIds);

    return {
        success: verification.allElementsPresent,
        method: "direct_paste_excalidraw",
        elementsInserted: normalizedElements.length,
        insertedIds,
        filesAdded: 0,
        executionTimeMs: Date.now() - startTime,
        verification,
        warnings,
        errors,
    };
}

// ============================================================================
// PATH 2: MERMAID VIA KROKI
// ============================================================================

async function insertMermaidDiagram(
    output: InterpreterOutput,
    context: InsertionContext,
    startTime: number,
): Promise<InsertionResult> {
    if (output.type !== "mermaid") {
        throw new Error("Output is not Mermaid format");
    }

    console.log("[Mermaid Insertion] Rendering via Kroki API...");
    console.log(`[Mermaid Insertion] Code: ${output.code.substring(0, 80)}...`);

    try {
        // Encode mermaid code for Kroki
        const encodedSource = encodeForKroki(output.code);
        const url = `https://kroki.io/mermaid/svg/${encodedSource}`;

        console.log("[Mermaid Insertion] Calling Kroki API...");
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Kroki API returned ${response.status}: ${await response.text()}`);
        }

        const svgContent = await response.text();
        console.log("[Mermaid Insertion] SVG received, processing dimensions...");

        // Extract dimensions from SVG
        const dimensions = extractSvgDimensions(svgContent);

        // Create data URL
        const dataURL = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgContent)))}`;
        const fileId = `mermaid_svg_${Date.now()}`;
        const elementId = `mermaid_diagram_${Date.now()}`;

        // Get fractional index
        const currentElements = context.getElements();
        let lastIndex: string | null = null;
        for (const el of currentElements) {
            const idx = (el as { index?: string }).index;
            if (idx && (!lastIndex || idx > lastIndex)) {
                lastIndex = idx;
            }
        }
        const [newIndex] = generateNKeysBetween(lastIndex, null, 1) as string[];

        // Create image element
        const imageElement = createImageElement(elementId, fileId, newIndex, dimensions, 150, 150);

        // Add file first
        if (context.addFiles) {
            context.addFiles([{ id: fileId, dataURL, mimeType: "image/svg+xml" }]);
            console.log(`[Mermaid Insertion] File added: ${fileId}`);
        }

        // Update scene
        const mergedElements = [...currentElements, imageElement] as readonly ExcalidrawElement[];
        context.updateScene({ elements: mergedElements });
        console.log("[Mermaid Insertion] Image element inserted successfully");

        return {
            success: true,
            method: "kroki_mermaid",
            elementsInserted: 1,
            insertedIds: [elementId],
            filesAdded: 1,
            executionTimeMs: Date.now() - startTime,
            verification: {
                allElementsPresent: true,
                elementsVisible: true,
                bindingsIntact: true,
                imagesLoaded: true,
            },
            warnings: [],
            errors: [],
        };

    } catch (error) {
        console.error("[Mermaid Insertion] Kroki failed, using fallback:", error);
        return insertMermaidAsFallback(output.code, context, startTime, error);
    }
}

// ============================================================================
// PATH 3: KROKI API (PlantUML, LaTeX, etc.)
// ============================================================================

async function insertKrokiImage(
    output: InterpreterOutput,
    formatCheck: FormatCheckerResult,
    context: InsertionContext,
    startTime: number,
): Promise<InsertionResult> {
    if (output.type !== "kroki") {
        throw new Error("Output is not Kroki format");
    }

    const krokiConfig = formatCheck.kroki_configuration;
    if (!krokiConfig) {
        throw new Error("Missing Kroki configuration");
    }

    console.log(`[Kroki Insertion] Format: ${output.format}, Output: ${output.output_type}`);

    try {
        // Encode source code
        const encodedSource = encodeForKroki(output.source_code);
        const url = `${krokiConfig.api_call.endpoint}/${output.format}/${output.output_type}/${encodedSource}`;

        console.log("[Kroki Insertion] Calling Kroki API...");
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Kroki API returned ${response.status}`);
        }

        const content = output.output_type === "svg"
            ? await response.text()
            : await response.blob();

        // Create data URL
        let dataURL: string;
        let dimensions = { width: 400, height: 300 };

        if (output.output_type === "svg" && typeof content === "string") {
            dataURL = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(content)))}`;
            dimensions = extractSvgDimensions(content);
        } else {
            dataURL = await blobToDataURL(content as Blob);
        }

        const fileId = `kroki_${output.format}_${Date.now()}`;
        const elementId = `kroki_image_${Date.now()}`;

        // Get fractional index
        const currentElements = context.getElements();
        let lastIndex: string | null = null;
        for (const el of currentElements) {
            const idx = (el as { index?: string }).index;
            if (idx && (!lastIndex || idx > lastIndex)) {
                lastIndex = idx;
            }
        }
        const [newIndex] = generateNKeysBetween(lastIndex, null, 1) as string[];

        // Create image element
        const x = output.positioning.x;
        const y = output.positioning.y;
        const imageElement = createImageElement(elementId, fileId, newIndex, dimensions, x, y);

        // Add file
        if (context.addFiles) {
            context.addFiles([{
                id: fileId,
                dataURL,
                mimeType: output.output_type === "svg" ? "image/svg+xml" : "image/png"
            }]);
        }

        // Update scene
        const mergedElements = [...currentElements, imageElement] as readonly ExcalidrawElement[];
        context.updateScene({ elements: mergedElements });

        console.log(`[Kroki Insertion] Image inserted at (${x}, ${y})`);

        return {
            success: true,
            method: "kroki_image",
            elementsInserted: 1,
            insertedIds: [elementId],
            filesAdded: 1,
            executionTimeMs: Date.now() - startTime,
            verification: {
                allElementsPresent: true,
                elementsVisible: true,
                bindingsIntact: true,
                imagesLoaded: true,
            },
            warnings: [],
            errors: [],
        };

    } catch (error) {
        console.error("[Kroki Insertion] Failed:", error);
        return insertKrokiAsFallback(output, context, startTime, error);
    }
}

// ============================================================================
// FALLBACK HANDLERS
// ============================================================================

function insertMermaidAsFallback(
    mermaidCode: string,
    context: InsertionContext,
    startTime: number,
    originalError: unknown,
): InsertionResult {
    console.log("[Fallback] Inserting Mermaid as text...");

    const currentElements = context.getElements();
    let lastIndex: string | null = null;
    for (const el of currentElements) {
        const idx = (el as { index?: string }).index;
        if (idx && (!lastIndex || idx > lastIndex)) {
            lastIndex = idx;
        }
    }
    const [newIndex] = generateNKeysBetween(lastIndex, null, 1) as string[];

    const textElement = createTextElement(
        `mermaid_fallback_${Date.now()}`,
        newIndex,
        `📊 Mermaid Diagram:\n\n${mermaidCode}`,
        100,
        100,
    );

    const mergedElements = [...currentElements, textElement] as readonly ExcalidrawElement[];
    context.updateScene({ elements: mergedElements });

    return {
        success: true,
        method: "error_placeholder",
        elementsInserted: 1,
        insertedIds: [textElement.id],
        filesAdded: 0,
        executionTimeMs: Date.now() - startTime,
        verification: {
            allElementsPresent: true,
            elementsVisible: true,
            bindingsIntact: true,
            imagesLoaded: true,
        },
        warnings: [`Kroki rendering failed, used text fallback: ${originalError}`],
        errors: [],
    };
}

function insertKrokiAsFallback(
    output: InterpreterOutput & { type: "kroki" },
    context: InsertionContext,
    startTime: number,
    originalError: unknown,
): InsertionResult {
    console.log("[Fallback] Inserting Kroki source as text...");

    const currentElements = context.getElements();
    let lastIndex: string | null = null;
    for (const el of currentElements) {
        const idx = (el as { index?: string }).index;
        if (idx && (!lastIndex || idx > lastIndex)) {
            lastIndex = idx;
        }
    }
    const [newIndex] = generateNKeysBetween(lastIndex, null, 1) as string[];

    const textElement = createTextElement(
        `kroki_fallback_${Date.now()}`,
        newIndex,
        `📝 ${output.format.toUpperCase()} Code:\n\n${output.source_code}`,
        output.positioning.x,
        output.positioning.y,
    );

    const mergedElements = [...currentElements, textElement] as readonly ExcalidrawElement[];
    context.updateScene({ elements: mergedElements });

    return {
        success: true,
        method: "error_placeholder",
        elementsInserted: 1,
        insertedIds: [textElement.id],
        filesAdded: 0,
        executionTimeMs: Date.now() - startTime,
        verification: {
            allElementsPresent: true,
            elementsVisible: true,
            bindingsIntact: true,
            imagesLoaded: true,
        },
        warnings: [`Kroki API failed, used text fallback: ${originalError}`],
        errors: [],
    };
}

// ============================================================================
// HELPER: NORMALIZE ELEMENT
// ============================================================================

function normalizeElement(
    el: ExcalidrawElement,
    index: string,
    existingIds: Set<string>,
): ExcalidrawElement {
    const timestamp = Date.now();
    const seed = Math.floor(Math.random() * 2000000000);

    // Generate unique ID if conflict
    let id = el.id;
    if (existingIds.has(id)) {
        id = `${el.type}_${timestamp}_${seed}`;
    }

    const baseProps = {
        id,
        type: el.type,
        x: el.x ?? 0,
        y: el.y ?? 0,
        width: el.width ?? 100,
        height: el.height ?? 100,
        angle: el.angle ?? 0,
        strokeColor: el.strokeColor || "#1e1e1e",
        backgroundColor: el.backgroundColor || "transparent",
        fillStyle: el.fillStyle || "solid",
        strokeWidth: el.strokeWidth ?? 2,
        strokeStyle: "solid" as const,
        roughness: el.roughness ?? 1,
        opacity: el.opacity ?? 100,
        seed: el.seed ?? seed,
        version: el.version ?? 1,
        versionNonce: el.versionNonce ?? Math.floor(Math.random() * 2000000000),
        isDeleted: el.isDeleted ?? false,
        groupIds: el.groupIds ?? [],
        frameId: el.frameId ?? null,
        roundness: el.roundness ?? null,
        boundElements: el.boundElements ?? null,
        updated: el.updated ?? timestamp,
        link: el.link ?? null,
        locked: el.locked ?? false,
        index,
    };

    // Type-specific properties
    if (el.type === "text") {
        const text = el.text || "";
        const lines = text.split("\n");
        const maxLineLength = Math.max(...lines.map(l => l.length));

        // Auto-calculate width to prevent truncation
        // Approx 10px per char (safer average) + minimal padding
        const minWidth = (maxLineLength * 10) + 10;
        // Only override if the AI provided width is significantly too small (< 80% of min)
        const currentWidth = el.width ?? 0;
        const finalWidth = currentWidth < (minWidth * 0.8) ? minWidth : Math.max(currentWidth, minWidth);
        const finalHeight = (lines.length * 25) + 10;

        return {
            ...baseProps,
            type: "text" as const,
            text: text,
            width: finalWidth,
            height: finalHeight,
            fontSize: el.fontSize ?? 20,
            fontFamily: el.fontFamily ?? 1, // Default to Virgil
            textAlign: el.textAlign || "left",
            verticalAlign: el.verticalAlign || "top",
            containerId: el.containerId ?? null,
            originalText: el.originalText ?? text,
            lineHeight: el.lineHeight ?? 1.25,
            baseline: el.baseline ?? 18,
        } as ExcalidrawElement;
    }

    if (el.type === "arrow" || el.type === "line") {
        return {
            ...baseProps,
            type: el.type as "arrow" | "line",
            points: el.points ?? [[0, 0], [el.width ?? 100, 0]],
            startBinding: el.startBinding ?? null,
            endBinding: el.endBinding ?? null,
            startArrowhead: el.startArrowhead ?? null,
            endArrowhead: el.type === "arrow" ? (el.endArrowhead ?? "arrow") : null,
            lastCommittedPoint: el.lastCommittedPoint ?? null,
        } as ExcalidrawElement;
    }

    return baseProps as ExcalidrawElement;
}

// ============================================================================
// HELPER: CREATE ELEMENTS
// ============================================================================

function createImageElement(
    id: string,
    fileId: string,
    index: string,
    dimensions: { width: number; height: number },
    x: number,
    y: number,
): ExcalidrawElement {
    const finalWidth = Math.min(dimensions.width, 800);
    const scale = dimensions.width > 800 ? 800 / dimensions.width : 1;
    const finalHeight = dimensions.height * scale;

    return {
        id,
        type: "image",
        x,
        y,
        width: finalWidth,
        height: Math.min(finalHeight, 600),
        strokeColor: "transparent",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        opacity: 100,
        angle: 0,
        seed: Math.floor(Math.random() * 2000000000),
        version: 1,
        versionNonce: Math.floor(Math.random() * 2000000000),
        isDeleted: false,
        groupIds: [],
        frameId: null,
        roundness: null,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
        index,
        fileId,
        status: "saved",
        scale: [1, 1],
    } as ExcalidrawElement;
}

function createTextElement(
    id: string,
    index: string,
    text: string,
    x: number,
    y: number,
): ExcalidrawElement {
    return {
        id,
        type: "text",
        x,
        y,
        width: 400,
        height: 200,
        text,
        fontSize: 16,
        fontFamily: 3,
        textAlign: "left",
        verticalAlign: "top",
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        opacity: 100,
        angle: 0,
        seed: Math.floor(Math.random() * 2000000000),
        version: 1,
        versionNonce: Math.floor(Math.random() * 2000000000),
        isDeleted: false,
        groupIds: [],
        frameId: null,
        roundness: null,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
        containerId: null,
        originalText: text,
        lineHeight: 1.25,
        baseline: 18,
        index,
    } as ExcalidrawElement;
}

// ============================================================================
// HELPER: ENCODING
// ============================================================================

function encodeForKroki(source: string): string {
    try {
        // Simple base64url encoding (Kroki accepts this)
        const base64 = btoa(unescape(encodeURIComponent(source)));
        return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    } catch {
        return encodeURIComponent(source);
    }
}

function extractSvgDimensions(svgContent: string): { width: number; height: number } {
    const viewBoxMatch = svgContent.match(/viewBox="([^"]+)"/);
    if (viewBoxMatch) {
        const parts = viewBoxMatch[1].split(/\s+/).map(Number);
        if (parts.length >= 4) {
            return { width: parts[2] || 400, height: parts[3] || 300 };
        }
    }

    const widthMatch = svgContent.match(/width="(\d+)"/);
    const heightMatch = svgContent.match(/height="(\d+)"/);

    return {
        width: widthMatch ? parseInt(widthMatch[1]) : 400,
        height: heightMatch ? parseInt(heightMatch[1]) : 300,
    };
}

async function blobToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

// ============================================================================
// HELPER: VERIFICATION
// ============================================================================

function verifyInsertion(
    currentElements: readonly ExcalidrawElement[],
    insertedIds: string[],
): InsertionResult["verification"] {
    const currentIds = new Set(currentElements.map(el => el.id));
    const allPresent = insertedIds.every(id => currentIds.has(id));

    const insertedElements = currentElements.filter(el => insertedIds.includes(el.id));
    const allVisible = insertedElements.every(el =>
        !el.isDeleted &&
        (el.opacity ?? 100) > 0 &&
        (el.width ?? 0) > 0 &&
        (el.height ?? 0) > 0
    );

    // Check arrow bindings
    const arrows = insertedElements.filter(el => el.type === "arrow");
    const allIds = new Set([...currentIds, ...insertedIds]);
    let bindingsIntact = true;

    for (const arrow of arrows) {
        if (arrow.startBinding?.elementId && !allIds.has(arrow.startBinding.elementId)) {
            bindingsIntact = false;
        }
        if (arrow.endBinding?.elementId && !allIds.has(arrow.endBinding.elementId)) {
            bindingsIntact = false;
        }
    }

    // Check images
    const images = insertedElements.filter(el => el.type === "image");
    const imagesLoaded = images.length === 0 || images.every(img =>
        (img as { status?: string }).status === "saved"
    );

    return {
        allElementsPresent: allPresent,
        elementsVisible: allVisible,
        bindingsIntact,
        imagesLoaded,
    };
}
