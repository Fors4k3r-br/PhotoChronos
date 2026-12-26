import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../worker/src/index.js', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../worker/migrations/0001_initial.sql', import.meta.url), 'utf8');
const checks = [
  ['Google ID token RS256 verification', /RSASSA-PKCS1-v1_5/.test(worker)],
  ['Google audience validation', /GOOGLE_CLIENT_IDS/.test(worker)],
  ['Signed server session', /SESSION_SECRET/.test(worker) && /SESSION_ISSUER/.test(worker)],
  ['São Paulo quota date', /America\/Sao_Paulo/.test(worker)],
  ['Authenticated user status', /\/api\/status/.test(worker) && /authenticate\(request, env\)/.test(worker)],
  ['Idempotent server consumption', /operationId/.test(worker) && /usage_events/.test(worker)],
  ['Reward endpoint remains closed until AdMob SSV', /reward-ssv-not-configured/.test(worker) && /}, 501\)/.test(worker)],
  ['No client-provided user identity header', !/headers\.get\(['"]x-user-id['"]\)/i.test(worker)],
  ['D1 reward event uniqueness', /transaction_id TEXT PRIMARY KEY/.test(migration)],
  ['D1 quota and usage tables', /CREATE TABLE IF NOT EXISTS daily_quotas/.test(migration) && /CREATE TABLE IF NOT EXISTS usage_events/.test(migration)]
];
for (const [label, ok] of checks) {
  console.log(`${ok ? 'OK' : 'FALHOU'} - ${label}`);
  if (!ok) process.exitCode = 1;
}
