import { deriveKey, randomBytes } from "./crypto";
import { api } from "./api";

const KEY_STORAGE = "telecloud_e2ee_key";
const VERIFIER_STORAGE = "telecloud_e2ee_verifier";

const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array) {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
}

function fromBase64(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function digest(secret: string, salt: Uint8Array) {
  const data = new Uint8Array(salt.length + encoder.encode(secret).length);
  data.set(salt, 0);
  data.set(encoder.encode(secret), salt.length);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return toBase64(new Uint8Array(hash));
}

function readVerifier(): { salt: Uint8Array; check: string } | null {
  const raw = localStorage.getItem(VERIFIER_STORAGE);
  if (!raw) return null;
  const separator = raw.indexOf(":");
  if (separator <= 0) return null;
  try {
    return { salt: fromBase64(raw.slice(0, separator)), check: raw.slice(separator + 1) };
  } catch {
    return null;
  }
}

let cachedKey: CryptoKey | null = null;

// An encryption key was created for this account (any device).
export function hasE2eeKey() {
  return Boolean(readVerifier());
}

// This device currently holds the key (auto-unlock possible).
export function e2eeKeySaved() {
  return Boolean(localStorage.getItem(KEY_STORAGE));
}

export async function setupE2eeKey(secret: string) {
  const salt = randomBytes(16);
  const check = await digest(secret, salt);
  localStorage.setItem(VERIFIER_STORAGE, `${toBase64(salt)}:${check}`);
  localStorage.setItem(KEY_STORAGE, secret);
  cachedKey = await deriveKey(secret, salt);
}

export async function unlockE2eeKey(secret: string) {
  const verifier = readVerifier();
  if (!verifier) return false;
  const check = await digest(secret, verifier.salt);
  if (check !== verifier.check) return false;
  localStorage.setItem(KEY_STORAGE, secret);
  cachedKey = await deriveKey(secret, verifier.salt);
  return true;
}

export async function getE2eeKey(): Promise<CryptoKey | null> {
  if (cachedKey) return cachedKey;
  const secret = localStorage.getItem(KEY_STORAGE);
  const verifier = readVerifier();
  if (!secret || !verifier) return null;
  cachedKey = await deriveKey(secret, verifier.salt);
  return cachedKey;
}

export function clearE2eeKey() {
  cachedKey = null;
  localStorage.removeItem(KEY_STORAGE);
}

// --- Account-synced key storage (Worker + D1, tied to the user ID) ---
// The server keeps salt/verifier plus the secret (AES-256-GCM encrypted when
// TG_SESSION_KEY is configured). This lets a new device auto-unlock old files.

export function getLocalE2eeParams() {
  const raw = localStorage.getItem(VERIFIER_STORAGE);
  if (!raw) return null;
  const separator = raw.indexOf(":");
  if (separator <= 0) return null;
  return { salt: raw.slice(0, separator), verifier: raw.slice(separator + 1) };
}

export async function saveRemoteE2ee(secret: string, currentSecret?: string) {
  const params = getLocalE2eeParams();
  if (!params) throw new Error("Local key parameters পাওয়া যায়নি");
  await api("/api/e2ee", {
    method: "PUT",
    body: JSON.stringify({ secret, salt: params.salt, verifier: params.verifier, currentSecret }),
  });
}

export async function resetRemoteE2ee(password: string) {
  await api("/api/e2ee/forgot", { method: "POST", body: JSON.stringify({ password }) });
  cachedKey = null;
  localStorage.removeItem(KEY_STORAGE);
  localStorage.removeItem(VERIFIER_STORAGE);
}

// Pull the account key from the server. Returns true when this device is unlocked.
export async function syncE2eeFromServer(): Promise<boolean> {
  try {
    const remote = await api<{ configured: boolean; salt?: string; verifier?: string; secret?: string }>("/api/e2ee");
    if (!remote.configured || !remote.salt || !remote.verifier) return false;
    localStorage.setItem(VERIFIER_STORAGE, `${remote.salt}:${remote.verifier}`);
    if (remote.secret) {
      localStorage.setItem(KEY_STORAGE, remote.secret);
      cachedKey = await deriveKey(remote.secret, fromBase64(remote.salt));
      return true;
    }
  } catch {
    // Offline or older worker: fall back to whatever this device already has.
  }
  return false;
}
