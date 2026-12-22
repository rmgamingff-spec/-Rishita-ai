export type MicErrorCode =
  | 'ok'
  | 'insecure_context'
  | 'unsupported'
  | 'permission_denied'
  | 'no_device'
  | 'device_busy'
  | 'network'
  | 'timeout'
  | 'no_speech'
  | 'aborted'
  | 'iframe_blocked'
  | 'unknown';

export interface MicLogEntry {
  id: string;
  ts: string;
  code: string;
  level: 'info' | 'warn' | 'error' | 'ok';
  message: string;
}

export interface MicDiagnosticResult {
  ok: boolean;
  code: MicErrorCode;
  message: string;
  secureContext: boolean;
  inIframe: boolean;
  hasMediaDevices: boolean;
  hasGetUserMedia: boolean;
  hasMediaRecorder: boolean;
  hasSpeechRecognition: boolean;
  permissionState: PermissionState | 'unsupported' | 'unknown';
  preferredMimeType: string;
  deviceCount: number | null;
  peakLevel: number | null;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onstart: (() => void) | null;
  onresult: ((ev: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((ev: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getSupportedAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/wav',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported query
    }
  }
  return '';
}

export function normalizeAudioMimeType(mime: string | undefined | null): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (!base) return 'audio/webm';
  if (base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  return base;
}

export function makeMicLog(
  level: MicLogEntry['level'],
  code: string,
  message: string
): MicLogEntry {
  const now = new Date();
  const ts = now.toTimeString().slice(0, 8);
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ts,
    code,
    level,
    message,
  };
}

export function classifyMicError(err: unknown): { code: MicErrorCode; message: string } {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      code: 'insecure_context',
      message: 'Microphone requires HTTPS (or localhost). Open this app over a secure HTTPS URL.',
    };
  }

  const inIframe = isInsideIframe();

  if (typeof err === 'string') {
    const lower = err.toLowerCase();
    if (lower === 'not-allowed' || lower === 'service-not-allowed') {
      return {
        code: inIframe ? 'iframe_blocked' : 'permission_denied',
        message: inIframe
          ? 'SpeechRecognition is blocked inside this embedded preview iframe. Use the Gemini Mic recorder or open the app in a standalone browser tab.'
          : 'Microphone or SpeechRecognition permission was denied. Allow microphone access in browser settings.',
      };
    }
    if (lower === 'audio-capture') {
      return {
        code: 'no_device',
        message: 'No working microphone was detected. Connect a mic or check device audio settings.',
      };
    }
    if (lower === 'no-speech') {
      return {
        code: 'no_speech',
        message: 'No speech detected before timeout. Speak closer to the microphone and try again.',
      };
    }
    if (lower === 'network') {
      return {
        code: 'network',
        message: 'Browser speech service hit a network error. Falling back to Gemini audio recorder.',
      };
    }
    if (lower === 'aborted') {
      return {
        code: 'aborted',
        message: 'Speech listening was stopped.',
      };
    }
  }

  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const rawMsg = err instanceof Error ? err.message : String(err || '');

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: inIframe ? 'iframe_blocked' : 'permission_denied',
      message: inIframe
        ? 'Microphone permission was blocked inside this iframe preview or denied by the browser. Open in a full tab or click Allow on the mic prompt.'
        : 'Microphone permission was denied. Click the lock/site-info icon in your browser address bar to allow Microphone.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'no_device',
      message: 'No microphone hardware found on this device.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'device_busy',
      message: 'Microphone is busy or used by another app/tab. Close other voice apps and retry.',
    };
  }
  if (name === 'SecurityError') {
    return {
      code: inIframe ? 'iframe_blocked' : 'insecure_context',
      message: inIframe
        ? 'Embedded iframe permissions policy blocked microphone access. Open the app directly in Chrome or Safari.'
        : 'Browser blocked microphone due to insecure context (HTTPS required).',
    };
  }
  if (name === 'AbortError') {
    return {
      code: 'aborted',
      message: 'Microphone capture was interrupted.',
    };
  }
  if (/timeout/i.test(rawMsg)) {
    return {
      code: 'timeout',
      message: 'Microphone request timed out. Make sure no prompt is waiting behind another window.',
    };
  }

  return {
    code: 'unknown',
    message: rawMsg || 'Could not access microphone.',
  };
}

export async function queryMicPermissionState(): Promise<PermissionState | 'unsupported' | 'unknown'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unsupported';
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export function stopMediaStream(stream: MediaStream | null | undefined) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore track stop error
      }
    });
  } catch {
    // ignore stream error
  }
}

