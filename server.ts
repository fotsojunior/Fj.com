import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import * as webpush from 'web-push';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 3000);
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const TMP_UPLOAD_DIR = path.resolve(UPLOAD_DIR, '.tmp');
const PUSH_DATA_DIR = path.resolve(process.cwd(), 'data');
const VAPID_KEYS_PATH = path.resolve(PUSH_DATA_DIR, 'vapid-keys.json');
const PUSH_SUBS_PATH = path.resolve(PUSH_DATA_DIR, 'push-subscriptions.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PUSH_DATA_DIR, { recursive: true });

const MAX_VIDEO_INPUT_BYTES = 200 * 1024 * 1024; // 200 Mo
const MAX_AUDIO_INPUT_BYTES = 30 * 1024 * 1024; // 30 Mo
const MAX_IMAGE_INPUT_BYTES = 16 * 1024 * 1024; // 16 Mo
const MAX_STORY_DURATION_SECONDS = 60; // 60 s max pour les statuts
const CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 Mo chunks for fast parallel transfer

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let cachedFirebaseApiKey: string | null = null;
function getFirebaseApiKey(): string {
  if (cachedFirebaseApiKey) return cachedFirebaseApiKey;
  try {
    if (!fs.existsSync(firebaseConfigPath)) return '';
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
      apiKey?: string;
    };
    cachedFirebaseApiKey = parsed.apiKey || '';
    return cachedFirebaseApiKey;
  } catch {
    return '';
  }
}

const MIME_TO_EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mp4',
};

const VIDEO_INPUT_MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'video/3gpp': '3gp',
  'video/mp2t': 'ts',
  'video/mpeg': 'mpeg',
  'video/ogg': 'ogv',
};

const AUDIO_INPUT_MIME_TO_EXT: Record<string, string> = {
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

const ALLOWED_AUDIO_EXTS = new Set([
  'mp3',
  'm4a',
  'aac',
  'wav',
  'ogg',
  'opus',
  'webm',
  'flac',
  '3gp',
  'amr',
]);

const EXT_TO_MIME: Record<string, string> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  webm: 'video/webm',
  mp4: 'video/mp4',
};

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

interface UploadSession {
  uid: string;
  mediaKind: 'video' | 'image' | 'audio';
  mimeType: string;
  inputExt: string;
  totalBytes: number;
  receivedBytes: number;
  chunkBytes: Map<number, number>;
  partPath: string;
  compressVideo: boolean;
  generateThumbnail: boolean;
  maxDurationSeconds: number;
  createdAt: number;
}

const MAX_SESSIONS_PER_USER = 8;
const MAX_TOTAL_SESSIONS = 80;
const MAX_ACTIVE_JOBS_PER_USER = 8;
const FINISHED_JOB_TTL_MS = 15 * 60 * 1000;
const FAST_REMUX_TIMEOUT_MS = 5000;
const FALLBACK_TRANSCODE_TIMEOUT_MS = 240_000;
const COMPLETE_FAST_WAIT_MS = 2500;

interface CompressionJob {
  uid: string;
  status: 'processing' | 'done' | 'error';
  progress: number;
  originalBytes: number;
  sizeBytes?: number;
  wasCompressed?: boolean;
  url?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  error?: string;
  createdAt: number;
  finishedAt?: number;
}

interface VideoProbeInfo {
  durationSeconds: number;
  width: number;
  height: number;
  bitRate: number;
  fps: number;
  videoCodec: string;
  pixFmt: string;
  audioCodec: string;
}

const uploadSessions = new Map<string, UploadSession>();
const compressionJobs = new Map<string, CompressionJob>();
const verifiedTokenCache = new Map<string, { uid: string; expiresAt: number }>();

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function hasValidMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === 'webp') {
    return (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    );
  }
  if (ext === 'jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === 'png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (ext === 'webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  if (ext === 'mp4' || ext === 'mov') {
    const boxType = buf.subarray(4, 8).toString('ascii');
    return (
      boxType === 'ftyp' ||
      boxType === 'moov' ||
      boxType === 'mdat' ||
      boxType === 'wide' ||
      boxType === 'free' ||
      boxType === 'skip' ||
      boxType === 'uuid' ||
      boxType === 'pnot'
    );
  }
  return false;
}

let hasFfmpeg = false;
async function detectFfmpeg(): Promise<void> {
  try {
    await execFileAsync('ffmpeg', ['-version']);
    hasFfmpeg = true;
  } catch {
    hasFfmpeg = false;
  }
}

async function cleanupStaleTempFiles(): Promise<void> {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  try {
    const entries = await fs.promises.readdir(TMP_UPLOAD_DIR);
    await Promise.all(
      entries.map(async (name) => {
        const full = path.resolve(TMP_UPLOAD_DIR, name);
        try {
          const st = await fs.promises.stat(full);
          if (st.mtimeMs < cutoff) {
            await fs.promises.unlink(full).catch(() => {});
          }
        } catch {
          // ignore
        }
      })
    );
  } catch {
    // ignore
  }
  const now = Date.now();
  for (const [id, sess] of uploadSessions.entries()) {
    if (sess.createdAt < cutoff) uploadSessions.delete(id);
  }
  for (const [id, job] of compressionJobs.entries()) {
    if (
      job.createdAt < cutoff ||
      (job.finishedAt !== undefined && now - job.finishedAt > FINISHED_JOB_TTL_MS)
    ) {
      compressionJobs.delete(id);
    }
  }
}

function parseFrameRate(raw?: string): number {
  if (!raw) return 0;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number.parseFloat(parts[0]);
    const den = Number.parseFloat(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return num / den;
    }
  }
  const single = Number.parseFloat(raw);
  return Number.isFinite(single) ? single : 0;
}

async function probeVideoInfo(filePath: string, fileSizeBytes: number): Promise<VideoProbeInfo> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration,bit_rate:stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,bit_rate',
      '-of',
      'json',
      filePath,
    ]);
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string; bit_rate?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        pix_fmt?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        bit_rate?: string;
      }>;
    };
    const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
    const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
    const durationSeconds = Number.parseFloat(parsed.format?.duration || '0') || 0;
    const rawBitRate = Number.parseInt(parsed.format?.bit_rate || '0', 10) || 0;
    const computedBitRate =
      rawBitRate > 0
        ? rawBitRate
        : durationSeconds > 0
          ? Math.round((fileSizeBytes * 8) / durationSeconds)
          : 0;

    return {
      durationSeconds,
      width: Number(videoStream?.width || 0),
      height: Number(videoStream?.height || 0),
      bitRate: computedBitRate,
      fps: parseFrameRate(videoStream?.r_frame_rate),
      videoCodec: (videoStream?.codec_name || '').toLowerCase(),
      pixFmt: (videoStream?.pix_fmt || '').toLowerCase(),
      audioCodec: (audioStream?.codec_name || '').toLowerCase(),
    };
  } catch {
    return {
      durationSeconds: 0,
      width: 0,
      height: 0,
      bitRate: 0,
      fps: 0,
      videoCodec: '',
      pixFmt: '',
      audioCodec: '',
    };
  }
}

interface AudioProbeInfo {
  durationSeconds: number;
  audioCodec: string;
}

async function probeAudioInfo(filePath: string): Promise<AudioProbeInfo> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type,codec_name,duration',
      '-of',
      'json',
      filePath,
    ]);
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        duration?: string;
      }>;
    };
    const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
    const durationSeconds =
      Number.parseFloat(parsed.format?.duration || audioStream?.duration || '0') || 0;
    return {
      durationSeconds,
      audioCodec: (audioStream?.codec_name || '').toLowerCase(),
    };
  } catch {
    return { durationSeconds: 0, audioCodec: '' };
  }
}

async function generateServerThumbnail(videoPath: string, durationSeconds: number): Promise<string | undefined> {
  if (!hasFfmpeg) return undefined;
  const thumbFilename = `${crypto.randomUUID()}.jpg`;
  const thumbPath = path.resolve(UPLOAD_DIR, thumbFilename);
  const seekSec = durationSeconds > 1 ? '0.4' : '0';
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        seekSec,
        '-i',
        videoPath,
        '-vframes',
        '1',
        '-vf',
        "scale='min(720,iw)':-2",
        '-q:v',
        '4',
        thumbPath,
      ],
      { timeout: 5000 }
    );
    const st = await fs.promises.stat(thumbPath);
    if (st.size > 0) {
      return `/api/media/${thumbFilename}`;
    }
    await fs.promises.unlink(thumbPath).catch(() => {});
    return undefined;
  } catch {
    await fs.promises.unlink(thumbPath).catch(() => {});
    return undefined;
  }
}

