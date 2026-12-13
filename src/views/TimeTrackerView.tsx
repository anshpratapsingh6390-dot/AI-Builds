import React, { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Play, Pause, Square, RotateCcw, Plus, Edit2, Trash2 } from 'lucide-react';
import { useLifeOS, useTimerElapsed } from '../context/LifeOSContext';
import { TimeSession } from '../types';
import { formatDuration, parseDate } from '../utils/dateUtils';
import { calculateCreditedWorkingTime, getTimeSessionLocalDate } from '../utils/rules';
import { formatShortDayHint } from '../design/uiHelpers';
import { useReady } from '../design/useReady';

const LiveStopwatchDigits = React.memo(function LiveStopwatchDigits() {
  const timerElapsedSeconds = useTimerElapsed();
  const h = String(Math.floor(timerElapsedSeconds / 3600)).padStart(2, '0');
  const m = String(Math.floor((timerElapsedSeconds % 3600) / 60)).padStart(2, '0');
  const s = String(timerElapsedSeconds % 60).padStart(2, '0');

  return (
    <div className="flex items-center justify-center font-display text-[44px] sm:text-[56px] font-semibold tracking-tight text-ink select-none tnum">
      <span>{h}</span>
      <span className="text-ink-soft mx-1">:</span>
      <span>{m}</span>
      <span className="text-ink-soft mx-1">:</span>
      <span className="text-brand-400">{s}</span>
    </div>
  );
});

const LiveElapsedMinutesLabel = React.memo(function LiveElapsedMinutesLabel() {
  const timerElapsedSeconds = useTimerElapsed();
  return <>{formatDuration(Math.max(1, Math.round(timerElapsedSeconds / 60)))}</>;
});

