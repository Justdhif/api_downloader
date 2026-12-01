declare module "@coflyn/scrapr" {
  export interface ScraprRawDownload {
    url?: string;
    type?: string;
    quality?: string;
    title?: string;
    thumbnail?: string;
    trackIndex?: number;
  }

  export interface ScraprRawResult {
    title?: string;
    artist?: string;
    author?: string | { name?: string; username?: string };
    album?: string;
    thumbnail?: string;
    type?: string;
    trackCount?: number;
    downloads?: ScraprRawDownload[];
    getAudioBuffer?: (trackIndex?: number) => Promise<Buffer>;
  }

  export interface ScraprRawResponse {
    status: boolean;
    result?: ScraprRawResult;
    message?: string;
  }

  export type ScraprPlatformScraper = (url: string) => Promise<ScraprRawResponse>;

  export interface ScraprModule {
    spotify: {
      spotisaver: ScraprPlatformScraper;
      spotidown: ScraprPlatformScraper;
      spotmate: ScraprPlatformScraper;
      soundloaders: ScraprPlatformScraper;
    };
    tiktok: {
      snaptik: ScraprPlatformScraper;
      tiktokio: ScraprPlatformScraper;
      savetik: ScraprPlatformScraper;
      ssstik: ScraprPlatformScraper;
      tikdownloader: ScraprPlatformScraper;
    };
    instagram: {
      indown: ScraprPlatformScraper;
      snapinsta: ScraprPlatformScraper;
      snapsave: ScraprPlatformScraper;
      direct: ScraprPlatformScraper;
    };
    youtube: {
      ytmp3: (url: string, format?: string) => Promise<ScraprRawResponse>;
      ytmp3gg: (
        url: string,
        options?: { format?: string; quality?: string },
      ) => Promise<ScraprRawResponse>;
      playlist: ScraprPlatformScraper;
    };
    twitter: {
      direct: ScraprPlatformScraper;
      tweeload: ScraprPlatformScraper;
      tvd: ScraprPlatformScraper;
      savetwt: ScraprPlatformScraper;
    };
    soundcloud: {
      klickaud: ScraprPlatformScraper;
      direct: ScraprPlatformScraper;
    };
  }

  const scrapr: ScraprModule;
  export default scrapr;
}