async function isMp4FastStartReady(filePath: string, fileSize: number): Promise<boolean> {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const hdr = Buffer.alloc(16);
    let offset = 0;
    for (let i = 0; i < 32 && offset + 8 <= fileSize; i += 1) {
      const { bytesRead } = await fh.read(hdr, 0, 16, offset);
      if (bytesRead < 8) break;
      const size32 = hdr.readUInt32BE(0);
      const boxType = hdr.subarray(4, 8).toString('ascii');
      if (boxType === 'moov') return true;
      if (boxType === 'mdat') return false;

      let boxSize = size32;
      if (size32 === 1 && bytesRead >= 16) {
        const hi = hdr.readUInt32BE(8);
        const lo = hdr.readUInt32BE(12);
        boxSize = hi * 0x100000000 + lo;
      } else if (size32 === 0) {
        break;
      }
      if (!Number.isFinite(boxSize) || boxSize < 8) break;
      offset += boxSize;
    }
    return false;
  } catch {
    return false;
  } finally {
    await fh.close();
  }
}

async function runFfmpegFastRemux(
  inputPath: string,
  outputPath: string,
  timeoutMs = FAST_REMUX_TIMEOUT_MS
): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { timeout: timeoutMs }
  );
}

async function runFfmpegCompression(
  inputPath: string,
  outputPath: string,
  probe: VideoProbeInfo,
  inputSizeBytes: number,
  onProgress: (pct: number) => void,
  timeoutMs = FALLBACK_TRANSCODE_TIMEOUT_MS,
  maxDurationSeconds = 0
): Promise<void> {
  // Facebook-grade 720p H.264 Main +faststart streaming profile (fast on 2 vCPUs)
  const effectiveDuration =
    maxDurationSeconds > 0
      ? probe.durationSeconds > 0
        ? Math.min(maxDurationSeconds, probe.durationSeconds)
        : maxDurationSeconds
      : probe.durationSeconds;

  let crf = '24';
  let maxrateKbps = 1300;

  if (effectiveDuration > 600) {
    crf = '28';
    maxrateKbps = 600;
  } else if (effectiveDuration > 180) {
    crf = '26';
    maxrateKbps = 850;
  }

  if (effectiveDuration > 0) {
    const budgetKbps = Math.floor((18 * 1024 * 1024 * 8) / (effectiveDuration * 1000)) - 100;
    maxrateKbps = Math.max(350, Math.min(maxrateKbps, budgetKbps));
  }

  const maxrate = `${maxrateKbps}k`;
  const bufsize = `${maxrateKbps * 2}k`;

  const use540p = effectiveDuration > 180;
  const maxLongEdge = use540p ? 960 : 1280;
  const maxShortEdge = use540p ? 540 : 720;
  const vfFilters = [
    `scale='trunc(if(gt(iw,ih),min(${maxLongEdge},iw),min(${maxShortEdge},iw))/2)*2':-2`,
  ];
  if (probe.fps === 0 || probe.fps > 30) {
    vfFilters.push('fps=30');
  }

  const args = [
    '-y',
    '-fflags',
    '+discardcorrupt',
    '-i',
    inputPath,
    ...(maxDurationSeconds > 0 ? ['-t', String(maxDurationSeconds)] : []),
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    vfFilters.join(','),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'fastdecode',
    '-profile:v',
    'main',
    '-level',
    '3.1',
    '-crf',
    crf,
    '-maxrate',
    maxrate,
    '-bufsize',
    bufsize,
    '-g',
    '60',
    '-keyint_min',
    '60',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-ac',
    '2',
    '-ar',
    '44100',
    '-movflags',
    '+faststart',
    '-max_muxing_queue_size',
    '1024',
    '-threads',
    '0',
    '-progress',
    'pipe:1',
    '-nostats',
    outputPath,
  ];

  await new Promise<void>((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdoutBuf = '';
    let stderrTail = '';
    let timedOut = false;
    let detectedDurationSec = probe.durationSeconds;
    let fallbackTickPct = 1;

    const killTimer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
    }, timeoutMs);

    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number.parseInt(line.slice('out_time_us='.length).trim(), 10);
          if (Number.isFinite(us) && us >= 0) {
            if (detectedDurationSec > 0) {
              const pct = Math.min(
                99,
                Math.max(1, Math.round((us / 1_000_000 / detectedDurationSec) * 100))
              );
              onProgress(pct);
            } else {
              fallbackTickPct = Math.min(95, fallbackTickPct + 2);
              onProgress(fallbackTickPct);
            }
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1500);
      if (detectedDurationSec <= 0) {
        const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderrTail);
        if (durMatch) {
          const hrs = Number.parseInt(durMatch[1], 10) || 0;
          const mins = Number.parseInt(durMatch[2], 10) || 0;
          const secs = Number.parseFloat(durMatch[3]) || 0;
          const total = hrs * 3600 + mins * 60 + secs;
          if (total > 0) detectedDurationSec = total;
        }
      }
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(killTimer);
      if (timedOut) {
        reject(new Error('ffmpeg timeout'));
        return;
      }
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderrTail}`));
    });
  });
}

async function processUploadedVideoJob(jobId: string, session: UploadSession): Promise<void> {
  const job = compressionJobs.get(jobId);
  if (!job) return;

  const finalId = crypto.randomUUID();
  const outFilename = `${finalId}.mp4`;
  const outPath = path.resolve(UPLOAD_DIR, outFilename);

  try {
    const inStat = await fs.promises.stat(session.partPath);
    const probe = hasFfmpeg
      ? await probeVideoInfo(session.partPath, inStat.size)
      : {
          durationSeconds: 0,
          width: 0,
          height: 0,
          bitRate: 0,
          fps: 0,
          videoCodec: '',
          pixFmt: '',
          audioCodec: '',
        };

    const isBrowserDirectFormat =
      session.inputExt === 'mp4' || session.inputExt === 'mov' || session.inputExt === 'webm';

    if (isBrowserDirectFormat && !probe.videoCodec) {
      const checkExt = session.inputExt === 'webm' ? 'webm' : 'mp4';
      const headBuf = Buffer.alloc(16);
      const headFh = await fs.promises.open(session.partPath, 'r');
      try {
        await headFh.read(headBuf, 0, 16, 0);
      } finally {
        await headFh.close();
      }
      if (!hasValidMagicBytes(headBuf, checkExt)) {
        throw new Error('Format vidéo non reconnu ou corrompu.');
      }
    } else if (hasFfmpeg && !probe.videoCodec) {
      throw new Error('Aucune piste vidéo détectée dans ce fichier.');
    }

    const needsDurationTrim =
      session.maxDurationSeconds > 0 &&
      (probe.durationSeconds <= 0 || probe.durationSeconds > session.maxDurationSeconds + 0.1);
    const needsSizeReduction = inStat.size > 20 * 1024 * 1024;

    const rawDetectedDuration =
      probe.durationSeconds > 0 ? Math.max(1, Math.round(probe.durationSeconds)) : undefined;
    const detectedDuration =
      rawDetectedDuration && session.maxDurationSeconds > 0
        ? Math.min(session.maxDurationSeconds, rawDetectedDuration)
        : rawDetectedDuration;

    if (isBrowserDirectFormat) {
      const checkExt = session.inputExt === 'webm' ? 'webm' : 'mp4';
      // Ensure universal playback across Chrome, Safari, iOS, and Android:
      // only allow zero-reencode copy for standard H.264/yuv420p + AAC/MP3 (or WebM VP8/VP9 + Opus)
      const isUniversalVideoCodec =
        checkExt === 'webm'
          ? ['vp8', 'vp9'].includes(probe.videoCodec)
          : probe.videoCodec === 'h264' &&
            (!probe.pixFmt || probe.pixFmt === 'yuv420p' || probe.pixFmt === 'yuvj420p');
      const isUniversalAudioCodec =
        !probe.audioCodec ||
        (checkExt === 'webm'
          ? ['opus', 'vorbis'].includes(probe.audioCodec)
          : ['aac', 'mp3'].includes(probe.audioCodec));

      const needsUniversalTranscode =
        hasFfmpeg && Boolean(probe.videoCodec) && (!isUniversalVideoCodec || !isUniversalAudioCodec);

      if (
        hasFfmpeg &&
        (session.compressVideo || needsUniversalTranscode || needsDurationTrim || needsSizeReduction)
      ) {
        const minDim = probe.width > 0 && probe.height > 0 ? Math.min(probe.width, probe.height) : 9999;
        const maxDim = probe.width > 0 && probe.height > 0 ? Math.max(probe.width, probe.height) : 9999;
        const isWithin720pRes = minDim <= 720 && maxDim <= 1280;
        const alreadyCompact =
          !needsUniversalTranscode &&
          !needsDurationTrim &&
          !needsSizeReduction &&
          isWithin720pRes &&
          (probe.fps === 0 || probe.fps <= 32) &&
          (inStat.size <= 3 * 1024 * 1024 ||
            (probe.bitRate > 0 && probe.bitRate <= 1_450_000));

        if (!alreadyCompact || needsUniversalTranscode) {
          try {
            await runFfmpegCompression(
              session.partPath,
              outPath,
              probe,
              inStat.size,
              (pct) => {
                job.progress = pct;
              },
              FALLBACK_TRANSCODE_TIMEOUT_MS,
              session.maxDurationSeconds
            );
            const outStat = await fs.promises.stat(outPath);
            if (
              outStat.size > 0 &&
              (needsUniversalTranscode ||
                needsDurationTrim ||
                needsSizeReduction ||
                !isWithin720pRes ||
                outStat.size < inStat.size * 0.96)
            ) {
              const thumbnailUrl = session.generateThumbnail
                ? await generateServerThumbnail(outPath, detectedDuration || probe.durationSeconds)
                : undefined;
              await fs.promises.unlink(session.partPath).catch(() => {});
              job.status = 'done';
              job.progress = 100;
              job.sizeBytes = outStat.size;
              job.wasCompressed = true;
              job.url = `/api/media/${outFilename}`;
              job.thumbnailUrl = thumbnailUrl;
              job.durationSeconds = detectedDuration;
              job.finishedAt = Date.now();
              return;
            }
            await fs.promises.unlink(outPath).catch(() => {});
          } catch (transErr) {
            await fs.promises.unlink(outPath).catch(() => {});
            if (needsUniversalTranscode || needsDurationTrim || needsSizeReduction) {
              throw transErr;
            }
          }
        }
      }

      // Fast path 1: MP4 already has moov before mdat (or WebM) -> zero-copy instant move (< 5ms)
      if (
        session.inputExt === 'webm' ||
        (session.inputExt === 'mp4' && (await isMp4FastStartReady(session.partPath, inStat.size)))
      ) {
        const directName = `${finalId}.${checkExt}`;
        const directPath = path.resolve(UPLOAD_DIR, directName);
        await fs.promises.rename(session.partPath, directPath);
        const thumbnailUrl = session.generateThumbnail
          ? await generateServerThumbnail(directPath, probe.durationSeconds)
          : undefined;
        job.status = 'done';
        job.progress = 100;
        job.sizeBytes = inStat.size;
        job.wasCompressed = false;
        job.url = `/api/media/${directName}`;
        job.thumbnailUrl = thumbnailUrl;
        job.durationSeconds = detectedDuration;
        job.finishedAt = Date.now();
        return;
      }

      // Fast path 2: MP4/MOV stream-copy remux (+faststart, zero re-encode)
      if (hasFfmpeg) {
        try {
          job.progress = 60;
          await runFfmpegFastRemux(session.partPath, outPath, FAST_REMUX_TIMEOUT_MS);
          const remuxStat = await fs.promises.stat(outPath);
          if (remuxStat.size > 0) {
            await fs.promises.unlink(session.partPath).catch(() => {});
            const thumbnailUrl = session.generateThumbnail
              ? await generateServerThumbnail(outPath, probe.durationSeconds)
              : undefined;
            job.status = 'done';
            job.progress = 100;
            job.sizeBytes = remuxStat.size;
            job.wasCompressed = false;
            job.url = `/api/media/${outFilename}`;
            job.thumbnailUrl = thumbnailUrl;
            job.durationSeconds = detectedDuration;
            job.finishedAt = Date.now();
            return;
          }
        } catch {
          await fs.promises.unlink(outPath).catch(() => {});
        }
      }

      // Instant fallback for MP4/MOV if remux timed out or ffmpeg unavailable
      const directPath = path.resolve(UPLOAD_DIR, outFilename);
      await fs.promises.rename(session.partPath, directPath);
      const thumbnailUrl = session.generateThumbnail
        ? await generateServerThumbnail(directPath, probe.durationSeconds)
        : undefined;
      job.status = 'done';
      job.progress = 100;
      job.sizeBytes = inStat.size;
      job.wasCompressed = false;
      job.url = `/api/media/${outFilename}`;
      job.thumbnailUrl = thumbnailUrl;
      job.durationSeconds = detectedDuration;
      job.finishedAt = Date.now();
      return;
    }

    // Non-browser container (mkv, avi, 3gp, etc.): compress cleanly to H.264 faststart MP4
    if (hasFfmpeg) {
      const canDirectCopyToMp4 =
        probe.videoCodec === 'h264' &&
        (!probe.pixFmt || probe.pixFmt === 'yuv420p' || probe.pixFmt === 'yuvj420p') &&
        (!probe.audioCodec || probe.audioCodec === 'aac') &&
        probe.bitRate > 0 &&
        probe.bitRate <= 1_800_000;

      if (canDirectCopyToMp4) {
        try {
          job.progress = 40;
          await runFfmpegFastRemux(session.partPath, outPath, FAST_REMUX_TIMEOUT_MS);
          const remuxStat = await fs.promises.stat(outPath);
          if (remuxStat.size > 0) {
            await fs.promises.unlink(session.partPath).catch(() => {});
            const thumbnailUrl = session.generateThumbnail
              ? await generateServerThumbnail(outPath, probe.durationSeconds)
              : undefined;
            job.status = 'done';
            job.progress = 100;
            job.sizeBytes = remuxStat.size;
            job.wasCompressed = false;
            job.url = `/api/media/${outFilename}`;
            job.thumbnailUrl = thumbnailUrl;
            job.durationSeconds = detectedDuration;
            job.finishedAt = Date.now();
            return;
          }
        } catch {
          await fs.promises.unlink(outPath).catch(() => {});
        }
      }

      await runFfmpegCompression(
        session.partPath,
        outPath,
        probe,
        inStat.size,
        (pct) => {
          job.progress = pct;
        },
        FALLBACK_TRANSCODE_TIMEOUT_MS
      );
      const outStat = await fs.promises.stat(outPath);
      if (outStat.size > 0) {
        await fs.promises.unlink(session.partPath).catch(() => {});
        const thumbnailUrl = session.generateThumbnail
          ? await generateServerThumbnail(outPath, probe.durationSeconds)
          : undefined;
        job.status = 'done';
        job.progress = 100;
        job.sizeBytes = outStat.size;
        job.wasCompressed = true;
        job.url = `/api/media/${outFilename}`;
        job.thumbnailUrl = thumbnailUrl;
        job.durationSeconds = detectedDuration;
        job.finishedAt = Date.now();
        return;
      }
    }

    throw new Error('Format vidéo non pris en charge. Utilisez un fichier MP4, MOV ou WebM.');
  } catch (err) {
    await fs.promises.unlink(session.partPath).catch(() => {});
    await fs.promises.unlink(outPath).catch(() => {});
    job.status = 'error';
    job.finishedAt = Date.now();
    job.error =
      err instanceof Error && err.message.includes('timeout')
        ? 'Format vidéo trop lourd à convertir. Exportez votre vidéo en MP4 pour un envoi instantané.'
        : err instanceof Error && (err.message.includes('Format') || err.message.includes('limite') || err.message.includes('vidéo'))
          ? err.message
          : 'Erreur lors du traitement de la vidéo.';
  }
}

async function runFfmpegArgsWithProgress(
  args: string[],
  expectedDurationSec: number,
  onProgress: (pct: number) => void,
  timeoutMs = FALLBACK_TRANSCODE_TIMEOUT_MS
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdoutBuf = '';
    let stderrTail = '';
    let timedOut = false;
    let detectedDurationSec = expectedDurationSec;
    let fallbackTickPct = 5;

    const killTimer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
    }, timeoutMs);

    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number.parseInt(line.slice('out_time_us='.length).trim(), 10);
          if (Number.isFinite(us) && us >= 0) {
            if (detectedDurationSec > 0) {
              const pct = Math.min(
                99,
                Math.max(5, Math.round((us / 1_000_000 / detectedDurationSec) * 100))
              );
              onProgress(pct);
            } else {
              fallbackTickPct = Math.min(95, fallbackTickPct + 3);
              onProgress(fallbackTickPct);
            }
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1500);
      if (detectedDurationSec <= 0) {
        const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderrTail);
        if (durMatch) {
          const hrs = Number.parseInt(durMatch[1], 10) || 0;
          const mins = Number.parseInt(durMatch[2], 10) || 0;
          const secs = Number.parseFloat(durMatch[3]) || 0;
          const total = hrs * 3600 + mins * 60 + secs;
          if (total > 0) detectedDurationSec = total;
        }
      }
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(killTimer);
      if (timedOut) {
        reject(new Error('ffmpeg timeout'));
        return;
      }
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderrTail}`));
    });
  });
}