export async function requestMicrophoneStream(timeoutMs = 12000): Promise<MediaStream> {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    const err = new Error('Insecure context: HTTPS is required for microphone access.');
    err.name = 'SecurityError';
    throw err;
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    const err = new Error('navigator.mediaDevices.getUserMedia is not available in this browser.');
    err.name = 'NotSupportedError';
    throw err;
  }

  let timer: number | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        reject(new Error('Microphone permission request timeout.'));
      }, timeoutMs);
    });

    const stream = await Promise.race([
      navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      }),
      timeoutPromise,
    ]);
    return stream;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export async function runMicDiagnostics(options?: {
  requestAccess?: boolean;
  sampleMs?: number;
}): Promise<MicDiagnosticResult> {
  const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;
  const inIframe = isInsideIframe();
  const hasMediaDevices = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices);
  const hasGetUserMedia =
    hasMediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
  const hasSpeechRecognition = Boolean(getSpeechRecognitionCtor());
  const preferredMimeType = getSupportedAudioMimeType();
  const permissionState = await queryMicPermissionState();

  let deviceCount: number | null = null;
  if (hasMediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      deviceCount = devices.filter((d) => d.kind === 'audioinput').length;
    } catch {
      deviceCount = null;
    }
  }

  if (!secureContext) {
    return {
      ok: false,
      code: 'insecure_context',
      message: 'Insecure context: microphone access requires HTTPS or localhost.',
      secureContext,
      inIframe,
      hasMediaDevices,
      hasGetUserMedia,
      hasMediaRecorder,
      hasSpeechRecognition,
      permissionState,
      preferredMimeType,
      deviceCount,
      peakLevel: null,
    };
  }

  if (!hasGetUserMedia) {
    return {
      ok: false,
      code: 'unsupported',
      message: 'This browser does not expose navigator.mediaDevices.getUserMedia.',
      secureContext,
      inIframe,
      hasMediaDevices,
      hasGetUserMedia,
      hasMediaRecorder,
      hasSpeechRecognition,
      permissionState,
      preferredMimeType,
      deviceCount,
      peakLevel: null,
    };
  }

  if (!options?.requestAccess) {
    if (permissionState === 'denied') {
      return {
        ok: false,
        code: inIframe ? 'iframe_blocked' : 'permission_denied',
        message: inIframe
          ? 'Microphone permission is blocked in this embedded preview.'
          : 'Microphone permission is currently denied in browser settings.',
        secureContext,
        inIframe,
        hasMediaDevices,
        hasGetUserMedia,
        hasMediaRecorder,
        hasSpeechRecognition,
        permissionState,
        preferredMimeType,
        deviceCount,
        peakLevel: null,
      };
    }
    return {
      ok: true,
      code: 'ok',
      message: hasSpeechRecognition
        ? 'Mic APIs ready (SpeechRecognition + Gemini Transcribe fallback available).'
        : 'getUserMedia ready. SpeechRecognition unavailable here—using Gemini Transcribe recorder.',
      secureContext,
      inIframe,
      hasMediaDevices,
      hasGetUserMedia,
      hasMediaRecorder,
      hasSpeechRecognition,
      permissionState,
      preferredMimeType,
      deviceCount,
      peakLevel: null,
    };
  }

  // Active live microphone test + RMS peak sampling
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  try {
    stream = await requestMicrophoneStream(12000);
    const tracks = stream.getAudioTracks();
    if (tracks.length === 0) {
      return {
        ok: false,
        code: 'no_device',
        message: 'Stream opened, but no active audio input track was returned.',
        secureContext,
        inIframe,
        hasMediaDevices,
        hasGetUserMedia,
        hasMediaRecorder,
        hasSpeechRecognition,
        permissionState: 'granted',
        preferredMimeType,
        deviceCount,
        peakLevel: 0,
      };
    }

    const updatedDevices = await navigator.mediaDevices
      .enumerateDevices()
      .then((list) => list.filter((d) => d.kind === 'audioinput').length)
      .catch(() => deviceCount);

    let peakLevel = 0;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const sampleMs = options.sampleMs ?? 900;
      const start = performance.now();
      while (performance.now() - start < sampleMs) {
        analyser.getByteTimeDomainData(buf);
        let maxDev = 0;
        for (let i = 0; i < buf.length; i++) {
          const dev = Math.abs(buf[i] - 128) / 128;
          if (dev > maxDev) maxDev = dev;
        }
        if (maxDev > peakLevel) peakLevel = maxDev;
        await new Promise((r) => window.setTimeout(r, 45));
      }
    }

    const pct = Math.round(peakLevel * 100);
    const trackLabel = tracks[0].label || 'Default microphone';
    return {
      ok: true,
      code: 'ok',
      message:
        pct > 1
          ? `Mic live! "${trackLabel}" detected audio signal (peak ${pct}%).`
          : `Mic opened ("${trackLabel}"), but signal was very quiet (peak ${pct}%). Check mute switch or speak closer.`,
      secureContext,
      inIframe,
      hasMediaDevices,
      hasGetUserMedia,
      hasMediaRecorder,
      hasSpeechRecognition,
      permissionState: 'granted',
      preferredMimeType,
      deviceCount: updatedDevices,
      peakLevel,
    };
  } catch (err) {
    const classified = classifyMicError(err);
    const latestPerm = await queryMicPermissionState();
    return {
      ok: false,
      code: classified.code,
      message: classified.message,
      secureContext,
      inIframe,
      hasMediaDevices,
      hasGetUserMedia,
      hasMediaRecorder,
      hasSpeechRecognition,
      permissionState: latestPerm,
      preferredMimeType,
      deviceCount,
      peakLevel: null,
    };
  } finally {
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    stopMediaStream(stream);
  }
}

export async function transcribeAudioBlob(
  blob: Blob,
  languageHint = 'Bengali, Hindi, or English'
): Promise<string> {
  if (!blob || blob.size < 250) {
    throw new Error('Recorded audio was too short or empty. Please hold/speak a little longer.');
  }

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode recorded audio.'));
    reader.readAsDataURL(blob);
  });

  const mimeType = normalizeAudioMimeType(blob.type);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: base64, mimeType, languageHint }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Transcription failed (HTTP ${res.status}).`);
    }
    return (data.text || '').trim();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Audio transcription request timed out. Please try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}
