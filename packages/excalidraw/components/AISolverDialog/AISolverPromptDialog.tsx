import React, { useState, useRef, useEffect } from "react";
import { CloseIcon } from "../icons";
import type { OCRResult } from "../../services/ocrService";

import "./AISolverPromptDialog.scss";

interface AISolverPromptDialogProps {
    isOpen: boolean;
    ocrResult: OCRResult | null;
    isLoading: boolean;
    onSubmit: (prompt: string) => void;
    onClose: () => void;
}

export const AISolverPromptDialog: React.FC<AISolverPromptDialogProps> = ({
    isOpen,
    ocrResult,
    isLoading,
    onSubmit,
    onClose,
}) => {
    const [prompt, setPrompt] = useState("");
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Focus textarea when dialog opens
    useEffect(() => {
        if (isOpen && textareaRef.current) {
            textareaRef.current.focus();
        }
    }, [isOpen]);

    // ESC key to close
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen && !isLoading) {
                onClose();
            }
        };

        window.addEventListener("keydown", handleEscape);
        return () => window.removeEventListener("keydown", handleEscape);
    }, [isOpen, isLoading, onClose]);

    // Auto-resize textarea
    useEffect(() => {
        if (textareaRef.current) {
            textareaRef.current.style.height = "auto";
            textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
        }
    }, [prompt]);

    const handleSubmit = () => {
        if (prompt.trim() && !isLoading) {
            onSubmit(prompt.trim());
        }
    };

    if (!isOpen) {
        return null;
    }

    return (
        <div className="ai-solver-dialog-overlay">
            <div className="ai-solver-prompt-dialog">
                <div className="ai-solver-prompt-dialog__header">
                    <h3>AI Analysis</h3>
                    <button
                        className="ai-solver-prompt-dialog__close-button"
                        onClick={onClose}
                        aria-label="Close"
                        type="button"
                        disabled={isLoading}
                    >
                        {CloseIcon}
                    </button>
                </div>

                <div className="ai-solver-prompt-dialog__content">
                    {/* OCR Summary */}
                    {ocrResult && (
                        <div className="ai-solver-prompt-dialog__ocr-summary">
                            <div className="ocr-summary-header">Detected Content:</div>
                            <div className="ocr-summary-details">
                                <span className="ocr-tag">{ocrResult.overall_structure}</span>
                                <span className="ocr-tag">{ocrResult.domain}</span>
                                <span className="ocr-tag">{ocrResult.completeness}</span>
                            </div>
                            {ocrResult.extracted_text?.raw_text && (
                                <div className="ocr-summary-text">
                                    {ocrResult.extracted_text.raw_text.length > 100
                                        ? `${ocrResult.extracted_text.raw_text.substring(0, 100)}...`
                                        : ocrResult.extracted_text.raw_text}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Prompt Input */}
                    <div className="ai-solver-prompt-dialog__input-section">
                        <label htmlFor="ai-solver-prompt">
                            What would you like to do with this content?
                        </label>
                        <textarea
                            id="ai-solver-prompt"
                            ref={textareaRef}
                            className="ai-solver-prompt-dialog__textarea"
                            value={prompt}
                            onChange={(e) => setPrompt(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSubmit();
                                }
                            }}
                            placeholder="e.g., Complete this flowchart, explain this diagram, solve this problem..."
                            rows={2}
                            disabled={isLoading}
                        />
                    </div>
                </div>

                <div className="ai-solver-prompt-dialog__footer">
                    <button
                        className="ai-solver-prompt-dialog__button ai-solver-prompt-dialog__button--cancel"
                        onClick={onClose}
                        type="button"
                        disabled={isLoading}
                    >
                        Cancel
                    </button>
                    <button
                        className="ai-solver-prompt-dialog__button ai-solver-prompt-dialog__button--submit"
                        onClick={handleSubmit}
                        type="button"
                        disabled={!prompt.trim() || isLoading}
                    >
                        {isLoading ? (
                            <span className="loading-indicator">
                                <span className="loading-dots">
                                    <span></span>
                                    <span></span>
                                    <span></span>
                                </span>
                                Analyzing...
                            </span>
                        ) : (
                            "Analyze"
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};
