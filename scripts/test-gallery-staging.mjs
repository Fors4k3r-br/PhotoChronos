import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pickNativeAndroidMedia } from '../src/js/platform/fileAccess.js';

const nativePlugin = await readFile(new URL('../android-saf-bridge/PhotoChronosSAFPlugin.java', import.meta.url), 'utf8');
const fileAccessSource = await readFile(new URL('../src/js/platform/fileAccess.js', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const pickMethod = nativePlugin.match(/public void pickMedia\(PluginCall call\) \{([\s\S]*?)\n    \}/)?.[1] || '';
assert.match(pickMethod, /MediaStore\.ACTION_PICK_IMAGES/, 'Android 13+ deve abrir o Photo Picker do sistema');
assert.doesNotMatch(pickMethod, /Intent\.ACTION_OPEN_DOCUMENT/, 'a seleção da galeria não deve abrir DocumentsUI');
assert.match(pickMethod, /EXTRA_PICK_IMAGES_MAX/, 'o seletor nativo deve permitir seleção múltipla limitada');
assert.match(pickMethod, /android\.provider\.extra\.REQUEST_LOCATION_METADATA_ACCESS/, 'o Photo Picker deve solicitar explicitamente os metadados de localização');
const stageMethod = nativePlugin.match(/public void stageMediaToCache\(PluginCall call\) \{([\s\S]*?)\n    \}/)?.[1] || '';
assert.match(stageMethod, /uriPath\.startsWith\("\/picker\/"\)/, 'URIs do Photo Picker devem ser reconhecidas antes do tratamento MediaStore comum');
assert.match(stageMethod, /photo-picker-uri-location-metadata-requested/, 'a URI do Photo Picker deve ser lida diretamente após solicitar os metadados GPS');
assert.match(stageMethod, /pickerLocationMetadataRequested/, 'o resultado deve diagnosticar a solicitação de metadados de localização');
assert.match(fileAccessSource, /pickerLocationMetadataRequested: staged\.pickerLocationMetadataRequested/, 'o diagnóstico da solicitação GPS deve chegar ao log JavaScript');
assert.match(appSource, /const shouldStageFiles = PLATFORM_POLICY\.requiresStaging \|\| \(PLATFORM_ID === Platform\.ANDROID_APK && source === 'gallery'\)/, 'todas as origens do PWA devem usar staging, preservando a regra anterior da galeria nativa');
assert.match(appSource, /const stagingPromise = isPwaGalleryImport\s*\?\s*\(i === 0 \? \(captureChain = runStage\(\)\) : \(captureChain = captureChain\.then\(runStage, runStage\)\)\)\s*:\s*runStage\(\);/, 'a primeira captura PWA deve começar imediatamente e as seguintes devem ser sequenciais, preservando a galeria nativa');
assert.match(appSource, /captureBeforeStorage: PLATFORM_POLICY\.captureBeforeStorage/, 'somente PWA deve capturar bytes antes das operações assíncronas de armazenamento');
assert.match(appSource, /if \(shouldStageFiles\) \{[\s\S]*?stageGalleryFile\(/, 'o staging deve ser iniciado para as origens abrangidas');
assert.match(appSource, /requiresStaging: PLATFORM_POLICY.requiresStaging/, 'somente itens do PWA exigem cópia temporária como fonte obrigatória');
assert.match(appSource, /if \(item\.requiresStaging\) throw new Error/, 'o PWA não pode voltar silenciosamente ao arquivo original se o staging falhar');
assert.match(appSource, /item\.stagedFile = await readStagedGalleryFile/, 'a miniatura do PWA deve usar o arquivo temporário');
assert.match(appSource, /if \(item\.stagedRef\) \{[\s\S]*?readStagedGalleryFile/, 'a leitura de metadados deve priorizar o arquivo temporário em qualquer origem');
assert.match(appSource, /item\.copyStatus = 'success'/, 'o app deve marcar explicitamente a cópia individual como concluída');
assert.match(appSource, /item\.copyStatus = 'failed'/, 'o app deve marcar explicitamente a falha de cópia individual');
assert.match(appSource, /item\.source === 'gallery' && !isNativeAndroid/, 'o fluxo PWA da galeria deve ser distinguido do APK');

const original = new Uint8Array([0xff, 0xd8, 1, 2, 3, 4, 0xff, 0xd9]);
const encode = bytes => Buffer.from(bytes).toString('base64');
let offset = 0;
const calls = [];
const bridge = {
  async pickMedia() {
    calls.push('pick');
    return { files: [{ safUri: 'content://media/original/1', name: 'foto.jpg', size: original.length, mimeType: 'image/jpeg', lastModified: 123, canWrite: true }] };
  },
  async stageMediaToCache({ uri, name }) {
    calls.push('stage');
    assert.equal(uri, 'content://media/original/1');
    assert.equal(name, 'foto.jpg');
    return { tempId: 'tmp-1', size: original.length, mimeType: 'image/jpeg', lastModified: 456, readRoute: 'test-route' };
  },
  async beginReadStagedFile({ tempId }) {
    calls.push('open-temp');
    assert.equal(tempId, 'tmp-1');
    offset = 0;
    return { sessionId: 'session-1', size: original.length };
  },
  async readFileChunk({ length }) {
    const chunk = original.slice(offset, Math.min(offset + length, original.length));
    offset += chunk.length;
    return { base64: encode(chunk), bytesRead: chunk.length, eof: offset >= original.length };
  },
  async finishReadFile({ sessionId }) { calls.push('finish-read'); assert.equal(sessionId, 'session-1'); return { ok: true }; },
  async deleteStagedFile({ tempId }) { calls.push('delete-temp'); assert.equal(tempId, 'tmp-1'); return { ok: true }; }
};

globalThis.window = {
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  PhotoChronosSAF: bridge
};

const entries = await pickNativeAndroidMedia();
assert.equal(entries.length, 1);
assert.equal(entries[0].file.name, 'foto.jpg');
assert.equal(entries[0].file.size, original.length);
assert.equal(entries[0].file.type, 'image/jpeg');
assert.equal(entries[0].safUri, 'content://media/original/1', 'URI original gravável deve ser mantida para substituição posterior');
assert.deepEqual(new Uint8Array(await entries[0].file.arrayBuffer()), original, 'bytes transferidos da cópia temporária devem ser idênticos');
assert.deepEqual(calls, ['pick', 'stage', 'open-temp', 'finish-read', 'delete-temp']);

console.log('OK: Photo Picker do sistema, seleção múltipla, cópia temporária, leitura integral validada, URI original preservada e limpeza do temporário.');
