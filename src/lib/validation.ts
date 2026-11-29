import React from 'react';

const formLastSubmitAt = new Map<string, number>();

export function validateCameroonPhone(rawPhone: string, required = true): string | null {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return required ? 'Veuillez indiquer votre numéro de téléphone ou WhatsApp.' : null;
  }

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('00237')) {
    digits = digits.slice(5);
  } else if (digits.startsWith('237') && digits.length >= 12) {
    digits = digits.slice(3);
  }

  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('2'))) {
    return null;
  }

  if (digits.length >= 8 && digits.length <= 15 && trimmed.startsWith('+')) {
    return null;
  }

  return 'Numéro invalide. Utilisez un format camerounais (ex : +237 6XX XX XX XX ou 6XXXXXXXX).';
}

export function validateTextRange(
  value: string,
  label: string,
  min: number,
  max: number
): string | null {
  const clean = value.trim();
  if (clean.length < min) {
    return `${label} doit contenir au moins ${min} caractères.`;
  }
  if (clean.length > max) {
    return `${label} ne doit pas dépasser ${max} caractères.`;
  }
  return null;
}

export function validatePositiveFcfa(
  rawValue: string | number,
  label: string,
  min = 0,
  max = 500_000_000
): string | null {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < min || num > max) {
    return `${label} doit être compris entre ${min.toLocaleString('fr-FR')} et ${max.toLocaleString('fr-FR')} FCFA.`;
  }
  return null;
}

/**
 * Checks hidden honeypot value and client submission cooldown to block spam bots and rapid double-submits.
 * Returns null if allowed, or a French error message if blocked.
 */
export function checkFormAntiSpam(
  formKey: string,
  honeypotValue: string,
  cooldownMs = 5000,
  stampOnPass = true
): string | null {
  if (honeypotValue.trim().length > 0) {
    return 'Envoi bloqué par la protection anti-spam.';
  }
  const now = Date.now();
  const prev = formLastSubmitAt.get(formKey) || 0;
  const elapsed = now - prev;
  if (elapsed < cooldownMs) {
    const waitSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
    return `Veuillez patienter ${waitSec} s avant d'envoyer à nouveau.`;
  }
  if (stampOnPass) {
    formLastSubmitAt.set(formKey, now);
  }
  return null;
}

export function stampFormAntiSpam(formKey: string): void {
  formLastSubmitAt.set(formKey, Date.now());
}

export function clearAntiSpamCooldown(formKey: string): void {
  formLastSubmitAt.delete(formKey);
}

interface HoneypotFieldProps {
  value: string;
  onChange: (val: string) => void;
  fieldName?: string;
}

export const HoneypotField: React.FC<HoneypotFieldProps> = ({
  value,
  onChange,
  fieldName = 'company_website',
}) =>
  React.createElement('div', {
    'aria-hidden': 'true',
    className: 'absolute -left-[9999px] w-px h-px overflow-hidden opacity-0 pointer-events-none',
  },
    React.createElement('label', { htmlFor: `hp-${fieldName}` }, 'Ne pas remplir'),
    React.createElement('input', {
      id: `hp-${fieldName}`,
      type: 'text',
      name: fieldName,
      tabIndex: -1,
      autoComplete: 'off',
      value,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
    })
  );
