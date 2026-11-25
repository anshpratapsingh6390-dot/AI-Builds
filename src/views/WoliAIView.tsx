import React, { useRef, useEffect, useMemo } from 'react';
import {
  Sparkles,
  Trash2,
  Calendar,
  Target,
  CheckSquare,
  Clock,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { useWoliAI } from '../context/WoliAIContext';
import { AIComposer, AILiveProgress, AIMessageBubble } from '../components/WoliAIChatComponents';
import { formatDuration, getTodayDateString } from '../utils/dateUtils';
import { calculateCreditedWorkingTime } from '../utils/rules';

interface WoliAIViewProps {
  onNavigate?: (view: any) => void;
}

export const WoliAIView: React.FC<WoliAIViewProps> = ({ onNavigate }) => {
  const { scheduleBlocks, tasks, goals, timeSessions, selectedDate } = useLifeOS();
  const {
    messages,
    isProcessing,
    activeSteps,
    thinkingMode,
    setThinkingMode,
    speechLang,
    setSpeechLang,
    geminiStatus,
    contextualSuggestions,
    sendMessage,
    stopGeneration,
    clearHistory,
    undoAction,
    navigateToView,
  } = useWoliAI();

  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // Scroll only the inner messages container (never scroll outer layout/sidebar)
  useEffect(() => {
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, isProcessing, activeSteps.length]);

  const handleNavigate = (view: string) => {
    if (onNavigate) onNavigate(view);
    else navigateToView(view);
  };

  // Memoized live workspace metrics bar (computed once per state change)
  const liveMetrics = useMemo(() => {
    const today = getTodayDateString();
    const working = calculateCreditedWorkingTime(today, scheduleBlocks, timeSessions, tasks);
    const pendingTasks = tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length;
    const activeGoals = goals.filter((g) => !g.isArchived && g.status !== 'completed' && g.status !== 'archived').length;
    const selectedBlocks = scheduleBlocks.filter((b) => b.date === selectedDate && b.status !== 'cancelled').length;
    return {
      tracked: formatDuration(working.totalTrackedMinutes),
      planned: formatDuration(working.totalPlannedMinutes),
      pendingTasks,
      activeGoals,
      selectedBlocks,
    };
  }, [scheduleBlocks, timeSessions, tasks, goals, selectedDate]);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return '';
  }, [messages]);

  const showStarterPrompts = messages.length <= 1 && !isProcessing;

  return (
    <div className="flex flex-col h-[calc(100vh-7rem)] max-w-5xl mx-auto gap-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-neutral-900 border border-neutral-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold text-neutral-100">WOLI AI Agent</h1>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-indigo-600/20 text-indigo-300 border border-indigo-500/30">
                Gemini 4
              </span>
            </div>
            <p className="text-xs text-neutral-400">
              Workspace-aware multi-step agent • English, Hindi &amp; Hinglish • Tip: Press Ctrl/⌘+J on any screen
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={speechLang}
            onChange={(e) => setSpeechLang(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-300 text-xs focus:outline-none focus:border-indigo-500"
            title="Speech Recognition Language"
            aria-label="Speech Recognition Language"
          >
            <option value="en-IN">Hinglish / English (IN)</option>
            <option value="en-US">English (US)</option>
            <option value="hi-IN">Hindi (हिन्दी)</option>
          </select>

          <button
            type="button"
            onClick={clearHistory}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 text-xs border border-neutral-800 transition-colors cursor-pointer"
            title="Start a new chat"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
        </div>
      </div>

      {/* Live Workspace Context Ribbon */}
      <div className="flex sm:grid sm:grid-cols-4 gap-2 overflow-x-auto pb-0.5 shrink-0">
        <button
          type="button"
          onClick={() => handleNavigate('planner')}
          className="min-w-[145px] sm:min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-indigo-500/40 text-left transition-colors cursor-pointer shrink-0"
        >
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold flex items-center gap-1">
              <Calendar className="w-3 h-3 text-indigo-400" />
              <span>Planner ({selectedDate})</span>
            </div>
            <div className="text-xs font-bold text-neutral-100 mt-0.5">{liveMetrics.selectedBlocks} scheduled blocks</div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('timer')}
          className="min-w-[145px] sm:min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-indigo-500/40 text-left transition-colors cursor-pointer shrink-0"
        >
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold flex items-center gap-1">
              <Clock className="w-3 h-3 text-emerald-400" />
              <span>Working Time</span>
            </div>
            <div className="text-xs font-bold text-neutral-100 mt-0.5">
              {liveMetrics.tracked} <span className="text-neutral-500 font-normal">/ {liveMetrics.planned}</span>
            </div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('tasks')}
          className="min-w-[135px] sm:min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-indigo-500/40 text-left transition-colors cursor-pointer shrink-0"
        >
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold flex items-center gap-1">
              <CheckSquare className="w-3 h-3 text-amber-400" />
              <span>Pending Tasks</span>
            </div>
            <div className="text-xs font-bold text-neutral-100 mt-0.5">{liveMetrics.pendingTasks} remaining</div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('goals')}
          className="min-w-[130px] sm:min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-indigo-500/40 text-left transition-colors cursor-pointer shrink-0"
        >
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold flex items-center gap-1">
              <Target className="w-3 h-3 text-violet-400" />
              <span>Active Goals</span>
            </div>
            <div className="text-xs font-bold text-neutral-100 mt-0.5">{liveMetrics.activeGoals} active</div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
        </button>
      </div>

      {/* Missing API Key Notice if detected */}
      {geminiStatus.checked && !geminiStatus.configured && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
          <span>
            Server <code>GEMINI_API_KEY</code> is not configured yet. Configure it in AI Studio Secrets to activate live Gemini 4 agent reasoning.
          </span>
        </div>
      )}

      {/* Messages Scroll Container */}
      <div
        ref={messagesContainerRef}
        className="flex-1 min-h-[240px] overflow-y-auto space-y-4 p-3 sm:p-4 rounded-2xl bg-neutral-900/60 border border-neutral-800/80"
      >
        {messages.map((msg) => (
          <AIMessageBubble
            key={msg.id}
            message={msg}
            isLastAssistant={msg.id === lastAssistantId}
            onSendSuggestion={sendMessage}
            onUndoAction={undoAction}
            onNavigateView={handleNavigate}
          />
        ))}

        {/* Contextual Starter Prompt Grid on Fresh Chat */}
        {showStarterPrompts && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 max-w-2xl">
            {contextualSuggestions.map((prompt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => sendMessage(prompt)}
                className="p-3 rounded-xl bg-neutral-900 hover:bg-neutral-850 border border-neutral-800 hover:border-indigo-500/50 text-left text-xs text-neutral-200 transition-colors cursor-pointer flex items-start justify-between gap-2"
              >
                <span className="leading-snug">{prompt}</span>
                <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
              </button>
            ))}
          </div>
        )}

        {isProcessing && <AILiveProgress steps={activeSteps} />}
      </div>

      {/* Isolated Zero-Lag Composer */}
      <div className="shrink-0">
        <AIComposer
          isProcessing={isProcessing}
          speechLang={speechLang}
          thinkingMode={thinkingMode}
          onThinkingModeChange={setThinkingMode}
          onSend={sendMessage}
          onStop={stopGeneration}
          placeholder='Ask Gemini 4 to plan your day, sync goals, analyze productivity, or run multi-step commands... (Enter to send)'
        />
      </div>
    </div>
  );
};
