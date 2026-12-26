import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION, APP_BUILD, CHANGELOG } from '../changelog.js';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
assert.match(app, /standardDurations = \{ success: 1200, info: 2000, warning: 2500, error: 3000 \}/);
assert.doesNotMatch(app, /toast\('Carregando anúncio…'/);
assert.doesNotMatch(app, /Extraindo fotos do ZIP/);
assert.doesNotMatch(app, /Lendo e verificando o arquivo ZIP/);
assert.equal(CHANGELOG[0]?.version, APP_VERSION, 'a entrada mais recente do changelog deve corresponder à versão oficial');
assert.equal(CHANGELOG[0]?.build, APP_BUILD, 'a entrada mais recente do changelog deve corresponder ao build oficial');
assert.match(sw, new RegExp(`photokairos-shell-v${APP_BUILD}(?!\\d)`));
assert.match(sw, new RegExp(`photokairos-assets-v${APP_BUILD}(?!\\d)`));
console.log(`OK: política de duração dos toasts, remoção dos avisos redundantes e cache v${APP_BUILD} (${APP_VERSION}).`);
