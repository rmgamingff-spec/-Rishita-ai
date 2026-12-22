import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Laptop,
  LogOut,
  Moon,
  RotateCcw,
  Shield,
  Sun,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  DEFAULT_VOICE_STYLE,
  type AuthorizedDevice,
  type EmergencyEvent,
  type LanguageCode,
  type MoodState,
  type TtsEngine,
  type UserProfile,
  type VoiceName,
} from '../types';
import { getMoodMeta } from '../lib/mood';
import { AvatarImg } from './AvatarImg';
import { MoodBadge } from './MoodBadge';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  profile: UserProfile;
  moodState: MoodState;
  emergencyEvents: EmergencyEvent[];
  devices: AuthorizedDevice[];
  currentDeviceId: string;
  onSaveProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onResetMood: () => Promise<void>;
  onTestEmergency: (draft: {
    contactName: string;
    contactPhone: string;
    countdownSec: number;
    includeLocation: boolean;
    autoSms: boolean;
  }) => void;
  onDeleteEmergencyEvent: (id: string) => Promise<void>;
  onTestVoice: (profile: UserProfile) => void;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  moodState,
  emergencyEvents,
  devices,
  currentDeviceId,
  onSaveProfile,
  onResetMood,
  onTestEmergency,
  onDeleteEmergencyEvent,
  onTestVoice,
  onRevokeDevice,
  onSignOut,
}) => {
  const [ownerNickname, setOwnerNickname] = useState(profile.ownerNickname || 'Papa');
  const [language, setLanguage] = useState<LanguageCode>(profile.language || 'auto');
  const [voiceName, setVoiceName] = useState<VoiceName>(profile.voiceName || 'Kore');
  const [voiceStyle, setVoiceStyle] = useState(profile.voiceStyle || DEFAULT_VOICE_STYLE);
  const [useVoiceDesign, setUseVoiceDesign] = useState(Boolean(profile.useVoiceDesign));
  const [ttsEngine, setTtsEngine] = useState<TtsEngine>(profile.ttsEngine || 'gemini');
  const [autoSpeak, setAutoSpeak] = useState(profile.autoSpeak);
  const [replyDelayEnabled, setReplyDelayEnabled] = useState(profile.replyDelayEnabled ?? true);
  const [requireActionConfirmation, setRequireActionConfirmation] = useState(
    profile.requireActionConfirmation
  );
  const [customInstructions, setCustomInstructions] = useState(profile.customInstructions || '');
  const [emergencyContactName, setEmergencyContactName] = useState(profile.emergencyContactName || '');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(profile.emergencyContactPhone || '');
  const [emergencyCountdownSec, setEmergencyCountdownSec] = useState(profile.emergencyCountdownSec ?? 7);
  const [emergencyIncludeLocation, setEmergencyIncludeLocation] = useState(profile.emergencyIncludeLocation ?? true);
  const [emergencyAutoSms, setEmergencyAutoSms] = useState(profile.emergencyAutoSms ?? true);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setOwnerNickname(profile.ownerNickname || 'Papa');
    setLanguage(profile.language || 'auto');
    setVoiceName(profile.voiceName || 'Kore');
    setVoiceStyle(profile.voiceStyle || DEFAULT_VOICE_STYLE);
    setUseVoiceDesign(Boolean(profile.useVoiceDesign));
    setTtsEngine(profile.ttsEngine || 'gemini');
    setAutoSpeak(profile.autoSpeak);
    setReplyDelayEnabled(profile.replyDelayEnabled ?? true);
    setRequireActionConfirmation(profile.requireActionConfirmation);
    setCustomInstructions(profile.customInstructions || '');
    setEmergencyContactName(profile.emergencyContactName || '');
    setEmergencyContactPhone(profile.emergencyContactPhone || '');
    setEmergencyCountdownSec(profile.emergencyCountdownSec ?? 7);
    setEmergencyIncludeLocation(profile.emergencyIncludeLocation ?? true);
    setEmergencyAutoSms(profile.emergencyAutoSms ?? true);
  }, [profile]);

  const handleSave = async () => {
    await onSaveProfile({
      ownerNickname: ownerNickname.trim() || 'Papa',
      language,
      voiceName,
      voiceStyle: voiceStyle.trim(),
      useVoiceDesign,
      ttsEngine,
      autoSpeak,
      replyDelayEnabled,
      requireActionConfirmation,
      customInstructions: customInstructions.trim(),
      emergencyContactName: emergencyContactName.trim(),
      emergencyContactPhone: emergencyContactPhone.trim(),
      emergencyCountdownSec,
      emergencyIncludeLocation,
      emergencyAutoSms,
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  const moodMeta = getMoodMeta(moodState.mood);

  return (
    <div className="max-w-3xl space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          Settings, Voice Lab & Profile
        </h1>
        <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
          Customize Rishita’s personality, child-like Bengali female voice, security gates, and connected personal devices.
        </p>
      </div>

      {/* Profile Header */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <AvatarImg size={56} />
          <div>
            <p className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              {profile.displayName || profile.ownerNickname || 'Papa'}
            </p>
            <p className="text-xs text-[#5C6275] dark:text-[#939AB3]">
              {profile.email || 'Private Google Account'} · Owner
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onSaveProfile({ theme: profile.theme === 'dark' ? 'light' : 'dark' })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3.5 py-2 text-xs font-medium cursor-pointer"
          >
            {profile.theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {profile.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>
          <button
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900/60 px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </section>

      {/* Personality & Voice Settings */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
          Personality & Voice Settings
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>How Rishita addresses you</span>
            <input
              type="text"
              value={ownerNickname}
              onChange={(e) => setOwnerNickname(e.target.value)}
              maxLength={40}
              className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>Default Language</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
            >
              <option value="auto">Auto-detect (বাংলা / हिन्दी / English)</option>
              <option value="bn">Bengali (বাংলা)</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="en">English</option>
            </select>
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>Voice Engine</span>
            <select
              value={ttsEngine}
              onChange={(e) => setTtsEngine(e.target.value as TtsEngine)}
              className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
            >
              <option value="gemini">Gemini Neural Voice (Recommended)</option>
              <option value="browser">Device Browser Speech (Offline fallback)</option>
            </select>
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>Neural Voice Persona</span>
            <select
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value as VoiceName)}
              className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
            >
              <option value="Kore">Kore — Sweet, gentle female</option>
              <option value="Zephyr">Zephyr — Bright, cheerful</option>
              <option value="Puck">Puck — Playful, lively</option>
              <option value="Charon">Charon — Calm</option>
              <option value="Fenrir">Fenrir — Warm deep</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
          <span>Voice Style Prompt (for child-like Bengali female voice)</span>
          <input
            type="text"
            value={voiceStyle}
            onChange={(e) => setVoiceStyle(e.target.value)}
            maxLength={400}
            className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
          />
        </label>

        <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
          <span>Permanent Personal Instructions for Rishita</span>
          <textarea
            rows={3}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            maxLength={2000}
            placeholder="e.g., Always keep replies short when I use voice, prefer Bengali greetings…"
            className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] p-3.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
          />
        </label>

        <div className="space-y-2.5">
          <label className="flex items-center gap-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer">
            <input
              type="checkbox"
              checked={autoSpeak}
              onChange={(e) => setAutoSpeak(e.target.checked)}
              className="accent-indigo-600 h-4 w-4"
            />
            Automatically speak replies aloud in Chat
          </label>
          <label className="flex items-center gap-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer">
            <input
              type="checkbox"
              checked={useVoiceDesign}
              onChange={(e) => setUseVoiceDesign(e.target.checked)}
              className="accent-indigo-600 h-4 w-4"
            />
            Use expressive Voice Design model (gemini-3.8-flash-tts)
          </label>
          <label className="flex items-center gap-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer">
            <input
              type="checkbox"
              checked={replyDelayEnabled}
              onChange={(e) => setReplyDelayEnabled(e.target.checked)}
              className="accent-indigo-600 h-4 w-4"
            />
            Realistic 5-year-old delayed replies (2–6s, longer when sulking)
          </label>
          <label className="flex items-center gap-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer">
            <input
              type="checkbox"
              checked={requireActionConfirmation}
              onChange={(e) => setRequireActionConfirmation(e.target.checked)}
              className="accent-indigo-600 h-4 w-4"
            />
            Require confirmation before sensitive device actions (recommended)
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer"
          >
            {savedToast ? <Check className="h-4 w-4" /> : null}
            {savedToast ? 'Saved!' : 'Save Preferences'}
          </button>
          <button
            onClick={() =>
              onTestVoice({
                ...profile,
                ownerNickname,
                language,
                voiceName,
                voiceStyle,
                useVoiceDesign,
                ttsEngine,
              })
            }
            className="inline-flex items-center gap-2 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Volume2 className="h-4 w-4" /> Test Voice
          </button>
        </div>
      </section>

      {/* Mood State Machine Controls */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              5-Year-Old Mood State Machine
            </h2>
            <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3]">
              Harmless playful sulking escalates on teasing or repeated questions and calms down over time or on apologies.
            </p>
          </div>
          <MoodBadge moodState={moodState} />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#5C6275] dark:text-[#939AB3]">
            <span>Annoyance Score</span>
            <span className="font-mono-tabular font-semibold text-[#141724] dark:text-[#F1F3F9]">
              {moodState.annoyanceScore} / 100
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F3F9] dark:bg-[#0C0E16]">
            <div
              style={{ width: `${Math.min(100, Math.max(0, moodState.annoyanceScore))}%` }}
              className={`h-full transition-all duration-300 ${moodMeta.dotClass}`}
            />
          </div>
          <p className="text-[11px] text-[#5C6275] dark:text-[#939AB3]">
            {moodState.lastTriggerReason ? `Last trigger: ${moodState.lastTriggerReason.replace(/_/g, ' ')} · ` : ''}
            Updated: {new Date(moodState.lastInteractionAt).toLocaleTimeString()}
          </p>
        </div>

        <button
          onClick={onResetMood}
          className="inline-flex items-center gap-2 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-4 py-2 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Calm Down & Reset Mood to Happy
        </button>
      </section>

      {/* Emergency Auto-Call & Safety Settings */}
      <section className="rounded-2xl border border-red-200/80 dark:border-red-900/50 bg-white dark:bg-[#141724] p-6 space-y-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Emergency Auto-Call & Safety Flow
            </h2>
            <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3]">
              Detects Bengali, Hindi, and English distress phrases (or repeated cries for help), opens a cancelable countdown, then dials your primary contact and prepares a GPS SMS link.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>Primary Emergency Contact Name</span>
            <input
              type="text"
              value={emergencyContactName}
              onChange={(e) => setEmergencyContactName(e.target.value)}
              placeholder="e.g., Maa / Home / Brother"
              maxLength={80}
              className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
            />
          </label>
          <label className="block space-y-1.5 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>Primary Emergency Phone Number</span>
            <input
              type="tel"
              value={emergencyContactPhone}
              onChange={(e) => setEmergencyContactPhone(e.target.value)}
              placeholder="+91 98XXXXXXXX"
              maxLength={32}
              className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9]"
            />
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
            <span>Cancelable Countdown Duration</span>
            <span className="font-mono-tabular text-[#141724] dark:text-[#F1F3F9]">
              {emergencyCountdownSec} seconds
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={10}
            value={emergencyCountdownSec}
            onChange={(e) => setEmergencyCountdownSec(Number(e.target.value))}
            className="w-full accent-red-600"
          />
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer">
            <input
              type="checkbox"
              checked={emergencyIncludeLocation}
              onChange={(e) => setEmergencyIncludeLocation(e.target.checked)}
              className="accent-red-600 h-4 w-4"
            />
            Attach last known GPS location to emergency SMS
          </label>
          <label className="flex items-center gap-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer">
            <input
              type="checkbox"
              checked={emergencyAutoSms}
              onChange={(e) => setEmergencyAutoSms(e.target.checked)}
              className="accent-red-600 h-4 w-4"
            />
            Prepare SMS alert alongside emergency call
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
          >
            Save Safety Contact
          </button>
          <button
            onClick={() =>
              onTestEmergency({
                contactName: emergencyContactName.trim() || 'Test Contact',
                contactPhone: emergencyContactPhone.trim() || '+91 0000000000',
                countdownSec: emergencyCountdownSec,
                includeLocation: emergencyIncludeLocation,
                autoSms: emergencyAutoSms,
              })
            }
            className="rounded-xl border border-red-200 dark:border-red-900 px-4 py-2 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            Test Emergency Countdown (Dry Run)
          </button>
        </div>

        {emergencyEvents.length > 0 && (
          <div className="pt-2 border-t border-[#E4E6EE] dark:border-[#252A3D] space-y-2">
            <p className="text-xs font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Recent Safety Events ({emergencyEvents.length})
            </p>
            <div className="divide-y divide-[#E4E6EE] dark:divide-[#252A3D] max-h-48 overflow-y-auto">
              {emergencyEvents.slice(0, 8).map((ev) => (
                <div key={ev.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#141724] dark:text-[#F1F3F9] truncate">
                      [{ev.status.toUpperCase()}] “{ev.triggerPhrase}”
                    </p>
                    <p className="text-[#5C6275] dark:text-[#939AB3] tabular-nums">
                      {ev.contactName || 'Unset'} {ev.contactPhone ? `· ${ev.contactPhone}` : ''}
                      {typeof ev.lat === 'number' && typeof ev.lng === 'number'
                        ? ` · GPS ${ev.lat.toFixed(3)},${ev.lng.toFixed(3)}`
                        : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => onDeleteEmergencyEvent(ev.id)}
                    aria-label="Delete safety event"
                    className="p-1.5 text-[#5C6275] hover:text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Install on Android PWA */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-3">
        <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
          Multi-Device & Android Installation
        </h2>
        <p className="text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
          Install RISHITA AI directly to your Android home screen as a standalone app. Your memories, notes, chats, reminders, and automations sync automatically when signed into your Google account.
        </p>
        <PWAInstallButton />
      </section>

      {/* Authorized Devices */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Authorized Personal Devices
          </h2>
        </div>
        <div className="divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
          {devices.length === 0 ? (
            <p className="py-4 text-xs text-[#5C6275] dark:text-[#939AB3]">
              This device will appear here once registered.
            </p>
          ) : (
            devices.map((d) => (
              <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Laptop className="h-4 w-4 text-[#5C6275] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#141724] dark:text-[#F1F3F9] truncate">
                      {d.label} {d.id === currentDeviceId ? '(This device)' : ''}
                    </p>
                    <p className="text-xs text-[#5C6275] dark:text-[#939AB3]">
                      {d.platform} · {d.revoked ? 'Revoked' : 'Authorized'}
                    </p>
                  </div>
                </div>
                {d.id !== currentDeviceId && (
                  <button
                    onClick={() => onRevokeDevice(d.id)}
                    aria-label="Remove device"
                    className="p-2 rounded-lg text-[#5C6275] hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
