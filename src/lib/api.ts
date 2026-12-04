import type { User } from "../types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "telecloud_access_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token: string) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({ ok: false, error: "সার্ভারের উত্তর পড়া যায়নি" }));
  if (!response.ok || data.ok === false) {
    if (response.status === 401 && path !== "/api/auth/login") setToken("");
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data as T;
}

export async function currentUser() {
  return api<{ ok: true; user: User }>("/api/auth/me");
}
