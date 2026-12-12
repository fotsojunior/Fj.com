import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Loader2, RotateCcw } from 'lucide-react';
import { sanitizeMediaUrl } from '../lib/url';
import {
  ensureOriginPreconnect,
  isVideoPrewarmed,
  setActiveVideoPreloadState,
  warmMediaImage,
} from '../lib/videoPreloader';

interface DecoderRegistryEntry {
  id: symbol;
  isActive: () => boolean;
  release: () => void;
}

const MAX_ATTACHED_VIDEO_DECODERS = 4;
const attachedVideoDecoders: DecoderRegistryEntry[] = [];

function registerAttachedDecoder(entry: DecoderRegistryEntry): void {
  const existingIdx = attachedVideoDecoders.findIndex((item) => item.id === entry.id);
  if (existingIdx >= 0) {
    attachedVideoDecoders.splice(existingIdx, 1);
  }
  attachedVideoDecoders.push(entry);

  while (attachedVideoDecoders.length > MAX_ATTACHED_VIDEO_DECODERS) {
    const victimIdx = attachedVideoDecoders.findIndex(
      (item) => item.id !== entry.id && !item.isActive()
    );
    if (victimIdx === -1) break;
    const [victim] = attachedVideoDecoders.splice(victimIdx, 1);
    victim.release();
  }
}

