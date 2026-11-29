import React, { useEffect, useState } from 'react';
import { Check, Copy, Facebook, MessageCircle, Share2 } from 'lucide-react';
import {
  buildFacebookShareUrl,
  buildWhatsAppShareUrl,
  copyTextToClipboard,
} from '../lib/share';

interface SocialShareBarProps {
  title?: string;
  shareUrl: string;
  shareText: string;
  onNotify?: (msg: string) => void;
}

export const SocialShareBar: React.FC<SocialShareBarProps> = ({
  title = 'Partager ce profil',
  shareUrl,
  shareText,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [shareUrl]);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      onNotify?.('Lien copié dans le presse-papier.');
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      onNotify?.('Impossible de copier le lien automatiquement.');
    }
  };

  const whatsappHref = buildWhatsAppShareUrl(shareText, shareUrl);
  const facebookHref = buildFacebookShareUrl(shareUrl, shareText);

  return (
    <div className="bg-slate-50 border border-slate-200 dark:bg-[#132955] rounded-2xl p-3.5 dark:border-white/10 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <Share2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          {title}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 dark:bg-emerald-600/20 dark:hover:bg-emerald-600/30 dark:border-emerald-400/35 dark:text-emerald-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          aria-label="Partager sur WhatsApp"
        >
          <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>WhatsApp</span>
        </a>

        <a
          href={facebookHref}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-[#1877F2]/20 dark:hover:bg-[#1877F2]/30 dark:border-[#60A5FA]/35 dark:text-blue-100 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          aria-label="Partager sur Facebook"
        >
          <Facebook className="w-4 h-4 text-[#1877F2] dark:text-[#60A5FA] shrink-0" />
          <span>Facebook</span>
        </a>

        <button
          type="button"
          onClick={handleCopy}
          className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            copied
              ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-500/20 dark:border-emerald-400/40 dark:text-emerald-200'
              : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:border-white/15 dark:text-white'
          }`}
          aria-label="Copier le lien"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Lien copié !</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-slate-500 dark:text-slate-300 shrink-0" />
              <span>Copier le lien</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
