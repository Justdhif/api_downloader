import type { Hono } from "hono";
import type { TrackLyrics } from "../lyrics/lrc-parser.js";

export type MediaKind = "audio" | "video" | "image" | "media";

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
}

export interface ScraprMediaResult {
  title?: string;
  artist?: string;
  author?: string | ScraprAuthorObject;
  album?: string;
  thumbnail?: string;
  type?: string;
  trackCount?: number;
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

export interface NormalizedMediaData {
  title?: string;
  artist?: string;
  author?: string;
  album?: string;
  thumbnail?: string;
  type: MediaKind;
  trackCount?: number;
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
