import React, { useEffect, useState } from 'react';
import { AlertTriangle, MapPin, PhoneCall, ShieldX } from 'lucide-react';
import { buildEmergencySmsUri, buildEmergencyTelUri, type GpsPoint } from '../lib/emergency';

export interface ActiveEmergencyPrompt {
  triggerPhrase: string;
  reason: string;
  source: 'chat' | 'voice' | 'manual_sos';
  contactName: string;
  contactPhone: string;
  countdownSec: number;
  urgentBypass: boolean;
  includeLocation: boolean;
  autoSms: boolean;
  location: GpsPoint | null;
  ownerName: string;
  isTestRun?: boolean;
}

interface EmergencyCountdownModalProps {
  prompt: ActiveEmergencyPrompt | null;
  onCancel: () => void;
  onExecute: (details: { status: 'dialed' | 'cancelled' | 'queued_offline'; smsPrepared: boolean }) => void;
}

export const EmergencyCountdownModal: React.FC<EmergencyCountdownModalProps> = ({
  prompt,
  onCancel,
  onExecute,
}) => {
  const [remaining, setRemaining] = useState(prompt?.countdownSec || 7);
  const [dispatched, setDispatched] = useState(false);

  const dispatchEmergency = (p: ActiveEmergencyPrompt) => {
    setDispatched(true);
    const hasPhone = Boolean(p.contactPhone.trim());
    const telUri = buildEmergencyTelUri(p.contactPhone);
    const smsUri =
      p.autoSms && hasPhone
        ? buildEmergencySmsUri({
            phone: p.contactPhone,
            ownerName: p.ownerName,
            triggerPhrase: p.triggerPhrase,
            location: p.includeLocation ? p.location : null,
          })
        : '';

    onExecute({
      status: navigator.onLine ? 'dialed' : 'queued_offline',
      smsPrepared: Boolean(smsUri),
    });

    if (!p.isTestRun && hasPhone && telUri) {
      window.location.href = telUri;
    }
  };

  useEffect(() => {
    if (!prompt) return;
    setDispatched(false);
    setRemaining(prompt.urgentBypass ? 0 : Math.max(5, Math.min(10, prompt.countdownSec)));

    if (prompt.urgentBypass) {
      dispatchEmergency(prompt);
      return;
    }

    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt]);

  useEffect(() => {
    if (prompt && !prompt.urgentBypass && remaining === 0 && !dispatched) {
      dispatchEmergency(prompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, prompt, dispatched]);

  if (!prompt) return null;

  const hasContact = Boolean(prompt.contactPhone.trim());
  const smsUri =
    prompt.autoSms && hasContact
      ? buildEmergencySmsUri({
          phone: prompt.contactPhone,
          ownerName: prompt.ownerName,
          triggerPhrase: prompt.triggerPhrase,
          location: prompt.includeLocation ? prompt.location : null,
        })
      : '';
  const telUri = buildEmergencyTelUri(prompt.contactPhone);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-3xl border border-red-300 dark:border-red-900 bg-white dark:bg-[#141724] p-6 shadow-2xl space-y-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-100 text-red-600 dark:bg-red-950/70 dark:text-red-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#141724] dark:text-[#F1F3F9]">
              {prompt.isTestRun ? 'Emergency Flow Test' : 'Emergency Safety Alert'}
            </h2>
            <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3]">
              Trigger: “{prompt.triggerPhrase}”
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-4 text-center">
          <p className="text-xs font-medium text-red-700 dark:text-red-300">
            {dispatched
              ? prompt.isTestRun
                ? 'Test complete — no real call was placed.'
                : hasContact
                  ? 'Opening dialer for emergency contact…'
                  : 'No primary emergency phone number configured.'
              : `Calling ${prompt.contactName || 'emergency contact'} in`}
          </p>
          <p className="mt-1 font-display text-5xl font-bold tabular-nums text-red-600 dark:text-red-400">
            {dispatched ? '0' : remaining}
          </p>
          <p className="mt-2 text-xs text-[#5C6275] dark:text-[#939AB3]">
            {hasContact
              ? `${prompt.contactName || 'Primary Contact'} · ${prompt.contactPhone}`
              : 'Set an emergency contact phone number in Settings > Safety.'}
          </p>
        </div>

        {prompt.includeLocation && (
          <div className="flex items-center gap-2 text-xs text-[#5C6275] dark:text-[#939AB3]">
            <MapPin className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="truncate">
              {prompt.location
                ? `GPS attached: ${prompt.location.lat.toFixed(4)}, ${prompt.location.lng.toFixed(4)}${prompt.location.accuracy ? ` (±${prompt.location.accuracy}m)` : ''}`
                : 'Last known GPS unavailable (check location permission).'}
            </span>
          </div>
        )}

        <div className="space-y-2.5">
          {!dispatched ? (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={onCancel}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-4 py-3 text-sm font-semibold text-[#141724] dark:text-[#F1F3F9] cursor-pointer"
              >
                <ShieldX className="h-4 w-4" /> Cancel
              </button>
              <button
                onClick={() => dispatchEmergency(prompt)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                <PhoneCall className="h-4 w-4" /> Call Now
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {!prompt.isTestRun && hasContact && (
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={telUri}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <PhoneCall className="h-3.5 w-3.5" /> Redial
                  </a>
                  {smsUri && (
                    <a
                      href={smsUri}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-300 dark:border-red-800 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
                    >
                      Send GPS SMS
                    </a>
                  )}
                </div>
              )}
              <button
                onClick={onCancel}
                className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-4 py-2.5 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] cursor-pointer"
              >
                Close
              </button>
            </div>
          )}
        </div>

        <p className="text-[11px] text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
          Web/PWA opens the device dialer & prefilled SMS; silent background <code>ACTION_CALL</code> requires the native Android Kotlin companion with <code>CALL_PHONE</code>.
        </p>
      </div>
    </div>
  );
};
