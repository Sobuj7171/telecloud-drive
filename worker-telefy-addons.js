const FILE_PATH_CACHE = new Map();
const FILE_PATH_TTL_MS = 45 * 60 * 1000;

function bytesToBase64(bytes) {
  let out = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    out += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(out);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashSharePassword(password, saltB64) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: base64ToBytes(saltB64), iterations: 100000 },
    key,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

function sanitizeFilenameHeader(name) {
  const fallback = String(name || "download.bin").replace(/[\r\n"\\]/g, "_").slice(0, 180);
  const encoded = encodeURIComponent(fallback);
  return `filename="${fallback.replace(/[^\x20-\x7E]/g, "_")}"; filename*=UTF-8''${encoded}`;
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function parseRangeHeader(rangeHeader, totalSize) {
  if (!Number.isFinite(totalSize) || totalSize <= 0) return null;
  if (!rangeHeader || !rangeHeader.toLowerCase().startsWith("bytes=")) {
    return { start: 0, end: totalSize - 1, isPartial: false };
  }
  const firstSpec = rangeHeader.slice(6).split(",")[0].trim();
  const dashIdx = firstSpec.indexOf("-");
  if (dashIdx === -1) return null;

  const startStr = firstSpec.slice(0, dashIdx).trim();
  const endStr = firstSpec.slice(dashIdx + 1).trim();
  if (!startStr && !endStr) return null;

  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, totalSize - suffix), end: totalSize - 1, isPartial: true };
  }

  const start = Number(startStr);
  if (!Number.isInteger(start) || start < 0 || start >= totalSize) return null;
  if (!endStr) return { start, end: totalSize - 1, isPartial: true };

  const parsedEnd = Number(endStr);
  if (!Number.isInteger(parsedEnd) || parsedEnd < start) return null;
  return { start, end: Math.min(parsedEnd, totalSize - 1), isPartial: true };
}

export function mapRangeToChunks(chunks, reqStart, reqEnd) {
  const slices = [];
  let cursor = 0;
  for (const ch of chunks) {
    const chSize = Number(ch.size_bytes);
    const chStart = cursor;
    const chEnd = cursor + chSize - 1;
    if (chEnd >= reqStart && chStart <= reqEnd) {
      const localStart = Math.max(0, reqStart - chStart);
      const localEnd = Math.min(chSize - 1, reqEnd - chStart);
      slices.push({
        chunkIndex: ch.chunk_index,
        tgBotFileId: ch.tg_bot_file_id,
        localStart,
        localEnd,
        length: localEnd - localStart + 1,
      });
    }
    cursor += chSize;
    if (cursor > reqEnd) break;
  }
  return slices;
}