async function processStoryMergeJob(
  jobId: string,
  baseSession: UploadSession,
  audioSession: UploadSession,
  options: {
    baseType: 'image' | 'video';
    audioStartSeconds: number;
    audioMixMode: 'replace' | 'mix';
    photoDurationSeconds: number;
  }
): Promise<void> {
  const job = compressionJobs.get(jobId);
  if (!job) return;

  const finalId = crypto.randomUUID();
  const outFilename = `${finalId}.mp4`;
  const outPath = path.resolve(UPLOAD_DIR, outFilename);
  const baseWorkPath = path.resolve(TMP_UPLOAD_DIR, `${finalId}-base.${baseSession.inputExt}`);
  const audioWorkPath = path.resolve(TMP_UPLOAD_DIR, `${finalId}-audio.${audioSession.inputExt}`);

  try {
    if (!hasFfmpeg) {
      throw new Error('Le module serveur de fusion audio/vidéo est indisponible.');
    }

    await fs.promises.rename(baseSession.partPath, baseWorkPath);
    await fs.promises.rename(audioSession.partPath, audioWorkPath);

    const audioProbe = await probeAudioInfo(audioWorkPath);
    if (!audioProbe.audioCodec) {
      throw new Error('Aucune piste audio détectée dans la musique sélectionnée.');
    }

    const safeAudioStart = Math.max(
      0,
      Math.min(
        audioProbe.durationSeconds > 1 ? audioProbe.durationSeconds - 1 : 0,
        Number.isFinite(options.audioStartSeconds) ? options.audioStartSeconds : 0
      )
    );
    const availableAudioSec =
      audioProbe.durationSeconds > 0
        ? Math.max(1, audioProbe.durationSeconds - safeAudioStart)
        : 30;

    if (options.baseType === 'image') {
      const headBuf = Buffer.alloc(16);
      const headFh = await fs.promises.open(baseWorkPath, 'r');
      try {
        await headFh.read(headBuf, 0, 16, 0);
      } finally {
        await headFh.close();
      }
      if (!hasValidMagicBytes(headBuf, baseSession.inputExt)) {
        throw new Error("Le format de l'image est invalide.");
      }

      const requestedDur =
        Number.isFinite(options.photoDurationSeconds) && options.photoDurationSeconds > 0
          ? Math.min(MAX_STORY_DURATION_SECONDS, Math.max(3, Math.round(options.photoDurationSeconds)))
          : Math.min(MAX_STORY_DURATION_SECONDS, Math.max(3, Math.round(availableAudioSec)));

      const canLoopFromStart = safeAudioStart < 0.5 && availableAudioSec < requestedDur;
      const targetDuration = canLoopFromStart
        ? requestedDur
        : Math.min(requestedDur, Math.max(2, availableAudioSec));

      const args = [
        '-y',
        '-loop',
        '1',
        '-framerate',
        '10',
        '-i',
        baseWorkPath,
        ...(canLoopFromStart ? ['-stream_loop', '-1'] : []),
        ...(safeAudioStart >= 0.5 ? ['-ss', safeAudioStart.toFixed(2)] : []),
        '-i',
        audioWorkPath,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-vf',
        "scale='trunc(if(gt(iw,ih),min(1080,iw),min(720,iw))/2)*2':-2,format=yuv420p",
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-tune',
        'stillimage',
        '-profile:v',
        'main',
        '-level',
        '3.1',
        '-crf',
        '25',
        '-r',
        '10',
        '-g',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-ac',
        '2',
        '-ar',
        '44100',
        '-t',
        targetDuration.toFixed(2),
        '-shortest',
        '-movflags',
        '+faststart',
        '-max_muxing_queue_size',
        '1024',
        '-threads',
        '0',
        '-progress',
        'pipe:1',
        '-nostats',
        outPath,
      ];

      await runFfmpegArgsWithProgress(
        args,
        targetDuration,
        (pct) => {
          job.progress = pct;
        },
        FALLBACK_TRANSCODE_TIMEOUT_MS
      );

      const outStat = await fs.promises.stat(outPath);
      if (outStat.size <= 0) {
        throw new Error('La fusion photo + musique a échoué.');
      }

      // Preserve the uploaded image directly as instant crisp poster thumbnail
      const thumbExt =
        baseSession.inputExt === 'png' || baseSession.inputExt === 'jpg'
          ? baseSession.inputExt
          : 'webp';
      const thumbFilename = `${crypto.randomUUID()}.${thumbExt}`;
      const thumbPath = path.resolve(UPLOAD_DIR, thumbFilename);
      await fs.promises.copyFile(baseWorkPath, thumbPath);

      job.status = 'done';
      job.progress = 100;
      job.sizeBytes = outStat.size;
      job.wasCompressed = true;
      job.url = `/api/media/${outFilename}`;
      job.thumbnailUrl = `/api/media/${thumbFilename}`;
      job.durationSeconds = Math.min(
        MAX_STORY_DURATION_SECONDS,
        Math.max(1, Math.round(targetDuration))
      );
      job.finishedAt = Date.now();
      return;
    }

    // Video + Music merge
    const baseStat = await fs.promises.stat(baseWorkPath);
    const probe = await probeVideoInfo(baseWorkPath, baseStat.size);
    if (!probe.videoCodec) {
      throw new Error('Aucune piste vidéo détectée dans ce fichier.');
    }
    const targetDuration = Math.min(
      MAX_STORY_DURATION_SECONDS,
      Math.max(1, probe.durationSeconds || 15)
    );
    const shouldLoopAudio = availableAudioSec < targetDuration && safeAudioStart < 0.5;
    const useMix = options.audioMixMode === 'mix' && Boolean(probe.audioCodec);

    const minDim = probe.width > 0 && probe.height > 0 ? Math.min(probe.width, probe.height) : 9999;
    const maxDim = probe.width > 0 && probe.height > 0 ? Math.max(probe.width, probe.height) : 9999;
    const canCopyVideo =
      probe.durationSeconds > 0 &&
      probe.durationSeconds <= MAX_STORY_DURATION_SECONDS + 0.1 &&
      probe.videoCodec === 'h264' &&
      (!probe.pixFmt || probe.pixFmt === 'yuv420p' || probe.pixFmt === 'yuvj420p') &&
      minDim <= 720 &&
      maxDim <= 1280 &&
      baseStat.size <= 16 * 1024 * 1024;

    const videoArgs = canCopyVideo
      ? ['-c:v', 'copy']
      : [
          '-vf',
          `scale='trunc(if(gt(iw,ih),min(1280,iw),min(720,iw))/2)*2':-2${
            probe.fps === 0 || probe.fps > 30 ? ',fps=30' : ''
          }`,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'fastdecode',
          '-profile:v',
          'main',
          '-level',
          '3.1',
          '-crf',
          '24',
          '-maxrate',
          '1300k',
          '-bufsize',
          '2600k',
          '-g',
          '60',
          '-keyint_min',
          '60',
          '-pix_fmt',
          'yuv420p',
        ];

    const audioMapAndFilterArgs = useMix
      ? [
          '-filter_complex',
          '[0:a]volume=0.8,aresample=async=1:first_pts=0[va];[1:a]volume=1.6,aresample=async=1:first_pts=0[ma];[va][ma]amix=inputs=2:duration=first:dropout_transition=0[aout]',
          '-map',
          '0:v:0',
          '-map',
          '[aout]',
        ]
      : ['-map', '0:v:0', '-map', '1:a:0'];

    const args = [
      '-y',
      '-fflags',
      '+discardcorrupt',
      '-i',
      baseWorkPath,
      ...(shouldLoopAudio ? ['-stream_loop', '-1'] : []),
      ...(safeAudioStart >= 0.5 && !shouldLoopAudio ? ['-ss', safeAudioStart.toFixed(2)] : []),
      '-i',
      audioWorkPath,
      ...audioMapAndFilterArgs,
      ...videoArgs,
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-ac',
      '2',
      '-ar',
      '44100',
      '-t',
      targetDuration.toFixed(2),
      '-movflags',
      '+faststart',
      '-max_muxing_queue_size',
      '1024',
      '-threads',
      '0',
      '-progress',
      'pipe:1',
      '-nostats',
      outPath,
    ];

    await runFfmpegArgsWithProgress(
      args,
      targetDuration,
      (pct) => {
        job.progress = pct;
      },
      FALLBACK_TRANSCODE_TIMEOUT_MS
    );

    const outStat = await fs.promises.stat(outPath);
    if (outStat.size <= 0) {
      throw new Error('La fusion vidéo + musique a échoué.');
    }

    const thumbnailUrl = await generateServerThumbnail(outPath, targetDuration);
    job.status = 'done';
    job.progress = 100;
    job.sizeBytes = outStat.size;
    job.wasCompressed = !canCopyVideo;
    job.url = `/api/media/${outFilename}`;
    job.thumbnailUrl = thumbnailUrl;
    job.durationSeconds = Math.min(
      MAX_STORY_DURATION_SECONDS,
      Math.max(1, Math.round(targetDuration))
    );
    job.finishedAt = Date.now();
  } catch (err) {
    await fs.promises.unlink(outPath).catch(() => {});
    job.status = 'error';
    job.finishedAt = Date.now();
    job.error =
      err instanceof Error && err.message.includes('timeout')
        ? 'La fusion audio/vidéo a pris trop de temps.'
        : err instanceof Error &&
            (err.message.includes('audio') ||
              err.message.includes('vidéo') ||
              err.message.includes('image') ||
              err.message.includes('limite') ||
              err.message.includes('fusion'))
          ? err.message
          : 'Erreur lors de la fusion de la musique avec le statut.';
  } finally {
    await fs.promises.unlink(baseSession.partPath).catch(() => {});
    await fs.promises.unlink(audioSession.partPath).catch(() => {});
    await fs.promises.unlink(baseWorkPath).catch(() => {});
    await fs.promises.unlink(audioWorkPath).catch(() => {});
  }
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string } | null> {
  const apiKey = getFirebaseApiKey();
  if (!apiKey || !idToken) return null;

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    return { uid: cached.uid };
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.emailVerified) return null;

    if (verifiedTokenCache.size > 500) {
      const now = Date.now();
      for (const [k, v] of verifiedTokenCache.entries()) {
        if (v.expiresAt <= now) verifiedTokenCache.delete(k);
      }
      if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(tokenHash, {
      uid: user.localId,
      expiresAt: Date.now() + 4 * 60 * 1000,
    });

    return { uid: user.localId };
  } catch {
    return null;
  }
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Authentification requise pour téléverser un média.' });
      return;
    }
    req.authUid = verified.uid;
    next();
  } catch (err) {
    next(err);
  }
}

