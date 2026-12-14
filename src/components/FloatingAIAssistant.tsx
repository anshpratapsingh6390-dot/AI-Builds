import React, { useRef, useEffect, useMemo } from 'react';
import {
  Sparkles,
  X,
  Maximize2,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useWoliAI } from '../context/WoliAIContext';
import { AIComposer, AILiveProgress, AIMessageBubble } from './WoliAIChatComponents';
import { WoliAIAccessGate } from './WoliAIAccessGate';

interface FloatingAIAssistantProps {
  onOpenFullView?: () => void;
}

const VIEW_CONTEXT_LABELS: Record<string, string> = {
  dashboard: 'Today',
  planner: 'Plan',
  tasks: 'Tasks',
  habits: 'Habits',
  timer: 'Time log',
  goals: 'Goals',
  calendar: 'Calendar',
  analytics: 'Progress',
  history: 'Reviews',
  settings: 'Settings & backup',
  assistant: 'Assistant',
};

/**
 * Gemini-in-Google-Sheets-style docked right-hand AI Agent Panel.
 * Shares persistent chat history, live multi-step tool execution, and Undo state with WoliAIView.
 * Hidden automatically when the user is already inside the full WOLI AI view.
 */
export const FloatingAIAssistant: React.FC<FloatingAIAssistantProps> = ({ onOpenFullView }) => {
  const {
    messages,
    isProcessing,
    activeSteps,
    thinkingMode,
    setThinkingMode,
    speechLang,
    sidePanelOpen,
    setSidePanelOpen,
    currentView,
    geminiStatus,
    hasAccessCode,
    accessCodePrompt,
    saveAccessCode,
    contextualSuggestions,
    sendMessage,
    stopGeneration,
    clearHistory,
    undoAction,
    navigateToView,
  } = useWoliAI();

  const messagesContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sidePanelOpen && messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }, [messages.length, sidePanelOpen, isProcessing, activeSteps.length]);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return '';
  }, [messages]);

  // Do not duplicate UI when user is already on the full WOLI AI page
  if (currentView === 'assistant') {
    return null;
  }

  // Drawer is opened from the top bar Assistant button or Ctrl/Cmd+J (no redundant floating pill)
  if (!sidePanelOpen) {
    return null;
  }

  const activeViewName = VIEW_CONTEXT_LABELS[currentView] || 'Workspace';

  return (
    <aside
      aria-label="Assistant side panel"
      className="fixed inset-y-0 right-0 z-40 w-[94vw] sm:w-[400px] lg:static lg:w-[390px] xl:w-[420px] lg:shrink-0 h-screen bg-panel border-l border-line flex flex-col shadow-card lg:shadow-none"
    >
      {/* Side Panel Header */}
      <div className="h-16 px-4 bg-canvas border-b border-line flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-control bg-brand-950 border border-brand-500/20 flex items-center justify-center text-brand-400 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink truncate">Assistant</div>
            <div className="text-xs text-ink-soft truncate">
              Viewing: <span className="text-ink font-medium">{activeViewName}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onOpenFullView && (
            <button
              type="button"
              onClick={() => {
                setSidePanelOpen(false);
                onOpenFullView();
              }}
              className="p-2 rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors cursor-pointer"
              title="Open full Assistant view"
              aria-label="Open full Assistant view"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={clearHistory}
            className="p-2 rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors cursor-pointer"
            title="New conversation"
            aria-label="New conversation"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSidePanelOpen(false)}
            className="p-2 rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors cursor-pointer"
            title="Close Assistant panel (Ctrl/⌘ + J)"
            aria-label="Close Assistant panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Disabled Deployment Banner */}
      {geminiStatus.checked && !geminiStatus.enabled && hasAccessCode && (
        <div className="mx-3 mt-2.5 px-3 py-2 rounded-control bg-amber-950 border border-amber-400/30 text-amber-300 text-xs flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>AI is turned off on this deployment</span>
        </div>
      )}

      {/* Context-Aware Quick Action Bar */}
      {(!geminiStatus.requiresCode || hasAccessCode) && (
        <div className="px-3 py-2 border-b border-line bg-canvas/40 shrink-0">
          <div className="text-xs font-medium text-ink-soft mb-1.5">
            Suggestions for {activeViewName}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {contextualSuggestions.slice(0, 3).map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isProcessing}
                onClick={() => sendMessage(prompt)}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-brand-950/60 hover:border-brand-500/40 text-neutral-300 hover:text-brand-200 border border-neutral-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {prompt.length > 42 ? `${prompt.slice(0, 42)}…` : prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Messages List */}
      <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {messages.map((m) => (
          <AIMessageBubble
            key={m.id}
            message={m}
            compact
            isLastAssistant={m.id === lastAssistantId}
            onSendSuggestion={sendMessage}
            onUndoAction={undoAction}
            onNavigateView={navigateToView}
          />
        ))}

        {isProcessing && <AILiveProgress steps={activeSteps} compact />}
      </div>

      {/* Access Code Prompt or Isolated Zero-Lag Composer */}
      <div className="p-3 bg-neutral-950/80 border-t border-neutral-800 shrink-0">
        {geminiStatus.requiresCode && !hasAccessCode ? (
          <WoliAIAccessGate
            compact
            promptMessage={accessCodePrompt}
            aiDisabled={geminiStatus.checked && !geminiStatus.enabled}
            onSaveCode={saveAccessCode}
          />
        ) : (
          <AIComposer
            compact
            isProcessing={isProcessing}
            speechLang={speechLang}
            thinkingMode={thinkingMode}
            onThinkingModeChange={setThinkingMode}
            onSend={sendMessage}
            onStop={stopGeneration}
            placeholder={`Ask WOLI AI about ${activeViewName}...`}
          />
        )}
      </div>
    </aside>
  );
};