async function resolveTelegramFilePath(env, tgBotFileId, forceRefresh = false) {
  const token = String(env.TG_BOT_TOKEN || "").trim();
  if (!token) throw new Error("TG_BOT_TOKEN secret কনফিগার করা নেই");

  if (!forceRefresh) {
    const cached = FILE_PATH_CACHE.get(tgBotFileId);
    if (cached && cached.expiresAt > Date.now()) return cached.path;
  }

  const res = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(tgBotFileId)}`,
  );
  if (!res.ok) throw new Error(`Telegram getFile failed (${res.status})`);
  const data = await res.json();
  const filePath = data?.result?.file_path;
  if (!data?.ok || !filePath) throw new Error("Telegram file_path পাওয়া যায়নি");

  FILE_PATH_CACHE.set(tgBotFileId, { path: filePath, expiresAt: Date.now() + FILE_PATH_TTL_MS });
  return filePath;
}

async function streamChunkedTelegramFile(request, env, fileRow, chunks, inline = false, corsHeaders = {}) {
  const totalSize = chunks.reduce((sum, ch) => sum + Number(ch.size_bytes || 0), 0);
  const range = parseRangeHeader(request.headers.get("Range"), totalSize);

  if (!range) {
    return new Response("Requested range not satisfiable", {
      status: 416,
      headers: { "Content-Range": `bytes */${totalSize}`, ...corsHeaders },
    });
  }

  const contentLength = range.end - range.start + 1;
  const headers = new Headers({
    "Content-Type": fileRow.mime_type || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Content-Length": String(contentLength),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; ${sanitizeFilenameHeader(fileRow.name)}`,
    "Cache-Control": "private, max-age=600",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Range, Content-Length, Content-Disposition",
    ...corsHeaders,
  });

  if (range.isPartial) {
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${totalSize}`);
  }
  if (request.method === "HEAD") {
    return new Response(null, { status: range.isPartial ? 206 : 200, headers });
  }

  const slices = mapRangeToChunks(chunks, range.start, range.end);
  const token = String(env.TG_BOT_TOKEN || "").trim();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (const slice of slices) {
          let tgPath = await resolveTelegramFilePath(env, slice.tgBotFileId, false);
          let upstream = await fetch(`https://api.telegram.org/file/bot${token}/${tgPath}`, {
            headers: { Range: `bytes=${slice.localStart}-${slice.localEnd}` },
          });

          if (upstream.status === 404 || upstream.status === 410) {
            tgPath = await resolveTelegramFilePath(env, slice.tgBotFileId, true);
            upstream = await fetch(`https://api.telegram.org/file/bot${token}/${tgPath}`, {
              headers: { Range: `bytes=${slice.localStart}-${slice.localEnd}` },
            });
          }

          if (!upstream.ok || !upstream.body) {
            throw new Error(`Upstream chunk ${slice.chunkIndex} failed (${upstream.status})`);
          }

          const reader = upstream.body.getReader();
          const upstreamIsPartial = upstream.status === 206;
          let pos = 0;
          const neededEnd = slice.localEnd + 1;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;

            if (upstreamIsPartial) {
              controller.enqueue(value);
            } else {
              const bufEnd = pos + value.byteLength;
              if (bufEnd > slice.localStart && pos < neededEnd) {
                const subStart = Math.max(0, slice.localStart - pos);
                const subEnd = Math.min(value.byteLength, neededEnd - pos);
                controller.enqueue(value.subarray(subStart, subEnd));
              }
              pos = bufEnd;
              if (pos >= neededEnd) {
                await reader.cancel();
                break;
              }
            }
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(stream, { status: range.isPartial ? 206 : 200, headers });
}

export async function handlePublicShareRoutes(request, env, url, corsHeaders) {
  const match = url.pathname.match(/^\/s\/([a-zA-Z0-9_-]{8,40})(\/download)?$/);
  if (!match) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const token = match[1];
  const isDownload = Boolean(match[2]);

  const share = await env.DB.prepare(
    `SELECT s.*, f.name, f.mime_type, f.size_bytes, f.is_encrypted, f.deleted_at
     FROM public_shares s
     JOIN files f ON f.id = s.file_id
     WHERE s.token = ?`,
  ).bind(token).first();

  if (!share || share.deleted_at !== null || share.is_encrypted === 1) {
    return new Response("শেয়ার লিংকটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে।", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
    });
  }

  if (share.expires_at && Number(share.expires_at) <= Math.floor(Date.now() / 1000)) {
    return new Response("এই শেয়ার লিংকটির মেয়াদ শেষ হয়ে গেছে।", {
      status: 410,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
    });
  }

  const providedPass = url.searchParams.get("p") || "";
  let passwordValid = !share.password_hash;
  if (share.password_hash && share.password_salt && providedPass) {
    const candidate = await hashSharePassword(providedPass, share.password_salt);
    passwordValid = sameSecret(candidate, share.password_hash);
  }

  if (!isDownload) {
    const sizeMB = (Number(share.size_bytes || 0) / (1024 * 1024)).toFixed(2);
    const dlUrl = `/s/${encodeURIComponent(token)}/download${providedPass ? `?p=${encodeURIComponent(providedPass)}` : ""}`;
    const html = `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(share.name)} — TeleCloud</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#070b18,#0b2a8f);font-family:system-ui,sans-serif;color:#f2f6ff;padding:16px}.card{width:min(100%,420px);padding:26px;border-radius:22px;background:rgba(18,27,52,.78);backdrop-filter:blur(24px);border:1px solid rgba(255,255,255,.16);box-shadow:0 24px 64px rgba(0,0,0,.5)}h1{font-size:18px;margin:0 0 8px;word-break:break-word}p{color:#b0c0e0;font-size:13px;margin:0 0 18px}.btn{display:block;width:100%;padding:12px;border:0;border-radius:999px;background:linear-gradient(180deg,#2e9cff,#0066ff);color:#fff;font-weight:600;text-align:center;text-decoration:none;cursor:pointer;box-sizing:border-box}input{width:100%;padding:11px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(8,14,30,.7);color:#fff;margin-bottom:12px;box-sizing:border-box}.err{color:#ff6b6b;font-size:12px;margin-bottom:10px}</style></head><body><div class="card"><h1>${escapeHtml(share.name)}</h1><p>সাইজ: ${sizeMB} MB • রিজিউম ডাউনলোড সাপোর্টেড • Telegram ছাড়াই ডাউনলোড করুন</p>${
      passwordValid
        ? `<a class="btn" href="${dlUrl}">ডাউনলোড করুন</a>`
        : `<form method="GET">${providedPass ? '<div class="err">পাসওয়ার্ড সঠিক নয়।</div>' : ""}<input type="password" name="p" placeholder="পাসওয়ার্ড লিখুন" required /><button class="btn" type="submit">ফাইল আনলক করুন</button></form>`
    }</div></body></html>`;
    return new Response(html, {
      status: passwordValid ? 200 : 401,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  if (!passwordValid) {
    return new Response("Unauthorized: password required", { status: 401, headers: corsHeaders });
  }

  const chunkRows = await env.DB.prepare(
    "SELECT chunk_index, size_bytes, tg_bot_file_id FROM file_chunks WHERE file_id = ? ORDER BY chunk_index ASC",
  ).bind(share.file_id).all();

  const chunks = chunkRows.results || [];
  if (chunks.length === 0) {
    return new Response("এই ফাইলটি ব্রাউজার শেয়ারের জন্য চাংক হিসেবে রেজিস্টার করা হয়নি।", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders },
    });
  }

  if (request.method === "GET" && !request.headers.get("Range")) {
    await env.DB.prepare("UPDATE public_shares SET download_count = download_count + 1 WHERE token = ?")
      .bind(token).run();
  }

  const inline = url.searchParams.get("inline") === "1";
  return streamChunkedTelegramFile(request, env, share, chunks, inline, corsHeaders);
}

