import { Capacitor, registerPlugin } from "@capacitor/core";

interface NativeBiometricPlugin {
  isAvailable(): Promise<{ available: boolean; code: number }>;
  authenticate(options: { title?: string; subtitle?: string }): Promise<{ verified: boolean; error?: string }>;
}

const NativeBiometric = registerPlugin<NativeBiometricPlugin>("NativeBiometric");

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function isBiometricSupported(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativeBiometric.isAvailable();
    return Boolean(res?.available);
  } catch {
    return false;
  }
}

export async function promptNativeBiometric(
  title = "TeleCloud Drive আনলক করুন",
  subtitle = "ফিঙ্গারপ্রিন্ট বা ফেস লক ব্যবহার করুন",
): Promise<{ verified: boolean; error?: string }> {
  if (!isNativeAndroid()) {
    return { verified: false, error: "শুধুমাত্র Android অ্যাপে সাপোর্টেড" };
  }
  try {
    return await NativeBiometric.authenticate({ title, subtitle });
  } catch (err) {
    return { verified: false, error: err instanceof Error ? err.message : "বায়োমেট্রিক ব্যর্থ হয়েছে" };
  }
}

export async function hashLockPin(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`telecloud_lock_v1:${pin.trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
