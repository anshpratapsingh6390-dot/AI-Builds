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

interface FloatingAIAssistantProps {
  onOpenFullView?: () => void;
}

const VIEW_CONTEXT_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  planner: 'Daily Planner',
  tasks: 'Tasks',
  habits: 'Habits',
  timer: 'Time Tracker',
  goals: 'Goals',
  calendar: 'Calendar',
  analytics: 'Analytics',
  history: 'History & Reviews',
  settings: 'Settings',
  assistant: 'WOLI AI',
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

  // Launcher button when side panel is closed (zero infinite animations for 0% idle GPU overhead)
  if (!sidePanelOpen) {
    return (
      <div className="fixed bottom-5 right-5 z-40">
        <button
          type="button"
          onClick={() => setSidePanelOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-lg border border-indigo-400/40 transition-colors cursor-pointer"
          title="Open WOLI AI Agent Side Panel (Ctrl/⌘ + J)"
          aria-label="Open WOLI AI side panel"
        >
          <Sparkles className="w-4 h-4 text-amber-300" />
          <span>Ask WOLI AI</span>
        </button>
      </div>
    );
  }

  const activeViewName = VIEW_CONTEXT_LABELS[currentView] || 'Workspace';

  return (
    <aside
      aria-label="WOLI AI Agent Side Panel"
      className="fixed inset-y-0 right-0 z-40 w-[94vw] sm:w-[400px] lg:static lg:w-[390px] xl:w-[420px] lg:shrink-0 h-screen bg-neutral-900 border-l border-neutral-800 flex flex-col shadow-2xl lg:shadow-none"
    >
      {/* Side Panel Header */}
      <div className="h-16 px-4 bg-neutral-950/90 border-b border-neutral-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shrink-0">
            <Sparkles className="w-4 h-4 text-amber-200" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-neutral-100 truncate">WOLI AI</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 shrink-0">
                Gemini 4
              </span>
            </div>
            <div className="text-[10px] text-neutral-400 truncate">
              Viewing: <span className="text-neutral-200 font-medium">{activeViewName}</span>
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
              className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
              title="Expand to full WOLI AI view"
              aria-label="Expand to full WOLI AI view"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={clearHistory}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
            title="New conversation"
            aria-label="New conversation"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSidePanelOpen(false)}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
            title="Close WOLI AI panel (Ctrl/⌘ + J)"
            aria-label="Close WOLI AI panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Missing API Key Banner if unconfigured */}
      {geminiStatus.checked && !geminiStatus.configured && (
        <div className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>Add GEMINI_API_KEY in AI Studio Secrets to enable live Gemini 4 responses.</span>
        </div>
      )}

      {/* Context-Aware Quick Action Bar (like Gemini in Google Sheets) */}
      <div className="px-3 py-2 border-b border-neutral-800/80 bg-neutral-950/40 shrink-0">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">
          Quick actions for {activeViewName}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {contextualSuggestions.slice(0, 3).map((prompt, idx) => (
            <button
              key={idx}
              type="button"
              disabled={isProcessing}
              onClick={() => sendMessage(prompt)}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-indigo-950/60 hover:border-indigo-500/40 text-neutral-300 hover:text-indigo-200 border border-neutral-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {prompt.length > 42 ? `${prompt.slice(0, 42)}…` : prompt}
            </button>
          ))}
        </div>
      </div>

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

      {/* Isolated Zero-Lag Composer */}
      <div className="p-3 bg-neutral-950/80 border-t border-neutral-800 shrink-0">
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
      </div>
    </aside>
  );
};
