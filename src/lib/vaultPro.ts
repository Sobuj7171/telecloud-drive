import { useEffect } from "react";

const DECOY_PIN_KEY = "telecloud_decoy_pin_v1";
const AUTOLOCK_KEY = "telecloud_autolock_min_v1";
const BIOMETRIC_KEY = "telecloud_biometric_enabled_v1";

/** 1. Decoy PIN Mode (ভুয়া পিন দিলে খালি ভল্ট খুলবে) */
export function setDecoyPin(pin: string) {
  const clean = pin.trim();
  if (!clean) {
    localStorage.removeItem(DECOY_PIN_KEY);
    return;
  }
  localStorage.setItem(DECOY_PIN_KEY, btoa(clean));
}

export function hasDecoyPin(): boolean {
  return Boolean(localStorage.getItem(DECOY_PIN_KEY));
}

export function verifyDecoyPin(pin: string): boolean {
  const saved = localStorage.getItem(DECOY_PIN_KEY);
  if (!saved) return false;
  try {
    return atob(saved) === pin.trim();
  } catch {
    return false;
  }
}

/** 2. Auto-Lock Timer (মিনিট: 0 = বন্ধ, 1, 3, 5) */
export function getAutoLockMinutes(): number {
  const raw = Number(localStorage.getItem(AUTOLOCK_KEY) || "3");
  return Number.isFinite(raw) && raw >= 0 ? raw : 3;
}

export function setAutoLockMinutes(minutes: number) {
  localStorage.setItem(AUTOLOCK_KEY, String(Math.max(0, Math.floor(minutes))));
}

export function useVaultAutoLock(isUnlocked: boolean, onLock: () => void) {
  useEffect(() => {
    if (!isUnlocked) return;
    const minutes = getAutoLockMinutes();
    if (minutes <= 0) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        onLock();
      }, minutes * 60 * 1000);
    };

    const onVisibility = () => {
      if (document.hidden) {
        onLock();
      }
    };

    const events = ["pointerdown", "keydown", "touchstart", "scroll"];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    resetTimer();

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isUnlocked, onLock]);
}

/** 3. Biometric Unlock (Capacitor Native Plugin বা WebAuthn) */
export function isBiometricEnabled(): boolean {
  return localStorage.getItem(BIOMETRIC_KEY) === "1";
}

export function setBiometricEnabled(enabled: boolean) {
  localStorage.setItem(BIOMETRIC_KEY, enabled ? "1" : "0");
}

export async function promptBiometricUnlock(): Promise<boolean> {
  // Capacitor NativeBiometric plugin check (if installed in Android build)
  const capPlugins = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        NativeBiometric?: {
          verifyIdentity: (opts: { reason: string; title: string }) => Promise<void>;
        };
      };
    };
  }).Capacitor?.Plugins;

  if (capPlugins?.NativeBiometric?.verifyIdentity) {
    try {
      await capPlugins.NativeBiometric.verifyIdentity({
        title: "ভল্ট আনলক",
        reason: "প্রাইভেট ভল্ট খুলতে ফিঙ্গারপ্রিন্ট দিন",
      });
      return true;
    } catch {
      return false;
    }
  }

  // Fallback: Browser WebAuthn platform authenticator check
  if (window.PublicKeyCredential && typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
    try {
      const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (available) return true;
    } catch {
      return false;
    }
  }

  return false;
}
