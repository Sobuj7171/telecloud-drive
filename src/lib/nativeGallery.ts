import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeMediaItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dateModified: number;
  uri: string;
}

interface NativeGalleryPlugin {
  requestMediaPermission(): Promise<{ granted: boolean }>;
  listRecentMedia(options: { limit?: number; since?: number }): Promise<{ items: NativeMediaItem[] }>;
  readMediaBase64(options: { uri: string }): Promise<{ base64: string }>;
}

const NativeGallery = registerPlugin<NativeGalleryPlugin>("NativeGallery");

export function isNativeAndroidGallery(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function requestNativeGalleryPermission(): Promise<boolean> {
  if (!isNativeAndroidGallery()) return false;
  const res = await NativeGallery.requestMediaPermission();
  return Boolean(res?.granted);
}

export async function listNativeGalleryMedia(limit = 40, since = 0): Promise<NativeMediaItem[]> {
  if (!isNativeAndroidGallery()) return [];
  const res = await NativeGallery.listRecentMedia({ limit, since });
  return Array.isArray(res?.items) ? res.items : [];
}

export async function nativeMediaToFile(item: NativeMediaItem): Promise<File> {
  const { base64 } = await NativeGallery.readMediaBase64({ uri: item.uri });
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], item.name, {
    type: item.mimeType || "application/octet-stream",
    lastModified: item.dateModified * 1000,
  });
}
