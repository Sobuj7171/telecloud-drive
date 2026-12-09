import { api } from "./api";
import type { DecryptedVaultMeta, VaultKeyRecord } from "../types";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const KDF_ITERATIONS = 210000;

function toBase64(bytes: Uint8Array): string {
  let out = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    out += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(out);
}

function fromBase64(value: string): Uint8Array {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function generateRecoveryKey(): string {
  const raw = crypto.getRandomValues(new Uint8Array(20));
  let bits = 0n;
  for (const byte of raw) {
    bits = (bits << 8n) | BigInt(byte);
  }
  const chars: string[] = [];
  for (let i = 31; i >= 0; i -= 1) {
    const idx = Number((bits >> BigInt(i * 5)) & 31n);
    chars.push(CROCKFORD_ALPHABET[idx]);
  }
  const joined = chars.join("");
  return joined.match(/.{1,4}/g)?.join("-") ?? joined;
}

export function normalizeRecoveryKey(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replaceAll("O", "0")
    .replaceAll("I", "1")
    .replaceAll("L", "1");
}

export function isValidRecoveryKey(input: string): boolean {
  const clean = normalizeRecoveryKey(input);
  if (clean.length !== 32) return false;
  for (const ch of clean) {
    if (!CROCKFORD_ALPHABET.includes(ch)) return false;
  }
  return true;
}

async function deriveWrappingKey(secret: string, salt: Uint8Array, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    { name: "AES-KW", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

export async function setupZeroKnowledgeVault(pin: string): Promise<{
  recoveryKey: string;
  masterKey: CryptoKey;
  record: VaultKeyRecord;
}> {
  if (pin.trim().length < 4) throw new Error("ভল্ট PIN কমপক্ষে ৪ অক্ষরের হতে হবে");

  const recoveryKey = generateRecoveryKey();
  const normalizedRecovery = normalizeRecoveryKey(recoveryKey);

  const tempMvk = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );

  const pinSalt = crypto.getRandomValues(new Uint8Array(16));
  const recoverySalt = crypto.getRandomValues(new Uint8Array(16));

  const pinKek = await deriveWrappingKey(pin.trim(), pinSalt);
  const recoveryKek = await deriveWrappingKey(normalizedRecovery, recoverySalt);

  const pinWrappedBuf = await crypto.subtle.wrapKey("raw", tempMvk, pinKek, "AES-KW");
  const recoveryWrappedBuf = await crypto.subtle.wrapKey("raw", tempMvk, recoveryKek, "AES-KW");

  const record: VaultKeyRecord = {
    pinWrappedMvk: toBase64(new Uint8Array(pinWrappedBuf)),
    pinSalt: toBase64(pinSalt),
    recoveryWrappedMvk: toBase64(new Uint8Array(recoveryWrappedBuf)),
    recoverySalt: toBase64(recoverySalt),
    kdfIterations: KDF_ITERATIONS,
  };

  await api("/api/vault/key", { method: "PUT", body: JSON.stringify(record) });

  const masterKey = await crypto.subtle.unwrapKey(
    "raw",
    pinWrappedBuf,
    pinKek,
    "AES-KW",
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return { recoveryKey, masterKey, record };
}

export async function fetchVaultKeyRecord(): Promise<VaultKeyRecord | null> {
  const res = await api<{ ok: true; configured: boolean; record?: VaultKeyRecord }>("/api/vault/key");
  return res.configured && res.record ? res.record : null;
}

export async function unlockVaultWithPin(pin: string, record: VaultKeyRecord): Promise<CryptoKey | null> {
  try {
    const pinKek = await deriveWrappingKey(pin.trim(), fromBase64(record.pinSalt), record.kdfIterations);
    return await crypto.subtle.unwrapKey(
      "raw",
      fromBase64(record.pinWrappedMvk) as BufferSource,
      pinKek,
      "AES-KW",
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } catch {
    return null;
  }
}

export async function resetVaultPinWithRecoveryKey(
  recoveryKeyInput: string,
  newPin: string,
  record: VaultKeyRecord,
): Promise<{ masterKey: CryptoKey; updatedRecord: VaultKeyRecord }> {
  if (!isValidRecoveryKey(recoveryKeyInput)) {
    throw new Error("Recovery Key ফরম্যাট সঠিক নয় (৩২ অক্ষর দিন)");
  }
  if (newPin.trim().length < 4) {
    throw new Error("নতুন PIN কমপক্ষে ৪ অক্ষরের হতে হবে");
  }

  const normalized = normalizeRecoveryKey(recoveryKeyInput);
  const recoveryKek = await deriveWrappingKey(normalized, fromBase64(record.recoverySalt), record.kdfIterations);

  let extractableMvk: CryptoKey;
  try {
    extractableMvk = await crypto.subtle.unwrapKey(
      "raw",
      fromBase64(record.recoveryWrappedMvk) as BufferSource,
      recoveryKek,
      "AES-KW",
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"],
    );
  } catch {
    throw new Error("Recovery Key ভুল। দয়া করে আবার মিলিয়ে নিন।");
  }

  const newPinSalt = crypto.getRandomValues(new Uint8Array(16));
  const newPinKek = await deriveWrappingKey(newPin.trim(), newPinSalt, KDF_ITERATIONS);
  const newPinWrappedBuf = await crypto.subtle.wrapKey("raw", extractableMvk, newPinKek, "AES-KW");

  const updatedRecord: VaultKeyRecord = {
    ...record,
    pinWrappedMvk: toBase64(new Uint8Array(newPinWrappedBuf)),
    pinSalt: toBase64(newPinSalt),
    kdfIterations: KDF_ITERATIONS,
  };

  await api("/api/vault/key", { method: "PUT", body: JSON.stringify(updatedRecord) });

  const masterKey = await crypto.subtle.unwrapKey(
    "raw",
    newPinWrappedBuf,
    newPinKek,
    "AES-KW",
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return { masterKey, updatedRecord };
}

export async function encryptVaultMetadata(
  masterKey: CryptoKey,
  meta: DecryptedVaultMeta,
): Promise<{ encMeta: string; encMetaIv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(meta));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    masterKey,
    plain as BufferSource,
  );
  return {
    encMeta: toBase64(new Uint8Array(cipher)),
    encMetaIv: toBase64(iv),
  };
}

export async function decryptVaultMetadata(
  masterKey: CryptoKey,
  encMeta: string,
  encMetaIv: string,
): Promise<DecryptedVaultMeta | null> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(encMetaIv) as BufferSource },
      masterKey,
      fromBase64(encMeta) as BufferSource,
    );
    return JSON.parse(decoder.decode(plain)) as DecryptedVaultMeta;
  } catch {
    return null;
  }
}
