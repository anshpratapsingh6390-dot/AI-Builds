import React, { useState, useEffect, useRef } from 'react';
import {
  Bot,
  User,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  ExternalLink,
  Mic,
  MicOff,
  Send,
  Square,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronRight,
  Zap,
  Brain,
  Gauge,
} from 'lucide-react';
import { AIAgentStep, AIAssistantAction, AIAssistantMessage } from '../types';
import { AIMarkdownRenderer } from './AIMarkdownRenderer';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { ThinkingMode } from '../services/woliAIEngine';

const VIEW_LABELS: Record<string, string> = {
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
};

interface AIMessageBubbleProps {
  message: AIAssistantMessage;
  compact?: boolean;
  isLastAssistant?: boolean;
  onSendSuggestion: (text: string) => void;
  onUndoAction: (messageId: string, action: AIAssistantAction) => void;
  onNavigateView: (view: string) => void;
}

export const AIMessageBubble: React.FC<AIMessageBubbleProps> = React.memo(
  ({ message, compact = false, isLastAssistant = false, onSendSuggestion, onUndoAction, onNavigateView }) => {
    const isUser = message.role === 'user';
    const [stepsExpanded, setStepsExpanded] = useState(false);

    return (
      <div
        className={`flex gap-2 sm:gap-2.5 ${
          isUser
            ? compact
              ? 'ml-auto flex-row-reverse max-w-[92%]'
              : 'ml-auto flex-row-reverse max-w-[92%] sm:max-w-[82%]'
            : compact
              ? 'mr-auto max-w-[98%]'
              : 'mr-auto max-w-[98%] sm:max-w-[88%]'
        }`}
      >
        <div
          className={`${compact ? 'w-6 h-6' : 'hidden sm:flex w-7 h-7'} rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
            isUser
              ? 'bg-neutral-800 text-neutral-200 border border-neutral-700'
              : message.isError
                ? 'bg-rose-600/20 text-rose-400 border border-rose-500/40'
                : 'bg-indigo-600 text-white'
          }`}
        >
          {isUser ? (
            <User className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          ) : message.isError ? (
            <AlertTriangle className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          ) : (
            <Bot className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          )}
        </div>

        <div className="space-y-2 min-w-0 flex-1">
          {/* Collapsible Agent Tool Steps Trace */}
          {!isUser && message.agentSteps && message.agentSteps.length > 0 && (
            <div className="rounded-xl bg-neutral-950/70 border border-neutral-800/90 text-[11px] overflow-hidden">
              <button
                type="button"
                onClick={() => setStepsExpanded((prev) => !prev)}
                className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-neutral-400 hover:text-neutral-200 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <Sparkles className="w-3 h-3 text-indigo-400" />
                  <span>
                    Agent executed {message.agentSteps.length}{' '}
                    {message.agentSteps.length === 1 ? 'tool step' : 'tool steps'}
                  </span>
                </span>
                {stepsExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
              {stepsExpanded && (
                <div className="px-2.5 pb-2 pt-1 space-y-1 border-t border-neutral-800/80">
                  {message.agentSteps.map((st) => (
                    <div key={st.id} className="flex items-start gap-1.5 text-[11px]">
                      {st.status === 'error' ? (
                        <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <span className="text-neutral-200 font-medium">{st.label}</span>
                        {st.detail && <span className="text-neutral-400 ml-1.5">— {st.detail}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Main Message Card */}
          <div
            className={`${compact ? 'p-3 text-xs' : 'p-3.5 text-xs sm:text-sm'} rounded-2xl leading-relaxed ${
              isUser
                ? 'bg-indigo-600 text-white rounded-tr-xs'
                : message.isError
                  ? 'bg-rose-950/40 border border-rose-500/40 text-rose-200 rounded-tl-xs'
                  : 'bg-neutral-900 border border-neutral-800 text-neutral-200 rounded-tl-xs'
            }`}
          >
            {isUser ? (
              <div className="whitespace-pre-wrap break-words">{message.content}</div>
            ) : (
              <AIMarkdownRenderer content={message.content} compact={compact} />
            )}

            {/* Retry button on error */}
            {message.isError && message.retryPrompt && (
              <div className="mt-2.5 pt-2 border-t border-rose-500/20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSendSuggestion(message.retryPrompt!)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Executed Workspace Operations Cards with Undo & View Navigation */}
            {!isUser && message.actionsExecuted && message.actionsExecuted.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-neutral-800 space-y-1.5">
                <div className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Workspace Updated ({message.actionsExecuted.length}{' '}
                    {message.actionsExecuted.length === 1 ? 'action' : 'actions'})
                  </span>
                </div>
                {message.actionsExecuted.map((act) => (
                  <div
                    key={act.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-neutral-950/75 border text-[11px] ${
                      act.undone
                        ? 'border-neutral-800/50 text-neutral-500 line-through'
                        : 'border-neutral-800 text-neutral-300'
                    }`}
                  >
                    <span className="font-mono text-[11px] leading-snug break-words min-w-0">
                      {act.description}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {act.targetView && VIEW_LABELS[act.targetView] && !act.undone && (
                        <button
                          type="button"
                          onClick={() => onNavigateView(act.targetView!)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 text-[10px] font-medium border border-indigo-500/30 transition-colors cursor-pointer"
                          title={`Open ${VIEW_LABELS[act.targetView]}`}
                        >
                          <span>{VIEW_LABELS[act.targetView]}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      )}
                      {act.undoable && !act.undone && (
                        <button
                          type="button"
                          onClick={() => onUndoAction(message.id, act)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-750 text-neutral-300 hover:text-rose-300 text-[10px] border border-neutral-700 transition-colors cursor-pointer"
                          title="Undo this workspace change"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          <span>Undo</span>
                        </button>
                      )}
                      {act.undone && (
                        <span className="text-[10px] text-neutral-500 no-underline">Reverted</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div
              className={`text-[10px] mt-1.5 flex items-center gap-2 ${
                isUser ? 'text-indigo-200 justify-end' : 'text-neutral-500 justify-between'
              }`}
            >
              <span>{message.timestamp}</span>
              {!isUser && message.modelUsed && (
                <span className="font-mono text-[9px] text-neutral-500">Gemini 4</span>
              )}
            </div>
          </div>

          {/* Suggested Follow-up Prompts (shown on latest assistant message only to keep UI crisp) */}
          {!isUser && isLastAssistant && message.suggestedActions && message.suggestedActions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {message.suggestedActions.map((actionText, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSendSuggestion(actionText)}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-indigo-950/60 hover:border-indigo-500/40 hover:text-indigo-300 text-neutral-300 border border-neutral-800 transition-colors cursor-pointer text-left"
                >
                  {actionText}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
);

AIMessageBubble.displayName = 'AIMessageBubble';

interface AILiveProgressProps {
  steps: AIAgentStep[];
  compact?: boolean;
}

export const AILiveProgress: React.FC<AILiveProgressProps> = React.memo(({ steps, compact = false }) => {
  return (
    <div className="flex gap-2.5 mr-auto max-w-[92%]">
      <div
        className={`${compact ? 'w-6 h-6' : 'w-7 h-7'} rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5`}
      >
        <Loader2 className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} animate-spin`} />
      </div>
      <div className="p-3 rounded-2xl rounded-tl-xs bg-neutral-900 border border-indigo-500/30 text-xs text-neutral-300 space-y-2 min-w-[200px]">
        <div className="flex items-center gap-2 text-indigo-300 font-medium">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{steps.length > 0 ? 'Executing workspace actions...' : 'Gemini 4 is analyzing your workspace...'}</span>
        </div>
        {steps.length > 0 && (
          <div className="space-y-1 pt-1 border-t border-neutral-800">
            {steps.map((st) => (
              <div key={st.id} className="flex items-center gap-1.5 text-[11px]">
                {st.status === 'running' ? (
                  <Loader2 className="w-3 h-3 text-indigo-400 animate-spin shrink-0" />
                ) : st.status === 'error' ? (
                  <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                )}
                <span className={st.status === 'running' ? 'text-neutral-200' : 'text-neutral-400'}>
                  {st.label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

AILiveProgress.displayName = 'AILiveProgress';

interface AIComposerProps {
  compact?: boolean;
  isProcessing: boolean;
  speechLang: string;
  thinkingMode: ThinkingMode;
  onThinkingModeChange: (mode: ThinkingMode) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  placeholder?: string;
}

/**
 * Isolated composer holding local inputText state so typing NEVER re-renders message history.
 */
export const AIComposer: React.FC<AIComposerProps> = React.memo(
  ({
    compact = false,
    isProcessing,
    speechLang,
    thinkingMode,
    onThinkingModeChange,
    onSend,
    onStop,
    placeholder,
  }) => {
    const [inputText, setInputText] = useState('');
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const {
      isListening,
      status: speechStatus,
      transcript,
      interimTranscript,
      error: speechError,
      isSupported: isSpeechSupported,
      startListening,
      stopListening,
      resetTranscript,
    } = useSpeechRecognition((finalText) => {
      const cleaned = finalText.trim();
      if (cleaned) {
        onSend(cleaned);
        setInputText('');
      }
    });

    useEffect(() => {
      if (transcript) {
        setInputText(transcript);
      }
    }, [transcript]);

    // Auto-resize textarea smoothly without layout thrashing
    useEffect(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, compact ? 96 : 140)}px`;
    }, [inputText, compact]);

    const handleSubmit = () => {
      const cleaned = inputText.trim();
      if (!cleaned || isProcessing) return;
      if (isListening) stopListening();
      resetTranscript();
      setInputText('');
      onSend(cleaned);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    };

    return (
      <div className="space-y-1.5">
        {speechError && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span>{speechError}</span>
          </div>
        )}

        {speechStatus === 'requesting_permission' && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-950/80 border border-amber-500/40 text-[11px] text-amber-300 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Requesting microphone access...</span>
          </div>
        )}

        {speechStatus === 'listening' && (
          <div className="px-3 py-1.5 rounded-xl bg-indigo-950/80 border border-indigo-500/40 flex items-center justify-between gap-2 text-[11px] text-indigo-200">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
              <span className="truncate">
                {interimTranscript ? `"${interimTranscript}"` : 'Listening (English, Hindi, Hinglish)...'}
              </span>
            </div>
            <button
              type="button"
              onClick={stopListening}
              className="px-2 py-0.5 rounded-md bg-neutral-900 hover:bg-neutral-800 text-neutral-200 text-[10px] border border-neutral-700 shrink-0 cursor-pointer"
            >
              Done
            </button>
          </div>
        )}

        {speechStatus === 'processing_speech' && (
          <div className="px-3 py-1.5 rounded-xl bg-violet-950/80 border border-violet-500/40 text-[11px] text-violet-300 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Transcribing voice with Gemini 4...</span>
          </div>
        )}

        <div
          className={`${compact ? 'p-2' : 'p-2.5'} rounded-2xl bg-neutral-950 border border-neutral-800 focus-within:border-indigo-500/70 transition-colors`}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isListening
                ? 'Listening... speak naturally'
                : placeholder || 'Ask WOLI AI anything or command your workspace...'
            }
            className={`w-full resize-none bg-transparent text-neutral-100 placeholder-neutral-500 focus:outline-none px-1.5 py-1 ${
              compact ? 'text-xs' : 'text-xs sm:text-sm'
            }`}
          />

          <div className="flex items-center justify-between gap-2 pt-1.5 mt-1 border-t border-neutral-800/70">
            {/* Thinking Mode Selector */}
            <div className="flex items-center gap-1" role="group" aria-label="Reasoning speed">
              {(
                [
                  { id: 'fast', label: 'Fast', icon: Zap, title: 'Low-latency Gemini 4 responses' },
                  { id: 'balanced', label: 'Smart', icon: Gauge, title: 'Balanced Gemini 4 agent reasoning' },
                  { id: 'deep', label: 'Deep', icon: Brain, title: 'Deep multi-step planning & analysis' },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = thinkingMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onThinkingModeChange(m.id)}
                    title={m.title}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                        : 'text-neutral-500 hover:text-neutral-300 hover:bg-neutral-900 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {isSpeechSupported && (
                <button
                  type="button"
                  onClick={() => (isListening ? stopListening() : startListening(speechLang))}
                  className={`p-2 rounded-xl transition-colors cursor-pointer ${
                    isListening
                      ? 'bg-rose-600 text-white'
                      : 'bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800'
                  }`}
                  title={isListening ? 'Stop voice input' : 'Speak voice command'}
                  aria-label="Microphone Voice Command"
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-indigo-400" />}
                </button>
              )}

              {isProcessing ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors cursor-pointer"
                  title="Stop generation"
                  aria-label="Stop generation"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!inputText.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white text-xs font-medium transition-colors cursor-pointer"
                  title="Send message (Enter)"
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" />
                  {!compact && <span>Send</span>}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
);

AIComposer.displayName = 'AIComposer';
