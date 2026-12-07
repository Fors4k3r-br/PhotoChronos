// Backups temporários persistentes para recuperação após fechamento inesperado.
const DB_NAME = 'photo-organizer-recovery';
const STORE = 'pending-originals';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('Este navegador não oferece armazenamento persistente para proteger os originais.'));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Não foi possível abrir o armazenamento de recuperação.'));
    request.onblocked = () => reject(new Error('O armazenamento de recuperação está bloqueado por outra aba.'));
  });
}

async function transact(mode, operation) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(STORE, mode, { durability: mode === 'readwrite' ? 'strict' : 'relaxed' });
      } catch {
        tx = db.transaction(STORE, mode);
      }
      const store = tx.objectStore(STORE);
      let result;
      try { result = operation(store); } catch (err) { reject(err); return; }
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error || new Error('Falha no armazenamento de recuperação.'));
      tx.onabort = () => reject(tx.error || new Error('Operação de recuperação cancelada.'));
    });
  } finally {
    db.close();
  }
}

export function savePendingBackup(record) {
  return transact('readwrite', store => store.put({ ...record, status: 'pending', createdAt: Date.now() }));
}

export function markBackupCommitted(id) {
  return transact('readwrite', store => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, status: 'committed' });
    };
    return request;
  });
}

export function deleteBackup(id) {
  return transact('readwrite', store => store.delete(id));
}

export function listBackups() {
  return transact('readonly', store => store.getAll());
}
