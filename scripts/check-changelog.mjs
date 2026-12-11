import { APP_VERSION, APP_BUILD, CHANGELOG } from '../changelog.js';

function fail(msg) {
  console.error(`ERRO no changelog.js: ${msg}`);
  process.exit(1);
}

if (typeof APP_VERSION !== 'string' || !/^\d+\.\d+\.\d+$/.test(APP_VERSION)) {
  fail(`APP_VERSION inválido ("${APP_VERSION}"). Esperado formato X.Y.Z.`);
}

if (!Number.isInteger(APP_BUILD) || APP_BUILD < 1) {
  fail(`APP_BUILD inválido ("${APP_BUILD}"). Esperado inteiro positivo.`);
}

if (!Array.isArray(CHANGELOG) || CHANGELOG.length === 0) {
  fail('CHANGELOG deve ser um array não vazio.');
}

const latest = CHANGELOG[0];
if (latest.version !== APP_VERSION) {
  fail(`CHANGELOG[0].version ("${latest.version}") difere de APP_VERSION ("${APP_VERSION}").`);
}
if (latest.build !== APP_BUILD) {
  fail(`CHANGELOG[0].build (${latest.build}) difere de APP_BUILD (${APP_BUILD}).`);
}

const seenBuilds = new Set();
const seenVersions = new Set();

for (let i = 0; i < CHANGELOG.length; i++) {
  const entry = CHANGELOG[i];
  if (!entry || typeof entry !== 'object') {
    fail(`Entrada #${i} inválida.`);
  }
  if (typeof entry.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(entry.version)) {
    fail(`Entrada #${i} com version inválida ("${entry.version}").`);
  }
  if (!Number.isInteger(entry.build) || entry.build < 1) {
    fail(`Entrada #${i} (${entry.version}) com build inválido (${entry.build}).`);
  }
  if (typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
    fail(`Entrada #${i} (${entry.version}) com date inválida ("${entry.date}").`);
  }
  if (!Array.isArray(entry.changes) || entry.changes.length === 0 || entry.changes.some(c => typeof c !== 'string' || !c.trim())) {
    fail(`Entrada #${i} (${entry.version}) deve ter ao menos uma alteração válida em changes.`);
  }
  if (seenBuilds.has(entry.build)) {
    fail(`Build duplicado no histórico: ${entry.build}.`);
  }
  if (seenVersions.has(entry.version)) {
    fail(`Versão duplicada no histórico: ${entry.version}.`);
  }
  seenBuilds.add(entry.build);
  seenVersions.add(entry.version);

  if (i > 0) {
    const prev = CHANGELOG[i - 1];
    if (entry.build !== prev.build - 1) {
      fail(`Sequência de build quebrada entre ${prev.version} (build ${prev.build}) e ${entry.version} (build ${entry.build}).`);
    }
  }
}

console.log(`changelog.js válido: v${APP_VERSION} (build ${APP_BUILD}, ${CHANGELOG.length} entradas em sequência).`);
