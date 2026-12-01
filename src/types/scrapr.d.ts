declare module "@coflyn/scrapr" {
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

  export interface ScraprSpotifyModule {
    spotisaver: ScraprSpotifyScraper;
    spotidown: ScraprSpotifyScraper;
    spotmate: ScraprSpotifyScraper;
    soundloaders: ScraprSpotifyScraper;
  }

  export interface ScraprModule {
    spotify: ScraprSpotifyModule;
  }

  const scrapr: ScraprModule;
  export default scrapr;
  export const spotify: ScraprSpotifyModule;
}
