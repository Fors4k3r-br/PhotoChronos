import assert from 'node:assert/strict';
import { stageGalleryFile, readStagedGalleryFile, removeStagedGalleryFile, invalidateStagedGalleryOperations } from '../src/js/galleryStore.js';

const files = new Map();
const operationOrder = [];
let corruptNextWrite = false;
const directory = {
  async getFileHandle(key) {
    return {
      async createWritable() {
        let pending = null;
        return {
          async write(value) { pending = new Blob([value]); },
          async close() {
            if (corruptNextWrite) {
              corruptNextWrite = false;
              const bytes = new Uint8Array(await pending.arrayBuffer());
              bytes[bytes.length - 1] ^= 0x01;
              pending = new Blob([bytes]);
            }
            files.set(key, pending);
          },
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
  value: { storage: { async getDirectory() { operationOrder.push('storage-directory'); return { async getDirectoryHandle() { return directory; } }; } } }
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


// A captura PWA deve ler o File antes de consultar/criar o diretório OPFS.
const earlyBytes = Uint8Array.from([0xff, 0xd8, 9, 8, 7, 0xff, 0xd9]);
const earlyFile = new File([earlyBytes], 'galeria-imediata.jpg', { type: 'image/jpeg', lastModified: 456 });
const diagnosticStages = [];
const originalArrayBuffer = earlyFile.arrayBuffer.bind(earlyFile);
earlyFile.arrayBuffer = async () => { operationOrder.push('file-bytes-read'); return originalArrayBuffer(); };
operationOrder.length = 0;
let callbackBlob = null;
const earlyPromise = stageGalleryFile('gallery-immediate', earlyFile, stage => diagnosticStages.push(stage), {
  captureBeforeStorage: true,
  onPreviewBlob: blob => { callbackBlob = blob; operationOrder.push('preview-blob-ready'); }
});
assert.ok(operationOrder.indexOf('file-bytes-read') >= 0, 'a primeira leitura deve começar sincronicamente antes de stageGalleryFile devolver o controle');
const earlyRef = await earlyPromise;
assert.ok(operationOrder.indexOf('file-bytes-read') >= 0);
assert.ok(operationOrder.indexOf('file-bytes-read') < operationOrder.indexOf('storage-directory'), 'a leitura do arquivo deve acontecer antes de qualquer acesso ao OPFS');
assert.ok(operationOrder.indexOf('preview-blob-ready') < operationOrder.indexOf('storage-directory'), 'o Blob de prévia deve ficar disponível antes do round-trip de armazenamento');
assert.ok(callbackBlob instanceof Blob, 'o callback deve expor o Blob capturado em memória');
assert.ok(diagnosticStages.includes('immediate-capture-complete'));
assert.ok(earlyRef.previewBlob instanceof Blob, 'o staging PWA deve devolver Blob de prévia criado dos bytes capturados');
assert.equal(earlyRef.previewBlob.size, earlyFile.size, 'o Blob de prévia deve ter o tamanho integral');
assert.deepEqual(new Uint8Array(await earlyRef.previewBlob.arrayBuffer()), earlyBytes, 'o Blob de prévia deve reutilizar exatamente os bytes capturados');
const earlyStaged = await readStagedGalleryFile(earlyRef, { name: earlyFile.name, type: earlyFile.type, size: earlyFile.size, lastModified: earlyFile.lastModified });
assert.deepEqual(new Uint8Array(await earlyStaged.arrayBuffer()), earlyBytes, 'a cópia PWA deve preservar exatamente os bytes capturados');
await removeStagedGalleryFile(earlyRef);


// A confirmação do cache deve comparar todos os bytes capturados, não apenas tamanho/cabeçalho.
const mismatchBytes = Uint8Array.from([0xff, 0xd8, 0x10, 0x20, 0x30, 0xff, 0xd9]);
const mismatchFile = new File([mismatchBytes], 'byte-a-byte.jpg', { type: 'image/jpeg' });
const mismatchStages = [];
corruptNextWrite = true;
const mismatchRef = await stageGalleryFile('gallery-byte-compare', mismatchFile, (stage, details) => mismatchStages.push({ stage, details }), { captureBeforeStorage: true });
assert.ok(mismatchStages.some(x => x.stage === 'opfs-file-write-failure' && /diverge dos bytes capturados/.test(x.details?.errorMessage || '')), 'a divergência em qualquer byte deve ser detectada na validação de confirmação');
assert.equal(mismatchRef.backend, 'opfs', 'deve recuperar a gravação usando os bytes capturados, sem reler o original');
const mismatchStaged = await readStagedGalleryFile(mismatchRef, { name: mismatchFile.name, type: mismatchFile.type, size: mismatchFile.size });
assert.deepEqual(new Uint8Array(await mismatchStaged.arrayBuffer()), mismatchBytes, 'o fallback deve armazenar exatamente os bytes originais capturados');
await removeStagedGalleryFile(mismatchRef);

// Mesmo que o app solicite staging de vários itens de uma vez, as leituras
// iniciais dos File do Photo Picker devem ocorrer uma por vez.
let activeReads = 0;
let maxActiveReads = 0;
const makeQueuedFile = name => {
  const file = new File([Uint8Array.from([1, 2, 3, 4])], name, { type: 'image/jpeg' });
  const read = file.arrayBuffer.bind(file);
  file.arrayBuffer = async () => {
    activeReads++;
    maxActiveReads = Math.max(maxActiveReads, activeReads);
    await new Promise(resolve => setTimeout(resolve, 8));
    try { return await read(); } finally { activeReads--; }
  };
  return file;
};
const queuedA = makeQueuedFile('fila-a.jpg');
const queuedB = makeQueuedFile('fila-b.jpg');
const [queuedRefA, queuedRefB] = await Promise.all([
  stageGalleryFile('gallery-queue-a', queuedA, undefined, { captureBeforeStorage: true }),
  stageGalleryFile('gallery-queue-b', queuedB, undefined, { captureBeforeStorage: true })
]);
assert.equal(maxActiveReads, 1, 'as leituras iniciais de arquivos PWA devem ser serializadas');
assert.ok(queuedRefA.previewBlob instanceof Blob && queuedRefB.previewBlob instanceof Blob);
await removeStagedGalleryFile(queuedRefA);
await removeStagedGalleryFile(queuedRefB);

// Cada seleção da Galeria PWA ignora a fila global herdada de seleções
// anteriores: o primeiro arrayBuffer deve ser disparado no mesmo stack.
let firstSelectionReadStarted = false;
const nextSelectionFile = new File([Uint8Array.from([9, 8, 7, 6])], 'nova-selecao.jpg', { type: 'image/jpeg' });
const nextSelectionRead = nextSelectionFile.arrayBuffer.bind(nextSelectionFile);
nextSelectionFile.arrayBuffer = async () => { firstSelectionReadStarted = true; return nextSelectionRead(); };
const nextSelectionPromise = stageGalleryFile('gallery-next-selection', nextSelectionFile, undefined, {
  captureBeforeStorage: true,
  bypassCaptureQueue: true
});
assert.equal(firstSelectionReadStarted, true, 'o primeiro arquivo de uma nova seleção da Galeria PWA deve iniciar arrayBuffer no mesmo stack, sem aguardar a fila global');
const nextSelectionRef = await nextSelectionPromise;
assert.ok(nextSelectionRef.previewBlob instanceof Blob);
await removeStagedGalleryFile(nextSelectionRef);

console.log('OK: staging OPFS/IDB, captura imediata por seleção, fila serial para demais origens, validação byte a byte, fallback e limpeza.');


// Uma captura antiga pendente não deve bloquear a importação de ZIP, e a
// invalidação de sessão deve impedir que a captura antiga grave no cache.
let releaseOldRead;
const oldBytes = Uint8Array.from([0xff, 0xd8, 0x31, 0x32, 0xff, 0xd9]);
const oldFile = new File([oldBytes], 'sessao-anterior.jpg', { type: 'image/jpeg' });
oldFile.arrayBuffer = () => new Promise(resolve => { releaseOldRead = () => resolve(oldBytes.buffer.slice(0)); });
const oldStage = stageGalleryFile('old-session-pending', oldFile, undefined, {
  captureBeforeStorage: true, sessionGuard: true
});
await Promise.resolve();
assert.equal(typeof releaseOldRead, 'function', 'a leitura antiga deve estar pendente na fila global');
const zipBytes = Uint8Array.from([0xff, 0xd8, 0x41, 0x42, 0xff, 0xd9]);
const zipFile = new File([zipBytes], 'zip-session.jpg', { type: 'image/jpeg' });
const zipStage = await stageGalleryFile('zip-bypasses-old-queue', zipFile, undefined, {
  captureBeforeStorage: true, bypassCaptureQueue: true, sessionGuard: true
});
assert.equal(zipStage.backend, 'opfs', 'a importação ZIP deve completar sem aguardar a captura antiga');
invalidateStagedGalleryOperations();
releaseOldRead();
await assert.rejects(oldStage, error => error?.name === 'AbortError', 'a captura da sessão anterior deve ser invalidada');
assert.equal(files.has('old-session-pending'), false, 'a captura antiga não pode deixar arquivo no OPFS após Nova sessão');
await removeStagedGalleryFile(zipStage);

// Depois da invalidação, a fila global deve aceitar imediatamente uma nova captura.
const nextBytes = Uint8Array.from([0xff, 0xd8, 0x51, 0x52, 0xff, 0xd9]);
const nextFile = new File([nextBytes], 'sessao-nova.jpg', { type: 'image/jpeg' });
const nextStage = await stageGalleryFile('new-session-file', nextFile, undefined, {
  captureBeforeStorage: true, sessionGuard: true
});
assert.equal(nextStage.backend, 'opfs');
await removeStagedGalleryFile(nextStage);
console.log('OK: ZIP não aguarda fila antiga; Nova sessão invalida staging pendente e permite nova captura sem contaminação.');
