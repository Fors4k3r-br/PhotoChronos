
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION, APP_BUILD, CHANGELOG } from '../changelog.js';

const app = fs.readFileSync(
  new URL('../src/app.js', import.meta.url),
  'utf8'
);

const sw = fs.readFileSync(
  new URL('../public/service-worker.js', import.meta.url),
  'utf8'
);

// --------------------------------------------------
// Política de duração dos toasts
// --------------------------------------------------

assert.match(
  app,
  /standardDurations = \{ success: 1200, info: 2000, warning: 2500, error: 3000 \}/,
  'durações padrão dos toasts devem permanecer corretas'
);

// --------------------------------------------------
// Remoção de avisos redundantes
// --------------------------------------------------

assert.doesNotMatch(
  app,
  /toast\('Carregando anúncio…'/
);

assert.doesNotMatch(
  app,
  /Extraindo fotos do ZIP/
);

assert.doesNotMatch(
  app,
  /Lendo e verificando o arquivo ZIP/
);

// --------------------------------------------------
// Versão: fonte única em changelog.js
// --------------------------------------------------

assert.match(
  APP_VERSION,
  /^\d+\.\d+\.\d+$/,
  'APP_VERSION deve seguir o formato X.Y.Z'
);

assert.ok(
  Array.isArray(CHANGELOG) && CHANGELOG.length > 0,
  'CHANGELOG deve possuir registros'
);

assert.equal(
  CHANGELOG[0].version,
  APP_VERSION,
  'APP_VERSION deve corresponder à versão mais recente do CHANGELOG'
);

assert.ok(
  Number.isInteger(APP_BUILD) && APP_BUILD > 0,
  'APP_BUILD deve ser um inteiro positivo'
);

// --------------------------------------------------
// Service Worker: cache vinculado ao build oficial
// --------------------------------------------------

assert.ok(
  sw.includes(`photokairos-shell-v${APP_BUILD}`),
  'cache shell deve corresponder ao APP_BUILD'
);

assert.ok(
  sw.includes(`photokairos-assets-v${APP_BUILD}`),
  'cache assets deve corresponder ao APP_BUILD'
);

// --------------------------------------------------
// Resultado
// --------------------------------------------------

console.log(
  `OK: política de toasts, avisos redundantes removidos, ` +
  `versão ${APP_VERSION} e cache v${APP_BUILD}.`
);
