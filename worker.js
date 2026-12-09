import { handlePublicShareRoutes, handleTelefyApiRoutes } from "./worker-telefy-addons.js";
﻿const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
const LOGIN_ID = /^[a-zA-Z0-9_.@-]{3,64}$/;

function bytesToBase64(bytes) {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64(new Uint8Array(digest));
}

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: base64ToBytes(salt), iterations: 100000 },
    key,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

function publicUser(user) {
  return {
    id: user.id,
    loginId: user.login_id,
    displayName: user.display_name,
    role: user.role,
    status: user.status,
    telegramUserId: user.telegram_user_id,
    createdAt: user.created_at,
  };
}

function cors(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = String(env.APP_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean);
  const headers = {
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,Range",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...cors(request, env) } });
}

function cleanName(value, max = 120) {
  return String(value || "").trim().split("").filter((char) => char.charCodeAt(0) > 31).join("").slice(0, max);
}

const TG_API_ID = /^\d{4,12}$/;
const TG_API_HASH = /^[a-fA-F0-9]{32}$/;
const TG_PHONE = /^\+\d{8,16}$/;

function validTgCredentials(apiId, apiHash, phone) {
  return TG_API_ID.test(apiId) && TG_API_HASH.test(apiHash) && TG_PHONE.test(phone);
}

function maskPhone(phone) {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  return `${phone.slice(0, Math.min(4, phone.length))}****${digits.slice(-3)}`;
}

// Telegram session strings grant full Telegram account access. When the optional
// TG_SESSION_KEY secret (base64, 32 bytes) is configured, sessions are encrypted
// with AES-256-GCM before they are stored in D1. Rows written before the key was
// configured remain readable, so enabling the key later is safe.
async function telegramSessionKey(env) {
  const raw = String(env.TG_SESSION_KEY || "").trim();
  if (!raw) return null;
  const bytes = base64ToBytes(raw);
  if (bytes.length !== 32) throw new Error("TG_SESSION_KEY অবশ্যই ৩২ বাইটের base64 হতে হবে");
  return crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptTelegramSession(env, session) {
  if (!session) return session;
  const key = await telegramSessionKey(env);
  if (!key) return session;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(session));
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(data))}`;
}

async function decryptTelegramSession(env, stored) {
  if (!stored || !stored.startsWith("v1:")) return stored || "";
  const key = await telegramSessionKey(env);
  if (!key) throw new Error("এনক্রিপ্ট করা সেশন পড়তে TG_SESSION_KEY secret প্রয়োজন");
  const parts = stored.split(":");
  if (parts.length !== 3) throw new Error("সংরক্ষিত সেশনের format সঠিক নয়");
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(parts[1]) },
    key,
    base64ToBytes(parts[2]),
  );
  return new TextDecoder().decode(data);
}

// Account-synced E2E key: the key is stored per user so a new device can
// unlock old files automatically. With TG_SESSION_KEY configured the secret is
// AES-256-GCM encrypted at rest; otherwise it is base64-obfuscated ("plain:").
// Note: server-side key sync means the Worker can technically read the key.
async function encodeE2eeSecret(env, secret) {
  const encrypted = await encryptTelegramSession(env, secret);
  if (encrypted.startsWith("v1:")) return encrypted;
  return `plain:${bytesToBase64(new TextEncoder().encode(secret))}`;
}

async function decodeE2eeSecret(env, stored) {
  if (!stored) return "";
  if (stored.startsWith("plain:")) return new TextDecoder().decode(base64ToBytes(stored.slice(6)));
  return decryptTelegramSession(env, stored);
}

async function e2eeDigest(secret, saltB64) {
  const salt = base64ToBytes(saltB64);
  const data = new Uint8Array(salt.length + new TextEncoder().encode(secret).length);
  data.set(salt, 0);
  data.set(new TextEncoder().encode(secret), salt.length);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return bytesToBase64(new Uint8Array(hash));
}

async function createSession(env, userId) {
  const token = bytesToBase64(crypto.getRandomValues(new Uint8Array(32))).replaceAll("+", "-").replaceAll("/", "_");
  const tokenHash = await sha256(token);
  try {
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= unixepoch()").run();
  } catch (error) {
    // Expired-session cleanup is maintenance and must not block a valid login.
    console.error("Expired session cleanup failed", error);
  }
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, unixepoch() + 2592000)")
    .bind(tokenHash, userId).run();
  return token;
}

const REQUIRED_TABLES = ["users", "sessions", "password_resets", "folders", "files", "albums", "photo_albums", "activities"];
const REQUIRED_USER_COLUMNS = ["tg_api_id", "tg_api_hash", "tg_phone", "tg_session", "e2ee_key", "e2ee_salt", "e2ee_verifier"];
const REQUIRED_FILE_COLUMNS = ["is_favorite", "deleted_at"];

async function databaseReadiness(env) {
  if (!env.DB) return { ready: false, missingTables: REQUIRED_TABLES, missingUserColumns: REQUIRED_USER_COLUMNS };
  const tableRows = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const tables = new Set((tableRows.results || []).map((row) => row.name));
  const missingTables = REQUIRED_TABLES.filter((name) => !tables.has(name));
  let missingUserColumns = [...REQUIRED_USER_COLUMNS];
  if (tables.has("users")) {
    const columnRows = await env.DB.prepare("PRAGMA table_info(users)").all();
    const columns = new Set((columnRows.results || []).map((row) => row.name));
    missingUserColumns = REQUIRED_USER_COLUMNS.filter((name) => !columns.has(name));
  }
  let missingFileColumns = [...REQUIRED_FILE_COLUMNS];
  if (tables.has("files")) {
    const columnRows = await env.DB.prepare("PRAGMA table_info(files)").all();
    const columns = new Set((columnRows.results || []).map((row) => row.name));
    missingFileColumns = REQUIRED_FILE_COLUMNS.filter((name) => !columns.has(name));
  }
  return {
    ready: missingTables.length === 0 && missingUserColumns.length === 0 && missingFileColumns.length === 0,
    missingTables, missingUserColumns, missingFileColumns,
  };
}

async function ensureBootstrapAdmin(env) {
  if (!env.ADMIN_LOGIN_ID || !env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return;
  const existing = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
  if (existing) return;
  const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
  const passwordHash = await hashPassword(env.ADMIN_PASSWORD, salt);
  try {
    await env.DB.prepare(
      "INSERT INTO users (id, login_id, display_name, password_hash, password_salt, role) VALUES (?, ?, 'Administrator', ?, ?, 'admin')",
    ).bind(crypto.randomUUID(), env.ADMIN_LOGIN_ID, passwordHash, salt).run();
  } catch (error) {
    // Two first requests may race to bootstrap the same admin. The existing row wins.
    if (String(error).includes("UNIQUE")) {
      console.warn("Admin bootstrap skipped because the login ID already exists");
      return;
    }
    throw error;
  }
}

async function authenticate(request, env) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || token.length < 32) return null;
  const tokenHash = await sha256(token);
  const user = await env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > unixepoch() AND u.status = 'active'`,
  ).bind(tokenHash).first();
  if (!user) return null;
  return { user, tokenHash };
}

