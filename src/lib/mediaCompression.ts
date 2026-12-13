import { uploadBlobToFjTechMedia } from './supabase';
import {
  buildMediaDownloadHref,
  buildSameOriginMediaDownloadProxyHref,
  isSupabaseStoragePublicUrl,
} from './url';
import { warmUpcomingVideos } from './videoPreloader';

export const MAX_VIDEO_OUTPUT_BYTES = 15 * 1024 * 1024; // 15 Mo cible après compression 720p
export const MAX_VIDEO_STORAGE_BYTES = 24 * 1024 * 1024; // Plafond stockage Supabase après compression (25 Mo max)
export const MAX_VIDEO_DURATION_SECONDS = 30; // 30 secondes max strict
export const MAX_VIDEO_HEIGHT = 720; // 720p max
export const TARGET_VIDEO_FPS = 30; // Jusqu'à 30 fps pour préserver la fluidité naturelle
export const TARGET_VIDEO_BITRATE_BPS = 720_000; // ~720 kbps : démarrage rapide et lecture fluide 3G/4G mobile

export const VIDEO_TOO_LONG_ERROR =
  'Vidéo trop longue (maximum 30 secondes). Veuillez raccourcir votre vidéo avant de la publier.';

export function validateVideoSizeBytes(sizeBytes: number): void {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new Error('Ce fichier vidéo est vide.');
  }
}

export function validateVideoDurationSeconds(
  durationSeconds: number,
  maxDurationSeconds: number = MAX_VIDEO_DURATION_SECONDS
): void {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error(
      'Impossible de lire la durée de cette vidéo. Veuillez choisir un fichier MP4 valide de 30 secondes maximum.'
    );
  }
  if (durationSeconds > maxDurationSeconds) {
    throw new Error(VIDEO_TOO_LONG_ERROR);
  }
}

let activeMediaUploadCount = 0;
const activeUploadListeners = new Set<(count: number) => void>();

function notifyActiveUploadListeners(): void {
  for (const listener of activeUploadListeners) {
    listener(activeMediaUploadCount);
  }
}

export function trackActiveMediaUploadStart(): () => void {
  activeMediaUploadCount += 1;
  notifyActiveUploadListeners();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeMediaUploadCount = Math.max(0, activeMediaUploadCount - 1);
    notifyActiveUploadListeners();
  };
}

export function subscribeActiveMediaUploads(listener: (count: number) => void): () => void {
  activeUploadListeners.add(listener);
  listener(activeMediaUploadCount);
  return () => {
    activeUploadListeners.delete(listener);
  };
}

export interface CompressedImageResult {
  blob: Blob;
  mimeType: string;
  previewUrl: string;
  width: number;
  height: number;
}

export interface PreparedVideoResult {
  videoBlob: Blob;
  videoMimeType: string;
  thumbnailBlob: Blob;
  thumbnailMimeType: string;
  durationSeconds: number;
  durationLabel: string;
  originalDurationSeconds?: number;
  maxDurationSeconds?: number;
  wasTrimmed?: boolean;
  width: number;
  height: number;
  originalSizeBytes: number;
  previewUrl: string;
  thumbnailPreviewUrl: string;
  wasCompressed: boolean;
  previewPlayable?: boolean;
  needsServerProbe?: boolean;
}

export interface UploadedVideoMedia {
  videoUrl: string;
  thumbnailUrl: string;
  finalSizeBytes: number;
  originalSizeBytes: number;
  wasCompressed: boolean;
  durationSeconds?: number;
}

export interface VideoPreuploadController {
  promise: Promise<UploadedVideoMedia>;
  abort: () => void;
  isCompleted: () => boolean;
  isAborted: () => boolean;
  getResult: () => UploadedVideoMedia | null;
  subscribe: (
    onProgress?: (percent: number) => void,
    onStatus?: (status: string) => void
  ) => () => void;
  getSnapshot: () => { percent: number; status: string };
}

interface UploadResultPayload {
  url: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  sizeBytes?: number;
  wasCompressed?: boolean;
}

export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function createAbortError(): Error {
  const err = new Error('Envoi annulé.');
  err.name = 'AbortError';
  return err;
}

export function isUploadAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        canvas.toBlob(
          (fallback) => {
            if (fallback) resolve(fallback);
            else reject(new Error('Impossible de compresser cette image.'));
          },
          'image/jpeg',
          quality
        );
      },
      mimeType,
      quality
    );
  });
}

export function isSupportedImageFile(file: File): boolean {
  const normalizedType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (normalizedType === 'image/svg+xml') return false;
  if (normalizedType.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|jfif)$/i.test(file.name || '');
}

export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1080;
  const quality = options.quality ?? 0.78;

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new Error('Ce fichier image est vide.');
  }
  if (!isSupportedImageFile(file)) {
    throw new Error('Veuillez sélectionner un fichier image valide (JPG, PNG, WebP).');
  }

  let bitmap: ImageBitmap | null = null;
  let objectUrl = '';

  try {
    let sourceWidth = 0;
    let sourceHeight = 0;
    let drawSource: CanvasImageSource;

    if (typeof createImageBitmap === 'function') {
      try {
        // Decode without allocating full 50MP+ uncompressed RGB memory when dimensions exceed maxDimension
        const probeBitmap = await createImageBitmap(file);
        sourceWidth = probeBitmap.width;
        sourceHeight = probeBitmap.height;
        const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
        const targetW = Math.max(1, Math.round(sourceWidth * scale));
        const targetH = Math.max(1, Math.round(sourceHeight * scale));
        if (scale < 1) {
          probeBitmap.close();
          bitmap = await createImageBitmap(file, {
            resizeWidth: targetW,
            resizeHeight: targetH,
            resizeQuality: 'high',
          });
        } else {
          bitmap = probeBitmap;
        }
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
        drawSource = bitmap;
      } catch {
        bitmap?.close();
        bitmap = null;
      }
    }

    if (!bitmap) {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () =>
          reject(
            new Error(
              'Impossible de lire ce format photo sur votre appareil. Essayez une photo JPG, PNG ou WebP.'
            )
          );
        el.src = objectUrl;
      });
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      sourceWidth = Math.max(1, Math.round(img.width * scale));
      sourceHeight = Math.max(1, Math.round(img.height * scale));
      drawSource = img;
    }

    const canvas = document.createElement('canvas');
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas non disponible.');
    ctx.drawImage(drawSource!, 0, 0, sourceWidth, sourceHeight);

    let blob = await canvasToBlob(canvas, 'image/webp', quality);
    if (blob.size > 900 * 1024 && quality > 0.58) {
      blob = await canvasToBlob(canvas, 'image/webp', 0.6);
    }
    const previewUrl = URL.createObjectURL(blob);
    return {
      blob,
      mimeType: blob.type || 'image/jpeg',
      previewUrl,
      width: sourceWidth,
      height: sourceHeight,
    };
  } finally {
    bitmap?.close();
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

async function createFallbackVideoThumbnailBlob(): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 270;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 480, 270);
    grad.addColorStop(0, '#0F2145');
    grad.addColorStop(1, '#1E3A8A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 480, 270);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.arc(240, 135, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(228, 118);
    ctx.lineTo(260, 135);
    ctx.lineTo(228, 152);
    ctx.closePath();
    ctx.fill();
  }
  return canvasToBlob(canvas, 'image/jpeg', 0.76);
}

