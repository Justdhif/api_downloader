export interface LyricLine {
  time: number;
  startTime: number;
  endTime: number;
  text: string;
}

export interface TrackLyrics {
  source: "lrclib";
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  synced: boolean;
  lines: LyricLine[];
  rawLrc?: string;
  plainLyrics?: string;
}

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

/**
 * Parses LRC-formatted synced lyrics into chronologically ordered LyricLine items with start/end bounds.
 */
export function parseLrcLyrics(lrcText: string, totalDuration = 215): LyricLine[] {
  const rawLines = lrcText.split(/\r?\n/);
  const parsed: LyricLine[] = [];

  for (const rawLine of rawLines) {
    const matches = Array.from(rawLine.matchAll(LRC_TIMESTAMP_REGEX));
    if (matches.length === 0) {
      continue;
    }

    const lyricText = rawLine.replace(LRC_TIMESTAMP_REGEX, "").trim() || "...";

    for (const match of matches) {
      const minutes = Number.parseInt(match[1] ?? "0", 10);
      const seconds = Number.parseInt(match[2] ?? "0", 10);
      const fracRaw = match[3] ?? "";
      const fracSeconds =
        fracRaw.length > 0 ? Number.parseInt(fracRaw, 10) / 10 ** fracRaw.length : 0;

      if (Number.isNaN(minutes) || Number.isNaN(seconds) || Number.isNaN(fracSeconds)) {
        continue;
      }

      const time = Math.round((minutes * 60 + seconds + fracSeconds) * 100) / 100;
      parsed.push({
        time,
        startTime: time,
        endTime: time,
        text: lyricText,
      });
    }
  }

  parsed.sort((a, b) => a.time - b.time);

  const firstLine = parsed[0];
  if (firstLine && firstLine.time > 0) {
    parsed.unshift({
      time: 0,
      startTime: 0,
      endTime: firstLine.time,
      text: "...",
    });
  }

  const lastLine = parsed[parsed.length - 1];
  if (lastLine && lastLine.text !== "..." && lastLine.time < totalDuration - 2) {
    const outroStart = Math.round((lastLine.time + 2) * 100) / 100;
    parsed.push({
      time: outroStart,
      startTime: outroStart,
      endTime: totalDuration,
      text: "...",
    });
  }

  for (let i = 0; i < parsed.length; i++) {
    const current = parsed[i]!;
    const next = parsed[i + 1];
    current.endTime = next ? next.startTime : Math.max(current.startTime, totalDuration);
  }

  return parsed;
}

/**
 * Splits combined `"Artist - Title"` strings and removes redundant artist prefixes for cleaner lyrics search.
 */
export function extractTrackAndArtist(
  rawTitle?: string,
  rawArtist?: string,
): { track?: string; artist?: string } {
  const cleanTitle = rawTitle?.trim();
  const cleanArtist = rawArtist?.trim();

  if (!cleanTitle) {
    return { artist: cleanArtist || undefined };
  }

  if (cleanArtist) {
    const prefix = `${cleanArtist} - `;
    if (cleanTitle.toLowerCase().startsWith(prefix.toLowerCase())) {
      const stripped = cleanTitle.slice(prefix.length).trim();
      if (stripped.length > 0) {
        return { track: stripped, artist: cleanArtist };
      }
    }
    return { track: cleanTitle, artist: cleanArtist };
  }

  const separatorIdx = cleanTitle.indexOf(" - ");
  if (separatorIdx > 0) {
    const inferredArtist = cleanTitle.slice(0, separatorIdx).trim();
    const inferredTrack = cleanTitle.slice(separatorIdx + 3).trim();
    if (inferredArtist && inferredTrack) {
      return { track: inferredTrack, artist: inferredArtist };
    }
  }

  return { track: cleanTitle };
}
