import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const freeWorkflow = await readFile(new URL('../.github/workflows/android_free.yml', import.meta.url), 'utf8');
const proWorkflow = await readFile(new URL('../.github/workflows/android.yml', import.meta.url), 'utf8');

assert.match(app, /appPlugin\.addListener\('backButton'/s);
assert.match(app, /typeof appPlugin\?\.exitApp === 'function'/);
assert.match(app, /homeView \|\| state\.step === 1/);
assert.match(app, /allSucceeded\) nextBtn\?\.click\(\)/);
assert.match(app, /else backBtn\?\.click\(\)/);
assert.match(app, /if \(state\.step === 4\)[\s\S]*?goTo\(3\)/);
assert.match(app, /if \(!isNativeAndroid\)[\s\S]*?window\.location\.reload\(\)/);
assert.match(app, /sessionStorage\.setItem\(NEW_SESSION_RELOAD_KEY, '1'\)/);
assert.match(app, /if \(activatePhotosAfterReload\) goTo\(1\)/);
assert.match(app, /PLATFORM_ID !== Platform\.ANDROID_PWA\) return/);
assert.match(app, /onEvent\(window, 'popstate'/);
assert.match(app, /const EXIT_DOUBLE_TAP_MS = 1500/);
assert.match(app, /function toast\(message, kind = 'info', durationMs = 1800\)/);
assert.match(app, /setTimeout\(hideToast, Math\.max\(0, Number\(durationMs\) \|\| 1800\)\)/);
assert.match(app, /event\?\.isTrusted/);
assert.match(app, /\['pointerup', 'touchend', 'click', 'keydown'\]/);
assert.match(app, /let backTrapArmed = false/);
assert.match(app, /if \(backTrapArmed\) return/);
assert.match(app, /backTrapArmed = false; \/\/ o navegador acabou de consumir a única entrada/);
assert.match(app, /if \(result !== 'exit'\) \{[\s\S]*?armBackTrap\(\)/);
assert.match(app, /if \(result !== 'exit'\)/);
assert.match(app, /toast\('Toque novamente em Voltar para fechar o aplicativo\.', 'info', EXIT_DOUBLE_TAP_MS\)/);

assert.match(html, /dataset\.theme = theme/);
assert.ok(html.indexOf('dataset.theme = theme') < html.indexOf('rel="stylesheet"'));
assert.match(freeWorkflow, /npm pkg set[^\n]*dependencies\.@capacitor\/app=7\.0\.1/);
assert.match(proWorkflow, /npm pkg set[^\n]*dependencies\.@capacitor\/app=7\.0\.1/);
assert.match(freeWorkflow, /grep -qi 'AppPlugin' \"\$PLUGINS_JSON\"/);
assert.match(proWorkflow, /grep -qi 'AppPlugin' \"\$PLUGINS_JSON\"/);
assert.match(app, /Plugin Capacitor App ausente/);
assert.match(app, /window\.__photoKairosBackButtonListener = listener/);
const css = await readFile(new URL('../src/css/style.css', import.meta.url), 'utf8');
assert.match(css, /html\.capacitor-android \.app-header \{ padding-top: 14px; \}/);

console.log('OK: botão Voltar contextual, saída por duplo toque, integração PWA/APK, reload PWA com retorno a Fotos e tema antecipado verificados.');
