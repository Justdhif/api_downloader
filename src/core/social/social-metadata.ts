import axios from "axios";
import type { AppLogger } from "../../utils/logger.js";
import type { MediaAuthorProfile, MediaStats } from "../extraction/types.js";
import { isSafeExternalHttpsUrl } from "../extraction/url-safety.js";

const TIKWM_API_URL = "https://www.tikwm.com/api/";
const SAFARI_MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1";
const IG_SHORTCODE_REGEX = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i;

export interface SocialPostMetadata {
  title?: string;
  caption?: string;
  author?: string;
  authorProfile?: MediaAuthorProfile;
  thumbnail?: string;
  duration?: number;
  stats?: MediaStats;
  photos?: string[];
}

export interface SocialMetadataLookup {
  fetchTikTokMetadata(canonicalUrl: string): Promise<SocialPostMetadata | undefined>;
  fetchInstagramMetadata(canonicalUrl: string): Promise<SocialPostMetadata | undefined>;
}

export interface SocialMetadataConfig {
  enabled: boolean;
  timeoutMs: number;
  logger: AppLogger;
}

function toCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : undefined;
}

function extractBalancedJsonObject(text: string, marker: string): unknown | undefined {
  const unescaped = text.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  const idx = unescaped.indexOf(marker);
  if (idx === -1) return undefined;

  const start = idx + marker.length;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < unescaped.length; i++) {
    const ch = unescaped[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(unescaped.slice(start, i + 1)) as unknown;
        } catch {
          return undefined;
        }
      }
    }
  }

  return undefined;
}

interface TikwmPayload {
  code?: number;
  data?: {
    title?: string;
    cover?: string;
    origin_cover?: string;
    duration?: number;
    play_count?: number;
    digg_count?: number;
    comment_count?: number;
    share_count?: number;
    collect_count?: number;
    images?: string[];
    author?: {
      unique_id?: string;
      nickname?: string;
      avatar?: string;
    };
  };
}

interface IgShortcodeMedia {
  is_video?: boolean;
  display_url?: string;
  video_view_count?: number;
  video_play_count?: number;
  edge_media_preview_like?: { count?: number };
  edge_liked_by?: { count?: number };
  edge_media_to_comment?: { count?: number };
  edge_media_to_parent_comment?: { count?: number };
  edge_media_to_caption?: { edges?: Array<{ node?: { text?: string } }> };
  edge_sidecar_to_children?: {
    edges?: Array<{ node?: { is_video?: boolean; display_url?: string } }>;
  };
  owner?: {
    full_name?: string;
    username?: string;
    profile_pic_url?: string;
  };
}

/**
 * Best-effort metadata & engagement stats enrichment for TikTok and Instagram posts/reels.
 */
export class PublicSocialMetadataClient implements SocialMetadataLookup {
  private readonly enabled: boolean;
  private readonly timeoutMs: number;
  private readonly logger: AppLogger;

  constructor(config: SocialMetadataConfig) {
    this.enabled = config.enabled;
    this.timeoutMs = config.timeoutMs;
    this.logger = config.logger;
  }

  public async fetchTikTokMetadata(
    canonicalUrl: string,
  ): Promise<SocialPostMetadata | undefined> {
    if (!this.enabled) return undefined;

    try {
      const response = await axios.get<TikwmPayload>(TIKWM_API_URL, {
        params: { url: canonicalUrl },
        timeout: this.timeoutMs,
        maxContentLength: 512 * 1024,
      });

      const data = response.data?.code === 0 ? response.data.data : undefined;
      if (!data) return undefined;

      const likes = toCount(data.digg_count);
      const views = toCount(data.play_count);
      const comments = toCount(data.comment_count);
      const shares = toCount(data.share_count);
      const saves = toCount(data.collect_count);

      const stats: MediaStats = {
        ...(likes !== undefined ? { likes } : {}),
        ...(views !== undefined ? { views } : {}),
        ...(comments !== undefined ? { comments } : {}),
        ...(shares !== undefined ? { shares } : {}),
        ...(saves !== undefined ? { saves } : {}),
      };

      const name = data.author?.nickname?.trim() || undefined;
      const username = data.author?.unique_id?.trim()
        ? `@${data.author.unique_id.trim().replace(/^@/, "")}`
        : undefined;
      const avatar = isSafeExternalHttpsUrl(data.author?.avatar)
        ? data.author.avatar.trim()
        : undefined;

      const authorProfile: MediaAuthorProfile = {
        ...(name ? { name } : {}),
        ...(username ? { username } : {}),
        ...(avatar ? { avatar } : {}),
      };

      const thumbnail = isSafeExternalHttpsUrl(data.origin_cover)
        ? data.origin_cover.trim()
        : isSafeExternalHttpsUrl(data.cover)
          ? data.cover.trim()
          : undefined;

      const photos = Array.isArray(data.images)
        ? data.images.filter((img): img is string => isSafeExternalHttpsUrl(img))
        : undefined;

      const caption = data.title?.trim() || undefined;

      return {
        ...(caption ? { title: caption, caption } : {}),
        ...(name || username ? { author: name ?? username } : {}),
        ...(Object.keys(authorProfile).length > 0 ? { authorProfile } : {}),
        ...(thumbnail ? { thumbnail } : {}),
        ...(typeof data.duration === "number" && data.duration > 0
          ? { duration: Math.round(data.duration) }
          : {}),
        ...(Object.keys(stats).length > 0 ? { stats } : {}),
        ...(photos && photos.length > 0 ? { photos } : {}),
      };
    } catch (err) {
      this.logger.warn(
        { url: canonicalUrl, reason: err instanceof Error ? err.message : "Unknown error" },
        "TikTok metadata enrichment failed; continuing without extra stats",
      );
      return undefined;
    }
  }

