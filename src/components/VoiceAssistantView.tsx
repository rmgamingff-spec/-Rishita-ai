import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { LanguageCode, MoodState, UserProfile } from '../types';
import { getMoodMeta } from '../lib/mood';
import { playChime, stopSpeaking } from '../lib/audio';
import { MoodBadge } from './MoodBadge';
import {
  classifyMicError,
  getSpeechRecognitionCtor,
  getSupportedAudioMimeType,
  isInsideIframe,
  requestMicrophoneStream,
  runMicDiagnostics,
  stopMediaStream,
  transcribeAudioBlob,
  type MicDiagnosticResult,
  type MicLogEntry,
  type SpeechRecognitionLike,
} from '../lib/mic';
import { toBcp47 } from '../lib/validation';
import { AvatarImg } from './AvatarImg';

interface VoiceAssistantViewProps {
  profile: UserProfile;
  moodState: MoodState;
  wakeWordActive: boolean;
  wakeWordStatus: 'off' | 'starting' | 'listening' | 'paused_for_voice' | 'paused_for_tts' | 'error';
  wakeWordError: string | null;
  wakeWordSupported: boolean;
  onToggleWakeWord: () => void;
  onAskVoice: (transcript: string, language: LanguageCode) => Promise<string>;
  onSpeakText: (text: string) => Promise<void>;
  isSpeaking: boolean;
  onVoiceActiveChange: (active: boolean) => void;
  micLogs: MicLogEntry[];
  onMicLog: (level: MicLogEntry['level'], code: string, message: string) => void;
  onClearMicLogs: () => void;
  onStopSpeaking: () => void;
  onOpenDeviceBridge: () => void;
}

const WAKE_STATUS_LABEL: Record<VoiceAssistantViewProps['wakeWordStatus'], string> = {
  off: 'Off',
  starting: 'Starting…',
  listening: 'Listening for “Hey Rishita”',
  paused_for_voice: 'Paused (voice mic active)',
  paused_for_tts: 'Paused (Rishita speaking)',
  error: 'Stopped — check error below',
};