async function probeVideoMetadataWithMediabunny(
  file: File
): Promise<{ durationSeconds: number; width: number; height: number } | null> {
  let input: import('mediabunny').Input | null = null;
  try {
    const mb = await import('mediabunny');
    input = new mb.Input({
      source: new mb.BlobSource(file),
      formats: mb.ALL_FORMATS,
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) return null;
    const durationSeconds = await videoTrack.computeDuration().catch(() => 0);
    const width = (await videoTrack.getDisplayWidth().catch(() => 0)) || 0;
    const height = (await videoTrack.getDisplayHeight().catch(() => 0)) || 0;
    return {
      durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0,
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    try {
      input?.dispose();
    } catch {
      // ignore dispose errors
    }
  }
}

async function extractVideoMetadataAndThumb(
  file: File,
  maxDurationSeconds: number = MAX_VIDEO_DURATION_SECONDS
): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
  thumbnailBlob: Blob;
  previewPlayable: boolean;
  needsServerProbe: boolean;
}> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;

  try {
    const loadedOk = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        window.clearTimeout(metaTimer);
        resolve(ok);
      };
      const metaTimer = window.setTimeout(() => finish(false), 7000);
      video.onloadedmetadata = () => finish(true);
      video.onerror = () => finish(false);
      video.src = objectUrl;
    });

    if (!loadedOk) {
      const probed = await probeVideoMetadataWithMediabunny(file);
      const probedDuration = probed?.durationSeconds || 0;
      if (probedDuration > maxDurationSeconds) {
        throw new Error(VIDEO_TOO_LONG_ERROR);
      }
      const thumbnailBlob = await createFallbackVideoThumbnailBlob();
      return {
        durationSeconds: probedDuration,
        width: probed?.width || 0,
        height: probed?.height || 0,
        thumbnailBlob,
        previewPlayable: false,
        needsServerProbe: probedDuration <= 0,
      };
    }

    let durationSeconds = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    let probedWidth = 0;
    let probedHeight = 0;

    if (durationSeconds <= 0) {
      const probed = await probeVideoMetadataWithMediabunny(file);
      if (probed) {
        durationSeconds = probed.durationSeconds;
        probedWidth = probed.width;
        probedHeight = probed.height;
      }
    }

    // Immediate duration gate right after loadedmetadata (skip seeking/canvas work if too long)
    if (durationSeconds > maxDurationSeconds) {
      throw new Error(VIDEO_TOO_LONG_ERROR);
    }

    const targetSeek = durationSeconds > 0 ? Math.min(0.25, Math.max(0.05, durationSeconds * 0.02)) : 0.1;

    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => resolve(), 650);
      const onReady = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onseeked = onReady;
      video.onloadeddata = onReady;
      try {
        video.currentTime = targetSeek;
      } catch {
        window.clearTimeout(timer);
        resolve();
      }
    });

    const vw = video.videoWidth || probedWidth || 640;
    const vh = video.videoHeight || probedHeight || 360;
    const scale = Math.min(1, 720 / Math.max(vw, vh));
    const cw = Math.max(1, Math.round(vw * scale));
    const ch = Math.max(1, Math.round(vh * scale));

    let thumbnailBlob: Blob;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, cw, ch);
      }
      thumbnailBlob = await canvasToBlob(canvas, 'image/jpeg', 0.76);
      if (thumbnailBlob.size > 110 * 1024) {
        thumbnailBlob = await canvasToBlob(canvas, 'image/jpeg', 0.6);
      }
    } else {
      thumbnailBlob = await createFallbackVideoThumbnailBlob();
    }

    return {
      durationSeconds,
      width: vw,
      height: vh,
      thumbnailBlob,
      previewPlayable: video.videoWidth > 0,
      needsServerProbe: durationSeconds <= 0 || video.videoWidth <= 0,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export function isSupportedVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|mkv|avi|3gp|m4v|mpeg|mpg|ts)$/i.test(file.name);
}

function inferVideoMimeType(file: File): string {
  const raw = file.type.split(';')[0].trim().toLowerCase();
  if (raw.startsWith('video/')) return raw;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  if (lower.endsWith('.ts')) return 'video/mp2t';
  return 'video/mp4';
}

export async function inspectAndPrepareVideo(
  file: File,
  maxDurationSeconds: number = MAX_VIDEO_DURATION_SECONDS,
  onStatus?: (status: string) => void
): Promise<PreparedVideoResult> {
  if (!isSupportedVideoFile(file)) {
    throw new Error('Veuillez sélectionner un fichier vidéo valide (MP4, WebM, MOV, MKV).');
  }

  // 1. Only verify file is non-empty (no input weight limit; heavy <= 30s videos are compressed)
  validateVideoSizeBytes(file.size);

  const effectiveMaxDuration = Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, maxDurationSeconds));

  onStatus?.('Vérification de la durée (max 30 s)...');
  const {
    durationSeconds,
    width,
    height,
    thumbnailBlob,
    previewPlayable,
    needsServerProbe,
  } = await extractVideoMetadataAndThumb(file, effectiveMaxDuration);

  // 2. Strict real duration check from loadedmetadata before any upload
  validateVideoDurationSeconds(durationSeconds, effectiveMaxDuration);

  if (file.size > MAX_VIDEO_OUTPUT_BYTES) {
    onStatus?.(
      `Vidéo valide (${formatDurationLabel(durationSeconds)} · ${formatFileSize(file.size)}) → compression 720p...`
    );
  } else {
    onStatus?.(
      `Vidéo valide (${formatDurationLabel(durationSeconds)} · ${formatFileSize(file.size)}) · optimisation 720p...`
    );
  }

  const normalizedMime = inferVideoMimeType(file);
  const clampedDuration = Math.min(effectiveMaxDuration, Math.max(1, Math.round(durationSeconds)));
  const exceeds720p =
    width > 0 && height > 0 && (Math.min(width, height) > MAX_VIDEO_HEIGHT || Math.max(width, height) > 1280);
  const needsTranscode =
    file.size > MAX_VIDEO_OUTPUT_BYTES ||
    exceeds720p ||
    needsServerProbe ||
    file.size > 2 * 1024 * 1024 ||
    !['video/mp4', 'video/quicktime', 'video/webm'].includes(normalizedMime);

  return {
    videoBlob: file,
    videoMimeType: normalizedMime,
    thumbnailBlob,
    thumbnailMimeType: thumbnailBlob.type || 'image/jpeg',
    durationSeconds: clampedDuration,
    durationLabel: formatDurationLabel(clampedDuration),
    originalDurationSeconds: durationSeconds,
    maxDurationSeconds: effectiveMaxDuration,
    wasTrimmed: false,
    width,
    height,
    originalSizeBytes: file.size,
    previewUrl: URL.createObjectURL(file),
    thumbnailPreviewUrl: URL.createObjectURL(thumbnailBlob),
    wasCompressed: needsTranscode,
    previewPlayable,
    needsServerProbe,
  };
}

function isWithin720p(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  return Math.min(width, height) <= MAX_VIDEO_HEIGHT && Math.max(width, height) <= 1280;
}

async function hasFastStartMoov(blob: Blob): Promise<boolean> {
  try {
    const headSize = Math.min(blob.size, 131_072);
    if (headSize < 16) return false;
    const buf = new Uint8Array(await blob.slice(0, headSize).arrayBuffer());
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let offset = 0;
    while (offset + 8 <= buf.byteLength) {
      const boxSize32 = view.getUint32(offset, false);
      const type = String.fromCharCode(
        buf[offset + 4],
        buf[offset + 5],
        buf[offset + 6],
        buf[offset + 7]
      );
      if (type === 'moov') return true;
      if (type === 'mdat') return false;
      let step = boxSize32;
      if (boxSize32 === 1 && offset + 16 <= buf.byteLength) {
        const hi = view.getUint32(offset + 8, false);
        const lo = view.getUint32(offset + 12, false);
        step = hi * 4294967296 + lo;
      } else if (boxSize32 === 0) {
        break;
      }
      if (!Number.isFinite(step) || step < 8) break;
      offset += step;
    }
  } catch {
    // ignore box parse failures
  }
  return false;
}

