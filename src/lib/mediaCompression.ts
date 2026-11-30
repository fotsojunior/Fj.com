import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, storage } from './firebase';
import { buildMediaDownloadHref } from './url';

export const MAX_VIDEO_OUTPUT_BYTES = 20 * 1024 * 1024; // 20 Mo max après découpe/compression
export const MAX_VIDEO_INPUT_BYTES = 35 * 1024 * 1024; // 35 Mo seuil d'entrée standard
export const MAX_VIDEO_RAW_INPUT_BYTES = 200 * 1024 * 1024; // 200 Mo max brut avant découpe/compression auto
export const MAX_AUDIO_INPUT_BYTES = 30 * 1024 * 1024; // 30 Mo max
export const MAX_VIDEO_DURATION_SECONDS = 30; // 30 secondes max
export const MAX_VIDEO_HEIGHT = 720; // 720p max
export const TARGET_VIDEO_FPS = 24; // 24 fps max
export const TARGET_VIDEO_BITRATE_BPS = 1_500_000; // ~1.5 Mbps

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

export interface PreparedAudioResult {
  audioBlob: Blob;
  audioMimeType: string;
  fileExtension: string;
  fileName: string;
  durationSeconds: number;
  durationLabel: string;
  previewUrl: string;
  sizeBytes: number;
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

export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1080;
  const quality = options.quality ?? 0.78;

  if (!file.type.startsWith('image/')) {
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
        el.onerror = () => reject(new Error('Impossible de lire cette image.'));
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

async function extractVideoMetadataAndThumb(file: File): Promise<{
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
      const metaTimer = window.setTimeout(() => finish(false), 3200);
      video.onloadedmetadata = () => finish(true);
      video.onerror = () => finish(false);
      video.src = objectUrl;
    });

    if (!loadedOk) {
      const thumbnailBlob = await createFallbackVideoThumbnailBlob();
      return {
        durationSeconds: 0,
        width: 0,
        height: 0,
        thumbnailBlob,
        previewPlayable: false,
        needsServerProbe: true,
      };
    }

    const durationSeconds = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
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

    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 360;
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

  if (file.size <= 0) {
    throw new Error('Ce fichier vidéo est vide.');
  }

  if (file.size > MAX_VIDEO_RAW_INPUT_BYTES) {
    throw new Error(
      `Cette vidéo pèse ${formatFileSize(file.size)}, ce qui dépasse la limite brute maximale de 200 Mo.`
    );
  }

  const effectiveMaxDuration = Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, maxDurationSeconds));

  onStatus?.('Analyse rapide de la vidéo...');
  const {
    durationSeconds,
    width,
    height,
    thumbnailBlob,
    previewPlayable,
    needsServerProbe,
  } = await extractVideoMetadataAndThumb(file);

  const needsTrim = durationSeconds > effectiveMaxDuration + 0.1;
  const needsWeightReduction = file.size > MAX_VIDEO_OUTPUT_BYTES;

  if (needsTrim && needsWeightReduction) {
    onStatus?.(
      `Vidéo (${formatDurationLabel(durationSeconds)} · ${formatFileSize(file.size)}) → découpe auto à ${effectiveMaxDuration} s & ≤ 20 Mo...`
    );
  } else if (needsTrim) {
    onStatus?.(
      `Vidéo de ${formatDurationLabel(durationSeconds)} → découpe auto à ${effectiveMaxDuration} s...`
    );
  } else if (needsWeightReduction) {
    onStatus?.(
      `Vidéo de ${formatFileSize(file.size)} → compression auto ≤ 20 Mo...`
    );
  }

  const normalizedMime = inferVideoMimeType(file);
  const clampedDuration =
    durationSeconds > 0 ? Math.min(effectiveMaxDuration, Math.max(1, Math.round(durationSeconds))) : 0;
  const exceeds720p =
    width > 0 && height > 0 && (Math.min(width, height) > MAX_VIDEO_HEIGHT || Math.max(width, height) > 1280);
  const needsTranscode =
    needsTrim ||
    needsWeightReduction ||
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
    durationLabel: clampedDuration > 0 ? formatDurationLabel(clampedDuration) : 'Vidéo',
    originalDurationSeconds: durationSeconds > 0 ? Math.round(durationSeconds) : 0,
    maxDurationSeconds: effectiveMaxDuration,
    wasTrimmed: needsTrim,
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

export function isSupportedAudioFile(file: File): boolean {
  const rawMime = file.type.split(';')[0].trim().toLowerCase();
  if (rawMime.startsWith('video/') || rawMime.startsWith('image/')) return false;
  if (rawMime.startsWith('audio/')) return true;
  if (!rawMime || rawMime === 'application/octet-stream') {
    return /\.(mp3|m4a|aac|wav|ogg|opus|weba|flac|amr)$/i.test(file.name);
  }
  return false;
}

function inferAudioMimeAndExt(file: File): { mimeType: string; ext: string } {
  const raw = file.type.split(';')[0].trim().toLowerCase();
  const extMatch = /\.([a-z0-9]+)$/i.exec(file.name);
  const rawExt = extMatch ? extMatch[1].toLowerCase() : '';
  const cleanExt = rawExt === 'weba' ? 'webm' : rawExt;

  const mimeToExt: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/x-aac': 'aac',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/wave': 'wav',
    'audio/ogg': 'ogg',
    'audio/opus': 'opus',
    'audio/webm': 'webm',
    'audio/flac': 'flac',
    'audio/x-flac': 'flac',
    'audio/3gpp': '3gp',
    'audio/amr': 'amr',
  };

  if (raw && mimeToExt[raw]) {
    return { mimeType: raw, ext: mimeToExt[raw] };
  }
  const extToMime: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    opus: 'audio/opus',
    webm: 'audio/webm',
    flac: 'audio/flac',
    '3gp': 'audio/3gpp',
    amr: 'audio/amr',
  };
  if (cleanExt && extToMime[cleanExt]) {
    return { mimeType: raw || extToMime[cleanExt], ext: cleanExt };
  }
  return { mimeType: raw || 'audio/mpeg', ext: cleanExt || 'mp3' };
}

export async function inspectAndPrepareAudio(file: File): Promise<PreparedAudioResult> {
  if (!isSupportedAudioFile(file)) {
    throw new Error('Veuillez choisir un fichier audio valide (MP3, M4A, AAC, WAV, OGG).');
  }
  if (file.size <= 0) {
    throw new Error('Ce fichier audio est vide.');
  }
  if (file.size > MAX_AUDIO_INPUT_BYTES) {
    throw new Error(
      `Cette musique pèse ${formatFileSize(file.size)}, ce qui dépasse la limite de 30 Mo.`
    );
  }

  const { mimeType, ext } = inferAudioMimeAndExt(file);
  const previewUrl = URL.createObjectURL(file);

  const durationSeconds = await new Promise<number>((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    let settled = false;
    const finish = (dur: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      resolve(dur);
    };
    const timer = window.setTimeout(() => finish(0), 5000);
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      finish(dur);
    };
    audio.onerror = () => finish(0);
    audio.src = previewUrl;
  });

  const cleanName = file.name.replace(/\.[^.]+$/, '').trim() || 'Musique sélectionnée';
  const roundedDuration = durationSeconds > 0 ? Math.max(1, Math.round(durationSeconds)) : 0;

  return {
    audioBlob: file,
    audioMimeType: mimeType,
    fileExtension: ext,
    fileName: cleanName.slice(0, 80),
    durationSeconds: roundedDuration,
    durationLabel: roundedDuration > 0 ? formatDurationLabel(roundedDuration) : 'Audio',
    previewUrl,
    sizeBytes: file.size,
  };
}

function isWithin720p(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  return Math.min(width, height) <= MAX_VIDEO_HEIGHT && Math.max(width, height) <= 1280;
}

function isVideoAlreadyCompact(
  blob: Blob,
  mimeType: string,
  width: number,
  height: number,
  durationSeconds: number,
  originalDurationSeconds: number,
  maxDurationSeconds: number
): boolean {
  if (blob.size > MAX_VIDEO_OUTPUT_BYTES) return false;
  if (durationSeconds <= 0 || durationSeconds > maxDurationSeconds + 0.1) return false;
  if (originalDurationSeconds > maxDurationSeconds + 0.1) return false;
  const isMp4 = mimeType === 'video/mp4';
  if (!isMp4 || !isWithin720p(width, height)) return false;
  if (blob.size <= 1.2 * 1024 * 1024) {
    return true;
  }
  const estimatedBitrate = durationSeconds > 0 ? (blob.size * 8) / durationSeconds : 0;
  return estimatedBitrate > 0 && estimatedBitrate <= TARGET_VIDEO_BITRATE_BPS && blob.size <= 3 * 1024 * 1024;
}

