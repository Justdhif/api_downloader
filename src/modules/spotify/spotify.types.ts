import type { SpotifyProviderName } from "../../config/env.js";

export interface ScraprSpotifyDownload {
  url?: string;
  type?: string;
  quality?: string;
  title?: string;
  trackIndex?: number;
}

export interface ScraprSpotifyTrackItem {
  index?: number;
  id?: string;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  thumbnail?: string;
  track_url?: string;
}

export interface ScraprSpotifyResult {
  title?: string;
  artist?: string;
  album?: string;
  thumbnail?: string;
  type?: string;
  trackCount?: number;
  downloads?: ScraprSpotifyDownload[];
  tracks?: ScraprSpotifyTrackItem[];
  getAudioBuffer?: (trackIndex?: number) => Promise<Buffer>;
}

export interface ScraprSpotifyResponse {
  status: boolean;
  result?: ScraprSpotifyResult;
  message?: string;
}

export type ScraprSpotifyScraper = (url: string) => Promise<ScraprSpotifyResponse>;

export interface NormalizedDownload {
  url: string;
  type: string;
  quality: string;
}

export interface NormalizedTrackData {
  title?: string;
  artist?: string;
  album?: string;
  thumbnail?: string;
  type: "audio";
  trackCount?: number;
  downloads: NormalizedDownload[];
}

export interface SpotifyExtractionResult {
  data: NormalizedTrackData;
  provider: SpotifyProviderName;
}

export interface SpotifyProvider {
  readonly name: SpotifyProviderName;
  readonly enabled: boolean;
  extract(canonicalUrl: string): Promise<ScraprSpotifyResponse>;
}

export interface ValidatedSpotifyTrack {
  trackId: string;
  canonicalUrl: string;
}
