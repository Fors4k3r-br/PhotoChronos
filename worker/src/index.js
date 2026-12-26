const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const SESSION_ISSUER = 'photokairos-api';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
let googleKeysCache = null;
let googleKeysExpiresAt = 0;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });
}

function base64UrlEncode(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(value)));
}

async function getGoogleKeys() {
  if (googleKeysCache && Date.now() < googleKeysExpiresAt) return googleKeysCache;
  const response = await fetch(GOOGLE_JWKS_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!response.ok) throw new Error('Não foi possível obter as chaves públicas do Google.');
  const body = await response.json();
  googleKeysCache = body.keys || [];
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] || 300);
  googleKeysExpiresAt = Date.now() + Math.min(Math.max(maxAge, 60), 3600) * 1000;
  return googleKeysCache;
}

async function verifyGoogleIdToken(token, env) {
  if (typeof token !== 'string' || token.length > 10000) throw new Error('Token Google inválido.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Token Google malformado.');
  const header = decodeJsonPart(parts[0]);
  const claims = decodeJsonPart(parts[1]);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Assinatura Google não suportada.');
  const keys = await getGoogleKeys();
  const jwk = keys.find(key => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) {
    googleKeysCache = null;
    throw new Error('Chave de assinatura Google desconhecida. Tente novamente.');
  }
  const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const validSignature = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, base64UrlDecode(parts[2]), signedData);
  if (!validSignature) throw new Error('Assinatura do token Google inválida.');
  const now = Math.floor(Date.now() / 1000);
  const allowedAudiences = [
    env.GOOGLE_CLIENT_ID_FREE,
    env.GOOGLE_CLIENT_ID_PRO,
    env.GOOGLE_CLIENT_ID_WEB,
    ...String(env.GOOGLE_CLIENT_IDS || '').split(',')
  ].map(value => String(value || '').trim()).filter(Boolean);
  if (!allowedAudiences.length || !allowedAudiences.includes(claims.aud)) throw new Error('Cliente Google não autorizado.');
  if (claims.azp && !allowedAudiences.includes(claims.azp)) throw new Error('Aplicativo solicitante do token Google não autorizado.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) throw new Error('Emissor do token Google inválido.');
  if (!Number.isFinite(claims.exp) || claims.exp <= now || !Number.isFinite(claims.iat) || claims.iat > now + 60 || (Number.isFinite(claims.nbf) && claims.nbf > now + 60)) throw new Error('Token Google expirado ou com data inválida.');
  if (!claims.sub || !claims.email || claims.email_verified !== true) throw new Error('A conta Google precisa ter e-mail verificado.');
  return { googleSub: String(claims.sub), email: String(claims.email).toLowerCase(), name: String(claims.name || '').slice(0, 160) };
}

async function hmacKey(secret) {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET precisa ter pelo menos 32 caracteres.');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function issueSession(userId, env) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: SESSION_ISSUER, sub: userId, iat: now, exp: now + SESSION_TTL_SECONDS };
  const head = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const unsigned = `${head}.${body}`;
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET), new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function authenticate(request, env) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = decodeJsonPart(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== SESSION_ISSUER || typeof payload.sub !== 'string' || !payload.sub || !Number.isFinite(payload.iat) || !Number.isFinite(payload.exp) || payload.iat > now + 60 || payload.exp <= now || payload.exp <= payload.iat) return null;
    const valid = await crypto.subtle.verify('HMAC', await hmacKey(env.SESSION_SECRET), base64UrlDecode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    return valid ? String(payload.sub) : null;
  } catch { return null; }
}

function saoPauloDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function corsHeaders(request, env) {
  const origin = request.headers.get('origin');
  const allowed = String(env.CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean);
  const headers = { 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'authorization,content-type,x-request-id', 'access-control-max-age': '86400', vary: 'Origin' };
  if (origin && (allowed.includes('*') || allowed.includes(origin))) headers['access-control-allow-origin'] = origin;
  return headers;
}

