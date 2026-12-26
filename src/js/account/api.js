const API = 'https://photokairos-api.appsbyfors4k3r.workers.dev';

async function request(path, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(API + path, {
      ...options, signal: controller.signal, redirect: 'error',
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw Object.assign(new Error('Falha na API'), { status: response.status });
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function exchange(idToken) {
  if (!idToken || typeof idToken !== 'string') throw new Error('Credencial ausente');
  const { sessionToken, expiresIn, user } = await request('/api/auth/google', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  if (typeof sessionToken !== 'string' || !sessionToken || !user?.email ||
      !Number.isSafeInteger(expiresIn) || expiresIn <= 0) throw new Error('Sessão inválida');
  return { token: sessionToken, expires: Date.now() + expiresIn * 1000,
    email: user.email, name: user.name || '' };
}

export async function getStatus(session) {
  if (!session?.token || !(session.expires > Date.now())) throw Object.assign(new Error('Sessão expirada'), { status: 401 });
  const data = await request('/api/status', { headers: { Authorization: 'Bearer ' + session.token } });
  if (!['free', 'pro'].includes(data.edition) || data.unlimited !== (data.edition === 'pro') ||
      (!data.unlimited && ![data.remainingPhotos, data.bonusPhotos, data.dailyLimit].every(n => Number.isSafeInteger(n) && n >= 0))) {
    throw new Error('Saldo inválido');
  }
  return data;
}

export async function usage(session, action, operationId) {
  if (!['reserve','commit','cancel'].includes(action)) throw new Error('Operação inválida');
  const response = await request('/api/' + action, {
    method: 'POST', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operationId })
  });
  if (response.ok !== true || !(action === 'reserve' ? response.reserved === true || response.unlimited === true
    : action === 'commit' ? response.chargedPhotos === 1 : response.cancelled === true)) {
    throw new Error('Confirmação inválida');
  }
  return response;
}
