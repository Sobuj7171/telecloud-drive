const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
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
    { name: "PBKDF2", hash: "SHA-256", salt: base64ToBytes(salt), iterations: 120000 },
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
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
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
  return String(value || "").trim().replace(/[\u0000-\u001f]/g, "").slice(0, max);
}

async function ensureBootstrapAdmin(env) {
  if (!env.ADMIN_LOGIN_ID || !env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return;
  const existing = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
  if (existing) return;
  const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
  const passwordHash = await hashPassword(env.ADMIN_PASSWORD, salt);
  await env.DB.prepare(
    "INSERT INTO users (id, login_id, display_name, password_hash, password_salt, role) VALUES (?, ?, 'Administrator', ?, ?, 'admin')",
  ).bind(crypto.randomUUID(), env.ADMIN_LOGIN_ID, passwordHash, salt).run();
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
  await env.DB.prepare("INSERT INTO activities (id, user_id, action, detail) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), userId, action, cleanName(detail, 180)).run();
}

async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/health" && method === "GET") return reply(request, env, { ok: true, service: "telecloud" });

  if (path === "/api/auth/login" && method === "POST") {
    await ensureBootstrapAdmin(env);
    let body;
    try { body = await request.json(); } catch { return reply(request, env, { ok: false, error: "সঠিক JSON দিন" }, 400); }
    const loginId = cleanName(body.loginId, 64);
    const password = String(body.password || "");
    if (!LOGIN_ID.test(loginId) || password.length < 8 || password.length > 128) {
      return reply(request, env, { ok: false, error: "User ID বা পাসওয়ার্ড সঠিক নয়" }, 401);
    }
    const user = await env.DB.prepare("SELECT * FROM users WHERE login_id = ? COLLATE NOCASE").bind(loginId).first();
    const salt = user?.password_salt || bytesToBase64(new Uint8Array(16));
    const candidate = await hashPassword(password, salt);
    if (!user || !sameSecret(candidate, user.password_hash) || user.status !== "active") {
      return reply(request, env, { ok: false, error: "User ID বা পাসওয়ার্ড সঠিক নয়, অথবা access বন্ধ আছে" }, 401);
    }
    const token = bytesToBase64(crypto.getRandomValues(new Uint8Array(32))).replaceAll("+", "-").replaceAll("/", "_");
    const tokenHash = await sha256(token);
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= unixepoch()").run();
    await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, unixepoch() + 2592000)")
      .bind(tokenHash, user.id).run();
    await activity(env, user.id, "login", "ওয়েব সেশন শুরু");
    return reply(request, env, { ok: true, token, user: publicUser(user) });
  }

  const auth = await authenticate(request, env);
  if (!auth) return reply(request, env, { ok: false, error: "সেশন শেষ হয়েছে। আবার লগইন করুন।" }, 401);
  const { user, tokenHash } = auth;
  const userId = user.id;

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
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(password, salt);
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare(
        "INSERT INTO users (id, login_id, display_name, password_hash, password_salt, role) VALUES (?, ?, ?, ?, ?, 'customer')",
      ).bind(id, loginId, displayName, passwordHash, salt).run();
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
    await env.DB.prepare("UPDATE users SET status = ? WHERE id = ?").bind(body.status, body.id).run();
    if (body.status === "suspended") await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(body.id).run();
    await activity(env, userId, "customer_access", `${body.id}:${body.status}`);
    return reply(request, env, { ok: true });
  }

  if (path === "/api/drive" && method === "GET") {
    const folderId = url.searchParams.get("folderId") || null;
    const isVault = url.searchParams.get("vault") === "1" ? 1 : 0;
    const query = cleanName(url.searchParams.get("q"), 100);
    const all = url.searchParams.get("all") === "1";
    const folders = await env.DB.prepare("SELECT * FROM folders WHERE user_id = ? AND is_vault = ? ORDER BY created_at ASC")
      .bind(userId, isVault).all();
    let files;
    if (all) {
      files = await env.DB.prepare("SELECT * FROM files WHERE user_id = ? AND is_encrypted = ? ORDER BY created_at DESC LIMIT 1000")
        .bind(userId, isVault).all();
    } else if (query) {
      files = await env.DB.prepare("SELECT * FROM files WHERE user_id = ? AND is_encrypted = ? AND name LIKE ? ORDER BY created_at DESC LIMIT 300")
        .bind(userId, isVault, `%${query}%`).all();
    } else if (folderId) {
      files = await env.DB.prepare("SELECT * FROM files WHERE user_id = ? AND folder_id = ? AND is_encrypted = ? ORDER BY created_at DESC LIMIT 300")
        .bind(userId, folderId, isVault).all();
    } else {
      files = await env.DB.prepare("SELECT * FROM files WHERE user_id = ? AND folder_id IS NULL AND is_encrypted = ? ORDER BY created_at DESC LIMIT 300")
        .bind(userId, isVault).all();
    }
    return reply(request, env, { ok: true, folders: folders.results, files: files.results });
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
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM files WHERE folder_id = ? AND user_id = ?").bind(id, userId).first();
    if (Number(count?.count || 0) > 0) return reply(request, env, { ok: false, error: "ফোল্ডারের ফাইল আগে মুছুন" }, 409);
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

  if (path === "/api/files" && method === "DELETE") {
    const id = cleanName(url.searchParams.get("id"), 64);
    await env.DB.prepare("DELETE FROM files WHERE id = ? AND user_id = ?").bind(id, userId).run();
    await env.DB.prepare("DELETE FROM photo_albums WHERE file_id = ? AND user_id = ?").bind(id, userId).run();
    await activity(env, userId, "file_deleted", id);
    return reply(request, env, { ok: true });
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
    if (url.pathname.startsWith("/api/")) {
      try {
        if (request.method !== "GET" && request.method !== "HEAD") {
          const length = Number(request.headers.get("Content-Length") || 0);
          if (length > 32768) return reply(request, env, { ok: false, error: "Request অনেক বড়" }, 413);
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
