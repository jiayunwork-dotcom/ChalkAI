import React, { useState, useCallback, useEffect } from "react";
import { AISolverPromptDialog } from "./AISolverPromptDialog";
import { AISolverResultsPanel } from "./AISolverResultsPanel";
import { analyzeSelection, type OCRResult } from "../../services/ocrService";
import { generateSolution, type SolverResult } from "../../services/solverService";
import { createExecutionPlan, type PlannerResult, type WhiteboardMetadata } from "../../services/plannerService";
import { generateVisualization, type InterpreterResult, type WhiteboardContext } from "../../services/interpreterService";
import { checkAndRoute, type FormatCheckerResult } from "../../services/formatCheckerService";
import { fixCode } from "../../services/codeFixerService";
import { insertVisualization, type InsertionContext } from "../../services/insertionService";
import { exportToCanvas } from "../../scene/export";
import type { ChalkAIElement, NonDeletedChalkAIElement } from "@excalidraw/element/types";
import type { AppState, BinaryFiles } from "../../types";

interface AISolverManagerProps {
    // Callback to get selected elements (from App)
    getSelectedElements: () => NonDeletedChalkAIElement[];
    // Callback to get all elements map
    getElementsMap: () => Map<string, ChalkAIElement>;
    // App state for export
    appState: AppState;
    // Files for export
    files: BinaryFiles;
    // Whether AI features are enabled
    aiEnabled?: boolean;
    // Subscribe to lasso end events - returns unsubscribe function
    onLassoEnd?: (callback: (elementIds: string[]) => void) => () => void;
    // Callback to update the scene with new elements
    updateScene: (opts: { elements: readonly ChalkAIElement[] }) => void;
    // Callback to get all current elements
    getAllElements: () => readonly ChalkAIElement[];
    // Callback to add files (for images)
    addFiles?: (files: { id: string; dataURL: string; mimeType: string }[]) => void;
}