function computeTargetVideoBps(clipSeconds: number, maxOutputBytes = 18.5 * 1024 * 1024): number {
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
  maxShortEdge = MAX_VIDEO_HEIGHT
): Promise<{ blob: Blob; mimeType: string } | null> {
  if (signal?.aborted) throw createAbortError();
  if (typeof MediaRecorder === 'undefined' || prepared.previewPlayable === false) {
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
  video.src = objectUrl;

  let recorder: MediaRecorder | null = null;
  let rafId = 0;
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
    const targetVideoBps = bitrateCap ?? computeTargetVideoBps(totalDur);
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
        ? `Découpe à ${effectiveMaxDur} s & compression...`
        : 'Compression vidéo 720p (24 fps)...'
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

    recorder.start(400);
    await video.play();
    const playStartedAt = Date.now();

    let finishClip = () => {};
    const drawFrame = () => {
      if (signal?.aborted) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      const ratio = totalDur > 0 ? Math.min(1, Math.max(0, video.currentTime / totalDur)) : 0;
      const rawPct = Math.round(ratio * 100);
      onProgress?.(Math.min(35, Math.round(ratio * 35)));
      onStatus?.(
        needsTrim
          ? `Découpe ${effectiveMaxDur} s & compression (${rawPct}%)...`
          : `Compression vidéo (${rawPct}%)...`
      );
      if (video.currentTime >= totalDur || Date.now() - playStartedAt >= totalDur * 1000 + 350) {
        finishClip();
        return;
      }
      if (!video.paused && !video.ended) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };
    rafId = window.requestAnimationFrame(drawFrame);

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

    if (outBlob.size > MAX_VIDEO_OUTPUT_BYTES && !bitrateCap) {
      return compressVideoViaCanvasFallback(
        prepared,
        onProgress,
        onStatus,
        signal,
        effectiveMaxDur,
        Math.min(800_000, computeTargetVideoBps(totalDur, 14 * 1024 * 1024)),
        540
      );
    }

    if (
      !needsTrim &&
      !needsWeightCap &&
      prepared.videoMimeType === 'video/mp4' &&
      isWithin720p(vw, vh) &&
      outBlob.size >= prepared.videoBlob.size * 0.96
    ) {
      return null;
    }
    return { blob: outBlob, mimeType: outMime };
  } catch (err) {
    if (signal?.aborted || isUploadAbortError(err)) throw createAbortError();
    return null;
  } finally {
    window.cancelAnimationFrame(rafId);
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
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
): Promise<{ blob: Blob; mimeType: string } | null> {
  if (signal?.aborted) throw createAbortError();

  const effectiveMaxDuration = Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, maxDurationSeconds));
  const origDur = prepared.originalDurationSeconds ?? prepared.durationSeconds ?? 0;

  if (
    isVideoAlreadyCompact(
      prepared.videoBlob,
      prepared.videoMimeType,
      prepared.width,
      prepared.height,
      prepared.durationSeconds,
      origDur,
      effectiveMaxDuration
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
          ? `Découpe à ${Math.round(passConfig.trimEnd)} s & compression 720p...`
          : needsWeightCap
            ? 'Compression vidéo ≤ 20 Mo...'
            : 'Compression vidéo 720p (24 fps)...'
      );

      const displayW = (await videoTrack.getDisplayWidth()) || prepared.width || 640;
      const displayH = (await videoTrack.getDisplayHeight()) || prepared.height || 360;
      const maxLongEdge = Math.round((passConfig.maxShortEdge * 16) / 9);
      const maxW = displayW >= displayH ? maxLongEdge : passConfig.maxShortEdge;
      const maxH = displayW >= displayH ? passConfig.maxShortEdge : maxLongEdge;
      const scale = Math.min(1, maxW / displayW, maxH / displayH);
      const targetW = Math.max(2, Math.round((displayW * scale) / 2) * 2);
      const targetH = Math.max(2, Math.round((displayH * scale) / 2) * 2);
      const targetFps = TARGET_VIDEO_FPS;
      const targetVideoBps = Math.min(
        passConfig.bitrateCap,
        computeTargetVideoBps(clipSeconds, 18.5 * 1024 * 1024)
      );

      const videoQuality = new mb.Quality({
        bitrate: targetVideoBps,
        bitrateMode: 'variable',
      });

      const videoCodec = await mb.getFirstEncodableVideoCodec(['avc'], {
        width: targetW,
        height: targetH,
        quality: videoQuality,
        frameRate: targetFps,
      });

      if (!videoCodec) {
        return { status: 'fallback' };
      }

      const audioTrack = await input.getPrimaryAudioTrack();
      let audioOptions: import('mediabunny').ConversionAudioOptions | undefined;

      if (audioTrack) {
        const canDecodeAudio = await audioTrack.canDecode();
        if (!canDecodeAudio) {
          return { status: 'fallback' };
        }
        const inAudioCodec = await audioTrack.getCodec();
        const audioStats = await audioTrack.computePacketStats(120).catch(() => null);
        const canCopyAac =
          inAudioCodec === 'aac' &&
          audioStats !== null &&
          audioStats.averageBitrate > 0 &&
          audioStats.averageBitrate <= 128_000;

        if (!canCopyAac) {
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

      conversion = await mb.Conversion.init({
        input,
        output,
        tracks: 'primary',
        ...(needsTrim || trackDuration <= 0
          ? { trim: { start: 0, end: passConfig.trimEnd } }
          : {}),
        showWarnings: false,
        video: {
          codec: videoCodec,
          width: targetW,
          height: targetH,
          fit: 'contain',
          frameRate: targetFps,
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
          const inactivityLimit = reachedEndAt > 0 ? 4_000 : 8_000;
          const postEndExceeded = reachedEndAt > 0 && now - reachedEndAt > 4_500;
          if (
            postEndExceeded ||
            now - lastProgressAt > inactivityLimit ||
            now - compressionStartedAt > 45_000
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
        return { status: 'keepOriginal' };
      }

      const compressedBlob = new Blob([buffer], { type: 'video/mp4' });
      const isMp4OrMov = ['video/mp4', 'video/quicktime'].includes(prepared.videoMimeType);
      if (
        !needsTrim &&
        !needsWeightCap &&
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
    return { blob: pass1.blob, mimeType: 'video/mp4' };
  }

  // Pass 2: if output still exceeds 20 Mo (e.g. VBR overshoot on hardware encoder), tighten bitrate & 540p
  onStatus?.('Réduction supplémentaire sous 20 Mo...');
  const tighterBps = Math.min(850_000, computeTargetVideoBps(pass1.clipSeconds, 14 * 1024 * 1024));
  const pass2 = await runMediabunnyPass({
    maxShortEdge: 540,
    bitrateCap: tighterBps,
    audioBitrate: 64_000,
    trimEnd: effectiveMaxDuration,
  });

  if (pass2.status === 'ok' && pass2.blob.size <= MAX_VIDEO_OUTPUT_BYTES) {
    return { blob: pass2.blob, mimeType: 'video/mp4' };
  }

  // Pass 3: proportional trim so output is strictly <= 20 Mo if encoder ignored bitrate ceiling
  const referenceSize = pass2.status === 'ok' ? pass2.blob.size : pass1.blob.size;
  const shortenedEnd = Math.max(
    4,
    Math.floor(pass1.clipSeconds * ((18 * 1024 * 1024) / Math.max(1, referenceSize)))
  );
  if (shortenedEnd < pass1.clipSeconds) {
    const pass3 = await runMediabunnyPass({
      maxShortEdge: 540,
      bitrateCap: tighterBps,
      audioBitrate: 64_000,
      trimEnd: shortenedEnd,
    });
    if (pass3.status === 'ok' && pass3.blob.size <= MAX_VIDEO_OUTPUT_BYTES) {
      return { blob: pass3.blob, mimeType: 'video/mp4' };
    }
  }

  return {
    blob: pass2.status === 'ok' && pass2.blob.size < pass1.blob.size ? pass2.blob : pass1.blob,
    mimeType: 'video/mp4',
  };
}

function assertSafeStorageUrl(url: string): string {
  const clean = url.trim();
  if (!clean || clean.startsWith('data:') || !clean.startsWith('https://')) {
    throw new Error('URL Firebase Storage invalide.');
  }
  return clean;
}

let firebaseStorageUnavailable = false;
let storageAvailabilityProbePromise: Promise<boolean> | null = null;
try {
  storage.maxUploadRetryTime = 180_000; // 3 min retry budget for unstable 3G/4G drops
  storage.maxOperationRetryTime = 30_000;
} catch {
  // ignore immutable mock storage properties
}

async function probeFirebaseStorageAvailability(): Promise<boolean> {
  if (firebaseStorageUnavailable) return false;
  if (storageAvailabilityProbePromise) return storageAvailabilityProbePromise;
  const bucket = storage.app.options.storageBucket || 'gen-lang-client-0987257069.firebasestorage.app';
  storageAvailabilityProbePromise = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2200);
    try {
      const resp = await fetch(
        `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
        { method: 'GET', signal: controller.signal }
      );
      if (resp.status === 404) {
        firebaseStorageUnavailable = true;
        return false;
      }
      // 401/403 on unauthenticated bucket listing simply means Storage rules require auth;
      // authenticated uploadBytesResumable will still succeed when Storage is provisioned.
      return true;
    } catch {
      return true;
    } finally {
      window.clearTimeout(timer);
    }
  })();
  return storageAvailabilityProbePromise;
}

function isBucketMissingStorageError(err: unknown): boolean {
  const e = err as { code?: string; status?: number; serverResponse?: string; message?: string } | null;
  if (!e) return false;
  const code = e.code || '';
  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated'
  ) {
    return true;
  }
  if (e.status === 404 || e.status === 403 || e.status === 401) return true;
  const serverResp = String(e.serverResponse || e.message || '');
  return (
    serverResp.includes('"code": 404') ||
    serverResp.includes('Not Found') ||
    serverResp.includes('Permission denied')
  );
}

function mapFirebaseStorageError(err: unknown, signal?: AbortSignal): Error {
  if (isBucketMissingStorageError(err)) {
    firebaseStorageUnavailable = true;
    return new Error('Stockage cloud non initialisé, bascule vers le relais serveur...');
  }
  const code = (err as { code?: string } | null)?.code || '';
  if (code === 'storage/canceled') {
    if (signal?.aborted) return createAbortError();
    return new Error('Transfert interrompu, reprise automatique en cours...');
  }
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return new Error("Accès refusé par Firebase Storage. Vérifiez votre connexion ou les règles Storage.");
  }
  if (code === 'storage/quota-exceeded') {
    return new Error('Quota Firebase Storage dépassé.');
  }
  if (code === 'storage/retry-limit-exceeded') {
    return new Error('Connexion réseau instable pendant l’envoi vers Firebase Storage.');
  }
  if (err instanceof Error) return err;
  return new Error("Erreur lors de l'envoi vers Firebase Storage.");
}

class StorageStallError extends Error {
  constructor(message = 'Envoi Firebase Storage bloqué.') {
    super(message);
    this.name = 'StorageStallError';
  }
}

function getDownloadUrlWithTimeout(
  storageRef: ReturnType<typeof ref>,
  timeoutMs = 15_000
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new StorageStallError('Délai dépassé lors de la récupération du lien Storage.'));
      }
    }, timeoutMs);
    getDownloadURL(storageRef).then(
      (url) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(url);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}

function attemptSingleFirebaseResumableUpload(options: {
  blob: Blob;
  mimeType: string;
  folder: 'videos' | 'thumbnails' | 'images';
  objectPath: string;
  progressStart: number;
  progressEnd: number;
  onProgress?: (percent: number) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<UploadResultPayload> {
  const {
    blob,
    mimeType,
    folder,
    objectPath,
    progressStart,
    progressEnd,
    onProgress,
    onStatus,
    signal,
  } = options;

  const storageRef = ref(storage, objectPath);
  const uploadTask = uploadBytesResumable(storageRef, blob, {
    contentType: mimeType || (folder === 'videos' ? 'video/mp4' : 'image/jpeg'),
    cacheControl: 'public,max-age=31536000',
  });

  let maxReportedPct = progressStart;
  const emitPct = (pct: number) => {
    maxReportedPct = Math.max(maxReportedPct, Math.min(progressEnd, Math.round(pct)));
    onProgress?.(maxReportedPct);
  };

  return new Promise<UploadResultPayload>((resolve, reject) => {
    let settled = false;
    let lastBytes = -1;
    let lastActivityAt = Date.now();
    let nudgedResume = false;
    let nudgedPauseResume = false;
    let pauseRecoveryTimer = 0;

    const handleOffline = () => {
      if (settled || signal?.aborted) return;
      lastActivityAt = Date.now();
      if (folder === 'videos') {
        onStatus?.('Micro-coupure réseau — en attente du signal (reprise auto)...');
      }
    };

    const handleOnline = () => {
      if (settled || signal?.aborted) return;
      lastActivityAt = Date.now();
      nudgedResume = false;
      nudgedPauseResume = false;
      if (folder === 'videos') {
        onStatus?.('Réseau retrouvé — reprise du transfert...');
      }
      try {
        uploadTask.resume();
      } catch {
        // ignore resume errors
      }
    };

    const cleanup = () => {
      signal?.removeEventListener('abort', handleAbort);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.clearInterval(stallTimer);
      window.clearTimeout(pauseRecoveryTimer);
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        uploadTask.cancel();
      } catch {
        // ignore cancel errors
      }
      reject(createAbortError());
    };

    const stallTimer = window.setInterval(() => {
      if (settled || signal?.aborted) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // Offline: keep transfer alive without cancelling; auto-resumes on 'online'
        lastActivityAt = Date.now();
        return;
      }
      const idleMs = Date.now() - lastActivityAt;
      if (idleMs > 6_000 && !nudgedResume) {
        nudgedResume = true;
        if (folder === 'videos') {
          onStatus?.('Micro-coupure — reconnexion en cours...');
        }
        try {
          uploadTask.resume();
        } catch {
          // ignore resume errors
        }
      } else if (idleMs > 15_000 && !nudgedPauseResume) {
        nudgedPauseResume = true;
        if (folder === 'videos') {
          onStatus?.('Reprise automatique du segment...');
        }
        try {
          uploadTask.pause();
          pauseRecoveryTimer = window.setTimeout(() => {
            if (!settled && !signal?.aborted) {
              try {
                uploadTask.resume();
              } catch {
                // ignore
              }
            }
          }, 350);
        } catch {
          // ignore
        }
      } else if (idleMs > 40_000) {
        settled = true;
        cleanup();
        try {
          uploadTask.cancel();
        } catch {
          // ignore cancel errors
        }
        reject(new StorageStallError('Segment bloqué pendant le transfert Firebase Storage.'));
      }
    }, 2000);

    signal?.addEventListener('abort', handleAbort, { once: true });
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (settled || signal?.aborted) return;
        if (snapshot.bytesTransferred > lastBytes) {
          lastBytes = snapshot.bytesTransferred;
          lastActivityAt = Date.now();
          nudgedResume = false;
          nudgedPauseResume = false;
        }
        if (snapshot.state === 'paused' && (typeof navigator === 'undefined' || navigator.onLine)) {
          try {
            uploadTask.resume();
          } catch {
            // ignore resume errors
          }
        }
        const total = snapshot.totalBytes || blob.size || 1;
        const ratio = Math.min(1, Math.max(0, snapshot.bytesTransferred / total));
        const mapped = progressStart + ratio * Math.max(1, progressEnd - progressStart);
        emitPct(mapped);
        if (folder === 'videos') {
          const pctInt = Math.round(ratio * 100);
          onStatus?.(
            `Envoi vidéo (${pctInt}% · ${formatFileSize(snapshot.bytesTransferred)} / ${formatFileSize(total)})...`
          );
        } else if (folder === 'images') {
          onStatus?.(`Envoi image (${Math.round(ratio * 100)}%)...`);
        }
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(mapFirebaseStorageError(error, signal));
      },
      async () => {
        if (settled) return;
        if (signal?.aborted) {
          settled = true;
          cleanup();
          reject(createAbortError());
          return;
        }
        try {
          lastActivityAt = Date.now();
          const downloadUrl = assertSafeStorageUrl(
            await getDownloadUrlWithTimeout(uploadTask.snapshot.ref, 18_000)
          );
          settled = true;
          cleanup();
          onProgress?.(progressEnd);
          resolve({
            url: downloadUrl,
            sizeBytes: blob.size,
            wasCompressed: false,
          });
        } catch (err) {
          settled = true;
          cleanup();
          reject(mapFirebaseStorageError(err, signal));
        }
      }
    );
  });
}

function uploadBlobViaXhr(options: {
  url: string;
  token: string;
  blob: Blob;
  contentType: string;
  folder: 'videos' | 'thumbnails' | 'images';
  progressStart: number;
  progressEnd: number;
  onProgress?: (percent: number) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<UploadResultPayload> {
  const {
    url,
    token,
    blob,
    contentType,
    folder,
    progressStart,
    progressEnd,
    onProgress,
    onStatus,
    signal,
  } = options;

  return new Promise<UploadResultPayload>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', handleAbort);
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        xhr.abort();
      } catch {
        // ignore abort errors
      }
      reject(createAbortError());
    };

    signal?.addEventListener('abort', handleAbort, { once: true });

    xhr.open('POST', url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.timeout = 90_000;

    xhr.upload.onprogress = (ev) => {
      if (settled || signal?.aborted) return;
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : blob.size || 1;
      const ratio = Math.min(1, Math.max(0, ev.loaded / total));
      const mapped = progressStart + ratio * Math.max(1, progressEnd - progressStart);
      onProgress?.(Math.round(mapped));
      if (folder === 'videos') {
        const pctInt = Math.round(ratio * 100);
        onStatus?.(
          `Envoi vidéo (${pctInt}% · ${formatFileSize(ev.loaded)} / ${formatFileSize(total)})...`
        );
      } else if (folder === 'images') {
        onStatus?.(`Envoi image (${Math.round(ratio * 100)}%)...`);
      }
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      let data: { url?: string; sizeBytes?: number; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || '{}') as typeof data;
      } catch {
        // ignore invalid json
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.url) {
        onProgress?.(progressEnd);
        resolve({
          url: data.url,
          sizeBytes: data.sizeBytes ?? blob.size,
          wasCompressed: false,
        });
        return;
      }
      reject(new Error(data.error || `Échec de l'envoi média (${xhr.status}).`));
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Connexion interrompue pendant le transfert.'));
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Délai dépassé pendant l'envoi du média."));
    };

    xhr.send(blob);
  });
}

async function uploadBlobToServerFallback(options: {
  blob: Blob;
  mimeType: string;
  folder: 'videos' | 'thumbnails' | 'images';
  progressStart: number;
  progressEnd: number;
  skipServerRecompress?: boolean;
  generateThumbnail?: boolean;
  maxDurationSeconds?: number;
  onProgress?: (percent: number) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<UploadResultPayload> {
  const {
    blob,
    mimeType,
    folder,
    progressStart,
    progressEnd,
    skipServerRecompress = false,
    generateThumbnail = false,
    maxDurationSeconds = 0,
    onProgress,
    onStatus,
    signal,
  } = options;

  const user = auth.currentUser;
  if (!user) {
    throw new Error('Veuillez vous connecter pour téléverser un fichier.');
  }
  let token = await user.getIdToken();
  if (signal?.aborted) throw createAbortError();

  const cleanMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  const canUseDirectVideoUpload =
    folder === 'videos' &&
    skipServerRecompress &&
    !generateThumbnail &&
    blob.size <= 4 * 1024 * 1024 &&
    (cleanMime === 'video/mp4' || cleanMime === 'video/webm');

  if (folder !== 'videos' || canUseDirectVideoUpload) {
    try {
      return await uploadBlobViaXhr({
        url: '/api/media/upload',
        token,
        blob,
        contentType: cleanMime || (folder === 'videos' ? 'video/mp4' : 'image/webp'),
        folder,
        progressStart,
        progressEnd,
        onProgress,
        onStatus,
        signal,
      });
    } catch (xhrErr) {
      if (signal?.aborted) throw createAbortError();
      const msg = xhrErr instanceof Error ? xhrErr.message : '';
      if (msg.includes('401')) {
        token = await user.getIdToken(true);
        return uploadBlobViaXhr({
          url: '/api/media/upload',
          token,
          blob,
          contentType: cleanMime || (folder === 'videos' ? 'video/mp4' : 'image/webp'),
          folder,
          progressStart,
          progressEnd,
          onProgress,
          onStatus,
          signal,
        });
      }
      throw xhrErr;
    }
  }

  // Chunked upload via server.ts /api/media/upload/*
  let initResp = await fetch('/api/media/upload/init', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mimeType: mimeType || 'video/mp4',
      totalBytes: blob.size,
      compressVideo: !skipServerRecompress,
      generateThumbnail,
      maxDurationSeconds,
    }),
    signal,
  });
  if (initResp.status === 401) {
    token = await user.getIdToken(true);
    initResp = await fetch('/api/media/upload/init', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mimeType: mimeType || 'video/mp4',
        totalBytes: blob.size,
        compressVideo: !skipServerRecompress,
        generateThumbnail,
        maxDurationSeconds,
      }),
      signal,
    });
  }
  if (!initResp.ok) {
    const errBody = await initResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: string }).error || "Impossible d'initialiser l'envoi vidéo."
    );
  }
  const initData = (await initResp.json()) as { uploadId: string; chunkSize?: number };
  const uploadId = initData.uploadId;
  const chunkSize = Math.max(512 * 1024, Math.min(2 * 1024 * 1024, initData.chunkSize || 2 * 1024 * 1024));

  const abortOnSignal = () => {
    void fetch('/api/media/upload/abort', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ uploadId }),
    }).catch(() => {});
  };
  signal?.addEventListener('abort', abortOnSignal, { once: true });

  try {
    const chunks: Array<{ offset: number; end: number }> = [];
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      chunks.push({ offset, end: Math.min(blob.size, offset + chunkSize) });
    }

    const uploadPhaseEnd = skipServerRecompress
      ? Math.max(progressStart + 2, progressEnd - 2)
      : Math.max(progressStart + 5, progressEnd - 15);
    let nextChunkIdx = 0;
    let uploadedBytes = 0;
    const workerCount = Math.min(6, chunks.length);

    const runWorker = async () => {
      while (true) {
        if (signal?.aborted) throw createAbortError();
        const myIdx = nextChunkIdx;
        nextChunkIdx += 1;
        if (myIdx >= chunks.length) return;
        const { offset, end } = chunks[myIdx];
        const slice = blob.slice(offset, end);

        let uploadedChunk = false;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          if (signal?.aborted) throw createAbortError();
          try {
            const chunkResp = await fetch(
              `/api/media/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&offset=${offset}`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/octet-stream',
                },
                body: slice,
                signal,
              }
            );
            if (chunkResp.ok) {
              uploadedChunk = true;
              break;
            }
            if (chunkResp.status === 401 && attempt < 3) {
              token = await user.getIdToken(true);
              continue;
            }
            if (chunkResp.status < 500 && chunkResp.status !== 429) {
              const errBody = await chunkResp.json().catch(() => ({}));
              throw new Error((errBody as { error?: string }).error || `Échec segment (${chunkResp.status}).`);
            }
          } catch (chunkErr) {
            if (signal?.aborted) throw createAbortError();
            if (attempt >= 3) throw chunkErr;
          }
          await new Promise((r) => window.setTimeout(r, 350 * attempt));
        }

        if (!uploadedChunk) {
          throw new Error('Connexion interrompue pendant le transfert.');
        }

        uploadedBytes += end - offset;
        const ratio = Math.min(1, uploadedBytes / blob.size);
        const mapped = progressStart + ratio * Math.max(1, uploadPhaseEnd - progressStart);
        onProgress?.(Math.round(mapped));
        onStatus?.(
          `Envoi de la vidéo (${Math.round(ratio * 100)}%)...`
        );
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    onStatus?.(skipServerRecompress ? 'Finalisation de la vidéo...' : 'Traitement vidéo en cours...');
    let completeResp = await fetch('/api/media/upload/complete', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ uploadId }),
      signal,
    });
    if (completeResp.status === 401) {
      token = await user.getIdToken(true);
      completeResp = await fetch('/api/media/upload/complete', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uploadId }),
        signal,
      });
    }
    if (!completeResp.ok) {
      const errBody = await completeResp.json().catch(() => ({}));
      throw new Error(
        (errBody as { error?: string }).error || 'Impossible de finaliser la vidéo.'
      );
    }
    const completeData = (await completeResp.json()) as {
      status: 'done' | 'processing';
      jobId?: string;
      url?: string;
      thumbnailUrl?: string;
      durationSeconds?: number;
      sizeBytes?: number;
      wasCompressed?: boolean;
    };

    if (completeData.status === 'done' && completeData.url) {
      onProgress?.(progressEnd);
      return {
        url: completeData.url,
        thumbnailUrl: completeData.thumbnailUrl,
        durationSeconds: completeData.durationSeconds,
        sizeBytes: completeData.sizeBytes ?? blob.size,
        wasCompressed: Boolean(completeData.wasCompressed),
      };
    }

    if (!completeData.jobId) {
      throw new Error('Traitement vidéo incomplet.');
    }

    for (let poll = 0; poll < 320; poll += 1) {
      if (signal?.aborted) throw createAbortError();
      await new Promise((r) => window.setTimeout(r, poll < 15 ? 350 : 600));
      let statusResp = await fetch(
        `/api/media/upload/status/${encodeURIComponent(completeData.jobId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        }
      );
      if (statusResp.status === 401) {
        token = await user.getIdToken(true);
        statusResp = await fetch(
          `/api/media/upload/status/${encodeURIComponent(completeData.jobId)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }
        );
      }
      if (!statusResp.ok) {
        throw new Error('Erreur lors de la vérification du traitement vidéo.');
      }
      const st = (await statusResp.json()) as {
        status: 'processing' | 'done' | 'error';
        progress?: number;
        url?: string;
        thumbnailUrl?: string;
        durationSeconds?: number;
        sizeBytes?: number;
        wasCompressed?: boolean;
        error?: string;
      };
      if (st.status === 'done' && st.url) {
        onProgress?.(progressEnd);
        return {
          url: st.url,
          thumbnailUrl: st.thumbnailUrl,
          durationSeconds: st.durationSeconds,
          sizeBytes: st.sizeBytes ?? blob.size,
          wasCompressed: Boolean(st.wasCompressed),
        };
      }
      if (st.status === 'error') {
        throw new Error(st.error || 'Erreur lors de la finalisation vidéo.');
      }
      const serverPct = Math.max(0, Math.min(100, Math.round(st.progress || 0)));
      const mapped = uploadPhaseEnd + (serverPct / 100) * Math.max(1, progressEnd - uploadPhaseEnd);
      onProgress?.(Math.min(progressEnd, Math.round(mapped)));
      onStatus?.(`Traitement vidéo (${serverPct}%)...`);
    }

    throw new Error('La finalisation de la vidéo a pris trop de temps.');
  } finally {
    signal?.removeEventListener('abort', abortOnSignal);
  }
}

