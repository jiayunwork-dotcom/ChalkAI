import React from "react";
import clsx from "clsx";
import { messageCircleIcon } from "../icons";

interface AIChatTriggerProps {
    onClick: () => void;
    isOpen: boolean;
}

export const AIChatTrigger: React.FC<AIChatTriggerProps> = ({
    onClick,
    isOpen,
}) => {
    return (
        <button
            className={clsx("ai-chat-trigger", { "ai-chat-trigger--hidden": isOpen })}
            onClick={onClick}
            aria-label="Toggle AI Chat"
            type="button"
        >
            {messageCircleIcon}
            <span>AI Chat</span>
        </button>
    );
};
