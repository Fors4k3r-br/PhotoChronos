import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const freeWorkflow = await readFile(new URL('../.github/workflows/android_free.yml', import.meta.url), 'utf8');
const proWorkflow = await readFile(new URL('../.github/workflows/android.yml', import.meta.url), 'utf8');

assert.match(app, /appPlugin\.addListener\('backButton'/);
assert.match(app, /appPlugin\?\.exitApp\?\.\(\)/);
assert.match(app, /homeView \|\| state\.step === 1/);
assert.match(app, /allSucceeded\) nextBtn\?\.click\(\)/);
assert.match(app, /else backBtn\?\.click\(\)/);
assert.match(app, /if \(state\.step === 4\)[\s\S]*?goTo\(3\)/);
assert.match(app, /if \(!isNativeAndroid\)[\s\S]*?window\.location\.reload\(\)/);
assert.match(app, /sessionStorage\.setItem\(NEW_SESSION_RELOAD_KEY, '1'\)/);
assert.match(app, /if \(activatePhotosAfterReload\) goTo\(1\)/);
assert.match(app, /PLATFORM_ID !== Platform\.ANDROID_PWA\) return/);
assert.match(app, /onEvent\(window, 'popstate'/);
assert.match(html, /dataset\.theme = theme/);
assert.ok(html.indexOf('dataset.theme = theme') < html.indexOf('rel="stylesheet"'));
assert.match(freeWorkflow, /@capacitor\/app@7\.0\.1/);
assert.match(proWorkflow, /@capacitor\/app@7\.0\.1/);

console.log('OK: botão Voltar contextual, saída por duplo toque, integração PWA/APK, reload PWA com retorno a Fotos e tema antecipado verificados.');
