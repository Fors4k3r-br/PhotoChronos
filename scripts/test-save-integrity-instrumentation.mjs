import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/css/style.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

assert.match(app, /const isWebFileSystemAccess = !isNativeAndroid && typeof handle\.getFile === 'function'/);
assert.match(app, /phase: 'write-closed'/);
assert.match(app, /phase: 'readback-1'/);
assert.match(app, /phase: 'readback-2'/);
assert.match(app, /phase: 'readback-stability'/);
assert.match(app, /!firstIntegrity\.matches \|\| !secondIntegrity\.matches \|\| !stability\.matches/);
assert.match(app, /firstReadMatchesExpected/);
assert.match(app, /secondReadMatchesExpected/);
assert.match(css, /#toast \.toast-message,\s*\.toast \.toast-message/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.match(app, /setTimeout\(hideToast, 1800\)/);
assert.ok(html.indexOf('Pasta de destino') < html.indexOf('Nome dos arquivos'));

console.log('OK: instrumentação de duas leituras no PWA, estabilidade do readback, CSS de referência, toast de 1800 ms e ordem da guia Salvar.');