function waitForOnlineOrDelay(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const needOnlineWait = typeof navigator !== 'undefined' && !navigator.onLine;
    let settled = false;
    let timer = 0;

    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };

    const onOnline = () => {
      window.setTimeout(finish, 400);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    if (needOnlineWait) {
      window.addEventListener('online', onOnline, { once: true });
      timer = window.setTimeout(finish, 90_000);
    } else {
      timer = window.setTimeout(finish, delayMs);
    }
  });
}

async function uploadBlobToFirebaseStorage(options: {
  blob: Blob;
  mimeType: string;
  folder: 'videos' | 'thumbnails' | 'images';
  progressStart?: number;
  progressEnd?: number;
  skipServerRecompress?: boolean;
  generateThumbnail?: boolean;
  maxDurationSeconds?: number;
  onProgress?: (percent: number) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<UploadResultPayload> {
  const {
    blob,
    mimeType,
    folder,
    progressStart = 0,
    progressEnd = 100,
    skipServerRecompress = false,
    generateThumbnail = false,
    maxDurationSeconds = 0,
    onProgress,
    onStatus,
    signal,
  } = options;

  const user = auth.currentUser;
  if (!user) {
    throw new Error('Veuillez vous connecter pour téléverser un fichier.');
  }
  if (signal?.aborted) {
    throw createAbortError();
  }

  let highWaterPct = progressStart;
  const emitSafeProgress = (pct: number) => {
    highWaterPct = Math.max(highWaterPct, Math.min(progressEnd, Math.round(pct)));
    onProgress?.(highWaterPct);
  };

  if (progressStart > 0) {
    emitSafeProgress(progressStart);
  }

  const ext = inferExtensionFromMime(mimeType, folder === 'videos' ? 'mp4' : 'jpg');
  const maxStorageAttempts = firebaseStorageUnavailable ? 0 : folder === 'videos' ? 4 : 3;
  let lastStorageErr: unknown = null;

  for (let attempt = 1; attempt <= maxStorageAttempts; attempt += 1) {
    if (signal?.aborted) throw createAbortError();
    if (firebaseStorageUnavailable) break;
    const rand = Math.random().toString(36).slice(2, 10);
    const objectPath = `${folder}/${user.uid}/${Date.now()}_${rand}.${ext}`;
    const attemptStart = Math.max(progressStart, highWaterPct);

    try {
      return await attemptSingleFirebaseResumableUpload({
        blob,
        mimeType,
        folder,
        objectPath,
        progressStart: attemptStart,
        progressEnd,
        onProgress: emitSafeProgress,
        onStatus,
        signal,
      });
    } catch (err) {
      if (signal?.aborted || isUploadAbortError(err)) {
        throw createAbortError();
      }
      lastStorageErr = err;
      if (firebaseStorageUnavailable || isBucketMissingStorageError(err)) {
        firebaseStorageUnavailable = true;
        break;
      }
      if (attempt < maxStorageAttempts) {
        if (folder === 'videos') {
          onStatus?.(
            typeof navigator !== 'undefined' && !navigator.onLine
              ? 'Connexion perdue — en attente du réseau (reprise auto)...'
              : `Micro-coupure réseau — nouvelle tentative (${attempt + 1}/${maxStorageAttempts})...`
          );
        }
        await waitForOnlineOrDelay(Math.min(4_000, 1_000 * attempt), signal);
      }
    }
  }

  // Fallback to authenticated server upload with live progress
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      if (folder === 'videos') {
        onStatus?.(`Envoi vidéo (${formatFileSize(blob.size)})...`);
      }
      return await uploadBlobToServerFallback({
        blob,
        mimeType,
        folder,
        progressStart: Math.max(progressStart, highWaterPct),
        progressEnd,
        skipServerRecompress,
        generateThumbnail,
        maxDurationSeconds,
        onProgress: emitSafeProgress,
        onStatus,
        signal,
      });
    } catch (fallbackErr) {
      if (signal?.aborted || isUploadAbortError(fallbackErr)) {
        throw createAbortError();
      }
      throw lastStorageErr instanceof Error && !firebaseStorageUnavailable
        ? lastStorageErr
        : fallbackErr;
    }
  }

  throw lastStorageErr instanceof Error
    ? lastStorageErr
    : new Error("Erreur lors de l'envoi du média.");
}

