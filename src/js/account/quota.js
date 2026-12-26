import { getStatus, usage } from './api.js';

const prefix = 'photokairos.usage.';
const keyFor = accountId => prefix + accountId;

async function send(session, action, id) {
  try { return await usage(session, action, id); }
  catch (error) {
    if (error.status && error.status < 500) throw error;
    // Uma resposta perdida não deve gerar outro identificador.
    return usage(session, action, id);
  }
}

async function settle(session, accountId, action, id) {
  const key = keyFor(accountId);
  try { await send(session, action, id); }
  catch (error) {
    if (error.status !== 409) throw error;
    // Expirada ou já encerrada. Nunca criar um novo débito para esta foto.
  }
  if (localStorage.getItem(key) === action + ':' + id) localStorage.removeItem(key);
}

export async function syncQuota(session) {
  const status = await getStatus(session);
  if (!status.accountId) throw Object.assign(new Error('Atualize a API do PhotoKairos antes de exportar.'), { code: 'UPDATE_API' });
  const pending = localStorage.getItem(keyFor(status.accountId));
  if (!pending) return status;
  const [action, id] = pending.split(':');
  if (!['commit','cancel'].includes(action) || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Evento inválido');
  await settle(session, status.accountId, action, id);
  return getStatus(session);
}

export function exportQuota(session, status, stillConnected) {
  const key = keyFor(status.accountId);
  return {
    remaining: status.unlimited ? Infinity : status.remainingPhotos,
    async reserve() {
      if (!stillConnected() || Date.now() >= session.expires) throw new Error('Entre novamente para continuar.');
      if (globalThis.navigator?.onLine === false) throw new Error('Conecte-se à internet para exportar.');
      const id = crypto.randomUUID();
      try {
        if (localStorage.getItem(key)) throw new Error('Sincronização pendente.');
        localStorage.setItem(key + '.probe', '1');
        localStorage.removeItem(key + '.probe');
        let response;
        try { response = await send(session, 'reserve', id); }
        catch (error) {
          // O servidor pode ter reservado a foto antes de a resposta se perder.
          if (!error.status || error.status >= 500) localStorage.setItem(key, 'cancel:' + id);
          throw error;
        }
        if (!stillConnected()) {
          if (response.reserved) await this.finish(id, false);
          throw new Error('Sessão encerrada.');
        }
        return response.unlimited ? null : id;
      } catch (error) {
        if (error.status === 409) throw Object.assign(new Error('Saldo insuficiente. Atualize a conta antes de continuar.'), { code: 'QUOTA_LIMIT' });
        if (error.status === 401) throw new Error('Sessão expirada. Entre novamente.');
        throw new Error('Não foi possível reservar saldo. Confira a conexão e o armazenamento.');
      }
    },
    async finish(id, saved) {
      if (!id) return;
      const action = saved ? 'commit' : 'cancel';
      // Persiste somente a ação e o UUID. Nenhum token, nome de arquivo ou foto.
      const entry = action + ':' + id;
      try { localStorage.setItem(key, entry); }
      catch { await send(session, action, id); return; }
      await settle(session, status.accountId, action, id);
    }
  };
}
