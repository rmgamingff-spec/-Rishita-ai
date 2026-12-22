import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookmarkPlus,
  Check,
  ExternalLink,
  Globe,
  Loader2,
  Menu,
  Mic,
  MicOff,
  Plus,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  type AssistantAction,
  type ChatMessage,
  type Conversation,
  type LanguageCode,
  type MoodState,
  type UserProfile,
} from '../types';
import { getMoodMeta } from '../lib/mood';
import { MoodBadge } from './MoodBadge';
import { stopSpeaking } from '../lib/audio';
import {
  classifyMicError,
  getSpeechRecognitionCtor,
  getSupportedAudioMimeType,
  requestMicrophoneStream,
  runMicDiagnostics,
  stopMediaStream,
  transcribeAudioBlob,
  type MicLogEntry,
  type SpeechRecognitionLike,
} from '../lib/mic';
import { toBcp47 } from '../lib/validation';
import { AvatarImg } from './AvatarImg';

interface ChatViewProps {
  profile: UserProfile;
  moodState: MoodState;
  waitingPhase: 'thinking' | 'pouting' | 'sulking';
  conversations: Conversation[];
  activeConvId: string | null;
  messages: ChatMessage[];
  sending: boolean;
  speakingMsgId: string | null;
  onSelectConv: (convId: string) => void;
  onNewChat: () => void;
  onDeleteConv: (convId: string) => void;
  onSendMessage: (text: string, webSearch: boolean, languageOverride?: LanguageCode) => Promise<void>;
  onSpeakMessage: (msgId: string, text: string) => void;
  onSaveMemoryFromText: (text: string) => void;
  onExecuteAction: (msgId: string, action: AssistantAction) => Promise<void>;
  onDismissAction: (msgId: string, actionId: string) => void;
  onVoiceActiveChange: (active: boolean) => void;
  onMicLog: (level: MicLogEntry['level'], code: string, message: string) => void;
  onStopSpeaking: () => void;
  onOpenMoodSettings: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  profile,
  moodState,
  waitingPhase,
  conversations,
  activeConvId,
  messages,
  sending,
  speakingMsgId,
  onSelectConv,
  onNewChat,
  onDeleteConv,
  onSendMessage,
  onSpeakMessage,
  onSaveMemoryFromText,
  onExecuteAction,
  onDismissAction,
  onVoiceActiveChange,
  onMicLog,
  onStopSpeaking,
  onOpenMoodSettings,
}) => {
  const [input, setInput] = useState('');
  const [webSearch, setWebSearch] = useState(false);
  const [langMode, setLangMode] = useState<LanguageCode>(profile.language || 'auto');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [testingMic, setTestingMic] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [savedMemIds, setSavedMemIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    setLangMode(profile.language || 'auto');
  }, [profile.language]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, sending]);

  const stopAllMicResources = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.onstart = null;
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
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopAllMicResources();
      onVoiceActiveChange(false);
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    await onSendMessage(trimmed, webSearch, langMode);
  };

  const handleQuickTestMic = async () => {
    if (testingMic || recording) return;
    setTestingMic(true);
    setMicError(null);
    onVoiceActiveChange(true);
    try {
      const res = await runMicDiagnostics({ requestAccess: true, sampleMs: 700 });
      if (res.ok) {
        onMicLog('ok', 'CHAT_MIC_TEST_OK', res.message);
        setMicError(null);
      } else {
        setMicError(res.message);
        onMicLog('error', `CHAT_MIC_${res.code.toUpperCase()}`, res.message);
      }
    } finally {
      setTestingMic(false);
      onVoiceActiveChange(false);
    }
  };

  const startFallbackRecorder = async () => {
    let stream: MediaStream | null = null;
    try {
      stream = await requestMicrophoneStream(12000);
      streamRef.current = stream;
      if (typeof MediaRecorder === 'undefined') {
        throw new Error('MediaRecorder is unavailable on this browser.');
      }
      const preferredMime = getSupportedAudioMimeType();
      const mr = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onerror = () => {
        stopAllMicResources();
        setRecording(false);
        onVoiceActiveChange(false);
        setMicError('Audio recording failed. Please retry.');
        onMicLog('error', 'CHAT_REC_ERROR', 'MediaRecorder runtime error in Chat.');
      };
      mr.onstop = async () => {
        const mime = mr.mimeType || preferredMime || 'audio/webm';
        mediaRecorderRef.current = null;
        stopMediaStream(streamRef.current);
        streamRef.current = null;
        setRecording(false);
        onVoiceActiveChange(false);
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (blob.size < 280) {
          setMicError('Audio was too short or silent. Tap mic and speak clearly.');
          return;
        }
        setTranscribing(true);
        try {
          const hint =
            langMode === 'bn'
              ? 'Bengali (বাংলা)'
              : langMode === 'hi'
                ? 'Hindi (हिन्दी)'
                : langMode === 'en'
                  ? 'English'
                  : 'Bengali, Hindi, or English';
          const text = await transcribeAudioBlob(blob, hint);
          if (text) {
            setInput((prev) => (prev ? `${prev} ${text}` : text));
            setMicError(null);
            onMicLog('ok', 'CHAT_TRANSCRIBE_OK', `Transcribed: "${text.slice(0, 60)}"`);
          } else {
            setMicError('No clear speech detected. Please try again.');
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Transcription failed.';
          setMicError(msg);
          onMicLog('error', 'CHAT_TRANSCRIBE_ERR', msg);
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = mr;
      mr.start(250);
      setRecording(true);
      onVoiceActiveChange(true);
      onMicLog('info', 'CHAT_REC_START', `Chat Gemini Mic recording (${mr.mimeType || preferredMime || 'default'}).`);
      timeoutRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      }, 30000);
    } catch (err) {
      stopMediaStream(stream);
      stopAllMicResources();
      setRecording(false);
      onVoiceActiveChange(false);
      const classified = classifyMicError(err);
      setMicError(classified.message);
      onMicLog('error', `CHAT_MIC_${classified.code.toUpperCase()}`, classified.message);
    }
  };

  const toggleVoiceInput = async () => {
    setMicError(null);
    if (recording) {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        setRecording(false);
        onVoiceActiveChange(false);
        return;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        return;
      }
      stopAllMicResources();
      setRecording(false);
      onVoiceActiveChange(false);
      return;
    }

    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      onMicLog('warn', 'CHAT_SR_FALLBACK', 'SpeechRecognition unavailable — using Gemini recorder.');
      await startFallbackRecorder();
      return;
    }

    // Verify permission first then release probe track
    let probe: MediaStream | null = null;
    try {
      probe = await requestMicrophoneStream(10000);
    } catch (err) {
      const classified = classifyMicError(err);
      setMicError(classified.message);
      onMicLog('error', `CHAT_MIC_${classified.code.toUpperCase()}`, classified.message);
      return;
    } finally {
      stopMediaStream(probe);
    }

    let fellBack = false;
    try {
      const rec = new SpeechRec();
      const targetLang = langMode === 'auto' ? 'bn' : langMode;
      rec.lang = toBcp47(targetLang);
      rec.interimResults = true;
      rec.continuous = false;
      rec.onstart = () => {
        onMicLog('ok', 'CHAT_SR_START', `Chat SpeechRecognition active (${rec.lang}).`);
      };
      rec.onresult = (ev) => {
        let transcript = '';
        for (let i = 0; i < ev.results.length; i++) {
          transcript += ev.results[i][0].transcript;
        }
        setInput(transcript);
      };
      rec.onerror = (ev) => {
        const code = ev.error || 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'network') {
          fellBack = true;
          onMicLog('warn', 'CHAT_SR_FALLBACK', `SpeechRecognition ${code} — switching to Gemini recorder.`);
          stopAllMicResources();
          startFallbackRecorder();
          return;
        }
        const classified = classifyMicError(code);
        setMicError(classified.message);
        onMicLog('warn', `CHAT_SR_${classified.code.toUpperCase()}`, classified.message);
      };
      rec.onend = () => {
        if (fellBack) return;
        recognitionRef.current = null;
        setRecording(false);
        onVoiceActiveChange(false);
      };
      recognitionRef.current = rec;
      onVoiceActiveChange(true);
      setRecording(true);
      rec.start();
    } catch (err) {
      const classified = classifyMicError(err);
      onMicLog('warn', 'CHAT_SR_FALLBACK', `${classified.message} Switching to Gemini recorder.`);
      stopAllMicResources();
      await startFallbackRecorder();
    }
  };

  const renderThreadList = () => (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-4 border-b border-[#E4E6EE] dark:border-[#252A3D]">
        <span className="font-display text-sm font-semibold text-[#141724] dark:text-[#F1F3F9]">
          Conversations
        </span>
        <button
          onClick={() => {
            onNewChat();
            setDrawerOpen(false);
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {conversations.length === 0 ? (
          <p className="p-4 text-xs text-[#5C6275] dark:text-[#939AB3]">
            Your conversations with Rishita will appear here and sync across your devices.
          </p>
        ) : (
          conversations.map((conv) => {
            const active = conv.id === activeConvId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                  active
                    ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                    : 'text-[#141724] dark:text-[#F1F3F9] hover:bg-slate-100 dark:hover:bg-slate-800/60'
                }`}
              >
                <button
                  onClick={() => {
                    onSelectConv(conv.id);
                    setDrawerOpen(false);
                  }}
                  className="flex-1 min-w-0 text-left truncate cursor-pointer"
                >
                  {conv.title}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConv(conv.id);
                  }}
                  aria-label="Delete conversation"
                  className="opacity-70 lg:opacity-0 group-hover:opacity-100 p-1 rounded-lg text-[#5C6275] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const owner = profile.ownerNickname || 'Papa';

  return (
    <div className="flex h-[calc(100vh-148px)] lg:h-[calc(100vh-104px)] rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] overflow-hidden">
      {/* Desktop Thread Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-[#E4E6EE] dark:border-[#252A3D]">
        {renderThreadList()}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[82vw] bg-white dark:bg-[#141724] border-r border-[#E4E6EE] dark:border-[#252A3D] flex flex-col">
            <div className="flex justify-end p-2 border-b border-[#E4E6EE] dark:border-[#252A3D]">
              <button
                onClick={() => setDrawerOpen(false)}
                aria-label="Close conversations"
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderThreadList()}</div>
          </div>
          <button
            className="flex-1 bg-black/40"
            onClick={() => setDrawerOpen(false)}
            aria-label="Dismiss drawer"
          />
        </div>
      )}

      {/* Main Chat Pane */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Toolbar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#E4E6EE] dark:border-[#252A3D]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setDrawerOpen(true)}
              aria-label="Open conversations"
              className="lg:hidden p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <AvatarImg size={34} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-display text-sm font-semibold text-[#141724] dark:text-[#F1F3F9] truncate">
                  Rishita AI
                </p>
                <MoodBadge moodState={moodState} compact onClick={onOpenMoodSettings} />
              </div>
              <p className="text-xs text-[#5C6275] dark:text-[#939AB3] truncate">
                5-year-old mode · {webSearch ? 'Web research on' : 'Memory & safety active'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={langMode}
              onChange={(e) => setLangMode(e.target.value as LanguageCode)}
              aria-label="Response language"
              className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-2.5 py-1.5 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] focus:outline-none cursor-pointer"
            >
              <option value="auto">Auto</option>
              <option value="bn">বাংলা</option>
              <option value="hi">हिन्दी</option>
              <option value="en">English</option>
            </select>
            <button
              onClick={() => setWebSearch((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                webSearch
                  ? 'bg-indigo-600 text-white'
                  : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#5C6275] dark:text-[#939AB3] hover:text-[#141724] dark:hover:text-[#F1F3F9]'
              }`}
              title="Toggle live Google Search research"
            >
              <Globe className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Web</span>
            </button>
          </div>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
              <AvatarImg size={84} className="ring-2 ring-indigo-100 dark:ring-indigo-900/50" />
              <h2 className="mt-4 font-display text-xl font-bold text-[#141724] dark:text-[#F1F3F9]">
                Hey {owner}!
              </h2>
              <p className="mt-2 text-sm text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
                Ask me anything in Bengali, Hindi, or English. I can remember details, set reminders, save notes, search the live web, or help draft documents.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {[
                  `Hey ${owner} এর জন্য আজকের একটি প্ল্যান বানাও`,
                  'Remind me to drink water in 1 hour',
                  'Search today’s top tech headlines',
                  'Remember that I prefer tea in the morning',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => onSendMessage(prompt, prompt.toLowerCase().includes('search'), langMode)}
                    className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2 text-xs text-[#141724] dark:text-[#F1F3F9] hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSpeaking = speakingMsgId === msg.id;
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && <AvatarImg size={32} className="mt-1" />}
                  <div className={`max-w-[84%] sm:max-w-[74%] space-y-2 ${isUser ? 'items-end flex flex-col' : ''}`}>
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? 'bg-indigo-600 text-white'
                          : 'bg-[#F7F7FA] dark:bg-[#1C2133] text-[#141724] dark:text-[#F1F3F9] border border-[#E4E6EE] dark:border-[#252A3D]'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {/* Web Search Citations */}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {msg.sources.slice(0, 5).map((src, i) => (
                          <a
                            key={`${src.url}_${i}`}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline max-w-[220px] truncate"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span className="truncate">{src.title || src.url.replace(/^https?:\/\//, '')}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Agent Action Cards */}
                    {!isUser && msg.actions && msg.actions.length > 0 && (
                      <div className="space-y-2 w-full">
                        {msg.actions.map((action) => (
                          <div
                            key={action.id}
                            className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#0C0E16] p-3.5"
                          >
                            <div className="flex items-start gap-2.5">
                              {action.requiresConfirmation && (
                                <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-[#141724] dark:text-[#F1F3F9]">
                                  {action.title}
                                </p>
                                {action.summary && (
                                  <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3] break-words">
                                    {action.summary}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="mt-3 flex items-center gap-2">
                              {action.status === 'completed' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                  <Check className="h-3.5 w-3.5" /> Done
                                </span>
                              ) : action.status === 'dismissed' ? (
                                <span className="text-xs text-[#5C6275] dark:text-[#939AB3]">Dismissed</span>
                              ) : (
                                <>
                                  <button
                                    onClick={() => onExecuteAction(msg.id, action)}
                                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
                                  >
                                    {action.requiresConfirmation ? 'Confirm & Run' : 'Execute'}
                                  </button>
                                  <button
                                    onClick={() => onDismissAction(msg.id, action.id)}
                                    className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs text-[#5C6275] dark:text-[#939AB3] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Message Utility Actions */}
                    {!isUser && (
                      <div className="flex items-center gap-3 text-xs text-[#5C6275] dark:text-[#939AB3] pl-1">
                        {isSpeaking ? (
                          <button
                            onClick={onStopSpeaking}
                            className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium cursor-pointer"
                          >
                            <Square className="h-3 w-3" /> Stop
                          </button>
                        ) : (
                          <button
                            onClick={() => onSpeakMessage(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" /> Speak
                          </button>
                        )}
                        <button
                          onClick={() => {
                            onSaveMemoryFromText(msg.text.slice(0, 1200));
                            setSavedMemIds((prev) => ({ ...prev, [msg.id]: true }));
                          }}
                          className="inline-flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                        >
                          {savedMemIds[msg.id] ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" /> Saved
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3.5 w-3.5" /> Remember
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-3">
              <AvatarImg size={32} />
              <div className="inline-flex items-center gap-2 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#1C2133] px-4 py-3 text-sm text-[#5C6275] dark:text-[#939AB3]">
                <Loader2 className={`h-4 w-4 animate-spin ${waitingPhase === 'sulking' ? 'text-rose-500' : waitingPhase === 'pouting' ? 'text-amber-500' : 'text-indigo-600'}`} />
                <span>{getMoodMeta(waitingPhase === 'sulking' ? 'angry' : waitingPhase === 'pouting' ? 'annoyed' : moodState.mood).waitingText}</span>
              </div>
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 sm:p-4 border-t border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] space-y-2"
        >
          {micError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-800 dark:text-red-200">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{micError}</span>
              </div>
              <button
                type="button"
                onClick={handleQuickTestMic}
                disabled={testingMic}
                className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-[#141724] border border-red-200 dark:border-red-800 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Activity className="h-3 w-3" /> {testingMic ? 'Testing…' : 'Test Mic'}
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={toggleVoiceInput}
              disabled={transcribing}
              aria-label={recording ? 'Stop voice input' : 'Start voice input'}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                recording
                  ? 'bg-red-600 text-white'
                  : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#5C6275] dark:text-[#939AB3] hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              {transcribing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : recording ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={recording ? 'Listening…' : `Message Rishita in বাংলা, हिन्दी, or English…`}
              className="flex-1 resize-none rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-4 py-3 text-sm text-[#141724] dark:text-[#F1F3F9] placeholder:text-[#5C6275]/75 dark:placeholder:text-[#939AB3]/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 max-h-32"
            />

            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