function isVideoAlreadyCompact(
  blob: Blob,
  mimeType: string,
  width: number,
  height: number,
  durationSeconds: number,
  originalDurationSeconds: number,
  maxDurationSeconds: number,
  fastStartReady: boolean
): boolean {
  if (blob.size > MAX_VIDEO_OUTPUT_BYTES) return false;
  if (durationSeconds <= 0 || durationSeconds > maxDurationSeconds + 0.1) return false;
  if (originalDurationSeconds > maxDurationSeconds + 0.1) return false;
  const isMp4 = mimeType === 'video/mp4';
  if (!isMp4 || !isWithin720p(width, height)) return false;
  if (!fastStartReady && blob.size > 750 * 1024) return false;
  if (blob.size <= 1.0 * 1024 * 1024) {
    return true;
  }
  const estimatedBitrate = durationSeconds > 0 ? (blob.size * 8) / durationSeconds : 0;
  return estimatedBitrate > 0 && estimatedBitrate <= 950_000 && blob.size <= 3.5 * 1024 * 1024;
}

function computeTargetVideoBps(clipSeconds: number, maxOutputBytes = 14 * 1024 * 1024): number {
  const safeSeconds = Math.max(1, clipSeconds);
  const maxVideoBps = Math.floor((maxOutputBytes * 8) / safeSeconds) - 100_000;
  return Math.max(300_000, Math.min(TARGET_VIDEO_BITRATE_BPS, maxVideoBps));
}

async function compressVideoViaCanvasFallback(
  prepared: PreparedVideoResult,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
  maxDurationSeconds: number = prepared.maxDurationSeconds ?? MAX_VIDEO_DURATION_SECONDS,
  bitrateCap?: number,
  maxShortEdge = MAX_VIDEO_HEIGHT,
  forceAttempt = false,
  passDepth = 0
): Promise<{ blob: Blob; mimeType: string; durationSeconds: number } | null> {
  if (signal?.aborted) throw createAbortError();
  if (typeof MediaRecorder === 'undefined' || (!forceAttempt && prepared.previewPlayable === false)) {
    return null;
  }

  const candidateMimes = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = candidateMimes.find((m) => MediaRecorder.isTypeSupported(m));
  if (!chosenMime) return null;

  const objectUrl = URL.createObjectURL(prepared.videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '0';
  video.style.width = '2px';
  video.style.height = '2px';
  video.style.opacity = '0.01';
  video.style.pointerEvents = 'none';
  document.body.appendChild(video);
  video.src = objectUrl;

  let recorder: MediaRecorder | null = null;
  let rafId = 0;
  let rvfcId = 0;
  let streamToStop: MediaStream | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = window.setTimeout(() => {
        if (!done) {
          done = true;
          reject(new Error('Délai metadata canvas dépassé.'));
        }
      }, 5000);
      const onAbort = () => {
        if (!done) {
          done = true;
          window.clearTimeout(timer);
          reject(createAbortError());
        }
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      video.onloadedmetadata = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      video.onerror = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Lecture canvas impossible.'));
      };
    });

    if (signal?.aborted) throw createAbortError();

    const effectiveMaxDur = Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, maxDurationSeconds));
    const sourceDur =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : prepared.originalDurationSeconds || prepared.durationSeconds || effectiveMaxDur;
    const needsTrim = sourceDur > effectiveMaxDur + 0.1;
    const needsWeightCap = prepared.videoBlob.size > MAX_VIDEO_OUTPUT_BYTES;
    const totalDur = Math.min(effectiveMaxDur, sourceDur);

    const vw = video.videoWidth || prepared.width || 640;
    const vh = video.videoHeight || prepared.height || 360;
    const maxLongEdge = Math.round((maxShortEdge * 16) / 9);
    const maxW = vw >= vh ? maxLongEdge : maxShortEdge;
    const maxH = vw >= vh ? maxShortEdge : maxLongEdge;
    const scale = Math.min(1, maxW / vw, maxH / vh);
    const targetW = Math.max(2, Math.round((vw * scale) / 2) * 2);
    const targetH = Math.max(2, Math.round((vh * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') return null;

    const canvasStream = canvas.captureStream(TARGET_VIDEO_FPS);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    try {
      const videoCapture =
        (video as HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream })
          .captureStream?.() ||
        (video as HTMLVideoElement & { mozCaptureStream?: () => MediaStream }).mozCaptureStream?.();
      if (videoCapture) {
        for (const audioTrack of videoCapture.getAudioTracks()) {
          tracks.push(audioTrack);
        }
      }
    } catch {
      // ignore audio capture issues on restricted devices
    }

    streamToStop = new MediaStream(tracks);
    const chunks: BlobPart[] = [];
    const targetVideoBps = Math.min(bitrateCap ?? computeTargetVideoBps(totalDur), TARGET_VIDEO_BITRATE_BPS);
    recorder = new MediaRecorder(streamToStop, {
      mimeType: chosenMime,
      videoBitsPerSecond: targetVideoBps,
      audioBitsPerSecond: 96_000,
    });
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    onStatus?.(
      needsTrim
        ? `Découpe à ${effectiveMaxDur} s & compression MP4...`
        : 'Compression vidéo MP4 720p...'
    );

    const blobPromise = new Promise<Blob>((resolve, reject) => {
      let settled = false;
      const onStop = () => {
        if (settled) return;
        settled = true;
        resolve(new Blob(chunks, { type: chosenMime.split(';')[0] }));
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        try {
          if (recorder && recorder.state !== 'inactive') recorder.stop();
        } catch {
          // ignore
        }
        reject(createAbortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      recorder!.onstop = () => {
        signal?.removeEventListener('abort', onAbort);
        onStop();
      };
      recorder!.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          reject(new Error('Erreur MediaRecorder.'));
        }
      };
    });

    recorder.start(800);
    await video.play();
    const playStartedAt = Date.now();

    let finishClip = () => {};
    const frameIntervalMs = 1000 / TARGET_VIDEO_FPS;
    let lastDrawnAt = 0;
    const renderCanvasFrame = (now: number) => {
      if (signal?.aborted) return;
      if (lastDrawnAt === 0 || now - lastDrawnAt >= frameIntervalMs - 1) {
        lastDrawnAt = now;
        ctx.drawImage(video, 0, 0, targetW, targetH);
        const ratio = totalDur > 0 ? Math.min(1, Math.max(0, video.currentTime / totalDur)) : 0;
        const rawPct = Math.round(ratio * 100);
        onProgress?.(Math.min(35, Math.round(ratio * 35)));
        onStatus?.(
          needsTrim
            ? `Découpe ${effectiveMaxDur} s & compression (${rawPct}%)...`
            : `Compression vidéo (${rawPct}%)...`
        );
      }
      if (video.currentTime >= totalDur || Date.now() - playStartedAt >= totalDur * 1000 + 350) {
        finishClip();
        return;
      }
    };

    const videoWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    if (typeof videoWithRvfc.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (now: number) => {
        renderCanvasFrame(now);
        if (!signal?.aborted && !video.paused && !video.ended && video.currentTime < totalDur) {
          rvfcId = videoWithRvfc.requestVideoFrameCallback!(onVideoFrame);
        }
      };
      rvfcId = videoWithRvfc.requestVideoFrameCallback(onVideoFrame);
    } else {
      const drawFrame = (now: number) => {
        renderCanvasFrame(now);
        if (!signal?.aborted && !video.paused && !video.ended && video.currentTime < totalDur) {
          rafId = window.requestAnimationFrame(drawFrame);
        }
      };
      rafId = window.requestAnimationFrame(drawFrame);
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const settle = () => {
        if (done) return;
        done = true;
        window.clearInterval(trimWatcher);
        window.clearTimeout(hardTimeout);
        resolve();
      };
      finishClip = settle;
      const trimWatcher = window.setInterval(() => {
        if (video.currentTime >= totalDur || Date.now() - playStartedAt >= totalDur * 1000 + 350) {
          settle();
        }
      }, 100);
      const hardTimeout = window.setTimeout(() => settle(), Math.max(40_000, Math.round(totalDur * 2200)));
      video.onended = () => settle();
    });

    window.cancelAnimationFrame(rafId);
    try {
      video.pause();
    } catch {
      // ignore
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const outBlob = await blobPromise;
    if (signal?.aborted) throw createAbortError();
    const outMime = chosenMime.split(';')[0];
    if (outBlob.size <= 0) return null;

    if (outBlob.size > MAX_VIDEO_OUTPUT_BYTES && passDepth < 2) {
      if (passDepth === 0) {
        onStatus?.(`Compression supplémentaire (${formatFileSize(outBlob.size)}) en 540p...`);
        return compressVideoViaCanvasFallback(
          prepared,
          onProgress,
          onStatus,
          signal,
          effectiveMaxDur,
          Math.min(550_000, computeTargetVideoBps(totalDur, 10 * 1024 * 1024)),
          540,
          forceAttempt,
          1
        );
      }
      onStatus?.('Compression forte (360p) pour alléger la vidéo...');
      return compressVideoViaCanvasFallback(
        prepared,
        onProgress,
        onStatus,
        signal,
        effectiveMaxDur,
        Math.min(340_000, computeTargetVideoBps(totalDur, 8 * 1024 * 1024)),
        360,
        forceAttempt,
        2
      );
    }

    if (
      !needsTrim &&
      !needsWeightCap &&
      sourceDur > 0 &&
      sourceDur <= effectiveMaxDur + 0.1 &&
      prepared.videoBlob.size <= MAX_VIDEO_OUTPUT_BYTES &&
      prepared.videoMimeType === 'video/mp4' &&
      isWithin720p(vw, vh) &&
      outBlob.size >= prepared.videoBlob.size * 0.96
    ) {
      return null;
    }
    return {
      blob: outBlob,
      mimeType: outMime,
      durationSeconds: Math.max(1, Math.min(effectiveMaxDur, Math.round(totalDur))),
    };
  } catch (err) {
    if (signal?.aborted || isUploadAbortError(err)) throw createAbortError();
    return null;
  } finally {
    window.cancelAnimationFrame(rafId);
    const videoWithRvfc = video as HTMLVideoElement & {
      cancelVideoFrameCallback?: (id: number) => void;
    };
    if (rvfcId && typeof videoWithRvfc.cancelVideoFrameCallback === 'function') {
      try {
        videoWithRvfc.cancelVideoFrameCallback(rvfcId);
      } catch {
        // ignore
      }
    }
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    } catch {
      // ignore cleanup errors
    }
    if (streamToStop) {
      streamToStop.getTracks().forEach((t) => t.stop());
    }
    URL.revokeObjectURL(objectUrl);
  }
}

