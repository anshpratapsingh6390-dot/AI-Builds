import React, { createContext, useContext, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { AIAgentStep, AIAssistantAction, AIAssistantMessage } from '../types';
import { useLifeOS } from './LifeOSContext';
import {
  buildContextualSuggestions,
  runWoliAgentTurn,
  ThinkingMode,
  WoliAIContext,
  WoliLifeOSActions,
} from '../services/woliAIEngine';
import { getTodayDateString } from '../utils/dateUtils';
import { ViewType } from '../components/AppSidebar';
import {
  clearStoredAiAccessCode,
  ENTER_ACCESS_CODE_MESSAGE,
  getStoredAiAccessCode,
  setStoredAiAccessCode,
  WOLI_AI_ACCESS_CODE_EVENT,
} from '../utils/woliAiAccess';

const CHAT_STORAGE_KEY = 'woli_ai_chat_history_v2';

export interface GeminiAgentStatus {
  checked: boolean;
  enabled: boolean;
  requiresCode: boolean;
  configured: boolean;
  model: string;
}

interface WoliAIContextValue {
  messages: AIAssistantMessage[];
  isProcessing: boolean;
  activeSteps: AIAgentStep[];
  thinkingMode: ThinkingMode;
  setThinkingMode: (mode: ThinkingMode) => void;
  speechLang: string;
  setSpeechLang: (lang: string) => void;
  sidePanelOpen: boolean;
  setSidePanelOpen: (open: boolean) => void;
  toggleSidePanel: () => void;
  currentView: ViewType;
  geminiStatus: GeminiAgentStatus;
  hasAccessCode: boolean;
  accessCodePrompt: string | null;
  saveAccessCode: (code: string) => void;
  forgetAccessCode: () => void;
  contextualSuggestions: string[];
  sendMessage: (text: string) => Promise<void>;
  stopGeneration: () => void;
  clearHistory: () => void;
  undoAction: (messageId: string, action: AIAssistantAction) => Promise<void>;
  navigateToView: (view: string) => void;
}

const WoliAIStoreContext = createContext<WoliAIContextValue | null>(null);

function createWelcomeMessage(): AIAssistantMessage {
  return {
    id: 'msg-welcome',
    role: 'assistant',
    content:
      `Hi, I'm your WOLI OS Assistant, connected to your local schedule, tasks, habits, and goals.\n\n` +
      `Ask me in **English, Hindi, or Hinglish** to:\n` +
      `- **Plan your day** around existing blocks, tasks, and deadlines\n` +
      `- **Create or link goals** to your daily blocks\n` +
      `- **Add or move tasks, log habits, or run your timer**\n` +
      `- **Check your progress** for today or the past week`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

export const WoliAIProvider: React.FC<{
  currentView: ViewType;
  onNavigate: (view: ViewType) => void;
  children: React.ReactNode;
}> = ({ currentView, onNavigate, children }) => {
  const lifeOS = useLifeOS();

  const [messages, setMessages] = useState<AIAssistantMessage[]>(() => {
    try {
      const saved = localStorage.getItem(CHAT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((m: AIAssistantMessage) =>
            m && m.id === 'msg-welcome' && typeof m.content === 'string' && m.content.includes('Gemini 4')
              ? createWelcomeMessage()
              : m
          );
        }
      }
    } catch {
      // ignore corrupted storage
    }
    return [createWelcomeMessage()];
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [activeSteps, setActiveSteps] = useState<AIAgentStep[]>([]);
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>('balanced');
  const [speechLang, setSpeechLang] = useState('en-IN');
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<GeminiAgentStatus>({
    checked: false,
    enabled: true,
    requiresCode: true,
    configured: true,
    model: 'gemini-4-hydrogen',
  });
  const [hasAccessCode, setHasAccessCode] = useState<boolean>(() => Boolean(getStoredAiAccessCode()));
  const [accessCodePrompt, setAccessCodePrompt] = useState<string | null>(null);

  // Refs prevent stale closures & avoid re-creating callbacks on every message/context tick
  const messagesRef = useRef<AIAssistantMessage[]>(messages);
  messagesRef.current = messages;

  const lifeOSRef = useRef(lifeOS);
  lifeOSRef.current = lifeOS;

  const currentViewRef = useRef(currentView);
  currentViewRef.current = currentView;

  const thinkingModeRef = useRef(thinkingMode);
  thinkingModeRef.current = thinkingMode;

  const isProcessingRef = useRef(isProcessing);
  isProcessingRef.current = isProcessing;

  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync access-code state across panels, voice transcription, and Settings
  useEffect(() => {
    const syncAccessState = (event?: Event) => {
      const hasCode = Boolean(getStoredAiAccessCode());
      setHasAccessCode(hasCode);
      const reason = (event as CustomEvent<{ reason?: string }> | undefined)?.detail?.reason;
      if (reason === 'unauthorized') {
        setAccessCodePrompt(ENTER_ACCESS_CODE_MESSAGE);
      } else if (hasCode || reason === 'forgotten') {
        setAccessCodePrompt(null);
      }
    };
    window.addEventListener(WOLI_AI_ACCESS_CODE_EVENT, syncAccessState);
    window.addEventListener('storage', syncAccessState);
    return () => {
      window.removeEventListener(WOLI_AI_ACCESS_CODE_EVENT, syncAccessState);
      window.removeEventListener('storage', syncAccessState);
    };
  }, []);

  // Check WOLI AI server status once on mount (public endpoint, never exposes secrets)
  useEffect(() => {
    let active = true;
    fetch('/api/woli-ai/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setGeminiStatus({
          checked: true,
          enabled: Boolean(data.enabled),
          requiresCode: data.requiresCode !== false,
          configured: Boolean(data.configured),
          model: data.model || 'gemini-4-hydrogen',
        });
      })
      .catch(() => {
        if (active) {
          setGeminiStatus((prev) => ({ ...prev, checked: true }));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Keyboard shortcut: Ctrl/Cmd + J toggles WOLI AI side panel (like Gemini in Sheets / IDE copilots)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        if (currentViewRef.current !== 'assistant') {
          setSidePanelOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Debounced localStorage persistence (zero typing or render lag)
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-40)));
      } catch {
        // ignore quota errors
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [messages]);

  const navigateToView = useCallback(
    (view: string) => {
      const valid: ViewType[] = [
        'dashboard',
        'planner',
        'tasks',
        'habits',
        'timer',
        'goals',
        'calendar',
        'analytics',
        'history',
        'settings',
        'assistant',
      ];
      if (valid.includes(view as ViewType)) {
        onNavigate(view as ViewType);
      }
    },
    [onNavigate]
  );

  const toggleSidePanel = useCallback(() => {
    setSidePanelOpen((prev) => !prev);
  }, []);

  const saveAccessCode = useCallback((code: string) => {
    const cleaned = code.trim();
    if (!cleaned) return;
    setStoredAiAccessCode(cleaned);
    setHasAccessCode(true);
    setAccessCodePrompt(null);
  }, []);

  const forgetAccessCode = useCallback(() => {
    clearStoredAiAccessCode('forgotten');
    setHasAccessCode(false);
    setAccessCodePrompt(null);
  }, []);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsProcessing(false);
    setActiveSteps([]);
  }, []);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isProcessingRef.current) return;

      const userMessage: AIAssistantMessage = {
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      const historyBefore = messagesRef.current;
      setMessages((prev) => [...prev, userMessage]);
      setIsProcessing(true);
      setActiveSteps([]);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const los = lifeOSRef.current;
      const context: WoliAIContext = {
        todayDate: getTodayDateString(),
        selectedDate: los.selectedDate,
        currentView: currentViewRef.current,
        scheduleBlocks: los.scheduleBlocks,
        tasks: los.tasks,
        goals: los.goals,
        habits: los.habits,
        occurrences: los.occurrences,
        timeSessions: los.timeSessions,
        activeTimer: los.activeTimer,
        dailyReviews: los.dailyReviews,
        categories: los.categories,
      };

      const actions: WoliLifeOSActions = {
        addScheduleBlock: los.addScheduleBlock,
        updateScheduleBlock: los.updateScheduleBlock,
        deleteScheduleBlock: los.deleteScheduleBlock,
        addTask: los.addTask,
        updateTask: los.updateTask,
        deleteTask: los.deleteTask,
        toggleTaskStatus: los.toggleTaskStatus,
        addGoal: los.addGoal,
        updateGoal: los.updateGoal,
        deleteGoal: los.deleteGoal,
        completeGoal: los.completeGoal,
        reopenGoal: los.reopenGoal,
        addHabit: los.addHabit,
        deleteHabit: los.deleteHabit,
        recordHabitOccurrence: los.recordHabitOccurrence,
        startTimer: los.startTimer,
        pauseTimer: los.pauseTimer,
        resumeTimer: los.resumeTimer,
        stopAndSaveTimer: los.stopAndSaveTimer,
        discardTimer: los.discardTimer,
        recordManualTime: los.recordManualTime,
        saveDailyReview: los.saveDailyReview,
        setSelectedDate: los.setSelectedDate,
        navigateToView,
      };

      try {
        const result = await runWoliAgentTurn(text, historyBefore, context, actions, {
          thinkingMode: thinkingModeRef.current,
          signal: controller.signal,
          onStepUpdate: (steps) => {
            setActiveSteps(steps);
          },
        });

        if (result.authError) {
          setHasAccessCode(false);
          setAccessCodePrompt(ENTER_ACCESS_CODE_MESSAGE);
        }

        const aiMessage: AIAssistantMessage = {
          id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: result.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          actionsExecuted: result.actionsExecuted,
          suggestedActions: result.suggestedActions,
          agentSteps: result.agentSteps,
          modelUsed: result.modelUsed,
          isError: result.isError,
          retryPrompt: result.retryPrompt,
        };

        setMessages((prev) => [...prev, aiMessage]);
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: `Unexpected error running WOLI AI: ${err?.message || 'Unknown error'}.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isError: true,
            retryPrompt: text,
          },
        ]);
      } finally {
        abortControllerRef.current = null;
        setIsProcessing(false);
        setActiveSteps([]);
      }
    },
    [navigateToView]
  );

  const clearHistory = useCallback(() => {
    stopGeneration();
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setMessages([
      {
        id: 'msg-fresh',
        role: 'assistant',
        content: `Conversation cleared. What would you like me to analyze, schedule, or automate in WOLI OS?`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  }, [stopGeneration]);

  const undoAction = useCallback(async (messageId: string, action: AIAssistantAction) => {
    if (action.undone || !action.undoData) return;
    const los = lifeOSRef.current;

    try {
      if (action.type === 'create_schedule_block' && action.undoData.blockId) {
        await los.deleteScheduleBlock(action.undoData.blockId);
      } else if (action.type === 'update_schedule_block' && action.undoData.blockId && action.undoData.previousValues) {
        await los.updateScheduleBlock(action.undoData.blockId, action.undoData.previousValues);
      } else if (action.type === 'delete_schedule_block' && action.undoData.deletedBlock) {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = action.undoData.deletedBlock;
        await los.addScheduleBlock(rest);
      } else if (action.type === 'create_task' && action.undoData.taskId) {
        await los.deleteTask(action.undoData.taskId);
      } else if (action.type === 'update_task' && action.undoData.taskId && action.undoData.previousValues) {
        await los.updateTask(action.undoData.taskId, action.undoData.previousValues);
      } else if (action.type === 'complete_task' && action.undoData.taskId && action.undoData.previousStatus) {
        await los.updateTask(action.undoData.taskId, { status: action.undoData.previousStatus });
      } else if (action.type === 'delete_task' && action.undoData.deletedTask) {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = action.undoData.deletedTask;
        await los.addTask(rest);
      } else if (action.type === 'create_goal' && action.undoData.goalId) {
        await los.deleteGoal(action.undoData.goalId);
      } else if (action.type === 'update_goal' && action.undoData.goalId && action.undoData.previousValues) {
        await los.updateGoal(action.undoData.goalId, action.undoData.previousValues);
      } else if (action.type === 'complete_goal' && action.undoData.goalId) {
        if (action.undoData.wasReopen) {
          await los.completeGoal(action.undoData.goalId);
        } else {
          await los.reopenGoal(action.undoData.goalId);
        }
      } else if (action.type === 'create_habit' && action.undoData.habitId) {
        await los.deleteHabit(action.undoData.habitId);
      } else if (action.type === 'complete_habit' && action.undoData.habitId && action.undoData.date) {
        await los.recordHabitOccurrence(action.undoData.habitId, action.undoData.date, 'missed');
      } else {
        return;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id !== messageId
            ? m
            : {
                ...m,
                actionsExecuted: m.actionsExecuted?.map((a) =>
                  a.id === action.id ? { ...a, undone: true } : a
                ),
              }
        )
      );
    } catch (err) {
      console.error('[WOLI AI] Failed to undo action:', err);
    }
  }, []);

  const contextualSuggestions = useMemo(() => {
    const ctx: WoliAIContext = {
      todayDate: getTodayDateString(),
      selectedDate: lifeOS.selectedDate,
      currentView,
      scheduleBlocks: lifeOS.scheduleBlocks,
      tasks: lifeOS.tasks,
      goals: lifeOS.goals,
      habits: lifeOS.habits,
      occurrences: lifeOS.occurrences,
      timeSessions: lifeOS.timeSessions,
    };
    return buildContextualSuggestions(currentView, ctx);
  }, [
    currentView,
    lifeOS.selectedDate,
    lifeOS.scheduleBlocks,
    lifeOS.tasks,
    lifeOS.goals,
    lifeOS.habits,
    lifeOS.occurrences,
    lifeOS.timeSessions,
  ]);

  const value = useMemo<WoliAIContextValue>(
    () => ({
      messages,
      isProcessing,
      activeSteps,
      thinkingMode,
      setThinkingMode,
      speechLang,
      setSpeechLang,
      sidePanelOpen,
      setSidePanelOpen,
      toggleSidePanel,
      currentView,
      geminiStatus,
      hasAccessCode,
      accessCodePrompt,
      saveAccessCode,
      forgetAccessCode,
      contextualSuggestions,
      sendMessage,
      stopGeneration,
      clearHistory,
      undoAction,
      navigateToView,
    }),
    [
      messages,
      isProcessing,
      activeSteps,
      thinkingMode,
      speechLang,
      sidePanelOpen,
      toggleSidePanel,
      currentView,
      geminiStatus,
      hasAccessCode,
      accessCodePrompt,
      saveAccessCode,
      forgetAccessCode,
      contextualSuggestions,
      sendMessage,
      stopGeneration,
      clearHistory,
      undoAction,
      navigateToView,
    ]
  );

  return <WoliAIStoreContext.Provider value={value}>{children}</WoliAIStoreContext.Provider>;
};

export function useWoliAI() {
  const ctx = useContext(WoliAIStoreContext);
  if (!ctx) {
    throw new Error('useWoliAI must be used within WoliAIProvider');
  }
  return ctx;
}
