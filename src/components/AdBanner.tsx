import React, { useEffect, useRef, useState } from 'react';
import {
  ADSENSE_PUBLISHER_ID,
  attachAdSenseScriptMonitor,
  isAdSenseScriptBlocked,
} from '../lib/adsense';

export interface AdBannerProps {
  slotId?: string;
  variant?: 'feed' | 'modal';
  className?: string;
}

type AdRenderState = 'pending' | 'filled' | 'collapsed';

export const AdBanner: React.FC<AdBannerProps> = ({
  slotId,
  variant = 'feed',
  className = '',
}) => {
  const cleanSlotId = (slotId || '').trim();
  const [adState, setAdState] = useState<AdRenderState>(() =>
    !cleanSlotId || isAdSenseScriptBlocked() ? 'collapsed' : 'pending'
  );
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedSlotRef = useRef<string>('');

  useEffect(() => {
    if (!cleanSlotId || isAdSenseScriptBlocked()) {
      setAdState('collapsed');
      return;
    }

    const insEl = insRef.current;
    if (!insEl) return;

    let cancelled = false;
    const collapseIfUnfilled = () => {
      if (cancelled) return;
      const status = insEl.getAttribute('data-ad-status');
      if (status === 'unfilled') {
        setAdState('collapsed');
        return;
      }
      if (status === 'filled') {
        setAdState('filled');
        return;
      }
      const rect = insEl.getBoundingClientRect();
      const loaded = Boolean(window.adsbygoogle && window.adsbygoogle.loaded);
      if (loaded && rect.height >= 20) {
        setAdState('filled');
      } else {
        setAdState('collapsed');
      }
    };

    const detachScriptMonitor = attachAdSenseScriptMonitor(() => {
      if (!cancelled) setAdState('collapsed');
    });

    const observer = new MutationObserver(() => {
      if (cancelled) return;
      const status = insEl.getAttribute('data-ad-status');
      if (status === 'filled') {
        setAdState('filled');
      } else if (status === 'unfilled') {
        setAdState('collapsed');
      }
    });
    observer.observe(insEl, {
      attributes: true,
      attributeFilter: ['data-ad-status', 'style'],
      childList: true,
    });

    if (
      pushedSlotRef.current !== cleanSlotId &&
      !insEl.getAttribute('data-adsbygoogle-status')
    ) {
      pushedSlotRef.current = cleanSlotId;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        setAdState('collapsed');
        observer.disconnect();
        detachScriptMonitor();
        return;
      }
    }

    const waitMs = window.adsbygoogle && window.adsbygoogle.loaded ? 2400 : 4800;
    const checkTimer = window.setTimeout(collapseIfUnfilled, waitMs);

    return () => {
      cancelled = true;
      window.clearTimeout(checkTimer);
      observer.disconnect();
      detachScriptMonitor();
    };
  }, [cleanSlotId]);

  if (!cleanSlotId || adState === 'collapsed') {
    return null;
  }

  const isFilled = adState === 'filled';
  const containerClasses = isFilled
    ? variant === 'modal'
      ? `w-full rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-[#0E1E3F] p-3.5 text-center ${className}`.trim()
      : `w-full rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#122449] p-3.5 sm:p-4 shadow-xs dark:shadow-none ${className}`.trim()
    : `w-full overflow-hidden ${className}`.trim();

  return (
    <aside
      aria-label="Contenu sponsorisé"
      className={containerClasses}
    >
      {isFilled && (
        <p className="text-[11px] font-medium text-slate-400 dark:text-slate-400 mb-2 leading-none">
          Sponsorisé
        </p>
      )}
      <ins
        key={cleanSlotId}
        ref={insRef}
        className="adsbygoogle"
        style={{ display: 'block', width: '100%' }}
        data-ad-client={ADSENSE_PUBLISHER_ID}
        data-ad-slot={cleanSlotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
};
