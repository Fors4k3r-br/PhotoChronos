import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION, APP_BUILD, CHANGELOG } from '../changelog.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');

const emptyState = html.match(/<div id="emptyState"[\s\S]*?<\/div>\s*<\/div>/)?.[0];
assert.ok(emptyState, 'emptyState deve existir');
assert.ok(emptyState.indexOf('for="zipFiles"') < emptyState.indexOf('for="files"'), 'Importar ZIP deve vir antes de Escolher fotos');
assert.match(emptyState, /class="btn primary" for="zipFiles"/, 'Importar ZIP deve ser o botão principal');
assert.match(emptyState, /class="btn secondary js-pick-files" for="files"/, 'Escolher fotos deve deixar de ser principal');
assert.match(app, /if \(isFreeEdition\(\) && isNativeAndroidApp\(\)\)\s*\{\s*try \{\s*assertFreeQuotaStorage\(\);/, 'validação da cota deve ficar restrita ao APK Android');
assert.match(app, /if \(isFreeEdition\(\) && isNativeAndroidApp\(\)\) \{\s*const usedToday/, 'cota de exportação deve ficar restrita ao APK Android');
assert.equal((app.match(/recordFreePhotosProcessed\(1\)/g) || []).length, 2);
assert.equal((app.match(/isFreeEdition\(\) && isNativeAndroidApp\(\)\) recordFreePhotosProcessed\(1\)/g) || []).length, 2, 'registro de uso deve ficar restrito ao APK Android');
assert.equal(CHANGELOG[0]?.version, APP_VERSION, 'a entrada mais recente do changelog deve corresponder à versão oficial');
assert.equal(CHANGELOG[0]?.build, APP_BUILD, 'a entrada mais recente do changelog deve corresponder ao build oficial');
assert.match(sw, new RegExp(`photokairos-shell-v${APP_BUILD}(?!\\d)`));
assert.match(sw, new RegExp(`photokairos-assets-v${APP_BUILD}(?!\\d)`));
console.log('OK: Importar ZIP é a opção principal e a cota Free permanece apenas no APK Android.');
