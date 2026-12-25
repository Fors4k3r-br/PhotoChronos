import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const changelog = fs.readFileSync(new URL('../changelog.js', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
assert.match(app, /standardDurations = \{ success: 1200, info: 2000, warning: 2500, error: 3000 \}/);
assert.doesNotMatch(app, /toast\('Carregando anúncio…'/);
assert.doesNotMatch(app, /Extraindo fotos do ZIP/);
assert.doesNotMatch(app, /Lendo e verificando o arquivo ZIP/);
assert.match(changelog, /version: '0\.6\.99'/);
assert.match(sw, /photokairos-shell-v99/);
assert.match(sw, /photokairos-assets-v99/);
console.log('OK: política de duração dos toasts, remoção dos avisos redundantes e cache v99.');
