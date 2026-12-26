import { exchange, getStatus } from './api.js';
import { saveSession, readSession, clearSession } from './storage.js';
import { showGoogleButton, signInAndroid, signOutAndroid } from './google.js';

export function mountAccount({ android, free, localRemaining }) {
  const el = id => document.getElementById(id);
  const login = el('accountLogin'), logout = el('accountLogout'), refresh = el('accountRefresh');
  const button = el('googleButton'), profile = el('accountProfile'), balance = el('accountBalance');
  const message = el('accountMessage'), mode = el('accountMode');
  if (!android) login.textContent = 'Conectar conta Google';
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('photokairos-account') : null;
  let session = null, busy = false, transient = false, generation = 0, timer, lastSync = 0;

  function render(note = '') {
    profile.textContent = session ? [session.name, session.email].filter(Boolean).join(' · ') : 'Entre para consultar sua licença e seus créditos em outros dispositivos.';
    message.textContent = [note, transient && session ? 'Sessão temporária. Ao fechar ou recarregar, entre novamente.' : ''].filter(Boolean).join(' ');
    login.hidden = !!session;
    login.disabled = refresh.disabled = busy;
    logout.hidden = refresh.hidden = !session;
    button.hidden = !!session || busy || !button.childElementCount;
    if (!session) balance.textContent = '';
    mode.textContent = !android ? 'Neste dispositivo, o uso da versão web é ilimitado durante os testes.'
      : !free ? 'APK Pro · Uso ilimitado neste aparelho.'
      : 'APK Free · A exportação ainda usa a cota local. O saldo da conta é apenas para consulta.';
    if (android && free) {
      try { mode.textContent += ' Restam ' + localRemaining() + ' fotos da cota básica local.'; } catch {}
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!session) return;
    const remaining = session.expires - Date.now();
    if (remaining <= 0) return void leave(true);
    timer = setTimeout(schedule, Math.min(remaining, 86400000));
  }

  async function leave(expired = false) {
    const run = ++generation;
    clearTimeout(timer);
    session = null;
    transient = false;
    busy = true;
    button.replaceChildren();
    if (!android) {
      login.textContent = 'Conectar conta Google';
      login.classList.remove('account-retry');
    }
    render('Encerrando sessão…');
    let note = expired ? 'Sessão expirada. Entre novamente.' : 'Você saiu neste dispositivo.';
    try {
      await clearSession();
      channel?.postMessage('changed');
    } catch {
      note = 'Não foi possível apagar a sessão salva. Limpe os dados do aplicativo ou site antes de compartilhar este dispositivo.';
    }
    if (android) {
      try { await signOutAndroid(); } catch { note += ' O seletor Google pode lembrar a última conta.'; }
    } else window.google?.accounts?.id?.disableAutoSelect?.();
    if (run !== generation) return;
    busy = false;
    render(note);
  }

  async function sync() {
    if (!session || busy) return;
    const run = generation;
    busy = true;
    balance.textContent = '';
    render('Consultando a conta…');
    try {
      const result = await getStatus(session);
      if (run !== generation) return;
      lastSync = Date.now();
      balance.textContent = result.unlimited ? 'Conta Pro · Fotos ilimitadas'
        : 'Conta Free · ' + result.remainingPhotos + ' de ' + result.dailyLimit + ' fotos disponíveis · Bônus: ' +
          result.bonusPhotos + ' · ' + result.quotaDate.split('-').reverse().join('/') + ' (Brasília)';
      busy = false;
      render();
    } catch (error) {
      if (run !== generation) return;
      if ([401, 404].includes(error.status)) return leave(true);
      busy = false;
      render('Saldo indisponível. Verifique sua conexão e toque em Atualizar.');
    }
  }

  async function connect(token) {
    if (session || busy) return;
    const run = ++generation;
    busy = true;
    render('Entrando…');
    try {
      const credential = android ? (await signInAndroid()).idToken : token;
      if (run !== generation) return;
      const next = await exchange(credential);
      if (run !== generation) return;
      transient = false;
      try { await saveSession(next); channel?.postMessage('changed'); }
      catch { transient = true; }
      if (run !== generation) return;
      session = next;
      button.replaceChildren();
      busy = false;
      schedule();
      await sync();
    } catch (error) {
      if (run !== generation) return;
      busy = false;
      render(error.code === 'CANCELLED' ? 'Login cancelado.' : error.status === 401 ?
        'O Google não confirmou o login. Entre novamente.' : 'Não foi possível entrar. Confira a conexão e tente novamente.');
    }
  }

  async function restore() {
    const run = ++generation;
    clearTimeout(timer);
    session = null;
    transient = false;
    busy = true;
    render('Verificando sessão…');
    try {
      const saved = await readSession();
      if (run !== generation) return;
      session = saved;
      busy = false;
      if (!session) return render();
      if (!(session.expires > Date.now())) return leave(true);
      schedule();
      await sync();
    } catch {
      if (run !== generation) return;
      busy = false;
      render('Não foi possível recuperar a sessão salva.');
    }
  }

  login.onclick = async () => {
    if (android) return connect();
    const run = generation;
    busy = true;
    render('Carregando o botão do Google…');
    let note = '';
    try { await showGoogleButton(button, connect); }
    catch { note = 'Google indisponível. Confira sua conexão e tente novamente.'; }
    if (run !== generation) return;
    busy = false;
    render(note);
    if (!note) {
      button.hidden = false;
      login.textContent = 'Recarregar botão do Google';
      login.classList.add('account-retry');
    }
  };
  logout.onclick = () => leave();
  refresh.onclick = sync;
  if (channel) channel.onmessage = restore;
  window.addEventListener('online', sync);
  function resume() {
    if (session && !document.hidden && (Date.now() >= session.expires || Date.now() - lastSync > 60000)) sync();
  }
  document.addEventListener('visibilitychange', resume);
  new MutationObserver(() => {
    if (!el('homeSection').hidden && session) sync();
  }).observe(el('homeSection'), { attributes: true, attributeFilter: ['hidden'] });
  restore();
}
