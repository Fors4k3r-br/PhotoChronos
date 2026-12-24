const OPFS_DIR_NAME = 'photokairos-gallery-staging';
const IDB_NAME = 'photokairos-gallery-staging-db';
const IDB_STORE = 'files';

let idbPromise = null;
let pwaCaptureQueue = null;
let stagingGeneration = 0;

function assertStagingGeneration(generation, enabled) {
  if (enabled && generation !== stagingGeneration) {
    const error = new Error('Operação de cópia temporária cancelada porque uma nova sessão foi iniciada.');
    error.name = 'AbortError';
    throw error;
  }
}

// Invalida leituras enfileiradas e gravações temporárias de sessões anteriores.
export function invalidateStagedGalleryOperations() {
  stagingGeneration += 1;
  pwaCaptureQueue = null;
}

// A primeira leitura começa no próprio tick do change; as seguintes entram
// em fila e só começam depois que os bytes anteriores estiverem em memória.
function captureFileBytesQueued(file, onDiagnostic) {
  const capture = pwaCaptureQueue
    ? pwaCaptureQueue.then(() => readFileBytes(file, onDiagnostic))
    : readFileBytes(file, onDiagnostic);
  pwaCaptureQueue = capture.then(() => undefined, () => undefined);
  return capture;
}

function openFallbackDb() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return idbPromise;
}

async function getOpfsDir() {
  if (!navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
  } catch {
    return null;
  }
}

function emitDiagnostic(onDiagnostic, stage, details = {}) {
  try { onDiagnostic?.(stage, details); } catch {}
}

function elapsed(start) {
  return Math.round((performance.now() - start) * 10) / 10;
}

function validateStagedBinaryContent(bytes, expectedSize, fileName = '', expectedBytes = null) {
  if (!bytes || bytes.byteLength <= 0 || bytes.byteLength !== expectedSize) {
    throw new Error(`Cópia temporária incompleta (${bytes?.byteLength ?? 0} de ${expectedSize} bytes).`);
  }
  const probe = new Uint8Array(bytes, 0, Math.min(32, bytes.byteLength));
  let hasNonZeroByte = false;
  for (let i = 0; i < probe.length; i++) {
    if (probe[i] !== 0) {
      hasNonZeroByte = true;
      break;
    }
  }
  if (!hasNonZeroByte) {
    throw new Error(`Conteúdo inválido ou vazio na cópia temporária (${fileName || 'arquivo'}).`);
  }
  if (expectedBytes) {
    const expected = expectedBytes instanceof Uint8Array ? expectedBytes : new Uint8Array(expectedBytes);
    const actual = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (actual.byteLength !== expected.byteLength) {
      throw new Error(`A cópia temporária tem tamanho diferente dos bytes capturados (${actual.byteLength}/${expected.byteLength}).`);
    }
    // Confirma a igualdade integral, não apenas o tamanho ou uma amostra inicial.
    for (let offset = 0; offset < actual.byteLength; offset += 65536) {
      const end = Math.min(offset + 65536, actual.byteLength);
      for (let i = offset; i < end; i++) {
        if (actual[i] !== expected[i]) {
          throw new Error(`A cópia temporária diverge dos bytes capturados no deslocamento ${i}.`);
        }
      }
    }
  }
}

async function readFileBytes(file, onDiagnostic) {
  const started = performance.now();
  let arrayBufferError = null;
  emitDiagnostic(onDiagnostic, 'arraybuffer-start', { fileSize: file.size });
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) throw new Error(`Leitura incompleta (${bytes.byteLength}/${file.size}).`);
    emitDiagnostic(onDiagnostic, 'arraybuffer-success', { durationMs: elapsed(started), bytesRead: bytes.byteLength, sizeMatches: true, stagedBackend: 'arraybuffer' });
    return bytes;
  } catch (error) {
    arrayBufferError = error;
    emitDiagnostic(onDiagnostic, 'arraybuffer-failure', { durationMs: elapsed(started), errorName: error?.name || null, errorMessage: error?.message || String(error) });
  }

  if (typeof file.stream === 'function') {
    const streamStarted = performance.now();
    emitDiagnostic(onDiagnostic, 'stream-start', { fileSize: file.size });
    try {
      const reader = file.stream().getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value?.byteLength) { chunks.push(value); total += value.byteLength; }
        }
      } finally { reader.releaseLock?.(); }
      if (total !== file.size) throw new Error(`Stream incompleto (${total}/${file.size} bytes).`);
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      emitDiagnostic(onDiagnostic, 'stream-success', { durationMs: elapsed(streamStarted), bytesRead: total, sizeMatches: true, stagedBackend: 'stream' });
      return bytes.buffer;
    } catch (streamError) {
      emitDiagnostic(onDiagnostic, 'stream-failure', { durationMs: elapsed(streamStarted), errorName: streamError?.name || null, errorMessage: streamError?.message || String(streamError) });
    }
  }

  const readerStarted = performance.now();
  emitDiagnostic(onDiagnostic, 'filereader-start');
  try {
    const bytes = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Falha ao ler o arquivo com FileReader.'));
      reader.onabort = () => reject(new Error('Leitura do arquivo cancelada.'));
      reader.readAsArrayBuffer(file);
    });
    if (bytes?.byteLength !== file.size) throw new Error(`FileReader incompleto (${bytes?.byteLength ?? 0}/${file.size}).`);
    emitDiagnostic(onDiagnostic, 'filereader-success', { durationMs: elapsed(readerStarted), bytesRead: bytes.byteLength, sizeMatches: true, stagedBackend: 'filereader' });
    return bytes;
  } catch (fileReaderError) {
    emitDiagnostic(onDiagnostic, 'filereader-failure', { durationMs: elapsed(readerStarted), errorName: fileReaderError?.name || null, errorMessage: fileReaderError?.message || String(fileReaderError) });
    const error = new Error(`Não foi possível ler o arquivo (${arrayBufferError?.name || 'arrayBuffer'}; ${fileReaderError?.name || 'FileReader'}).`);
    error.name = fileReaderError?.name || arrayBufferError?.name || 'NotReadableError';
    error.cause = fileReaderError;
    throw error;
  }
}

