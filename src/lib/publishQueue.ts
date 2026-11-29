import type {
  CompressedImageResult,
  PreparedAudioResult,
  PreparedVideoResult,
  VideoPreuploadController,
} from './mediaCompression';

export interface BackgroundVideoPublishPayload {
  title: string;
  category: string;
  city: string;
  whatsappPhone: string;
  duration: string;
  summary: string;
  steps: string[];
  accentColor: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  mediaType?: 'video' | 'photos' | 'text';
  postKind?: 'video' | 'chantier' | 'materiel' | 'text';
  preparedPhotos?: CompressedImageResult[];
  preparedVideo: PreparedVideoResult | null;
  preuploadController: VideoPreuploadController | null;
}

export interface BackgroundStoryPublishPayload {
  title: string;
  caption: string;
  city: string;
  category: string;
  accentColor: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  preparedImage: CompressedImageResult | null;
  preparedVideo: PreparedVideoResult | null;
  preuploadController: VideoPreuploadController | null;
  preparedAudio?: PreparedAudioResult | null;
  audioStartSeconds?: number;
  audioMixMode?: 'replace' | 'mix';
  photoStoryDurationSeconds?: number;
}

export interface BackgroundPublishTask {
  id: string;
  kind: 'video' | 'story';
  title: string;
  percent: number;
  statusText: string;
  state: 'running' | 'done' | 'error';
  errorMessage?: string;
  authorName?: string;
  authorAvatarUrl?: string;
  city?: string;
  category?: string;
  summaryPreview?: string;
  mediaType?: 'video' | 'photos' | 'text';
  thumbnailPreviewUrl?: string;
  retryFn?: () => void;
  cancelFn?: () => void;
}