export async function uploadCompressedMedia(
  blob: Blob,
  mimeType: string,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const releaseTrack = trackActiveMediaUploadStart();
  try {
    const folder = mimeType.startsWith('video/') ? 'videos' : 'images';
    const res = await uploadBlobToFirebaseStorage({
      blob,
      mimeType,
      folder,
      progressStart: 0,
      progressEnd: 100,
      onProgress,
      onStatus,
      signal,
    });
    return res.url;
  } finally {
    releaseTrack();
  }
}

const clientCompressionCache = new WeakMap<
  PreparedVideoResult,
  { blob: Blob; mimeType: string } | null
>();

export async function uploadPreparedVideoMedia(
  prepared: PreparedVideoResult,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
  maxDurationSeconds: number = MAX_VIDEO_DURATION_SECONDS
): Promise<UploadedVideoMedia> {
  if (signal?.aborted) throw createAbortError();
  const releaseTrack = trackActiveMediaUploadStart();

  try {
    let currentPct = 0;
    const emitMonotonic = (pct: number) => {
      currentPct = Math.max(currentPct, Math.min(100, Math.round(pct)));
      onProgress?.(currentPct);
    };

    const effectiveMaxDuration = Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, maxDurationSeconds));

    // Step 1: Trim (max 30s) & compress client-side BEFORE any upload (max 720p, 24 fps, <= 20 Mo)
    let compressedClient: { blob: Blob; mimeType: string } | null;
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
      clientCompressionCache.set(prepared, compressedClient);
    }

    if (signal?.aborted) throw createAbortError();

    const blobToUpload = compressedClient ? compressedClient.blob : prepared.videoBlob;
    const mimeToUpload = compressedClient ? compressedClient.mimeType : prepared.videoMimeType;
    const clientCompressed = Boolean(compressedClient);
    const origDur = prepared.originalDurationSeconds ?? prepared.durationSeconds ?? 0;
    const stillNeedsServerTrimOrCompress =
      !clientCompressed &&
      (blobToUpload.size > MAX_VIDEO_OUTPUT_BYTES ||
        origDur > effectiveMaxDuration + 0.1 ||
        Boolean(prepared.needsServerProbe));

    if (stillNeedsServerTrimOrCompress && blobToUpload.size > MAX_VIDEO_INPUT_BYTES) {
      onStatus?.('Découpe (30 s) & compression serveur ≤ 20 Mo...');
    } else if (blobToUpload.size > MAX_VIDEO_OUTPUT_BYTES && clientCompressed) {
      throw new Error(
        `La vidéo compressée pèse ${formatFileSize(blobToUpload.size)}, ce qui dépasse la limite de 20 Mo.`
      );
    }

    await probeFirebaseStorageAvailability();
    if (signal?.aborted) throw createAbortError();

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

    // Step 2: Upload lightweight .jpg thumbnail and compressed video IN PARALLEL via uploadBytesResumable
    const thumbnailPromise = uploadBlobToFirebaseStorage({
      blob: prepared.thumbnailBlob,
      mimeType: prepared.thumbnailMimeType || 'image/jpeg',
      folder: 'thumbnails',
      progressStart: 0,
      progressEnd: 100,
      onProgress: (pct) => {
        thumbRatio = Math.min(1, Math.max(thumbRatio, pct / 100));
        emitCombinedProgress();
      },
      signal,
    })
      .then((res) => {
        thumbRatio = 1;
        emitCombinedProgress();
        return res.url;
      })
      .catch((err) => {
        if (signal?.aborted || isUploadAbortError(err)) throw err;
        thumbRatio = 1;
        emitCombinedProgress();
        return '';
      });

    const videoPromise = stillNeedsServerTrimOrCompress
      ? uploadBlobToServerFallback({
          blob: blobToUpload,
          mimeType: mimeToUpload,
          folder: 'videos',
          progressStart: 0,
          progressEnd: 100,
          skipServerRecompress: false,
          generateThumbnail: Boolean(prepared.needsServerProbe),
          maxDurationSeconds: effectiveMaxDuration,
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
        })
      : uploadBlobToFirebaseStorage({
          blob: blobToUpload,
          mimeType: mimeToUpload,
          folder: 'videos',
          progressStart: 0,
          progressEnd: 100,
          skipServerRecompress: clientCompressed,
          generateThumbnail: Boolean(prepared.needsServerProbe),
          maxDurationSeconds: effectiveMaxDuration,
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

    const [clientThumbUrl, videoPayload] = await Promise.all([thumbnailPromise, videoPromise]);

    const thumbnailUrl =
      prepared.needsServerProbe && videoPayload.thumbnailUrl
        ? videoPayload.thumbnailUrl
        : clientThumbUrl || videoPayload.thumbnailUrl || '';
    const finalSizeBytes = videoPayload.sizeBytes ?? blobToUpload.size;
    const resolvedDuration =
      videoPayload.durationSeconds && videoPayload.durationSeconds > 0
        ? Math.min(maxDurationSeconds, Math.max(1, Math.round(videoPayload.durationSeconds)))
        : prepared.durationSeconds;

    onStatus?.(`Vidéo prête (${formatFileSize(finalSizeBytes)})`);
    emitMonotonic(100);

    return {
      videoUrl: videoPayload.url,
      thumbnailUrl,
      finalSizeBytes,
      originalSizeBytes: prepared.originalSizeBytes,
      wasCompressed: clientCompressed || Boolean(videoPayload.wasCompressed),
      durationSeconds: resolvedDuration,
    };
  } finally {
    releaseTrack();
  }
}

