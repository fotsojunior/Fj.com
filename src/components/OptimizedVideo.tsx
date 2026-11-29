import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Loader2, RotateCcw } from 'lucide-react';
import { sanitizeMediaUrl } from '../lib/url';

interface OptimizedVideoProps {
  src?: string | null;
  poster?: string | null;
  className?: string;
  containerClassName?: string;
  controls?: boolean;
  muted?: boolean;
  loop?: boolean;
  playsInline?: boolean;
  autoPlayWhenVisible?: boolean;
  forceAttachSrc?: boolean;
  paused?: boolean;
  threshold?: number;
  rootMargin?: string;
  skeletonLabel?: string;
  ariaLabel?: string;
  videoRef?: React.RefCallback<HTMLVideoElement | null> | React.MutableRefObject<HTMLVideoElement | null>;
  onVisibilityChange?: (isVisible: boolean) => void;
  onAutoMute?: () => void;
  onTimeUpdate?: React.ReactEventHandler<HTMLVideoElement>;
  onEnded?: () => void;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

export const OptimizedVideo: React.FC<OptimizedVideoProps> = ({
  src,
  poster,
  className = 'w-full h-full object-contain bg-black',
  containerClassName = 'relative w-full overflow-hidden bg-black',
  controls = true,
  muted = false,
  loop = false,
  playsInline = true,
  autoPlayWhenVisible = false,
  forceAttachSrc = false,
  paused = false,
  threshold = 0.35,
  rootMargin = '180px 0px',
  skeletonLabel = 'Chargement vidéo...',
  ariaLabel,
  videoRef,
  onVisibilityChange,
  onAutoMute,
  onTimeUpdate,
  onEnded,
  onClick,
}) => {
  const safeSrc = sanitizeMediaUrl(src);
  const safePoster = sanitizeMediaUrl(poster);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);

