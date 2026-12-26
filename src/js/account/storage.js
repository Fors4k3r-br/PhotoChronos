// Uma única transação guarda ou remove a sessão. A chave não é exportável.
// A cifragem em repouso não isola scripts que executam na mesma origem.
async function transact(action) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('photokairos-account', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('sessions');
    open.onsuccess = () => resolve(open.result);
    open.onerror = open.onblocked = () => reject(new Error('Armazenamento indisponível'));
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readwrite');
      const req = action(tx.objectStore('sessions'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function saveSession(session) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(session));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  await transact(store => store.put({ key, iv, data }, 'active'));
}

export async function readSession() {
  const row = await transact(store => store.get('active'));
  if (!row) return null;
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, row.key, row.data);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export const clearSession = () => transact(store => store.delete('active'));
