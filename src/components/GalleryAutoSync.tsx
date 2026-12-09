import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Pause, Play, Wifi } from "lucide-react";
import {
  isNativeAndroidGallery,
  listNativeGalleryMedia,
  nativeMediaToFile,
  requestNativeGalleryPermission,
} from "../lib/nativeGallery";

const SYNCED_MEDIA_KEY = "telecloud_gallery_synced_media_v1";
const GALLERY_WIFI_KEY = "telecloud_gallery_wifi_only_v1";
const NATIVE_AUTO_KEY = "telecloud_native_gallery_auto_v1";

const MEDIA_EXT_RE = /\.(jpe?g|png|webp|gif|heic|heif|avif|mp4|mov|mkv|webm|m4v|3gp)$/i;
const MAX_NATIVE_FILE_BYTES = 45 * 1024 * 1024; // 45 MB safe bridge limit per file

type GalleryDirHandle = {
  readonly name: string;
  entries(): AsyncIterable<[string, FileSystemHandle]>;
};

type DirPickerFn = (options?: { mode: "read" }) => Promise<GalleryDirHandle>;

interface GalleryAutoSyncProps {
  onUploadMedia: (files: File[]) => Promise<void>;
}

function isPhotoOrVideo(file: File): boolean {
  if (file.type.startsWith("image/") || file.type.startsWith("video/")) return true;
  return MEDIA_EXT_RE.test(file.name);
}

function loadSyncedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(SYNCED_MEDIA_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveSyncedSet(set: Set<string>) {
  try {
    const trimmed = Array.from(set).slice(-5000);
    localStorage.setItem(SYNCED_MEDIA_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota error
  }
}

function isWifiReady(wifiOnly: boolean): boolean {
  if (!navigator.onLine) return false;
  if (!wifiOnly) return true;
  const conn = (navigator as unknown as { connection?: { type?: string } }).connection;
  if (!conn?.type) return true;
  return conn.type === "wifi" || conn.type === "ethernet";
}

export default function GalleryAutoSync({ onUploadMedia }: GalleryAutoSyncProps) {
  const nativeMode = isNativeAndroidGallery();
  const [autoRunning, setAutoRunning] = useState(
    () => nativeMode && localStorage.getItem(NATIVE_AUTO_KEY) === "1",
  );
  const [wifiOnly, setWifiOnly] = useState(() => localStorage.getItem(GALLERY_WIFI_KEY) !== "0");
  const [folderLabel, setFolderLabel] = useState(nativeMode ? "ফোন গ্যালারি (অটো)" : "");
  const [uploadedCount, setUploadedCount] = useState(0);
  const [statusText, setStatusText] = useState(
    nativeMode
      ? "ফোল্ডার ছাড়াই ফোনের সব নতুন ছবি ও ভিডিও অটো-ব্যাকআপ হবে"
      : "ফোনের শুধু ছবি ও ভিডিও অটো-ব্যাকআপ হবে",
  );

  const dirRef = useRef<GalleryDirHandle | null>(null);
  const syncedRef = useRef<Set<string>>(loadSyncedSet());
  const busyRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const uploadMediaBatch = useCallback(
    async (incoming: File[]) => {
      if (busyRef.current) return;
      if (!isWifiReady(wifiOnly)) {
        setStatusText("Wi-Fi-এর অপেক্ষায় আছে...");
        return;
      }

      const freshMedia: File[] = [];
      for (const file of incoming) {
        if (!isPhotoOrVideo(file)) continue;
        const sig = `${file.name}:${file.size}:${file.lastModified}`;
        if (!syncedRef.current.has(sig)) {
          freshMedia.push(file);
        }
      }

      if (freshMedia.length === 0) return;

      busyRef.current = true;
      setStatusText(`${freshMedia.length}টি নতুন ছবি/ভিডিও আপলোড হচ্ছে...`);
      try {
        await onUploadMedia(freshMedia);
        for (const file of freshMedia) {
          syncedRef.current.add(`${file.name}:${file.size}:${file.lastModified}`);
        }
        saveSyncedSet(syncedRef.current);
        setUploadedCount((c) => c + freshMedia.length);
        setStatusText(`${freshMedia.length}টি ছবি/ভিডিও ব্যাকআপ সম্পন্ন`);
      } catch (err) {
        setStatusText(err instanceof Error ? err.message : "আপলোডে সমস্যা হয়েছে");
      } finally {
        busyRef.current = false;
      }
    },
    [onUploadMedia, wifiOnly],
  );

  const scanNativeMediaStore = useCallback(async () => {
    if (busyRef.current) return;
    if (!isWifiReady(wifiOnly)) {
      setStatusText("Wi-Fi-এর অপেক্ষায় আছে...");
      return;
    }

    busyRef.current = true;
    try {
      const items = await listNativeGalleryMedia(25, 0);
      const freshItems = items.filter((item) => {
        if (item.size <= 0 || item.size > MAX_NATIVE_FILE_BYTES) return false;
        const sig = `native:${item.id}:${item.size}:${item.dateModified}`;
        return !syncedRef.current.has(sig);
      });

      if (freshItems.length === 0) {
        setStatusText("সব ছবি ও ভিডিও ব্যাকআপ করা আছে");
        return;
      }

      let done = 0;
      for (const item of freshItems) {
        setStatusText(`ব্যাকআপ হচ্ছে (${done + 1}/${freshItems.length}): ${item.name}`);
        const file = await nativeMediaToFile(item);
        await onUploadMedia([file]);
        syncedRef.current.add(`native:${item.id}:${item.size}:${item.dateModified}`);
        saveSyncedSet(syncedRef.current);
        done += 1;
        setUploadedCount((c) => c + 1);
      }
      setStatusText(`${done}টি নতুন ছবি/ভিডিও অটো-ব্যাকআপ সম্পন্ন`);
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : "গ্যালারি সিংকে সমস্যা হয়েছে");
    } finally {
      busyRef.current = false;
    }
  }, [onUploadMedia, wifiOnly]);

  const scanWebFolder = useCallback(async () => {
    if (!dirRef.current || busyRef.current) return;
    const collected: File[] = [];

    async function walk(handle: GalleryDirHandle) {
      for await (const [name, entry] of handle.entries()) {
        if (name.startsWith(".")) continue;
        if (entry.kind === "file") {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (isPhotoOrVideo(file)) collected.push(file);
        } else if (entry.kind === "directory") {
          await walk(entry as unknown as GalleryDirHandle);
        }
      }
    }

    try {
      await walk(dirRef.current);
      if (collected.length > 0) {
        await uploadMediaBatch(collected);
      }
    } catch (err) {
      setAutoRunning(false);
      setStatusText(err instanceof Error ? err.message : "ফোল্ডার সিংক বন্ধ হয়েছে");
    }
  }, [uploadMediaBatch]);

  useEffect(() => {
    if (!autoRunning) return;
    const runScan = () => {
      if (nativeMode) {
        void scanNativeMediaStore();
      } else {
        void scanWebFolder();
      }
    };
    runScan();
    const timer = window.setInterval(runScan, 30000);
    return () => window.clearInterval(timer);
  }, [autoRunning, nativeMode, scanNativeMediaStore, scanWebFolder]);

  const handleToggleAutoSync = async () => {
    if (autoRunning) {
      setAutoRunning(false);
      if (nativeMode) localStorage.setItem(NATIVE_AUTO_KEY, "0");
      setStatusText("অটো গ্যালারি ব্যাকআপ বিরতিতে আছে");
      return;
    }

    if (nativeMode) {
      const granted = await requestNativeGalleryPermission();
      if (!granted) {
        setStatusText("ছবি ও ভিডিও অ্যাক্সেসের পারমিশন দেওয়া হয়নি");
        return;
      }
      localStorage.setItem(NATIVE_AUTO_KEY, "1");
      setFolderLabel("ফোন গ্যালারি (অটো)");
      setAutoRunning(true);
      setStatusText("ফোনের নতুন ছবি ও ভিডিও খোঁজা হচ্ছে...");
      return;
    }

    const picker = (window as unknown as { showDirectoryPicker?: DirPickerFn }).showDirectoryPicker;
    if (!picker) {
      fileInputRef.current?.click();
      return;
    }

    try {
      dirRef.current = await picker({ mode: "read" });
      setFolderLabel(dirRef.current.name);
      setAutoRunning(true);
      setStatusText(`"${dirRef.current.name}" ফোল্ডার থেকে শুধু ছবি/ভিডিও সিংক হচ্ছে`);
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        setStatusText(err.message);
      }
    }
  };

  return (
    <div
      style={{
        margin: "8px 12px 12px",
        padding: "12px 14px",
        borderRadius: "14px",
        background: "linear-gradient(135deg, rgba(15,23,42,0.92), rgba(30,41,59,0.88))",
        border: "1px solid rgba(56,189,248,0.28)",
        color: "#f8fafc",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "10px",
      }}
    >
      <div style={{ minWidth: "200px", flex: 1 }}>
        <div style={{ fontSize: "14px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
          <ImagePlus size={16} color="#38bdf8" />
          গ্যালারি অটো-ব্যাকআপ (শুধু ছবি ও ভিডিও)
        </div>
        <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "3px" }}>
          {folderLabel ? `${folderLabel} • ` : ""}
          {statusText}
          {uploadedCount > 0 ? ` • মোট ${uploadedCount}টি` : ""}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => {
            const next = !wifiOnly;
            setWifiOnly(next);
            localStorage.setItem(GALLERY_WIFI_KEY, next ? "1" : "0");
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            padding: "6px 10px",
            borderRadius: "999px",
            fontSize: "12px",
            border: "1px solid #334155",
            background: wifiOnly ? "rgba(37,99,235,0.25)" : "#1e293b",
            color: wifiOnly ? "#93c5fd" : "#cbd5e1",
            cursor: "pointer",
          }}
        >
          <Wifi size={13} />
          {wifiOnly ? "শুধু Wi-Fi" : "সব নেটওয়ার্ক"}
        </button>

        <button
          type="button"
          onClick={() => void handleToggleAutoSync()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            padding: "6px 12px",
            borderRadius: "999px",
            fontSize: "12px",
            fontWeight: 600,
            border: "none",
            background: autoRunning ? "#dc2626" : "#0284c7",
            color: "#ffffff",
            cursor: "pointer",
          }}
        >
          {autoRunning ? (
            <>
              <Pause size={13} /> বন্ধ করুন
            </>
          ) : (
            <>
              <Play size={13} /> অটো ব্যাকআপ চালু
            </>
          )}
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) void uploadMediaBatch(list);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