async function compressVideoInBrowser(
  prepared: PreparedVideoResult,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
  maxDurationSeconds: number = prepared.maxDurationSeconds ?? MAX_VIDEO_DURATION_SECONDS
): Promise<{ blob: Blob; mimeType: string; durationSeconds: number } | null> {
  if (signal?.aborted) throw createAbortError();

  const effectiveMaxDuration = Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, maxDurationSeconds));
  const origDur = prepared.originalDurationSeconds ?? prepared.durationSeconds ?? 0;
  const fastStartReady =
    prepared.videoMimeType === 'video/mp4' ? await hasFastStartMoov(prepared.videoBlob) : false;

  if (
    isVideoAlreadyCompact(
      prepared.videoBlob,
      prepared.videoMimeType,
      prepared.width,
      prepared.height,
      prepared.durationSeconds,
      origDur,
      effectiveMaxDuration,
      fastStartReady
    )
  ) {
    return null;
  }

  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
    return compressVideoViaCanvasFallback(prepared, onProgress, onStatus, signal, effectiveMaxDuration);
  }

  const runMediabunnyPass = async (passConfig: {
    maxShortEdge: number;
    bitrateCap: number;
    audioBitrate: number;
    trimEnd: number;
  }): Promise<
    | { status: 'ok'; blob: Blob; displayW: number; displayH: number; needsTrim: boolean; needsWeightCap: boolean; clipSeconds: number }
    | { status: 'fallback' }
    | { status: 'keepOriginal' }
  > => {
    let input: import('mediabunny').Input | null = null;
    let conversion: import('mediabunny').Conversion | null = null;

    const handleAbort = () => {
      if (conversion) {
        void conversion.cancel().catch(() => {});
      }
    };
    signal?.addEventListener('abort', handleAbort, { once: true });

    try {
      const mb = await import('mediabunny');
      if (signal?.aborted) throw createAbortError();

      input = new mb.Input({
        source: new mb.BlobSource(prepared.videoBlob),
        formats: mb.ALL_FORMATS,
      });

      const videoTrack = await input.getPrimaryVideoTrack();
      if (!videoTrack || !(await videoTrack.canDecode())) {
        return { status: 'fallback' };
      }

      const trackDuration =
        (await videoTrack.computeDuration().catch(() => 0)) || origDur || prepared.durationSeconds || 0;
      const needsTrim = trackDuration > passConfig.trimEnd + 0.05;
      const clipSeconds =
        trackDuration > 0 ? Math.min(passConfig.trimEnd, trackDuration) : passConfig.trimEnd;
      const needsWeightCap = prepared.videoBlob.size > MAX_VIDEO_OUTPUT_BYTES;

      onStatus?.(
        needsTrim
          ? `Découpe à ${Math.round(passConfig.trimEnd)} s & compression MP4 720p...`
          : needsWeightCap
            ? 'Compression vidéo MP4 ≤ 15 Mo...'
            : 'Compression vidéo MP4 720p...'
      );

      const displayW = (await videoTrack.getDisplayWidth()) || prepared.width || 640;
      const displayH = (await videoTrack.getDisplayHeight()) || prepared.height || 360;
      const maxLongEdge = Math.round((passConfig.maxShortEdge * 16) / 9);
      const maxW = displayW >= displayH ? maxLongEdge : passConfig.maxShortEdge;
      const maxH = displayW >= displayH ? passConfig.maxShortEdge : maxLongEdge;
      const scale = Math.min(1, maxW / displayW, maxH / displayH);
      const targetW = Math.max(2, Math.round((displayW * scale) / 2) * 2);
      const targetH = Math.max(2, Math.round((displayH * scale) / 2) * 2);
      const videoPacketStats = await videoTrack.computePacketStats(90).catch(() => null);
      const sourceFps =
        videoPacketStats &&
        Number.isFinite(videoPacketStats.averagePacketRate) &&
        videoPacketStats.averagePacketRate > 1 &&
        videoPacketStats.averagePacketRate < 240
          ? videoPacketStats.averagePacketRate
          : TARGET_VIDEO_FPS;
      const targetFps = sourceFps > TARGET_VIDEO_FPS + 2 ? TARGET_VIDEO_FPS : undefined;
      const targetVideoBps = Math.min(
        passConfig.bitrateCap,
        computeTargetVideoBps(clipSeconds, 14 * 1024 * 1024)
      );

      const videoQuality = new mb.Quality({
        bitrate: targetVideoBps,
        bitrateMode: 'variable',
      });

      const videoCodec = await mb.getFirstEncodableVideoCodec(['avc'], {
        width: targetW,
        height: targetH,
        quality: videoQuality,
        ...(targetFps ? { frameRate: targetFps } : {}),
      });

      if (!videoCodec) {
        return { status: 'fallback' };
      }

      const audioTrack = await input.getPrimaryAudioTrack();
      let audioOptions: import('mediabunny').ConversionAudioOptions | undefined;

      if (audioTrack) {
        const inAudioCodec = await audioTrack.getCodec();
        const audioStats = await audioTrack.computePacketStats(120).catch(() => null);
        const canCopyAac =
          inAudioCodec === 'aac' &&
          (!audioStats || audioStats.averageBitrate <= 256_000);

        if (!canCopyAac) {
          const canDecodeAudio = await audioTrack.canDecode();
          if (!canDecodeAudio) {
            return { status: 'fallback' };
          }
          const encodableAudio = await mb.getFirstEncodableAudioCodec(['aac'], {
            quality: new mb.Quality({ bitrate: passConfig.audioBitrate, bitrateMode: 'variable' }),
            numberOfChannels: 2,
          });
          if (!encodableAudio) {
            return { status: 'fallback' };
          }
          audioOptions = {
            codec: encodableAudio,
            quality: new mb.Quality({ bitrate: passConfig.audioBitrate, bitrateMode: 'variable' }),
            numberOfChannels: 2,
          };
        }
      }

      const target = new mb.BufferTarget();
      const output = new mb.Output({
        format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
        target,
      });

      const effectiveClipEnd =
        trackDuration > 0 ? Math.min(passConfig.trimEnd, trackDuration) : passConfig.trimEnd;

      conversion = await mb.Conversion.init({
        input,
        output,
        tracks: 'primary',
        trim: { start: 0, end: effectiveClipEnd },
        showWarnings: false,
        video: {
          codec: videoCodec,
          width: targetW,
          height: targetH,
          fit: 'contain',
          ...(targetFps ? { frameRate: targetFps } : {}),
          keyFrameInterval: 1,
          quality: videoQuality,
          hardwareAcceleration: 'prefer-hardware',
          forceTranscode: true,
        },
        audio: audioOptions,
      });

      if (!conversion.isValid) {
        return { status: 'fallback' };
      }

      let lastReportAt = 0;
      let lastPct = -1;
      let lastProgressAt = Date.now();
      let reachedEndAt = 0;
      const compressionStartedAt = Date.now();
      let watchdogTimedOut = false;

      conversion.onProgress = (progress) => {
        if (signal?.aborted) return;
        lastProgressAt = Date.now();
        const now = performance.now();
        const rawPct = Math.min(100, Math.max(0, Math.round(progress * 100)));
        if (rawPct >= 99 && reachedEndAt === 0) {
          reachedEndAt = Date.now();
        }
        const mappedPct = Math.min(35, Math.round(progress * 35));
        if (rawPct === lastPct && now - lastReportAt < 85) return;
        if (now - lastReportAt < 85 && rawPct < 100) return;
        lastReportAt = now;
        lastPct = rawPct;
        onProgress?.(mappedPct);
        onStatus?.(
          rawPct >= 100
            ? 'Finalisation de la vidéo compressée...'
            : needsTrim
              ? `Découpe ${Math.round(passConfig.trimEnd)} s & compression (${rawPct}%)...`
              : `Compression vidéo (${rawPct}%)...`
        );
      };

      const activeConversion = conversion;
      const execPromise = activeConversion.execute();
      execPromise.catch(() => {});

      const outcome = await new Promise<'done' | 'timeout' | 'abort'>((resolve) => {
        let settled = false;
        let watchdogTimer = 0;

        const finish = (result: 'done' | 'timeout' | 'abort') => {
          if (settled) return;
          settled = true;
          window.clearInterval(watchdogTimer);
          signal?.removeEventListener('abort', onRaceAbort);
          resolve(result);
        };

        const onRaceAbort = () => {
          void activeConversion.cancel().catch(() => {});
          finish('abort');
        };

        watchdogTimer = window.setInterval(() => {
          const now = Date.now();
          const inactivityLimit = reachedEndAt > 0 ? 6_000 : 15_000;
          const postEndExceeded = reachedEndAt > 0 && now - reachedEndAt > 6_500;
          if (
            postEndExceeded ||
            now - lastProgressAt > inactivityLimit ||
            now - compressionStartedAt > 120_000
          ) {
            watchdogTimedOut = true;
            void activeConversion.cancel().catch(() => {});
            finish('timeout');
          }
        }, 600);

        signal?.addEventListener('abort', onRaceAbort, { once: true });
        if (signal?.aborted) {
          onRaceAbort();
          return;
        }

        execPromise.then(
          () => finish('done'),
          () => finish(signal?.aborted ? 'abort' : 'timeout')
        );
      });

      if (outcome === 'abort' || signal?.aborted) throw createAbortError();
      if (outcome === 'timeout' || watchdogTimedOut) {
        return { status: 'fallback' };
      }

      const buffer = target.buffer;
      if (!buffer || buffer.byteLength === 0) {
        return { status: 'fallback' };
      }

      const compressedBlob = new Blob([buffer], { type: 'video/mp4' });
      const isMp4OrMov = ['video/mp4', 'video/quicktime'].includes(prepared.videoMimeType);
      if (
        !needsTrim &&
        !needsWeightCap &&
        trackDuration > 0 &&
        trackDuration <= effectiveMaxDuration + 0.1 &&
        prepared.videoBlob.size <= MAX_VIDEO_OUTPUT_BYTES &&
        isMp4OrMov &&
        isWithin720p(displayW, displayH) &&
        compressedBlob.size >= prepared.videoBlob.size * 0.96
      ) {
        return { status: 'keepOriginal' };
      }

      return {
        status: 'ok',
        blob: compressedBlob,
        displayW,
        displayH,
        needsTrim,
        needsWeightCap,
        clipSeconds,
      };
    } catch (err) {
      if (signal?.aborted || isUploadAbortError(err)) {
        throw createAbortError();
      }
      return { status: 'fallback' };
    } finally {
      signal?.removeEventListener('abort', handleAbort);
      try {
        input?.dispose();
      } catch {
        // ignore dispose errors on timed-out conversion
      }
    }
  };

  const pass1 = await runMediabunnyPass({
    maxShortEdge: MAX_VIDEO_HEIGHT,
    bitrateCap: TARGET_VIDEO_BITRATE_BPS,
    audioBitrate: 96_000,
    trimEnd: effectiveMaxDuration,
  });

  if (pass1.status === 'keepOriginal') return null;
  if (pass1.status === 'fallback') {
    return compressVideoViaCanvasFallback(prepared, onProgress, onStatus, signal, effectiveMaxDuration);
  }

  if (pass1.blob.size <= MAX_VIDEO_OUTPUT_BYTES) {
    return {
      blob: pass1.blob,
      mimeType: 'video/mp4',
      durationSeconds: Math.max(1, Math.min(effectiveMaxDuration, Math.round(pass1.clipSeconds))),
    };
  }

  // Pass 2: if output still exceeds 15 Mo (e.g. VBR overshoot on hardware encoder), tighten bitrate & 540p
  onStatus?.('Réduction supplémentaire sous 15 Mo...');
  const tighterBps = Math.min(650_000, computeTargetVideoBps(pass1.clipSeconds, 11 * 1024 * 1024));
  const pass2 = await runMediabunnyPass({
    maxShortEdge: 540,
    bitrateCap: tighterBps,
    audioBitrate: 64_000,
    trimEnd: effectiveMaxDuration,
  });

  if (pass2.status === 'ok' && pass2.blob.size <= MAX_VIDEO_OUTPUT_BYTES) {
    return {
      blob: pass2.blob,
      mimeType: 'video/mp4',
      durationSeconds: Math.max(1, Math.min(effectiveMaxDuration, Math.round(pass2.clipSeconds))),
    };
  }

  // Pass 3: reduce resolution to 480p / lower bitrate while preserving full duration (<= 30 s)
  const targetBps480 = Math.min(480_000, computeTargetVideoBps(pass1.clipSeconds, 10 * 1024 * 1024));
  onStatus?.('Compression optimisée (480p) pour mobile...');
  const pass3 = await runMediabunnyPass({
    maxShortEdge: 480,
    bitrateCap: targetBps480,
    audioBitrate: 64_000,
    trimEnd: effectiveMaxDuration,
  });
  let pass4: Awaited<ReturnType<typeof runMediabunnyPass>> | null = null;
  if (pass3.status === 'ok') {
    if (pass3.blob.size <= MAX_VIDEO_OUTPUT_BYTES) {
      return {
        blob: pass3.blob,
        mimeType: 'video/mp4',
        durationSeconds: Math.max(1, Math.min(effectiveMaxDuration, Math.round(pass3.clipSeconds))),
      };
    }

    // Pass 4: 360p fallback if hardware VBR still exceeded 15 Mo
    const targetBps360 = Math.min(340_000, computeTargetVideoBps(pass1.clipSeconds, 8 * 1024 * 1024));
    onStatus?.('Compression légère finale (360p)...');
    pass4 = await runMediabunnyPass({
      maxShortEdge: 360,
      bitrateCap: targetBps360,
      audioBitrate: 48_000,
      trimEnd: effectiveMaxDuration,
    });
    if (pass4.status === 'ok' && pass4.blob.size <= MAX_VIDEO_OUTPUT_BYTES) {
      return {
        blob: pass4.blob,
        mimeType: 'video/mp4',
        durationSeconds: Math.max(1, Math.min(effectiveMaxDuration, Math.round(pass4.clipSeconds))),
      };
    }
  }

  const candidates = [pass1, pass2, pass3, pass4]
    .filter((p): p is Extract<typeof pass1, { status: 'ok' }> => Boolean(p && p.status === 'ok'))
    .sort((a, b) => a.blob.size - b.blob.size);
  const bestPass = candidates[0] ?? pass1;
  return {
    blob: bestPass.blob,
    mimeType: 'video/mp4',
    durationSeconds: Math.max(1, Math.min(effectiveMaxDuration, Math.round(bestPass.clipSeconds))),
  };
}

