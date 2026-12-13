import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Category, Goal, Habit, HabitFrequency, HabitTargetType } from '../../types';
import { getTodayDateString } from '../../utils/dateUtils';
import { scrimVariants, sheetVariants } from '../../design/motion';

export interface HabitFormSheetProps {
  open: boolean;
  editingHabit: Habit | null;
  categories: Category[];
  goals: Goal[];
  onSave: (data: Omit<Habit, 'id' | 'createdAt' | 'updatedAt'>, editingId?: string) => Promise<void>;
  onClose: () => void;
}

const WEEKDAYS = [
  { id: 1, short: 'Mon' },
  { id: 2, short: 'Tue' },
  { id: 3, short: 'Wed' },
  { id: 4, short: 'Thu' },
  { id: 5, short: 'Fri' },
  { id: 6, short: 'Sat' },
  { id: 0, short: 'Sun' },
] as const;

const FREQ_OPTIONS: { id: HabitFrequency; label: string }[] = [
  { id: 'daily', label: 'Every day' },
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'weekends', label: 'Weekends' },
  { id: 'custom_days', label: 'Pick days' },
];

const TARGET_OPTIONS: { id: HabitTargetType; label: string; defaultUnit: string }[] = [
  { id: 'binary', label: 'Done / not done', defaultUnit: 'times' },
  { id: 'quantity', label: 'Amount', defaultUnit: 'pages' },
  { id: 'duration', label: 'Time', defaultUnit: 'min' },
];

