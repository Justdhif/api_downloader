import type { Hono } from "hono";
import type { TrackLyrics } from "../lyrics/lrc-parser.js";

export type MediaKind = "audio" | "video" | "image" | "media";
export type SocialMediaType = "video" | "reel" | "post" | "carousel" | "photo";

export interface PlatformModule {
  readonly id: string;
  readonly basePath: string;
  readonly infoPath: string;
  readonly methods: string[];
  readonly router: Hono;
}

export interface ScraprDownloadItem {
  url?: string;
  type?: string;
  quality?: string;
  title?: string;
  thumbnail?: string;
  trackIndex?: number;
}

export interface ScraprTrackItem {
  index?: number;
  id?: string;
  title?: string;
  artist?: string;
  author?: string;
  album?: string;
  duration?: number;
  thumbnail?: string;
  track_url?: string;
}

export interface ScraprAuthorObject {
  name?: string;
  username?: string;
  avatar?: string;
}

export interface ScraprStatsObject {
  likes?: number;
  likeCount?: number;
  diggCount?: number;
  digg_count?: number;
  views?: number;
  playCount?: number;
  play_count?: number;
  comments?: number;
  commentCount?: number;
  comment_count?: number;
  shares?: number;
  shareCount?: number;
  share_count?: number;
  saves?: number;
  collectCount?: number;
  collect_count?: number;
}

export interface ScraprMediaResult {
  title?: string;
  caption?: string;
  artist?: string;
  author?: string | ScraprAuthorObject;
  album?: string;
  thumbnail?: string;
  type?: string;
  duration?: number;
  trackCount?: number;
  stats?: ScraprStatsObject;
  downloads?: ScraprDownloadItem[];
  tracks?: ScraprTrackItem[];
  getAudioBuffer?: (trackIndex?: number) => Promise<Buffer>;
}

export interface ScraprMediaResponse {
  status: boolean;
  result?: ScraprMediaResult;
  message?: string;
}

export type ScraprScraperFn = (url: string) => Promise<ScraprMediaResponse>;

export interface MediaProvider {
  readonly name: string;
  readonly enabled: boolean;
  extract(canonicalUrl: string): Promise<ScraprMediaResponse>;
}

export interface NormalizedDownload {
  url: string;
  type: string;
  quality: string;
  thumbnail?: string;
}

export interface MediaAuthorProfile {
  name?: string;
  username?: string;
  avatar?: string;
}

export interface MediaStats {
  likes?: number;
  views?: number;
  comments?: number;
  shares?: number;
  saves?: number;
}

export interface MediaVideoPreview {
  url: string;
  quality: string;
  thumbnail?: string;
}

export interface MediaPreviews {
  thumbnail?: string;
  photos: string[];
  videos: MediaVideoPreview[];
  audios: string[];
  mediaCount: number;
}

export interface NormalizedMediaData {
  title?: string;
  caption?: string;
  artist?: string;
  author?: string;
  authorProfile?: MediaAuthorProfile;
  album?: string;
  thumbnail?: string;
  type: MediaKind;
  mediaType?: SocialMediaType;
  duration?: number;
  trackCount?: number;
  stats?: MediaStats;
  previews?: MediaPreviews;
  downloads: NormalizedDownload[];
  lyrics?: TrackLyrics;
}

export interface MediaExtractionResult {
  data: NormalizedMediaData;
  provider: string;
}

export interface ValidatedUrlResult {
  id?: string;
  canonicalUrl: string;
}