export type SupabaseMediaFolder = 'posts' | 'statuts' | 'uploads';

export async function uploadCompressedMedia(
  blob: Blob,
  mimeType: string,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
  folder: SupabaseMediaFolder = 'uploads',
  fileName?: string
): Promise<string> {
  const releaseTrack = trackActiveMediaUploadStart();
  try {
    const ext = inferExtensionFromMime(
      mimeType,
      mimeType.startsWith('video/') ? 'mp4' : 'webp'
    );
    const resolvedName = fileName || `media.${ext}`;
    const res = await uploadBlobToFjTechMedia({
      folder,
      blob,
      mimeType,
      fileName: resolvedName,
      onProgress,
      onStatus,
      signal,
    });
    return res.publicUrl;
  } finally {
    releaseTrack();
  }
}

const clientCompressionCache = new WeakMap<
  PreparedVideoResult,
  { blob: Blob; mimeType: string; durationSeconds: number } | null
>();

export async function uploadPreparedVideoMedia(
  prepared: PreparedVideoResult,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
  maxDurationSeconds: number = MAX_VIDEO_DURATION_SECONDS,
  folder: SupabaseMediaFolder = 'posts',
  fileName?: string
): Promise<UploadedVideoMedia> {
  if (signal?.aborted) throw createAbortError();
  const releaseTrack = trackActiveMediaUploadStart();

  try {
    let currentPct = 0;
    const emitMonotonic = (pct: number) => {
      currentPct = Math.max(currentPct, Math.min(100, Math.round(pct)));
      onProgress?.(currentPct);
    };

    const effectiveMaxDuration = Math.min(
      MAX_VIDEO_DURATION_SECONDS,
      Math.max(1, maxDurationSeconds)
    );

    // Defense-in-depth guard: only enforce non-empty file & 30s max duration (no weight limit on input)
    validateVideoSizeBytes(prepared.originalSizeBytes);
    validateVideoSizeBytes(prepared.videoBlob.size);
    validateVideoDurationSeconds(
      prepared.originalDurationSeconds || prepared.durationSeconds,
      effectiveMaxDuration
    );

    // Step 1: Compress valid video client-side BEFORE upload (max 720p, MP4 H.264/AAC)
    let compressedClient: { blob: Blob; mimeType: string; durationSeconds: number } | null;
    if (clientCompressionCache.has(prepared)) {
      compressedClient = clientCompressionCache.get(prepared) ?? null;
      if (compressedClient) {
        emitMonotonic(35);
      }
    } else {
      compressedClient = await compressVideoInBrowser(
        prepared,
        emitMonotonic,
        onStatus,
        signal,
        effectiveMaxDuration
      );

      // Strict safeguard: if original file exceeded 30s, 15 Mo, or needed MP4/WebM conversion,
      // force a Canvas fallback attempt rather than ever uploading an uncompressed heavy file.
      const originalNeedsCutOrConvert =
        prepared.wasTrimmed ||
        prepared.videoBlob.size > MAX_VIDEO_OUTPUT_BYTES ||
        prepared.durationSeconds <= 0 ||
        (prepared.originalDurationSeconds || 0) > effectiveMaxDuration + 0.1 ||
        !['video/mp4', 'video/webm'].includes(prepared.videoMimeType);

      if (!compressedClient && originalNeedsCutOrConvert) {
        compressedClient = await compressVideoViaCanvasFallback(
          prepared,
          emitMonotonic,
          onStatus,
          signal,
          effectiveMaxDuration,
          undefined,
          MAX_VIDEO_HEIGHT,
          true,
          0
        );
      }
      clientCompressionCache.set(prepared, compressedClient);
    }

    if (signal?.aborted) throw createAbortError();

    const rawTooLong =
      !compressedClient &&
      (prepared.wasTrimmed ||
        prepared.durationSeconds <= 0 ||
        (prepared.originalDurationSeconds || 0) > effectiveMaxDuration + 0.1);
    const rawNeedsCompressionForStorage =
      !compressedClient &&
      (prepared.videoBlob.size > MAX_VIDEO_STORAGE_BYTES ||
        !['video/mp4', 'video/webm'].includes(prepared.videoMimeType));

    if (rawTooLong || rawNeedsCompressionForStorage) {
      throw new Error(
        'Votre navigateur n’a pas pu compresser ce format vidéo. Essayez de convertir la vidéo en MP4 ou utilisez Chrome.'
      );
    }

    const blobToUpload = compressedClient ? compressedClient.blob : prepared.videoBlob;
    const mimeToUpload = compressedClient ? compressedClient.mimeType : prepared.videoMimeType;
    const clientCompressed = Boolean(compressedClient);

    if (blobToUpload.size > MAX_VIDEO_STORAGE_BYTES) {
      throw new Error(
        `Même après compression, la vidéo pèse ${formatFileSize(blobToUpload.size)}. Essayez une résolution plus basse avant l'envoi.`
      );
    }

    const progressStart = Math.max(clientCompressed ? 35 : 0, Math.min(90, currentPct));
    onStatus?.(
      clientCompressed && blobToUpload.size < prepared.originalSizeBytes
        ? `Envoi parallèle miniature + vidéo (${formatFileSize(prepared.originalSizeBytes)} → ${formatFileSize(blobToUpload.size)})...`
        : `Envoi parallèle miniature + vidéo (${formatFileSize(blobToUpload.size)})...`
    );

    let thumbRatio = 0;
    let videoRatio = 0;
    const emitCombinedProgress = () => {
      const combined = thumbRatio * 0.04 + videoRatio * 0.96;
      const mapped = progressStart + combined * Math.max(1, 99 - progressStart);
      emitMonotonic(mapped);
    };

    const videoExt = inferExtensionFromMime(mimeToUpload, 'mp4');
    const resolvedVideoName = fileName || `video.${videoExt}`;
    const thumbExt = inferExtensionFromMime(prepared.thumbnailMimeType || 'image/jpeg', 'jpg');

    const thumbnailPromise = uploadBlobToFjTechMedia({
      folder,
      blob: prepared.thumbnailBlob,
      mimeType: prepared.thumbnailMimeType || 'image/jpeg',
      fileName: `thumb_${resolvedVideoName.replace(/\.[^.]+$/, '')}.${thumbExt}`,
      onProgress: (pct) => {
        thumbRatio = Math.min(1, Math.max(thumbRatio, pct / 100));
        emitCombinedProgress();
      },
      signal,
    })
      .then((res) => {
        thumbRatio = 1;
        emitCombinedProgress();
        return res.publicUrl;
      })
      .catch((err) => {
        if (signal?.aborted || isUploadAbortError(err)) throw err;
        thumbRatio = 1;
        emitCombinedProgress();
        return '';
      });

    const videoPromise = uploadBlobToFjTechMedia({
      folder,
      blob: blobToUpload,
      mimeType: mimeToUpload,
      fileName: resolvedVideoName,
      onProgress: (pct) => {
        videoRatio = Math.min(1, Math.max(videoRatio, pct / 100));
        emitCombinedProgress();
      },
      onStatus,
      signal,
    }).then((res) => {
      videoRatio = 1;
      emitCombinedProgress();
      return res;
    });

    const [thumbnailUrl, videoPayload] = await Promise.all([thumbnailPromise, videoPromise]);

    const finalSizeBytes = blobToUpload.size;
    const resolvedDuration = Math.min(
      effectiveMaxDuration,
      Math.max(
        1,
        Math.round(compressedClient?.durationSeconds ?? prepared.durationSeconds ?? effectiveMaxDuration)
      )
    );

    onStatus?.(`Vidéo prête (${formatFileSize(finalSizeBytes)})`);
    emitMonotonic(100);

    return {
      videoUrl: videoPayload.publicUrl,
      thumbnailUrl,
      finalSizeBytes,
      originalSizeBytes: prepared.originalSizeBytes,
      wasCompressed: clientCompressed || prepared.wasCompressed,
      durationSeconds: resolvedDuration,
    };
  } finally {
    releaseTrack();
  }
}

