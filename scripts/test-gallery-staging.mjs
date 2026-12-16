import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pickNativeAndroidMedia } from '../src/js/platform/fileAccess.js';

const nativePlugin = await readFile(new URL('../android-saf-bridge/PhotoChronosSAFPlugin.java', import.meta.url), 'utf8');
const pickMethod = nativePlugin.match(/public void pickMedia\(PluginCall call\) \{([\s\S]*?)\n    \}/)?.[1] || '';
assert.match(pickMethod, /MediaStore\.ACTION_PICK_IMAGES/, 'Android 13+ deve abrir o Photo Picker do sistema');
assert.doesNotMatch(pickMethod, /Intent\.ACTION_OPEN_DOCUMENT/, 'a seleção da galeria não deve abrir DocumentsUI');
assert.match(pickMethod, /EXTRA_PICK_IMAGES_MAX/, 'o seletor nativo deve permitir seleção múltipla limitada');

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