export function startPreparedVideoPreupload(
  prepared: PreparedVideoResult,
  onProgress?: (percent: number) => void,
  onStatus?: (status: string) => void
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
    controller.signal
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

async function stageBlobOnServer(options: {
  blob: Blob;
  mediaKind: 'image' | 'video' | 'audio';
  mimeType: string;
  fileExtension?: string;
  onBytesUploaded?: (uploadedBytes: number) => void;
  signal?: AbortSignal;
}): Promise<{ uploadId: string; cleanupAbort: () => void }> {
  const { blob, mediaKind, mimeType, fileExtension, onBytesUploaded, signal } = options;
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Veuillez vous connecter pour téléverser un média.');
  }
  if (signal?.aborted) throw createAbortError();

  let token = await user.getIdToken();

  let initResp = await fetch('/api/media/upload/init', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mediaKind,
      mimeType,
      fileExtension,
      totalBytes: blob.size,
      compressVideo: false,
      generateThumbnail: false,
      maxDurationSeconds: 0,
    }),
    signal,
  });

  if (initResp.status === 401) {
    token = await user.getIdToken(true);
    initResp = await fetch('/api/media/upload/init', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mediaKind,
        mimeType,
        fileExtension,
        totalBytes: blob.size,
        compressVideo: false,
        generateThumbnail: false,
        maxDurationSeconds: 0,
      }),
      signal,
    });
  }

  if (!initResp.ok) {
    const errBody = await initResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: string }).error || "Impossible d'initialiser l'envoi du média."
    );
  }

  const initData = (await initResp.json()) as { uploadId: string; chunkSize?: number };
  const uploadId = initData.uploadId;
  const chunkSize = Math.max(
    512 * 1024,
    Math.min(2 * 1024 * 1024, initData.chunkSize || 2 * 1024 * 1024)
  );

  const cleanupAbort = () => {
    void fetch('/api/media/upload/abort', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ uploadId }),
    }).catch(() => {});
  };

  signal?.addEventListener('abort', cleanupAbort, { once: true });

  try {
    const chunks: Array<{ offset: number; end: number }> = [];
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      chunks.push({ offset, end: Math.min(blob.size, offset + chunkSize) });
    }

    let nextIdx = 0;
    let uploadedBytes = 0;
    const workerCount = Math.min(4, chunks.length);

    const runWorker = async () => {
      while (true) {
        if (signal?.aborted) throw createAbortError();
        const myIdx = nextIdx;
        nextIdx += 1;
        if (myIdx >= chunks.length) return;
        const { offset, end } = chunks[myIdx];
        const slice = blob.slice(offset, end);

        let uploaded = false;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          if (signal?.aborted) throw createAbortError();
          try {
            const resp = await fetch(
              `/api/media/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&offset=${offset}`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/octet-stream',
                },
                body: slice,
                signal,
              }
            );
            if (resp.ok) {
              uploaded = true;
              break;
            }
            if (resp.status === 401 && attempt < 3) {
              token = await user.getIdToken(true);
              continue;
            }
            if (resp.status < 500 && resp.status !== 429) {
              const errBody = await resp.json().catch(() => ({}));
              throw new Error(
                (errBody as { error?: string }).error || `Échec segment (${resp.status}).`
              );
            }
          } catch (chunkErr) {
            if (signal?.aborted) throw createAbortError();
            if (attempt >= 3) throw chunkErr;
          }
          await new Promise((r) => window.setTimeout(r, 350 * attempt));
        }

        if (!uploaded) {
          throw new Error('Connexion interrompue pendant le transfert.');
        }

        uploadedBytes += end - offset;
        onBytesUploaded?.(uploadedBytes);
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    signal?.removeEventListener('abort', cleanupAbort);
    return { uploadId, cleanupAbort };
  } catch (err) {
    signal?.removeEventListener('abort', cleanupAbort);
    cleanupAbort();
    throw err;
  }
}