async function activity(env, userId, action, detail = "") {
  try {
    await env.DB.prepare("INSERT INTO activities (id, user_id, action, detail) VALUES (?, ?, ?, ?)")
      .bind(crypto.randomUUID(), userId, action, cleanName(detail, 180)).run();
  } catch (error) {
    // Audit history is useful, but a logging failure must not turn a successful
    // login, registration or file operation into a generic HTTP 500 response.
    console.error("Activity log failed", action, error);
  }
}

async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/health" && method === "GET") {
    try {
      const database = await databaseReadiness(env);
      return reply(request, env, {
        ok: database.ready,
        service: "telecloud",
        database: database.ready ? "ready" : "setup_required",
        ...(database.ready ? {} : { missingTables: database.missingTables, missingUserColumns: database.missingUserColumns, missingFileColumns: database.missingFileColumns }),
      }, database.ready ? 200 : 503);
    } catch (error) {
      console.error("Database health check failed", error);
      return reply(request, env, { ok: false, service: "telecloud", database: "unavailable" }, 503);
    }
  }

  if (path === "/api/auth/login" && method === "POST") {
    let database;
    try {
      database = await databaseReadiness(env);
    } catch (error) {
      console.error("Login database check failed", error);
      return reply(request, env, { ok: false, code: "LOGIN_DATABASE_UNAVAILABLE", error: "D1 database সংযোগ পাওয়া যাচ্ছে না। Wrangler login, database_id ও DB binding পরীক্ষা করুন।" }, 503);
    }
    if (!database.ready) {
      return reply(request, env, {
        ok: false,
        code: "LOGIN_DATABASE_SETUP_REQUIRED",
        error: "Database setup অসম্পূর্ণ আছে। VS Code থেকে deploy-cloudflare.ps1 চালিয়ে database verify ও deploy করুন।",
      }, 503);
    }

    // Bootstrap is only an account-creation convenience. An existing valid user
    // must still be able to log in if optional admin bootstrap encounters an error.
    let bootstrapFailed = false;
    try {
      await ensureBootstrapAdmin(env);
    } catch (error) {
      bootstrapFailed = true;
      console.error("Admin bootstrap failed during login", error);
    }

    let body;
    try { body = await request.json(); } catch { return reply(request, env, { ok: false, error: "সঠিক JSON দিন" }, 400); }
    const loginId = cleanName(body.loginId, 64);
    const password = String(body.password || "");
    if (!LOGIN_ID.test(loginId) || password.length < 8 || password.length > 128) {
      return reply(request, env, { ok: false, error: "User ID বা পাসওয়ার্ড সঠিক নয়" }, 401);
    }

    let user;
    try {
      user = await env.DB.prepare("SELECT * FROM users WHERE login_id = ? COLLATE NOCASE").bind(loginId).first();
    } catch (error) {
      console.error("Login user lookup failed", error);
      return reply(request, env, {
        ok: false,
        code: "LOGIN_USER_LOOKUP_FAILED",
        error: "D1 users table পড়া যাচ্ছে না। deploy-cloudflare.ps1 চালিয়ে schema verify করুন এবং Wrangler tail-এর D1 error দেখুন।",
      }, 503);
    }

    const salt = user?.password_salt || bytesToBase64(new Uint8Array(16));
    let candidate = "";
    try {
      candidate = await hashPassword(password, salt);
    } catch (error) {
      // A manually edited or damaged salt must not become a generic HTTP 500.
      // The configured Cloudflare admin can still recover below with the secret.
      if (!user) throw error;
      console.error("Stored password data is invalid for user", user.id, error);
    }

    let authenticated = Boolean(user && candidate && sameSecret(candidate, user.password_hash) && user.status === "active");
    let recoveredAdmin = false;
    const configuredLoginId = cleanName(env.ADMIN_LOGIN_ID, 64);
    const configuredPassword = String(env.ADMIN_PASSWORD || "");
    const isConfiguredAdmin = Boolean(
      user
      && user.role === "admin"
      && user.status === "active"
      && loginId.toLowerCase() === configuredLoginId.toLowerCase()
      && configuredPassword.length >= 12,
    );

    // Cloudflare secrets are the recovery authority for the bootstrap admin.
    // This repairs an existing admin row after a secret rotation or damaged hash,
    // without changing any customer or non-matching admin account.
    if (!authenticated && isConfiguredAdmin && sameSecret(password, configuredPassword)) {
      try {
        const recoverySalt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
        const recoveryHash = await hashPassword(configuredPassword, recoverySalt);
        await env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ? AND role = 'admin'")
          .bind(recoveryHash, recoverySalt, user.id).run();
        try {
          await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id).run();
        } catch (error) {
          console.error("Old session cleanup failed during admin recovery", error);
        }
        authenticated = true;
        recoveredAdmin = true;
      } catch (error) {
        console.error("Admin password recovery failed", error);
        return reply(request, env, {
          ok: false,
          code: "ADMIN_PASSWORD_RECOVERY_FAILED",
          error: "Cloudflare admin secret দিয়ে password repair করা যায়নি। D1 users table ও Wrangler tail error পরীক্ষা করুন।",
        }, 503);
      }
    }

    if (!authenticated) {
      if (!user && bootstrapFailed && loginId.toLowerCase() === configuredLoginId.toLowerCase()) {
        return reply(request, env, {
          ok: false,
          code: "ADMIN_BOOTSTRAP_FAILED",
          error: "Admin account তৈরি করা যায়নি। D1 users table এবং Wrangler tail-এর Admin bootstrap error পরীক্ষা করুন।",
        }, 503);
      }
      return reply(request, env, { ok: false, error: "User ID বা পাসওয়ার্ড সঠিক নয়, অথবা access বন্ধ আছে" }, 401);
    }

    let token;
    try {
      token = await createSession(env, user.id);
    } catch (error) {
      console.error("Login session creation failed", error);
      return reply(request, env, {
        ok: false,
        code: "LOGIN_SESSION_CREATE_FAILED",
        error: "Login session সংরক্ষণ করা যাচ্ছে না। D1 sessions table ও deploy-cloudflare.ps1 পরীক্ষা করুন।",
      }, 503);
    }
    await activity(env, user.id, recoveredAdmin ? "admin_password_recovered" : "login", recoveredAdmin ? "Cloudflare secret দিয়ে admin password repair" : "ওয়েব সেশন শুরু");
    return reply(request, env, { ok: true, token, user: publicUser(user) });
  }

  if (path === "/api/auth/register" && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return reply(request, env, { ok: false, error: "সঠিক JSON দিন" }, 400); }
    const loginId = cleanName(body.loginId, 64);
    const displayName = cleanName(body.displayName || loginId, 80);
    const password = String(body.password || "");
    const tgApiId = cleanName(body.tgApiId, 16);
    const tgApiHash = cleanName(body.tgApiHash, 64);
    const tgPhone = cleanName(body.tgPhone, 24);
    const tgSession = String(body.tgSession || "");
    const telegramUserId = cleanName(body.telegramUserId, 32);
    if (!LOGIN_ID.test(loginId) || password.length < 12 || password.length > 128) {
      return reply(request, env, { ok: false, error: "User ID ৩–৬৪ অক্ষর এবং পাসওয়ার্ড কমপক্ষে ১২ অক্ষর দিন" }, 400);
    }
    if (!validTgCredentials(tgApiId, tgApiHash, tgPhone)) {
      return reply(request, env, { ok: false, error: "Telegram API ID, API Hash ও phone সঠিকভাবে দিন" }, 400);
    }
    if (tgSession.length < 16 || tgSession.length > 4096 || !/^\d{1,32}$/.test(telegramUserId)) {
      return reply(request, env, { ok: false, error: "Telegram OTP/2FA পূরণ করে সংযোগ সম্পন্ন করুন" }, 400);
    }
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(password, salt);
    const storedSession = await encryptTelegramSession(env, tgSession);
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare(
        `INSERT INTO users (id, login_id, display_name, password_hash, password_salt, role, tg_api_id, tg_api_hash, tg_phone, tg_session, telegram_user_id)
         VALUES (?, ?, ?, ?, ?, 'customer', ?, ?, ?, ?, ?)`,
      ).bind(id, loginId, displayName, passwordHash, salt, tgApiId, tgApiHash, tgPhone, storedSession, telegramUserId).run();
    } catch (error) {
      if (String(error).includes("UNIQUE")) return reply(request, env, { ok: false, error: "এই User ID আগেই আছে" }, 409);
      throw error;
    }
    const token = await createSession(env, id);
    await activity(env, id, "account_registered", loginId);
    const created = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
    return reply(request, env, { ok: true, token, user: publicUser(created) }, 201);
  }

  if (path === "/api/auth/forgot" && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return reply(request, env, { ok: false, error: "সঠিক JSON দিন" }, 400); }
    const loginId = cleanName(body.loginId, 64);
    const target = await env.DB.prepare("SELECT id, role, status FROM users WHERE login_id = ? COLLATE NOCASE").bind(loginId).first();
    if (target && target.role === "customer" && target.status === "active") {
      await env.DB.prepare("INSERT INTO password_resets (id, user_id) VALUES (?, ?)").bind(crypto.randomUUID(), target.id).run();
      await activity(env, target.id, "password_reset_requested", "");
    }
    return reply(request, env, { ok: true, message: "আপনার অনুরোধ Admin-এর কাছে পৌঁছেছে। Admin নতুন পাসওয়ার্ড দিলে সেটি দিয়ে লগইন করুন।" });
  }

  const auth = await authenticate(request, env);
  if (!auth) return reply(request, env, { ok: false, error: "সেশন শেষ হয়েছে। আবার লগইন করুন।" }, 401);
  const { user, tokenHash } = auth;
  const userId = user.id;
  const telefyRes = await handleTelefyApiRoutes(request, env, url, user, reply, cleanName, activity, cors(request, env));
  if (telefyRes) return telefyRes;

  if (path === "/api/auth/me" && method === "GET") return reply(request, env, { ok: true, user: publicUser(user) });
  if (path === "/api/auth/logout" && method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return reply(request, env, { ok: true });
  }

  if (path === "/api/auth/telegram" && method === "PATCH") {
    const body = await request.json();
    const telegramUserId = cleanName(body.telegramUserId, 32);
    if (!/^\d{1,32}$/.test(telegramUserId)) return reply(request, env, { ok: false, error: "Telegram user ID সঠিক নয়" }, 400);
    await env.DB.prepare("UPDATE users SET telegram_user_id = ? WHERE id = ?").bind(telegramUserId, userId).run();
    await activity(env, userId, "telegram_connected", `Telegram ${telegramUserId}`);
    return reply(request, env, { ok: true });
  }

  if (path === "/api/auth/change-password" && method === "POST") {
    const body = await request.json();
    const currentPassword = String(body.currentPassword || "");
    const newPassword = String(body.newPassword || "");
    const minLength = user.role === "admin" ? 12 : 8;
    if (newPassword.length < minLength || newPassword.length > 128) {
      return reply(request, env, { ok: false, error: `নতুন পাসওয়ার্ড ${minLength}–১২৮ অক্ষরের মধ্যে দিন` }, 400);
    }
    const currentHash = await hashPassword(currentPassword, user.password_salt);
    if (!sameSecret(currentHash, user.password_hash)) {
      return reply(request, env, { ok: false, error: "বর্তমান পাসওয়ার্ড সঠিক নয়" }, 403);
    }
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(newPassword, salt);
    await env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").bind(passwordHash, salt, userId).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(userId, tokenHash).run();
    await activity(env, userId, "password_changed", "");
    return reply(request, env, { ok: true });
  }

  if (path === "/api/e2ee" && method === "GET") {
    const row = await env.DB.prepare("SELECT e2ee_key, e2ee_salt, e2ee_verifier, e2ee_updated_at FROM users WHERE id = ?").bind(userId).first();
    if (!row?.e2ee_salt || !row?.e2ee_verifier) return reply(request, env, { ok: true, configured: false });
    const secret = await decodeE2eeSecret(env, row.e2ee_key || "");
    return reply(request, env, {
      ok: true, configured: true, salt: row.e2ee_salt, verifier: row.e2ee_verifier,
      secret, updatedAt: row.e2ee_updated_at || null,
    });
  }

  if (path === "/api/e2ee" && method === "PUT") {
    const body = await request.json();
    const secret = String(body.secret || "");
    const salt = cleanName(body.salt, 64);
    const verifier = cleanName(body.verifier, 128);
    if (secret.length < 8 || secret.length > 128 || !salt || !verifier) {
      return reply(request, env, { ok: false, error: "Encryption Key ৮–১২৮ অক্ষর এবং salt/verifier সঠিকভাবে দিন" }, 400);
    }
    const check = await e2eeDigest(secret, salt);
    if (check !== verifier) return reply(request, env, { ok: false, error: "Key verifier মিলছে না" }, 400);
    const existing = await env.DB.prepare("SELECT e2ee_salt, e2ee_verifier FROM users WHERE id = ?").bind(userId).first();
    if (existing?.e2ee_salt) {
      const currentSecret = String(body.currentSecret || "");
      const oldCheck = await e2eeDigest(currentSecret, existing.e2ee_salt);
      if (oldCheck !== existing.e2ee_verifier) {
        return reply(request, env, { ok: false, error: "বর্তমান Encryption Key সঠিক নয়" }, 403);
      }
    }
    const stored = await encodeE2eeSecret(env, secret);
    await env.DB.prepare("UPDATE users SET e2ee_key = ?, e2ee_salt = ?, e2ee_verifier = ?, e2ee_updated_at = unixepoch() WHERE id = ?")
      .bind(stored, salt, verifier, userId).run();
    await activity(env, userId, existing?.e2ee_salt ? "e2ee_key_changed" : "e2ee_key_created", "");
    return reply(request, env, { ok: true });
  }

  if (path === "/api/e2ee/forgot" && method === "POST") {
    const body = await request.json();
    const password = String(body.password || "");
    const passwordHash = await hashPassword(password, user.password_salt);
    if (!sameSecret(passwordHash, user.password_hash)) {
      return reply(request, env, { ok: false, error: "Account পাসওয়ার্ড সঠিক নয়" }, 403);
    }
    await env.DB.prepare("UPDATE users SET e2ee_key = NULL, e2ee_salt = NULL, e2ee_verifier = NULL, e2ee_updated_at = unixepoch() WHERE id = ?").bind(userId).run();
    await activity(env, userId, "e2ee_key_reset", "");
    return reply(request, env, { ok: true });
  }

  if (path === "/api/telegram/binding" && method === "GET") {
    const row = await env.DB.prepare("SELECT tg_api_id, tg_api_hash, tg_phone, tg_session, telegram_user_id FROM users WHERE id = ?").bind(userId).first();
    const storedSession = await decryptTelegramSession(env, row?.tg_session || "");
    return reply(request, env, { ok: true, binding: {
      apiId: row?.tg_api_id || "",
      apiHash: row?.tg_api_hash || "",
      phone: row?.tg_phone || "",
      phoneMasked: maskPhone(row?.tg_phone),
      hasSession: Boolean(storedSession),
      session: storedSession,
      telegramUserId: row?.telegram_user_id || "",
    } });
  }

  if (path === "/api/telegram/session" && method === "PUT") {
    const body = await request.json();
    const session = String(body.session || "");
    if (session.length < 16 || session.length > 4096) return reply(request, env, { ok: false, error: "সেশন সঠিক নয়" }, 400);
    const tgApiId = cleanName(body.apiId, 16);
    const tgApiHash = cleanName(body.apiHash, 64);
    const tgPhone = cleanName(body.phone, 24);
    const hasCredentials = Boolean(tgApiId || tgApiHash || tgPhone);
    if (hasCredentials && !validTgCredentials(tgApiId, tgApiHash, tgPhone)) {
      return reply(request, env, { ok: false, error: "Telegram API ID, API Hash ও phone সঠিকভাবে দিন" }, 400);
    }
    const storedSession = await encryptTelegramSession(env, session);
    if (hasCredentials) {
      await env.DB.prepare("UPDATE users SET tg_session = ?, tg_api_id = ?, tg_api_hash = ?, tg_phone = ? WHERE id = ?")
        .bind(storedSession, tgApiId, tgApiHash, tgPhone, userId).run();
    } else {
      await env.DB.prepare("UPDATE users SET tg_session = ? WHERE id = ?").bind(storedSession, userId).run();
    }
    await activity(env, userId, "telegram_connected", "সেশন সংরক্ষণ");
    return reply(request, env, { ok: true });
  }

  if (path === "/api/telegram/session" && method === "DELETE") {
    await env.DB.prepare("UPDATE users SET tg_session = NULL WHERE id = ?").bind(userId).run();
    await activity(env, userId, "telegram_disconnected", "");
    return reply(request, env, { ok: true });
  }

  if (path === "/api/admin/users" && method === "GET") {
    if (user.role !== "admin") return reply(request, env, { ok: false, error: "Admin access প্রয়োজন" }, 403);
    const result = await env.DB.prepare("SELECT * FROM users ORDER BY created_at DESC").all();
    return reply(request, env, { ok: true, users: result.results.map(publicUser) });
  }

  if (path === "/api/admin/users" && method === "POST") {
    if (user.role !== "admin") return reply(request, env, { ok: false, error: "Admin access প্রয়োজন" }, 403);
    const body = await request.json();
    const loginId = cleanName(body.loginId, 64);
    const displayName = cleanName(body.displayName || loginId, 80);
    const password = String(body.password || "");
    if (!LOGIN_ID.test(loginId) || password.length < 12 || password.length > 128) {
      return reply(request, env, { ok: false, error: "User ID ৩–৬৪ অক্ষর এবং পাসওয়ার্ড কমপক্ষে ১২ অক্ষর দিন" }, 400);
    }
    const tgApiId = cleanName(body.tgApiId, 16);
    const tgApiHash = cleanName(body.tgApiHash, 64);
    const tgPhone = cleanName(body.tgPhone, 24);
    const hasTg = Boolean(tgApiId || tgApiHash || tgPhone);
    if (hasTg && !validTgCredentials(tgApiId, tgApiHash, tgPhone)) {
      return reply(request, env, { ok: false, error: "Telegram API ID, API Hash ও phone সঠিকভাবে দিন (তিনটিই লাগবে)" }, 400);
    }
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(password, salt);
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare(
        "INSERT INTO users (id, login_id, display_name, password_hash, password_salt, role, tg_api_id, tg_api_hash, tg_phone) VALUES (?, ?, ?, ?, ?, 'customer', ?, ?, ?)",
      ).bind(id, loginId, displayName, passwordHash, salt, hasTg ? tgApiId : null, hasTg ? tgApiHash : null, hasTg ? tgPhone : null).run();
    } catch (error) {
      if (String(error).includes("UNIQUE")) return reply(request, env, { ok: false, error: "এই User ID আগেই আছে" }, 409);
      throw error;
    }
    await activity(env, userId, "customer_created", loginId);
    const created = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
    return reply(request, env, { ok: true, user: publicUser(created) }, 201);
  }

  if (path === "/api/admin/users" && method === "PATCH") {
    if (user.role !== "admin") return reply(request, env, { ok: false, error: "Admin access প্রয়োজন" }, 403);
    const body = await request.json();
    if (body.id === userId) return reply(request, env, { ok: false, error: "নিজের access বন্ধ করা যাবে না" }, 400);
    if (!["active", "suspended"].includes(body.status)) return reply(request, env, { ok: false, error: "Status সঠিক নয়" }, 400);
    const target = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?").bind(body.id).first();
    if (!target) return reply(request, env, { ok: false, error: "Customer পাওয়া যায়নি" }, 404);
    if (target.role !== "customer") return reply(request, env, { ok: false, error: "শুধু customer access বদলানো যাবে" }, 403);
    await env.DB.prepare("UPDATE users SET status = ? WHERE id = ?").bind(body.status, target.id).run();
    if (body.status === "suspended") await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(target.id).run();
    await activity(env, userId, "customer_access", `${body.id}:${body.status}`);
    return reply(request, env, { ok: true });
  }

  if (path === "/api/admin/users/reset-password" && method === "POST") {
    if (user.role !== "admin") return reply(request, env, { ok: false, error: "Admin access প্রয়োজন" }, 403);
    const body = await request.json();
    const targetId = cleanName(body.id, 64);
    const password = String(body.password || "");
    const target = await env.DB.prepare("SELECT id, role, login_id FROM users WHERE id = ?").bind(targetId).first();
    if (!target || target.role !== "customer") return reply(request, env, { ok: false, error: "Customer পাওয়া যায়নি" }, 404);
    if (password.length < 8 || password.length > 128) return reply(request, env, { ok: false, error: "পাসওয়ার্ড ৮–১২৮ অক্ষরের মধ্যে দিন" }, 400);
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(password, salt);
    await env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").bind(passwordHash, salt, targetId).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(targetId).run();
    await env.DB.prepare("UPDATE password_resets SET status = 'resolved' WHERE user_id = ? AND status = 'pending'").bind(targetId).run();
    await activity(env, userId, "customer_password_reset", target.login_id);
    return reply(request, env, { ok: true });
  }

  if (path === "/api/admin/password-resets" && method === "GET") {
    if (user.role !== "admin") return reply(request, env, { ok: false, error: "Admin access প্রয়োজন" }, 403);
    const result = await env.DB.prepare(
      "SELECT pr.id, pr.status, pr.created_at, u.id AS user_id, u.login_id, u.display_name FROM password_resets pr JOIN users u ON u.id = pr.user_id ORDER BY pr.created_at DESC LIMIT 50",
    ).all();
    return reply(request, env, { ok: true, requests: result.results });
  }

  if (path === "/api/drive" && method === "GET") {
    const folderId = url.searchParams.get("folderId") || null;
    const isVault = url.searchParams.get("vault") === "1" ? 1 : 0;
    const query = cleanName(url.searchParams.get("q"), 100);
    const all = url.searchParams.get("all") === "1";
    const trash = url.searchParams.get("trash") === "1";
    const favorites = url.searchParams.get("favorites") === "1";
    const folders = await env.DB.prepare("SELECT * FROM folders WHERE user_id = ? AND is_vault = ? ORDER BY created_at ASC")
      .bind(userId, isVault).all();
    const visibility = trash ? "deleted_at IS NOT NULL" : "deleted_at IS NULL";
    const favoriteFilter = favorites ? "AND is_favorite = 1" : "";
    let files;
    if (all || favorites || trash) {
      files = await env.DB.prepare(`SELECT * FROM files WHERE user_id = ? AND is_encrypted = ? AND ${visibility} ${favoriteFilter} ORDER BY created_at DESC LIMIT 1000`)
        .bind(userId, isVault).all();
    } else if (query) {
      files = await env.DB.prepare(`SELECT * FROM files WHERE user_id = ? AND is_encrypted = ? AND ${visibility} AND name LIKE ? ORDER BY created_at DESC LIMIT 300`)
        .bind(userId, isVault, `%${query}%`).all();
    } else if (folderId) {
      files = await env.DB.prepare(`SELECT * FROM files WHERE user_id = ? AND folder_id = ? AND is_encrypted = ? AND ${visibility} ORDER BY created_at DESC LIMIT 300`)
        .bind(userId, folderId, isVault).all();
    } else {
      files = await env.DB.prepare(`SELECT * FROM files WHERE user_id = ? AND folder_id IS NULL AND is_encrypted = ? AND ${visibility} ORDER BY created_at DESC LIMIT 300`)
        .bind(userId, isVault).all();
    }
    return reply(request, env, { ok: true, folders: folders.results, files: files.results });
  }

  if (path === "/api/stats" && method === "GET") {
    const active = await env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes FROM files WHERE user_id = ? AND deleted_at IS NULL").bind(userId).first();
    const favorite = await env.DB.prepare("SELECT COUNT(*) AS count FROM files WHERE user_id = ? AND is_favorite = 1 AND deleted_at IS NULL").bind(userId).first();
    const trashed = await env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes FROM files WHERE user_id = ? AND deleted_at IS NOT NULL").bind(userId).first();
    return reply(request, env, { ok: true, stats: {
      files: Number(active?.count || 0),
      bytes: Number(active?.bytes || 0),
      favorites: Number(favorite?.count || 0),
      trash: Number(trashed?.count || 0),
      trashBytes: Number(trashed?.bytes || 0),
    } });
  }

  if (path === "/api/folders" && method === "POST") {
    const body = await request.json();
    const name = cleanName(body.name, 80);
    if (!name) return reply(request, env, { ok: false, error: "Folder name দিন" }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO folders (id, user_id, name, color, is_vault) VALUES (?, ?, ?, ?, ?)")
      .bind(id, userId, name, body.color || "#00d9a3", body.isVault ? 1 : 0).run();
    await activity(env, userId, "folder_created", name);
    return reply(request, env, { ok: true, id }, 201);
  }

  if (path === "/api/folders" && method === "DELETE") {
    const id = cleanName(url.searchParams.get("id"), 64);
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM files WHERE folder_id = ? AND user_id = ? AND deleted_at IS NULL").bind(id, userId).first();
    if (Number(count?.count || 0) > 0) return reply(request, env, { ok: false, error: "ফোল্ডারের ফাইল আগে মুছুন" }, 409);
    await env.DB.prepare("UPDATE files SET folder_id = NULL WHERE folder_id = ? AND user_id = ? AND deleted_at IS NOT NULL").bind(id, userId).run();
    await env.DB.prepare("DELETE FROM folders WHERE id = ? AND user_id = ?").bind(id, userId).run();
    await activity(env, userId, "folder_deleted", id);
    return reply(request, env, { ok: true });
  }

  if (path === "/api/files" && method === "POST") {
    const body = await request.json();
    const name = cleanName(body.name, 180);
    const messageId = Number(body.tgMessageId);
    if (!name || !Number.isSafeInteger(messageId) || messageId <= 0) return reply(request, env, { ok: false, error: "File metadata সঠিক নয়" }, 400);
    const folderId = body.folderId ? cleanName(body.folderId, 64) : null;
    if (folderId) {
      const folder = await env.DB.prepare("SELECT id FROM folders WHERE id = ? AND user_id = ?").bind(folderId, userId).first();
      if (!folder) return reply(request, env, { ok: false, error: "নিজের ফোল্ডার নির্বাচন করুন" }, 404);
    }
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO files (id, user_id, folder_id, name, mime_type, size_bytes, tg_peer, tg_message_id, is_encrypted, enc_iv, enc_salt)
       VALUES (?, ?, ?, ?, ?, ?, 'me', ?, ?, ?, ?)`,
    ).bind(id, userId, folderId, name, cleanName(body.mimeType, 120) || "application/octet-stream",
      Math.max(0, Number(body.sizeBytes || 0)), messageId, body.isEncrypted ? 1 : 0,
      cleanName(body.encIv, 64) || null, cleanName(body.encSalt, 64) || null).run();
    await activity(env, userId, "file_backed_up", name);
    const file = await env.DB.prepare("SELECT * FROM files WHERE id = ?").bind(id).first();
    return reply(request, env, { ok: true, file }, 201);
  }

  if (path === "/api/files" && method === "PATCH") {
    const body = await request.json();
    const id = cleanName(body.id, 64);
    const file = await env.DB.prepare("SELECT * FROM files WHERE id = ? AND user_id = ?").bind(id, userId).first();
    if (!file) return reply(request, env, { ok: false, error: "ফাইল পাওয়া যায়নি" }, 404);
    if (body.name !== undefined) {
      const name = cleanName(body.name, 180);
      if (!name) return reply(request, env, { ok: false, error: "ফাইলের নাম দিন" }, 400);
      await env.DB.prepare("UPDATE files SET name = ? WHERE id = ? AND user_id = ?").bind(name, id, userId).run();
      await activity(env, userId, "file_renamed", name);
    }
    if (body.folderId !== undefined) {
      const folderId = body.folderId ? cleanName(body.folderId, 64) : null;
      if (folderId) {
        const folder = await env.DB.prepare("SELECT id FROM folders WHERE id = ? AND user_id = ?").bind(folderId, userId).first();
        if (!folder) return reply(request, env, { ok: false, error: "নিজের ফোল্ডার নির্বাচন করুন" }, 404);
      }
      await env.DB.prepare("UPDATE files SET folder_id = ? WHERE id = ? AND user_id = ?").bind(folderId, id, userId).run();
      await activity(env, userId, "file_moved", file.name);
    }
    if (body.favorite !== undefined) {
      const favorite = body.favorite ? 1 : 0;
      await env.DB.prepare("UPDATE files SET is_favorite = ? WHERE id = ? AND user_id = ?").bind(favorite, id, userId).run();
      await activity(env, userId, favorite ? "file_favorited" : "file_unfavorited", file.name);
    }
    if (body.restore) {
      await env.DB.prepare("UPDATE files SET deleted_at = NULL WHERE id = ? AND user_id = ?").bind(id, userId).run();
      await activity(env, userId, "file_restored", file.name);
    }
    const updated = await env.DB.prepare("SELECT * FROM files WHERE id = ?").bind(id).first();
    return reply(request, env, { ok: true, file: updated });
  }

  if (path === "/api/files" && method === "DELETE") {
    const id = cleanName(url.searchParams.get("id"), 64);
    const permanent = url.searchParams.get("permanent") === "1";
    const file = await env.DB.prepare("SELECT id, name FROM files WHERE id = ? AND user_id = ?").bind(id, userId).first();
    if (!file) return reply(request, env, { ok: false, error: "ফাইল পাওয়া যায়নি" }, 404);
    if (permanent) {
      await env.DB.prepare("DELETE FROM files WHERE id = ? AND user_id = ?").bind(id, userId).run();
      await env.DB.prepare("DELETE FROM photo_albums WHERE file_id = ? AND user_id = ?").bind(id, userId).run();
      await activity(env, userId, "file_deleted", file.name);
    } else {
      await env.DB.prepare("UPDATE files SET deleted_at = unixepoch() WHERE id = ? AND user_id = ?").bind(id, userId).run();
      await activity(env, userId, "file_trashed", file.name);
    }
    return reply(request, env, { ok: true, permanent });
  }

  if (path === "/api/albums" && method === "GET") {
    const albumId = cleanName(url.searchParams.get("albumId"), 64);
    const albums = await env.DB.prepare("SELECT * FROM albums WHERE user_id = ? ORDER BY created_at DESC").bind(userId).all();
    let photos = [];
    if (albumId) {
      const result = await env.DB.prepare(
        `SELECT f.* FROM files f JOIN photo_albums pa ON f.id = pa.file_id
         WHERE pa.album_id = ? AND pa.user_id = ? ORDER BY f.created_at DESC`,
      ).bind(albumId, userId).all();
      photos = result.results;
    }
    return reply(request, env, { ok: true, albums: albums.results, photos });
  }

  if (path === "/api/albums" && method === "POST") {
    const body = await request.json();
    const name = cleanName(body.name, 80);
    if (!name) return reply(request, env, { ok: false, error: "Album name দিন" }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO albums (id, user_id, name, cover_file_id) VALUES (?, ?, ?, ?)")
      .bind(id, userId, name, body.coverFileId || null).run();
    await activity(env, userId, "album_created", name);
    return reply(request, env, { ok: true, id }, 201);
  }

  if (path === "/api/albums" && method === "DELETE") {
    const id = cleanName(url.searchParams.get("id"), 64);
    await env.DB.prepare("DELETE FROM albums WHERE id = ? AND user_id = ?").bind(id, userId).run();
    await env.DB.prepare("DELETE FROM photo_albums WHERE album_id = ? AND user_id = ?").bind(id, userId).run();
    await activity(env, userId, "album_deleted", id);
    return reply(request, env, { ok: true });
  }

  if (path === "/api/albums/add-photo" && method === "POST") {
    const body = await request.json();
    const owned = await env.DB.prepare("SELECT id FROM files WHERE id = ? AND user_id = ?").bind(body.fileId, userId).first();
    const album = await env.DB.prepare("SELECT id FROM albums WHERE id = ? AND user_id = ?").bind(body.albumId, userId).first();
    if (!owned || !album) return reply(request, env, { ok: false, error: "File বা album পাওয়া যায়নি" }, 404);
    await env.DB.prepare("INSERT OR IGNORE INTO photo_albums (album_id, file_id, user_id) VALUES (?, ?, ?)")
      .bind(body.albumId, body.fileId, userId).run();
    return reply(request, env, { ok: true });
  }

  if (path === "/api/activity" && method === "GET") {
    const result = await env.DB.prepare("SELECT * FROM activities WHERE user_id = ? ORDER BY created_at DESC LIMIT 80").bind(userId).all();
    return reply(request, env, { ok: true, activities: result.results });
  }

  return reply(request, env, { ok: false, error: "Endpoint পাওয়া যায়নি" }, 404);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request, env) });
    const url = new URL(request.url);
    if (url.pathname.startsWith("/s/")) {
      const shareRes = await handlePublicShareRoutes(request, env, url, cors(request, env));
      if (shareRes) return shareRes;
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        if (request.method !== "GET" && request.method !== "HEAD") {
          const length = Number(request.headers.get("Content-Length") || 0);
          if (length > 262144) return reply(request, env, { ok: false, error: "Request অনেক বড়" }, 413);
        }
        return await api(request, env);
      } catch (error) {
        console.error("API error", url.pathname, error);
        return reply(request, env, { ok: false, error: "সার্ভারে সমস্যা হয়েছে। পরে আবার চেষ্টা করুন।" }, 500);
      }
    }
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https: wss:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    return new Response(response.body, { status: response.status, headers });
  },
};

// === TeleCloud v3 Spaces, Cinema Progress & Vault API ===
async function handleV3Routes(request, env, url, user) {

  // Phase 4: Telegram Bot Direct Upload Webhook
  if (url.pathname === "/api/telegram/webhook" && request.method === "POST") {
    try {
      const update = await request.json();
      const msg = update.message || update.channel_post;
      if (msg) {
        const doc = msg.document || msg.video || msg.audio || (Array.isArray(msg.photo) ? msg.photo[msg.photo.length - 1] : null);
        if (doc && doc.file_id) {
          await env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS telegram_inbox (id TEXT PRIMARY KEY, chat_id TEXT, file_id TEXT NOT NULL, file_name TEXT, mime_type TEXT, size_bytes INTEGER, created_at INTEGER NOT NULL)"
          ).run();
          const fileName = doc.file_name || (msg.video ? `video_${Date.now()}.mp4` : msg.photo ? `photo_${Date.now()}.jpg` : `file_${Date.now()}`);
          const mimeType = doc.mime_type || (msg.video ? "video/mp4" : msg.photo ? "image/jpeg" : "application/octet-stream");
          await env.DB.prepare(
            "INSERT INTO telegram_inbox (id, chat_id, file_id, file_name, mime_type, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
          ).bind(
            crypto.randomUUID(),
            String(msg.chat?.id || ""),
            doc.file_id,
            fileName,
            mimeType,
            Number(doc.file_size || 0),
            Date.now()
          ).run();
        }
      }
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: String(err) }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
  }


  // Phase 2: Shareable links with expiry & optional password
  if (url.pathname === "/api/shares" && request.method === "POST" && user) {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS file_shares (token TEXT PRIMARY KEY, file_id TEXT NOT NULL, user_id TEXT NOT NULL, password TEXT, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)"
    ).run();
    const body = await request.json();
    const token = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const hours = Math.max(1, Math.min(720, Number(body.expiresHours) || 24));
    const expiresAt = Date.now() + hours * 3600 * 1000;
    await env.DB.prepare(
      "INSERT INTO file_shares (token, file_id, user_id, password, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(token, body.fileId, user.id, body.password || null, expiresAt, Date.now()).run();
    return new Response(JSON.stringify({ token, url: url.origin + "/api/shares/" + token, expiresAt }), {
      headers: { "Content-Type": "application/json" },
    });
  }
  if (url.pathname.startsWith("/api/shares/") && request.method === "GET") {
    const token = url.pathname.split("/").pop();
    const row = await env.DB.prepare("SELECT * FROM file_shares WHERE token = ?").bind(token).first();
    if (!row || Date.now() > Number(row.expires_at)) {
      return new Response("লিংকটির মেয়াদ শেষ অথবা পাওয়া যায়নি।", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    const providedPass = url.searchParams.get("p") || "";
    if (row.password && row.password !== providedPass) {
      const html = `<!doctype html><html><body style="font-family:sans-serif;background:#0f172a;color:#fff;display:flex;height:100vh;align-items:center;justify-content:center;margin:0"><form method="GET" style="background:#1e293b;padding:24px;border-radius:12px;width:300px"><h3 style="margin-top:0">পাসওয়ার্ড দিন</h3><input name="p" type="password" placeholder="পাসওয়ার্ড" required style="width:100%;padding:8px;border-radius:6px;border:1px solid #334155;background:#0f172a;color:#fff;box-sizing:border-box;margin-bottom:12px"/><button type="submit" style="width:100%;padding:9px;background:#2563eb;color:#fff;border:none;border-radius:6px;cursor:pointer">খুলুন</button></form></body></html>`;
      return new Response(html, { status: 401, headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return Response.redirect(url.origin + "/api/files/" + row.file_id + "/download?inline=1", 302);
  }

  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Ensure tables exist safely
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS user_spaces (user_id TEXT NOT NULL, space_key TEXT NOT NULL, tg_channel_id TEXT NOT NULL DEFAULT '', e2ee_required INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, space_key))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS vault_settings (user_id TEXT PRIMARY KEY, pin_hash TEXT NOT NULL, auto_lock_sec INTEGER NOT NULL DEFAULT 60, updated_at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS secret_notes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, cipher_blob TEXT NOT NULL, iv TEXT NOT NULL, updated_at INTEGER NOT NULL)")
  ]);

  // 1. Get / Save Telegram channel mapping per space (photos | cinema | vault)
  if (path === "/api/spaces" && method === "GET") {
    const rows = await env.DB.prepare("SELECT space_key, tg_channel_id, e2ee_required FROM user_spaces WHERE user_id = ?").bind(user.id).all();
    return Response.json({ spaces: rows.results || [] });
  }

  if (path === "/api/spaces" && method === "PUT") {
    const body = await request.json();
    const spaceKey = String(body.space_key || "").trim();
    if (!["photos", "cinema", "vault", "drive"].includes(spaceKey)) {
      return Response.json({ error: "Invalid space_key" }, { status: 400 });
    }
    const tgChannelId = String(body.tg_channel_id || "").trim();
    const e2eeRequired = body.e2ee_required ? 1 : 0;
    const now = Date.now();
    await env.DB.prepare(
      "INSERT INTO user_spaces (user_id, space_key, tg_channel_id, e2ee_required, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, space_key) DO UPDATE SET tg_channel_id = excluded.tg_channel_id, e2ee_required = excluded.e2ee_required, updated_at = excluded.updated_at"
    ).bind(user.id, spaceKey, tgChannelId, e2eeRequired, now).run();
    return Response.json({ ok: true, space_key: spaceKey, tg_channel_id: tgChannelId, e2ee_required: e2eeRequired });
  }

  // 2. Save Netflix-style watch progress (Continue Watching)
  if (path === "/api/watch-progress" && method === "POST") {
    const body = await request.json();
    const fileId = String(body.file_id || "");
    const watchedSec = Math.max(0, Number(body.watched_sec || 0));
    const durationSec = Math.max(0, Number(body.duration_sec || 0));
    if (!fileId) return Response.json({ error: "file_id required" }, { status: 400 });
    await env.DB.prepare(
      "UPDATE files SET watched_sec = ?, duration_sec = CASE WHEN ? > 0 THEN ? ELSE duration_sec END WHERE id = ? AND user_id = ?"
    ).bind(watchedSec, durationSec, durationSec, fileId, user.id).run();
    return Response.json({ ok: true, file_id: fileId, watched_sec: watchedSec });
  }

  // 3. Vault PIN setup & verify
  if (path === "/api/vault/status" && method === "GET") {
    const row = await env.DB.prepare("SELECT auto_lock_sec, updated_at FROM vault_settings WHERE user_id = ?").bind(user.id).first();
    return Response.json({ configured: Boolean(row), auto_lock_sec: row?.auto_lock_sec ?? 60 });
  }

  if (path === "/api/vault/pin" && method === "POST") {
    const body = await request.json();
    const pinHash = String(body.pin_hash || "").trim();
    const autoLockSec = Math.max(15, Math.min(3600, Number(body.auto_lock_sec || 60)));
    if (pinHash.length < 16) return Response.json({ error: "Valid pin_hash required" }, { status: 400 });
    await env.DB.prepare(
      "INSERT INTO vault_settings (user_id, pin_hash, auto_lock_sec, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET pin_hash = excluded.pin_hash, auto_lock_sec = excluded.auto_lock_sec, updated_at = excluded.updated_at"
    ).bind(user.id, pinHash, autoLockSec, Date.now()).run();
    return Response.json({ ok: true, auto_lock_sec: autoLockSec });
  }

  if (path === "/api/vault/verify" && method === "POST") {
    const body = await request.json();
    const pinHash = String(body.pin_hash || "").trim();
    const row = await env.DB.prepare("SELECT pin_hash, auto_lock_sec FROM vault_settings WHERE user_id = ?").bind(user.id).first();
    if (!row) return Response.json({ ok: true, unlocked: true, configured: false });
    const match = row.pin_hash === pinHash;
    return Response.json({ ok: match, unlocked: match, auto_lock_sec: row.auto_lock_sec }, { status: match ? 200 : 401 });
  }

  // 4. Secret Vault Notes
  if (path === "/api/notes" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id, title, cipher_blob, iv, updated_at FROM secret_notes WHERE user_id = ? ORDER BY updated_at DESC").bind(user.id).all();
    return Response.json({ notes: rows.results || [] });
  }

  if (path === "/api/notes" && method === "POST") {
    const body = await request.json();
    const id = String(body.id || crypto.randomUUID());
    const title = String(body.title || "Untitled Note").slice(0, 120);
    const cipherBlob = String(body.cipher_blob || "");
    const iv = String(body.iv || "");
    if (!cipherBlob || !iv) return Response.json({ error: "cipher_blob and iv required" }, { status: 400 });
    await env.DB.prepare(
      "INSERT INTO secret_notes (id, user_id, title, cipher_blob, iv, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, cipher_blob = excluded.cipher_blob, iv = excluded.iv, updated_at = excluded.updated_at"
    ).bind(id, user.id, title, cipherBlob, iv, Date.now()).run();
    return Response.json({ ok: true, id });
  }

  if (path.startsWith("/api/notes/") && method === "DELETE") {
    const noteId = decodeURIComponent(path.replace("/api/notes/", ""));
    await env.DB.prepare("DELETE FROM secret_notes WHERE id = ? AND user_id = ?").bind(noteId, user.id).run();
    return Response.json({ ok: true, deleted: noteId });
  }

  return null;
}