async function ensureDailyQuota(db, userId, date) {
  await db.prepare(`INSERT INTO daily_quotas (user_id, quota_date, used_photos, bonus_photos, reward_count, updated_at)
    VALUES (?, ?, 0, 0, 0, CURRENT_TIMESTAMP) ON CONFLICT(user_id, quota_date) DO NOTHING`).bind(userId, date).run();
}

async function handleGoogleLogin(request, env) {
  const body = await request.json().catch(() => null);
  if (!body?.idToken) return json({ error: 'missing-google-id-token' }, 400);
  let identity;
  try { identity = await verifyGoogleIdToken(body.idToken, env); }
  catch (error) { return json({ error: 'google-auth-failed', message: error.message }, 401); }

  const adminEmails = String(env.PRO_ADMIN_EMAILS || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  const initialEdition = adminEmails.includes(identity.email) ? 'pro' : 'free';
  await env.DB.prepare(`INSERT INTO users (id, google_sub, email, display_name, edition, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email, display_name=excluded.display_name, updated_at=CURRENT_TIMESTAMP`)
    .bind(crypto.randomUUID(), identity.googleSub, identity.email, identity.name, initialEdition).run();
  if (initialEdition === 'pro') {
    await env.DB.prepare(`UPDATE users SET edition='pro', updated_at=CURRENT_TIMESTAMP WHERE google_sub=?`).bind(identity.googleSub).run();
  }
  const user = await env.DB.prepare('SELECT id, email, display_name, edition FROM users WHERE google_sub=?').bind(identity.googleSub).first();
  const session = await issueSession(user.id, env);
  return json({ sessionToken: session, expiresIn: SESSION_TTL_SECONDS, user: { id: user.id, email: user.email, name: user.display_name, edition: user.edition } });
}

// Reservas ficam fora de used_photos até a confirmação de uma gravação.
// O mesmo predicado protege a consulta, a reserva e o consumo direto.
const live = "status='pending' AND created_at > datetime('now','-15 minutes')";
const held = `(SELECT COALESCE(SUM(photo_count),0) FROM usage_events e
  WHERE e.user_id=daily_quotas.user_id AND e.quota_date=daily_quotas.quota_date AND ${live})`;

async function handleStatus(userId, env) {
  const date = saoPauloDate();
  await ensureDailyQuota(env.DB, userId, date);
  const row = await env.DB.prepare(`SELECT edition, used_photos, bonus_photos, reward_count, ${held} AS reserved
    FROM daily_quotas JOIN users ON users.id=daily_quotas.user_id WHERE user_id=? AND quota_date=?`)
    .bind(userId, date).first();
  if (!row) return json({ error: 'user-not-found' }, 404);
  const pro = row.edition === 'pro';
  const limit = 10 + row.bonus_photos;
  return json({ accountId: userId, edition: row.edition, quotaDate: date, unlimited: pro,
    dailyLimit: pro ? null : limit, baseDailyLimit: 10, bonusPhotos: row.bonus_photos,
    rewardCount: row.reward_count, usedPhotos: row.used_photos, reservedPhotos: row.reserved,
    remainingPhotos: pro ? null : Math.max(0, limit - row.used_photos - row.reserved) });
}

async function handleConsume(userId, request, env, action) {
  const body = await request.json().catch(() => null);
  const operationId = body?.operationId ?? request.headers.get('x-request-id');
  const count = action === 'consume' ? body?.photoCount : 1;
  if (typeof operationId !== 'string' || !/^[A-Za-z0-9_-]{12,100}$/.test(operationId) ||
      !Number.isSafeInteger(count) || count < 1 || count > 10000) {
    return json({ error: 'invalid-consumption-request' }, 400);
  }
  const date = saoPauloDate();
  const query = (sql, ...args) => env.DB.prepare(sql).bind(...args);
  const key = 'operation_id=? AND user_id=? AND photo_count=?';
  const event = (sql) => query(sql, operationId, userId, count);
  const ops = [];
  if (action === 'reserve' || action === 'consume') {
    const user = await query('SELECT edition FROM users WHERE id=?', userId).first();
    if (!user) return json({ error: 'user-not-found' }, 404);
    if (user.edition === 'pro') return json({ ok: true, unlimited: true, chargedPhotos: 0 });
    await ensureDailyQuota(env.DB, userId, date);
    // O lote do D1 mantém a verificação e a reserva na mesma transação.
    ops.push(query(`INSERT OR IGNORE INTO usage_events (operation_id,user_id,quota_date,photo_count,status)
      SELECT ?,user_id,quota_date,?,CASE WHEN used_photos+?+${held} <= 10+bonus_photos
        THEN 'pending' ELSE 'rejected' END FROM daily_quotas WHERE user_id=? AND quota_date=?`,
      operationId, count, count, userId, date));
  }
  ops.push(event(`UPDATE usage_events SET status='rejected' WHERE ${key} AND status='pending'
    AND created_at <= datetime('now','-15 minutes')`));
  if (action === 'cancel') {
    ops.push(event(`UPDATE usage_events SET status='rejected' WHERE ${key} AND status='pending'`));
  } else if (action === 'commit' || action === 'consume') {
    // Somente a primeira transição de pending para processing permite o débito.
    ops.push(event(`UPDATE usage_events SET status='processing' WHERE ${key} AND status='pending'`),
      query(`UPDATE daily_quotas SET used_photos=used_photos+?, updated_at=CURRENT_TIMESTAMP
        WHERE user_id=? AND quota_date=(SELECT quota_date FROM usage_events WHERE ${key} AND status='processing')`,
        count, userId, operationId, userId, count),
      event(`UPDATE usage_events SET status='completed' WHERE ${key} AND status='processing'`));
  }
  ops.push(event(`SELECT status,quota_date FROM usage_events WHERE ${key}`));
  const results = await env.DB.batch(ops);
  const row = results.at(-1).results[0];
  if (!row) return json({ error: 'operation-id-conflict' }, 409);
  if (action === 'cancel' && row.status === 'rejected') return json({ ok: true, cancelled: true });
  if (row.status === 'rejected') return json({ error: 'daily-quota-exceeded' }, 409);
  if (action === 'reserve' && row.status === 'pending' && row.quota_date === date)
    return json({ ok: true, reserved: true });
  if (row.status === 'completed' && ['consume','commit'].includes(action))
    return json({ ok: true, chargedPhotos: count });
  return json({ error: 'operation-id-conflict' }, 409);
}

async function route(request, env) {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  if (url.pathname === '/api/health' && request.method === 'GET') return json({ ok: true, service: 'photokairos-api' });
  if (url.pathname === '/api/auth/google' && request.method === 'POST') return handleGoogleLogin(request, env);
  if (url.pathname === '/api/reward-ad' && request.method === 'POST') {
    return json({ error: 'reward-ssv-not-configured', message: 'A concessão de créditos por anúncio só será habilitada após a validação SSV do Google AdMob.' }, 501);
  }
  const userId = await authenticate(request, env);
  if (!userId) return json({ error: 'unauthorized' }, 401);
  if (url.pathname === '/api/status' && request.method === 'GET') return handleStatus(userId, env);
  const usage = url.pathname.match(/^\/api\/(consume|reserve|commit|cancel)$/);
  if (usage && request.method === 'POST') return handleConsume(userId, request, env, usage[1]);
  return json({ error: 'not-found' }, 404);
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);
    const origin = request.headers.get('origin');
    const allowed = String(env.CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean);
    if (origin && !allowed.includes('*') && !allowed.includes(origin)) return json({ error: 'origin-not-allowed' }, 403);
    try {
      const response = await route(request, env);
      const merged = new Headers(response.headers);
      for (const [key, value] of Object.entries(headers)) merged.set(key, value);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
    } catch (error) {
      console.error('[PhotoKairos API]', error);
      return json({ error: 'internal-error' }, 500, headers);
    }
  }
};
