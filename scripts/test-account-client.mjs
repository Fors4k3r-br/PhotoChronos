import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exchange, getStatus } from '../src/js/account/api.js';
const original = globalThis.fetch;
let calls = 0;
try {
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.ok(url.startsWith('https://photokairos-api.appsbyfors4k3r.workers.dev/api/'));
    if (url.endsWith('/auth/google')) {
      assert.deepEqual(JSON.parse(options.body), { idToken: 'fake' });
      assert.equal(options.method, 'POST');
      return Response.json({ sessionToken: 'example', expiresIn: 60, user: { email: 'test@example.invalid' } });
    }
    assert.ok(url.endsWith('/status'));
    assert.deepEqual(options.headers, { Authorization: 'Bearer example' });
    if (calls === 2) return Response.json({ edition: 'free', unlimited: false, remainingPhotos: 0, dailyLimit: 20, bonusPhotos: 10, quotaDate: '2026-12-26' });
    if (calls === 3) return Response.json({ edition: 'pro', unlimited: true, remainingPhotos: null });
    return Response.json({}, { status: 401 });
  };
  const session = await exchange('fake');
  assert.equal(session.email, 'test@example.invalid');
  assert.equal((await getStatus(session)).remainingPhotos, 0);
  assert.equal((await getStatus(session)).unlimited, true);
  await assert.rejects(getStatus(session), {status: 401});
  await assert.rejects(getStatus({...session, expires: 1}), {status: 401});
  assert.equal(calls, 4);
} finally { globalThis.fetch = original; }
for (const name of ['android', 'android_free']) {
  const source = readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
  assert.ok(source.includes('node scripts/install-google-android.mjs'));
  assert.ok(source.includes('registerPlugin(PhotoKairosGooglePlugin.class)'));
  assert.ok(source.includes('registerPlugin(PhotoKairosSAFPlugin.class)'));
}
console.log('OK: login, saldo Free e Pro, rejeição, expiração e registro dos plugins Android.');
