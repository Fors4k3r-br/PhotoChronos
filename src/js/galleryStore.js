const OPFS_DIR_NAME = 'photochronos-gallery-staging';
const IDB_NAME = 'photochronos-gallery-staging-db';
const IDB_STORE = 'files';

let idbPromise = null;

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

async function readFileBytes(file) {
  try {
    return await file.arrayBuffer();
  } catch (arrayBufferError) {
    // Alguns provedores do seletor Android falham ao transmitir File diretamente.
    // FileReader força uma leitura explícita e serve como segunda tentativa.
    try {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Falha ao ler o arquivo com FileReader.'));
        reader.onabort = () => reject(new Error('Leitura do arquivo cancelada.'));
        reader.readAsArrayBuffer(file);
      });
    } catch (fileReaderError) {
      const error = new Error(`Não foi possível ler o arquivo (${arrayBufferError?.name || 'arrayBuffer'}; ${fileReaderError?.name || 'FileReader'}).`);
      error.name = fileReaderError?.name || arrayBufferError?.name || 'NotReadableError';
      error.cause = fileReaderError;
      throw error;
    }
  }
}

export async function stageGalleryFile(id, file) {
  const dir = await getOpfsDir();
  let bytes = null;
  let opfsError = null;

  if (dir) {
    try {
      const handle = await dir.getFileHandle(id, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(file);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
      const stored = await handle.getFile();
      if (stored.size !== file.size) throw new Error(`Cópia temporária incompleta (${stored.size} de ${file.size} bytes).`);
      return { backend: 'opfs', key: id, writeMode: 'file-stream' };
    } catch (error) {
      opfsError = error;
      try { await dir.removeEntry(id); } catch {}
    }

    // Fallback: materializa os bytes antes de gravar no OPFS. Isso evita depender
    // do caminho de streaming de File que pode falhar em alguns provedores Android.
    try {
      bytes = await readFileBytes(file);
      const handle = await dir.getFileHandle(id, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(bytes);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
      const stored = await handle.getFile();
      if (stored.size !== file.size) throw new Error(`Cópia temporária incompleta (${stored.size} de ${file.size} bytes).`);
      return {
        backend: 'opfs', key: id, writeMode: 'array-buffer-fallback',
        fallbackReason: opfsError?.name || 'OPFS file-stream failed'
      };
    } catch (bufferWriteError) {
      try { await dir.removeEntry(id); } catch {}
      // Se a leitura dos bytes funcionou, ainda podemos persistir no IndexedDB.
      if (!bytes) opfsError = bufferWriteError;
    }
  }

  // Fallback em IndexedDB (armazena Blob em disco sem manter ArrayBuffer na RAM)
  if (!bytes) bytes = await readFileBytes(file);
  const blob = new Blob([bytes], { type: file.type || 'application/octet-stream' });
  const db = await openFallbackDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(
      { blob, name: file.name, type: file.type, lastModified: file.lastModified },
      id
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Gravação temporária cancelada.'));
  });
  if (blob.size !== file.size) throw new Error(`Cópia temporária incompleta (${blob.size} de ${file.size} bytes).`);
  return {
    backend: 'idb', key: id, writeMode: 'array-buffer-fallback',
    fallbackReason: opfsError?.name || null
  };
}

export async function readStagedGalleryFile(stagedRef, fallbackMeta) {
  if (!stagedRef) return null;

  if (stagedRef.backend === 'opfs') {
    const dir = await getOpfsDir();
    if (!dir) return null;
    const handle = await dir.getFileHandle(stagedRef.key, { create: false });
    const stored = await handle.getFile();
    if (Number.isFinite(fallbackMeta.size) && stored.size !== fallbackMeta.size) return null;
    return new File([stored], fallbackMeta.name, {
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
    if (!record?.blob) return null;
    if (Number.isFinite(fallbackMeta.size) && record.blob.size !== fallbackMeta.size) return null;
    return new File([record.blob], record.name || fallbackMeta.name, {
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

