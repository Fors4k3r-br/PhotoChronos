import assert from 'node:assert/strict';
import { readSafFile, overwriteTargetFile, writeSafFile } from '../src/js/platform/fileAccess.js';

const encode = bytes => Buffer.from(bytes).toString('base64');
const decode = value => new Uint8Array(Buffer.from(value, 'base64'));
let bridge;
globalThis.window = { PhotoChronosSAF: new Proxy({}, { get: (_target, key) => bridge?.[key] }) };

function makeReadBridge(bytes, { reportedSize = bytes.length, truncateAt = bytes.length, eofOverride = null } = {}) {
  let offset = 0;
  return {
    async beginReadFile() { offset = 0; return { sessionId: 'read-1', size: reportedSize, lastModified: 1 }; },
    async readFileChunk({ length }) {
      const end = Math.min(offset + length, truncateAt, bytes.length);
      const chunk = bytes.slice(offset, end);
      offset = end;
      const eof = eofOverride === null ? offset >= Math.min(truncateAt, bytes.length) : eofOverride;
      return { base64: encode(chunk), bytesRead: chunk.length, eof };
    },
    async finishReadFile() { return { ok: true }; }
  };
}

const source = new Uint8Array([1, 2, 3, 4, 5, 6]);
bridge = makeReadBridge(source);
const read = await readSafFile('content://photo/1', { name: 'a.jpg', size: source.length });
assert.equal(read.size, source.length, 'leitura completa deve preservar o tamanho esperado');

bridge = makeReadBridge(source, { reportedSize: source.length, truncateAt: 4 });
await assert.rejects(
  () => readSafFile('content://photo/1', { name: 'a.jpg', size: source.length }),
  /Leitura SAF incompleta/
);

bridge = makeReadBridge(source, { reportedSize: -1, eofOverride: false });
await assert.rejects(
  () => readSafFile('content://photo/1', { name: 'a.jpg' }),
  /sem sinalizar o fim do arquivo/
);

const replacement = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2]);
let written = [];
let readOffset = 0;
bridge = {
  async beginWriteFile({ expectedBytes }) { assert.equal(expectedBytes, replacement.length); written = []; return { sessionId: 'write-1' }; },
  async writeFileChunk({ base64 }) { const bytes = decode(base64); written.push(...bytes); return { ok: true, bytesWritten: bytes.length }; },
  async finishWriteFile() { assert.deepEqual(written, [...replacement]); return { ok: true }; },
  async abortWriteFile() { return { ok: true }; },
  async beginReadFile() { readOffset = 0; return { sessionId: 'read-after-write', size: replacement.length, lastModified: 2 }; },
  async readFileChunk({ length }) {
    const chunk = replacement.slice(readOffset, Math.min(readOffset + length, replacement.length));
    readOffset += chunk.length;
    return { base64: encode(chunk), bytesRead: chunk.length, eof: readOffset >= replacement.length };
  },
  async finishReadFile() { readOffset = 0; return { ok: true }; }
};
const oldFile = new Blob([new Uint8Array([1, 1, 1])], { type: 'image/jpeg' });
const newFile = new Blob([replacement], { type: 'image/jpeg' });
const reread = await overwriteTargetFile(
  { safUri: 'content://photo/2', file: Object.assign(oldFile, { name: 'replace.jpg', lastModified: 1 }) },
  newFile,
  newFile
);
assert.equal(reread.size, replacement.length, 'readback após substituição deve validar o tamanho novo, não o tamanho antigo');

let aborted = 0;
let finished = 0;
bridge = {
  async beginWriteFile() { return { sessionId: 'cancel-1' }; },
  async writeFileChunk() { throw new Error('não deveria enviar bloco após cancelamento'); },
  async finishWriteFile() { finished++; return { ok: true }; },
  async abortWriteFile() { aborted++; return { ok: true }; }
};
await assert.rejects(
  () => writeSafFile('content://photo/3', new Blob([replacement]), 'image/jpeg', { shouldCancel: () => true }),
  /cancelada pelo usuário/
);
assert.equal(aborted, 1, 'cancelamento deve abortar a sessão SAF');
assert.equal(finished, 0, 'sessão cancelada não pode ser finalizada');

console.log('OK: leitura SAF completa, truncamento detectado, EOF inconsistente rejeitado, readback com tamanho alterado e cancelamento com abort.');
