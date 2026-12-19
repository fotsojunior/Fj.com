import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { HardHat, X } from 'lucide-react';
import type { OAuthProviderId } from '../lib/supabase';

export const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.95H1.26v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.26a12 12 0 0 0 0 10.8l4.01-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.6 4.58 1.79l3.44-3.44C17.95 1.18 15.24 0 12 0A12 12 0 0 0 1.26 6.6l4.01 3.1C6.22 6.86 8.87 4.75 12 4.75z"
    />
  </svg>
);

export const AppleLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.08zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);

interface AuthProviderButtonsProps {
  onSelectProvider: (provider: OAuthProviderId) => void | Promise<void>;
  disabled?: boolean;
}

export const AuthProviderButtons: React.FC<AuthProviderButtonsProps> = ({
  onSelectProvider,
  disabled = false,
}) => (
  <div className="space-y-3">
    <button
      type="button"
      disabled={disabled}
      onClick={() => void onSelectProvider('google')}
      className="w-full min-h-[48px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] disabled:opacity-70 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-sm"
    >
      <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
        <GoogleLogo className="w-4 h-4" />
      </span>
      <span>Continuer avec Google</span>
    </button>

    <button
      type="button"
      disabled={disabled}
      onClick={() => void onSelectProvider('apple')}
      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 hover:bg-black text-white dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900 active:scale-[0.99] disabled:opacity-70 text-sm font-semibold flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-sm"
    >
      <AppleLogo className="w-5 h-5 shrink-0" />
      <span>Continuer avec Apple (iCloud)</span>
    </button>
  </div>
);

interface AuthChoiceModalProps {
  open: boolean;
  onClose: () => void;
  onSelectProvider: (provider: OAuthProviderId) => void | Promise<void>;
}

export const AuthChoiceModal: React.FC<AuthChoiceModalProps> = ({
  open,
  onClose,
  onSelectProvider,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fj-auth-choice-title"
      onClick={onClose}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#0F2145] border border-slate-200 dark:border-white/15 shadow-2xl p-6 sm:p-7 space-y-5 text-center"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-9 shrink-0" aria-hidden="true" />
          <div className="w-14 h-14 rounded-2xl bg-[#2563EB] flex items-center justify-center shadow-md shadow-blue-600/25 mx-auto">
            <HardHat className="w-7 h-7 text-white" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <h2
            id="fj-auth-choice-title"
            className="font-display text-xl font-extrabold text-slate-900 dark:text-white"
          >
            Se connecter à FJ-Tech
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Choisissez votre compte Google ou Apple (iCloud) pour accéder à votre espace.
          </p>
        </div>

        <AuthProviderButtons
          onSelectProvider={(provider) => {
            onClose();
            return onSelectProvider(provider);
          }}
        />
      </div>
    </div>,
    document.body
  );
};