  const [nearViewport, setNearViewport] = useState(forceAttachSrc);
  const [inViewport, setInViewport] = useState(forceAttachSrc);
  const [isReady, setIsReady] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorReason, setErrorReason] = useState<'missing' | 'playback' | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const setMergedVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      internalVideoRef.current = el;
      if (!videoRef) return;
      if (typeof videoRef === 'function') {
        videoRef(el);
      } else {
        videoRef.current = el;
      }
    },
    [videoRef]
  );

  // Reset ready/error state when video source changes
  useEffect(() => {
    setIsReady(false);
    setIsBuffering(false);
    setHasError(false);
    setErrorReason(null);
    setRetryCount(0);
  }, [safeSrc]);

  useEffect(() => {
    setPosterFailed(false);
  }, [safePoster]);

  const tryAutoPlay = useCallback(
    (el: HTMLVideoElement | null) => {
      if (!el || !autoPlayWhenVisible || !inViewport || paused || !safeSrc || !nearViewport) {
        return;
      }
      if (!el.paused) return;
      el.play().catch((err) => {
        const isNotAllowed = err instanceof Error && err.name === 'NotAllowedError';
        if (isNotAllowed && !el.muted) {
          el.muted = true;
          onAutoMute?.();
          el.play().catch(() => {});
        }
      });
    },
    [autoPlayWhenVisible, inViewport, nearViewport, onAutoMute, paused, safeSrc]
  );

  // IntersectionObserver for lazy metadata attach, offscreen decoder release & auto-pause offscreen
  useEffect(() => {
    if (forceAttachSrc) {
      setNearViewport(true);
    }
    const target = containerRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      setInViewport(true);
      return;
    }

    const nearObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setNearViewport(true);
          } else if (!forceAttachSrc) {
            const el = internalVideoRef.current;
            // Free mobile hardware video decoders once scrolled far offscreen while paused
            if (!el || el.paused) {
              setNearViewport(false);
              setIsReady(false);
              setIsBuffering(false);
            }
          }
        }
      },
      { rootMargin: forceAttachSrc ? rootMargin : '480px 0px' }
    );
    nearObserver.observe(target);

    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const visible = entry.isIntersecting && entry.intersectionRatio >= threshold;
          setInViewport(visible);
          onVisibilityChange?.(visible);
        }
      },
      { threshold: [0, threshold, 0.75] }
    );
    visibilityObserver.observe(target);

    return () => {
      nearObserver.disconnect();
      visibilityObserver.disconnect();
    };
  }, [forceAttachSrc, rootMargin, threshold, onVisibilityChange]);

  // Sync muted state reliably on existing <video> element
  useEffect(() => {
    const el = internalVideoRef.current;
    if (el && el.muted !== muted) {
      el.muted = muted;
    }
  }, [muted]);

  // Play/pause synchronized with viewport visibility
  useEffect(() => {
    const el = internalVideoRef.current;
    if (!el) return;

    if (!inViewport || paused) {
      if (!el.paused) {
        el.pause();
      }
      setIsBuffering(false);
      return;
    }

    tryAutoPlay(el);
  }, [inViewport, paused, tryAutoPlay]);

  const effectiveSrc = nearViewport || forceAttachSrc ? safeSrc : undefined;

  useEffect(() => {
    const el = internalVideoRef.current;
    if (el && effectiveSrc && el.readyState >= 2) {
      setIsReady(true);
      setIsBuffering(false);
    }
  }, [effectiveSrc, retryCount]);

  const showSkeleton = Boolean(safeSrc) && !hasError && (!isReady || (isBuffering && !paused));

  const handleVideoError = () => {
    if (!effectiveSrc) return;
    setHasError(true);
    setIsBuffering(false);
    if (effectiveSrc.startsWith('/api/media/')) {
      void fetch(effectiveSrc, { method: 'HEAD', cache: 'no-store' })
        .then((resp) => {
          if (resp.status === 404) {
            setErrorReason('missing');
          } else {
            setErrorReason('playback');
          }
        })
        .catch(() => setErrorReason('playback'));
    } else {
      setErrorReason('playback');
    }
  };

  return (
    <div ref={containerRef} className={containerClassName} onClick={onClick}>
      {safePoster && !posterFailed && !isReady && (
        <img
          src={safePoster}
          alt={ariaLabel || 'Aperçu vidéo'}
          loading="lazy"
          decoding="async"
          onError={() => setPosterFailed(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-80 pointer-events-none"
        />
      )}

      {showSkeleton && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-900/55 backdrop-blur-[1px] pointer-events-none"
        >
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-pulse" />
          <span className="relative w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center text-white">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
          </span>
          {skeletonLabel && (
            <span className="relative text-[11px] font-medium text-slate-200 px-2.5 py-0.5 rounded-full bg-black/55">
              {skeletonLabel}
            </span>
          )}
        </div>
      )}

      {hasError ? (
        <div className="w-full h-full min-h-[140px] flex flex-col items-center justify-center gap-2.5 bg-slate-950/90 text-slate-300 p-4 text-center">
          <Film className="w-6 h-6 text-slate-400" />
          <p className="text-xs max-w-[260px] leading-relaxed">
            {errorReason === 'missing'
              ? 'Fichier vidéo introuvable sur le serveur temporaire. Veuillez republier cette vidéo.'
              : 'Impossible de lire cette vidéo pour le moment.'}
          </p>
          {controls && errorReason !== 'missing' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setHasError(false);
                setErrorReason(null);
                setIsReady(false);
                setIsBuffering(true);
                setRetryCount((n) => n + 1);
              }}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Réessayer
            </button>
          )}
        </div>
      ) : (
        <video
          key={`${safeSrc || 'empty'}-${retryCount}`}
          ref={setMergedVideoRef}
          src={effectiveSrc || undefined}
          poster={safePoster && !posterFailed ? safePoster : undefined}
          controls={controls}
          muted={muted}
          loop={loop}
          playsInline={playsInline}
          preload={inViewport && autoPlayWhenVisible ? 'auto' : 'metadata'}
          aria-label={ariaLabel}
          onLoadedMetadata={() => setIsReady(true)}
          onLoadedData={(e) => {
            setIsReady(true);
            setIsBuffering(false);
            tryAutoPlay(e.currentTarget);
          }}
          onCanPlay={(e) => {
            setIsReady(true);
            setIsBuffering(false);
            tryAutoPlay(e.currentTarget);
          }}
          onCanPlayThrough={() => {
            setIsReady(true);
            setIsBuffering(false);
          }}
          onPlaying={() => {
            setIsReady(true);
            setIsBuffering(false);
          }}
          onPause={() => setIsBuffering(false)}
          onWaiting={(e) => {
            if (nearViewport && !paused && e.currentTarget.readyState < 3) {
              setIsBuffering(true);
            }
          }}
          onError={handleVideoError}
          onTimeUpdate={(e) => {
            if (isBuffering) setIsBuffering(false);
            onTimeUpdate?.(e);
          }}
          onEnded={() => {
            setIsBuffering(false);
            onEnded?.();
          }}
          className={className}
        />
      )}
    </div>
  );
};
