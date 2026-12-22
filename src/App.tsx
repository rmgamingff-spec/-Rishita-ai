import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  Brain,
  Camera,
  FileText,
  Home,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  NotebookPen,
  Settings,
  Smartphone,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  makeDocId,
  OperationType,
  testConnection,
} from './firebase';
import {
  DEFAULT_PROFILE,
  type AssistantAction,
  type AuthorizedDevice,
  type AutomationItem,
  type ChatMessage,
  type ChatSource,
  type Conversation,
  type DocumentItem,
  type EmergencyEvent,
  type LanguageCode,
  type MemoryItem,
  type MoodState,
  type NavSection,
  type NoteItem,
  type QueuedOfflineAction,
  type ReminderItem,
  type UserProfile,
} from './types';
import {
  extractCommandAfterWakeWord,
  isWakeWordMatch,
  playChime,
  speakText,
  stopSpeaking,
} from './lib/audio';
import { clampStr, LIMITS, toBcp47, validateProfileFields } from './lib/validation';
import {
  applyMoodDecay,
  DEFAULT_MOOD_STATE,
  evaluateMoodInteraction,
  loadLocalMood,
  saveLocalMood,
} from './lib/mood';
import { captureLastKnownLocation, detectEmergencyTrigger } from './lib/emergency';
import {
  clearOfflineQueue,
  enqueueOfflineAction,
  getOfflineQueue,
  matchOfflineCommand,
  removeOfflineAction,
} from './lib/offlineQueue';
import {
  classifyMicError,
  getSpeechRecognitionCtor,
  isInsideIframe,
  makeMicLog,
  requestMicrophoneStream,
  stopMediaStream,
  type MicLogEntry,
  type SpeechRecognitionLike,
} from './lib/mic';
import { AvatarImg } from './components/AvatarImg';
import { MoodBadge } from './components/MoodBadge';
import {
  EmergencyCountdownModal,
  type ActiveEmergencyPrompt,
} from './components/EmergencyCountdownModal';
import { LoginView } from './components/LoginView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { HomeDashboard } from './components/HomeDashboard';
import { ChatView } from './components/ChatView';
import { VoiceAssistantView } from './components/VoiceAssistantView';
import { MemoryView } from './components/MemoryView';
import { CameraView } from './components/CameraView';
import { DeviceControlView } from './components/DeviceControlView';
import { AutomationView } from './components/AutomationView';
import { NotesView } from './components/NotesView';
import { RemindersView } from './components/RemindersView';
import { DocumentsView } from './components/DocumentsView';
import { SettingsView } from './components/SettingsView';
import { ConfirmModal } from './components/ConfirmModal';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'camera', label: 'AI Camera', icon: Camera },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'devices', label: 'Device Control', icon: Smartphone },
  { id: 'automation', label: 'Automation', icon: Workflow },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function getOrCreateDeviceId(): string {
  const key = 'rishita_device_id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{4,80}$/.test(existing)) return existing;
    const next = makeDocId('dev');
    localStorage.setItem(key, next);
    return next;
  } catch {
    return makeDocId('dev');
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [devices, setDevices] = useState<AuthorizedDevice[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [metaByMsgId, setMetaByMsgId] = useState<
    Record<string, { sources?: ChatSource[]; actions?: AssistantAction[] }>
  >({});
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [emergencyEvents, setEmergencyEvents] = useState<EmergencyEvent[]>([]);
  const [moodState, setMoodState] = useState<MoodState>(() => loadLocalMood());
  const [waitingPhase, setWaitingPhase] = useState<'thinking' | 'pouting' | 'sulking'>('thinking');
  const [activeEmergency, setActiveEmergency] = useState<ActiveEmergencyPrompt | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<QueuedOfflineAction[]>(() => getOfflineQueue());

  const [section, setSection] = useState<NavSection>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [wakeWordActive, setWakeWordActive] = useState(false);
  const [wakeWordStatus, setWakeWordStatus] = useState<
    'off' | 'starting' | 'listening' | 'paused_for_voice' | 'paused_for_tts' | 'error'
  >('off');
  const [wakeWordError, setWakeWordError] = useState<string | null>(null);
  const [voiceInputActive, setVoiceInputActive] = useState(false);
  const [micLogs, setMicLogs] = useState<MicLogEntry[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const currentDeviceId = useMemo(() => getOrCreateDeviceId(), []);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeActiveRef = useRef(false);
  const wakeRestartTimerRef = useRef<number | null>(null);
  const wakeFatalErrorRef = useRef(false);
  const voiceInputActiveRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const sendMessageRef = useRef<
    ((text: string, webSearch: boolean, langOverride?: LanguageCode) => Promise<string>) | null
  >(null);

  const addMicLog = useCallback(
    (level: MicLogEntry['level'], code: string, message: string) => {
      setMicLogs((prev) => [makeMicLog(level, code, message), ...prev].slice(0, 40));
    },
    []
  );

  const clearMicLogs = useCallback(() => setMicLogs([]), []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3800);
  }, []);

  const wakeWordSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  // Apply theme class to <html>
  useEffect(() => {
    const theme = profile?.theme || (localStorage.getItem('rishita_theme') as 'light' | 'dark') || 'light';
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('rishita_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [profile?.theme]);

  // Initial Firestore connectivity probe & Auth subscription
  useEffect(() => {
    testConnection().catch(() => {});
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Bootstrap private profile & register authorized device
  useEffect(() => {
    if (!authReady || !user) {
      setProfile(null);
      return;
    }
    const uid = user.uid;
    const profileRef = doc(db, `users/${uid}/private`, 'profile');
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const snap = await getDoc(profileRef);
        if (cancelled) return;
        if (snap.exists()) {
          const loaded = snap.data() as UserProfile;
          setProfile(loaded);
          if (typeof loaded.annoyanceScore === 'number' && loaded.lastInteractionAt) {
            const decayed = applyMoodDecay({
              mood: loaded.mood || 'normal',
              annoyanceScore: loaded.annoyanceScore,
              lastInteractionAt: loaded.lastInteractionAt,
            });
            setMoodState(decayed);
            saveLocalMood(decayed);
          }
        } else {
          const initial = DEFAULT_PROFILE(uid, user.email, user.displayName);
          await setDoc(profileRef, { ...initial, updatedAt: serverTimestamp() });
          setProfile(initial);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Profile bootstrap failed:', err);
          setProfile(DEFAULT_PROFILE(uid, user.email, user.displayName));
        }
      }

      // Register current device (graceful non-blocking)
      try {
        const ua = navigator.userAgent || '';
        const platform = /android/i.test(ua)
          ? 'Android'
          : /iphone|ipad/i.test(ua)
            ? 'iOS'
            : /mac/i.test(ua)
              ? 'macOS'
              : /win/i.test(ua)
                ? 'Windows'
                : 'Web';
        const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
        const label = `${platform} ${isStandalone ? 'Installed App' : 'Browser'}`;
        const devRef = doc(db, `users/${uid}/devices`, currentDeviceId);
        const existingDev = await getDoc(devRef);
        if (!existingDev.exists()) {
          await setDoc(devRef, {
            ownerId: uid,
            label: clampStr(label, LIMITS.deviceLabel),
            platform: clampStr(platform, LIMITS.devicePlatform),
            userAgent: clampStr(ua, LIMITS.userAgent),
            revoked: false,
            createdAt: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
          });
        } else {
          await updateDoc(devRef, {
            label: clampStr(label, LIMITS.deviceLabel),
            platform: clampStr(platform, LIMITS.devicePlatform),
            userAgent: clampStr(ua, LIMITS.userAgent),
            lastActiveAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('Device registration skipped:', err);
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, currentDeviceId]);

  // Real-time Firestore listeners (strictly gated on authReady && user.uid)
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubs: Array<() => void> = [];

    const subscribe = <T,>(
      path: string,
      maxDocs: number,
      setter: (items: T[]) => void
    ) => {
      const q = query(collection(db, path), where('ownerId', '==', uid), limit(maxDocs));
      const u = onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);
          setter(items);
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      );
      unsubs.push(u);
    };

    subscribe<AuthorizedDevice>(`users/${uid}/devices`, 20, setDevices);
    subscribe<MemoryItem>(`users/${uid}/memories`, 100, setMemories);
    subscribe<Conversation>(`users/${uid}/conversations`, 50, (items) => {
      const sorted = [...items].sort((a, b) => {
        const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() || 0;
        const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() || 0;
        return tb - ta;
      });
      setConversations(sorted);
    });
    subscribe<NoteItem>(`users/${uid}/notes`, 100, setNotes);
    subscribe<ReminderItem>(`users/${uid}/reminders`, 100, setReminders);
    subscribe<AutomationItem>(`users/${uid}/automations`, 50, setAutomations);
    subscribe<DocumentItem>(`users/${uid}/documents`, 60, setDocuments);
    subscribe<EmergencyEvent>(`users/${uid}/emergencyEvents`, 50, (items) => {
      const sorted = [...items].sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
        return tb - ta;
      });
      setEmergencyEvents(sorted);
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid]);

  // Passive mood cooldown tick every 60s (local state only — zero Firestore write spam)
  useEffect(() => {
    const id = window.setInterval(() => {
      setMoodState((prev) => {
        const decayed = applyMoodDecay(prev);
        if (decayed.annoyanceScore !== prev.annoyanceScore) {
          saveLocalMood(decayed);
          return decayed;
        }
        return prev;
      });
    }, 60000);
    return () => window.clearInterval(id);
  }, []);

  // Active conversation messages listener
  useEffect(() => {
    if (!authReady || !uid || !activeConvId) {
      setMessages([]);
      return;
    }
    const path = `users/${uid}/conversations/${activeConvId}/messages`;
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(150));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => {
            const raw = d.data() as Omit<ChatMessage, 'id'>;
            const extra = metaByMsgId[d.id];
            return {
              id: d.id,
              ...raw,
              ...(extra ? { sources: extra.sources, actions: extra.actions } : {}),
            };
          })
          .sort((a, b) => {
            const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
            const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
            return ta - tb;
          });
        setMessages(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [authReady, uid, activeConvId, metaByMsgId]);

  // Reminder due-time checker (every 30s)
  useEffect(() => {
    if (!uid || reminders.length === 0) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      reminders.forEach((r) => {
        if (r.completed || r.notified || !r.dueAt) return;
        const due = new Date(r.dueAt).getTime();
        if (!Number.isNaN(due) && due <= now) {
          playChime('alarm');
          showToast(`Reminder: ${r.title}`);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Hey Papa! Reminder', {
              body: r.title,
              icon: '/pwa-192x192.png',
            });
          }
          updateDoc(doc(db, `users/${uid}/reminders`, r.id), {
            notified: true,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      });
    }, 30000);
    return () => window.clearInterval(id);
  }, [uid, reminders, showToast]);

  // Auth handlers
  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleSignOut = async () => {
    stopSpeaking();
    wakeRecRef.current?.stop();
    wakeActiveRef.current = false;
    setWakeWordActive(false);
    await signOut(auth);
  };

  // Profile & Devices handlers
  const saveProfile = async (patch: Partial<UserProfile>) => {
    if (!uid || !profile) return;
    const validated = validateProfileFields({
      ownerNickname: patch.ownerNickname ?? profile.ownerNickname,
      voiceStyle: patch.voiceStyle ?? profile.voiceStyle,
      customInstructions: patch.customInstructions ?? profile.customInstructions,
      voiceName: patch.voiceName ?? profile.voiceName,
      ttsEngine: patch.ttsEngine ?? profile.ttsEngine,
      emergencyContactName: patch.emergencyContactName ?? profile.emergencyContactName,
      emergencyContactPhone: patch.emergencyContactPhone ?? profile.emergencyContactPhone,
      emergencyCountdownSec: patch.emergencyCountdownSec ?? profile.emergencyCountdownSec,
      annoyanceScore: patch.annoyanceScore ?? profile.annoyanceScore,
    });
    const merged: UserProfile = {
      ...profile,
      ...patch,
      ...validated,
    };
    const path = `users/${uid}/private`;
    try {
      await updateDoc(doc(db, path, 'profile'), {
        email: clampStr(merged.email, LIMITS.email),
        displayName: clampStr(merged.displayName, LIMITS.displayName),
        ownerNickname: merged.ownerNickname,
        language: merged.language,
        voiceName: merged.voiceName,
        voiceStyle: merged.voiceStyle || '',
        useVoiceDesign: Boolean(merged.useVoiceDesign),
        ttsEngine: merged.ttsEngine,
        autoSpeak: Boolean(merged.autoSpeak),
        wakeWordEnabled: Boolean(merged.wakeWordEnabled),
        customInstructions: merged.customInstructions || '',
        requireActionConfirmation: Boolean(merged.requireActionConfirmation),
        theme: merged.theme,
        mood: merged.mood || 'normal',
        annoyanceScore: merged.annoyanceScore ?? 0,
        lastInteractionAt: clampStr(merged.lastInteractionAt, 64) || new Date().toISOString(),
        replyDelayEnabled: merged.replyDelayEnabled ?? true,
        emergencyContactName: merged.emergencyContactName || '',
        emergencyContactPhone: merged.emergencyContactPhone || '',
        emergencyCountdownSec: merged.emergencyCountdownSec ?? 7,
        emergencyIncludeLocation: merged.emergencyIncludeLocation ?? true,
        emergencyAutoSms: merged.emergencyAutoSms ?? true,
        updatedAt: serverTimestamp(),
      });
      setProfile(merged);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${path}/profile`);
    }
  };

  const resetMood = async () => {
    const fresh: MoodState = {
      ...DEFAULT_MOOD_STATE,
      mood: 'happy',
      annoyanceScore: 0,
      lastInteractionAt: new Date().toISOString(),
      lastTriggerReason: 'manual_reset',
    };
    setMoodState(fresh);
    saveLocalMood(fresh);
    showToast('Rishita cheered right up! Mood reset to Happy.');
    if (uid && profile && navigator.onLine) {
      await saveProfile({
        mood: 'happy',
        annoyanceScore: 0,
        lastInteractionAt: fresh.lastInteractionAt,
      });
    } else {
      enqueueOfflineAction('mood_update', 'Reset mood to happy', {
        mood: 'happy',
        annoyanceScore: 0,
        lastInteractionAt: fresh.lastInteractionAt,
      });
      setOfflineQueue(getOfflineQueue());
    }
  };

  const revokeDevice = async (deviceId: string) => {
    if (!uid) return;
    const path = `users/${uid}/devices`;
    try {
      await deleteDoc(doc(db, path, deviceId));
      showToast('Device removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${deviceId}`);
    }
  };

  // CRUD helpers
  const addMemory = async (item: {
    category: MemoryItem['category'];
    content: string;
    pinned: boolean;
    source?: MemoryItem['source'];
  }) => {
    if (!uid) return;
    const id = makeDocId('mem');
    const path = `users/${uid}/memories`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: uid,
        category: item.category,
        content: clampStr(item.content, LIMITS.memoryContent),
        pinned: Boolean(item.pinned),
        source: item.source || 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Saved to personal memory.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
    }
  };

  const updateMemory = async (
    id: string,
    patch: { category: MemoryItem['category']; content: string; pinned: boolean }
  ) => {
    if (!uid) return;
    const path = `users/${uid}/memories`;
    try {
      await updateDoc(doc(db, path, id), {
        category: patch.category,
        content: clampStr(patch.content, LIMITS.memoryContent),
        pinned: Boolean(patch.pinned),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${path}/${id}`);
    }
  };

  const deleteMemory = async (id: string) => {
    if (!uid) return;
    const path = `users/${uid}/memories`;
    try {
      await deleteDoc(doc(db, path, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
    }
  };

  const addNote = async (note: {
    title: string;
    content: string;
    category: string;
    pinned: boolean;
    isChecklist: boolean;
  }) => {
    if (!uid) return;
    const id = makeDocId('note');
    const path = `users/${uid}/notes`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: uid,
        title: clampStr(note.title, LIMITS.noteTitle) || 'Untitled Note',
        content: clampStr(note.content, LIMITS.noteContent),
        category: clampStr(note.category, LIMITS.noteCategory) || 'Personal',
        pinned: Boolean(note.pinned),
        isChecklist: Boolean(note.isChecklist),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Note saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
    }
  };

  const updateNote = async (
    id: string,
    patch: { title: string; content: string; category: string; pinned: boolean; isChecklist: boolean }
  ) => {
    if (!uid) return;
    const path = `users/${uid}/notes`;
    try {
      await updateDoc(doc(db, path, id), {
        title: clampStr(patch.title, LIMITS.noteTitle) || 'Untitled Note',
        content: clampStr(patch.content, LIMITS.noteContent),
        category: clampStr(patch.category, LIMITS.noteCategory) || 'Personal',
        pinned: Boolean(patch.pinned),
        isChecklist: Boolean(patch.isChecklist),
        updatedAt: serverTimestamp(),
      });
      showToast('Note updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${path}/${id}`);
    }
  };

  const deleteNote = async (id: string) => {
    if (!uid) return;
    const path = `users/${uid}/notes`;
    try {
      await deleteDoc(doc(db, path, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
    }
  };

  const addReminder = async (item: {
    title: string;
    dueAt: string;
    priority: ReminderItem['priority'];
    repeat: ReminderItem['repeat'];
  }) => {
    if (!uid) return;
    const id = makeDocId('rem');
    const path = `users/${uid}/reminders`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: uid,
        title: clampStr(item.title, LIMITS.reminderTitle) || 'Reminder',
        dueAt: clampStr(item.dueAt, LIMITS.dueAt),
        priority: item.priority,
        repeat: item.repeat,
        completed: false,
        notified: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Reminder added.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
    }
  };

  const toggleReminder = async (r: ReminderItem) => {
    if (!uid) return;
    const path = `users/${uid}/reminders`;
    try {
      await updateDoc(doc(db, path, r.id), {
        completed: !r.completed,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${path}/${r.id}`);
    }
  };

  const deleteReminder = async (id: string) => {
    if (!uid) return;
    const path = `users/${uid}/reminders`;
    try {
      await deleteDoc(doc(db, path, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
    }
  };

  const addAutomation = async (item: Omit<AutomationItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
    if (!uid) return;
    const id = makeDocId('auto');
    const path = `users/${uid}/automations`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: uid,
        name: clampStr(item.name, LIMITS.automationName) || 'Routine',
        triggerType: item.triggerType,
        triggerValue: clampStr(item.triggerValue, LIMITS.triggerValue),
        actionType: item.actionType,
        actionValue: clampStr(item.actionValue, LIMITS.actionValue),
        enabled: Boolean(item.enabled),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Automation saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
    }
  };

  const toggleAutomation = async (item: AutomationItem) => {
    if (!uid) return;
    const path = `users/${uid}/automations`;
    try {
      await updateDoc(doc(db, path, item.id), {
        enabled: !item.enabled,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${path}/${item.id}`);
    }
  };

  const deleteAutomation = async (id: string) => {
    if (!uid) return;
    const path = `users/${uid}/automations`;
    try {
      await deleteDoc(doc(db, path, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
    }
  };

  const saveDocument = async (item: {
    title: string;
    docType: DocumentItem['docType'];
    content: string;
  }) => {
    if (!uid) return;
    const id = makeDocId('doc');
    const path = `users/${uid}/documents`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: uid,
        title: clampStr(item.title, LIMITS.docTitle) || 'Document',
        docType: item.docType,
        content: clampStr(item.content, LIMITS.docContent),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Document saved to library.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
    }
  };

  const deleteDocument = async (id: string) => {
    if (!uid) return;
    const path = `users/${uid}/documents`;
    try {
      await deleteDoc(doc(db, path, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
    }
  };

  const logEmergencyEvent = useCallback(
    async (ev: Omit<EmergencyEvent, 'id' | 'ownerId' | 'createdAt'>) => {
      if (!uid) return;
      if (!navigator.onLine) {
        enqueueOfflineAction('emergency_event', `SOS: ${ev.triggerPhrase.slice(0, 40)}`, { ...ev });
        setOfflineQueue(getOfflineQueue());
        return;
      }
      const id = makeDocId('sos');
      const path = `users/${uid}/emergencyEvents`;
      try {
        const docPayload: Record<string, unknown> = {
          ownerId: uid,
          triggerPhrase: clampStr(ev.triggerPhrase, LIMITS.emergencyTriggerPhrase) || 'Manual SOS',
          status: ev.status,
          contactName: clampStr(ev.contactName, LIMITS.emergencyContactName),
          contactPhone: clampStr(ev.contactPhone, LIMITS.emergencyContactPhone),
          smsPrepared: Boolean(ev.smsPrepared),
          source: ev.source,
          createdAt: serverTimestamp(),
        };
        if (typeof ev.lat === 'number' && typeof ev.lng === 'number') {
          docPayload.lat = ev.lat;
          docPayload.lng = ev.lng;
        }
        await setDoc(doc(db, path, id), docPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
      }
    },
    [uid]
  );

  const deleteEmergencyEvent = async (id: string) => {
    if (!uid) return;
    const path = `users/${uid}/emergencyEvents`;
    try {
      await deleteDoc(doc(db, path, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
    }
  };

  const launchEmergencyPrompt = useCallback(
    async (params: {
      triggerPhrase: string;
      reason: string;
      source: 'chat' | 'voice' | 'manual_sos';
      urgentBypass?: boolean;
      override?: {
        contactName: string;
        contactPhone: string;
        countdownSec: number;
        includeLocation: boolean;
        autoSms: boolean;
        isTestRun?: boolean;
      };
    }) => {
      playChime('alarm');
      const includeLocation =
        params.override?.includeLocation ?? profile?.emergencyIncludeLocation ?? true;
      const loc = includeLocation ? await captureLastKnownLocation(3500) : null;
      setActiveEmergency({
        triggerPhrase: params.triggerPhrase,
        reason: params.reason,
        source: params.source,
        contactName: params.override?.contactName ?? profile?.emergencyContactName ?? '',
        contactPhone: params.override?.contactPhone ?? profile?.emergencyContactPhone ?? '',
        countdownSec: params.override?.countdownSec ?? profile?.emergencyCountdownSec ?? 7,
        urgentBypass: Boolean(params.urgentBypass),
        includeLocation,
        autoSms: params.override?.autoSms ?? profile?.emergencyAutoSms ?? true,
        location: loc,
        ownerName: profile?.ownerNickname || 'Papa',
        isTestRun: Boolean(params.override?.isTestRun),
      });
    },
    [profile]
  );

  const syncOfflineQueue = useCallback(async () => {
    if (!uid || !navigator.onLine) {
      if (!navigator.onLine) showToast('Still offline — queue will sync when internet returns.');
      return;
    }
    const items = getOfflineQueue();
    if (items.length === 0) return;
    let synced = 0;
    for (const item of [...items].reverse()) {
      try {
        if (item.type === 'note') {
          await addNote({
            title: String(item.payload.title || 'Offline Note'),
            content: String(item.payload.content || ''),
            category: String(item.payload.category || 'Offline'),
            pinned: false,
            isChecklist: false,
          });
        } else if (item.type === 'reminder') {
          await addReminder({
            title: String(item.payload.title || 'Offline Reminder'),
            dueAt: String(item.payload.dueAt || ''),
            priority: (item.payload.priority as ReminderItem['priority']) || 'medium',
            repeat: (item.payload.repeat as ReminderItem['repeat']) || 'none',
          });
        } else if (item.type === 'memory') {
          await addMemory({
            category: (item.payload.category as MemoryItem['category']) || 'fact',
            content: String(item.payload.content || ''),
            pinned: Boolean(item.payload.pinned),
            source: 'chat',
          });
        } else if (item.type === 'emergency_event') {
          await logEmergencyEvent({
            triggerPhrase: String(item.payload.triggerPhrase || 'SOS'),
            status: 'queued_offline',
            contactName: String(item.payload.contactName || ''),
            contactPhone: String(item.payload.contactPhone || ''),
            lat: typeof item.payload.lat === 'number' ? item.payload.lat : undefined,
            lng: typeof item.payload.lng === 'number' ? item.payload.lng : undefined,
            smsPrepared: Boolean(item.payload.smsPrepared),
            source: (item.payload.source as EmergencyEvent['source']) || 'manual_sos',
          });
        } else if (item.type === 'mood_update' && profile) {
          await updateDoc(doc(db, `users/${uid}/private`, 'profile'), {
            mood: String(item.payload.mood || 'normal'),
            annoyanceScore: Number(item.payload.annoyanceScore) || 0,
            lastInteractionAt: String(item.payload.lastInteractionAt || new Date().toISOString()),
            updatedAt: serverTimestamp(),
          });
        }
        removeOfflineAction(item.id);
        synced += 1;
      } catch {
        // leave item queued for retry
      }
    }
    setOfflineQueue(getOfflineQueue());
    if (synced > 0) {
      showToast(`Synced ${synced} offline item${synced > 1 ? 's' : ''} to Firestore.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, profile, logEmergencyEvent, showToast]);

  useEffect(() => {
    const handleOnline = () => {
      syncOfflineQueue().catch(() => {});
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [syncOfflineQueue]);

  // Voice helper (always clears speaking state even on unexpected errors)
  const speakWithProfile = useCallback(
    async (text: string, customProfile?: UserProfile, msgId?: string) => {
      const p = customProfile || profile;
      if (!p) return;
      isSpeakingRef.current = true;
      setSpeakingMsgId(msgId || 'voice_live');
      try {
        await speakText({
          text,
          language: p.language,
          voiceName: p.voiceName,
          voiceStyle: p.voiceStyle,
          useVoiceDesign: p.useVoiceDesign,
          ttsEngine: p.ttsEngine,
          mood: moodState.mood,
          onFallbackNotice: (notice) => {
            showToast(notice);
            addMicLog('warn', 'TTS_FALLBACK', notice);
          },
          onEnd: () => {
            isSpeakingRef.current = false;
            setSpeakingMsgId(null);
          },
        });
      } catch (err) {
        isSpeakingRef.current = false;
        setSpeakingMsgId(null);
        const msg = err instanceof Error ? err.message : 'Speech playback error.';
        addMicLog('error', 'TTS_ERROR', msg);
      }
    },
    [profile, moodState.mood, showToast, addMicLog]
  );

  // Conversations & Real Gemini AI Brain
  const createNewConversation = async (firstTitle?: string): Promise<string | null> => {
    if (!uid) return null;
    const id = makeDocId('conv');
    const path = `users/${uid}/conversations`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: uid,
        title: clampStr(firstTitle || 'New conversation', LIMITS.convTitle),
        language: profile?.language || 'auto',
        messageCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveConvId(id);
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${id}`);
      return null;
    }
  };

  const deleteConversation = async (convId: string) => {
    if (!uid) return;
    const path = `users/${uid}/conversations`;
    try {
      await deleteDoc(doc(db, path, convId));
      if (activeConvId === convId) setActiveConvId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${convId}`);
    }
  };

  const sendMessage = useCallback(
    async (text: string, webSearch = false, languageOverride?: LanguageCode): Promise<string> => {
      if (!uid || !profile) return '';

      // 1. Emergency distress check ALWAYS bypasses reply delay and sulking!
      const sos = detectEmergencyTrigger(text);
      if (sos.triggered) {
        const calmed: MoodState = {
          ...moodState,
          mood: 'normal',
          annoyanceScore: 0,
          lastInteractionAt: new Date().toISOString(),
          lastTriggerReason: 'emergency_override',
        };
        setMoodState(calmed);
        saveLocalMood(calmed);
        await launchEmergencyPrompt({
          triggerPhrase: sos.phrase,
          reason: sos.reason,
          source: section === 'voice' ? 'voice' : 'chat',
          urgentBypass: sos.urgentBypass,
        });
        return `${profile.ownerNickname}! I heard an emergency — opening the safety countdown right now!`;
      }

      // 2. Evaluate 5-year-old mood state machine & realistic reply delay
      const moodEval = evaluateMoodInteraction(moodState, text, {
        replyDelayEnabled: profile.replyDelayEnabled ?? true,
        wasInterrupted: Boolean(speakingMsgId),
      });
      setMoodState(moodEval.nextState);
      saveLocalMood(moodEval.nextState);
      setWaitingPhase(moodEval.waitingPhase);
      setSending(true);
      const startedAt = Date.now();

      try {
        // Persist mood state to profile (or queue offline)
        if (navigator.onLine) {
          updateDoc(doc(db, `users/${uid}/private`, 'profile'), {
            mood: moodEval.nextState.mood,
            annoyanceScore: moodEval.nextState.annoyanceScore,
            lastInteractionAt: moodEval.nextState.lastInteractionAt,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else {
          enqueueOfflineAction('mood_update', `Mood: ${moodEval.nextState.mood}`, {
            mood: moodEval.nextState.mood,
            annoyanceScore: moodEval.nextState.annoyanceScore,
            lastInteractionAt: moodEval.nextState.lastInteractionAt,
          });
          setOfflineQueue(getOfflineQueue());
        }

        // Offline deterministic intent router fallback
        if (!navigator.onLine) {
          const offlineRes = matchOfflineCommand(text, profile.ownerNickname, moodEval.nextState.mood);
          setOfflineQueue(getOfflineQueue());
          const elapsed = Date.now() - startedAt;
          const waitLeft = Math.min(1800, Math.max(0, moodEval.replyDelayMs - elapsed));
          if (waitLeft > 0) await new Promise((r) => window.setTimeout(r, waitLeft));
          showToast(offlineRes.reply);
          return offlineRes.reply;
        }

        let convId = activeConvId;
        if (!convId) {
          convId = await createNewConversation(text.slice(0, 60));
          if (!convId) return '';
        }

        const userMsgId = makeDocId('msg');
        const msgPath = `users/${uid}/conversations/${convId}/messages`;
        await setDoc(doc(db, msgPath, userMsgId), {
          ownerId: uid,
          role: 'user',
          text: clampStr(text, LIMITS.messageText),
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, `users/${uid}/conversations`, convId), {
          messageCount: increment(1),
          updatedAt: serverTimestamp(),
        });

        const historyPayload = messages.slice(-14).map((m) => ({
          role: m.role,
          text: m.text,
        }));

        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            memories: memories.map((m) => ({
              category: m.category,
              content: m.content,
              pinned: m.pinned,
            })),
            language: languageOverride || profile.language,
            ownerNickname: profile.ownerNickname,
            customInstructions: profile.customInstructions,
            webSearch,
            currentTimeIso: new Date().toISOString(),
            moodState: {
              mood: moodEval.nextState.mood,
              annoyanceScore: moodEval.nextState.annoyanceScore,
              lastTriggerReason: moodEval.triggerReason,
            },
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          actions?: AssistantAction[];
          sources?: ChatSource[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'Gemini AI request failed.');
        }

        // Enforce realistic 5-year-old delayed reply (longer when pouting/sulking)
        const elapsed = Date.now() - startedAt;
        const remainingDelay = Math.max(0, moodEval.replyDelayMs - elapsed);
        if (remainingDelay > 0) {
          await new Promise((r) => window.setTimeout(r, remainingDelay));
        }

        const replyText = data.reply || `Hey ${profile.ownerNickname}!`;
        const aiMsgId = makeDocId('msg');

        if ((data.sources && data.sources.length > 0) || (data.actions && data.actions.length > 0)) {
          setMetaByMsgId((prev) => ({
            ...prev,
            [aiMsgId]: {
              sources: data.sources,
              actions: (data.actions || []).map((a) => ({ ...a, status: 'pending' })),
            },
          }));
        }

        await setDoc(doc(db, msgPath, aiMsgId), {
          ownerId: uid,
          role: 'assistant',
          text: clampStr(replyText, LIMITS.messageText),
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, `users/${uid}/conversations`, convId), {
          messageCount: increment(1),
          updatedAt: serverTimestamp(),
        });

        if (profile.autoSpeak && section === 'chat') {
          speakWithProfile(replyText, profile, aiMsgId).catch(() => {});
        }
        return replyText;
      } catch (err) {
        const offlineRes = matchOfflineCommand(text, profile.ownerNickname, moodEval.nextState.mood);
        setOfflineQueue(getOfflineQueue());
        const msg = err instanceof Error ? err.message : offlineRes.reply;
        showToast(!navigator.onLine ? offlineRes.reply : msg);
        return !navigator.onLine ? offlineRes.reply : msg;
      } finally {
        setSending(false);
      }
    },
    [
      uid,
      profile,
      activeConvId,
      messages,
      memories,
      section,
      moodState,
      speakingMsgId,
      launchEmergencyPrompt,
      showToast,
      speakWithProfile,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  // Execute agent function-call action cards safely
  const executeAction = async (msgId: string, action: AssistantAction) => {
    const run = async () => {
      const p = action.payload;
      if (action.type === 'create_note') {
        await addNote({
          title: String(p.title || 'Note'),
          content: String(p.content || ''),
          category: String(p.category || 'Personal'),
          pinned: false,
          isChecklist: false,
        });
      } else if (action.type === 'create_reminder') {
        await addReminder({
          title: String(p.title || 'Reminder'),
          dueAt: String(p.dueAt || ''),
          priority: (p.priority as ReminderItem['priority']) || 'medium',
          repeat: (p.repeat as ReminderItem['repeat']) || 'none',
        });
      } else if (action.type === 'save_memory') {
        await addMemory({
          category: (p.category as MemoryItem['category']) || 'fact',
          content: String(p.content || ''),
          pinned: Boolean(p.pinned),
          source: 'chat',
        });
      } else if (action.type === 'create_automation') {
        await addAutomation({
          name: String(p.name || 'Routine'),
          triggerType: (p.triggerType as AutomationItem['triggerType']) || 'manual',
          triggerValue: String(p.triggerValue || ''),
          actionType: (p.actionType as AutomationItem['actionType']) || 'speak',
          actionValue: String(p.actionValue || ''),
          enabled: true,
        });
      } else if (action.type === 'draft_document') {
        await saveDocument({
          title: String(p.title || 'Draft Document'),
          docType: (p.docType as DocumentItem['docType']) || 'pdf',
          content: String(p.content || ''),
        });
      } else if (action.type === 'request_device_action') {
        const act = String(p.action || '');
        const target = String(p.target || '');
        if (act === 'call') window.location.href = `tel:${encodeURIComponent(target)}`;
        else if (act === 'sms') window.location.href = `sms:${encodeURIComponent(target)}`;
        else if (act === 'email') window.location.href = `mailto:${encodeURIComponent(target)}`;
        else if (act === 'maps') {
          const a = document.createElement('a');
          a.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`;
          a.target = '_blank';
          a.rel = 'noreferrer';
          a.click();
        } else if (act === 'open_url') {
          const safeUrl = target.startsWith('http') ? target : `https://${target}`;
          const a = document.createElement('a');
          a.href = safeUrl;
          a.target = '_blank';
          a.rel = 'noreferrer';
          a.click();
        } else if (act === 'notify') {
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Hey Papa!', { body: target, icon: '/pwa-192x192.png' });
          } else {
            showToast(target);
          }
        } else {
          showToast('That control requires the native Android companion app (see Device Control).');
        }
      }

      setMetaByMsgId((prev) => {
        const entry = prev[msgId];
        if (!entry) return prev;
        return {
          ...prev,
          [msgId]: {
            ...entry,
            actions: entry.actions?.map((a) =>
              a.id === action.id ? { ...a, status: 'completed' } : a
            ),
          },
        };
      });
    };

    if (action.requiresConfirmation && (profile?.requireActionConfirmation ?? true)) {
      setPendingConfirm({
        title: action.title,
        description: action.summary || 'Approve this action before Rishita runs it.',
        onConfirm: async () => {
          await run();
          setPendingConfirm(null);
        },
      });
    } else {
      await run();
    }
  };

  const dismissAction = (msgId: string, actionId: string) => {
    setMetaByMsgId((prev) => {
      const entry = prev[msgId];
      if (!entry) return prev;
      return {
        ...prev,
        [msgId]: {
          ...entry,
          actions: entry.actions?.map((a) =>
            a.id === actionId ? { ...a, status: 'dismissed' } : a
          ),
        },
      };
    });
  };

  // Run Automation immediately
  const runAutomation = async (auto: AutomationItem) => {
    if (auto.actionType === 'speak') {
      await speakWithProfile(auto.actionValue);
    } else if (auto.actionType === 'notify') {
      playChime('done');
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(auto.name, { body: auto.actionValue, icon: '/pwa-192x192.png' });
      }
      showToast(auto.actionValue);
    } else if (auto.actionType === 'ai_brief') {
      setSection('chat');
      await sendMessage(auto.actionValue, true);
    } else if (auto.actionType === 'open_url') {
      const safe = auto.actionValue.startsWith('http') ? auto.actionValue : `https://${auto.actionValue}`;
      const a = document.createElement('a');
      a.href = safe;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.click();
    }
  };

  // Safely stop active wake-word recognizer and clear pending restart timers
  const stopWakeRecognizerOnly = useCallback(() => {
    if (wakeRestartTimerRef.current !== null) {
      window.clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
    const rec = wakeRecRef.current;
    wakeRecRef.current = null;
    if (rec) {
      rec.onend = null;
      rec.onerror = null;
      rec.onresult = null;
      rec.onstart = null;
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        rec.abort?.();
      } catch {
        // ignore
      }
    }
  }, []);

  // Foreground "Hey Rishita" Wake Word Engine with collision arbitration
  const startWakeWordLoop = useCallback(() => {
    if (!wakeActiveRef.current || wakeFatalErrorRef.current) return;
    if (voiceInputActiveRef.current) {
      setWakeWordStatus('paused_for_voice');
      return;
    }
    if (isSpeakingRef.current) {
      setWakeWordStatus('paused_for_tts');
      return;
    }

    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      wakeActiveRef.current = false;
      setWakeWordActive(false);
      setWakeWordStatus('error');
      const msg = isInsideIframe()
        ? 'SpeechRecognition is unavailable in this preview browser. Use the Gemini Mic recorder in Voice/Chat.'
        : 'Web Speech API is not supported in this browser. Try Chrome on Android or Desktop.';
      setWakeWordError(msg);
      addMicLog('error', 'WAKE_UNSUPPORTED', msg);
      return;
    }

    stopWakeRecognizerOnly();

    try {
      const rec = new SpeechRec();
      const targetLang = profile?.language === 'hi' ? 'hi' : profile?.language === 'en' ? 'en' : 'bn';
      rec.lang = toBcp47(targetLang);
      rec.continuous = true;
      rec.interimResults = false;

      rec.onstart = () => {
        if (!wakeActiveRef.current) return;
        setWakeWordStatus('listening');
        setWakeWordError(null);
        addMicLog('ok', 'WAKE_LISTENING', `Listening for “Hey Rishita” (${rec.lang}).`);
      };

      rec.onresult = async (ev) => {
        if (!wakeActiveRef.current || voiceInputActiveRef.current || isSpeakingRef.current) return;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          if (!ev.results[i].isFinal) continue;
          const phrase = ev.results[i][0].transcript;
          if (isWakeWordMatch(phrase)) {
            addMicLog('ok', 'WAKE_TRIGGERED', `Detected wake word in: "${phrase}"`);
            playChime('wake');
            const cmd = extractCommandAfterWakeWord(phrase);
            stopWakeRecognizerOnly();
            if (cmd.length > 2 && sendMessageRef.current) {
              showToast(`Hey ${profile?.ownerNickname || 'Papa'}! Heard: "${cmd}"`);
              setSection('chat');
              await sendMessageRef.current(cmd, false);
            } else {
              showToast(`Hey ${profile?.ownerNickname || 'Papa'}! I am listening.`);
              setSection('voice');
              await speakWithProfile(`Hey ${profile?.ownerNickname || 'Papa'}! হ্যাঁ, বলুন!`);
            }
            return;
          }
        }
      };

      rec.onerror = (ev) => {
        const errCode = ev.error || 'unknown';
        if (errCode === 'no-speech' || errCode === 'aborted') {
          // Non-fatal; allow clean backoff restart in onend
          return;
        }
        const classified = classifyMicError(errCode);
        if (
          errCode === 'not-allowed' ||
          errCode === 'service-not-allowed' ||
          errCode === 'audio-capture'
        ) {
          wakeFatalErrorRef.current = true;
          wakeActiveRef.current = false;
          setWakeWordActive(false);
          setWakeWordStatus('error');
          setWakeWordError(classified.message);
          addMicLog('error', `WAKE_${classified.code.toUpperCase()}`, classified.message);
          stopWakeRecognizerOnly();
          showToast(classified.message);
        } else {
          addMicLog('warn', `WAKE_${classified.code.toUpperCase()}`, classified.message);
        }
      };

      rec.onend = () => {
        if (wakeRestartTimerRef.current !== null) {
          window.clearTimeout(wakeRestartTimerRef.current);
          wakeRestartTimerRef.current = null;
        }
        if (
          wakeActiveRef.current &&
          !wakeFatalErrorRef.current &&
          !voiceInputActiveRef.current &&
          !isSpeakingRef.current
        ) {
          wakeRestartTimerRef.current = window.setTimeout(() => {
            startWakeWordLoop();
          }, 900);
        }
      };

      wakeRecRef.current = rec;
      setWakeWordStatus('starting');
      rec.start();
    } catch (err) {
      const classified = classifyMicError(err);
      wakeFatalErrorRef.current = true;
      wakeActiveRef.current = false;
      setWakeWordActive(false);
      setWakeWordStatus('error');
      setWakeWordError(classified.message);
      addMicLog('error', `WAKE_${classified.code.toUpperCase()}`, classified.message);
    }
  }, [
    profile?.language,
    profile?.ownerNickname,
    showToast,
    speakWithProfile,
    stopWakeRecognizerOnly,
    addMicLog,
  ]);

  // Synchronize wake-word pause/resume whenever voice capture or TTS state changes
  useEffect(() => {
    voiceInputActiveRef.current = voiceInputActive;
    isSpeakingRef.current = Boolean(speakingMsgId);

    if (!wakeActiveRef.current) return;

    if (voiceInputActive) {
      if (wakeRecRef.current || wakeRestartTimerRef.current !== null) {
        stopWakeRecognizerOnly();
        setWakeWordStatus('paused_for_voice');
        addMicLog('info', 'WAKE_PAUSED_VOICE', 'Wake word paused while active microphone is in use.');
      }
      return;
    }

    if (speakingMsgId) {
      if (wakeRecRef.current || wakeRestartTimerRef.current !== null) {
        stopWakeRecognizerOnly();
        setWakeWordStatus('paused_for_tts');
        addMicLog('info', 'WAKE_PAUSED_TTS', 'Wake word paused while Rishita is speaking.');
      }
      return;
    }

    if (!wakeRecRef.current && !wakeFatalErrorRef.current) {
      if (wakeRestartTimerRef.current !== null) window.clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = window.setTimeout(() => {
        startWakeWordLoop();
      }, 650);
    }
  }, [voiceInputActive, speakingMsgId, stopWakeRecognizerOnly, startWakeWordLoop, addMicLog]);

  const toggleWakeWord = async () => {
    if (wakeWordActive) {
      wakeActiveRef.current = false;
      wakeFatalErrorRef.current = false;
      setWakeWordActive(false);
      setWakeWordStatus('off');
      setWakeWordError(null);
      stopWakeRecognizerOnly();
      addMicLog('info', 'WAKE_STOPPED', 'Hey Rishita wake word turned off.');
      showToast('Hey Rishita wake word paused.');
      return;
    }

    setWakeWordError(null);
    if (!window.isSecureContext) {
      const msg = 'HTTPS is required for wake-word listening.';
      setWakeWordStatus('error');
      setWakeWordError(msg);
      addMicLog('error', 'INSECURE_CONTEXT', msg);
      showToast(msg);
      return;
    }

    if (!wakeWordSupported) {
      const msg = isInsideIframe()
        ? 'Wake-word SpeechRecognition is unavailable in this preview browser. Open Voice tab to use Gemini Mic.'
        : 'Continuous wake word needs Chrome on Android or Desktop.';
      setWakeWordStatus('error');
      setWakeWordError(msg);
      addMicLog('warn', 'WAKE_UNSUPPORTED', msg);
      showToast(msg);
      return;
    }

    // Explicitly verify microphone permission first, then release probe track before starting SpeechRecognition
    setWakeWordStatus('starting');
    let probeStream: MediaStream | null = null;
    try {
      probeStream = await requestMicrophoneStream(10000);
      addMicLog('ok', 'MIC_PERM_GRANTED', 'Microphone permission verified for wake word.');
    } catch (err) {
      const classified = classifyMicError(err);
      setWakeWordStatus('error');
      setWakeWordError(classified.message);
      addMicLog('error', `MIC_${classified.code.toUpperCase()}`, classified.message);
      showToast(classified.message);
      return;
    } finally {
      stopMediaStream(probeStream);
    }

    wakeFatalErrorRef.current = false;
    wakeActiveRef.current = true;
    setWakeWordActive(true);
    if (voiceInputActiveRef.current) {
      setWakeWordStatus('paused_for_voice');
    } else if (isSpeakingRef.current) {
      setWakeWordStatus('paused_for_tts');
    } else {
      startWakeWordLoop();
    }
    showToast('Say “Hey Rishita” or “হে রিশিতা” anytime while this app is open.');
  };

  useEffect(() => {
    return () => {
      wakeActiveRef.current = false;
      stopWakeRecognizerOnly();
      stopSpeaking();
    };
  }, [stopWakeRecognizerOnly]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F7FA] dark:bg-[#0C0E16]">
        <div className="text-center space-y-3">
          <AvatarImg size={64} className="mx-auto" />
          <p className="text-sm text-[#5C6275] dark:text-[#939AB3]">Loading Rishita AI…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onSignIn={handleSignIn} error={authError} />;
  }

  const activeProfile = profile || DEFAULT_PROFILE(user.uid, user.email, user.displayName);

  const renderMain = () => {
    switch (section) {
      case 'home':
        return (
          <HomeDashboard
            profile={activeProfile}
            moodState={moodState}
            offlineQueueCount={offlineQueue.length}
            memories={memories}
            notes={notes}
            reminders={reminders}
            automationCount={automations.length}
            wakeWordActive={wakeWordActive}
            wakeWordStatus={wakeWordStatus}
            wakeWordError={wakeWordError}
            wakeWordSupported={wakeWordSupported}
            onToggleWakeWord={toggleWakeWord}
            onTriggerSos={() =>
              launchEmergencyPrompt({
                triggerPhrase: 'Manual SOS Button',
                reason: 'manual_sos',
                source: 'manual_sos',
              })
            }
            onNavigate={setSection}
            onQuickAsk={(prompt, web) => {
              setSection('chat');
              sendMessage(prompt, Boolean(web));
            }}
          />
        );
      case 'chat':
        return (
          <ChatView
            profile={activeProfile}
            moodState={moodState}
            waitingPhase={waitingPhase}
            conversations={conversations}
            activeConvId={activeConvId}
            messages={messages}
            sending={sending}
            speakingMsgId={speakingMsgId}
            onSelectConv={(id) => setActiveConvId(id)}
            onNewChat={() => setActiveConvId(null)}
            onDeleteConv={deleteConversation}
            onSendMessage={async (text, web, lang) => {
              await sendMessage(text, web, lang);
            }}
            onSpeakMessage={(id, text) => speakWithProfile(text, activeProfile, id)}
            onSaveMemoryFromText={(text) =>
              addMemory({ category: 'fact', content: text, pinned: false, source: 'chat' })
            }
            onExecuteAction={executeAction}
            onDismissAction={dismissAction}
            onVoiceActiveChange={setVoiceInputActive}
            onMicLog={addMicLog}
            onStopSpeaking={() => {
              stopSpeaking();
              isSpeakingRef.current = false;
              setSpeakingMsgId(null);
            }}
            onOpenMoodSettings={() => setSection('settings')}
          />
        );
      case 'voice':
        return (
          <VoiceAssistantView
            profile={activeProfile}
            moodState={moodState}
            wakeWordActive={wakeWordActive}
            wakeWordStatus={wakeWordStatus}
            wakeWordError={wakeWordError}
            wakeWordSupported={wakeWordSupported}
            onToggleWakeWord={toggleWakeWord}
            onAskVoice={(t, l) => sendMessage(t, false, l)}
            onSpeakText={(text) => speakWithProfile(text, activeProfile, 'voice_live')}
            isSpeaking={speakingMsgId === 'voice_live'}
            onVoiceActiveChange={setVoiceInputActive}
            micLogs={micLogs}
            onMicLog={addMicLog}
            onClearMicLogs={clearMicLogs}
            onStopSpeaking={() => {
              stopSpeaking();
              isSpeakingRef.current = false;
              setSpeakingMsgId(null);
            }}
            onOpenDeviceBridge={() => setSection('devices')}
          />
        );
      case 'camera':
        return (
          <CameraView
            defaultLanguage={activeProfile.language}
            onSaveToNote={async (t, c) =>
              addNote({ title: t, content: c, category: 'Camera', pinned: false, isChecklist: false })
            }
            onSaveToMemory={async (c) =>
              addMemory({ category: 'fact', content: c, pinned: false, source: 'camera' })
            }
          />
        );
      case 'memory':
        return (
          <MemoryView
            memories={memories}
            onAddMemory={addMemory}
            onUpdateMemory={updateMemory}
            onDeleteMemory={deleteMemory}
          />
        );
      case 'devices':
        return (
          <DeviceControlView
            requireConfirmation={activeProfile.requireActionConfirmation}
            offlineQueue={offlineQueue}
            onSyncOfflineQueue={syncOfflineQueue}
            onClearOfflineQueue={() => {
              clearOfflineQueue();
              setOfflineQueue([]);
              showToast('Offline queue cleared.');
            }}
            onTriggerSos={() =>
              launchEmergencyPrompt({
                triggerPhrase: 'Manual SOS Button',
                reason: 'manual_sos',
                source: 'manual_sos',
              })
            }
          />
        );
      case 'automation':
        return (
          <AutomationView
            automations={automations}
            onAdd={addAutomation}
            onToggle={toggleAutomation}
            onDelete={deleteAutomation}
            onRunNow={runAutomation}
          />
        );
      case 'notes':
        return (
          <NotesView
            notes={notes}
            language={activeProfile.language}
            onAddNote={addNote}
            onUpdateNote={updateNote}
            onDeleteNote={deleteNote}
          />
        );
      case 'reminders':
        return (
          <RemindersView
            reminders={reminders}
            onAddReminder={addReminder}
            onToggleComplete={toggleReminder}
            onDeleteReminder={deleteReminder}
          />
        );
      case 'documents':
        return (
          <DocumentsView
            documents={documents}
            language={activeProfile.language}
            onSaveDoc={saveDocument}
            onDeleteDoc={deleteDocument}
          />
        );
      case 'settings':
        return (
          <SettingsView
            profile={activeProfile}
            moodState={moodState}
            emergencyEvents={emergencyEvents}
            devices={devices}
            currentDeviceId={currentDeviceId}
            onSaveProfile={saveProfile}
            onResetMood={resetMood}
            onTestEmergency={(draft) =>
              launchEmergencyPrompt({
                triggerPhrase: 'Dry-run Safety Test',
                reason: 'manual_test',
                source: 'manual_sos',
                override: { ...draft, isTestRun: true },
              })
            }
            onDeleteEmergencyEvent={deleteEmergencyEvent}
            onTestVoice={(p) =>
              speakWithProfile(
                p.language === 'hi'
                  ? `Hey ${p.ownerNickname}! मैं रिशिता हूँ। आपकी आवाज़ सेटिंग तैयार है!`
                  : p.language === 'en'
                    ? `Hey ${p.ownerNickname}! I am Rishita, and your voice setting is ready!`
                    : `Hey ${p.ownerNickname}! আমি রিশিতা। আপনার ভয়েস সেটিং একদম তৈরি!`,
                p
              )
            }
            onRevokeDevice={revokeDevice}
            onSignOut={handleSignOut}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7FA] dark:bg-[#0C0E16] text-[#141724] dark:text-[#F1F3F9] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] sticky top-0 h-screen">
        <div className="flex items-center gap-3 px-5 h-16 border-b border-[#E4E6EE] dark:border-[#252A3D]">
          <AvatarImg size={34} />
          <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
            Rishita AI
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'text-[#5C6275] dark:text-[#939AB3] hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-[#141724] dark:hover:text-[#F1F3F9]'
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E4E6EE] dark:border-[#252A3D] flex items-center justify-between">
          <span className="text-xs text-[#5C6275] dark:text-[#939AB3] truncate max-w-[140px]">
            {activeProfile.ownerNickname || 'Papa'}
          </span>
          <button
            onClick={() => saveProfile({ theme: activeProfile.theme === 'dark' ? 'light' : 'dark' })}
            aria-label="Toggle theme"
            className="p-2 rounded-lg text-[#5C6275] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {activeProfile.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 h-14 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-[#E4E6EE] dark:border-[#252A3D] bg-white/90 dark:bg-[#141724]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <AvatarImg size={28} className="lg:hidden" />
            <span className="font-display text-sm font-semibold truncate">
              {NAV_ITEMS.find((i) => i.id === section)?.label || 'Rishita AI'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <MoodBadge moodState={moodState} compact onClick={() => setSection('settings')} />
            <button
              onClick={() =>
                launchEmergencyPrompt({
                  triggerPhrase: 'Header SOS Button',
                  reason: 'manual_sos',
                  source: 'manual_sos',
                })
              }
              title="Open Emergency Safety Countdown"
              aria-label="Emergency SOS"
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/70 px-2 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">SOS</span>
            </button>
            <button
              onClick={toggleWakeWord}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                wakeWordActive
                  ? 'bg-indigo-600 text-white'
                  : 'text-[#5C6275] dark:text-[#939AB3] hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Toggle Hey Rishita wake word"
            >
              <Mic className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{wakeWordActive ? 'Listening' : 'Wake Word'}</span>
            </button>
            <button
              onClick={() => saveProfile({ theme: activeProfile.theme === 'dark' ? 'light' : 'dark' })}
              aria-label="Toggle color theme"
              className="lg:hidden p-2 rounded-lg text-[#5C6275] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {activeProfile.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Scrollable Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto pb-20 lg:pb-6">
          {renderMain()}
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe border-t border-[#E4E6EE] dark:border-[#252A3D] bg-white/95 dark:bg-[#141724]/95 backdrop-blur-md grid grid-cols-5 items-center">
        {[
          { id: 'home' as NavSection, label: 'Home', icon: Home },
          { id: 'chat' as NavSection, label: 'Chat', icon: MessageSquare },
          { id: 'voice' as NavSection, label: 'Voice', icon: Mic },
          { id: 'camera' as NavSection, label: 'Camera', icon: Camera },
        ].map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSection(tab.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] cursor-pointer ${
                active ? 'text-indigo-600 dark:text-indigo-400' : 'text-[#5C6275] dark:text-[#939AB3]'
              }`}
            >
              <tab.icon className="h-5 w-5" />
              <span className="mt-0.5 text-[10px] font-medium">{tab.label}</span>
            </button>
          );
        })}
        <button
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center min-h-[44px] text-[#5C6275] dark:text-[#939AB3] cursor-pointer"
        >
          <Menu className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">More</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-black/45 backdrop-blur-sm">
          <div className="rounded-t-3xl bg-white dark:bg-[#141724] border-t border-[#E4E6EE] dark:border-[#252A3D] p-5 pb-8 max-h-[75vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <span className="font-display text-base font-semibold">All Tools</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {NAV_ITEMS.filter((i) => !['home', 'chat', 'voice', 'camera'].includes(i.id)).map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-medium cursor-pointer ${
                    section === item.id
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-[#E4E6EE] dark:border-[#252A3D] text-[#141724] dark:text-[#F1F3F9]'
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 max-w-sm rounded-xl bg-[#141724] dark:bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      <OfflineIndicator />

      <EmergencyCountdownModal
        prompt={activeEmergency}
        onCancel={() => {
          if (activeEmergency && !activeEmergency.isTestRun) {
            logEmergencyEvent({
              triggerPhrase: activeEmergency.triggerPhrase,
              status: 'cancelled',
              contactName: activeEmergency.contactName,
              contactPhone: activeEmergency.contactPhone,
              lat: activeEmergency.location?.lat,
              lng: activeEmergency.location?.lng,
              smsPrepared: false,
              source: activeEmergency.source,
            }).catch(() => {});
          }
          setActiveEmergency(null);
        }}
        onExecute={({ status, smsPrepared }) => {
          if (activeEmergency && !activeEmergency.isTestRun) {
            logEmergencyEvent({
              triggerPhrase: activeEmergency.triggerPhrase,
              status,
              contactName: activeEmergency.contactName,
              contactPhone: activeEmergency.contactPhone,
              lat: activeEmergency.location?.lat,
              lng: activeEmergency.location?.lng,
              smsPrepared,
              source: activeEmergency.source,
            }).catch(() => {});
          }
        }}
      />

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || 'Confirm action'}
        description={pendingConfirm?.description || ''}
        confirmLabel="Confirm & Run"
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => pendingConfirm?.onConfirm()}
      />
    </div>
  );
}
