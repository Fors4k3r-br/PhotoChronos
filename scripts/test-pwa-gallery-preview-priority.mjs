import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const addStart = app.indexOf('async function addFiles(');
const addEnd = app.indexOf('\nfunction ', addStart + 20);
const addFiles = app.slice(addStart, addEnd > addStart ? addEnd : undefined);

assert.match(addFiles, /const isPwaGalleryImport = source === 'gallery' && !isNativeAndroid;/, 'Deve isolar o fluxo do botão Escolher da Galeria no PWA.');
assert.match(addFiles, /const stagingPromise = isPwaGalleryImport\s*\?\s*\(i === 0 \? \(captureChain = runStage\(\)\) : \(captureChain = captureChain\.then\(runStage, runStage\)\)\)\s*:\s*runStage\(\);/, 'No PWA Galeria a primeira captura começa imediatamente e as seguintes ocorrem em cadeia sequencial.');

const stagingLoopPos = addFiles.indexOf('if (shouldStageFiles)');
const renderPos = addFiles.indexOf('renderGallery();', stagingLoopPos);
const metaLoopPos = addFiles.indexOf('readPhotoMetadata(readableFile)', stagingLoopPos);
assert.ok(stagingLoopPos >= 0 && renderPos > stagingLoopPos && metaLoopPos > renderPos, 'Cópia sequencial deve concluir antes de renderizar miniaturas e ler metadados.');

assert.match(app, /isPwaGallery && \(item\.copyFailed \|\| item\.readBlocked/, 'Não deve tentar gerar miniatura a partir do arquivo original quando a leitura/cópia falhar no PWA.');
assert.match(app, /async function retrySingleGalleryCopy\(itemId\)/, 'Deve permitir nova tentativa individual para fotos com falha na cópia.');
assert.match(addFiles, /item\.copyStatus = 'success'/, 'Deve marcar cada arquivo com cópia validada como sucesso.');
assert.match(addFiles, /item\.copyStatus = 'failed'/, 'Deve marcar individualmente a falha de cópia.');
assert.match(addFiles, /item\.requiresStaging && !\(item\.source === 'gallery' && !isNativeAndroid\)/, 'A comparação com GPS original deve ser ignorada na galeria PWA.');
assert.match(addFiles, /item\.gpsStatus === 'redacted' && item\.source !== 'gallery'/, 'A comparação ExifTool com o original deve ser ignorada na galeria PWA.');
console.log('OK: cópia sequencial validada antes de miniaturas e metadados no PWA Galeria; retry individual ativo; APK preservado.');
