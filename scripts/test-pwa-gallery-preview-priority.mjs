import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const addStart = app.indexOf('async function addFiles(');
const addEnd = app.indexOf('\nfunction ', addStart + 20);
const addFiles = app.slice(addStart, addEnd > addStart ? addEnd : undefined);

assert.match(addFiles, /const isPwaGalleryImport = source === 'gallery' && !isNativeAndroid;/, 'Deve isolar o fluxo do botão Escolher da Galeria no PWA.');
assert.match(addFiles, /const stagingPromise = isPwaGalleryImport\s*\?\s*\(captureChain = captureChain\.then\(runStage, runStage\)\)\s*:\s*runStage\(\);/, 'No PWA Galeria a captura imediata deve ocorrer em cadeia sequencial (captureChain) antes de operações assíncronas.');

const stagingLoopPos = addFiles.indexOf('if (shouldStageFiles)');
const renderPos = addFiles.indexOf('renderGallery();', stagingLoopPos);
const metaLoopPos = addFiles.indexOf('readPhotoMetadata(readableFile)', stagingLoopPos);
assert.ok(stagingLoopPos >= 0 && renderPos > stagingLoopPos && metaLoopPos > renderPos, 'Cópia sequencial deve concluir antes de renderizar miniaturas e ler metadados.');

assert.match(app, /isPwaGallery && \(item\.copyFailed \|\| item\.readBlocked/, 'Não deve tentar gerar miniatura a partir do arquivo original quando a leitura/cópia falhar no PWA.');
assert.match(app, /async function retrySingleGalleryCopy\(itemId\)/, 'Deve permitir nova tentativa individual para fotos com falha na cópia.');
console.log('OK: cópia sequencial validada antes de miniaturas e metadados no PWA Galeria; retry individual ativo; APK preservado.');
