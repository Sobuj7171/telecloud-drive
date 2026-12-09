import React, { useEffect, useRef, useState } from "react";
import {
  getWatchProgress,
  openInExternalPlayer,
  saveWatchProgress,
  srtToVttBlobUrl,
} from "../lib/cinemaPro";

export interface CinemaProPlayerProps {
  fileId: string;
  title: string;
  streamUrl: string;
  onClose: () => void;
}

export default function CinemaProPlayer({
  fileId,
  title,
  streamUrl,
  onClose,
}: CinemaProPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSavedRef = useRef(0);
  const [subtitleUrl, setSubtitleUrl] = useState<string | null>(null);
  const [resumedFrom, setResumedFrom] = useState<number>(0);

  useEffect(() => {
    return () => {
      if (subtitleUrl) URL.revokeObjectURL(subtitleUrl);
    };
  }, [subtitleUrl]);

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const saved = getWatchProgress(fileId);
    if (saved && saved.watchedSec > 5 && (!vid.duration || saved.watchedSec < vid.duration - 15)) {
      vid.currentTime = saved.watchedSec;
      setResumedFrom(saved.watchedSec);
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const now = Date.now();
    if (now - lastSavedRef.current >= 5000) {
      lastSavedRef.current = now;
      saveWatchProgress(fileId, vid.currentTime, vid.duration || 0);
    }
  };

  const handleSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const url = file.name.toLowerCase().endsWith(".vtt")
      ? URL.createObjectURL(new Blob([text], { type: "text/vtt" }))
      : srtToVttBlobUrl(text);
    setSubtitleUrl(url);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(0,0,0,0.95)",
        display: "flex",
        flexDirection: "column",
        color: "#fff",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          padding: "12px 16px",
          background: "#0f172a",
          borderBottom: "1px solid #1e293b",
        }}
      >
        <div style={{ fontWeight: 600, fontSize: "14px", maxWidth: "45%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {title}
          {resumedFrom > 0 && (
            <span style={{ marginLeft: 8, fontSize: 11, color: "#38bdf8" }}>
              (রিজিউম: {Math.floor(resumedFrom / 60)}:{String(resumedFrom % 60).padStart(2, "0")})
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <label
            style={{
              background: "#1e293b",
              padding: "6px 10px",
              borderRadius: "6px",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            CC সাবটাইটেল
            <input type="file" accept=".srt,.vtt" onChange={handleSubtitleFile} style={{ display: "none" }} />
          </label>
          <button
            type="button"
            onClick={() => openInExternalPlayer(streamUrl, "vlc", title)}
            style={{ background: "#ea580c", color: "#fff", border: "none", padding: "6px 10px", borderRadius: "6px", fontSize: "12px", cursor: "pointer" }}
          >
            VLC
          </button>
          <button
            type="button"
            onClick={() => openInExternalPlayer(streamUrl, "mx", title)}
            style={{ background: "#2563eb", color: "#fff", border: "none", padding: "6px 10px", borderRadius: "6px", fontSize: "12px", cursor: "pointer" }}
          >
            MX Player
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "#dc2626", color: "#fff", border: "none", padding: "6px 12px", borderRadius: "6px", fontSize: "12px", cursor: "pointer" }}
          >
            বন্ধ করুন
          </button>
        </div>
      </div>

      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        <video
          ref={videoRef}
          src={streamUrl}
          controls
          autoPlay
          playsInline
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          style={{ width: "100%", height: "100%", maxHeight: "100%", background: "#000" }}
        >
          {subtitleUrl && <track kind="subtitles" src={subtitleUrl} srcLang="bn" label="Subtitle" default />}
        </video>
      </div>
    </div>
  );
}