export const TimeTrackerView: React.FC = React.memo(() => {
  const {
    timeSessions,
    scheduleBlocks,
    tasks,
    habits,
    goals,
    categories,
    selectedDate,
    activeTimer,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopAndSaveTimer,
    discardTimer,
    recordManualTime,
    updateTimeSession,
    deleteTimeSession,
  } = useLifeOS();

  const [timerTitle, setTimerTitle] = useState('');
  const [timerCategory, setTimerCategory] = useState(categories[0]?.name || 'Work');
  const [timerTaskId, setTimerTaskId] = useState('');
  const [timerHabitId, setTimerHabitId] = useState('');
  const [timerGoalId, setTimerGoalId] = useState('');
  const [stopNotes, setStopNotes] = useState('');
  const [showStopModal, setShowStopModal] = useState(false);

  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualMinutes, setManualMinutes] = useState(45);
  const [manualCategory, setManualCategory] = useState(categories[0]?.name || 'Study');
  const [manualDate, setManualDate] = useState(selectedDate);
  useEffect(() => {
    setManualDate(selectedDate);
  }, [selectedDate]);
  const [manualTaskId, setManualTaskId] = useState('');
  const [manualHabitId, setManualHabitId] = useState('');
  const [manualGoalId, setManualGoalId] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  const [editingSession, setEditingSession] = useState<TimeSession | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editMinutes, setEditMinutes] = useState(30);
  const [editCategory, setEditCategory] = useState('Work');
  const [editTaskId, setEditTaskId] = useState('');
  const [editGoalId, setEditGoalId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const ready = useReady();

  const daySessions = useMemo(
    () =>
      timeSessions
        .filter((s) => getTimeSessionLocalDate(s.startTime) === selectedDate)
        .sort((a, b) => b.startTime.localeCompare(a.startTime)),
    [timeSessions, selectedDate]
  );

  const workingTimeMetrics = useMemo(
    () => calculateCreditedWorkingTime(selectedDate, scheduleBlocks, timeSessions, tasks),
    [selectedDate, scheduleBlocks, timeSessions, tasks]
  );

  const totalTrackedMinutes = workingTimeMetrics.totalTrackedMinutes;
  const totalPlannedMinutes = workingTimeMetrics.totalPlannedMinutes;
  const varianceMinutes = workingTimeMetrics.varianceMinutes;
  const categoryMinutesMap = workingTimeMetrics.categoryBreakdown;

  const taskTitleMap = useMemo(() => new Map(tasks.map((t) => [t.id, t.title])), [tasks]);
  const goalTitleMap = useMemo(() => new Map(goals.map((g) => [g.id, g.title])), [goals]);

  const handleStartNewSession = (e: React.FormEvent) => {
    e.preventDefault();
    startTimer({
      title: timerTitle.trim() || 'Focus session',
      category: timerCategory,
      linkedTaskId: timerTaskId || undefined,
      linkedHabitId: timerHabitId || undefined,
      linkedGoalId: timerGoalId || undefined,
    });
  };

  const handleConfirmStop = async () => {
    await stopAndSaveTimer(stopNotes.trim());
    setShowStopModal(false);
    setStopNotes('');
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    const localNoon = parseDate(manualDate);
    localNoon.setHours(12, 0, 0, 0);
    await recordManualTime({
      title: manualTitle.trim(),
      startTime: localNoon.toISOString(),
      durationMinutes: Number(manualMinutes) || 15,
      category: manualCategory,
      linkedTaskId: manualTaskId || undefined,
      linkedHabitId: manualHabitId || undefined,
      linkedGoalId: manualGoalId || undefined,
      isManual: true,
      notes: manualNotes.trim(),
    });
    setIsManualModalOpen(false);
    setManualTitle('');
    setManualNotes('');
  };

  return (
    <div className="space-y-8 pb-12 max-w-[960px]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-[28px] sm:text-[34px] font-semibold tracking-tight text-ink leading-tight">
            Time log
          </h1>
          <p className="text-[15px] text-ink-soft tnum">
            {formatShortDayHint(selectedDate)} · {formatDuration(totalTrackedMinutes)} tracked of{' '}
            {formatDuration(totalPlannedMinutes)} planned
            {totalPlannedMinutes > 0
              ? ` (${varianceMinutes >= 0 ? '+' : ''}${formatDuration(varianceMinutes)})`
              : ''}
            .
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsManualModalOpen(true)}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-line bg-panel hover:bg-rail text-ink text-sm font-medium transition-colors self-start"
        >
          <Plus className="w-4 h-4 text-brand-400" />
          <span>Log time</span>
        </button>
      </div>

      {/* Single raised Stopwatch Panel */}
      <div className="surface p-6 sm:p-7">
        <div className="max-w-2xl mx-auto flex flex-col items-center text-center space-y-5">
          <p className="inline-flex items-center gap-2 text-xs font-medium text-ink-soft">
            {activeTimer && !activeTimer.isPaused && (
              <span className="live-dot w-2 h-2 rounded-full bg-brand-400" aria-hidden="true" />
            )}
            <span>
              {activeTimer && !activeTimer.isPaused
                ? `Tracking: ${activeTimer.title}`
                : activeTimer?.isPaused
                ? `Paused: ${activeTimer.title}`
                : 'Ready to track'}
            </span>
          </p>

          <LiveStopwatchDigits />

          {activeTimer ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {activeTimer.isPaused ? (
                <button
                  type="button"
                  onClick={resumeTimer}
                  className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm transition-colors"
                >
                  <Play className="w-4 h-4" />
                  <span>Resume</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={pauseTimer}
                  className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink font-medium text-sm transition-colors"
                >
                  <Pause className="w-4 h-4" />
                  <span>Pause</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowStopModal(true)}
                className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm transition-colors"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop and save</span>
              </button>

              <button
                type="button"
                onClick={discardTimer}
                aria-label="Discard session"
                title="Discard session"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-control border border-line text-ink-soft hover:text-ink hover:bg-rail transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <form onSubmit={handleStartNewSession} className="w-full space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  placeholder="What are you working on?"
                  value={timerTitle}
                  onChange={(e) => setTimerTitle(e.target.value)}
                  className="flex-1 px-3.5 py-2.5 rounded-control bg-canvas border border-line text-ink placeholder-ink-soft text-sm focus:outline-none focus:border-brand-400"
                />

                <select
                  value={timerCategory}
                  onChange={(e) => setTimerCategory(e.target.value)}
                  aria-label="Category"
                  className="sm:w-40 px-3 py-2.5 rounded-control bg-canvas border border-line text-ink text-sm focus:outline-none focus:border-brand-400"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <button
                  type="submit"
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-control bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm transition-colors shrink-0"
                >
                  <Play className="w-4 h-4" />
                  <span>Start timer</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                <select
                  value={timerTaskId}
                  onChange={(e) => setTimerTaskId(e.target.value)}
                  aria-label="Link task"
                  className="px-2.5 py-1.5 rounded-control bg-canvas border border-line text-ink-soft focus:outline-none focus:border-brand-400"
                >
                  <option value="">Link task (optional)</option>
                  {tasks
                    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                </select>

                <select
                  value={timerHabitId}
                  onChange={(e) => setTimerHabitId(e.target.value)}
                  aria-label="Link habit"
                  className="px-2.5 py-1.5 rounded-control bg-canvas border border-line text-ink-soft focus:outline-none focus:border-brand-400"
                >
                  <option value="">Link habit (optional)</option>
                  {habits
                    .filter((h) => !h.isArchived)
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                </select>

                <select
                  value={timerGoalId}
                  onChange={(e) => setTimerGoalId(e.target.value)}
                  aria-label="Link goal"
                  className="px-2.5 py-1.5 rounded-control bg-canvas border border-line text-ink-soft focus:outline-none focus:border-brand-400"
                >
                  <option value="">Link goal (optional)</option>
                  {goals
                    .filter((g) => !g.isArchived && g.status !== 'archived')
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                </select>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Hairline Sessions Log + Where your time went */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,620px)_minmax(240px,300px)] gap-8 items-start">
        {/* Sessions list as hairline rows with right-aligned tnum duration */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-lg font-semibold text-ink">
              Sessions ({daySessions.length})
            </h2>
            <span className="text-xs text-ink-soft tnum">{selectedDate}</span>
          </div>

          {daySessions.length === 0 ? (
            <p className="text-sm text-ink-soft py-6 border-t border-line">
              No time logged for this day yet. Start the timer or log a session.
            </p>
          ) : (
            <div className="divide-y divide-line border-t border-b border-line">
              {daySessions.map((session) => {
                const linkedTask = session.linkedTaskId ? taskTitleMap.get(session.linkedTaskId) : null;
                const linkedGoal = session.linkedGoalId ? goalTitleMap.get(session.linkedGoalId) : null;
                return (
                  <div
                    key={session.id}
                    className="group py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="text-[15px] font-medium text-ink truncate">
                          {session.title}
                        </span>
                        <span className="text-xs text-ink-soft">{session.category}</span>
                        {session.isManual && <span className="text-xs text-ink-soft">Manual</span>}
                      </div>
                      {(linkedTask || linkedGoal || session.notes) && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-xs text-ink-soft">
                          {linkedTask && <span>Task: {linkedTask}</span>}
                          {linkedGoal && <span className="text-violet-400">Goal: {linkedGoal}</span>}
                          {session.notes && <span>“{session.notes}”</span>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-medium text-ink tnum whitespace-nowrap">
                        {formatDuration(session.durationMinutes)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSession(session);
                          setEditTitle(session.title);
                          setEditMinutes(session.durationMinutes);
                          setEditCategory(session.category);
                          setEditTaskId(session.linkedTaskId || '');
                          setEditGoalId(session.linkedGoalId || '');
                          setEditNotes(session.notes || '');
                        }}
                        aria-label={`Edit "${session.title}"`}
                        className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                        title="Edit session"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTimeSession(session.id)}
                        aria-label={`Delete "${session.title}"`}
                        className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-control text-ink-soft hover:text-rose-400 hover:bg-rail transition-colors"
                        title="Delete session"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Quiet side breakdown */}
        <aside className="space-y-3 lg:border-l lg:border-line lg:pl-7">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-lg font-semibold text-ink">Where your time went</h2>
            <span className="text-xs text-ink-soft tnum">{formatDuration(totalTrackedMinutes)}</span>
          </div>

          {categoryMinutesMap.size === 0 ? (
            <p className="text-xs text-ink-soft">No tracked time on this date yet.</p>
          ) : (
            <div className="space-y-3" data-ready={ready}>
              {Array.from(categoryMinutesMap.entries())
                .sort((a, b) => b[1] - a[1])
                .map(([catName, minutes]) => {
                  const pct = totalTrackedMinutes > 0 ? Math.round((minutes / totalTrackedMinutes) * 100) : 0;
                  return (
                    <div key={catName} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">{catName}</span>
                        <span className="text-ink-soft tnum">
                          {formatDuration(minutes)} ({pct}%)
                        </span>
                      </div>
                      <div className="relative w-full h-1.5 rounded-full bg-rail overflow-hidden">
                        <div
                          className="waterline__fill h-full rounded-full bg-brand-400"
                          style={{ '--w': `${pct}%` } as CSSProperties}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </aside>
      </div>

      {/* Save Session Notes Modal */}
      {showStopModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-50/40"
          onClick={() => setShowStopModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="stop-session-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setShowStopModal(false)}
            className="sheet-in surface w-full max-w-md p-6 space-y-4"
          >
            <h3 id="stop-session-title" className="font-display text-lg font-semibold text-ink">
              Save session
            </h3>
            <p className="text-sm text-ink-soft tnum">
              You tracked <LiveElapsedMinutesLabel />. Add an optional note:
            </p>
            <textarea
              rows={3}
              placeholder="What did you finish?"
              value={stopNotes}
              onChange={(e) => setStopNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm focus:outline-none focus:border-brand-400"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowStopModal(false)}
                className="px-4 py-2 text-sm font-medium rounded-control text-ink-soft hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmStop()}
                className="px-4 py-2 text-sm font-medium rounded-control bg-brand-600 hover:bg-brand-700 text-white"
              >
                Save session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Time Entry Modal */}
      {isManualModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-50/40"
          onClick={() => setIsManualModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="log-time-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setIsManualModalOpen(false)}
            className="sheet-in surface w-full max-w-lg p-6 space-y-4"
          >
            <h3 id="log-time-title" className="font-display text-lg font-semibold text-ink">
              Log time
            </h3>
            <form onSubmit={handleSaveManual} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Title</label>
                <input
                  type="text"
                  required
                  placeholder="Reading or problem solving"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Minutes</label>
                  <input
                    type="number"
                    min="1"
                    value={manualMinutes}
                    onChange={(e) => setManualMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Category</label>
                  <select
                    value={manualCategory}
                    onChange={(e) => setManualCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Date</label>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Link task</label>
                  <select
                    value={manualTaskId}
                    onChange={(e) => setManualTaskId(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="">None</option>
                    {tasks
                      .filter((t) => t.status !== 'cancelled')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Link goal</label>
                  <select
                    value={manualGoalId}
                    onChange={(e) => setManualGoalId(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="">None</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Notes</label>
                <input
                  type="text"
                  placeholder="Optional note"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsManualModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-control text-ink-soft hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-control bg-brand-600 hover:bg-brand-700 text-white"
                >
                  Log time
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Session Modal */}
      {editingSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-50/40"
          onClick={() => setEditingSession(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-session-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setEditingSession(null)}
            className="sheet-in surface w-full max-w-lg p-6 space-y-4"
          >
            <h3 id="edit-session-title" className="font-display text-lg font-semibold text-ink">
              Edit session
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editTitle.trim()) return;
                await updateTimeSession(editingSession.id, {
                  title: editTitle.trim(),
                  durationMinutes: Number(editMinutes) || 1,
                  category: editCategory,
                  linkedTaskId: editTaskId || undefined,
                  linkedGoalId: editGoalId || undefined,
                  notes: editNotes.trim(),
                });
                setEditingSession(null);
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Minutes</label>
                  <input
                    type="number"
                    min="1"
                    value={editMinutes}
                    onChange={(e) => setEditMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Category</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Link task</label>
                  <select
                    value={editTaskId}
                    onChange={(e) => setEditTaskId(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="">None</option>
                    {tasks
                      .filter((t) => t.status !== 'cancelled')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Link goal</label>
                  <select
                    value={editGoalId}
                    onChange={(e) => setEditGoalId(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="">None</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Notes</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingSession(null)}
                  className="px-4 py-2 text-sm font-medium rounded-control text-ink-soft hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-control bg-brand-600 hover:bg-brand-700 text-white"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
