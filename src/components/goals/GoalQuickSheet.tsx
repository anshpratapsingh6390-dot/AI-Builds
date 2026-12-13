import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  Category,
  Goal,
  GoalHorizon,
  GoalProgressMethod,
  GoalType,
} from '../../types';
import { addDays, formatDateIso, getTodayDateString, parseDate } from '../../utils/dateUtils';
import { HORIZON_LABELS, HORIZON_ORDER } from '../../design/goalHelpers';
import { scrimVariants, sheetVariants } from '../../design/motion';

interface MeasurementOption {
  id: string;
  label: string;
  progressMethod: GoalProgressMethod;
  goalType: GoalType;
  defaultTarget: number;
  defaultUnit: string;
}

const MEASUREMENT_OPTIONS: readonly MeasurementOption[] = [
  {
    id: 'hours',
    label: 'Hours of focused work',
    progressMethod: 'automatic_time',
    goalType: 'duration',
    defaultTarget: 20,
    defaultUnit: 'hours',
  },
  {
    id: 'tasks',
    label: 'Tasks finished',
    progressMethod: 'automatic_tasks',
    goalType: 'completion',
    defaultTarget: 10,
    defaultUnit: 'tasks',
  },
  {
    id: 'habits',
    label: 'Habit days',
    progressMethod: 'automatic_habits',
    goalType: 'consistency',
    defaultTarget: 20,
    defaultUnit: 'days',
  },
  {
    id: 'milestones',
    label: 'Milestones',
    progressMethod: 'milestones',
    goalType: 'milestone',
    defaultTarget: 5,
    defaultUnit: 'milestones',
  },
  {
    id: 'manual',
    label: 'I will update it myself',
    progressMethod: 'manual',
    goalType: 'numeric',
    defaultTarget: 100,
    defaultUnit: '%',
  },
] as const;

export interface GoalQuickSheetProps {
  open: boolean;
  categories: Category[];
  onCreate: (goal: Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onOpenAdvanced: () => void;
  onClose: () => void;
}

function endOfWeekIso(today: string): string {
  const d = parseDate(today);
  const diff = (7 - d.getDay()) % 7;
  return formatDateIso(addDays(d, diff === 0 ? 7 : diff));
}

function endOfMonthIso(today: string): string {
  const d = parseDate(today);
  return formatDateIso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

function inThreeMonthsIso(today: string): string {
  const d = parseDate(today);
  return formatDateIso(new Date(d.getFullYear(), d.getMonth() + 3, d.getDate()));
}

function endOfYearIso(today: string): string {
  const d = parseDate(today);
  return `${d.getFullYear()}-12-31`;
}

export const GoalQuickSheet: React.FC<GoalQuickSheetProps> = ({
  open,
  categories,
  onCreate,
  onOpenAdvanced,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const today = getTodayDateString();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(categories[0]?.name || 'Work');
  const [horizon, setHorizon] = useState<GoalHorizon>('monthly');
  const [measureId, setMeasureId] = useState<string>('hours');
  const [targetValue, setTargetValue] = useState<number>(20);
  const [unit, setUnit] = useState('hours');
  const [startDate, setStartDate] = useState(today);
  const [targetDate, setTargetDate] = useState(() => endOfMonthIso(today));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setTitle('');
    setCategory(categories[0]?.name || 'Work');
    setHorizon('monthly');
    setMeasureId('hours');
    setTargetValue(20);
    setUnit('hours');
    setStartDate(today);
    setTargetDate(endOfMonthIso(today));
    setError(null);
    panelRef.current?.focus();
  }, [open, categories, today]);

  const selectedMeasure =
    MEASUREMENT_OPTIONS.find((m) => m.id === measureId) ?? MEASUREMENT_OPTIONS[0];

  const handlePickMeasure = (opt: MeasurementOption) => {
    setMeasureId(opt.id);
    setTargetValue(opt.defaultTarget);
    setUnit(opt.defaultUnit);
    setError(null);
  };

  const handleNext = () => {
    if (step === 1) {
      if (!title.trim()) {
        setError('Give this goal a clear name.');
        return;
      }
      setError(null);
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!targetValue || targetValue <= 0) {
        setError('Target must be greater than zero.');
        return;
      }
      setError(null);
      setStep(3);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setStep(1);
      setError('Give this goal a clear name.');
      return;
    }
    if (!targetDate) {
      setError('Pick a deadline.');
      return;
    }
    if (startDate && targetDate < startDate) {
      setError('The deadline needs to be on or after the start date.');
      return;
    }

    await onCreate({
      title: title.trim(),
      category,
      horizon,
      startDate,
      targetDate,
      priority: 'high',
      goalType: selectedMeasure.goalType,
      targetValue: Number(targetValue),
      currentValue: 0,
      unit: unit.trim() || selectedMeasure.defaultUnit,
      progressMethod: selectedMeasure.progressMethod,
      syncMethod:
        selectedMeasure.progressMethod === 'automatic_time'
          ? 'daily_planner_name'
          : 'manual_links',
      enablePlannerNameSync: selectedMeasure.progressMethod === 'automatic_time',
      matchingTaskNames:
        selectedMeasure.progressMethod === 'automatic_time' ? [title.trim()] : [],
      linkedCategories: [],
      linkedHabitIds: [],
      linkedTaskIds: [],
      linkedScheduleBlockIds: [],
      status: startDate > today ? 'upcoming' : 'active',
    });
    onClose();
  };