export async function mergeAndUploadStoryMedia(options: {
  preparedImage?: CompressedImageResult | null;
  preparedVideo?: PreparedVideoResult | null;
  preparedAudio: PreparedAudioResult;
  audioStartSeconds?: number;
  audioMixMode?: 'replace' | 'mix';
  photoDurationSeconds?: number;
  onProgress?: (percent: number) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<UploadedVideoMedia> {
  const {
    preparedImage,
    preparedVideo,
    preparedAudio,
    audioStartSeconds = 0,
    audioMixMode = 'replace',
    photoDurationSeconds = 0,
    onProgress,
    onStatus,
    signal,
  } = options;

  if (signal?.aborted) throw createAbortError();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Veuillez vous connecter pour publier votre statut.');
  }
  const releaseTrack = trackActiveMediaUploadStart();
  try {

  const baseType: 'image' | 'video' | '' = preparedVideo
    ? 'video'
    : preparedImage
      ? 'image'
      : '';

  let currentPct = 1;
  const emitPct = (pct: number) => {
    currentPct = Math.max(currentPct, Math.min(100, Math.round(pct)));
    onProgress?.(currentPct);
  };

  let baseBlob = preparedVideo ? preparedVideo.videoBlob : preparedImage?.blob;
  let baseMime = preparedVideo
    ? preparedVideo.videoMimeType
    : preparedImage?.mimeType || 'image/webp';

  if (
    preparedVideo &&
    (preparedVideo.wasTrimmed ||
      preparedVideo.videoBlob.size > MAX_VIDEO_OUTPUT_BYTES ||
      (preparedVideo.originalDurationSeconds ?? preparedVideo.durationSeconds) >
        MAX_VIDEO_DURATION_SECONDS)
  ) {
    let compressedClient = clientCompressionCache.get(preparedVideo) ?? null;
    if (!clientCompressionCache.has(preparedVideo)) {
      compressedClient = await compressVideoInBrowser(
        preparedVideo,
        (pct) => emitPct(Math.round(pct * 0.7)),
        onStatus,
        signal,
        MAX_VIDEO_DURATION_SECONDS
      );
      clientCompressionCache.set(preparedVideo, compressedClient);
    }
    if (compressedClient) {
      baseBlob = compressedClient.blob;
      baseMime = compressedClient.mimeType;
    }
  }

  if (!baseType || !baseBlob) {
    throw new Error('Photo ou vidéo manquante pour la fusion.');
  }

  const totalBytes = baseBlob.size + preparedAudio.audioBlob.size;
  let baseUploadedBytes = 0;
  let audioUploadedBytes = 0;
  const uploadPhaseStart = Math.max(2, currentPct);
  const uploadPhaseSpan = Math.max(10, 65 - uploadPhaseStart);
  const updateUploadProgress = () => {
    const ratio = totalBytes > 0 ? Math.min(1, (baseUploadedBytes + audioUploadedBytes) / totalBytes) : 1;
    emitPct(uploadPhaseStart + ratio * uploadPhaseSpan);
    onStatus?.(
      `Envoi ${baseType === 'image' ? 'photo' : 'vidéo'} + musique (${Math.round(ratio * 100)}%)...`
    );
  };

  onStatus?.(`Envoi ${baseType === 'image' ? 'de la photo' : 'de la vidéo'} et de la musique...`);
  emitPct(uploadPhaseStart);

  const [baseStaged, audioStaged] = await Promise.all([
    stageBlobOnServer({
      blob: baseBlob,
      mediaKind: baseType,
      mimeType: baseMime,
      onBytesUploaded: (n) => {
        baseUploadedBytes = n;
        updateUploadProgress();
      },
      signal,
    }),
    stageBlobOnServer({
      blob: preparedAudio.audioBlob,
      mediaKind: 'audio',
      mimeType: preparedAudio.audioMimeType,
      fileExtension: preparedAudio.fileExtension,
      onBytesUploaded: (n) => {
        audioUploadedBytes = n;
        updateUploadProgress();
      },
      signal,
    }),
  ]);

  if (signal?.aborted) {
    baseStaged.cleanupAbort();
    audioStaged.cleanupAbort();
    throw createAbortError();
  }

  emitPct(68);
  onStatus?.('Fusion de la musique avec votre statut...');

  let token = await user.getIdToken();
  const mergeBody = JSON.stringify({
    baseUploadId: baseStaged.uploadId,
    audioUploadId: audioStaged.uploadId,
    baseType,
    audioStartSeconds,
    audioMixMode,
    photoDurationSeconds,
  });

  let mergeResp = await fetch('/api/media/story/merge', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: mergeBody,
    signal,
  });

  if (mergeResp.status === 401) {
    token = await user.getIdToken(true);
    mergeResp = await fetch('/api/media/story/merge', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: mergeBody,
      signal,
    });
  }

  if (!mergeResp.ok) {
    const errBody = await mergeResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: string }).error || 'Impossible de fusionner la musique avec le statut.'
    );
  }

  const mergeData = (await mergeResp.json()) as {
    status: 'done' | 'processing';
    jobId?: string;
    url?: string;
    thumbnailUrl?: string;
    durationSeconds?: number;
    sizeBytes?: number;
    wasCompressed?: boolean;
  };

  if (mergeData.status === 'done' && mergeData.url) {
    emitPct(100);
    onStatus?.('Statut musical prêt !');
    return {
      videoUrl: mergeData.url,
      thumbnailUrl: mergeData.thumbnailUrl || '',
      finalSizeBytes: mergeData.sizeBytes ?? baseBlob.size,
      originalSizeBytes: totalBytes,
      wasCompressed: Boolean(mergeData.wasCompressed),
      durationSeconds: mergeData.durationSeconds,
    };
  }

  if (!mergeData.jobId) {
    throw new Error('Traitement de fusion incomplet.');
  }

  for (let poll = 0; poll < 320; poll += 1) {
    if (signal?.aborted) throw createAbortError();
    await new Promise((r) => window.setTimeout(r, poll < 15 ? 350 : 600));
    let statusResp = await fetch(
      `/api/media/upload/status/${encodeURIComponent(mergeData.jobId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      }
    );
    if (statusResp.status === 401) {
      token = await user.getIdToken(true);
      statusResp = await fetch(
        `/api/media/upload/status/${encodeURIComponent(mergeData.jobId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        }
      );
    }
    if (!statusResp.ok) {
      throw new Error('Erreur lors de la vérification de la fusion.');
    }
    const st = (await statusResp.json()) as {
      status: 'processing' | 'done' | 'error';
      progress?: number;
      url?: string;
      thumbnailUrl?: string;
      durationSeconds?: number;
      sizeBytes?: number;
      wasCompressed?: boolean;
      error?: string;
    };
    if (st.status === 'done' && st.url) {
      emitPct(100);
      onStatus?.('Statut musical prêt !');
      return {
        videoUrl: st.url,
        thumbnailUrl: st.thumbnailUrl || '',
        finalSizeBytes: st.sizeBytes ?? baseBlob.size,
        originalSizeBytes: totalBytes,
        wasCompressed: Boolean(st.wasCompressed),
        durationSeconds: st.durationSeconds,
      };
    }
    if (st.status === 'error') {
      throw new Error(st.error || 'Erreur lors de la fusion de la musique.');
    }
    const serverPct = Math.max(0, Math.min(100, Math.round(st.progress || 0)));
    emitPct(68 + (serverPct / 100) * 31);
    onStatus?.(`Fusion musique & média (${serverPct}%)...`);
  }

  throw new Error('La fusion de la musique a pris trop de temps.');
  } finally {
    releaseTrack();
  }
}

