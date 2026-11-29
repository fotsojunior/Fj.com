import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { buildMediaDownloadHref, sanitizeMediaUrl } from '../lib/url';

export interface LightboxPhoto {
  url: string;
  caption?: string;
}

interface PhotoLightboxModalProps {
  photos: LightboxPhoto[];
  initialIndex?: number;
  onClose: () => void;
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  photos,
  initialIndex = 0,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);

  useEffect(() => {
    setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1)));
  }, [initialIndex, photos.length]);

  useEffect(() => {
    if (photos.length === 0) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((prev) => (prev + 1) % photos.length);
      if (e.key === 'ArrowLeft') setIndex((prev) => (prev - 1 + photos.length) % photos.length);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [photos.length, onClose]);

  if (photos.length === 0) return null;

  const current = photos[index] || photos[0];
  const safeCurrentUrl = sanitizeMediaUrl(current.url);
  const downloadHref = buildMediaDownloadHref(current.url);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.caption || 'Aperçu photo plein écran'}
      className="fixed inset-0 z-[70] bg-black/95 backdrop-blur-md flex flex-col justify-between"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-black/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="text-xs text-slate-300 truncate">{current.caption || 'Aperçu photo'}</p>
          {photos.length > 1 && (
            <p className="text-[11px] text-blue-300 tabular-nums">
              {index + 1} / {photos.length}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {downloadHref && (
            <a
              href={downloadHref}
              download
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              aria-label="Télécharger la photo"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Télécharger</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            aria-label="Fermer l'affichage plein écran"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div
        className="relative flex-1 flex items-center justify-center p-2 sm:p-6 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev - 1 + photos.length) % photos.length)}
            className="absolute left-3 z-10 w-11 h-11 rounded-full bg-black/60 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center cursor-pointer"
            aria-label="Photo précédente"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        {safeCurrentUrl ? (
          <img
            src={safeCurrentUrl}
            alt={current.caption || 'Photo plein écran'}
            referrerPolicy="no-referrer"
            className="max-h-[82vh] max-w-full w-auto object-contain rounded-xl shadow-2xl"
          />
        ) : (
          <p className="text-sm text-slate-300">Aperçu indisponible pour cette URL.</p>
        )}

        {photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev + 1) % photos.length)}
            className="absolute right-3 z-10 w-11 h-11 rounded-full bg-black/60 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center cursor-pointer"
            aria-label="Photo suivante"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      {photos.length > 1 && (
        <div
          className="flex items-center justify-center gap-2 p-3 bg-black/50 overflow-x-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {photos.map((p, idx) => {
            const thumbUrl = sanitizeMediaUrl(p.url);
            return (
              <button
                key={`${p.url}-${idx}`}
                type="button"
                onClick={() => setIndex(idx)}
                className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                  idx === index ? 'border-blue-400 scale-105' : 'border-white/20 opacity-60'
                }`}
              >
                {thumbUrl && (
                  <img
                    src={thumbUrl}
                    alt={p.caption || `Miniature ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
