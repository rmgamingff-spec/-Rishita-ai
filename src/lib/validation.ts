import type { LanguageCode, TtsEngine, VoiceName } from '../types';

export const LIMITS = {
  ownerNickname: 40,
  email: 180,
  displayName: 120,
  voiceStyle: 400,
  customInstructions: 2000,
  deviceLabel: 120,
  devicePlatform: 60,
  userAgent: 300,
  memoryContent: 1500,
  convTitle: 140,
  messageText: 12000,
  noteTitle: 160,
  noteContent: 15000,
  noteCategory: 50,
  reminderTitle: 200,
  dueAt: 64,
  automationName: 120,
  triggerValue: 200,
  actionValue: 1000,
  docTitle: 180,
  docContent: 40000,
  emergencyContactName: 80,
  emergencyContactPhone: 32,
  emergencyTriggerPhrase: 240,
} as const;

export function clampStr(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

export function clampInt(val: number | undefined | null, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function detectLanguageFromText(text: string, fallback: LanguageCode = 'auto'): 'bn' | 'hi' | 'en' {
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (fallback === 'bn' || fallback === 'hi' || fallback === 'en') return fallback;
  return 'en';
}

export function toBcp47(lang: 'bn' | 'hi' | 'en'): string {
  if (lang === 'bn') return 'bn-IN';
  if (lang === 'hi') return 'hi-IN';
  return 'en-IN';
}

export function validateProfileFields(input: {
  ownerNickname: string;
  voiceStyle?: string;
  customInstructions?: string;
  voiceName: VoiceName;
  ttsEngine: TtsEngine;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyCountdownSec?: number;
  annoyanceScore?: number;
}) {
  const nick = clampStr(input.ownerNickname, LIMITS.ownerNickname) || 'Papa';
  return {
    ownerNickname: nick,
    voiceStyle: clampStr(input.voiceStyle, LIMITS.voiceStyle),
    customInstructions: clampStr(input.customInstructions, LIMITS.customInstructions),
    voiceName: input.voiceName,
    ttsEngine: input.ttsEngine,
    emergencyContactName: clampStr(input.emergencyContactName, LIMITS.emergencyContactName),
    emergencyContactPhone: clampStr(
      (input.emergencyContactPhone || '').replace(/[^\d+\-\s()]/g, ''),
      LIMITS.emergencyContactPhone
    ),
    emergencyCountdownSec: clampInt(input.emergencyCountdownSec, 5, 10, 7),
    annoyanceScore: clampInt(input.annoyanceScore, 0, 100, 0),
  };
}