export const HabitFormSheet: React.FC<HabitFormSheetProps> = ({
  open,
  editingHabit,
  categories,
  goals,
  onSave,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState<HabitFrequency>('daily');
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [targetType, setTargetType] = useState<HabitTargetType>('binary');
  const [targetQuantity, setTargetQuantity] = useState<number>(1);
  const [unit, setUnit] = useState('times');
  const [preferredTime, setPreferredTime] = useState('');
  const [linkedGoalId, setLinkedGoalId] = useState('');

  // More options
  const [showMore, setShowMore] = useState(false);
  const [category, setCategory] = useState(categories[0]?.name || 'Personal');
  const [color, setColor] = useState('#6366f1');
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [endDate, setEndDate] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowMore(false);
    if (editingHabit) {
      setName(editingHabit.name);
      setFrequency(editingHabit.frequency);
      setSelectedWeekdays(editingHabit.selectedWeekdays?.length ? editingHabit.selectedWeekdays : [1, 2, 3, 4, 5]);
      setTargetType(editingHabit.targetType === 'count' ? 'quantity' : editingHabit.targetType);
      setTargetQuantity(editingHabit.targetQuantity || 1);
      setUnit(editingHabit.unitOfMeasurement || 'times');
      setPreferredTime(editingHabit.preferredTime || '');
      setLinkedGoalId(editingHabit.linkedGoalId || '');
      setCategory(editingHabit.category || categories[0]?.name || 'Personal');
      setColor(editingHabit.color || '#6366f1');
      setStartDate(editingHabit.startDate || getTodayDateString());
      setEndDate(editingHabit.endDate || '');
      setDescription(editingHabit.description || '');
    } else {
      setName('');
      setFrequency('daily');
      setSelectedWeekdays([1, 2, 3, 4, 5]);
      setTargetType('binary');
      setTargetQuantity(1);
      setUnit('times');
      setPreferredTime('');
      setLinkedGoalId('');
      setCategory(categories[0]?.name || 'Personal');
      setColor('#6366f1');
      setStartDate(getTodayDateString());
      setEndDate('');
      setDescription('');
    }
    panelRef.current?.focus();
  }, [open, editingHabit, categories]);

  const toggleDay = (d: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a name for this habit.');
      return;
    }
    if (frequency === 'custom_days' && selectedWeekdays.length === 0) {
      setError('Pick at least one weekday.');
      return;
    }
    const qty = targetType === 'binary' ? 1 : Math.max(1, Number(targetQuantity) || 1);
    const weekdays =
      frequency === 'daily'
        ? [0, 1, 2, 3, 4, 5, 6]
        : frequency === 'weekdays'
        ? [1, 2, 3, 4, 5]
        : frequency === 'weekends'
        ? [0, 6]
        : selectedWeekdays;

    await onSave(
      {
        name: name.trim(),
        description: description.trim() || undefined,
        category,
        icon: editingHabit?.icon || 'repeat',
        color,
        startDate,
        endDate: endDate || undefined,
        frequency,
        selectedWeekdays: weekdays,
        targetType,
        targetQuantity: qty,
        unitOfMeasurement: targetType === 'binary' ? 'times' : unit.trim() || (targetType === 'duration' ? 'min' : 'units'),
        preferredTime: preferredTime || undefined,
        linkedGoalId: linkedGoalId || undefined,
        isArchived: editingHabit?.isArchived ?? false,
      },
      editingHabit?.id
    );
    onClose();
  };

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
            aria-labelledby="habit-form-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-lg rounded-b-none sm:rounded-b-panel p-6 max-h-[90vh] overflow-y-auto outline-none space-y-5"
          >
            <h2 id="habit-form-title" className="font-display text-lg font-semibold text-ink">
              {editingHabit ? 'Edit habit' : 'Add habit'}
            </h2>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-1" htmlFor="habit-name-input">
                  Name
                </label>
                <input
                  id="habit-name-input"
                  type="text"
                  placeholder="Read 15 pages"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-control bg-canvas border border-line text-ink text-sm focus:outline-none focus:border-brand-400"
                />
              </div>

              {/* How often */}
              <fieldset>
                <legend className="text-sm font-medium text-ink mb-2">How often</legend>
                <div className="flex flex-wrap gap-2">
                  {FREQ_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={frequency === opt.id}
                      onClick={() => setFrequency(opt.id)}
                      className={`px-3 py-1.5 rounded-control border text-sm transition-colors ${
                        frequency === opt.id
                          ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                          : 'border-line text-ink-soft hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {frequency === 'custom_days' && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {WEEKDAYS.map((w) => {
                      const active = selectedWeekdays.includes(w.id);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDay(w.id)}
                          className={`min-w-[44px] py-1.5 rounded-chip border text-xs font-medium transition-colors ${
                            active
                              ? 'border-brand-400 bg-brand-950 text-ink'
                              : 'border-line text-ink-soft hover:text-ink'
                          }`}
                        >
                          {w.short}
                        </button>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              {/* Target */}
              <fieldset>
                <legend className="text-sm font-medium text-ink mb-2">Target</legend>
                <div className="flex flex-wrap gap-2">
                  {TARGET_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={targetType === opt.id}
                      onClick={() => {
                        setTargetType(opt.id);
                        if (opt.id === 'duration') {
                          setUnit('min');
                          if (targetQuantity <= 1) setTargetQuantity(30);
                        } else if (opt.id === 'quantity') {
                          setUnit('pages');
                          if (targetQuantity <= 1) setTargetQuantity(15);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-control border text-sm transition-colors ${
                        targetType === opt.id
                          ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                          : 'border-line text-ink-soft hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {targetType !== 'binary' && (
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className="block text-xs font-medium text-ink-soft mb-1">
                        Daily target
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={targetQuantity}
                        onChange={(e) => setTargetQuantity(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft mb-1">
                        Unit
                      </label>
                      <input
                        type="text"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        placeholder={targetType === 'duration' ? 'min' : 'pages'}
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                      />
                    </div>
                  </div>
                )}
              </fieldset>

              {/* Preferred time & Goal */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">
                    Preferred time (optional)
                  </label>
                  <input
                    type="time"
                    value={preferredTime}
                    onChange={(e) => setPreferredTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">
                    Link to a goal (optional)
                  </label>
                  <select
                    value={linkedGoalId}
                    onChange={(e) => setLinkedGoalId(e.target.value)}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="">None</option>
                    {goals
                      .filter((g) => !g.isArchived && g.status !== 'archived')
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* More options disclosure */}
              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setShowMore((v) => !v)}
                  aria-expanded={showMore}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft hover:text-ink"
                >
                  {showMore ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <span>More options</span>
                </button>

                {showMore && (
                  <div className="mt-3 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-ink-soft mb-1">Category</label>
                        <select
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
                      <div>
                        <label className="block text-xs font-medium text-ink-soft mb-1">Colour</label>
                        <input
                          type="color"
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          className="w-full h-10 p-1 rounded-control bg-canvas border border-line"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-ink-soft mb-1">Start date</label>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ink-soft mb-1">End date (optional)</label>
                        <input
                          type="date"
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft mb-1">Notes</label>
                      <textarea
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Why this habit matters"
                        className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <p role="alert" className="text-sm text-rose-400">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-4 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
                >
                  {editingHabit ? 'Save' : 'Add habit'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
