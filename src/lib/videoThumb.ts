const THUMB_MAX_DIM = 320;
const THUMB_QUALITY = 0.68;

function exportCanvasThumb(canvas: HTMLCanvasElement): string {
  const webp = canvas.toDataURL("image/webp", THUMB_QUALITY);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", THUMB_QUALITY);
}

function isMostlyBlackFrame(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const sampleW = Math.min(w, 32);
    const sampleH = Math.min(h, 32);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    let totalLuma = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      totalLuma += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return pixels > 0 && totalLuma / pixels < 12;
  } catch {
    return false;
  }
}

export async function generateMediaThumbnail(file: File): Promise<string | null> {
  if (file.type.startsWith("image/")) return generateImageThumb(file);
  if (file.type.startsWith("video/") || /\.(mp4|mkv|webm|mov|m4v)$/i.test(file.name)) {
    return generateVideoThumb(file);
  }
  return null;
}

function generateImageThumb(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const finish = (result: string | null) => {
      URL.revokeObjectURL(url);
      resolve(result);
    };
    img.onload = () => {
      const scale = Math.min(1, THUMB_MAX_DIM / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        finish(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      finish(exportCanvasThumb(canvas));
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function seekVideo(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onErr);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error("Seek failed"));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("Seek timeout"));
    }, 4500);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onErr);
    video.currentTime = targetSec;
  });
}

async function generateVideoThumb(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener("loadeddata", onReady);
        video.removeEventListener("canplay", onReady);
        video.removeEventListener("error", onErr);
      };
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error("Video decode error"));
      };
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error("Metadata timeout"));
      }, 8000);
      video.addEventListener("loadeddata", onReady);
      video.addEventListener("canplay", onReady);
      video.addEventListener("error", onErr);
      video.src = url;
    });

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;

    const scale = Math.min(1, THUMB_MAX_DIM / Math.max(vw, vh));
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const candidates = duration > 2 ? [Math.min(1.5, duration * 0.1), duration * 0.25] : [0];

    for (const sec of candidates) {
      if (sec > 0) await seekVideo(video, sec);
      ctx.drawImage(video, 0, 0, w, h);
      if (!isMostlyBlackFrame(ctx, w, h)) return exportCanvasThumb(canvas);
    }
    return exportCanvasThumb(canvas);
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
