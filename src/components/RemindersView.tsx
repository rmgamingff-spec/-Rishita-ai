import React, { useEffect, useState } from 'react';
import { Bell, Check, Pause, Play, Plus, RotateCcw, Timer, Trash2 } from 'lucide-react';
import type { ReminderItem } from '../types';
import { playChime } from '../lib/audio';

interface RemindersViewProps {
  reminders: ReminderItem[];
  onAddReminder: (item: {
    title: string;
    dueAt: string;
    priority: ReminderItem['priority'];
    repeat: ReminderItem['repeat'];
  }) => Promise<void>;
  onToggleComplete: (item: ReminderItem) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
}

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const RemindersView: React.FC<RemindersViewProps> = ({
  reminders,
  onAddReminder,
  onToggleComplete,
  onDeleteReminder,
}) => {
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<ReminderItem['priority']>('medium');
  const [repeat, setRepeat] = useState<ReminderItem['repeat']>('none');
  const [saving, setSaving] = useState(false);

  // Live countdown timer
  const [timerMinutes, setTimerMinutes] = useState(5);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerDone, setTimerDone] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setTimerDone(true);
          playChime('alarm');
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Hey Papa!', {
              body: 'Your Rishita countdown timer finished!',
              icon: '/pwa-192x192.png',
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onAddReminder({
        title: title.trim(),
        dueAt: dueAt ? new Date(dueAt).toISOString() : '',
        priority,
        repeat,
      });
      setTitle('');
      setDueAt('');
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = (mins: number) => {
    setTimerRunning(false);
    setTimerDone(false);
    setTimerMinutes(mins);
    setSecondsLeft(mins * 60);
  };

  const active = reminders.filter((r) => !r.completed);
  const completed = reminders.filter((r) => r.completed);

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          Alarms, Timers & Reminders
        </h1>
        <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
          Manage daily reminders with smart notifications and run quick focus or cooking timers.
        </p>
      </div>

      {/* Timer Card */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Timer className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
              {timerDone ? 'Timer finished!' : 'Quick Countdown Timer'}
            </p>
            <p className="font-mono-tabular text-4xl font-bold text-[#141724] dark:text-[#F1F3F9] tracking-tight">
              {formatTimer(secondsLeft)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[1, 5, 10, 25].map((m) => (
            <button
              key={m}
              onClick={() => applyPreset(m)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                timerMinutes === m && !timerRunning
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#5C6275]'
              }`}
            >
              {m}m
            </button>
          ))}
          <button
            onClick={() => {
              setTimerDone(false);
              if (secondsLeft === 0) setSecondsLeft(timerMinutes * 60);
              setTimerRunning((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
          >
            {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {timerRunning ? 'Pause' : 'Start'}
          </button>
          <button
            onClick={() => applyPreset(timerMinutes)}
            aria-label="Reset timer"
            className="p-2 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Add Reminder */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Remind me to…"
            className="md:col-span-5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-4 py-2.5 text-sm"
          />
          <input
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className="md:col-span-3 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as ReminderItem['priority'])}
            className="md:col-span-2 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <select
            value={repeat}
            onChange={(e) => setRepeat(e.target.value as ReminderItem['repeat'])}
            className="md:col-span-2 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
          >
            <option value="none">Once</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!title.trim() || saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add Reminder
          </button>
        </div>
      </form>

      {/* Active List */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
        <div className="px-5 py-3.5 flex items-center gap-2 text-xs font-semibold text-[#5C6275] dark:text-[#939AB3]">
          <Bell className="h-3.5 w-3.5" /> Active ({active.length})
        </div>
        {active.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#5C6275] dark:text-[#939AB3]">
            No active reminders. You are all caught up, Papa!
          </p>
        ) : (
          active.map((r) => (
            <div key={r.id} className="px-5 py-4 flex items-center justify-between gap-4">
              <button
                onClick={() => onToggleComplete(r)}
                className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#CBD5E1] dark:border-[#374151] hover:border-indigo-500" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#141724] dark:text-[#F1F3F9]">{r.title}</p>
                  <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3] tabular-nums">
                    {r.dueAt ? new Date(r.dueAt).toLocaleString() : 'No time set'} · {r.priority} · {r.repeat}
                  </p>
                </div>
              </button>
              <button
                onClick={() => onDeleteReminder(r.id)}
                aria-label="Delete reminder"
                className="p-2 rounded-lg text-[#5C6275] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </section>

      {completed.length > 0 && (
        <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
          <div className="px-5 py-3 text-xs font-semibold text-[#5C6275] dark:text-[#939AB3]">
            Completed ({completed.length})
          </div>
          {completed.map((r) => (
            <div key={r.id} className="px-5 py-3.5 flex items-center justify-between gap-4 opacity-70">
              <button
                onClick={() => onToggleComplete(r)}
                className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-white">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="text-sm line-through text-[#5C6275] dark:text-[#939AB3] truncate">{r.title}</span>
              </button>
              <button
                onClick={() => onDeleteReminder(r.id)}
                aria-label="Delete completed reminder"
                className="p-1.5 rounded-lg text-[#5C6275] hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