export function startPreparedVideoPreupload(
  prepared: PreparedVideoResult,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  folder: SupabaseMediaFolder = 'posts'
): VideoPreuploadController {
  const controller = new AbortController();
  let completed = false;
  let aborted = false;
  let completedResult: UploadedVideoMedia | null = null;
  let lastPercent = 0;
  let lastStatus = '';

  const progressListeners = new Set<(percent: number) => void>();
  const statusListeners = new Set<(status: string) => void>();
  if (onProgress) progressListeners.add(onProgress);
  if (onStatus) statusListeners.add(onStatus);

  const emitProgress = (pct: number) => {
    lastPercent = Math.max(lastPercent, Math.min(100, pct));
    for (const listener of progressListeners) {
      listener(lastPercent);
    }
  };

  const emitStatus = (msg: string) => {
    if (aborted) return;
    lastStatus = msg;
    for (const listener of statusListeners) {
      listener(msg);
    }
  };

  const promise = uploadPreparedVideoMedia(
    prepared,
    emitProgress,
    emitStatus,
    controller.signal,
    MAX_VIDEO_DURATION_SECONDS,
    folder
  ).then((res) => {
    completed = true;
    completedResult = res;
    emitProgress(100);
    return res;
  });
  promise.catch(() => {});

  return {
    promise,
    abort: () => {
      if (aborted || completed) return;
      aborted = true;
      controller.abort();
    },
    isCompleted: () => completed,
    isAborted: () => aborted,
    getResult: () => completedResult,
    subscribe: (nextOnProgress, nextOnStatus) => {
      if (nextOnProgress) {
        progressListeners.add(nextOnProgress);
        nextOnProgress(lastPercent);
      }
      if (nextOnStatus) {
        statusListeners.add(nextOnStatus);
        if (lastStatus) nextOnStatus(lastStatus);
      }
      return () => {
        if (nextOnProgress) progressListeners.delete(nextOnProgress);
        if (nextOnStatus) statusListeners.delete(nextOnStatus);
      };
    },
    getSnapshot: () => ({ percent: lastPercent, status: lastStatus }),
  };
}