const prefetchedVideoUrls = new Set<string>();
const MAX_PREFETCHED_URLS = 60;

export function prefetchVideoHead(url?: string): void {
  if (
    !url ||
    (!url.startsWith('/api/media/') && !url.startsWith('https://firebasestorage.googleapis.com/')) ||
    prefetchedVideoUrls.has(url)
  ) {
    return;
  }
  if (prefetchedVideoUrls.size >= MAX_PREFETCHED_URLS) {
    const oldest = prefetchedVideoUrls.values().next().value;
    if (oldest) prefetchedVideoUrls.delete(oldest);
  }
  prefetchedVideoUrls.add(url);
  void fetch(url, {
    headers: { Range: 'bytes=0-262143' },
  }).catch(() => {
    prefetchedVideoUrls.delete(url);
  });
}

function inferExtensionFromMime(mimeType: string, fallback = 'mp4'): string {
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  if (clean === 'video/webm') return 'webm';
  if (clean === 'video/mp4' || clean === 'video/quicktime') return 'mp4';
  if (clean === 'image/webp') return 'webp';
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'jpg';
  if (clean === 'image/png') return 'png';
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
  document.body.removeChild(link);
}

class MediaDownloadHttpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaDownloadHttpError';
  }
}

const DOWNLOAD_SLICE_BYTES = 4 * 1024 * 1024; // 4 Mo per HTTP Range slice (avoids 32 Mo proxy cutoffs & enables exact byte resume)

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

