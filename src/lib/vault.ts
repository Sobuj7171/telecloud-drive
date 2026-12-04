const VERIFIER_KEY = "telecloud_vault_verifier";

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

async function digest(pin: string, salt: string) {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${pin}:telecloud-vault`));
  return encode(new Uint8Array(data));
}

export function hasVaultPin() {
  return Boolean(localStorage.getItem(VERIFIER_KEY));
}

export async function setupVaultPin(pin: string) {
  const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await digest(pin, salt);
  localStorage.setItem(VERIFIER_KEY, JSON.stringify({ salt, hash }));
}

export async function verifyVaultPin(pin: string) {
  try {
    const stored = JSON.parse(localStorage.getItem(VERIFIER_KEY) || "") as { salt: string; hash: string };
    return (await digest(pin, stored.salt)) === stored.hash;
  } catch { return false; }
}
