import React from "react";
import { CloseIcon } from "../icons";
import type { OCRResult } from "../../services/ocrService";

import "./OCRResultsPanel.scss";

interface OCRResultsPanelProps {
    result: OCRResult | null;
    isLoading: boolean;
    isVisible: boolean;
    onClose: () => void;
    position?: { x: number; y: number };
}

export const OCRResultsPanel: React.FC<OCRResultsPanelProps> = ({
    result,
    isLoading,
    isVisible,
    onClose,
    position,
}) => {
    if (!isVisible) {
        return null;
    }

    const style: React.CSSProperties = position
        ? {
            left: position.x,
            top: position.y,
        }
        : {};

    return (
        <div className="ocr-results-panel" style={style}>
            <div className="ocr-results-panel__header">
                <h3>OCR Analysis</h3>
                <button
                    className="ocr-results-panel__close-button"
                    onClick={onClose}
                    aria-label="Close OCR Results"
                    type="button"
                >
                    {CloseIcon}
                </button>
            </div>

            <div className="ocr-results-panel__content">
                {isLoading ? (
                    <div className="ocr-results-panel__loading">
                        <div className="loading-spinner" />
                        <span>Analyzing selection...</span>
                    </div>
                ) : result ? (
                    <div className="ocr-results-panel__results">
                        {/* Extracted Text Section */}
                        {result.extracted_text?.raw_text && (
                            <div className="ocr-section">
                                <h4>Extracted Text</h4>
                                <p className="ocr-section__text">
                                    {result.extracted_text.raw_text}
                                </p>
                            </div>
                        )}

                        {/* Visual Elements Section */}
                        {result.visual_elements?.length > 0 && (
                            <div className="ocr-section">
                                <h4>Visual Elements</h4>
                                <ul className="ocr-section__list">
                                    {result.visual_elements.map((elem, idx) => (
                                        <li key={idx}>
                                            <strong>{elem.type}</strong>: {elem.description}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {/* Structure & Intent */}
                        <div className="ocr-section ocr-section--meta">
                            <div className="ocr-meta-item">
                                <span className="ocr-meta-label">Structure:</span>
                                <span className="ocr-meta-value">{result.overall_structure}</span>
                            </div>
                            <div className="ocr-meta-item">
                                <span className="ocr-meta-label">Intent:</span>
                                <span className="ocr-meta-value">{result.user_intent}</span>
                            </div>
                            <div className="ocr-meta-item">
                                <span className="ocr-meta-label">Domain:</span>
                                <span className="ocr-meta-value">{result.domain}</span>
                            </div>
                            <div className="ocr-meta-item">
                                <span className="ocr-meta-label">Completeness:</span>
                                <span className="ocr-meta-value">{result.completeness}</span>
                            </div>
                        </div>

                        {/* Special Notes */}
                        {result.special_notes && (
                            <div className="ocr-section ocr-section--notes">
                                <h4>Notes</h4>
                                <p>{result.special_notes}</p>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="ocr-results-panel__empty">
                        <p>No results to display.</p>
                    </div>
                )}
            </div>
        </div>
    );
};
