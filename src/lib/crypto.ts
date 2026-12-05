const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array) {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
}

function fromBase64(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

export async function deriveKey(secret: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 210000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export function randomBytes(length: number) {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function encryptWithKey(key: CryptoKey, data: ArrayBuffer) {
  const iv = randomBytes(12);
  const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return { bytes, iv: toBase64(iv) };
}

export async function decryptWithKey(key: CryptoKey, data: ArrayBuffer, ivValue: string) {
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivValue) as BufferSource }, key, data);
}

// E2E upload payload: neutral name so Telegram never sees the original filename.
export async function encryptFileWithKey(file: File, key: CryptoKey) {
  const result = await encryptWithKey(key, await file.arrayBuffer());
  return { file: new File([result.bytes], "telecloud.enc", { type: "application/octet-stream" }), iv: result.iv };
}

export async function encryptFile(file: File, pin: string) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(pin, salt);
  const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await file.arrayBuffer());
  return {
    file: new File([bytes], "telecloud.enc", { type: "application/octet-stream" }),
    iv: toBase64(iv),
    salt: toBase64(salt),
  };
}

export async function decryptBytes(data: ArrayBuffer, pin: string, ivValue: string, saltValue: string) {
  const key = await deriveKey(pin, fromBase64(saltValue));
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivValue) as BufferSource }, key, data);
}

export function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 1 && value / 1024 ** index < 10 ? 1 : 0)} ${units[index]}`;
}
