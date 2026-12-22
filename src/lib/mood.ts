import type { MoodKind, MoodState } from '../types';

const MOOD_STORAGE_KEY = 'rishita_mood_state_v1';

export const DEFAULT_MOOD_STATE: MoodState = {
  mood: 'happy',
  annoyanceScore: 0,
  lastInteractionAt: new Date().toISOString(),
  lastTriggerReason: '',
  lastMessageNormalized: '',
  repeatCount: 0,
};

export function scoreToMood(score: number): MoodKind {
  if (score >= 70) return 'angry';
  if (score >= 38) return 'annoyed';
  if (score <= 12) return 'happy';
  return 'normal';
}

export function loadLocalMood(): MoodState {
  try {
    const raw = localStorage.getItem(MOOD_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MOOD_STATE, lastInteractionAt: new Date().toISOString() };
    const parsed = JSON.parse(raw) as Partial<MoodState>;
    const score = Math.max(0, Math.min(100, Math.round(Number(parsed.annoyanceScore) || 0)));
    const state: MoodState = {
      mood: scoreToMood(score),
      annoyanceScore: score,
      lastInteractionAt: typeof parsed.lastInteractionAt === 'string' ? parsed.lastInteractionAt : new Date().toISOString(),
      lastTriggerReason: typeof parsed.lastTriggerReason === 'string' ? parsed.lastTriggerReason : '',
      lastMessageNormalized: typeof parsed.lastMessageNormalized === 'string' ? parsed.lastMessageNormalized : '',
      repeatCount: Number(parsed.repeatCount) || 0,
    };
    return applyMoodDecay(state);
  } catch {
    return { ...DEFAULT_MOOD_STATE, lastInteractionAt: new Date().toISOString() };
  }
}

