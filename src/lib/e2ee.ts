import { deriveKey, randomBytes } from "./crypto";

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
