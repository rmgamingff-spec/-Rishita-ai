import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Brain,
  Camera,
  CloudOff,
  FileText,
  Globe,
  Mic,
  MicOff,
  NotebookPen,
  Send,
  Workflow,
} from 'lucide-react';
import {
  RISHITA_BANNER_URL,
  type MemoryItem,
  type MoodState,
  type NavSection,
  type NoteItem,
  type ReminderItem,
  type UserProfile,
} from '../types';
import { AvatarImg } from './AvatarImg';
import { MoodBadge } from './MoodBadge';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeDashboardProps {
  profile: UserProfile;
  moodState: MoodState;
  offlineQueueCount: number;
  memories: MemoryItem[];
  notes: NoteItem[];
  reminders: ReminderItem[];
  automationCount: number;
  wakeWordActive: boolean;
  wakeWordStatus: 'off' | 'starting' | 'listening' | 'paused_for_voice' | 'paused_for_tts' | 'error';
  wakeWordError: string | null;
  wakeWordSupported: boolean;
  onToggleWakeWord: () => void;
  onTriggerSos: () => void;
  onNavigate: (section: NavSection) => void;
  onQuickAsk: (prompt: string, webSearch?: boolean) => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  profile,
  moodState,
  offlineQueueCount,
  memories,
  notes,
  reminders,
  automationCount,
  wakeWordActive,
  wakeWordStatus,
  wakeWordError,
  wakeWordSupported,
  onToggleWakeWord,
  onTriggerSos,
  onNavigate,
  onQuickAsk,
}) => {
  const [quickText, setQuickText] = useState('');
  const [bannerFailed, setBannerFailed] = useState(false);

  const owner = profile.ownerNickname || 'Papa';
  const activeReminders = reminders.filter((r) => !r.completed);
  const pinnedMemories = memories.filter((m) => m.pinned);

  const greetingByLang =
    profile.language === 'bn'
      ? `Hey ${owner}! আমি রিশিতা। আজ কী সাহায্য করব?`
      : profile.language === 'hi'
        ? `Hey ${owner}! मैं रिशिता हूँ। आज क्या मदद करूँ?`
        : `Hey ${owner}! How can I help you today?`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickText.trim()) return;
    onQuickAsk(quickText.trim());
    setQuickText('');
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Sanctuary Hero Card */}
      <section className="relative overflow-hidden rounded-3xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724]">
        <div className="relative min-h-[220px] sm:min-h-[240px] flex flex-col justify-between p-6 sm:p-8">
          {!bannerFailed ? (
            <img
              src={RISHITA_BANNER_URL}
              alt="Personal AI Workspace"
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="absolute inset-0 h-full w-full object-cover opacity-25 dark:opacity-20 pointer-events-none"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-white/85 to-white/60 dark:from-[#141724]/95 dark:via-[#141724]/88 dark:to-[#141724]/65 pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
            <div className="flex items-start sm:items-center gap-4">
              <AvatarImg size={72} className="ring-2 ring-indigo-200 dark:ring-indigo-800/70 shadow-sm" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
                    5-Year-Old Personal AI · Bengali · Hindi · English
                  </p>
                  <MoodBadge moodState={moodState} compact onClick={() => onNavigate('settings')} />
                </div>
                <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#141724] dark:text-[#F1F3F9] text-balance">
                  {greetingByLang}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                onClick={onToggleWakeWord}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  wakeWordActive
                    ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                    : 'border border-[#E4E6EE] dark:border-[#252A3D] bg-white/90 dark:bg-[#1A1E2E] text-[#141724] dark:text-[#F1F3F9] hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {wakeWordActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                {wakeWordStatus === 'listening'
                  ? 'Listening: Hey Rishita'
                  : wakeWordStatus === 'paused_for_voice'
                    ? 'Paused (Voice active)'
                    : wakeWordStatus === 'paused_for_tts'
                      ? 'Paused (Speaking)'
                      : wakeWordStatus === 'starting'
                        ? 'Starting Mic…'
                        : wakeWordSupported
                          ? 'Enable Hey Rishita'
                          : 'Test Mic / Voice'}
              </button>
              <button
                onClick={onTriggerSos}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/90 dark:bg-red-950/50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/80 whitespace-nowrap shrink-0 cursor-pointer"
                title="Open cancelable Emergency Safety Countdown"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                SOS
              </button>
              <PWAInstallButton />
            </div>
          </div>

          {offlineQueueCount > 0 && (
            <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 max-w-2xl rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/95 dark:bg-indigo-950/50 px-3.5 py-2 text-xs text-indigo-900 dark:text-indigo-200">
              <span className="inline-flex items-center gap-1.5">
                <CloudOff className="h-3.5 w-3.5" />
                {offlineQueueCount} offline action{offlineQueueCount > 1 ? 's' : ''} queued to sync when online.
              </span>
              <button
                onClick={() => onNavigate('devices')}
                className="font-semibold underline whitespace-nowrap cursor-pointer"
              >
                View Queue
              </button>
            </div>
          )}

          {wakeWordError && (
            <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 max-w-2xl rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/95 dark:bg-amber-950/60 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
              <span>{wakeWordError}</span>
              <button
                onClick={() => onNavigate('voice')}
                className="font-semibold underline whitespace-nowrap cursor-pointer"
              >
                Open Voice Diagnostics
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="relative z-10 mt-6 flex flex-col sm:flex-row gap-2.5 max-w-2xl">
            <input
              type="text"
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder={`Ask Rishita anything in বাংলা, हिन्दी, or English…`}
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white/95 dark:bg-[#0C0E16]/85 px-4 py-3 text-sm text-[#141724] dark:text-[#F1F3F9] placeholder:text-[#5C6275]/75 dark:placeholder:text-[#939AB3]/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              Ask
            </button>
          </form>
        </div>
      </section>

      {/* Summary Metrics Row (real Firestore counts) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          onClick={() => onNavigate('reminders')}
          className="text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[#5C6275] dark:text-[#939AB3]">
            <span className="text-xs font-medium">Active Reminders</span>
            <Bell className="h-4 w-4" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#141724] dark:text-[#F1F3F9]">
            {activeReminders.length}
          </p>
        </button>

        <button
          onClick={() => onNavigate('notes')}
          className="text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[#5C6275] dark:text-[#939AB3]">
            <span className="text-xs font-medium">Saved Notes</span>
            <NotebookPen className="h-4 w-4" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#141724] dark:text-[#F1F3F9]">
            {notes.length}
          </p>
        </button>

        <button
          onClick={() => onNavigate('memory')}
          className="text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[#5C6275] dark:text-[#939AB3]">
            <span className="text-xs font-medium">Personal Memories</span>
            <Brain className="h-4 w-4" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#141724] dark:text-[#F1F3F9]">
            {memories.length}
          </p>
        </button>

        <button
          onClick={() => onNavigate('automation')}
          className="text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[#5C6275] dark:text-[#939AB3]">
            <span className="text-xs font-medium">Smart Automations</span>
            <Workflow className="h-4 w-4" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#141724] dark:text-[#F1F3F9]">
            {automationCount}
          </p>
        </button>
      </section>

      {/* Quick Actions */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          onClick={() => onNavigate('voice')}
          className="group text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Mic className="h-5 w-5" />
          </div>
          <h3 className="mt-4 font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Voice Assistant
          </h3>
          <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
            Talk hands-free in Bengali, Hindi, or English with neural voice replies.
          </p>
        </button>

        <button
          onClick={() => onNavigate('camera')}
          className="group text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
            <Camera className="h-5 w-5" />
          </div>
          <h3 className="mt-4 font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            AI Camera & OCR
          </h3>
          <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
            Capture or upload images to extract text, translate, and understand scenes.
          </p>
        </button>

        <button
          onClick={() => onQuickAsk(`Give me a brief update of today's top news and weather hints for ${owner}.`, true)}
          className="group text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
            <Globe className="h-5 w-5" />
          </div>
          <h3 className="mt-4 font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Live Web Research
          </h3>
          <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
            Ask real-time questions backed by Google Search citations.
          </p>
        </button>

        <button
          onClick={() => onNavigate('documents')}
          className="group text-left rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <FileText className="h-5 w-5" />
          </div>
          <h3 className="mt-4 font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Document Studio
          </h3>
          <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
            Read files, draft letters, and export real PDF, Word, and Excel CSV files.
          </p>
        </button>
      </section>

      {/* Two-Column Summary: Reminders + Pinned Memories */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Upcoming Reminders
            </h2>
            <button
              onClick={() => onNavigate('reminders')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-4 divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
            {activeReminders.length === 0 ? (
              <p className="py-6 text-sm text-[#5C6275] dark:text-[#939AB3]">
                No upcoming reminders yet. Ask Rishita to remind you about anything!
              </p>
            ) : (
              activeReminders.slice(0, 5).map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#141724] dark:text-[#F1F3F9] truncate">
                      {r.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3] tabular-nums">
                      {r.dueAt ? new Date(r.dueAt).toLocaleString() : 'Anytime'} · {r.priority}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Important Personal Memories
            </h2>
            <button
              onClick={() => onNavigate('memory')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Manage <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-4 divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
            {(pinnedMemories.length > 0 ? pinnedMemories : memories).length === 0 ? (
              <p className="py-6 text-sm text-[#5C6275] dark:text-[#939AB3]">
                Save preferences, habits, or instructions here so Rishita remembers them in every chat.
              </p>
            ) : (
              (pinnedMemories.length > 0 ? pinnedMemories : memories).slice(0, 5).map((m) => (
                <div key={m.id} className="py-3">
                  <p className="text-sm text-[#141724] dark:text-[#F1F3F9] line-clamp-2">
                    {m.content}
                  </p>
                  <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3]">
                    {m.category} · {m.source}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
