
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION, APP_BUILD } from '../changelog.js';

const html = fs.readFileSync(
  new URL('../index.html', import.meta.url),
  'utf8'
);

const app = fs.readFileSync(
  new URL('../src/app.js', import.meta.url),
  'utf8'
);

const sw = fs.readFileSync(
  new URL('../public/service-worker.js', import.meta.url),
  'utf8'
);

// --------------------------------------------------
// Importação de arquivos: ZIP deve ser a opção principal
// --------------------------------------------------

const emptyState = html.match(
  /<div id="emptyState"[\s\S]*?<\/div>\s*<\/div>/
)?.[0];

assert.ok(emptyState, 'emptyState deve existir');

assert.ok(
  emptyState.indexOf('for="zipFiles"') <
    emptyState.indexOf('for="files"'),
  'Importar ZIP deve vir antes de Escolher fotos'
);

assert.match(
  emptyState,
  /class="btn primary" for="zipFiles"/,
  'Importar ZIP deve ser o botão principal'
);

assert.match(
  emptyState,
  /class="btn secondary js-pick-files" for="files"/,
  'Escolher fotos deve deixar de ser principal'
);

// --------------------------------------------------
// Cota Free: restrita ao APK Android
// --------------------------------------------------

assert.match(
  app,
  /if \(isFreeEdition\(\) && isNativeAndroidApp\(\)\)\s*\{\s*try \{\s*assertFreeQuotaStorage\(\);/,
  'validação da cota deve ficar restrita ao APK Android'
);

assert.match(
  app,
  /if \(isFreeEdition\(\) && isNativeAndroidApp\(\)\) \{\s*const usedToday/,
  'cota de exportação deve ficar restrita ao APK Android'
);

assert.equal(
  (app.match(/recordFreePhotosProcessed\(1\)/g) || []).length,
  2,
  'deve haver exatamente dois registros de fotos processadas'
);

assert.equal(
  (
    app.match(
      /isFreeEdition\(\) && isNativeAndroidApp\(\)\) recordFreePhotosProcessed\(1\)/g
    ) || []
  ).length,
  2,
  'registro de uso deve ficar restrito ao APK Android'
);

// --------------------------------------------------
// Versão: fonte única em changelog.js
// --------------------------------------------------

assert.match(
  APP_VERSION,
  /^\d+\.\d+\.\d+$/,
  'APP_VERSION deve seguir o formato semântico X.Y.Z'
);

assert.ok(
  Number.isInteger(APP_BUILD) && APP_BUILD > 0,
  'APP_BUILD deve ser um inteiro positivo'
);

// --------------------------------------------------
// Service Worker: caches vinculados ao build oficial
// --------------------------------------------------

assert.ok(
  sw.includes(`photokairos-shell-v${APP_BUILD}`),
  `cache shell deve usar o build oficial v${APP_BUILD}`
);

assert.ok(
  sw.includes(`photokairos-assets-v${APP_BUILD}`),
  `cache assets deve usar o build oficial v${APP_BUILD}`
);

// --------------------------------------------------
// Resultado
// --------------------------------------------------

console.log(
  `OK: Importar ZIP é a opção principal; ` +
  `cota Free restrita ao APK Android; ` +
  `versão ${APP_VERSION}, build ${APP_BUILD}.`
);