export function prefetchVideoHead(url?: string): void {
  if (!url || !url.startsWith('https://')) {
    return;
  }
  warmUpcomingVideos([{ videoUrl: url }]);
}

function inferExtensionFromMime(mimeType: string, fallback = 'mp4'): string {
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  if (clean === 'video/webm') return 'webm';
  if (clean === 'video/mp4' || clean === 'video/quicktime') return 'mp4';
  if (clean === 'image/webp') return 'webp';
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'jpg';
  if (clean === 'image/png') return 'png';
  if (clean === 'image/gif') return 'gif';
  if (clean === 'image/avif') return 'avif';
  return fallback;
}

function triggerAnchorDownload(href: string, filename: string, openInNewTab = false): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  if (openInNewTab) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  // Delay DOM cleanup so iOS Safari and mobile WebViews don't abort the download mid-dispatch
  window.setTimeout(() => {
    try {
      link.remove();
    } catch {
      // ignore cleanup errors
    }
  }, 1500);
}

function isStandaloneIosDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const standalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  return Boolean(standalone);
}

async function saveDownloadedBlobToDevice(
  blob: Blob,
  filename: string,
  mimeType: string
): Promise<void> {
  if (isStandaloneIosDevice() && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: mimeType || blob.type || 'application/octet-stream' });
      const canShareFiles =
        typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return;
      }
    } catch (shareErr) {
      if (shareErr instanceof Error && shareErr.name === 'AbortError') {
        return;
      }
      // Fall through to anchor download if share fails
    }
  }

  const blobUrl = URL.createObjectURL(blob);
  triggerAnchorDownload(blobUrl, filename);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

class MediaDownloadHttpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaDownloadHttpError';
  }
}

const DOWNLOAD_SLICE_BYTES = 4 * 1024 * 1024; // 4 Mo per HTTP Range resume slice

function parseTotalFromContentRange(header: string | null): number {
  if (!header) return 0;
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(header);
  if (!match) return 0;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

async function readResponseBytesResumable(
  resp: Response,
  onChunk: (chunk: Uint8Array) => void
): Promise<number> {
  let bytesRead = 0;
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          onChunk(value);
          bytesRead += value.byteLength;
        }
      }
    } finally {
      reader.releaseLock();
    }
    return bytesRead;
  }

  const buf = await resp.arrayBuffer();
  if (buf.byteLength > 0) {
    const view = new Uint8Array(buf);
    onChunk(view);
    bytesRead += view.byteLength;
  }
  return bytesRead;
}

