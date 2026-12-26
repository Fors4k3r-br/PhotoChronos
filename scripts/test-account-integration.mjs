// Teste local isolado (Node 22.13+). Sem acesso ao Google ou ao D1 remoto.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import worker from '../worker/src/index.js';
import { exchange, getStatus } from '../src/js/account/api.js';

const db = new DatabaseSync(':memory:');
for (const file of ['0001_initial.sql','0002_google_auth_and_events.sql']) {
  db.exec(readFileSync(new URL('../worker/migrations/' + file, import.meta.url), 'utf8'));
}
const env = {
  GOOGLE_CLIENT_ID_WEB: 'local-web', GOOGLE_CLIENT_ID_FREE: 'local-free', GOOGLE_CLIENT_ID_PRO: 'local-pro',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  DB: { prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...params) => ({ first: () => stmt.get(...params), run: () => stmt.run(...params) }) };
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
  db.exec("UPDATE users SET edition='pro'");
  assert.equal((await getStatus(await exchange(fixture('local-web')))).unlimited, true);
  await assert.rejects(exchange(fixture('unknown')), {status: 401});
  console.log('OK: sessão, saldo, identidade única e licença em SQLite local.');
} finally {
  globalThis.fetch = original;
  db.close();
}
