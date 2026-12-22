export type LanguageCode = 'auto' | 'bn' | 'hi' | 'en';
export type VoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
export type TtsEngine = 'gemini' | 'browser';
export type ThemeMode = 'light' | 'dark';
export type MoodKind = 'happy' | 'normal' | 'annoyed' | 'angry';

export type NavSection =
  | 'home'
  | 'chat'
  | 'voice'
  | 'camera'
  | 'memory'
  | 'devices'
  | 'automation'
  | 'notes'
  | 'reminders'
  | 'documents'
  | 'settings';

export interface MoodState {
  mood: MoodKind;
  annoyanceScore: number; // 0..100
  lastInteractionAt: string; // ISO string
  lastTriggerReason?: string;
  lastMessageNormalized?: string;
  repeatCount?: number;
}

export interface EmergencyEvent {
  id: string;
  ownerId: string;
  triggerPhrase: string;
  status: 'triggered' | 'cancelled' | 'dialed' | 'queued_offline';
  contactName: string;
  contactPhone: string;
  lat?: number;
  lng?: number;
  smsPrepared: boolean;
  source: 'chat' | 'voice' | 'manual_sos';
  createdAt?: unknown;
}

export interface QueuedOfflineAction {
  id: string;
  type: 'note' | 'reminder' | 'memory' | 'emergency_event' | 'mood_update';
  label: string;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
}

export interface UserProfile {
  ownerId: string;
  email?: string;
  displayName?: string;
  ownerNickname: string;
  language: LanguageCode;
  voiceName: VoiceName;
  voiceStyle?: string;
  useVoiceDesign?: boolean;
  ttsEngine: TtsEngine;
  autoSpeak: boolean;
  wakeWordEnabled: boolean;
  customInstructions?: string;
  requireActionConfirmation: boolean;
  theme: ThemeMode;
  // Persona, reply delay, and mood persistence (optional for backward compatibility)
  mood?: MoodKind;
  annoyanceScore?: number;
  lastInteractionAt?: string;
  replyDelayEnabled?: boolean;
  // Emergency safety settings (optional for backward compatibility)
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyCountdownSec?: number;
  emergencyIncludeLocation?: boolean;
  emergencyAutoSms?: boolean;
  updatedAt?: unknown;
}

export interface AuthorizedDevice {
  id: string;
  ownerId: string;
  label: string;
  platform: string;
  userAgent?: string;
  revoked: boolean;
  createdAt?: unknown;
  lastActiveAt?: unknown;
}

export interface MemoryItem {
  id: string;
  ownerId: string;
  category: 'preference' | 'fact' | 'instruction' | 'routine';
  content: string;
  pinned: boolean;
  source: 'manual' | 'chat' | 'camera';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  language: LanguageCode;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatSource {
  url: string;
  title?: string;
}

export interface AssistantAction {
  id: string;
  type:
    | 'create_note'
    | 'create_reminder'
    | 'save_memory'
    | 'create_automation'
    | 'draft_document'
    | 'request_device_action';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  requiresConfirmation: boolean;
  status?: 'pending' | 'completed' | 'dismissed';
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt?: unknown;
  sources?: ChatSource[];
  actions?: AssistantAction[];
}

export interface NoteItem {
  id: string;
  ownerId: string;
  title: string;
  content: string;
  category: string;
  pinned: boolean;
  isChecklist: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReminderItem {
  id: string;
  ownerId: string;
  title: string;
  dueAt: string;
  priority: 'low' | 'medium' | 'high';
  repeat: 'none' | 'daily' | 'weekly';
  completed: boolean;
  notified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AutomationItem {
  id: string;
  ownerId: string;
  name: string;
  triggerType: 'voice' | 'time' | 'manual';
  triggerValue: string;
  actionType: 'speak' | 'notify' | 'ai_brief' | 'open_url';
  actionValue: string;
  enabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocumentItem {
  id: string;
  ownerId: string;
  title: string;
  docType: 'pdf' | 'word' | 'excel' | 'note';
  content: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const RISHITA_AVATAR_URL = '/src/assets/images/rishita_avatar_1797938701356.jpg';
export const RISHITA_BANNER_URL = '/src/assets/images/rishita_sanctuary_banner_1797938703938.jpg';

export const DEFAULT_VOICE_STYLE =
  'Playful, sweet, innocent, simple-spoken 5-year-old Bengali girl voice speaking warmly and affectionately to her Papa';

export const DEFAULT_PROFILE = (uid: string, email?: string | null, displayName?: string | null): UserProfile => ({
  ownerId: uid,
  email: (email || '').slice(0, 180),
  displayName: (displayName || '').slice(0, 120),
  ownerNickname: 'Papa',
  language: 'auto',
  voiceName: 'Kore',
  voiceStyle: DEFAULT_VOICE_STYLE,
  useVoiceDesign: false,
  ttsEngine: 'gemini',
  autoSpeak: true,
  wakeWordEnabled: false,
  customInstructions: '',
  requireActionConfirmation: true,
  theme: 'light',
  mood: 'happy',
  annoyanceScore: 0,
  lastInteractionAt: new Date().toISOString(),
  replyDelayEnabled: true,
  emergencyContactName: '',
  emergencyContactPhone: '',
  emergencyCountdownSec: 7,
  emergencyIncludeLocation: true,
  emergencyAutoSms: true,
});
