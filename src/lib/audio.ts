import type { LanguageCode, MoodKind, TtsEngine, VoiceName } from '../types';
import { getMoodMeta } from './mood';
import { detectLanguageFromText, toBcp47 } from './validation';

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

export function stopSpeaking() {
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function playChime(type: 'wake' | 'done' | 'alarm' = 'wake') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes =
      type === 'alarm'
        ? [880, 1046, 880, 1046]
        : type === 'done'
          ? [523.25, 659.25, 783.99]
          : [659.25, 987.77];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.2);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // AudioContext may be blocked prior to gesture
  }
}

export function speakWithBrowser(
  text: string,
  language: LanguageCode = 'auto',
  onEnd?: () => void,
  mood: MoodKind = 'normal'
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#]+/g, '').trim();
    const utter = new SpeechSynthesisUtterance(clean);
    const detected = detectLanguageFromText(clean, language);
    const targetLang = toBcp47(detected);
    const meta = getMoodMeta(mood);
    utter.lang = targetLang;
    // Dynamic 5-year-old pitch and mood-modulated cadence
    utter.pitch = meta.ttsPitch;
    utter.rate = meta.ttsRate;

    const voices = window.speechSynthesis.getVoices();
    const matchingVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith(detected) && /female|google|bn|heera|kalpana/i.test(v.name)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(detected));
    if (matchingVoice) {
      utter.voice = matchingVoice;
    }

    utter.onend = () => {
      onEnd?.();
      resolve();
    };
    utter.onerror = () => {
      onEnd?.();
      resolve();
    };
    window.speechSynthesis.speak(utter);
  });
}

export async function speakText(options: {
  text: string;
  language: LanguageCode;
  voiceName: VoiceName;
  voiceStyle?: string;
  useVoiceDesign?: boolean;
  ttsEngine: TtsEngine;
  mood?: MoodKind;
  onStart?: () => void;
  onEnd?: () => void;
  onFallbackNotice?: (msg: string) => void;
}): Promise<{ usedEngine: 'gemini' | 'browser' }> {
  stopSpeaking();
  const clean = options.text.replace(/[*_`#]+/g, '').trim();
  if (!clean) {
    options.onEnd?.();
    return { usedEngine: 'browser' };
  }

  const mood: MoodKind = options.mood || 'normal';
  options.onStart?.();

  if (options.ttsEngine === 'gemini' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const detected = detectLanguageFromText(clean, options.language);
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean.slice(0, 1200),
          language: toBcp47(detected),
          voice: options.voiceName,
          style: options.voiceStyle,
          useVoiceDesign: options.useVoiceDesign,
          mood,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `TTS HTTP ${res.status}`);
      }

      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!data.audioBase64) throw new Error('Empty audio payload');

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      activeObjectUrl = url;

      const audio = new Audio(url);
      activeAudioEl = audio;

      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('Audio playback failed'));
        audio.play().catch(reject);
      });

      stopSpeaking();
      options.onEnd?.();
      return { usedEngine: 'gemini' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini TTS unavailable';
      options.onFallbackNotice?.(`Switched to device voice (${msg}).`);
    }
  }

  await speakWithBrowser(clean, options.language, options.onEnd, mood);
  return { usedEngine: 'browser' };
}

export function isWakeWordMatch(transcript: string): boolean {
  const lower = transcript.toLowerCase().trim();
  const triggers = [
    'hey rishita',
    'hi rishita',
    'ok rishita',
    'hello rishita',
    'rishita',
    'risita',
    'হে রিশিতা',
    'রিশিতা',
    'हे रिशिता',
    'रिशिता',
  ];
  return triggers.some((t) => lower.includes(t));
}

export function extractCommandAfterWakeWord(transcript: string): string {
  const patterns = [
    /(?:hey|hi|ok|hello)?\s*(?:rishita|risita)[,!\s]*/i,
    /(?:হে)?\s*রিশিতা[,!\s]*/,
    /(?:हे)?\s*रिशिता[,!\s]*/,
  ];
  let out = transcript;
  for (const p of patterns) {
    if (p.test(out)) {
      out = out.replace(p, '').trim();
      break;
    }
  }
  return out.trim();
}