export const AISolverManager: React.FC<AISolverManagerProps> = ({
    getSelectedElements,
    getElementsMap,
    appState,
    files,
    aiEnabled = true,
    onLassoEnd,
    updateScene,
    getAllElements,
    addFiles,
}) => {
    const [showPromptDialog, setShowPromptDialog] = useState(false);
    const [showResultsPanel, setShowResultsPanel] = useState(false);
    const [ocrResult, setOcrResult] = useState<OCRResult | null>(null);
    const [solverResult, setSolverResult] = useState<SolverResult | null>(null);
    const [plannerResult, setPlannerResult] = useState<PlannerResult | null>(null);
    const [interpreterResult, setInterpreterResult] = useState<InterpreterResult | null>(null);
    const [formatCheckResult, setFormatCheckResult] = useState<FormatCheckerResult | null>(null);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [capturedImage, setCapturedImage] = useState<string | null>(null);
    const [userPrompt, setUserPrompt] = useState<string>("");
    const [lassoElementIds, setLassoElementIds] = useState<string[]>([]);

    // Subscribe to lasso end events
    useEffect(() => {
        if (!onLassoEnd || !aiEnabled) {
            return;
        }

        const unsubscribe = onLassoEnd(async (elementIds) => {
            if (elementIds.length === 0) {
                return;
            }

            setLassoElementIds(elementIds);

            // Get the selected elements
            const selectedElements = getSelectedElements();
            if (selectedElements.length === 0) {
                return;
            }

            try {
                // Export selected elements to canvas
                const canvas = await exportToCanvas(
                    selectedElements,
                    {
                        ...appState,
                        exportScale: 2,
                    },
                    files,
                    {
                        exportBackground: true,
                        exportPadding: 20,
                        viewBackgroundColor: appState.viewBackgroundColor,
                    },
                );

                // Convert to base64
                const imageBase64 = canvas.toDataURL("image/png");
                setCapturedImage(imageBase64);

                // Run OCR analysis
                console.log("[AI Solver] Running OCR analysis...");
                const ocr = await analyzeSelection(imageBase64);

                if (ocr) {
                    setOcrResult(ocr);
                    setShowPromptDialog(true);
                } else {
                    console.error("[AI Solver] OCR analysis failed");
                }
            } catch (error) {
                console.error("[AI Solver] Error capturing selection:", error);
            }
        });

        return unsubscribe;
    }, [onLassoEnd, aiEnabled, getSelectedElements, appState, files]);

    const handlePromptSubmit = useCallback(async (prompt: string) => {
        if (!ocrResult || !capturedImage) {
            return;
        }

        setIsAnalyzing(true);
        setUserPrompt(prompt);

        try {
            // Phase 2: Generate solution
            console.log("[AI Solver] Generating solution...");
            const solution = await generateSolution(ocrResult, prompt);

            if (!solution) {
                console.error("[AI Solver] Solution generation failed");
                return;
            }

            setSolverResult(solution);

            // Phase 3: Create execution plan
            console.log("[AI Planner] Creating execution plan...");
            const elementsMap = getElementsMap();
            const whiteboardMetadata: WhiteboardMetadata = {
                existing_elements_count: elementsMap.size,
                available_space: elementsMap.size > 50 ? "small" : elementsMap.size > 20 ? "medium" : "large",
                canvas_bounds: {
                    minX: 0,
                    minY: 0,
                    maxX: appState.width,
                    maxY: appState.height,
                },
            };

            const plan = await createExecutionPlan(ocrResult, solution, whiteboardMetadata, prompt);

            if (plan) {
                setPlannerResult(plan);
                console.log("[AI Planner] Execution plan created:", plan.execution_plan.format);

                // Phase 4: Generate visualization code
                console.log("[AI Interpreter] Generating visualization...");
                const elementsArray = Array.from(elementsMap.values());
                const maxId = elementsArray.reduce((max, el) => {
                    const idNum = parseInt(el.id.replace(/\D/g, "")) || 0;
                    return Math.max(max, idNum);
                }, 0);

                const whiteboardContext: WhiteboardContext = {
                    existing_elements_count: elementsMap.size,
                    next_available_id: `element_${maxId + 1}`,
                    canvas_bounds: {
                        minX: 0,
                        minY: 0,
                        maxX: appState.width,
                        maxY: appState.height,
                    },
                    lasso_element_ids: lassoElementIds,
                };

                const visualization = await generateVisualization(
                    ocrResult,
                    solution,
                    plan,
                    whiteboardContext,
                    prompt,
                );

                if (visualization) {
                    let currentVisualization = visualization;
                    let formatCheck = checkAndRoute(currentVisualization, {
                        existing_element_ids: Array.from(elementsMap.keys()),
                        element_count: elementsMap.size,
                        canvas_bounds: {
                            minX: 0,
                            minY: 0,
                            maxX: appState.width,
                            maxY: appState.height,
                        },
                        available_space: elementsMap.size > 50 ? "small" : elementsMap.size > 20 ? "medium" : "large",
                    });

                    // Loop for potential fixes (max 3 retries)
                    // Loop for potential fixes (max 3 retries)
                    if (!formatCheck.validation.passed) {
                        const errorDetails = formatCheck.validation.issues_found.map(i => i.description).join(", ");
                        console.warn(`[Format Checker] Validation failed: ${errorDetails}`);

                        for (let attempt = 1; attempt <= 3; attempt++) {
                            console.log(`[Code Fixer] Attempt ${attempt}/3 to fix formatting...`);

                            // Determine broken code and format
                            let brokenCode = "";
                            const output = currentVisualization.output;
                            let format: "mermaid" | "kroki" | "excalidraw" = output.type;

                            if (output.type === "mermaid") {
                                brokenCode = output.code;
                            } else if (output.type === "kroki") {
                                brokenCode = output.source_code;
                            }

                            if (!brokenCode) break; // Can't fix syntax if no code string

                            const fixedCode = await fixCode({
                                originalPrompt: prompt,
                                brokenCode,
                                errorMessage: errorDetails,
                                format: output.type === "kroki" ? output.format as any : output.type
                            });

                            if (fixedCode) {
                                // Apply fix
                                if (output.type === "mermaid") {
                                    output.code = fixedCode;
                                } else if (output.type === "kroki") {
                                    output.source_code = fixedCode;
                                }

                                // Re-check
                                formatCheck = checkAndRoute(currentVisualization, {
                                    existing_element_ids: Array.from(elementsMap.keys()),
                                    element_count: elementsMap.size,
                                    canvas_bounds: { minX: 0, minY: 0, maxX: appState.width, maxY: appState.height },
                                    available_space: "large",
                                });

                                if (formatCheck.validation.passed) {
                                    console.log(`[Code Fixer] Fix successful on attempt ${attempt}`);
                                    break;
                                }
                            }
                        }
                    }

                    setInterpreterResult(currentVisualization);
                    console.log(`[AI Interpreter] Generated (iteration ${currentVisualization.iteration}, confidence: ${currentVisualization.confidence}%)`);

                    setFormatCheckResult(formatCheck);
                    console.log(`[Format Checker] Final Validation: ${formatCheck.validation.passed ? "PASSED" : "FAILED"} (quality: ${formatCheck.validation.quality_score})`);
                    console.log(`[Format Checker] Route: ${formatCheck.routing.destination} via ${formatCheck.routing.handler}`);

                    // PHASE 6: Insert visualization onto the canvas
                    if (formatCheck.validation.passed || formatCheck.validation.ready_for_insertion) {
                        console.log("[Insertion] Starting insertion...");
                        const insertionContext: InsertionContext = {
                            updateScene: updateScene as unknown as InsertionContext["updateScene"],
                            getElements: getAllElements as unknown as InsertionContext["getElements"],
                            addFiles,
                        };
                        const insertionResult = await insertVisualization(
                            currentVisualization.output,
                            formatCheck,
                            insertionContext
                        );
                        console.log(`[Insertion] ${insertionResult.success ? "SUCCESS" : "FAILED"} - ${insertionResult.elementsInserted} elements inserted via ${insertionResult.method}`);
                    } else {
                        console.warn("[Insertion] Skipped - validation did not pass");
                    }
                } else {
                    console.warn("[AI Interpreter] Visualization generation failed");
                }
            } else {
                console.warn("[AI Planner] Plan generation failed, proceeding with solution only");
            }

            setShowPromptDialog(false);
            setShowResultsPanel(true);
        } catch (error) {
            console.error("[AI Solver] Error:", error);
        } finally {
            setIsAnalyzing(false);
        }
    }, [ocrResult, capturedImage, getElementsMap, appState.width, appState.height, lassoElementIds]);

    const handlePromptClose = useCallback(() => {
        setShowPromptDialog(false);
        setOcrResult(null);
        setCapturedImage(null);
        setIsAnalyzing(false);
        setUserPrompt("");
    }, []);

    const handleResultsClose = useCallback(() => {
        setShowResultsPanel(false);
        setSolverResult(null);
        setPlannerResult(null);
        setInterpreterResult(null);
        setOcrResult(null);
        setCapturedImage(null);
        setUserPrompt("");
        setLassoElementIds([]);
    }, []);

    if (!aiEnabled) {
        return null;
    }

    return (
        <>
            <AISolverPromptDialog
                isOpen={showPromptDialog}
                ocrResult={ocrResult}
                isLoading={isAnalyzing}
                onSubmit={handlePromptSubmit}
                onClose={handlePromptClose}
            />
            <AISolverResultsPanel
                result={solverResult}
                plannerResult={plannerResult}
                interpreterResult={interpreterResult}
                isVisible={showResultsPanel}
                onClose={handleResultsClose}
            />
        </>
    );
};