function unregisterAttachedDecoder(id: symbol): void {
  const idx = attachedVideoDecoders.findIndex((item) => item.id === id);
  if (idx >= 0) {
    attachedVideoDecoders.splice(idx, 1);
  }
}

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
  preloadMode?: 'auto' | 'metadata' | 'none';
  paused?: boolean;
  threshold?: number;
  rootMargin?: string;
  releaseMargin?: string;
  skeletonLabel?: string;
  ariaLabel?: string;
  videoRef?: React.RefCallback<HTMLVideoElement | null> | React.MutableRefObject<HTMLVideoElement | null>;
  onVisibilityChange?: (isVisible: boolean) => void;
  onPlaybackReady?: () => void;
  onAutoMute?: () => void;
  onPlaying?: React.ReactEventHandler<HTMLVideoElement>;
  onWaiting?: React.ReactEventHandler<HTMLVideoElement>;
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
  preloadMode,
  paused = false,
  threshold = 0.65,
  rootMargin = '450px 0px',
  releaseMargin = '1100px 0px',
  skeletonLabel = 'Chargement vidéo...',
  ariaLabel,
  videoRef,
  onVisibilityChange,
  onPlaybackReady,
  onAutoMute,
  onPlaying,
  onWaiting,
  onTimeUpdate,
  onEnded,
  onClick,
}) => {
  const safeSrc = sanitizeMediaUrl(src);
  const safePoster = sanitizeMediaUrl(poster);

  const decoderIdRef = useRef<symbol>(Symbol('optimized-video'));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const bufferingTimerRef = useRef<number | null>(null);
  const slowNoticeTimerRef = useRef<number | null>(null);
  const playingReadyTimerRef = useRef<number | null>(null);
  const autoRetryTimerRef = useRef<number | null>(null);
  const readyNotifiedSrcRef = useRef<string>('');
  const autoRetryCountRef = useRef<number>(0);
  const savedTimeRef = useRef<number>(0);

  // Keep latest callbacks/refs stable so observers and <video ref> never detach/thrash on re-renders
  const externalVideoRef = useRef(videoRef);
  const forceAttachSrcRef = useRef(forceAttachSrc);
  const onVisibilityChangeRef = useRef(onVisibilityChange);
  const onPlaybackReadyRef = useRef(onPlaybackReady);
  const onAutoMuteRef = useRef(onAutoMute);
  const onPlayingRef = useRef(onPlaying);
  const onWaitingRef = useRef(onWaiting);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onEndedRef = useRef(onEnded);
  const pausedRef = useRef(paused);
  const inViewportRef = useRef(forceAttachSrc);

  externalVideoRef.current = videoRef;
  forceAttachSrcRef.current = forceAttachSrc;
  onVisibilityChangeRef.current = onVisibilityChange;
  onPlaybackReadyRef.current = onPlaybackReady;
  onAutoMuteRef.current = onAutoMute;
  onPlayingRef.current = onPlaying;
  onWaitingRef.current = onWaiting;
  onTimeUpdateRef.current = onTimeUpdate;
  onEndedRef.current = onEnded;
  pausedRef.current = paused;

  const [nearViewport, setNearViewport] = useState(forceAttachSrc);
  const [inViewport, setInViewport] = useState(forceAttachSrc);
  const [isReady, setIsReady] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isSlowWait, setIsSlowWait] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorReason, setErrorReason] = useState<'missing' | 'playback' | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  inViewportRef.current = inViewport;

  const clearWaitTimers = useCallback(() => {
    if (bufferingTimerRef.current !== null) {
      window.clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    if (slowNoticeTimerRef.current !== null) {
      window.clearTimeout(slowNoticeTimerRef.current);
      slowNoticeTimerRef.current = null;
    }
  }, []);

  const stopBuffering = useCallback(() => {
    clearWaitTimers();
    setIsBuffering(false);
    setIsSlowWait(false);
  }, [clearWaitTimers]);

  const scheduleBuffering = useCallback((delayMs = 340) => {
    if (bufferingTimerRef.current === null) {
      bufferingTimerRef.current = window.setTimeout(() => {
        bufferingTimerRef.current = null;
        const el = internalVideoRef.current;
        if (el && el.readyState < 3 && !pausedRef.current && inViewportRef.current) {
          setIsBuffering(true);
        }
      }, delayMs);
    }
    if (slowNoticeTimerRef.current === null) {
      slowNoticeTimerRef.current = window.setTimeout(() => {
        slowNoticeTimerRef.current = null;
        const el = internalVideoRef.current;
        if (el && el.readyState < 3 && !pausedRef.current && inViewportRef.current) {
          setIsSlowWait(true);
        }
      }, 3600);
    }
  }, []);

  const notifyPlaybackReady = useCallback(() => {
    if (playingReadyTimerRef.current !== null) {
      window.clearTimeout(playingReadyTimerRef.current);
      playingReadyTimerRef.current = null;
    }
    if (!safeSrc || readyNotifiedSrcRef.current === safeSrc) return;
    readyNotifiedSrcRef.current = safeSrc;
    onPlaybackReadyRef.current?.();
  }, [safeSrc]);

  const schedulePlayingReady = useCallback(() => {
    if (!safeSrc || readyNotifiedSrcRef.current === safeSrc) return;
    if (playingReadyTimerRef.current !== null) return;
    playingReadyTimerRef.current = window.setTimeout(() => {
      playingReadyTimerRef.current = null;
      notifyPlaybackReady();
    }, 180);
  }, [safeSrc, notifyPlaybackReady]);

  const releaseElementBuffer = useCallback(
    (el: HTMLVideoElement | null) => {
      if (!el) return;
      try {
        if (Number.isFinite(el.currentTime) && el.currentTime > 0.25) {
          savedTimeRef.current = el.currentTime;
        }
        if (!el.paused) {
          el.pause();
        }
        if (el.hasAttribute('src') || el.currentSrc) {
          el.removeAttribute('src');
          el.load();
        }
      } catch {
        // ignore buffer release errors
      }
      unregisterAttachedDecoder(decoderIdRef.current);
      setIsReady(false);
      stopBuffering();
    },
    [stopBuffering]
  );

  const setMergedVideoRef = useCallback((el: HTMLVideoElement | null) => {
    internalVideoRef.current = el;
    if (el) {
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
    }
    const extRef = externalVideoRef.current;
    if (!extRef) return;
    if (typeof extRef === 'function') {
      extRef(el);
    } else {
      extRef.current = el;
    }
  }, []);

  // Release hardware decoder cleanly when unmounted
  useEffect(() => {
    const decoderId = decoderIdRef.current;
    return () => {
      clearWaitTimers();
      if (playingReadyTimerRef.current !== null) {
        window.clearTimeout(playingReadyTimerRef.current);
        playingReadyTimerRef.current = null;
      }
      if (autoRetryTimerRef.current !== null) {
        window.clearTimeout(autoRetryTimerRef.current);
        autoRetryTimerRef.current = null;
      }
      unregisterAttachedDecoder(decoderId);
      const el = internalVideoRef.current;
      if (el) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // ignore decoder release errors
        }
      }
    };
  }, [clearWaitTimers]);

  // Reset ready/error state only when video source actually changes
  useEffect(() => {
    stopBuffering();
    if (playingReadyTimerRef.current !== null) {
      window.clearTimeout(playingReadyTimerRef.current);
      playingReadyTimerRef.current = null;
    }
    if (autoRetryTimerRef.current !== null) {
      window.clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
    readyNotifiedSrcRef.current = '';
    autoRetryCountRef.current = 0;
    savedTimeRef.current = 0;
    setIsReady(false);
    setHasError(false);
    setErrorReason(null);
    setRetryCount(0);
    if (safeSrc) {
      ensureOriginPreconnect(safeSrc);
    }
    if (safePoster) {
      warmMediaImage(safePoster);
    }
  }, [safeSrc, safePoster, stopBuffering]);

  useEffect(() => {
    setPosterFailed(false);
  }, [safePoster]);

  // Report active playback state so background warming yields network bandwidth to active video
  useEffect(() => {
    if (!inViewport || paused || !safeSrc) return;
    setActiveVideoPreloadState(safeSrc, !isReady || isBuffering);
    return () => {
      setActiveVideoPreloadState(null, false);
    };
  }, [inViewport, paused, safeSrc, isReady, isBuffering]);

  // Attach immediately when parent prioritizes this video without tearing down observers
  useEffect(() => {
    if (forceAttachSrc) {
      setNearViewport(true);
    }
  }, [forceAttachSrc]);

  const tryAutoPlay = useCallback(
    (el: HTMLVideoElement | null) => {
      if (!el || !autoPlayWhenVisible || !inViewport || paused || !safeSrc || !nearViewport) {
        return;
      }
      if (!el.currentSrc && !el.getAttribute('src')) {
        return;
      }
      if (!el.paused) return;
      el.play().catch((err) => {
        const isNotAllowed = err instanceof Error && err.name === 'NotAllowedError';
        if (isNotAllowed && !el.muted) {
          el.muted = true;
          onAutoMuteRef.current?.();
          el.play().catch(() => {});
        }
      });
    },
    [autoPlayWhenVisible, inViewport, nearViewport, paused, safeSrc]
  );

  // Two-tier IntersectionObserver: attach src early (rootMargin), release decoder only far offscreen (releaseMargin)
  useEffect(() => {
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
          }
        }
      },
      { rootMargin }
    );
    nearObserver.observe(target);

    const releaseObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting && !forceAttachSrcRef.current && !inViewportRef.current) {
            releaseElementBuffer(internalVideoRef.current);
            setNearViewport(false);
          }
        }
      },
      { rootMargin: releaseMargin }
    );
    releaseObserver.observe(target);

    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const visible = entry.isIntersecting && entry.intersectionRatio >= threshold;
          if (visible !== inViewportRef.current) {
            inViewportRef.current = visible;
            setInViewport(visible);
            onVisibilityChangeRef.current?.(visible);
          }
          if (visible) {
            setNearViewport(true);
          } else {
            const el = internalVideoRef.current;
            if (el) {
              if (Number.isFinite(el.currentTime) && el.currentTime > 0.25) {
                savedTimeRef.current = el.currentTime;
              }
              if (!el.paused) {
                el.pause();
              }
            }
            stopBuffering();
          }
        }
      },
      { threshold: [0, 0.25, threshold, 0.85] }
    );
    visibilityObserver.observe(target);

    return () => {
      nearObserver.disconnect();
      releaseObserver.disconnect();
      visibilityObserver.disconnect();
    };
  }, [rootMargin, releaseMargin, threshold, stopBuffering, releaseElementBuffer]);

  // Sync muted state reliably on existing <video> element
  useEffect(() => {
    const el = internalVideoRef.current;
    if (el && el.muted !== muted) {
      el.muted = muted;
    }
  }, [muted]);

  const effectiveSrc = nearViewport || forceAttachSrc ? safeSrc : undefined;

  // Enforce mobile hardware decoder pool cap (max 4 attached <video> elements at once)
  useEffect(() => {
    const decoderId = decoderIdRef.current;
    if (!effectiveSrc) {
      unregisterAttachedDecoder(decoderId);
      return;
    }
    registerAttachedDecoder({
      id: decoderId,
      isActive: () => inViewportRef.current || forceAttachSrcRef.current,
      release: () => {
        releaseElementBuffer(internalVideoRef.current);
        setNearViewport(false);
      },
    });
  }, [effectiveSrc, inViewport, forceAttachSrc, releaseElementBuffer]);

  // Play/pause & subtle buffering indicator synchronized with viewport visibility
  useEffect(() => {
    const el = internalVideoRef.current;
    if (!el) return;

    if (!inViewport || paused) {
      if (!el.paused) {
        el.pause();
      }
      stopBuffering();
      return;
    }

    if (effectiveSrc && el.readyState < 3) {
      scheduleBuffering(340);
    }
    tryAutoPlay(el);
  }, [inViewport, paused, effectiveSrc, tryAutoPlay, stopBuffering, scheduleBuffering]);

  useEffect(() => {
    const el = internalVideoRef.current;
    if (el && effectiveSrc && el.readyState >= 2) {
      setIsReady(true);
      stopBuffering();
      if (el.readyState >= 3) {
        notifyPlaybackReady();
      }
      tryAutoPlay(el);
    }
  }, [effectiveSrc, retryCount, stopBuffering, notifyPlaybackReady, tryAutoPlay]);

  const effectivePreload: 'auto' | 'metadata' | 'none' =
    preloadMode ??
    ((inViewport && autoPlayWhenVisible && !paused) || (forceAttachSrc && isVideoPrewarmed(safeSrc))
      ? 'auto'
      : 'metadata');

  const showSkeleton =
    Boolean(safeSrc) &&
    !hasError &&
    !paused &&
    (inViewport || forceAttachSrc) &&
    isBuffering &&
    !isReady;

  const showRebufferingBadge =
    Boolean(safeSrc) &&
    !hasError &&
    !paused &&
    (inViewport || forceAttachSrc) &&
    isBuffering &&
    isReady;

  const activeSkeletonText = isSlowWait
    ? 'Connexion faible · mise en tampon...'
    : skeletonLabel;

  const handleVideoError = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    if (!effectiveSrc) return;
    stopBuffering();

    // Auto-retry once seamlessly only if initial connection dropped before any frame loaded
    const el = e.currentTarget;
    const mediaErrCode = el.error?.code;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (isOnline && autoRetryCountRef.current < 1 && mediaErrCode === 2 && el.readyState === 0) {
      autoRetryCountRef.current += 1;
      setIsBuffering(true);
      setIsSlowWait(true);
      autoRetryTimerRef.current = window.setTimeout(() => {
        autoRetryTimerRef.current = null;
        setHasError(false);
        setRetryCount((n) => n + 1);
      }, 1000);
      return;
    }

    setHasError(true);
    setErrorReason('playback');
  };

  return (
    <div
      ref={containerRef}
      className={containerClassName}
      onClick={onClick}
    >
      {safePoster && !posterFailed && !isReady && (
        <img
          src={safePoster}
          alt={ariaLabel || 'Aperçu vidéo'}
          loading="eager"
          decoding="async"
          onError={() => setPosterFailed(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-95 pointer-events-none"
        />
      )}

      {(showSkeleton || showRebufferingBadge) && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 pointer-events-none ${
            showSkeleton ? 'bg-black/25' : 'bg-transparent'
          }`}
        >
          <span className="relative w-10 h-10 rounded-full bg-black/65 border border-white/20 flex items-center justify-center text-white shadow-md">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
          </span>
          {activeSkeletonText && isSlowWait && (
            <span className="relative text-[11px] font-medium text-slate-100 px-2.5 py-0.5 rounded-full bg-black/65">
              {activeSkeletonText}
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
                autoRetryCountRef.current = 0;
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
          {...({ 'webkit-playsinline': 'true' } as Record<string, string>)}
          preload={effectivePreload}
          aria-label={ariaLabel}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (
              savedTimeRef.current > 0.5 &&
              Number.isFinite(el.duration) &&
              el.duration > savedTimeRef.current + 0.3
            ) {
              try {
                el.currentTime = savedTimeRef.current;
              } catch {
                // ignore seek failure on initial metadata load
              }
            } else {
              tryAutoPlay(el);
            }
          }}
          onLoadedData={(e) => {
            setIsReady(true);
            stopBuffering();
            tryAutoPlay(e.currentTarget);
            if (e.currentTarget.readyState >= 3) {
              notifyPlaybackReady();
            }
          }}
          onCanPlay={(e) => {
            setIsReady(true);
            stopBuffering();
            tryAutoPlay(e.currentTarget);
            notifyPlaybackReady();
          }}
          onCanPlayThrough={() => {
            setIsReady(true);
            stopBuffering();
            notifyPlaybackReady();
          }}
          onPlaying={(e) => {
            setIsReady(true);
            stopBuffering();
            schedulePlayingReady();
            onPlayingRef.current?.(e);
          }}
          onSeeked={() => {
            stopBuffering();
          }}
          onPause={() => stopBuffering()}
          onWaiting={(e) => {
            if (inViewport && !pausedRef.current && e.currentTarget.readyState < 3) {
              scheduleBuffering(420);
            }
            onWaitingRef.current?.(e);
          }}
          onStalled={(e) => {
            if (inViewport && !pausedRef.current && e.currentTarget.readyState < 2) {
              scheduleBuffering(420);
            }
          }}
          onError={handleVideoError}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.currentTime) && el.currentTime > 0.25) {
              savedTimeRef.current = el.currentTime;
            }
            if (!isReady && el.readyState >= 2) {
              setIsReady(true);
            }
            if (isBuffering) stopBuffering();
            onTimeUpdateRef.current?.(e);
          }}
          onEnded={() => {
            stopBuffering();
            onEndedRef.current?.();
          }}
          className={`${className} transform-gpu will-change-transform`}
        />
      )}
    </div>
  );
};
