// Teste local isolado (Node 22.13+). Sem acesso ao Google ou ao D1 remoto.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import worker from '../worker/src/index.js';
import { exportQuota, syncQuota } from '../src/js/account/quota.js';
import { exchange, getStatus, usage } from '../src/js/account/api.js';

const db = new DatabaseSync(':memory:');
for (const file of ['0001_initial.sql','0002_google_auth_and_events.sql']) {
  db.exec(readFileSync(new URL('../worker/migrations/' + file, import.meta.url), 'utf8'));
}
const env = {
  GOOGLE_CLIENT_ID_WEB: 'local-web', GOOGLE_CLIENT_ID_FREE: 'local-free', GOOGLE_CLIENT_ID_PRO: 'local-pro',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  DB: { prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...params) => ({ first: () => stmt.get(...params), run: () => stmt.run(...params), all: () => stmt.all(...params) }) };
  }, batch(ops) {
    db.exec('BEGIN');
    try {
      const out = ops.map(op => ({ results: op.all() }));
      db.exec('COMMIT');
      return out;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } }
};
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
function fixture(azp) {
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = encode({ kid: 'fixture', alg: 'RS256' }) + '.' + encode({
    sub: 'local', name: 'João', email: 'demo@example.invalid', email_verified: true,
    iat, exp: iat + 600, aud: 'local-web', azp, iss: 'https://accounts.google.com'
  });
  return unsigned + '.' + sign('sha256', Buffer.from(unsigned), privateKey).toString('base64url');
}
const original = globalThis.fetch;
try {
  globalThis.fetch = async (url, options) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'fixture' }] });
    }
    return worker.fetch(new Request(url, options), env);
  };
  for (const app of ['local-web','local-free','local-pro']) {
    const session = await exchange(fixture(app));
    assert.equal(session.name, 'João');
    const status = await getStatus(session);
    assert.equal(status.edition, 'free');
    assert.equal(status.remainingPhotos, 10);
  }
  assert.equal(db.prepare('SELECT count(*) AS total FROM users').get().total, 1);
  const session = await exchange(fixture('local-free'));
  const other = await exchange(fixture('local-web'));
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k)
  } });
  const status = await syncQuota(session);
  const quota = exportQuota(session, status, () => true);
  const cancelled = await quota.reserve();
  assert.equal((await getStatus(other)).remainingPhotos, 9);
  assert.equal((await getStatus(other)).usedPhotos, 0);
  await quota.finish(cancelled, false);
  assert.equal((await getStatus(other)).remainingPhotos, 10);
  await assert.rejects(usage(session, 'commit', cancelled), { status: 409 });
  const id = await quota.reserve();
  const dispatch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    await dispatch(...args);
    throw new Error('Resposta perdida');
  };
  await assert.rejects(quota.finish(id, true));
  assert.equal(store.size, 1);
  globalThis.fetch = dispatch;
  assert.equal((await syncQuota(session)).usedPhotos, 1);
  assert.equal(store.size, 0);
  await usage(session, 'commit', id);
  assert.equal((await getStatus(other)).usedPhotos, 1);
  await assert.rejects(usage(session, 'reserve', id), {status:409});
  globalThis.fetch = async (...args) => {
    await dispatch(...args);
    throw new Error('Resposta de reserva perdida');
  };
  await assert.rejects(quota.reserve());
  globalThis.fetch = dispatch;
  assert.equal((await getStatus(other)).reservedPhotos,1);
  assert.equal((await syncQuota(session)).reservedPhotos,0);
  const expired = await quota.reserve();
  db.prepare("UPDATE usage_events SET created_at=datetime('now','-16 minutes') WHERE operation_id=?").run(expired);
  await assert.rejects(usage(session, 'commit', expired), {status:409});
  assert.equal((await getStatus(other)).remainingPhotos, 9);
  db.exec("UPDATE daily_quotas SET used_photos=9");
  const attempts = await Promise.allSettled([quota.reserve(), quota.reserve()]);
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  const last = attempts.find(a => a.status === 'fulfilled').value;
  assert.equal((await getStatus(other)).remainingPhotos, 0);
  const consume = operationId => worker.fetch(new Request('https://localhost/api/consume', {
    method:'POST',headers:{Authorization:'Bearer '+session.token}, body:JSON.stringify({operationId,photoCount:1})
  }),env);
  assert.equal((await consume('direct_when_full')).status,409);
  await Promise.all([quota.finish(last,true),usage(session,'commit',last)]);
  assert.equal((await getStatus(other)).usedPhotos,10);
  await assert.rejects(quota.reserve(),/Saldo insuficiente/);
  db.exec('UPDATE daily_quotas SET bonus_photos=10');
  assert.equal((await consume('direct_with_bonus')).status,200);
  assert.equal((await consume('direct_with_bonus')).status,200);
  assert.equal((await getStatus(other)).remainingPhotos,9);
  db.exec("UPDATE users SET edition='pro'");
  assert.equal(await quota.reserve(),null);
  assert.equal((await getStatus(other)).usedPhotos,11);
  db.exec("UPDATE users SET edition='free'");
  assert.equal((await getStatus(other)).remainingPhotos,9);
  const hold = await quota.reserve();
  assert.ok(hold);
  await quota.finish(hold,false);
  await assert.rejects(exportQuota(session,status,()=>false).reserve(),/Entre novamente/);
  console.log('OK: disputa pelo último crédito, cancelamento, expiração, confirmação repetida, perda de resposta, bônus e troca de licença.');
  db.exec("UPDATE users SET edition='pro'");
  assert.equal((await getStatus(await exchange(fixture('local-web')))).unlimited, true);
  await assert.rejects(exchange(fixture('unknown')), {status: 401});
  console.log('OK: sessão, saldo, identidade única e licença em SQLite local.');
} finally {
  globalThis.fetch = original;
  db.close();
}
