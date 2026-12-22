import React, { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import type { AutomationItem } from '../types';

interface AutomationViewProps {
  automations: AutomationItem[];
  onAdd: (item: Omit<AutomationItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onToggle: (item: AutomationItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRunNow: (item: AutomationItem) => Promise<void>;
}

export const AutomationView: React.FC<AutomationViewProps> = ({
  automations,
  onAdd,
  onToggle,
  onDelete,
  onRunNow,
}) => {
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationItem['triggerType']>('voice');
  const [triggerValue, setTriggerValue] = useState('');
  const [actionType, setActionType] = useState<AutomationItem['actionType']>('speak');
  const [actionValue, setActionValue] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !actionValue.trim() || saving) return;
    setSaving(true);
    try {
      await onAdd({
        name: name.trim(),
        triggerType,
        triggerValue: triggerValue.trim() || (triggerType === 'manual' ? 'Tap Run' : '08:00'),
        actionType,
        actionValue: actionValue.trim(),
        enabled: true,
      });
      setName('');
      setTriggerValue('');
      setActionValue('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          Smart Automation
        </h1>
        <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
          Create personal voice phrases, scheduled briefings, and one-tap routines that speak aloud, notify you, ask Gemini, or launch links.
        </p>
      </div>

      {/* Create Automation Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="Routine name (e.g., Morning Greeting)"
            className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as AutomationItem['triggerType'])}
              className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
            >
              <option value="voice">Voice Trigger</option>
              <option value="time">Schedule Time</option>
              <option value="manual">Manual Tap</option>
            </select>
            <input
              type={triggerType === 'time' ? 'time' : 'text'}
              value={triggerValue}
              onChange={(e) => setTriggerValue(e.target.value)}
              maxLength={200}
              placeholder={triggerType === 'voice' ? 'e.g., Good Morning' : 'Optional note'}
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <select
            value={actionType}
            onChange={(e) => setActionType(e.target.value as AutomationItem['actionType'])}
            className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
          >
            <option value="speak">Speak Message Aloud</option>
            <option value="notify">Send Browser Notification</option>
            <option value="ai_brief">Run AI Prompt in Chat</option>
            <option value="open_url">Open URL / App Link</option>
          </select>
          <input
            type="text"
            value={actionValue}
            onChange={(e) => setActionValue(e.target.value)}
            maxLength={1000}
            placeholder={
              actionType === 'speak'
                ? 'e.g., Hey Papa! শুভ সকাল! আজ আপনার দিনটি সুন্দর হোক।'
                : actionType === 'open_url'
                  ? 'https://calendar.google.com'
                  : actionType === 'ai_brief'
                    ? 'Give me a morning briefing and check my reminders'
                    : 'Notification message'
            }
            className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={!name.trim() || !actionValue.trim() || saving}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Routine
          </button>
        </div>
      </form>

      {/* Preset Quick Templates */}
      {automations.length === 0 && (
        <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5">
          <p className="text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            Quick-start routine templates (click to save):
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() =>
                onAdd({
                  name: 'Morning Blessing',
                  triggerType: 'voice',
                  triggerValue: 'Good morning',
                  actionType: 'speak',
                  actionValue: 'Hey Papa! শুভ সকাল! আজকের দিনটা আপনার জন্য অনেক সুন্দর হোক।',
                  enabled: true,
                })
              }
              className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs hover:border-indigo-300 dark:hover:border-indigo-700 cursor-pointer"
            >
              + Morning Blessing (বাংলা)
            </button>
            <button
              onClick={() =>
                onAdd({
                  name: 'Daily AI Briefing',
                  triggerType: 'manual',
                  triggerValue: 'Run brief',
                  actionType: 'ai_brief',
                  actionValue: 'Give Papa a cheerful short briefing with top tech news today.',
                  enabled: true,
                })
              }
              className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs hover:border-indigo-300 dark:hover:border-indigo-700 cursor-pointer"
            >
              + Daily AI Briefing
            </button>
            <button
              onClick={() =>
                onAdd({
                  name: 'Water Break Alert',
                  triggerType: 'time',
                  triggerValue: '15:00',
                  actionType: 'notify',
                  actionValue: 'Hey Papa, please drink a glass of water!',
                  enabled: true,
                })
              }
              className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs hover:border-indigo-300 dark:hover:border-indigo-700 cursor-pointer"
            >
              + Water Break Alert
            </button>
          </div>
        </div>
      )}

      {/* List */}
      <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
        {automations.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#5C6275] dark:text-[#939AB3]">
            No smart automations created yet.
          </p>
        ) : (
          automations.map((auto) => (
            <div key={auto.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold text-[#141724] dark:text-[#F1F3F9]">
                  {auto.name}
                </p>
                <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] break-words">
                  {auto.triggerType}: {auto.triggerValue} · {auto.actionType}: {auto.actionValue}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => onToggle(auto)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    auto.enabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#5C6275]'
                  }`}
                >
                  {auto.enabled ? 'Active' : 'Paused'}
                </button>
                <button
                  onClick={() => onRunNow(auto)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Play className="h-3 w-3" /> Run
                </button>
                <button
                  onClick={() => onDelete(auto.id)}
                  aria-label="Delete automation"
                  className="p-2 rounded-lg text-[#5C6275] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
