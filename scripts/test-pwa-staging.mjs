import assert from 'node:assert/strict';
import { stageGalleryFile, readStagedGalleryFile, removeStagedGalleryFile } from '../src/js/galleryStore.js';

const files = new Map();
const directory = {
  async getFileHandle(key) {
    return {
      async createWritable() {
        let pending = null;
        return {
          async write(value) { pending = new Blob([value]); },
          async close() { files.set(key, pending); },
          async abort() { pending = null; }
        };
      },
      async getFile() {
        const blob = files.get(key);
        if (!blob) throw new Error('Arquivo temporário inexistente');
        return new File([blob], key, { type: 'image/jpeg' });
      }
    };
  },
  async removeEntry(key) { files.delete(key); }
};

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { storage: { async getDirectory() { return { async getDirectoryHandle() { return directory; } }; } } }
});

for (const [source, id] of [['files', 'file-picker'], ['folder', 'folder-picker'], ['gallery', 'gallery-picker']]) {
  const originalBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2, 3, 0xff, 0xd9]);
  const original = new File([originalBytes], `${source}.jpg`, { type: 'image/jpeg', lastModified: 123 });
  const stagedRef = await stageGalleryFile(id, original);
  assert.equal(stagedRef.backend, 'opfs');
  const staged = await readStagedGalleryFile(stagedRef, {
    name: original.name, type: original.type, lastModified: original.lastModified, size: original.size
  });
  assert.ok(staged);
  assert.equal(staged.size, original.size);
  assert.deepEqual(new Uint8Array(await staged.arrayBuffer()), originalBytes, `bytes devem permanecer idênticos para source=${source}`);
  await removeStagedGalleryFile(stagedRef);
  assert.equal(files.has(id), false, `temporário deve ser removido para source=${source}`);
}

console.log('OK: staging OPFS e integridade byte a byte para Escolher arquivo, Escolher pasta e Escolher da galeria; limpeza validada.');
