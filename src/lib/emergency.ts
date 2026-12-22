export interface EmergencyDetection {
  triggered: boolean;
  phrase: string;
  urgentBypass: boolean;
  repeatedDistress: boolean;
  reason: string;
}

const LAST_GPS_KEY = 'rishita_last_known_gps_v1';
let recentDistressTimestamps: number[] = [];

const DISTRESS_PATTERNS = [
  // English
  /\b(help me|emergency|save me|call police|call ambulance|i am in danger|i'm in danger|in danger|accident|chest pain|heart attack|can't breathe|cannot breathe|bleeding badly|kidnap|being attacked|call for help|sos|hurt badly|fall down|need doctor now|medical emergency)\b/i,
  // Bengali + Banglish
  /(বাঁচাও|সাহায্য করো|সাহায্য কর|বিপদে আছি|বিপদ|পুলিশ ডাক|পুলিশকে কল|অ্যাম্বুলেন্স|দুর্ঘটনা|শ্বাসকষ্ট|বুক ব্যথা|হার্ট অ্যাটাক|রক্ত পড়ছে|জরুরি সাহায্য|জরুরি কল|হাসপাতাল নিয়ে চলো)/,
  /\b(bachao|bachaao|bipode achi|sahajjo koro|police dako|ambulance dako|joruri)\b/i,
  // Hindi + Hinglish
  /(बचाओ|मदद करो|खतरे में|पुलिस बुलाओ|पुलिस को कॉल|एम्बुलेंस|एक्सीडेंट|दुर्घटना|सांस नहीं|सीने में दर्द|हार्ट अटैक|खून बह रहा|इमरजेंसी|तुरंत डॉक्टर)/,
  /\b(madad karo|khatre mein|police bulao|ambulance bulao|emergency call)\b/i,
];

const URGENT_BYPASS_PATTERNS = [
  /\b(call now|skip countdown|urgent override|emergency now|immediately call|dial right now)\b/i,
  /(এখনই কল|তক্ষুনি কল|কাউন্টডাউন বন্ধ)/,
  /(अभी कॉल|तुरंत कॉल)/,
];

export function detectEmergencyTrigger(text: string): EmergencyDetection {
  const clean = (text || '').trim();
  if (!clean) {
    return { triggered: false, phrase: '', urgentBypass: false, repeatedDistress: false, reason: '' };
  }

  const urgentBypass = URGENT_BYPASS_PATTERNS.some((p) => p.test(clean));
  const matched = DISTRESS_PATTERNS.some((p) => p.test(clean));
  const shortHelpCry = /\b(help|বাঁচাও|বচাও|बचाओ|मदद)\b/i.test(clean);

  if (!matched && !shortHelpCry && !urgentBypass) {
    return { triggered: false, phrase: '', urgentBypass: false, repeatedDistress: false, reason: '' };
  }

  const now = Date.now();
  recentDistressTimestamps = recentDistressTimestamps.filter((t) => now - t <= 90000);
  if (matched || shortHelpCry || urgentBypass) {
    recentDistressTimestamps.push(now);
  }
  const repeatedDistress = recentDistressTimestamps.length >= 2;

  // Trigger on strong distress phrase, urgent override, or repeated cries for help ("help" twice)
  const triggered = matched || urgentBypass || (shortHelpCry && repeatedDistress);

  return {
    triggered,
    phrase: clean.slice(0, 180),
    urgentBypass,
    repeatedDistress,
    reason: urgentBypass
      ? 'explicit_urgent_override'
      : repeatedDistress
        ? 'repeated_distress_cry'
        : 'emergency_keyword',
  };
}

export interface GpsPoint {
  lat: number;
  lng: number;
  accuracy?: number;
  capturedAt: string;
}

export function loadLastKnownGps(): GpsPoint | null {
  try {
    const raw = localStorage.getItem(LAST_GPS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<GpsPoint>;
    if (typeof p.lat === 'number' && typeof p.lng === 'number') {
      return {
        lat: p.lat,
        lng: p.lng,
        accuracy: typeof p.accuracy === 'number' ? p.accuracy : undefined,
        capturedAt: typeof p.capturedAt === 'string' ? p.capturedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function captureLastKnownLocation(timeoutMs = 4500): Promise<GpsPoint | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(loadLastKnownGps());
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(loadLastKnownGps());
    }, timeoutMs);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        const point: GpsPoint = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy),
          capturedAt: new Date().toISOString(),
        };
        try {
          localStorage.setItem(LAST_GPS_KEY, JSON.stringify(point));
        } catch {
          // ignore
        }
        resolve(point);
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(loadLastKnownGps());
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
    );
  });
}

export function buildEmergencyTelUri(phone: string): string {
  const safe = (phone || '').replace(/[^\d+]/g, '');
  return safe ? `tel:${safe}` : '';
}

export function buildEmergencySmsUri(params: {
  phone: string;
  ownerName: string;
  triggerPhrase: string;
  location: GpsPoint | null;
}): string {
  const safe = (params.phone || '').replace(/[^\d+]/g, '');
  if (!safe) return '';
  const mapLink = params.location
    ? ` Location: https://maps.google.com/?q=${params.location.lat},${params.location.lng}`
    : ' Location unavailable.';
  const body = `EMERGENCY ALERT from Rishita AI for ${params.ownerName}. Trigger: "${params.triggerPhrase.slice(0, 80)}".${mapLink}`;
  return `sms:${safe}?body=${encodeURIComponent(body)}`;
}