export async function fastDownloadMedia(
  url: string,
  suggestedName: string,
  onProgress?: (percent: number) => void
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
      .slice(0, 48) || 'fj-cameroun-video';
  const extMatch = /\.(mp4|webm|mov|webp|jpg|jpeg|png)(?:\?|$)/i.exec(url);
  const initialExt = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : '';
  const initialFilename = `${safeBase}.${initialExt || 'mp4'}`;

  if (url.startsWith('blob:')) {
    onProgress?.(100);
    triggerAnchorDownload(url, initialFilename);
    return;
  }

  const isLocalMedia = url.startsWith('/api/media/');
  const fetchUrl = isLocalMedia ? buildMediaDownloadHref(url, safeBase) : url;

  let headTotal = 0;
  let headMime = '';
  let supportsRange = isLocalMedia;

  if (isLocalMedia) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const headResp = await fetch(fetchUrl, { method: 'HEAD', cache: 'no-store' });
        if (headResp.status === 404) {
          throw new MediaDownloadHttpError('Cette vidéo est introuvable sur le serveur.');
        }
        if (!headResp.ok) {
          throw new MediaDownloadHttpError('Impossible de télécharger cette vidéo pour le moment.');
        }
        headTotal = Number(headResp.headers.get('content-length') || 0);
        headMime = (headResp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (headMime === 'application/json' || headMime === 'text/html') {
          throw new MediaDownloadHttpError('Ce fichier vidéo n’est plus disponible.');
        }
        const acceptRanges = (headResp.headers.get('accept-ranges') || '').toLowerCase();
        supportsRange = acceptRanges !== 'none';
        break;
      } catch (err) {
        if (err instanceof MediaDownloadHttpError) throw err;
        if (attempt >= 2) break;
        await new Promise((r) => window.setTimeout(r, 250));
      }
    }
  }

  let maxReportedPct = 1;
  const emitPct = (pct: number) => {
    maxReportedPct = Math.max(maxReportedPct, Math.min(99, Math.round(pct)));
    onProgress?.(maxReportedPct);
  };

  try {
    const parts: BlobPart[] = [];
    let received = 0;
    let total = headTotal;
    let cleanMime = headMime;

    if (supportsRange) {
      let stalledRetries = 0;

      while (total === 0 || received < total) {
        const rangeEnd =
          total > 0
            ? Math.min(total - 1, received + DOWNLOAD_SLICE_BYTES - 1)
            : received + DOWNLOAD_SLICE_BYTES - 1;
        const rangeHeader = `bytes=${received}-${rangeEnd}`;
        let sliceBytesRead = 0;

        try {
          const resp = await fetch(fetchUrl, {
            cache: 'no-store',
            headers: { Range: rangeHeader },
            ...(isLocalMedia ? {} : { mode: 'cors' as const }),
          });

          if (resp.status === 404) {
            throw new MediaDownloadHttpError('Cette vidéo est introuvable sur le serveur.');
          }
          if (resp.status === 416) {
            // Range unsatisfied — if we already downloaded everything, finish cleanly
            if (total > 0 && received >= total) break;
            throw new MediaDownloadHttpError('Erreur lors du téléchargement du fichier vidéo.');
          }
          if (!resp.ok && resp.status !== 206) {
            throw new Error(`HTTP ${resp.status}`);
          }

          const respMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
          if (respMime === 'application/json' || respMime === 'text/html') {
            throw new MediaDownloadHttpError('Ce fichier vidéo n’est plus disponible.');
          }
          if (!cleanMime && respMime) cleanMime = respMime;

          if (resp.status === 206) {
            const contentRangeTotal = parseTotalFromContentRange(resp.headers.get('content-range'));
            if (contentRangeTotal > 0) {
              total = contentRangeTotal;
            }
          } else {
            // Server ignored Range and returned 200 OK with full stream
            const respLen = Number(resp.headers.get('content-length') || 0);
            if (respLen > 0) total = respLen;
            if (received > 0) {
              // Discard duplicate prefix bytes seamlessly without losing monotonic progress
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
              if (total > 0 && received >= total) break;
              if (total === 0 && received > 0) break;
              throw new Error('Flux vidéo interrompu avant la fin.');
            }
          }

          sliceBytesRead = await readResponseBytesResumable(resp, (chunk) => {
            parts.push(chunk as BlobPart);
            received += chunk.byteLength;
            if (total > 0) {
              emitPct((received / total) * 100);
            }
          });

          if (resp.status === 200) {
            if (total === 0 && received > 0) {
              total = received;
            }
            if (received >= total) break;
          }

          if (sliceBytesRead === 0) {
            stalledRetries += 1;
            if (stalledRetries >= 6) {
              throw new Error('Connexion interrompue pendant le téléchargement.');
            }
            await new Promise((r) => window.setTimeout(r, Math.min(2500, 350 * stalledRetries)));
          } else {
            stalledRetries = 0;
          }
        } catch (sliceErr) {
          if (sliceErr instanceof MediaDownloadHttpError) throw sliceErr;
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            throw new MediaDownloadHttpError('Connexion Internet interrompue.');
          }
          // Keep whatever bytes were already pushed into `parts` and resume from exact `received` offset!
          if (sliceBytesRead > 0) {
            stalledRetries = 0;
          } else {
            stalledRetries += 1;
          }
          if (stalledRetries >= 6) {
            throw sliceErr;
          }
          await new Promise((r) => window.setTimeout(r, Math.min(2500, 350 * stalledRetries)));
        }
      }
    } else {
      const resp = await fetch(fetchUrl, {
        cache: 'no-store',
        mode: 'cors',
      });

      if (resp.status === 404) {
        throw new MediaDownloadHttpError('Cette vidéo est introuvable sur le serveur.');
      }
      if (!resp.ok) {
        throw new MediaDownloadHttpError('Impossible de télécharger cette vidéo pour le moment.');
      }

      cleanMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (cleanMime === 'application/json' || cleanMime === 'text/html') {
        throw new MediaDownloadHttpError('Ce fichier vidéo n’est plus disponible.');
      }

      total = Number(resp.headers.get('content-length') || 0);
      await readResponseBytesResumable(resp, (chunk) => {
        parts.push(chunk as BlobPart);
        received += chunk.byteLength;
        if (total > 0) {
          emitPct((received / total) * 100);
        }
      });
    }

    if (received === 0 || parts.length === 0 || (total > 0 && received < total)) {
      throw new MediaDownloadHttpError('Téléchargement incomplet, veuillez réessayer.');
    }

    const resolvedExt = initialExt || inferExtensionFromMime(cleanMime, 'mp4');
    const filename = `${safeBase}.${resolvedExt}`;
    const blob = new Blob(parts, { type: cleanMime || 'video/mp4' });

    onProgress?.(100);
    const blobUrl = URL.createObjectURL(blob);
    triggerAnchorDownload(blobUrl, filename);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (err) {
    if (err instanceof MediaDownloadHttpError) {
      throw err;
    }
    if (isLocalMedia) {
      throw new Error('Erreur réseau lors du téléchargement de la vidéo.');
    }
    // External non-CORS URL fallback: open/download in a new tab so the app iframe never navigates away
    onProgress?.(100);
    triggerAnchorDownload(url, initialFilename, true);
  }
}