  public async fetchInstagramMetadata(
    canonicalUrl: string,
  ): Promise<SocialPostMetadata | undefined> {
    if (!this.enabled) return undefined;

    const match = IG_SHORTCODE_REGEX.exec(canonicalUrl);
    const shortcode = match?.[1];
    if (!shortcode) return undefined;

    try {
      const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
      const response = await axios.get<string>(embedUrl, {
        headers: {
          "User-Agent": SAFARI_MOBILE_UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: this.timeoutMs,
        maxContentLength: 1024 * 1024,
      });

      const html = typeof response.data === "string" ? response.data : "";
      const parsed = extractBalancedJsonObject(html, '"shortcode_media":');
      if (!parsed || typeof parsed !== "object") {
        return undefined;
      }

      const media = parsed as IgShortcodeMedia;
      const likes = toCount(
        media.edge_media_preview_like?.count ?? media.edge_liked_by?.count,
      );
      const comments = toCount(
        media.edge_media_to_comment?.count ?? media.edge_media_to_parent_comment?.count,
      );
      const views = toCount(media.video_view_count ?? media.video_play_count);

      const stats: MediaStats = {
        ...(likes !== undefined ? { likes } : {}),
        ...(views !== undefined ? { views } : {}),
        ...(comments !== undefined ? { comments } : {}),
      };

      const rawCaption = media.edge_media_to_caption?.edges?.[0]?.node?.text?.trim();
      const caption = rawCaption && rawCaption.length > 0 ? rawCaption : undefined;
      const name = media.owner?.full_name?.trim() || undefined;
      const usernameRaw = media.owner?.username?.trim();
      const username = usernameRaw ? `@${usernameRaw.replace(/^@/, "")}` : undefined;
      const avatar = isSafeExternalHttpsUrl(media.owner?.profile_pic_url)
        ? media.owner.profile_pic_url.trim()
        : undefined;

      const authorProfile: MediaAuthorProfile = {
        ...(name ? { name } : {}),
        ...(username ? { username } : {}),
        ...(avatar ? { avatar } : {}),
      };

      const thumbnail = isSafeExternalHttpsUrl(media.display_url)
        ? media.display_url.trim()
        : undefined;

      const sidecarPhotos = (media.edge_sidecar_to_children?.edges ?? [])
        .map((edge) => edge.node)
        .filter((node): node is { is_video?: boolean; display_url?: string } => Boolean(node))
        .filter((node) => !node.is_video && isSafeExternalHttpsUrl(node.display_url))
        .map((node) => node.display_url!.trim());

      return {
        ...(caption ? { title: caption.slice(0, 120), caption } : {}),
        ...(name || username ? { author: name ?? username } : {}),
        ...(Object.keys(authorProfile).length > 0 ? { authorProfile } : {}),
        ...(thumbnail ? { thumbnail } : {}),
        ...(Object.keys(stats).length > 0 ? { stats } : {}),
        ...(sidecarPhotos.length > 0 ? { photos: sidecarPhotos } : {}),
      };
    } catch (err) {
      this.logger.warn(
        { url: canonicalUrl, reason: err instanceof Error ? err.message : "Unknown error" },
        "Instagram embed metadata enrichment failed; continuing without extra stats",
      );
      return undefined;
    }
  }
}