async function fetchMediaBytesResumable(
  fetchUrl: string,
  mode: RequestMode,
  emitPct: (pct: number) => void
): Promise<{ blob: Blob; mime: string }> {
  const parts: BlobPart[] = [];
  let received = 0;
  let total = 0;
  let cleanMime = '';

  // Step 1: Simple GET without custom Range header first (avoids CORS preflight failures on photos/CDNs)
  const initialResp = await fetch(fetchUrl, {
    cache: 'no-store',
    mode,
  });

  if (initialResp.status === 404) {
    throw new MediaDownloadHttpError('Ce fichier média est introuvable.');
  }
  if (!initialResp.ok) {
    throw new Error(`HTTP ${initialResp.status}`);
  }

  const initMime = (initialResp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (initMime === 'application/json' || initMime === 'text/html') {
    throw new MediaDownloadHttpError('Ce fichier média n’est plus disponible.');
  }
  if (initMime) cleanMime = initMime;

  const initLen = Number(initialResp.headers.get('content-length') || 0);
  if (Number.isFinite(initLen) && initLen > 0) {
    total = initLen;
  }

  try {
    await readResponseBytesResumable(initialResp, (chunk) => {
      parts.push(chunk as BlobPart);
      received += chunk.byteLength;
      if (total > 0) {
        emitPct((received / total) * 100);
      } else {
        emitPct(Math.min(85, 10 + Math.round(received / (256 * 1024))));
      }
    });
  } catch (streamErr) {
    if (received === 0) throw streamErr;
    // Partial stream received: fall through to Range resume loop below
  }

  if (total === 0 && received > 0) {
    total = received;
  }

  // Step 2: If connection dropped mid-stream with remaining bytes, resume via HTTP Range
  let stalledRetries = 0;
  while (total > 0 && received < total) {
    const rangeEnd = Math.min(total - 1, received + DOWNLOAD_SLICE_BYTES - 1);
    const rangeHeader = `bytes=${received}-${rangeEnd}`;
    let sliceBytesRead = 0;

    try {
      const resp = await fetch(fetchUrl, {
        cache: 'no-store',
        headers: { Range: rangeHeader },
        mode,
      });

      if (resp.status === 404) {
        throw new MediaDownloadHttpError('Ce fichier média est introuvable.');
      }
      if (resp.status === 416) {
        if (received > 0) break;
        throw new MediaDownloadHttpError('Erreur lors du téléchargement du média.');
      }
      if (!resp.ok && resp.status !== 206) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const respMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (respMime === 'application/json' || respMime === 'text/html') {
        throw new MediaDownloadHttpError('Ce fichier média n’est plus disponible.');
      }
      if (!cleanMime && respMime) cleanMime = respMime;

      if (resp.status === 206) {
        const contentRangeTotal = parseTotalFromContentRange(resp.headers.get('content-range'));
        if (contentRangeTotal > 0) total = contentRangeTotal;
        sliceBytesRead = await readResponseBytesResumable(resp, (chunk) => {
          parts.push(chunk as BlobPart);
          received += chunk.byteLength;
          if (total > 0) emitPct((received / total) * 100);
        });
      } else {
        // Server ignored Range and returned 200: skip already-received bytes
        let bytesToSkip = received;
        sliceBytesRead = await readResponseBytesResumable(resp, (chunk) => {
          if (bytesToSkip >= chunk.byteLength) {
            bytesToSkip -= chunk.byteLength;
            return;
          }
          const effective = bytesToSkip > 0 ? chunk.subarray(bytesToSkip) : chunk;
          bytesToSkip = 0;
          parts.push(effective as BlobPart);
          received += effective.byteLength;
          if (total > 0) emitPct((received / total) * 100);
        });
        if (received >= total) break;
      }

      if (sliceBytesRead === 0) {
        stalledRetries += 1;
        if (stalledRetries >= 4) {
          throw new Error('Connexion interrompue pendant le téléchargement.');
        }
        await new Promise((r) => window.setTimeout(r, 400 * stalledRetries));
      } else {
        stalledRetries = 0;
      }
    } catch (sliceErr) {
      if (sliceErr instanceof MediaDownloadHttpError) throw sliceErr;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new MediaDownloadHttpError('Connexion Internet interrompue.');
      }
      stalledRetries += 1;
      if (stalledRetries >= 4) {
        throw sliceErr;
      }
      await new Promise((r) => window.setTimeout(r, 400 * stalledRetries));
    }
  }

  if (received === 0 || parts.length === 0 || (total > 0 && received < total)) {
    throw new MediaDownloadHttpError('Téléchargement incomplet, veuillez réessayer.');
  }

  return {
    blob: new Blob(parts, { type: cleanMime || 'application/octet-stream' }),
    mime: cleanMime,
  };
}

export async function fastDownloadMedia(
  url: string,
  suggestedName: string,
  onProgress?: (percent: number) => void,
  options?: { mediaKind?: 'image' | 'video' }
): Promise<void> {
  if (!url) {
    throw new MediaDownloadHttpError('Lien média invalide.');
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine && !url.startsWith('blob:')) {
    throw new MediaDownloadHttpError('Connexion Internet requise pour télécharger ce média.');
  }

  const safeBase =
    suggestedName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'fj-cameroun-media';
  const extMatch = /\.(mp4|webm|mov|webp|jpg|jpeg|png|gif|avif)(?:\?|$)/i.exec(url);
  const initialExt = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : '';
  const isImageByExt = ['webp', 'jpg', 'png', 'gif', 'avif'].includes(initialExt);
  const defaultExt =
    options?.mediaKind === 'image' || isImageByExt
      ? 'jpg'
      : options?.mediaKind === 'video'
        ? 'mp4'
        : 'jpg';
  const initialFilename = `${safeBase}.${initialExt || defaultExt}`;

  if (url.startsWith('blob:')) {
    onProgress?.(100);
    triggerAnchorDownload(url, initialFilename);
    return;
  }

  let maxReportedPct = 1;
  const emitPct = (pct: number) => {
    maxReportedPct = Math.max(maxReportedPct, Math.min(99, Math.round(pct)));
    onProgress?.(maxReportedPct);
  };

  try {
    let result: { blob: Blob; mime: string };
    try {
      result = await fetchMediaBytesResumable(url, 'cors', emitPct);
    } catch (directErr) {
      if (directErr instanceof MediaDownloadHttpError) {
        throw directErr;
      }
      // Fallback via same-origin download proxy for external CDNs without CORS headers
      const proxyHref = buildSameOriginMediaDownloadProxyHref(url, safeBase);
      if (!proxyHref) throw directErr;
      result = await fetchMediaBytesResumable(proxyHref, 'same-origin', emitPct);
    }

    const fallbackExt =
      initialExt ||
      (result.mime.startsWith('video/')
        ? 'mp4'
        : result.mime.startsWith('image/')
          ? 'jpg'
          : defaultExt);
    const resolvedExt = initialExt || inferExtensionFromMime(result.mime, fallbackExt);
    const filename = `${safeBase}.${resolvedExt}`;
    const resolvedMime =
      result.mime || (resolvedExt === 'mp4' || resolvedExt === 'webm' ? `video/${resolvedExt}` : 'image/jpeg');

    onProgress?.(100);
    await saveDownloadedBlobToDevice(result.blob, filename, resolvedMime);
  } catch (err) {
    if (err instanceof MediaDownloadHttpError) {
      throw err;
    }
    // Final native attachment fallback (forces Content-Disposition: attachment without leaving the app in a broken tab)
    const fallbackHref = isSupabaseStoragePublicUrl(url)
      ? buildMediaDownloadHref(url, safeBase)
      : buildSameOriginMediaDownloadProxyHref(url, safeBase) || url;
    onProgress?.(100);
    triggerAnchorDownload(fallbackHref, initialFilename, false);
  }
}