export const VoiceAssistantView: React.FC<VoiceAssistantViewProps> = ({
  profile,
  moodState,
  wakeWordActive,
  wakeWordStatus,
  wakeWordError,
  wakeWordSupported,
  onToggleWakeWord,
  onAskVoice,
  onSpeakText,
  isSpeaking,
  onVoiceActiveChange,
  micLogs,
  onMicLog,
  onClearMicLogs,
  onStopSpeaking,
  onOpenDeviceBridge,
}) => {
  const [lang, setLang] = useState<LanguageCode>(
    profile.language === 'auto' ? 'bn' : profile.language
  );
  const [mode, setMode] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [transcript, setTranscript] = useState('');
  const [lastReply, setLastReply] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [testingMic, setTestingMic] = useState(false);
  const [diag, setDiag] = useState<MicDiagnosticResult | null>(null);
  const [showLogs, setShowLogs] = useState(true);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const speechTimeoutRef = useRef<number | null>(null);
  const recordTimeoutRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (speechTimeoutRef.current !== null) {
      window.clearTimeout(speechTimeoutRef.current);
      speechTimeoutRef.current = null;
    }
    if (recordTimeoutRef.current !== null) {
      window.clearTimeout(recordTimeoutRef.current);
      recordTimeoutRef.current = null;
    }
  }, []);

  const cleanupAudio = useCallback(() => {
    clearTimers();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
    setMicLevel(0);
  }, [clearTimers]);

  const stopSpeechRec = useCallback(() => {
    clearTimers();
    const rec = speechRecRef.current;
    speechRecRef.current = null;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
      try {
        rec.abort?.();
      } catch {
        // ignore
      }
    }
  }, [clearTimers]);

  // Passive environment audit on mount
  useEffect(() => {
    runMicDiagnostics({ requestAccess: false })
      .then((res) => {
        setDiag(res);
        onMicLog(
          res.ok ? 'info' : 'warn',
          res.ok ? 'ENV_READY' : res.code.toUpperCase(),
          `${res.message} (https=${res.secureContext}, iframe=${res.inIframe}, perm=${res.permissionState}, sr=${res.hasSpeechRecognition}, mime=${res.preferredMimeType || 'default'})`
        );
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isSpeaking) setMode('speaking');
    else if (mode === 'speaking') setMode('idle');
  }, [isSpeaking, mode]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      stopSpeechRec();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.ondataavailable = null;
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      recorderRef.current = null;
      cleanupAudio();
      onVoiceActiveChange(false);
    };
  }, [cleanupAudio, stopSpeechRec, onVoiceActiveChange]);

  const startLevelMeter = async (stream: MediaStream) => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length / 255;
      setMicLevel(Math.min(1, avg * 2.4));
      rafRef.current = requestAnimationFrame(tick);
    };
    tick();
  };

  const processUserSpeech = async (text: string) => {
    const clean = text.trim();
    if (!clean) {
      setMode('idle');
      onVoiceActiveChange(false);
      return;
    }
    setTranscript(clean);
    setMode('thinking');
    onVoiceActiveChange(false);
    onMicLog('info', 'AI_QUERY', `Sending to Rishita: "${clean.slice(0, 80)}"`);
    try {
      const reply = await onAskVoice(clean, lang);
      setLastReply(reply);
      setMode('speaking');
      await onSpeakText(reply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice assistant failed.';
      setErrorCode('ai_error');
      setErrorMsg(msg);
      onMicLog('error', 'AI_ERROR', msg);
    } finally {
      setMode('idle');
    }
  };

  const handleTestMic = async () => {
    if (testingMic || mode === 'listening') return;
    setTestingMic(true);
    setErrorMsg(null);
    setErrorCode(null);
    onVoiceActiveChange(true);
    onMicLog('info', 'MIC_TEST_START', 'Running live microphone & permission diagnostic…');
    try {
      const result = await runMicDiagnostics({ requestAccess: true, sampleMs: 950 });
      setDiag(result);
      if (result.ok) {
        onMicLog('ok', 'MIC_TEST_OK', result.message);
      } else {
        setErrorCode(result.code);
        setErrorMsg(result.message);
        onMicLog('error', `MIC_TEST_${result.code.toUpperCase()}`, result.message);
      }
    } finally {
      setTestingMic(false);
      onVoiceActiveChange(false);
    }
  };

  const startGeminiRecorder = async () => {
    setErrorMsg(null);
    setErrorCode(null);
    onVoiceActiveChange(true);
    setTranscript('');
    setMode('listening');

    let stream: MediaStream | null = null;
    try {
      stream = await requestMicrophoneStream(12000);
      streamRef.current = stream;
      onMicLog('ok', 'MIC_STREAM_OPEN', 'getUserMedia stream opened cleanly.');
      await startLevelMeter(stream).catch(() => {
        onMicLog('warn', 'LEVEL_METER_SKIP', 'AudioContext meter unavailable; recording continues.');
      });

      if (typeof MediaRecorder === 'undefined') {
        throw new Error('MediaRecorder is not supported in this browser.');
      }

      const preferredMime = getSupportedAudioMimeType();
      const mr = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      onMicLog('info', 'REC_START', `Recording started (mime=${mr.mimeType || preferredMime || 'default'}).`);
      chunksRef.current = [];

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      mr.onerror = () => {
        cleanupAudio();
        recorderRef.current = null;
        onVoiceActiveChange(false);
        setMode('idle');
        setErrorCode('device_busy');
        setErrorMsg('Audio recorder failed during capture. Please retry.');
        onMicLog('error', 'REC_ERROR', 'MediaRecorder encountered a runtime error.');
      };

      mr.onstop = async () => {
        const mime = mr.mimeType || preferredMime || 'audio/webm';
        recorderRef.current = null;
        cleanupAudio();
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (blob.size < 300) {
          onVoiceActiveChange(false);
          setMode('idle');
          setErrorCode('no_speech');
          setErrorMsg('Recording was too short or silent. Tap Speak and speak for at least 1 second.');
          onMicLog('warn', 'REC_TOO_SHORT', `Captured only ${blob.size} bytes.`);
          return;
        }

        setMode('thinking');
        onVoiceActiveChange(false);
        onMicLog('info', 'TRANSCRIBE_START', `Sending ${Math.round(blob.size / 1024)} KB (${mime}) to Gemini Transcribe…`);
        try {
          const hint =
            lang === 'bn'
              ? 'Bengali (বাংলা)'
              : lang === 'hi'
                ? 'Hindi (हिन्दी)'
                : lang === 'en'
                  ? 'English'
                  : 'Bengali, Hindi, or English';
          const text = await transcribeAudioBlob(blob, hint);
          if (!text) {
            setErrorCode('no_speech');
            setErrorMsg('No clear speech detected in recording. Please try speaking closer to the mic.');
            onMicLog('warn', 'TRANSCRIBE_EMPTY', 'Gemini returned empty transcript.');
            setMode('idle');
            return;
          }
          onMicLog('ok', 'TRANSCRIBE_OK', `Heard: "${text.slice(0, 80)}"`);
          await processUserSpeech(text);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Audio transcription failed.';
          setErrorCode('network');
          setErrorMsg(msg);
          onMicLog('error', 'TRANSCRIBE_ERROR', msg);
          setMode('idle');
        }
      };

      recorderRef.current = mr;
      mr.start(250);

      // Auto-stop after 45s so a forgotten mic doesn't hang forever
      recordTimeoutRef.current = window.setTimeout(() => {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          onMicLog('warn', 'REC_TIMEOUT', 'Auto-stopped recording after 45s limit.');
          recorderRef.current.stop();
        }
      }, 45000);
    } catch (err) {
      cleanupAudio();
      stopMediaStream(stream);
      recorderRef.current = null;
      onVoiceActiveChange(false);
      setMode('idle');
      const classified = classifyMicError(err);
      setErrorCode(classified.code);
      setErrorMsg(classified.message);
      onMicLog('error', `MIC_${classified.code.toUpperCase()}`, classified.message);
    }
  };

  const handleToggleTalk = async () => {
    setErrorMsg(null);
    setErrorCode(null);

    if (mode === 'speaking') {
      stopSpeaking();
      onStopSpeaking();
      setMode('idle');
      return;
    }

    if (mode === 'listening') {
      if (speechRecRef.current) {
        stopSpeechRec();
        onVoiceActiveChange(false);
        setMode('idle');
        return;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
        return;
      }
      cleanupAudio();
      onVoiceActiveChange(false);
      setMode('idle');
      return;
    }

    playChime('wake');
    await startGeminiRecorder();
  };

  const handleBrowserQuickVoice = async () => {
    setErrorMsg(null);
    setErrorCode(null);

    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      const msg = isInsideIframe()
        ? 'Live SpeechRecognition is unavailable in this preview browser — starting Gemini Mic recorder instead.'
        : 'SpeechRecognition is unsupported here — starting Gemini Mic recorder instead.';
      onMicLog('warn', 'SR_FALLBACK', msg);
      await startGeminiRecorder();
      return;
    }

    // Verify mic permission briefly, then release probe track so SpeechRecognition has exclusive access
    let probe: MediaStream | null = null;
    try {
      probe = await requestMicrophoneStream(10000);
    } catch (err) {
      const classified = classifyMicError(err);
      setErrorCode(classified.code);
      setErrorMsg(classified.message);
      onMicLog('error', `MIC_${classified.code.toUpperCase()}`, classified.message);
      return;
    } finally {
      stopMediaStream(probe);
    }

    stopSpeechRec();
    onVoiceActiveChange(true);
    setTranscript('');
    setMode('listening');

    const rec = new SpeechRec();
    const target = lang === 'auto' ? 'bn' : lang;
    rec.lang = toBcp47(target);
    rec.interimResults = true;
    rec.continuous = false;

    let finalText = '';
    let fellBack = false;

    rec.onstart = () => {
      onMicLog('ok', 'SR_START', `Live SpeechRecognition active (${rec.lang}).`);
    };

    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += ev.results[i][0].transcript;
      }
      finalText = text;
      setTranscript(text);
    };

    rec.onerror = (ev) => {
      const code = ev.error || 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'network') {
        fellBack = true;
        const classified = classifyMicError(code);
        onMicLog('warn', `SR_FALLBACK_${classified.code.toUpperCase()}`, `${classified.message} Switching to Gemini recorder.`);
        stopSpeechRec();
        startGeminiRecorder();
        return;
      }
      const classified = classifyMicError(code);
      setErrorCode(classified.code);
      setErrorMsg(classified.message);
      onMicLog('warn', `SR_${classified.code.toUpperCase()}`, classified.message);
    };

    rec.onend = () => {
      clearTimers();
      if (fellBack) return;
      speechRecRef.current = null;
      if (finalText.trim()) {
        onMicLog('ok', 'SR_RESULT', `Captured: "${finalText.trim().slice(0, 80)}"`);
        processUserSpeech(finalText);
      } else {
        onVoiceActiveChange(false);
        setMode('idle');
      }
    };

    speechTimeoutRef.current = window.setTimeout(() => {
      if (speechRecRef.current === rec) {
        onMicLog('warn', 'SR_TIMEOUT', 'Live SpeechRecognition timed out after 15s.');
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
    }, 15000);

    try {
      speechRecRef.current = rec;
      rec.start();
    } catch (err) {
      stopSpeechRec();
      onVoiceActiveChange(false);
      setMode('idle');
      const classified = classifyMicError(err);
      onMicLog('warn', `SR_START_FAIL`, `${classified.message} Falling back to Gemini recorder.`);
      await startGeminiRecorder();
    }
  };

  const owner = profile.ownerNickname || 'Papa';
  const scale = mode === 'listening' ? 1 + micLevel * 0.28 : mode === 'speaking' ? 1.08 : 1;

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-8">
      {/* Main Voice Stage */}
      <div className="rounded-3xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 sm:p-10 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
          {(['bn', 'hi', 'en', 'auto'] as LanguageCode[]).map((code) => (
            <button
              key={code}
              onClick={() => setLang(code)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                lang === code
                  ? 'bg-indigo-600 text-white'
                  : 'bg-[#F7F7FA] dark:bg-[#0C0E16] text-[#5C6275] dark:text-[#939AB3] hover:text-[#141724] dark:hover:text-[#F1F3F9]'
              }`}
            >
              {code === 'bn'
                ? 'বাংলা (Bengali)'
                : code === 'hi'
                  ? 'हिन्दी (Hindi)'
                  : code === 'en'
                    ? 'English'
                    : 'Auto Detect'}
            </button>
          ))}
        </div>

        {/* Avatar Orb */}
        <div className="relative mx-auto flex h-44 w-44 items-center justify-center">
          <div
            style={{ transform: `scale(${scale})` }}
            className={`absolute inset-0 rounded-full transition-transform duration-100 ${
              mode === 'listening'
                ? 'bg-indigo-500/20 dark:bg-indigo-400/25'
                : mode === 'speaking'
                  ? 'bg-violet-500/20 dark:bg-violet-400/25'
                  : 'bg-slate-200/40 dark:bg-slate-800/40'
            }`}
          />
          <AvatarImg
            size={128}
            className={`relative z-10 ring-4 transition-all ${
              mode === 'listening'
                ? 'ring-indigo-500'
                : mode === 'speaking'
                  ? 'ring-violet-500'
                  : 'ring-white dark:ring-[#1E2334]'
            }`}
          />
        </div>

        <div className="mt-5 flex justify-center">
          <MoodBadge moodState={moodState} />
        </div>

        <h1 className="mt-4 font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          {mode === 'listening'
            ? `Listening to ${owner}…`
            : mode === 'thinking'
              ? getMoodMeta(moodState.mood).waitingText
              : mode === 'speaking'
                ? 'Rishita is speaking…'
                : `Hey ${owner}! Tap to talk`}
        </h1>

        <p className="mt-1.5 text-xs text-[#5C6275] dark:text-[#939AB3]">
          Voice: {profile.ttsEngine === 'gemini' ? `Gemini Neural (${profile.voiceName})` : 'Device Speech'} · 5-year-old cadence ({moodState.mood})
        </p>

        {/* Primary Voice Controls */}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={handleToggleTalk}
            disabled={mode === 'thinking' || testingMic}
            className={`inline-flex items-center gap-2.5 rounded-2xl px-7 py-4 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 ${
              mode === 'listening'
                ? 'bg-red-600 hover:bg-red-700'
                : mode === 'speaking'
                  ? 'bg-violet-600 hover:bg-violet-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {mode === 'thinking' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : mode === 'listening' || mode === 'speaking' ? (
              <Square className="h-4 w-4" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
            {mode === 'listening'
              ? 'Done Speaking'
              : mode === 'speaking'
                ? 'Stop Reply'
                : mode === 'thinking'
                  ? 'Processing…'
                  : 'Speak to Rishita'}
          </button>

          <button
            onClick={handleBrowserQuickVoice}
            disabled={mode !== 'idle' || testingMic}
            className="inline-flex items-center gap-2 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-5 py-4 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] hover:border-indigo-300 dark:hover:border-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            <Mic className="h-4 w-4" />
            Live Browser Mic
          </button>

          <button
            onClick={handleTestMic}
            disabled={testingMic || mode === 'listening'}
            className="inline-flex items-center gap-2 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#1A1E2E] px-4 py-4 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] hover:border-indigo-300 dark:hover:border-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            {testingMic ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            ) : (
              <Activity className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            )}
            {testingMic ? 'Testing…' : 'Test Mic'}
          </button>
        </div>

        {/* Explicit Error State Banner */}
        {errorMsg && (
          <div className="mt-5 mx-auto max-w-lg rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-left flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs text-red-800 dark:text-red-200 space-y-1">
              <p className="font-semibold">
                Microphone issue{errorCode ? ` (${errorCode})` : ''}
              </p>
              <p className="leading-relaxed">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Transcript & Reply */}
        {(transcript || lastReply) && (
          <div className="mt-8 text-left space-y-3 border-t border-[#E4E6EE] dark:border-[#252A3D] pt-6">
            {transcript && (
              <div>
                <p className="text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">{owner} said:</p>
                <p className="mt-1 text-sm text-[#141724] dark:text-[#F1F3F9]">{transcript}</p>
              </div>
            )}
            {lastReply && (
              <div className="rounded-xl bg-[#F7F7FA] dark:bg-[#0C0E16] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                    Rishita replied:
                  </p>
                  <button
                    onClick={() => onSpeakText(lastReply)}
                    className="inline-flex items-center gap-1 text-xs text-[#5C6275] dark:text-[#939AB3] hover:text-indigo-600 cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" /> Replay
                  </button>
                </div>
                <p className="mt-1.5 text-sm text-[#141724] dark:text-[#F1F3F9] leading-relaxed whitespace-pre-wrap">
                  {lastReply}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Hey Rishita Wake-Word Control Card */}
      <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              “Hey Rishita” Wake Word
            </h2>
            <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed max-w-lg">
              Status: <span className="font-medium text-[#141724] dark:text-[#F1F3F9]">{WAKE_STATUS_LABEL[wakeWordStatus]}</span>. Automatically pauses whenever active voice input or TTS playback runs so the microphone never collides.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={onToggleWakeWord}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                wakeWordActive
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#141724] dark:text-[#F1F3F9] hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {wakeWordActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              {wakeWordActive ? 'Turn Off' : 'Turn On'}
            </button>
          </div>
        </div>
        {wakeWordError && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            {wakeWordError}
          </div>
        )}
        {!wakeWordSupported && !wakeWordError && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            This browser does not expose continuous SpeechRecognition. Use the main “Speak to Rishita” Gemini Mic button above, or install in Chrome on Android.
          </p>
        )}
        <button
          onClick={onOpenDeviceBridge}
          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
        >
          View native Android RECORD_AUDIO & wake-word blueprint →
        </button>
      </div>

      {/* Diagnostic Summary & Live Debug Log Panel */}
      <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Microphone Diagnostics & Debug Logs
            </h2>
            {diag && (
              <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3] tabular-nums">
                HTTPS: {diag.secureContext ? 'Yes' : 'No'} · Iframe: {diag.inIframe ? 'Yes' : 'No'} · Permission: {diag.permissionState} · Inputs: {diag.deviceCount ?? '?'} · SpeechAPI: {diag.hasSpeechRecognition ? 'Yes' : 'No'} · Recorder: {diag.hasMediaRecorder ? (diag.preferredMimeType || 'default') : 'No'}
                {diag.peakLevel !== null ? ` · Last Peak: ${Math.round(diag.peakLevel * 100)}%` : ''}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowLogs((v) => !v)}
              className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs cursor-pointer"
            >
              {showLogs ? 'Hide' : 'Show'}
            </button>
            {micLogs.length > 0 && (
              <button
                onClick={onClearMicLogs}
                aria-label="Clear debug logs"
                className="p-1.5 rounded-lg text-[#5C6275] hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {showLogs && (
          <div className="max-h-56 overflow-y-auto rounded-xl bg-[#0C0E16] p-3 font-mono text-[11px] leading-relaxed space-y-1.5">
            {micLogs.length === 0 ? (
              <p className="text-slate-400">No events logged yet. Click “Test Mic” or speak to inspect live mic status codes.</p>
            ) : (
              micLogs.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 break-words">
                  <span className="text-slate-500 tabular-nums shrink-0">{entry.ts}</span>
                  <span
                    className={`shrink-0 font-semibold ${
                      entry.level === 'ok'
                        ? 'text-emerald-400'
                        : entry.level === 'warn'
                          ? 'text-amber-400'
                          : entry.level === 'error'
                            ? 'text-red-400'
                            : 'text-indigo-300'
                    }`}
                  >
                    [{entry.code}]
                  </span>
                  <span className="text-slate-200">{entry.message}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