  const datePresets = [
    { label: 'End of this week', date: endOfWeekIso(today), horizon: 'weekly' as GoalHorizon },
    { label: 'This month', date: endOfMonthIso(today), horizon: 'monthly' as GoalHorizon },
    { label: '3 months', date: inThreeMonthsIso(today), horizon: 'six_month' as GoalHorizon },
    { label: 'This year', date: endOfYearIso(today), horizon: 'yearly' as GoalHorizon },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          initial="hidden"
          animate="visible"
          exit="exit"
        >
          <motion.div
            variants={scrimVariants}
            className="absolute inset-0 bg-neutral-50/40"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            variants={sheetVariants}
            role="dialog"
            aria-modal="true"
            aria-labelledby="goal-quick-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-lg rounded-b-none sm:rounded-b-panel p-6 max-h-[90vh] overflow-y-auto outline-none space-y-5"
          >
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <h2 id="goal-quick-title" className="font-display text-lg font-semibold text-ink">
                  New goal
                </h2>
                <p className="text-xs text-ink-soft tnum">
                  Step {step} of 3 ·{' '}
                  {step === 1 ? 'What' : step === 2 ? 'How it is measured' : 'When'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdvanced();
                }}
                className="text-xs font-medium text-brand-400 hover:text-brand-300 transition-colors"
              >
                More options
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="goal-quick-name" className="block text-sm font-medium text-ink mb-1">
                      What do you want to achieve?
                    </label>
                    <input
                      id="goal-quick-name"
                      type="text"
                      placeholder="Complete system design course"
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setError(null);
                      }}
                      className="w-full px-3.5 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="goal-quick-cat" className="block text-sm font-medium text-ink mb-1">
                      Category
                    </label>
                    <select
                      id="goal-quick-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium text-ink">Horizon</legend>
                    <div className="flex flex-wrap gap-2">
                      {HORIZON_ORDER.map((h) => (
                        <button
                          key={h}
                          type="button"
                          aria-pressed={horizon === h}
                          onClick={() => setHorizon(h)}
                          className={`px-3 py-1.5 rounded-chip border text-xs transition-colors ${
                            horizon === h
                              ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                              : 'border-line text-ink-soft hover:text-ink'
                          }`}
                        >
                          {HORIZON_LABELS[h]}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium text-ink">How will you measure it?</legend>
                    <div className="space-y-1.5">
                      {MEASUREMENT_OPTIONS.map((opt) => {
                        const active = measureId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handlePickMeasure(opt)}
                            className={`w-full text-left px-3.5 py-2.5 rounded-control border text-sm transition-colors ${
                              active
                                ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                                : 'border-line text-ink-soft hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="goal-quick-target" className="block text-xs font-medium text-ink-soft mb-1">
                        Target
                      </label>
                      <input
                        id="goal-quick-target"
                        type="number"
                        min="1"
                        step="any"
                        value={targetValue}
                        onChange={(e) => {
                          setTargetValue(Number(e.target.value));
                          setError(null);
                        }}
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                      />
                    </div>
                    <div>
                      <label htmlFor="goal-quick-unit" className="block text-xs font-medium text-ink-soft mb-1">
                        Unit
                      </label>
                      <input
                        id="goal-quick-unit"
                        type="text"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium text-ink">Quick deadline</legend>
                    <div className="flex flex-wrap gap-2">
                      {datePresets.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          aria-pressed={targetDate === p.date}
                          onClick={() => {
                            setTargetDate(p.date);
                            setHorizon(p.horizon);
                            setError(null);
                          }}
                          className={`px-3 py-1.5 rounded-chip border text-xs transition-colors ${
                            targetDate === p.date
                              ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                              : 'border-line text-ink-soft hover:text-ink'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="goal-quick-start" className="block text-xs font-medium text-ink-soft mb-1">
                        Start date
                      </label>
                      <input
                        id="goal-quick-start"
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          setError(null);
                        }}
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                      />
                    </div>
                    <div>
                      <label htmlFor="goal-quick-end" className="block text-xs font-medium text-ink-soft mb-1">
                        Deadline
                      </label>
                      <input
                        id="goal-quick-end"
                        type="date"
                        value={targetDate}
                        onChange={(e) => {
                          setTargetDate(e.target.value);
                          setError(null);
                        }}
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                      />
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="text-sm text-rose-400">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep((s) => (s === 3 ? 2 : 1));
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
                  >
                    Back
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[40px] px-3 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
                  >
                    Cancel
                  </button>
                )}

                {step < 3 ? (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
                  >
                    Next
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
                  >
                    Create goal
                  </button>
                )}
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
