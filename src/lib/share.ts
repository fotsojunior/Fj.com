export type ShareEntityKind = 'technician' | 'shop' | 'company';

export function buildProfileShareUrl(kind: ShareEntityKind, id: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://fj-cameroun.app';
  const params = new URLSearchParams();
  if (kind === 'technician') {
    params.set('tab', 'accueil');
    params.set('tech', id);
  } else if (kind === 'shop') {
    params.set('tab', 'boutique');
    params.set('shop', id);
  } else {
    params.set('tab', 'entreprises');
    params.set('company', id);
  }
  return `${origin}/?${params.toString()}`;
}

export function buildWhatsAppShareUrl(message: string, shareUrl: string): string {
  const fullText = `${message}\n${shareUrl}`.trim();
  return `https://wa.me/?text=${encodeURIComponent(fullText)}`;
}

export function buildFacebookShareUrl(shareUrl: string, quote?: string): string {
  const params = new URLSearchParams();
  params.set('u', shareUrl);
  if (quote) {
    params.set('quote', quote);
  }
  return `https://www.facebook.com/sharer/sharer.php?${params.toString()}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe contexts
  }

  try {
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    }
  } catch {
    return false;
  }

  return false;
}