export async function stageGalleryFile(id, file, onDiagnostic, options = {}) {
  const totalStarted = performance.now();
  const guardedGeneration = stagingGeneration;
  const sessionGuard = options.sessionGuard === true;
  const assertCurrent = () => assertStagingGeneration(guardedGeneration, sessionGuard);
  // No PWA, captura os bytes antes de qualquer espera por OPFS/permissões.
  // O APK mantém o comportamento anterior, pois não ativa captureBeforeStorage.
  let bytes = null;
  let previewBlob = null;
  let stagedBackend = null;
  if (options.captureBeforeStorage) {
    emitDiagnostic(onDiagnostic, 'immediate-capture-start', {
      fileSize: file.size,
      captureQueueBypassed: options.bypassCaptureQueue === true
    });
    const reportCapture = (stage, details) => {
      if (details?.stagedBackend) stagedBackend = details.stagedBackend;
      emitDiagnostic(onDiagnostic, stage, details);
    };
    // O Photo Picker PWA já serializa os itens por seleção em app.js. O
    // primeiro item de cada seleção precisa chamar arrayBuffer no mesmo tick
    // do change, sem herdar a fila global de uma seleção anterior.
    bytes = await (options.bypassCaptureQueue === true
      ? readFileBytes(file, reportCapture)
      : captureFileBytesQueued(file, reportCapture));
    assertCurrent();
    if (bytes.byteLength !== file.size) {
      const error = new Error(`Leitura inicial incompleta (${bytes.byteLength} de ${file.size} bytes).`);
      error.name = 'NotReadableError';
      throw error;
    }
    previewBlob = new Blob([bytes], { type: file.type || 'application/octet-stream' });
    if (previewBlob.size !== file.size) {
      const error = new Error(`Blob de prévia incompleto (${previewBlob.size} de ${file.size} bytes).`);
      error.name = 'NotReadableError';
      throw error;
    }
    emitDiagnostic(onDiagnostic, 'immediate-capture-complete', {
      bytesRead: bytes.byteLength, sizeMatches: true, previewBlobReady: true, stagedBackend
    });
    try { options.onPreviewBlob?.(previewBlob); } catch {}
  }
  emitDiagnostic(onDiagnostic, 'staging-capabilities', {
    fileSize: file.size, fileType: file.type || null,
    hasArrayBuffer: typeof file.arrayBuffer === 'function',
    hasFileReader: typeof FileReader !== 'undefined',
    hasOpfs: typeof navigator.storage?.getDirectory === 'function'
  });
  const dirStarted = performance.now();
  const dir = await getOpfsDir();
  assertCurrent();
  emitDiagnostic(onDiagnostic, 'opfs-directory', {
    available: Boolean(dir), durationMs: elapsed(dirStarted)
  });
  let opfsError = null;

  if (dir) {
    const directStarted = performance.now();
    try {
      emitDiagnostic(onDiagnostic, bytes ? 'opfs-captured-bytes-write-start' : 'opfs-file-write-start');
      const handle = await dir.getFileHandle(id, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(bytes || file);
        emitDiagnostic(onDiagnostic, bytes ? 'opfs-captured-bytes-write-complete' : 'opfs-file-write-complete', { durationMs: elapsed(directStarted) });
        await writable.close();
        assertCurrent();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
      const verifyStarted = performance.now();
      const stored = await handle.getFile();
      assertCurrent();
      emitDiagnostic(onDiagnostic, 'opfs-file-verify', {
        durationMs: elapsed(verifyStarted), storedSize: stored.size,
        expectedSize: file.size, sizeMatches: stored.size === file.size
      });
      if (stored.size !== file.size) throw new Error(`Cópia temporária incompleta (${stored.size} de ${file.size} bytes).`);
      const storedBytes = await stored.arrayBuffer();
      validateStagedBinaryContent(storedBytes, file.size, file.name, bytes);
      emitDiagnostic(onDiagnostic, 'staging-complete', { backend: 'opfs', writeMode: bytes ? 'immediate-captured-bytes' : 'file-stream', byteForByteMatch: Boolean(bytes), totalDurationMs: elapsed(totalStarted) });
      return { backend: 'opfs', key: id, writeMode: bytes ? 'immediate-captured-bytes' : 'file-stream', previewBlob, stagedBackend };
    } catch (error) {
      if (sessionGuard && guardedGeneration !== stagingGeneration) {
        try { await dir.removeEntry(id); } catch {}
        throw error;
      }
      opfsError = error;
      emitDiagnostic(onDiagnostic, 'opfs-file-write-failure', {
        durationMs: elapsed(directStarted), errorName: error?.name || null,
        errorMessage: error?.message || String(error)
      });
      try { await dir.removeEntry(id); emitDiagnostic(onDiagnostic, 'opfs-partial-cleanup-success'); }
      catch (cleanupError) { emitDiagnostic(onDiagnostic, 'opfs-partial-cleanup-failure', { errorName: cleanupError?.name || null, errorMessage: cleanupError?.message || String(cleanupError) }); }
    }

    // Se a captura inicial já produziu bytes, reutiliza-os; nunca disputa
    // uma segunda leitura do content:// apenas porque a gravação OPFS falhou.
    try {
      if (!bytes) bytes = await readFileBytes(file, onDiagnostic);
      assertCurrent();
      const byteWriteStarted = performance.now();
      emitDiagnostic(onDiagnostic, 'opfs-bytes-write-start', { bytesToWrite: bytes.byteLength });
      const handle = await dir.getFileHandle(id, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(bytes);
        await writable.close();
        assertCurrent();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
      emitDiagnostic(onDiagnostic, 'opfs-bytes-write-complete', { durationMs: elapsed(byteWriteStarted) });
      const verifyStarted = performance.now();
      const stored = await handle.getFile();
      assertCurrent();
      emitDiagnostic(onDiagnostic, 'opfs-bytes-verify', {
        durationMs: elapsed(verifyStarted), storedSize: stored.size,
        expectedSize: file.size, sizeMatches: stored.size === file.size
      });
      if (stored.size !== file.size) throw new Error(`Cópia temporária incompleta (${stored.size} de ${file.size} bytes).`);
      const storedBytes = await stored.arrayBuffer();
      validateStagedBinaryContent(storedBytes, file.size, file.name, bytes);
      emitDiagnostic(onDiagnostic, 'staging-complete', { backend: 'opfs', writeMode: 'array-buffer-fallback', byteForByteMatch: true, totalDurationMs: elapsed(totalStarted) });
      return {
        backend: 'opfs', key: id, writeMode: 'array-buffer-fallback',
        fallbackReason: opfsError?.name || 'OPFS file-stream failed', previewBlob, stagedBackend
      };
    } catch (bufferWriteError) {
      if (sessionGuard && guardedGeneration !== stagingGeneration) {
        try { await dir.removeEntry(id); } catch {}
        throw bufferWriteError;
      }
      emitDiagnostic(onDiagnostic, 'opfs-bytes-write-failure', {
        errorName: bufferWriteError?.name || null,
        errorMessage: bufferWriteError?.message || String(bufferWriteError),
        bytesAvailable: bytes?.byteLength ?? null
      });
      try { await dir.removeEntry(id); } catch {}
      if (!bytes) opfsError = bufferWriteError;
    }
  }

  // IndexedDB é usado somente se a leitura dos bytes tiver sido possível.
  try {
    if (!bytes) bytes = await readFileBytes(file, onDiagnostic);
    assertCurrent();
    const blob = new Blob([bytes], { type: file.type || 'application/octet-stream' });
    emitDiagnostic(onDiagnostic, 'idb-write-start', { blobSize: blob.size });
    const dbStarted = performance.now();
    const db = await openFallbackDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ blob, name: file.name, type: file.type, lastModified: file.lastModified }, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Gravação temporária cancelada.'));
    });
    assertCurrent();
    emitDiagnostic(onDiagnostic, 'idb-write-complete', { durationMs: elapsed(dbStarted), blobSize: blob.size });
    if (blob.size !== file.size) throw new Error(`Cópia temporária incompleta (${blob.size} de ${file.size} bytes).`);
    assertCurrent();
    const confirmedRecord = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!confirmedRecord?.blob || confirmedRecord.blob.size !== file.size) {
      throw new Error(`Cópia temporária IndexedDB incompleta (${confirmedRecord?.blob?.size ?? 0} de ${file.size} bytes).`);
    }
    const confirmedBytes = await confirmedRecord.blob.arrayBuffer();
    validateStagedBinaryContent(confirmedBytes, file.size, file.name, bytes);
    emitDiagnostic(onDiagnostic, 'staging-complete', { backend: 'idb', writeMode: 'array-buffer-fallback', byteForByteMatch: true, totalDurationMs: elapsed(totalStarted) });
    return { backend: 'idb', key: id, writeMode: 'array-buffer-fallback', fallbackReason: opfsError?.name || null, previewBlob, stagedBackend };
  } catch (error) {
    if (sessionGuard && guardedGeneration !== stagingGeneration) {
      try {
        const db = await openFallbackDb();
        await new Promise(resolve => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch {}
      if (dir) { try { await dir.removeEntry(id); } catch {} }
    }
    emitDiagnostic(onDiagnostic, 'staging-terminal-failure', {
      totalDurationMs: elapsed(totalStarted), errorName: error?.name || null,
      errorMessage: error?.message || String(error), bytesAvailable: bytes?.byteLength ?? null,
      previewBlobReady: Boolean(previewBlob)
    });
    if (previewBlob) error.previewBlob = previewBlob;
    throw error;
  }
}

export async function readStagedGalleryFile(stagedRef, fallbackMeta, onDiagnostic) {
  const started = performance.now();
  emitDiagnostic(onDiagnostic, 'staged-read-start', { backend: stagedRef?.backend || null, expectedSize: fallbackMeta?.size ?? null });
  if (!stagedRef) return null;

  if (stagedRef.backend === 'opfs') {
    const dir = await getOpfsDir();
    if (!dir) return null;
    const handle = await dir.getFileHandle(stagedRef.key, { create: false });
    const stored = await handle.getFile();
    emitDiagnostic(onDiagnostic, 'staged-opfs-read', { durationMs: elapsed(started), storedSize: stored.size, expectedSize: fallbackMeta.size ?? null, sizeMatches: !Number.isFinite(fallbackMeta.size) || stored.size === fallbackMeta.size });
    if (Number.isFinite(fallbackMeta.size) && stored.size !== fallbackMeta.size) return null;
    const storedBytes = await stored.arrayBuffer();
    if (Number.isFinite(fallbackMeta.size)) {
      validateStagedBinaryContent(storedBytes, fallbackMeta.size, fallbackMeta.name);
    }
    return new File([storedBytes], fallbackMeta.name, {
      type: fallbackMeta.type || stored.type || 'application/octet-stream',
      lastModified: fallbackMeta.lastModified || stored.lastModified
    });
  }

  if (stagedRef.backend === 'idb') {
    const db = await openFallbackDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(stagedRef.key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!record?.blob) { emitDiagnostic(onDiagnostic, 'staged-idb-missing'); return null; }
    emitDiagnostic(onDiagnostic, 'staged-idb-read', { durationMs: elapsed(started), storedSize: record.blob.size, expectedSize: fallbackMeta.size ?? null, sizeMatches: !Number.isFinite(fallbackMeta.size) || record.blob.size === fallbackMeta.size });
    if (Number.isFinite(fallbackMeta.size) && record.blob.size !== fallbackMeta.size) return null;
    const recordBytes = await record.blob.arrayBuffer();
    if (Number.isFinite(fallbackMeta.size)) {
      validateStagedBinaryContent(recordBytes, fallbackMeta.size, record.name || fallbackMeta.name);
    }
    return new File([recordBytes], record.name || fallbackMeta.name, {
      type: record.type || fallbackMeta.type || 'application/octet-stream',
      lastModified: record.lastModified || fallbackMeta.lastModified
    });
  }

  return null;
}

export async function removeStagedGalleryFile(stagedRef) {
  if (!stagedRef) return;
  try {
    if (stagedRef.backend === 'opfs') {
      const dir = await getOpfsDir();
      await dir?.removeEntry(stagedRef.key);
    } else if (stagedRef.backend === 'idb') {
      const db = await openFallbackDb();
      await new Promise(resolve => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(stagedRef.key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // Ignora falha na limpeza
  }
}

export async function clearAllStagedGalleryFiles() {
  try {
    if (navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(OPFS_DIR_NAME, { recursive: true });
    }
  } catch {
    // Ignora se ainda não existir
  }
  try {
    const db = await openFallbackDb();
    await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignora
  }
}

