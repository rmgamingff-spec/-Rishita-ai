import type { MoodKind, QueuedOfflineAction } from '../types';
import { detectLanguageFromText } from './validation';

const QUEUE_KEY = 'rishita_offline_queue_v1';

export function getOfflineQueue(): QueuedOfflineAction[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: QueuedOfflineAction[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // ignore quota errors
  }
}

export function enqueueOfflineAction(
  type: QueuedOfflineAction['type'],
  label: string,
  payload: Record<string, unknown>
): QueuedOfflineAction {
  const item: QueuedOfflineAction = {
    id: `offq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    label,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const next = [item, ...getOfflineQueue()].slice(0, 100);
  saveOfflineQueue(next);
  return item;
}

export function removeOfflineAction(id: string) {
  saveOfflineQueue(getOfflineQueue().filter((x) => x.id !== id));
}

export function clearOfflineQueue() {
  saveOfflineQueue([]);
}

export interface ParsedDeviceCommand {
  command:
    | 'open_app'
    | 'close_app'
    | 'toggle_flashlight'
    | 'toggle_wifi'
    | 'set_volume'
    | 'set_alarm'
    | 'set_reminder'
    | 'call_contact'
    | 'send_sms'
    | 'open_maps'
    | 'none';
  target: string;
  value?: string | number | boolean;
  label: string;
  requiresConfirmation: boolean;
  nativeOnly: boolean;
  webUri?: string;
  kotlinCall: string;
}

const APP_PACKAGES: Record<string, string> = {
  whatsapp: 'com.whatsapp',
  youtube: 'com.google.android.youtube',
  chrome: 'com.android.chrome',
  camera: 'com.android.camera',
  maps: 'com.google.android.apps.maps',
  settings: 'com.android.settings',
  phone: 'com.android.dialer',
  gmail: 'com.google.android.gm',
  calculator: 'com.google.android.calculator',
};

export function parseDeviceCommand(text: string): ParsedDeviceCommand {
  const raw = (text || '').trim();
  const lower = raw.toLowerCase();

  // Flashlight
  if (/(flashlight|torch|টর্চ|ফ্ল্যাশলাইট|टॉर्च)/i.test(lower)) {
    const turnOff = /(off|বন্ধ|बंद|stop)/i.test(lower);
    return {
      command: 'toggle_flashlight',
      target: 'torch',
      value: !turnOff,
      label: turnOff ? 'Turn off flashlight' : 'Turn on flashlight',
      requiresConfirmation: false,
      nativeOnly: true,
      kotlinCall: `bridge.toggleFlashlight(${!turnOff})`,
    };
  }

  // Wi-Fi
  if (/(wi-?fi|ওয়াইফাই|वाईफाई)/i.test(lower)) {
    const turnOff = /(off|বন্ধ|बंद|disable)/i.test(lower);
    return {
      command: 'toggle_wifi',
      target: 'wifi',
      value: !turnOff,
      label: turnOff ? 'Open Wi-Fi panel to turn off' : 'Open Wi-Fi panel to turn on',
      requiresConfirmation: true,
      nativeOnly: true,
      kotlinCall: `bridge.openWifiPanel() // Android 10+ Settings.Panel.ACTION_WIFI`,
    };
  }

  // Volume
  if (/(volume|sound|আওয়াজ|ভলিউম|वॉल्यूम)/i.test(lower)) {
    const dir = /(down|low|mute|কমাও|কম|कम)/i.test(lower)
      ? 'down'
      : /(mute|silent|চুপ|সাইলেন্ট|म्यूट)/i.test(lower)
        ? 'mute'
        : 'up';
    return {
      command: 'set_volume',
      target: 'media_volume',
      value: dir,
      label: dir === 'mute' ? 'Mute media volume' : `Turn volume ${dir}`,
      requiresConfirmation: false,
      nativeOnly: true,
      kotlinCall: `bridge.adjustVolume("${dir}")`,
    };
  }

  // Alarm
  const alarmMatch = lower.match(/(?:alarm|অ্যালার্ম|अलार्म).*?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (alarmMatch) {
    let hour = parseInt(alarmMatch[1], 10);
    const minute = alarmMatch[2] ? parseInt(alarmMatch[2], 10) : 0;
    const ampm = alarmMatch[3];
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    const label = `Set alarm for ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    return {
      command: 'set_alarm',
      target: `${hour}:${minute}`,
      value: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      label,
      requiresConfirmation: true,
      nativeOnly: true,
      kotlinCall: `bridge.setAlarm(${hour}, ${minute}, "Papa Alarm")`,
    };
  }

  // Open / Close App
  const openMatch = lower.match(/\b(?:open|launch|start|খোলো|खोलो)\s+([a-z0-9\s]{2,24})/i);
  if (openMatch) {
    const appKey = openMatch[1].trim().split(/\s+/)[0];
    const pkg = APP_PACKAGES[appKey] || `com.example.${appKey}`;
    return {
      command: 'open_app',
      target: appKey,
      value: pkg,
      label: `Open ${appKey}`,
      requiresConfirmation: false,
      nativeOnly: appKey !== 'maps',
      webUri: appKey === 'maps' ? 'https://maps.google.com' : undefined,
      kotlinCall: `bridge.launchApp("${pkg}")`,
    };
  }

  const closeMatch = lower.match(/\b(?:close|exit|stop|বন্ধ করো|बंद करो)\s+([a-z0-9\s]{2,24})/i);
  if (closeMatch) {
    const appKey = closeMatch[1].trim().split(/\s+/)[0];
    return {
      command: 'close_app',
      target: appKey,
      value: APP_PACKAGES[appKey] || appKey,
      label: `Close ${appKey} (Accessibility Home/Recents)`,
      requiresConfirmation: true,
      nativeOnly: true,
      kotlinCall: `accessibilityBridge.closeCurrentApp("${appKey}")`,
    };
  }

  // Call phone number
  const callMatch = raw.match(/(?:call|কল|कॉल)\s+(\+?[\d\-\s]{6,18})/i);
  if (callMatch) {
    const num = callMatch[1].trim();
    return {
      command: 'call_contact',
      target: num,
      label: `Call ${num}`,
      requiresConfirmation: true,
      nativeOnly: false,
      webUri: `tel:${num.replace(/[^\d+]/g, '')}`,
      kotlinCall: `bridge.placeEmergencyOrApprovedCall("${num}")`,
    };
  }

  // Maps query
  const mapsMatch = raw.match(/(?:navigate to|directions to|maps|ম্যাপে দেখাও)\s+(.{2,60})/i);
  if (mapsMatch) {
    const q = mapsMatch[1].trim();
    return {
      command: 'open_maps',
      target: q,
      label: `Open Maps for "${q}"`,
      requiresConfirmation: false,
      nativeOnly: false,
      webUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
      kotlinCall: `bridge.openMaps("${q}")`,
    };
  }

  return {
    command: 'none',
    target: '',
    label: '',
    requiresConfirmation: false,
    nativeOnly: false,
    kotlinCall: '',
  };
}

export interface OfflineIntentResult {
  reply: string;
  queuedAction?: QueuedOfflineAction;
  deviceCommand?: ParsedDeviceCommand;
}

/**
 * Deterministic offline intent router when connectivity is unavailable.
 */
export function matchOfflineCommand(
  text: string,
  ownerNickname = 'Papa',
  mood: MoodKind = 'normal'
): OfflineIntentResult {
  const clean = text.trim();
  const lang = detectLanguageFromText(clean, 'auto');
  const lower = clean.toLowerCase();

  // Check time/date
  if (/(what time|time is it|current time|কয়টা বাজে|সময়|कितने बजे|समय)/i.test(lower)) {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const reply =
      lang === 'bn'
        ? mood === 'angry'
          ? `হুহ... এখন ${now} বাজে। আমি অফলাইনে আছি।`
          : `পাপা! এখন ${now} বাজে!`
        : lang === 'hi'
          ? mood === 'angry'
            ? `हुंह... अभी ${now} बजे हैं। मैं ऑफ़लाइन हूँ।`
            : `पापा! अभी ${now} बजे हैं!`
          : mood === 'angry'
            ? `Hmph... it's ${now}. And I'm offline too.`
            : `${ownerNickname}! It's ${now} right now!`;
    return { reply };
  }

  // Queue reminder offline
  if (/^(remind me to|reminder:|মনে করিয়ে দিও|याद दिलाना)\s+/i.test(clean)) {
    const title = clean.replace(/^(remind me to|reminder:|মনে করিয়ে দিও|याद दिलाना)\s+/i, '').trim();
    const qa = enqueueOfflineAction('reminder', `Reminder: ${title.slice(0, 48)}`, {
      title,
      dueAt: '',
      priority: 'medium',
      repeat: 'none',
    });
    return {
      reply:
        lang === 'bn'
          ? `ঠিক আছে পাপা, নেট না থাকায় আমি রিমাইন্ডারটা লিখে রেখেছি: "${title}"। নেট এলেই সেভ হয়ে যাবে!`
          : `Okay ${ownerNickname}! I saved your reminder offline ("${title}") and will sync it once internet returns!`,
      queuedAction: qa,
    };
  }

  // Queue memory offline
  if (/^(remember that|remember:|মনে রেখো|याद रखो)\s+/i.test(clean)) {
    const content = clean.replace(/^(remember that|remember:|মনে রেখো|याद रखो)\s+/i, '').trim();
    const qa = enqueueOfflineAction('memory', `Memory: ${content.slice(0, 48)}`, {
      category: 'fact',
      content,
      pinned: false,
      source: 'chat',
    });
    return {
      reply:
        lang === 'bn'
          ? `মনে রাখলাম পাপা! নেট এলেই মেমোরি বক্সে তুলে দেবো।`
          : `Got it ${ownerNickname}! I kept that in my little offline notebook and will sync it later.`,
      queuedAction: qa,
    };
  }

  // Queue note offline
  if (/^(note:|save note|নোট রাখো|नोट लिखो)\s+/i.test(clean)) {
    const content = clean.replace(/^(note:|save note|নোট রাখো|नোট लिखो)\s+/i, '').trim();
    const qa = enqueueOfflineAction('note', `Note: ${content.slice(0, 48)}`, {
      title: content.slice(0, 40) || 'Offline Note',
      content,
      category: 'Offline',
      pinned: false,
      isChecklist: false,
    });
    return {
      reply: `Saved your note offline, ${ownerNickname}! I'll sync it automatically when we're back online.`,
      queuedAction: qa,
    };
  }

  // Device command check
  const cmd = parseDeviceCommand(clean);
  if (cmd.command !== 'none') {
    return {
      reply: cmd.nativeOnly
        ? `${ownerNickname}, I matched "${cmd.label}" offline! In the web/PWA preview, open Device Control to run or send it to the Kotlin companion.`
        : `${ownerNickname}, I prepared "${cmd.label}"! Open Device Control to confirm and run it.`,
      deviceCommand: cmd,
    };
  }

  // Cute offline 5-year-old fallback reply
  if (mood === 'angry') {
    return {
      reply:
        lang === 'bn'
          ? 'হুহ... নেটও নেই, আর আমার মনও ভালো নেই।'
          : lang === 'hi'
            ? 'हुंह... इंटरनेट भी नहीं है, और मैं थोड़ी नाराज़ भी हूँ।'
            : `Hmph... no internet right now, and I'm still a little sulky, ${ownerNickname}.`,
    };
  }

  if (lang === 'bn') {
    return {
      reply: `পাপা, এখন ইন্টারনেট নেই! তুমি নোট, রিমাইন্ডার বা ছোট্ট কমান্ড বললে আমি অফলাইনে জমা করে রাখবো, নেট এলেই সিঙ্ক করে দেবো!`,
    };
  }
  if (lang === 'hi') {
    return {
      reply: `पापा, अभी इंटरनेट नहीं है! तुम नोट, रिमाइंडर या छोटा कमांड बता दो—मैं ऑफ़लाइन रख लूँगी और नेट आते ही सिंक कर दूँगी!`,
    };
  }
  return {
    reply: `${ownerNickname}, I'm offline right now! I can still check the time, match device commands, detect emergencies, and queue notes, memories, or reminders until internet comes back.`,
  };
}
