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

export async function stageGalleryFile(id, file) {
  const dir = await getOpfsDir();
  if (dir) {
    const handle = await dir.getFileHandle(id, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file);
    await writable.close();
    const stored = await handle.getFile();
    if (stored.size !== file.size) throw new Error(`Cópia temporária incompleta (${stored.size} de ${file.size} bytes).`);
    return { backend: 'opfs', key: id };
  }

  // Fallback em IndexedDB (armazena Blob em disco sem manter ArrayBuffer na RAM)
  const db = await openFallbackDb();
  const buf = await file.arrayBuffer();
  const blob = new Blob([buf], { type: file.type || 'application/octet-stream' });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(
      { blob, name: file.name, type: file.type, lastModified: file.lastModified },
      id
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if (blob.size !== file.size) throw new Error(`Cópia temporária incompleta (${blob.size} de ${file.size} bytes).`);
  return { backend: 'idb', key: id };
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

