import { Api, TelegramClient } from "teleproto";
import { StringSession } from "teleproto/sessions";
import { api } from "./api";
import type { CloudFile } from "../types";

const SESSION_KEY = "telecloud_telegram_session_v2";
const API_ID_KEY = "telecloud_telegram_api_id";
const API_HASH_KEY = "telecloud_telegram_api_hash";

export interface TelegramBinding {
  apiId: string;
  apiHash: string;
  phone: string;
  phoneMasked: string;
  hasSession: boolean;
  session: string;
  telegramUserId: string;
}

export function getSavedSession() {
  return localStorage.getItem(SESSION_KEY) || "";
}

export interface TelegramIdentity {
  id: string;
  name: string;
  username?: string;
}

interface LoginCallbacks {
  onCodeRequired: () => void;
  onPasswordRequired: () => void;
}

let client: TelegramClient | null = null;
let codeResolver: ((code: string) => void) | null = null;
let passwordResolver: ((password: string) => void) | null = null;

export function telegramConfig() {
  return {
    apiId: Number(import.meta.env.VITE_TELEGRAM_API_ID || localStorage.getItem(API_ID_KEY) || 0),
    apiHash: String(import.meta.env.VITE_TELEGRAM_API_HASH || localStorage.getItem(API_HASH_KEY) || ""),
    hasSession: Boolean(localStorage.getItem(SESSION_KEY)),
  };
}

export function saveTelegramConfig(apiId: number, apiHash: string) {
  localStorage.setItem(API_ID_KEY, String(apiId));
  localStorage.setItem(API_HASH_KEY, apiHash);
}

export async function restoreTelegram(): Promise<TelegramIdentity | null> {
  const config = telegramConfig();
  const session = localStorage.getItem(SESSION_KEY);
  if (!session || !config.apiId || !config.apiHash) return null;
  try {
    client = new TelegramClient(new StringSession(session), config.apiId, config.apiHash, { connectionRetries: 4 });
    await client.connect();
    const me = await client.getMe();
    if (!me) throw new Error("Telegram session unavailable");
    return {
      id: String(me.id),
      name: [me.firstName, me.lastName].filter(Boolean).join(" ") || "Telegram User",
      username: me.username || undefined,
    };
  } catch {
    client = null;
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export async function beginTelegramLogin(
  apiId: number,
  apiHash: string,
  phone: string,
  callbacks: LoginCallbacks,
): Promise<TelegramIdentity> {
  if (!apiId || !apiHash) throw new Error("Telegram API ID ও API Hash দিন");
  await disconnectTelegram(false);
  saveTelegramConfig(apiId, apiHash);
  client = new TelegramClient(new StringSession(""), apiId, apiHash, { connectionRetries: 4 });
  await client.start({
    phoneNumber: async () => phone,
    phoneCode: async () => {
      callbacks.onCodeRequired();
      return new Promise<string>((resolve) => { codeResolver = resolve; });
    },
    password: async () => {
      callbacks.onPasswordRequired();
      return new Promise<string>((resolve) => { passwordResolver = resolve; });
    },
    onError: async (error) => { throw error; },
  });
  const me = await client.getMe();
  if (!me) throw new Error("Telegram লগইন সম্পন্ন হয়নি");
  localStorage.setItem(SESSION_KEY, client.session.save() as string);
  return {
    id: String(me.id),
    name: [me.firstName, me.lastName].filter(Boolean).join(" ") || "Telegram User",
    username: me.username || undefined,
  };
}

export function submitTelegramCode(code: string) {
  if (!codeResolver) throw new Error("আগে phone number দিয়ে code পাঠান");
  codeResolver(code);
  codeResolver = null;
}

export function submitTelegramPassword(password: string) {
  if (!passwordResolver) throw new Error("2FA password এখন প্রয়োজন নেই");
  passwordResolver(password);
  passwordResolver = null;
}

function requireClient() {
  if (!client || !client.connected) throw new Error("আগে Settings থেকে Telegram সংযোগ করুন");
  return client;
}

export async function uploadToSavedMessages(file: File, onProgress: (percent: number) => void, caption?: string) {
  const message = await requireClient().sendFile("me", {
    file,
    caption: caption ?? `TeleCloud • ${file.name}`,
    forceDocument: true,
    progressCallback: (value: number) => onProgress(Math.round(value <= 1 ? value * 100 : value)),
  });
  if (!message?.id) throw new Error("Telegram message ID পাওয়া যায়নি");
  return Number(message.id);
}

export async function downloadFromSavedMessages(file: CloudFile) {
  const messages = await requireClient().getMessages("me", { ids: [file.tg_message_id] });
  const message = messages?.[0];
  if (!message) throw new Error("Saved Messages-এ ফাইলটি পাওয়া যায়নি");
  const data = await message.downloadMedia();
  if (!data) throw new Error("Telegram থেকে ফাইল ডাউনলোড হয়নি");
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  if (typeof data === "string") return new TextEncoder().encode(data).buffer as ArrayBuffer;
  throw new Error("ফাইলের format সমর্থিত নয়");
}

export async function deleteFromSavedMessages(messageId: number) {
  await requireClient().deleteMessages("me", [messageId], { revoke: true });
}

export async function importSavedMessagesMetadata(limit = 100) {
  const messages = await requireClient().getMessages("me", { limit });
  return messages.filter((message) => message.media && message.message?.startsWith("TeleCloud • ")).map((message) => ({
    messageId: Number(message.id),
    name: message.message.replace("TeleCloud • ", ""),
  }));
}

export async function disconnectTelegram(clearSession = true) {
  if (client) {
    try { await client.disconnect(); } catch { /* already disconnected */ }
  }
  client = null;
  codeResolver = null;
  passwordResolver = null;
  if (clearSession) localStorage.removeItem(SESSION_KEY);
}

export function isTelegramConnected() {
  return Boolean(client?.connected);
}

export async function fetchTelegramBinding(): Promise<TelegramBinding | null> {
  try {
    const result = await api<{ ok: true; binding: TelegramBinding }>("/api/telegram/binding");
    return result.binding;
  } catch {
    return null;
  }
}

export async function saveTelegramSessionToServer(
  session: string,
  credentials?: { apiId: string; apiHash: string; phone: string },
) {
  await api("/api/telegram/session", { method: "PUT", body: JSON.stringify({ session, ...credentials }) });
}

export async function clearTelegramSessionOnServer() {
  await api("/api/telegram/session", { method: "DELETE" });
}

export async function connectWithSession(session: string, apiId: number | string, apiHash: string): Promise<TelegramIdentity | null> {
  if (!session || !apiId || !apiHash) return null;
  await disconnectTelegram(false);
  localStorage.setItem(SESSION_KEY, session);
  localStorage.setItem(API_ID_KEY, String(apiId));
  localStorage.setItem(API_HASH_KEY, apiHash);
  client = new TelegramClient(new StringSession(session), Number(apiId), apiHash, { connectionRetries: 4 });
  try {
    await client.connect();
    const me = await client.getMe();
    if (!me) throw new Error("Telegram session unavailable");
    return {
      id: String(me.id),
      name: [me.firstName, me.lastName].filter(Boolean).join(" ") || "Telegram User",
      username: me.username || undefined,
    };
  } catch {
    client = null;
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export async function restoreFromServer(): Promise<TelegramIdentity | null> {
  const binding = await fetchTelegramBinding();
  if (!binding?.hasSession) return null;
  const config = telegramConfig();
  return connectWithSession(binding.session, binding.apiId || config.apiId, binding.apiHash || config.apiHash);
}

export { Api };
