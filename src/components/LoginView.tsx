import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { RISHITA_BANNER_URL } from '../types';
import { AvatarImg } from './AvatarImg';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  onSignIn: () => Promise<void>;
  error: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({ onSignIn, error }) => {
  const [loading, setLoading] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);

  const handleLogin = async () => {
    setLoading(true);
    try {
      await onSignIn();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F7F7FA] dark:bg-[#0C0E16] flex flex-col lg:flex-row">
      {/* Visual Sanctuary Half */}
      <div className="relative hidden lg:flex lg:w-1/2 xl:w-[56%] items-end overflow-hidden bg-[#141724]">
        {!bannerFailed ? (
          <img
            src={RISHITA_BANNER_URL}
            alt="Rishita AI Sanctuary"
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-indigo-950 via-slate-900 to-violet-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0C0E16]/85 via-[#0C0E16]/35 to-transparent" />
        <div className="relative z-10 max-w-xl p-12 text-white">
          <p className="text-xs font-medium tracking-wide text-indigo-200">
            Private Personal Assistant · Bengali · Hindi · English
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold leading-tight text-balance">
            Hey Papa! I am Rishita, ready to help you every day.
          </h1>
          <p className="mt-4 text-sm text-slate-200/90 leading-relaxed">
            Your private workspace for natural multilingual voice conversation, long-term memory, AI camera OCR, smart automation, reminders, notes, and documents—synced securely across your personal devices.
          </p>
        </div>
      </div>

      {/* Sign-In Panel */}
      <div className="flex flex-1 items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-4">
            <AvatarImg size={64} className="ring-2 ring-indigo-100 dark:ring-indigo-900/50" />
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#141724] dark:text-[#F1F3F9]">
                Rishita AI
              </h2>
              <p className="text-sm text-[#5C6275] dark:text-[#939AB3]">
                Personal assistant for Papa
              </p>
            </div>
          </div>

          <div className="mt-8 rounded-2xl bg-white dark:bg-[#141724] border border-[#E4E6EE] dark:border-[#252A3D] p-7">
            <div className="flex items-center gap-2 text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">
              <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Private owner-only account</span>
            </div>

            <h3 className="mt-3 font-display text-xl font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Sign in to continue
            </h3>
            <p className="mt-2 text-sm text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
              Your conversations, personal memories, notes, reminders, and documents are isolated strictly to your Google account.
            </p>

            {error && (
              <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              onClick={handleLogin}
              disabled={loading}
              className="mt-6 w-full flex items-center justify-center gap-3 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <svg className="h-4 w-4 bg-white rounded-full p-0.5 shrink-0" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
                <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z" />
                <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
              </svg>
              {loading ? 'Opening Google sign-in…' : 'Continue with Google'}
            </button>

            <div className="mt-4">
              <PWAInstallButton variant="full" />
            </div>

            <div className="mt-6 pt-5 border-t border-[#E4E6EE] dark:border-[#252A3D] flex items-start gap-2.5 text-xs text-[#5C6275] dark:text-[#939AB3]">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                No public registration or shared access. Sensitive phone actions always ask for confirmation before running.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