interface StoredPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  updatedAt: number;
}

const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;
const ALLOWED_PUSH_TYPES = new Set([
  'message',
  'service_request',
  'service_response',
  'video_comment',
]);
let vapidPublicKey = '';
const pushSubscriptionsByUid = new Map<string, StoredPushSubscription[]>();
let pushSaveChain: Promise<void> = Promise.resolve();
const pushNotifyBuckets = new Map<string, { count: number; resetAt: number }>();

function initVapidConfig(): void {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const rawSubject = (process.env.VAPID_SUBJECT || '').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : 'mailto:contact@fj-cameroun.cm';

  let publicKey = envPublic;
  let privateKey = envPrivate;

  if (!publicKey || !privateKey) {
    try {
      if (fs.existsSync(VAPID_KEYS_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_PATH, 'utf-8')) as {
          publicKey?: string;
          privateKey?: string;
        };
        if (parsed.publicKey && parsed.privateKey) {
          publicKey = parsed.publicKey;
          privateKey = parsed.privateKey;
        }
      }
    } catch {
      // Regenerate below if unreadable
    }
  }

  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    try {
      fs.writeFileSync(
        VAPID_KEYS_PATH,
        JSON.stringify({ publicKey, privateKey, createdAt: Date.now() }, null, 2),
        { mode: 0o600 }
      );
    } catch (err) {
      console.error('Unable to persist generated VAPID keys:', err);
    }
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidPublicKey = publicKey;
}

function isPrivateOrDisallowedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrDisallowedIp(lower.slice(7));
  }
  const version = net.isIP(lower);
  if (version === 4) {
    const parts = lower.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    if (lower.startsWith('ff')) return true;
    return false;
  }
  return false;
}

function isSafePushEndpoint(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 1500) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (net.isIP(host) && isPrivateOrDisallowedIp(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeNotificationPath(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '/';
  const cleaned = rawUrl.trim().slice(0, 240);
  if (
    !cleaned.startsWith('/') ||
    cleaned.startsWith('//') ||
    cleaned.includes('\\') ||
    /[\r\n\0]/.test(cleaned)
  ) {
    return '/';
  }
  return cleaned;
}

function loadPushSubscriptions(): void {
  try {
    if (!fs.existsSync(PUSH_SUBS_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(PUSH_SUBS_PATH, 'utf-8')) as Record<
      string,
      StoredPushSubscription[]
    >;
    if (!raw || typeof raw !== 'object') return;
    for (const [uid, list] of Object.entries(raw)) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || !Array.isArray(list)) continue;
      const valid = list
        .filter(
          (item) =>
            item &&
            typeof item.endpoint === 'string' &&
            isSafePushEndpoint(item.endpoint) &&
            typeof item.keys?.p256dh === 'string' &&
            typeof item.keys?.auth === 'string'
        )
        .slice(-MAX_PUSH_SUBSCRIPTIONS_PER_USER);
      if (valid.length > 0) {
        pushSubscriptionsByUid.set(uid, valid);
      }
    }
  } catch {
    // ignore corrupt subscription store
  }
}

function persistPushSubscriptions(): Promise<void> {
  const snapshot: Record<string, StoredPushSubscription[]> = {};
  for (const [uid, subs] of pushSubscriptionsByUid.entries()) {
    if (subs.length > 0) {
      snapshot[uid] = subs;
    }
  }
  pushSaveChain = pushSaveChain
    .then(async () => {
      const tmpPath = `${PUSH_SUBS_PATH}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), { mode: 0o600 });
      await fs.promises.rename(tmpPath, PUSH_SUBS_PATH);
    })
    .catch((err) => {
      console.error('Failed to persist push subscriptions:', err);
    });
  return pushSaveChain;
}

async function deliverPushToUser(
  recipientUid: string,
  payload: Record<string, unknown>
): Promise<{ sent: number; pruned: number }> {
  const subs = pushSubscriptionsByUid.get(recipientUid);
  if (!subs || subs.length === 0) {
    return { sent: 0, pruned: 0 };
  }
  const serialized = JSON.stringify(payload);
  let sent = 0;
  const expiredEndpoints = new Set<string>();

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          serialized,
          { TTL: 86_400, urgency: 'high' }
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number } | null)?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.size > 0) {
    const remaining = subs.filter((s) => !expiredEndpoints.has(s.endpoint));
    if (remaining.length > 0) {
      pushSubscriptionsByUid.set(recipientUid, remaining);
    } else {
      pushSubscriptionsByUid.delete(recipientUid);
    }
    await persistPushSubscriptions();
  }

  return { sent, pruned: expiredEndpoints.size };
}

async function startServer() {
  await detectFfmpeg();
  initVapidConfig();
  loadPushSubscriptions();
  await cleanupStaleTempFiles();
  setInterval(() => {
    void cleanupStaleTempFiles();
  }, 15 * 60 * 1000).unref();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers & HTTPS enforcement (in production behind proxy)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '');
    const isLocalHost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]');

    if (
      process.env.NODE_ENV === 'production' &&
      forwardedProto === 'http' &&
      host &&
      !isLocalHost
    ) {
      res.redirect(301, `https://${host}${req.originalUrl}`);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    if (req.secure || forwardedProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // In-memory sliding-window anti-spam & abuse rate limiter for /api/*
  const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const analyticsCounters = new Map<string, number>();

  function createRateLimiter(maxRequests: number, windowMs: number) {
    return (req: Request, res: Response, next: NextFunction) => {
      // Allow high-frequency chunked binary upload segments & abort/status checks
      if (
        req.path === '/media/upload/chunk' ||
        req.path === '/media/upload/abort' ||
        req.path.startsWith('/media/upload/status/')
      ) {
        next();
        return;
      }
      const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
      const key = `${clientIp}:${req.path}`;
      const now = Date.now();
      const existing = apiRateBuckets.get(key);
      if (!existing || existing.resetAt <= now) {
        if (apiRateBuckets.size > 2000) {
          for (const [k, v] of apiRateBuckets.entries()) {
            if (v.resetAt <= now) apiRateBuckets.delete(k);
          }
        }
        apiRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }
      existing.count += 1;
      if (existing.count > maxRequests) {
        const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        res.status(429).json({
          error: `Trop de requêtes envoyées. Patientez ${retrySec} s avant de réessayer.`,
        });
        return;
      }
      next();
    };
  }

  app.use('/api', createRateLimiter(240, 60_000));

  // Consent-gated lightweight audience event endpoint (zero PII stored)
  const ALLOWED_ANALYTICS_EVENTS = new Set([
    'page_view',
    'city_search',
    'category_filter',
    'whatsapp_click',
    'chat_open',
    'service_request_submit',
    'shop_order_submit',
    'quote_submit',
    'profile_publish',
    'cta_click',
  ]);

  app.post(
    '/api/analytics/event',
    express.json({ limit: '4kb' }),
    (req: Request, res: Response) => {
      const body = req.body as { event?: unknown; meta?: Record<string, unknown> } | undefined;
      const eventName = typeof body?.event === 'string' ? body.event : '';
      if (!ALLOWED_ANALYTICS_EVENTS.has(eventName)) {
        res.status(400).json({ error: 'Événement non reconnu.' });
        return;
      }
      const cityTag =
        typeof body?.meta?.city === 'string'
          ? `:${body.meta.city.trim().slice(0, 32)}`
          : '';
      const counterKey = `${eventName}${cityTag}`;
      analyticsCounters.set(counterKey, (analyticsCounters.get(counterKey) || 0) + 1);
      res.status(204).end();
    }
  );

  // --- Real-Time Web Push Endpoints (delivered even when the app is closed) ---
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    if (!vapidPublicKey) {
      res.status(503).json({ error: 'Service de notifications push indisponible.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ publicKey: vapidPublicKey });
  });

  app.get('/api/push/status', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const subs = pushSubscriptionsByUid.get(req.authUid!) || [];
    res.json({ subscribed: subs.length > 0, deviceCount: subs.length });
  });

  app.post(
    '/api/push/subscribe',
    requireFirebaseAuth,
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as {
        subscription?: {
          endpoint?: unknown;
          keys?: { p256dh?: unknown; auth?: unknown };
        };
      };
      const sub = body.subscription;
      const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
      const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
      const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

      if (!isSafePushEndpoint(endpoint) || p256dh.length < 16 || p256dh.length > 512 || auth.length < 8 || auth.length > 256) {
        res.status(400).json({ error: 'Abonnement de notification invalide.' });
        return;
      }

      const uid = req.authUid!;
      const existing = pushSubscriptionsByUid.get(uid) || [];
      const filtered = existing.filter((item) => item.endpoint !== endpoint);
      filtered.push({
        endpoint,
        keys: { p256dh, auth },
        updatedAt: Date.now(),
      });
      const bounded = filtered.slice(-MAX_PUSH_SUBSCRIPTIONS_PER_USER);
      pushSubscriptionsByUid.set(uid, bounded);
      await persistPushSubscriptions();

      res.status(200).json({ ok: true, deviceCount: bounded.length });
    })
  );

  app.post(
    '/api/push/unsubscribe',
    requireFirebaseAuth,
    express.json({ limit: '8kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUid!;
      const body = (req.body || {}) as { endpoint?: unknown };
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
      const existing = pushSubscriptionsByUid.get(uid) || [];
      if (existing.length > 0) {
        if (endpoint) {
          const remaining = existing.filter((item) => item.endpoint !== endpoint);
          if (remaining.length > 0) {
            pushSubscriptionsByUid.set(uid, remaining);
          } else {
            pushSubscriptionsByUid.delete(uid);
          }
        } else {
          pushSubscriptionsByUid.delete(uid);
        }
        await persistPushSubscriptions();
      }
      res.status(200).json({ ok: true });
    })
  );

  app.post(
    '/api/push/notify',
    requireFirebaseAuth,
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const senderUid = req.authUid!;
      const now = Date.now();
      const bucket = pushNotifyBuckets.get(senderUid);
      if (!bucket || bucket.resetAt <= now) {
        if (pushNotifyBuckets.size > 2000) {
          for (const [k, v] of pushNotifyBuckets.entries()) {
            if (v.resetAt <= now) pushNotifyBuckets.delete(k);
          }
        }
        pushNotifyBuckets.set(senderUid, { count: 1, resetAt: now + 60_000 });
      } else {
        bucket.count += 1;
        if (bucket.count > 40) {
          res.status(429).json({ error: 'Trop de notifications envoyées.' });
          return;
        }
      }

      const body = (req.body || {}) as {
        recipientUid?: unknown;
        type?: unknown;
        title?: unknown;
        body?: unknown;
        url?: unknown;
        tag?: unknown;
        relatedId?: unknown;
        senderName?: unknown;
      };

      const recipientUid = typeof body.recipientUid === 'string' ? body.recipientUid.trim() : '';
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(recipientUid) || recipientUid === senderUid) {
        res.status(400).json({ error: 'Destinataire invalide.' });
        return;
      }

      const type = typeof body.type === 'string' ? body.type.trim() : '';
      if (!ALLOWED_PUSH_TYPES.has(type)) {
        res.status(400).json({ error: 'Type de notification non reconnu.' });
        return;
      }

      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : 'FJ Cameroun';
      const notifBody =
        typeof body.body === 'string' && body.body.trim()
          ? body.body.trim().slice(0, 240)
          : 'Nouvelle activité sur FJ Cameroun.';
      const url = sanitizeNotificationPath(body.url);
      const relatedId =
        typeof body.relatedId === 'string' ? body.relatedId.trim().slice(0, 128) : '';
      const senderName =
        typeof body.senderName === 'string' ? body.senderName.trim().slice(0, 80) : '';
      const tag =
        typeof body.tag === 'string' && body.tag.trim()
          ? body.tag.trim().slice(0, 96)
          : relatedId
            ? `fj-push-${type}-${relatedId}`
            : `fj-push-${type}-${Date.now()}`;

      const result = await deliverPushToUser(recipientUid, {
        type,
        title,
        body: notifBody,
        url,
        tag,
        relatedId,
        senderUid,
        senderName,
      });

      res.status(200).json({ ok: true, ...result });
    })
  );

  app.post(
    '/api/push/test',
    requireFirebaseAuth,
    express.json({ limit: '4kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUid!;
      const subs = pushSubscriptionsByUid.get(uid) || [];
      if (subs.length === 0) {
        res.status(400).json({
          error: "Aucun appareil inscrit. Activez d'abord les notifications en temps réel.",
        });
        return;
      }
      const result = await deliverPushToUser(uid, {
        type: 'service_response',
        title: 'FJ Cameroun · Alertes actives',
        body: 'Vous recevrez vos messages, demandes et commentaires en temps réel même lorsque l’application est fermée.',
        url: '/?tab=compte&subtab=requests',
        tag: 'fj-push-test',
        forceShow: true,
      });
      if (result.sent === 0) {
        res.status(400).json({
          error: 'Votre appareil doit renouveler son autorisation de notification.',
        });
        return;
      }
      res.status(200).json({ ok: true, ...result });
    })
  );

  // Direct small-media upload (compressed photos, thumbnails, light clips <= 16 Mo)
  app.post(
    '/api/media/upload',
    requireFirebaseAuth,
    express.raw({
      type: Object.keys(MIME_TO_EXT),
      limit: '16mb',
    }),
    asyncHandler(async (req, res) => {
      const rawContentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ext = MIME_TO_EXT[rawContentType];
      if (!ext) {
        res.status(400).json({ error: 'Format de fichier non supporté.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Fichier vide ou invalide.' });
        return;
      }

      if (!hasValidMagicBytes(req.body, ext)) {
        res.status(400).json({ error: 'Signature du fichier invalide ou corrompue.' });
        return;
      }

      const safeFilename = `${crypto.randomUUID()}.${ext}`;
      const targetPath = path.resolve(UPLOAD_DIR, safeFilename);
      if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
        res.status(400).json({ error: 'Chemin invalide.' });
        return;
      }

      await fs.promises.writeFile(targetPath, req.body);
      res.status(201).json({
        url: `/api/media/${safeFilename}`,
        sizeBytes: req.body.length,
        mimeType: rawContentType,
      });
    })
  );

  // Initialize chunked video upload (supports up to 200 Mo + parallel chunks + instant faststart remux)
  app.post(
    '/api/media/upload/init',
    requireFirebaseAuth,
    express.json({ limit: '32kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const now = Date.now();
      const staleCutoff = now - 2 * 60 * 60 * 1000;
      for (const [id, sess] of uploadSessions.entries()) {
        if (sess.createdAt < staleCutoff) {
          uploadSessions.delete(id);
          void fs.promises.unlink(sess.partPath).catch(() => {});
        }
      }

      const uid = req.authUid!;
      let userSessions = 0;
      for (const s of uploadSessions.values()) {
        if (s.uid === uid) userSessions += 1;
      }
      if (userSessions >= MAX_SESSIONS_PER_USER || uploadSessions.size >= MAX_TOTAL_SESSIONS) {
        res.status(429).json({
          error: "Trop d'envois vidéo simultanés. Attendez la fin d'un envoi en cours.",
        });
        return;
      }

      const body = (req.body || {}) as {
        mediaKind?: 'video' | 'image' | 'audio';
        mimeType?: string;
        fileExtension?: string;
        totalBytes?: number;
        compressVideo?: boolean;
        generateThumbnail?: boolean;
        maxDurationSeconds?: number;
      };

      const mediaKind: 'video' | 'image' | 'audio' =
        body.mediaKind === 'audio' || body.mediaKind === 'image' ? body.mediaKind : 'video';

      const totalBytes = Number(body.totalBytes || 0);
      if (!Number.isFinite(totalBytes) || totalBytes <= 0 || !Number.isInteger(totalBytes)) {
        res.status(400).json({ error: 'Taille de fichier invalide.' });
        return;
      }

      const rawMime = String(
        body.mimeType ||
          (mediaKind === 'audio'
            ? 'audio/mpeg'
            : mediaKind === 'image'
              ? 'image/webp'
              : 'video/mp4')
      )
        .split(';')[0]
        .trim()
        .toLowerCase();
      const rawExt = String(body.fileExtension || '')
        .trim()
        .toLowerCase()
        .replace(/^\./, '');

      let inputExt = '';
      if (mediaKind === 'audio') {
        if (totalBytes > MAX_AUDIO_INPUT_BYTES) {
          res.status(413).json({
            error: 'La musique dépasse la limite maximale autorisée de 30 Mo.',
          });
          return;
        }
        if (rawMime && !rawMime.startsWith('audio/') && rawMime !== 'application/octet-stream') {
          res.status(400).json({ error: 'Sélectionnez uniquement un fichier depuis votre galerie Audio.' });
          return;
        }
        inputExt =
          AUDIO_INPUT_MIME_TO_EXT[rawMime] ||
          (ALLOWED_AUDIO_EXTS.has(rawExt) ? rawExt : rawMime.startsWith('audio/') ? 'mp3' : '');
        if (!inputExt) {
          res.status(400).json({ error: 'Format audio non supporté (MP3, M4A, AAC, WAV, OGG).' });
          return;
        }
      } else if (mediaKind === 'image') {
        if (totalBytes > MAX_IMAGE_INPUT_BYTES) {
          res.status(413).json({
            error: 'La photo dépasse la limite maximale autorisée de 16 Mo.',
          });
          return;
        }
        inputExt = MIME_TO_EXT[rawMime];
        if (!inputExt || !['webp', 'jpg', 'png'].includes(inputExt)) {
          res.status(400).json({ error: 'Format photo non supporté.' });
          return;
        }
      } else {
        if (totalBytes > MAX_VIDEO_INPUT_BYTES) {
          res.status(413).json({
            error: 'La vidéo dépasse la limite maximale autorisée de 200 Mo.',
          });
          return;
        }
        inputExt =
          VIDEO_INPUT_MIME_TO_EXT[rawMime] || (rawMime.startsWith('video/') ? 'mp4' : '');
        if (!inputExt) {
          res.status(400).json({ error: 'Format vidéo non supporté.' });
          return;
        }
      }

      const uploadId = crypto.randomUUID();
      const partPath = path.resolve(TMP_UPLOAD_DIR, `${uploadId}.part`);
      if (!partPath.startsWith(TMP_UPLOAD_DIR + path.sep)) {
        res.status(400).json({ error: 'Chemin invalide.' });
        return;
      }

      const fh = await fs.promises.open(partPath, 'w');
      try {
        await fh.truncate(totalBytes);
      } finally {
        await fh.close();
      }

      const parsedMaxDuration = Number(body.maxDurationSeconds || 0);
      const maxDurationSeconds =
        Number.isFinite(parsedMaxDuration) && parsedMaxDuration > 0
          ? Math.min(1800, Math.round(parsedMaxDuration))
          : 0;

      uploadSessions.set(uploadId, {
        uid,
        mediaKind,
        mimeType: rawMime,
        inputExt,
        totalBytes,
        receivedBytes: 0,
        chunkBytes: new Map(),
        partPath,
        compressVideo: body.compressVideo !== false,
        generateThumbnail: body.generateThumbnail === true,
        maxDurationSeconds,
        createdAt: now,
      });

      res.status(201).json({
        uploadId,
        chunkSize: CHUNK_SIZE_BYTES,
        maxBytes:
          mediaKind === 'audio'
            ? MAX_AUDIO_INPUT_BYTES
            : mediaKind === 'image'
              ? MAX_IMAGE_INPUT_BYTES
              : MAX_VIDEO_INPUT_BYTES,
        serverCompression: hasFfmpeg,
      });
    })
  );

  // Abort/cancel a background upload session & clean up temporary disk file immediately
  app.post(
    '/api/media/upload/abort',
    requireFirebaseAuth,
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String((req.body as { uploadId?: string } | undefined)?.uploadId || '');
      const session = uploadSessions.get(uploadId);
      if (!session) {
        res.status(200).json({ aborted: true });
        return;
      }
      if (session.uid !== req.authUid) {
        res.status(403).json({ error: 'Accès refusé.' });
        return;
      }
      uploadSessions.delete(uploadId);
      await fs.promises.unlink(session.partPath).catch(() => {});
      res.status(200).json({ aborted: true });
    })
  );

  // Write a chunk at its exact byte offset (supports 6x parallel 2 Mo uploads without RAM bloat)
  app.post(
    '/api/media/upload/chunk',
    requireFirebaseAuth,
    express.raw({
      type: ['application/octet-stream'],
      limit: '4mb',
    }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String(req.query.uploadId || '');
      const session = uploadSessions.get(uploadId);
      if (!session) {
        res.status(404).json({ error: "Session d'envoi introuvable ou expirée." });
        return;
      }
      if (session.uid !== req.authUid) {
        res.status(403).json({ error: 'Accès refusé.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Segment vide.' });
        return;
      }

      const offsetParam = req.query.offset;
      const offset =
        offsetParam !== undefined
          ? Number.parseInt(String(offsetParam), 10)
          : session.receivedBytes;

      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset + req.body.length > session.totalBytes
      ) {
        res.status(400).json({ error: 'Décalage de segment invalide.' });
        return;
      }

      const fh = await fs.promises.open(session.partPath, 'r+');
      try {
        await fh.write(req.body, 0, req.body.length, offset);
      } finally {
        await fh.close();
      }

      const prevLen = session.chunkBytes.get(offset) ?? 0;
      session.chunkBytes.set(offset, req.body.length);
      session.receivedBytes += req.body.length - prevLen;

      res.status(200).json({
        receivedBytes: session.receivedBytes,
        totalBytes: session.totalBytes,
      });
    })
  );

  // Finalize chunked upload & immediately finalize / fast-remux video
  app.post(
    '/api/media/upload/complete',
    requireFirebaseAuth,
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String((req.body as { uploadId?: string } | undefined)?.uploadId || '');
      const session = uploadSessions.get(uploadId);
      if (!session) {
        res.status(404).json({ error: "Session d'envoi introuvable." });
        return;
      }
      if (session.uid !== req.authUid) {
        res.status(403).json({ error: 'Accès refusé.' });
        return;
      }
      if (session.mediaKind !== 'video') {
        res.status(400).json({ error: 'Ce type de fichier doit être finalisé via la fusion de statut.' });
        return;
      }

      let activeJobs = 0;
      for (const j of compressionJobs.values()) {
        if (j.uid === session.uid && j.status === 'processing') activeJobs += 1;
      }
      if (activeJobs >= MAX_ACTIVE_JOBS_PER_USER) {
        res.status(429).json({
          error: 'Plusieurs vidéos sont déjà en cours de traitement. Patientez un instant.',
        });
        return;
      }

      uploadSessions.delete(uploadId);

      const receivedBytes = session.receivedBytes;
      if (receivedBytes <= 0 || receivedBytes !== session.totalBytes) {
        await fs.promises.unlink(session.partPath).catch(() => {});
        res.status(400).json({ error: 'Envoi incomplet. Veuillez réessayer.' });
        return;
      }

      const jobId = crypto.randomUUID();
      compressionJobs.set(jobId, {
        uid: session.uid,
        status: 'processing',
        progress: 0,
        originalBytes: receivedBytes,
        createdAt: Date.now(),
      });

      const jobPromise = processUploadedVideoJob(jobId, session);
      await Promise.race([
        jobPromise,
        new Promise<void>((resolve) => setTimeout(resolve, COMPLETE_FAST_WAIT_MS)),
      ]);

      const job = compressionJobs.get(jobId);
      if (job?.status === 'done' && job.url) {
        res.status(200).json({
          jobId,
          status: 'done',
          url: job.url,
          thumbnailUrl: job.thumbnailUrl,
          durationSeconds: job.durationSeconds,
          sizeBytes: job.sizeBytes,
          wasCompressed: job.wasCompressed,
        });
        return;
      }
      if (job?.status === 'error') {
        res.status(400).json({ error: job.error || 'Erreur lors du traitement de la vidéo.' });
        return;
      }
      res.status(202).json({ jobId, status: 'processing' });
    })
  );

  // Merge a staged photo or video with a staged gallery audio track into a unified story MP4
  app.post(
    '/api/media/story/merge',
    requireFirebaseAuth,
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as {
        baseUploadId?: string;
        audioUploadId?: string;
        baseType?: 'image' | 'video';
        audioStartSeconds?: number;
        audioMixMode?: 'replace' | 'mix';
        photoDurationSeconds?: number;
      };

      const baseUploadId = String(body.baseUploadId || '');
      const audioUploadId = String(body.audioUploadId || '');
      const baseType = body.baseType === 'video' ? 'video' : body.baseType === 'image' ? 'image' : '';
      if (!baseUploadId || !audioUploadId || !baseType || baseUploadId === audioUploadId) {
        res.status(400).json({ error: 'Paramètres de fusion invalides.' });
        return;
      }

      const baseSession = uploadSessions.get(baseUploadId);
      const audioSession = uploadSessions.get(audioUploadId);
      if (!baseSession || !audioSession) {
        res.status(404).json({ error: "Session d'envoi introuvable ou expirée." });
        return;
      }
      if (baseSession.uid !== req.authUid || audioSession.uid !== req.authUid) {
        res.status(403).json({ error: 'Accès refusé.' });
        return;
      }
      if (baseSession.mediaKind !== baseType || audioSession.mediaKind !== 'audio') {
        res.status(400).json({ error: 'Type de média incompatible pour la fusion.' });
        return;
      }

      let activeJobs = 0;
      for (const j of compressionJobs.values()) {
        if (j.uid === req.authUid && j.status === 'processing') activeJobs += 1;
      }
      if (activeJobs >= MAX_ACTIVE_JOBS_PER_USER) {
        res.status(429).json({
          error: 'Plusieurs traitements sont déjà en cours. Patientez un instant.',
        });
        return;
      }

      uploadSessions.delete(baseUploadId);
      uploadSessions.delete(audioUploadId);

      if (
        baseSession.receivedBytes <= 0 ||
        baseSession.receivedBytes !== baseSession.totalBytes ||
        audioSession.receivedBytes <= 0 ||
        audioSession.receivedBytes !== audioSession.totalBytes
      ) {
        await fs.promises.unlink(baseSession.partPath).catch(() => {});
        await fs.promises.unlink(audioSession.partPath).catch(() => {});
        res.status(400).json({ error: 'Envoi incomplet avant la fusion.' });
        return;
      }

      const jobId = crypto.randomUUID();
      compressionJobs.set(jobId, {
        uid: req.authUid!,
        status: 'processing',
        progress: 0,
        originalBytes: baseSession.totalBytes + audioSession.totalBytes,
        createdAt: Date.now(),
      });

      const jobPromise = processStoryMergeJob(jobId, baseSession, audioSession, {
        baseType,
        audioStartSeconds: Number(body.audioStartSeconds || 0),
        audioMixMode: body.audioMixMode === 'mix' ? 'mix' : 'replace',
        photoDurationSeconds: Number(body.photoDurationSeconds || 0),
      });

      await Promise.race([
        jobPromise,
        new Promise<void>((resolve) => setTimeout(resolve, COMPLETE_FAST_WAIT_MS)),
      ]);

      const job = compressionJobs.get(jobId);
      if (job?.status === 'done' && job.url) {
        res.status(200).json({
          jobId,
          status: 'done',
          url: job.url,
          thumbnailUrl: job.thumbnailUrl,
          durationSeconds: job.durationSeconds,
          sizeBytes: job.sizeBytes,
          wasCompressed: job.wasCompressed,
        });
        return;
      }
      if (job?.status === 'error') {
        res.status(400).json({ error: job.error || 'Erreur lors de la fusion audio.' });
        return;
      }
      res.status(202).json({ jobId, status: 'processing' });
    })
  );

  // Poll compression progress & retrieve compressed MP4 URL
  app.get(
    '/api/media/upload/status/:jobId',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const job = compressionJobs.get(req.params.jobId || '');
      if (!job) {
        res.status(404).json({ error: 'Traitement introuvable.' });
        return;
      }
      if (job.uid !== req.authUid) {
        res.status(403).json({ error: 'Accès refusé.' });
        return;
      }
      res.json({
        status: job.status,
        progress: job.progress,
        url: job.url,
        thumbnailUrl: job.thumbnailUrl,
        durationSeconds: job.durationSeconds,
        sizeBytes: job.sizeBytes,
        originalBytes: job.originalBytes,
        wasCompressed: job.wasCompressed,
        error: job.error,
      });
    }
  );

  // Fast streaming & download endpoint with HTTP Range support & 1 Mo buffers
  app.get(
    '/api/media/:filename',
    asyncHandler(async (req, res) => {
      const filename = req.params.filename || '';
      const match = /^[a-f0-9-]+\.(webp|jpg|png|webm|mp4)$/.exec(filename);
      if (!match) {
        res.status(400).json({ error: 'Nom de fichier invalide.' });
        return;
      }

      const filePath = path.resolve(UPLOAD_DIR, filename);
      if (!filePath.startsWith(UPLOAD_DIR + path.sep)) {
        res.status(403).json({ error: 'Accès refusé.' });
        return;
      }

      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(filePath);
      } catch {
        res.status(404).json({ error: 'Média introuvable.' });
        return;
      }

      const ext = match[1];
      const mimeType = EXT_TO_MIME[ext] || 'application/octet-stream';
      const isDownload = req.query.download === '1';

      res.socket?.setNoDelay(true);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Vary', 'Range');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('ETag', `"${stat.size}-${Math.trunc(stat.mtimeMs)}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (isDownload) {
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        const rawName = typeof req.query.name === 'string' ? req.query.name : '';
        const cleanBase = rawName
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48);
        const downloadFilename = cleanBase
          ? `${cleanBase}.${ext}`
          : `fj-cameroun-${filename}`;
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloadFilename}"; filename*=UTF-8''${encodeURIComponent(
            downloadFilename
          )}`
        );
      } else {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }

      const range = req.headers.range;
      if (range && range.startsWith('bytes=')) {
        const rangeMatch = /^bytes=(\d+)-(\d*)$/.exec(range.trim());
        if (!rangeMatch) {
          res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
          return;
        }
        const start = Number.parseInt(rangeMatch[1], 10);
        const end = rangeMatch[2]
          ? Math.min(Number.parseInt(rangeMatch[2], 10), stat.size - 1)
          : stat.size - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start > end || end >= stat.size) {
          res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 1024 * 1024 });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
          else res.destroy();
        });
        res.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }

      res.setHeader('Content-Length', String(stat.size));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    })
  );

  // Unknown API route JSON fallback (prevents HTML SPA response for broken API calls)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Point de terminaison API introuvable.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global Express JSON error handler
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const typed = err as { type?: string; status?: number };
    if (typed?.type === 'entity.too.large' || typed?.status === 413) {
      res.status(413).json({ error: 'Le fichier ou la requête dépasse la taille maximale autorisée.' });
      return;
    }
    if (typed?.type === 'entity.parse.failed' || typed?.status === 400) {
      res.status(400).json({ error: 'Corps de requête JSON invalide.' });
      return;
    }
    console.error('Unhandled server error on', req.path, err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Erreur interne du serveur média.' });
    }
  });

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FJ Cameroun server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 0;
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
