import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const primeStart = app.indexOf('function primeGalleryThumbnail(item)');
const primeEnd = app.indexOf('function createLazyThumbImage(item', primeStart);
assert.ok(primeStart >= 0 && primeEnd > primeStart, 'A função de prioridade da miniatura deve existir.');
const prime = app.slice(primeStart, primeEnd);
assert.match(prime, /URL\.createObjectURL\(item\.file\)/, 'A URL da foto original deve ser criada antes do staging.');
assert.match(prime, /warmup\.src = item\.thumbnailUrl/, 'A decodificação da miniatura deve começar imediatamente.');
assert.match(prime, /item\.previewWarmupSucceeded = true/, 'O sucesso da prévia antecipada deve ser preservado.');

const addStart = app.indexOf('async function addFiles(');
const addEnd = app.indexOf('\nfunction ', addStart + 20);
const addFiles = app.slice(addStart, addEnd > addStart ? addEnd : undefined);
const primeCall = addFiles.indexOf('primeGalleryThumbnail(firstPreviewable)');
const stagingCall = addFiles.indexOf('stageGalleryFile(');
assert.ok(primeCall >= 0 && stagingCall > primeCall, 'A primeira prévia deve ser iniciada antes de stageGalleryFile().');
assert.match(addFiles.slice(0, stagingCall), /source === 'gallery' && !isNativeAndroid/, 'A alteração deve ficar restrita à galeria no PWA.');

assert.match(app, /!item\.previewWarmupSucceeded\)\s*\{/, 'A falha de staging não deve descartar uma miniatura já decodificada.');
assert.match(app, /prioritizeThumbnail\) \? 'lazy' : 'eager'/, 'A primeira miniatura deve carregar sem lazy loading.');
console.log('OK: primeira miniatura pré-carregada antes do staging no Android PWA; prioridade eager; APK preservado.');
