export interface WatchProgress {
  fileId: string;
  watchedSec: number;
  durationSec: number;
  updatedAt: number;
}

const PROGRESS_KEY = "telecloud_watch_progress_v1";

/** 1. Continue Watching & Resume Playback (Local + optional API sync) */
export function getAllWatchProgress(): Record<string, WatchProgress> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getWatchProgress(fileId: string): WatchProgress | null {
  return getAllWatchProgress()[fileId] || null;
}

export function saveWatchProgress(fileId: string, watchedSec: number, durationSec: number) {
  if (!fileId || !Number.isFinite(watchedSec) || watchedSec < 3) return;
  try {
    const all = getAllWatchProgress();
    all[fileId] = {
      fileId,
      watchedSec: Math.floor(watchedSec),
      durationSec: Math.floor(durationSec || 0),
      updatedAt: Date.now(),
    };
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }

  // Background sync to Cloudflare D1 if route exists
  fetch("/api/watch-progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileId, watchedSec: Math.floor(watchedSec), durationSec: Math.floor(durationSec || 0) }),
  }).catch(() => {});
}

/** 2. Convert .srt subtitle text to browser-ready WebVTT Blob URL */
export function srtToVttBlobUrl(srtText: string): string {
  const vtt =
    "WEBVTT\n\n" +
    srtText
      .replace(/\r+/g, "")
      .replace(/^\d+\n(?=\d{2}:\d{2}:\d{2})/gm, "")
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  const blob = new Blob([vtt], { type: "text/vtt;charset=utf-8" });
  return URL.createObjectURL(blob);
}

/** 3. Open stream URL in Android VLC or MX Player */
export function openInExternalPlayer(streamUrl: string, player: "vlc" | "mx", title = "Video") {
  const fullUrl = streamUrl.startsWith("http")
    ? streamUrl
    : `${window.location.origin}${streamUrl.startsWith("/") ? "" : "/"}${streamUrl}`;

  const isAndroid = /Android/i.test(navigator.userAgent);
  if (isAndroid) {
    const cleanUrl = fullUrl.replace(/^https?:\/\//, "");
    const scheme = fullUrl.startsWith("https") ? "https" : "http";
    const pkg = player === "vlc" ? "org.videolan.vlc" : "com.mxtech.videoplayer.ad";
    const intentUrl = `intent://${cleanUrl}#Intent;scheme=${scheme};type=video/*;package=${pkg};S.title=${encodeURIComponent(title)};end`;
    window.location.href = intentUrl;
  } else if (player === "vlc") {
    window.location.href = `vlc://${fullUrl}`;
  } else {
    window.open(fullUrl, "_blank", "noopener,noreferrer");
  }
}

/** 4. Auto Season/Episode Grouping (matches S01E01, s1e2, etc.) */
export interface ParsedEpisode {
  isSeries: boolean;
  seriesName: string;
  season: number;
  episode: number;
}

export function parseSeriesInfo(filename: string): ParsedEpisode {
  const clean = filename.replace(/\.[^.]+$/, "").replace(/[._]+/g, " ").trim();
  const match = clean.match(/^(.*?)\s*S(\d{1,2})\s*E(\d{1,3})/i);
  if (!match) return { isSeries: false, seriesName: clean, season: 0, episode: 0 };
  return { isSeries: true, seriesName: match[1].trim() || clean, season: parseInt(match[2], 10), episode: parseInt(match[3], 10) };
}
