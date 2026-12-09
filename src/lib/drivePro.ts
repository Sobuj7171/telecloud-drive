export type SmartFilterType = "all" | "image" | "video" | "pdf" | "apk" | "audio" | "doc";

export interface DriveFileLike {
  id: string;
  name: string;
  size_bytes?: number;
  mime_type?: string;
  created_at?: string | number;
}

export interface DuplicateGroup<T extends DriveFileLike> {
  key: string;
  name: string;
  sizeBytes: number;
  items: T[];
  wastedBytes: number;
}

/** 1. স্মার্ট ফাইল ফিল্টার (ছবি, ভিডিও, PDF, APK, অডিও, ডকুমেন্ট) */
export function filterFilesByCategory<T extends DriveFileLike>(
  files: T[],
  category: SmartFilterType
): T[] {
  if (category === "all") return files;

  return files.filter((f) => {
    const name = (f.name || "").toLowerCase();
    const mime = (f.mime_type || "").toLowerCase();

    switch (category) {
      case "image":
        return mime.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|heic|bmp)$/i.test(name);
      case "video":
        return mime.startsWith("video/") || /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(name);
      case "pdf":
        return mime === "application/pdf" || name.endsWith(".pdf");
      case "apk":
        return mime === "application/vnd.android.package-archive" || name.endsWith(".apk");
      case "audio":
        return mime.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(name);
      case "doc":
        return /\.(doc|docx|xls|xlsx|ppt|pptx|txt|csv|zip|rar)$/i.test(name);
      default:
        return true;
    }
  });
}

/** 2. ডুপ্লিকেট ফাইল ডিটেক্টর (নাম + সাইজ মিলিয়ে গ্রুপ করে) */
export function findDuplicateFiles<T extends DriveFileLike>(files: T[]): DuplicateGroup<T>[] {
  const map = new Map<string, T[]>();

  for (const file of files) {
    const normName = (file.name || "").trim().toLowerCase();
    const size = Number(file.size_bytes || 0);
    if (!normName || size <= 0) continue;

    const key = `${normName}::${size}`;
    const list = map.get(key) || [];
    list.push(file);
    map.set(key, list);
  }

  const groups: DuplicateGroup<T>[] = [];
  for (const [key, items] of map.entries()) {
    if (items.length > 1) {
      const sizeBytes = Number(items[0].size_bytes || 0);
      groups.push({
        key,
        name: items[0].name,
        sizeBytes,
        items,
        wastedBytes: sizeBytes * (items.length - 1),
      });
    }
  }

  return groups.sort((a, b) => b.wastedBytes - a.wastedBytes);
}
