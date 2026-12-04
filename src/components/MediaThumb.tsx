import { useEffect, useState } from "react";
import { FileText, ImageOff } from "lucide-react";
import type { CloudFile } from "../types";

const cache = new Map<string, string>();

export default function MediaThumb({ file, onClick }: { file: CloudFile; onClick: () => void }) {
  const [url, setUrl] = useState(cache.get(file.id) || "");
  const [failed, setFailed] = useState(false);
  const video = file.mime_type.startsWith("video/");

  useEffect(() => {
    if (video || cache.has(file.id) || file.is_encrypted) return;
    let active = true;
    import("../lib/telegram").then(({ downloadFromSavedMessages }) => downloadFromSavedMessages(file)).then((data) => {
      if (!active) return;
      const objectUrl = URL.createObjectURL(new Blob([data], { type: file.mime_type }));
      cache.set(file.id, objectUrl);
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [file, video]);

  return (
    <button type="button" className="media-thumb" onClick={onClick} aria-label={`${file.name} দেখুন`}>
      {video ? <video muted preload="none" /> : url ? <img src={url} alt={file.name} loading="lazy" /> : <span className="media-placeholder">{failed ? <ImageOff size={25} /> : file.is_encrypted ? <FileText size={25} /> : <span className="spinner" />}</span>}
      {video && <span className="video-badge">VIDEO</span>}
      <span className="media-caption"><strong>{file.name}</strong><small>{new Date(file.created_at * 1000).toLocaleDateString("bn-BD")}</small></span>
    </button>
  );
}