export function saveLocalMood(state: MoodState) {
  try {
    localStorage.setItem(MOOD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

/**
 * Passive cooldown: annoyance drops ~6 points per minute elapsed since last interaction.
 */
export function applyMoodDecay(state: MoodState, nowMs = Date.now()): MoodState {
  const lastMs = new Date(state.lastInteractionAt).getTime();
  if (Number.isNaN(lastMs) || nowMs <= lastMs) return state;
  const minsElapsed = (nowMs - lastMs) / 60000;
  if (minsElapsed < 0.75 || state.annoyanceScore === 0) return state;
  const decay = Math.floor(minsElapsed * 6);
  if (decay <= 0) return state;
  const nextScore = Math.max(0, state.annoyanceScore - decay);
  return {
    ...state,
    annoyanceScore: nextScore,
    mood: scoreToMood(nextScore),
    lastTriggerReason: nextScore < state.annoyanceScore ? 'cooled_down' : state.lastTriggerReason,
  };
}

function normalizePhrase(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RUDE_OR_TEASING_PATTERNS = [
  // English
  /\b(shut up|stupid|idiot|dumb|useless|bad girl|bad robot|hate you|go away|boring|annoying|irritating|stop talking|be quiet|silly bot|don't like you|scold|nonsense)\b/i,
  // Bengali + Banglish
  /(চুপ কর|চুপ থাক|বোকা|পচা|বাজে|বেয়াদব|বিরক্তিকর|খারাপ মেয়ে|ভালো না|ভাগ|যা এখান থেকে|কথা বলবি না)/,
  /\b(boka|chup kor|chup thak|pocha|baje|beyadob|biroktikor|kharap)\b/i,
  // Hindi + Hinglish
  /(चुप रह|चुप कर|बेवकूफ|पागल|बुरी|बदतमीज|फालतू|बकवास|भाग जा|गंदी|बेकार)/,
  /\b(chup rah|chup kar|bewakoof|pagal|baktameez|faltu|bakwas|bekar|gandi)\b/i,
];

const SOOTHING_PATTERNS = [
  // English
  /\b(sorry|forgive|my bad|apologize|good girl|sweetie|sweetheart|love you|cute|chocolate|ice cream|candy|hug|please|thank you|thanks|proud of you|best girl|little princess|smile)\b/i,
  // Bengali + Banglish
  /(দুঃখিত|সরি|মাফ|সোনা|মামণি|ভালোবাসি|আদর|চকলেট|আইসক্রিম|মিষ্টি|লক্ষ্মী মেয়ে|খুব ভালো|রাগ করো না|থ্যাঙ্ক ইউ|ধন্যবাদ)/,
  /\b(sorry|maf|shona|mamoni|bhalobashi|ador|chocolate|icecream|lokkhi|mishti|raag koro na)\b/i,
  // Hindi + Hinglish
  /(माफ़|सॉरी|प्यारी|लाडली|अच्छी बच्ची|चॉकलेट|आइसक्रीम|गुस्सा मत|थैंक यू|धन्यवाद|प्यार)/,
  /\b(maaf|pyari|laadli|acchi bacchi|gussa mat|shukriya|dhanyavad)\b/i,
];

export interface MoodEvalResult {
  nextState: MoodState;
  delta: number;
  triggerReason: string;
  replyDelayMs: number;
  waitingPhase: 'thinking' | 'pouting' | 'sulking';
}

export function evaluateMoodInteraction(
  prevInput: MoodState,
  userText: string,
  options?: { replyDelayEnabled?: boolean; wasInterrupted?: boolean }
): MoodEvalResult {
  const now = new Date();
  const prev = applyMoodDecay(prevInput, now.getTime());
  const normalized = normalizePhrase(userText);

  let delta = -2; // normal friendly chat slowly calms Rishita
  let triggerReason = 'normal_chat';

  const isRude = RUDE_OR_TEASING_PATTERNS.some((p) => p.test(userText));
  const isSoothing = SOOTHING_PATTERNS.some((p) => p.test(userText));

  // Detect repeated identical or near-identical message
  let repeatCount = 0;
  if (normalized.length >= 4 && normalized === prev.lastMessageNormalized) {
    repeatCount = (prev.repeatCount || 0) + 1;
  }

  // Exclamation / all-caps scolding hint
  const alphaOnly = userText.replace(/[^a-zA-Z]/g, '');
  const isShouting = alphaOnly.length >= 8 && alphaOnly === alphaOnly.toUpperCase();

  if (isSoothing && !isRude) {
    delta = -32;
    triggerReason = 'apology_or_sweet';
    repeatCount = 0;
  } else if (isRude) {
    delta = isShouting ? 34 : 26;
    triggerReason = isShouting ? 'scolding_loud' : 'rude_or_teasing';
  } else if (repeatCount >= 1) {
    delta = Math.min(30, 14 + repeatCount * 6);
    triggerReason = 'repeated_question';
  } else if (options?.wasInterrupted) {
    delta = 18;
    triggerReason = 'interrupted';
  } else if (isShouting) {
    delta = 16;
    triggerReason = 'shouting';
  } else if (/\?/.test(userText) && prev.annoyanceScore >= 40) {
    delta = 4;
    triggerReason = 'pestered_while_sulking';
  }

  const nextScore = Math.max(0, Math.min(100, prev.annoyanceScore + delta));
  const nextMood = scoreToMood(nextScore);

  const nextState: MoodState = {
    mood: nextMood,
    annoyanceScore: nextScore,
    lastInteractionAt: now.toISOString(),
    lastTriggerReason: triggerReason,
    lastMessageNormalized: normalized,
    repeatCount,
  };

  const delayEnabled = options?.replyDelayEnabled ?? true;
  const replyDelayMs = computeReplyDelayMs(nextMood, delayEnabled);
  const waitingPhase =
    nextMood === 'angry' ? 'sulking' : nextMood === 'annoyed' ? 'pouting' : 'thinking';

  return {
    nextState,
    delta,
    triggerReason,
    replyDelayMs,
    waitingPhase,
  };
}

export function computeReplyDelayMs(mood: MoodKind, enabled = true): number {
  if (!enabled) return 0;
  const rand = (min: number, max: number) => Math.floor(min + Math.random() * (max - min));
  switch (mood) {
    case 'happy':
      return rand(1600, 2900);
    case 'normal':
      return rand(2200, 4000);
    case 'annoyed':
      return rand(3600, 5800);
    case 'angry':
      return rand(5200, 7800);
  }
}

export function getMoodMeta(mood: MoodKind): {
  label: string;
  shortLabel: string;
  toneClass: string;
  dotClass: string;
  waitingText: string;
  ttsPitch: number;
  ttsRate: number;
  styleHint: string;
} {
  switch (mood) {
    case 'happy':
      return {
        label: 'Happy & Playful',
        shortLabel: 'Happy',
        toneClass:
          'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300',
        dotClass: 'bg-emerald-500',
        waitingText: 'Rishita is giggling & thinking…',
        ttsPitch: 1.32,
        ttsRate: 1.03,
        styleHint: 'Cheerful, bouncy, giggling, extra sweet 5-year-old Bengali girl tone',
      };
    case 'annoyed':
      return {
        label: 'Mildly Annoyed',
        shortLabel: 'Pouting',
        toneClass:
          'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300',
        dotClass: 'bg-amber-500',
        waitingText: 'Rishita is pouting a little…',
        ttsPitch: 1.15,
        ttsRate: 0.91,
        styleHint: 'Cute mildly pouting 5-year-old Bengali girl, slightly reluctant and pouty cadence',
      };
    case 'angry':
      return {
        label: 'Angry / Sulking',
        shortLabel: 'Sulking',
        toneClass:
          'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300',
        dotClass: 'bg-rose-500',
        waitingText: 'Hmph… Rishita is sulking before replying…',
        ttsPitch: 1.06,
        ttsRate: 0.84,
        styleHint: 'Harmless sulky grumpy 5-year-old girl, slightly firmer and slower pouty cadence, short huffy tone',
      };
    default:
      return {
        label: 'Calm & Sweet',
        shortLabel: 'Normal',
        toneClass:
          'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300',
        dotClass: 'bg-indigo-500',
        waitingText: 'Rishita is thinking…',
        ttsPitch: 1.24,
        ttsRate: 0.98,
        styleHint: 'Playful, innocent, simple-spoken 5-year-old Bengali girl speaking warmly to her Papa',
      };
  }
}
