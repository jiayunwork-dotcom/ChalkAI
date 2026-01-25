import React, { useState, useRef, useEffect } from "react";
import clsx from "clsx";
import { CloseIcon } from "../icons";
import { t } from "../../i18n";

import "./AIChatPanel.scss";

interface AIChatPanelProps {
    isOpen: boolean;
    onClose: () => void;
}

export const AIChatPanel: React.FC<AIChatPanelProps> = ({
    isOpen,
    onClose,
}) => {
    const [message, setMessage] = useState("");
    const [messages, setMessages] = useState<Array<{ role: string; content: string }>>([]);
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Auto-scroll to bottom when new messages arrive
    useEffect(() => {
        if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages]);

    // Focus textarea when panel opens
    useEffect(() => {
        if (isOpen && textareaRef.current) {
            textareaRef.current.focus();
        }
    }, [isOpen]);

    // ESC key to close panel
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                onClose();
            }
        };

        window.addEventListener("keydown", handleEscape);
        return () => window.removeEventListener("keydown", handleEscape);
    }, [isOpen, onClose]);

    // Auto-resize textarea
    useEffect(() => {
        if (textareaRef.current) {
            textareaRef.current.style.height = "auto";
            textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
        }
    }, [message]);

    const handleSend = () => {
        if (!message.trim() || isLoading) return;

        const userMessage = message.trim();
        setMessages([...messages, { role: "user", content: userMessage }]);
        setMessage("");
        setIsLoading(true);

        // TODO: Integrate with AI backend
        setTimeout(() => {
            setMessages((prev) => [
                ...prev,
                {
                    role: "assistant",
                    content: "AI functionality will be integrated here. This is a placeholder response.",
                },
            ]);
            setIsLoading(false);
        }, 500);
    };

    return (
        <div className={clsx("ai-chat-panel", { "ai-chat-panel--open": isOpen })}>
            <div className="ai-chat-panel__header">
                <h2>AI Assistant</h2>
                <button
                    className="ai-chat-panel__close-button"
                    onClick={onClose}
                    aria-label="Close AI Chat"
                    type="button"
                >
                    {CloseIcon}
                </button>
            </div>
            <div className="ai-chat-panel__content">
                <div className="chat-interface">
                    <div className="chat-interface__messages">
                        {messages.length === 0 ? (
                            <div className="chat-interface__empty-state">
                                <div className="chat-interface__empty-state-content">
                                    <h3>Welcome to AI Assistant</h3>
                                    <p>Ask me anything about your diagram or get help creating shapes.</p>
                                    <p>Type your message below to get started.</p>
                                </div>
                            </div>
                        ) : (
                            <>
                                {messages.map((msg, idx) => (
                                    <div
                                        key={idx}
                                        className={clsx("chat-message", `chat-message--${msg.role}`)}
                                    >
                                        <div className="chat-message__content">{msg.content}</div>
                                    </div>
                                ))}
                                {isLoading && (
                                    <div className="chat-message chat-message--assistant">
                                        <div className="chat-message__content chat-message__content--loading">
                                            <span className="loading-dots">
                                                <span></span>
                                                <span></span>
                                                <span></span>
                                            </span>
                                        </div>
                                    </div>
                                )}
                                <div ref={messagesEndRef} />
                            </>
                        )}
                    </div>
                    <div className="chat-interface__input-container">
                        <div className="chat-interface__input-wrapper">
                            <textarea
                                ref={textareaRef}
                                className="chat-interface__input"
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey) {
                                        e.preventDefault();
                                        handleSend();
                                    }
                                }}
                                placeholder="Type your message..."
                                rows={1}
                                disabled={isLoading}
                            />
                            <button
                                className="chat-interface__send-button"
                                onClick={handleSend}
                                disabled={!message.trim() || isLoading}
                                type="button"
                                aria-label="Send message"
                            >
                                →
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
