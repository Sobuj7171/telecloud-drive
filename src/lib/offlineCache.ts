const CACHE_NAME = "telecloud-offline-files-v1";
const WIFI_ONLY_KEY = "telecloud_wifi_only_backup_v1";
const AUTO_BACKUP_KEY = "telecloud_auto_backup_enabled_v1";

export interface OfflineFileEntry {
  url: string;
  name: string;
  sizeBytes: number;
}

/** 1. অফলাইন ক্যাশে ফাইল সেভ করুন */
export async function saveFileOffline(fileId: string, fileName: string): Promise<boolean> {
  if (!("caches" in window)) return false;
  const url = `/api/files/${fileId}/download?inline=1&offlineName=${encodeURIComponent(fileName)}`;
  const cache = await caches.open(CACHE_NAME);
  const res = await fetch(url);
  if (!res.ok) return false;
  await cache.put(url, res.clone());
  return true;
}

/** 2. অফলাইনে সেভ করা ফাইলের তালিকা দেখুন */
export async function listOfflineFiles(): Promise<OfflineFileEntry[]> {
  if (!("caches" in window)) return [];
  const cache = await caches.open(CACHE_NAME);
  const requests = await cache.keys();
  const entries: OfflineFileEntry[] = [];

  for (const req of requests) {
    const res = await cache.match(req);
    const urlObj = new URL(req.url);
    const name = urlObj.searchParams.get("offlineName") || urlObj.pathname.split("/").pop() || "File";
    const sizeBytes = Number(res?.headers.get("content-length") || 0);
    entries.push({ url: req.url, name, sizeBytes });
  }
  return entries;
}

/** 3. নির্দিষ্ট অফলাইন ফাইল বা পুরো ক্যাশ মুছুন */
export async function removeOfflineFile(url: string): Promise<void> {
  if (!("caches" in window)) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(url);
}

export async function clearAllOfflineFiles(): Promise<void> {
  if (!("caches" in window)) return;
  await caches.delete(CACHE_NAME);
}

/** 4. Wi-Fi-only ব্যাকগ্রাউন্ড অটো-ব্যাকআপ সেটিংস */
export function isAutoBackupEnabled(): boolean {
  return localStorage.getItem(AUTO_BACKUP_KEY) === "1";
}

export function setAutoBackupEnabled(enabled: boolean) {
  localStorage.setItem(AUTO_BACKUP_KEY, enabled ? "1" : "0");
}

export function isWifiOnlyBackup(): boolean {
  return localStorage.getItem(WIFI_ONLY_KEY) !== "0";
}

export function setWifiOnlyBackup(wifiOnly: boolean) {
  localStorage.setItem(WIFI_ONLY_KEY, wifiOnly ? "1" : "0");
}

export function canRunAutoBackupNow(): boolean {
  if (!isAutoBackupEnabled() || !navigator.onLine) return false;
  if (!isWifiOnlyBackup()) return true;

  const conn = (navigator as unknown as {
    connection?: { type?: string; effectiveType?: string };
  }).connection;

  if (!conn?.type) return true;
  return conn.type === "wifi" || conn.type === "ethernet";
}