export async function handleTelefyApiRoutes(request, env, url, user, reply, cleanName, activity, corsHeaders) {
  const path = url.pathname;
  const method = request.method;
  const userId = user.id;

  if (path === "/api/drive/paged" && method === "GET") {
    const folderId = url.searchParams.get("folderId") || null;
    const isVault = url.searchParams.get("vault") === "1" ? 1 : 0;
    const trash = url.searchParams.get("trash") === "1";
    const favorites = url.searchParams.get("favorites") === "1";
    const all = url.searchParams.get("all") === "1";
    const query = cleanName(url.searchParams.get("q"), 100);
    const limit = Math.max(10, Math.min(100, Number(url.searchParams.get("limit") || 60)));
    const cursor = cleanName(url.searchParams.get("cursor"), 120);

    let cursorTs = null;
    let cursorId = null;
    if (cursor && cursor.includes("_")) {
      const idx = cursor.indexOf("_");
      const parsedTs = Number(cursor.slice(0, idx));
      const parsedId = cursor.slice(idx + 1);
      if (Number.isInteger(parsedTs) && parsedId) {
        cursorTs = parsedTs;
        cursorId = parsedId;
      }
    }

    const folders = cursorTs !== null
      ? { results: [] }
      : await env.DB.prepare(
          folderId
            ? "SELECT * FROM folders WHERE user_id = ? AND is_vault = ? AND parent_id = ? ORDER BY created_at ASC"
            : "SELECT * FROM folders WHERE user_id = ? AND is_vault = ? AND parent_id IS NULL ORDER BY created_at ASC",
        ).bind(...(folderId ? [userId, isVault, folderId] : [userId, isVault])).all();

    const conditions = ["user_id = ?", "is_encrypted = ?", trash ? "deleted_at IS NOT NULL" : "deleted_at IS NULL"];
    const binds = [userId, isVault];

    if (favorites) conditions.push("is_favorite = 1");
    if (!all && !favorites && !trash && !query) {
      if (folderId) {
        conditions.push("folder_id = ?");
        binds.push(folderId);
      } else {
        conditions.push("folder_id IS NULL");
      }
    }
    if (query) {
      conditions.push("name LIKE ?");
      binds.push(`%${query}%`);
    }
    if (cursorTs !== null && cursorId !== null) {
      conditions.push("(created_at < ? OR (created_at = ? AND id < ?))");
      binds.push(cursorTs, cursorTs, cursorId);
    }

    binds.push(limit + 1);
    const sql = `SELECT * FROM files WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ?`;
    const rows = (await env.DB.prepare(sql).bind(...binds).all()).results || [];

    const hasMore = rows.length > limit;
    const pageFiles = hasMore ? rows.slice(0, limit) : rows;
    const last = pageFiles[pageFiles.length - 1];
    const nextCursor = hasMore && last ? `${last.created_at}_${last.id}` : null;

    return reply(request, env, {
      ok: true,
      folders: folders.results || [],
      files: pageFiles,
      nextCursor,
      hasMore,
    });
  }

  if (path === "/api/files/chunks" && method === "POST") {
    const body = await request.json();
    const fileId = cleanName(body.fileId, 64);
    const chunks = Array.isArray(body.chunks) ? body.chunks : [];
    if (!fileId || chunks.length === 0 || chunks.length > 500) {
      return reply(request, env, { ok: false, error: "সঠিক fileId ও chunks তালিকা দিন" }, 400);
    }
    const owned = await env.DB.prepare("SELECT id FROM files WHERE id = ? AND user_id = ?")
      .bind(fileId, userId).first();
    if (!owned) return reply(request, env, { ok: false, error: "ফাইল পাওয়া যায়নি" }, 404);

    const validated = [];
    for (let idx = 0; idx < chunks.length; idx += 1) {
      const ch = chunks[idx];
      const botFileId = cleanName(ch?.tgBotFileId, 256);
      const sizeBytes = Number(ch?.sizeBytes || 0);
      if (!botFileId || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
        return reply(request, env, { ok: false, error: `Chunk #${idx}-এর ডেটা সঠিক নয়` }, 400);
      }
      validated.push({
        chunkIndex: Number.isInteger(ch.chunkIndex) ? ch.chunkIndex : idx,
        sizeBytes,
        tgBotFileId: botFileId,
        tgMessageId: ch.tgMessageId ? Number(ch.tgMessageId) : null,
      });
    }

    for (let i = 0; i < validated.length; i += 50) {
      const slice = validated.slice(i, i + 50);
      const stmts = slice.map((ch) =>
        env.DB.prepare(
          `INSERT OR REPLACE INTO file_chunks (id, file_id, user_id, chunk_index, size_bytes, tg_bot_file_id, tg_message_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), fileId, userId, ch.chunkIndex, ch.sizeBytes, ch.tgBotFileId, ch.tgMessageId),
      );
      await env.DB.batch(stmts);
    }

    await env.DB.prepare("UPDATE files SET total_chunks = ? WHERE id = ? AND user_id = ?")
      .bind(validated.length, fileId, userId).run();
    return reply(request, env, { ok: true, count: validated.length }, 201);
  }

  if (path === "/api/shares" && method === "POST") {
    const body = await request.json();
    const fileId = cleanName(body.fileId, 64);
    const file = await env.DB.prepare(
      "SELECT id, name, is_encrypted FROM files WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
    ).bind(fileId, userId).first();

    if (!file) return reply(request, env, { ok: false, error: "ফাইল পাওয়া যায়নি" }, 404);
    if (file.is_encrypted === 1) {
      return reply(request, env, { ok: false, error: "প্রাইভেট ভল্টের ফাইল পাবলিক শেয়ার করা যাবে না" }, 400);
    }

    const chunkCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM file_chunks WHERE file_id = ?")
      .bind(fileId).first();
    if (Number(chunkCount?.count || 0) === 0) {
      return reply(
        request,
        env,
        { ok: false, error: "পাবলিক শেয়ারের আগে এই ফাইলের চাংক রেজিস্টার করুন (/api/files/chunks)" },
        400,
      );
    }

    const tokenBytes = crypto.getRandomValues(new Uint8Array(12));
    const token = bytesToBase64(tokenBytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const hours = Number(body.expiresHours || 0);
    const expiresAt = hours > 0 ? Math.floor(Date.now() / 1000) + Math.min(hours, 720) * 3600 : null;

    let passwordHash = null;
    let passwordSalt = null;
    const rawPassword = String(body.password || "").trim();
    if (rawPassword.length > 0) {
      if (rawPassword.length < 4 || rawPassword.length > 64) {
        return reply(request, env, { ok: false, error: "শেয়ার পাসওয়ার্ড ৪–৬৪ অক্ষরের মধ্যে দিন" }, 400);
      }
      passwordSalt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
      passwordHash = await hashSharePassword(rawPassword, passwordSalt);
    }

    await env.DB.prepare(
      `INSERT INTO public_shares (token, file_id, user_id, password_hash, password_salt, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(token, fileId, userId, passwordHash, passwordSalt, expiresAt).run();

    await activity(env, userId, "share_created", file.name);
    return reply(request, env, {
      ok: true,
      token,
      url: `${url.origin}/s/${token}`,
      share: {
        token,
        fileId,
        shareUrl: `${url.origin}/s/${token}`,
        hasPassword: Boolean(passwordHash),
        expiresAt,
        downloadCount: 0,
        createdAt: Math.floor(Date.now() / 1000),
      },
    }, 201);
  }

  if (path === "/api/shares" && method === "DELETE") {
    const token = cleanName(url.searchParams.get("token"), 64);
    await env.DB.prepare("DELETE FROM public_shares WHERE token = ? AND user_id = ?")
      .bind(token, userId).run();
    return reply(request, env, { ok: true });
  }

  if (path === "/api/vault/key" && method === "GET") {
    const row = await env.DB.prepare(
      "SELECT pin_wrapped_mvk, pin_salt, recovery_wrapped_mvk, recovery_salt, kdf_iterations, updated_at FROM vault_keys WHERE user_id = ?",
    ).bind(userId).first();
    if (!row) return reply(request, env, { ok: true, configured: false });
    return reply(request, env, {
      ok: true,
      configured: true,
      record: {
        pinWrappedMvk: row.pin_wrapped_mvk,
        pinSalt: row.pin_salt,
        recoveryWrappedMvk: row.recovery_wrapped_mvk,
        recoverySalt: row.recovery_salt,
        kdfIterations: Number(row.kdf_iterations || 210000),
        updatedAt: Number(row.updated_at || 0),
      },
    });
  }

  if (path === "/api/vault/key" && method === "PUT") {
    const body = await request.json();
    const pinWrappedMvk = cleanName(body.pinWrappedMvk, 128);
    const pinSalt = cleanName(body.pinSalt, 64);
    const recoveryWrappedMvk = cleanName(body.recoveryWrappedMvk, 128);
    const recoverySalt = cleanName(body.recoverySalt, 64);
    const kdfIterations = Math.max(100000, Math.min(600000, Number(body.kdfIterations || 210000)));

    if (!pinWrappedMvk || !pinSalt || !recoveryWrappedMvk || !recoverySalt) {
      return reply(request, env, { ok: false, error: "ভল্ট Key ডেটা অসম্পূর্ণ" }, 400);
    }

    await env.DB.prepare(
      `INSERT INTO vault_keys (user_id, pin_wrapped_mvk, pin_salt, recovery_wrapped_mvk, recovery_salt, kdf_iterations, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, unixepoch())
       ON CONFLICT(user_id) DO UPDATE SET
         pin_wrapped_mvk = excluded.pin_wrapped_mvk,
         pin_salt = excluded.pin_salt,
         recovery_wrapped_mvk = excluded.recovery_wrapped_mvk,
         recovery_salt = excluded.recovery_salt,
         kdf_iterations = excluded.kdf_iterations,
         updated_at = unixepoch()`,
    ).bind(userId, pinWrappedMvk, pinSalt, recoveryWrappedMvk, recoverySalt, kdfIterations).run();

    await activity(env, userId, "vault_key_updated", "Zero-knowledge MVK synced");
    return reply(request, env, { ok: true });
  }

  const dlMatch = path.match(/^\/api\/files\/([a-zA-Z0-9_-]{8,64})\/download$/);
  if (dlMatch && (method === "GET" || method === "HEAD")) {
    const fileId = dlMatch[1];
    const file = await env.DB.prepare(
      "SELECT id, name, mime_type, size_bytes FROM files WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
    ).bind(fileId, userId).first();
    if (!file) return reply(request, env, { ok: false, error: "ফাইল পাওয়া যায়নি" }, 404);

    const chunkRows = await env.DB.prepare(
      "SELECT chunk_index, size_bytes, tg_bot_file_id FROM file_chunks WHERE file_id = ? ORDER BY chunk_index ASC",
    ).bind(fileId).all();

    const chunks = chunkRows.results || [];
    if (chunks.length === 0) {
      return reply(request, env, { ok: false, error: "এই ফাইলটি সরাসরি MTProto দিয়ে ডাউনলোড করুন" }, 404);
    }
    const inline = url.searchParams.get("inline") === "1";
    return streamChunkedTelegramFile(request, env, file, chunks, inline, corsHeaders);
  }

  return null;
}
