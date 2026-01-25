import React from "react";
import clsx from "clsx";
import { LassoIcon } from "../icons";

interface AIOCRTriggerProps {
    onClick: () => void;
    title?: string;
    label?: string;
}

export const AIOCRTrigger: React.FC<AIOCRTriggerProps> = ({
    onClick,
    title = "AI Lasso",
    label = "AI Lasso",
}) => {
    return (
        <button
            className={clsx("ai-chat-trigger")}
            onClick={onClick}
            aria-label={label}
            type="button"
            title={title}
        >
            {LassoIcon}
            <span>{label}</span>
        </button>
    );
};
