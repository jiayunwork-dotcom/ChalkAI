import React from "react";
import { CloseIcon } from "../icons";
import type { SolverResult } from "../../services/solverService";
import type { PlannerResult } from "../../services/plannerService";
import type { InterpreterResult } from "../../services/interpreterService";

import "./AISolverResultsPanel.scss";

interface AISolverResultsPanelProps {
    result: SolverResult | null;
    plannerResult?: PlannerResult | null;
    interpreterResult?: InterpreterResult | null;
    isVisible: boolean;
    onClose: () => void;
}

export const AISolverResultsPanel: React.FC<AISolverResultsPanelProps> = ({
    result,
    plannerResult,
    interpreterResult,
    isVisible,
    onClose,
}) => {
    if (!isVisible || !result) {
        return null;
    }

    const { solution, content_structure, visualization_hints } = result;

    return (
        <div className="ai-solver-results-panel">
            <div className="ai-solver-results-panel__header">
                <h3>AI Solution</h3>
                <button
                    className="ai-solver-results-panel__close-button"
                    onClick={onClose}
                    aria-label="Close"
                    type="button"
                >
                    {CloseIcon}
                </button>
            </div>

            <div className="ai-solver-results-panel__content">
                {/* Execution Plan Summary */}
                {plannerResult && (
                    <div className="results-section results-section--plan">
                        <h4>Execution Plan</h4>
                        <div className="plan-summary">
                            <div className="plan-format">
                                <span className="plan-label">Format:</span>
                                <span className="plan-badge">{plannerResult.execution_plan.format}</span>
                                <span className="plan-complexity">{plannerResult.execution_plan.complexity_estimate}</span>
                            </div>
                            <div className="plan-rationale">{plannerResult.execution_plan.rationale}</div>
                            <div className="plan-tasks">
                                <span className="plan-label">Tasks:</span>
                                <span className="plan-count">{plannerResult.task_decomposition.length} steps</span>
                            </div>
                        </div>
                    </div>
                )}

                {/* Main Answer */}
                <div className="results-section results-section--answer">
                    <div className="results-section__content">
                        {solution.answer}
                    </div>
                </div>

                {/* Key Points */}
                {solution.key_points && solution.key_points.length > 0 && (
                    <div className="results-section">
                        <h4>Key Points</h4>
                        <ul className="key-points-list">
                            {solution.key_points.map((point, idx) => (
                                <li key={idx}>{point}</li>
                            ))}
                        </ul>
                    </div>
                )}

                {/* Reasoning */}
                {solution.reasoning && (
                    <div className="results-section results-section--reasoning">
                        <h4>Reasoning</h4>
                        <p>{solution.reasoning}</p>
                    </div>
                )}

                {/* Domain Expertise */}
                {solution.domain_expertise && (
                    <div className="results-section results-section--meta">
                        <div className="meta-tags">
                            <span className="meta-tag meta-tag--domain">
                                {solution.domain_expertise.field}
                            </span>
                            {solution.domain_expertise.concepts_used?.map((concept, idx) => (
                                <span key={idx} className="meta-tag meta-tag--concept">
                                    {concept}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* Task Steps (from Planner) */}
                {plannerResult && plannerResult.task_decomposition.length > 0 && (
                    <div className="results-section results-section--tasks">
                        <h4>Task Breakdown</h4>
                        <ol className="task-list">
                            {plannerResult.task_decomposition.map((task) => (
                                <li key={task.task_id} className="task-item">
                                    <span className="task-desc">{task.description}</span>
                                    <span className={`task-complexity task-complexity--${task.estimated_complexity}`}>
                                        {task.estimated_complexity}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                {/* Content Structure - Elements */}
                {content_structure?.main_elements && content_structure.main_elements.length > 0 && (
                    <div className="results-section results-section--structure">
                        <h4>Structure Elements</h4>
                        <div className="structure-hierarchy">
                            <span className="hierarchy-badge">{content_structure.hierarchy}</span>
                        </div>
                        <div className="elements-list">
                            {content_structure.main_elements.map((element, idx) => (
                                <span key={idx} className="element-chip">
                                    {element}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* Relationships */}
                {content_structure?.relationships && content_structure.relationships.length > 0 && (
                    <div className="results-section results-section--relationships">
                        <h4>Relationships</h4>
                        <div className="relationships-list">
                            {content_structure.relationships.map((rel, idx) => (
                                <div key={idx} className="relationship-item">
                                    <span className="rel-from">{rel.from}</span>
                                    <span className="rel-arrow">→</span>
                                    <span className="rel-type">{rel.type}</span>
                                    <span className="rel-arrow">→</span>
                                    <span className="rel-to">{rel.to}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Visualization Hints */}
                {visualization_hints && (
                    <div className="results-section results-section--hints">
                        <h4>Visualization Hints</h4>
                        {visualization_hints.suggested_emphasis?.length > 0 && (
                            <div className="hint-group">
                                <span className="hint-label">Emphasis:</span>
                                <span className="hint-value">
                                    {visualization_hints.suggested_emphasis.join(", ")}
                                </span>
                            </div>
                        )}
                        {visualization_hints.important_flows?.length > 0 && (
                            <div className="hint-group">
                                <span className="hint-label">Important flows:</span>
                                <span className="hint-value">
                                    {visualization_hints.important_flows.join(", ")}
                                </span>
                            </div>
                        )}
                        {visualization_hints.groupings?.length > 0 && (
                            <div className="hint-group">
                                <span className="hint-label">Groupings:</span>
                                <span className="hint-value">
                                    {visualization_hints.groupings.join(", ")}
                                </span>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
