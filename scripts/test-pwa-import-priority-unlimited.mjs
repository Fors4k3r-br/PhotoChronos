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
assert.match(app, /if \(pendingCount && isFreeEdition\(\) && isNativeAndroidApp\(\)\) \{\s*try \{ quota = await account.authorize\(\)/);
assert.equal((app.match(/account\.authorize\(\)/g) || []).length, 1);
assert.equal((app.match(/await quota\.reserve\(\)/g) || []).length, 2);
assert.equal((app.match(/await quota\.finish\(reservation, saved\)/g) || []).length, 2);
assert.doesNotMatch(app, /recordFreePhotosProcessed|showFreeRewardedAd|initializeFreeAdConsent|assertFreeQuotaStorage/);
assert.equal(CHANGELOG[0]?.version, APP_VERSION, 'a entrada mais recente do changelog deve corresponder à versão oficial');
assert.equal(CHANGELOG[0]?.build, APP_BUILD, 'a entrada mais recente do changelog deve corresponder ao build oficial');
assert.match(sw, new RegExp(`photokairos-shell-v${APP_BUILD}(?!\\d)`));
assert.match(sw, new RegExp(`photokairos-assets-v${APP_BUILD}(?!\\d)`));
console.log('OK: Importar ZIP é a opção principal e a cota Free permanece apenas no APK Android.');
