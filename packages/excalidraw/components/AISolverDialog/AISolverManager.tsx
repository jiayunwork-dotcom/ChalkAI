import React, { useState, useCallback, useEffect } from "react";
import { AISolverPromptDialog } from "./AISolverPromptDialog";
import { AISolverResultsPanel } from "./AISolverResultsPanel";
import { analyzeSelection, type OCRResult } from "../../services/ocrService";
import { generateSolution, type SolverResult } from "../../services/solverService";
import { createExecutionPlan, type PlannerResult, type WhiteboardMetadata } from "../../services/plannerService";
import { generateVisualization, type InterpreterResult, type WhiteboardContext } from "../../services/interpreterService";
import { checkAndRoute, type FormatCheckerResult } from "../../services/formatCheckerService";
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
}

export const AISolverManager: React.FC<AISolverManagerProps> = ({
    getSelectedElements,
    getElementsMap,
    appState,
    files,
    aiEnabled = true,
    onLassoEnd,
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
                    setInterpreterResult(visualization);
                    console.log(`[AI Interpreter] Generated (iteration ${visualization.iteration}, confidence: ${visualization.confidence}%)`);

                    // Phase 5: Format check and route
                    console.log("[Format Checker] Validating and routing...");
                    const formatCheck = checkAndRoute(visualization, {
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

                    setFormatCheckResult(formatCheck);
                    console.log(`[Format Checker] Validation: ${formatCheck.validation.passed ? "PASSED" : "FAILED"} (quality: ${formatCheck.validation.quality_score})`);
                    console.log(`[Format Checker] Route: ${formatCheck.routing.destination} via ${formatCheck.routing.handler}`);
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
