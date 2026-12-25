import assert from 'node:assert/strict';
import { createPwaBackNavigation, PWA_BACK_EXIT_DEPTH, PWA_BACK_POOL_DEPTH } from '../src/js/platform/pwaBackNavigation.js';

/**
 * Emula a "History Manipulation Intervention" do Chromium:
 * - entradas criadas sem ativação real do usuário são skippable (assim como todas
 *   as entradas do mesmo documento);
 * - após um back/forward, ativações antigas deixam de autorizar novas entradas;
 * - o botão Voltar do navegador ignora entradas skippable sem disparar popstate.
 */
function createChromeHistory() {
  const entries = [{ state: null, skippable: false }];
  let index = 0;
  let activationHonored = false;
  const listeners = [];

  const emit = () => { for (const listener of listeners) listener(); };
  const invalidateActivation = () => { activationHonored = false; };

  const history = {
    get state() { return entries[index].state; },
    get length() { return entries.length; },
    get index() { return index; },
    pushState(state) {
      entries.length = index + 1;
      const skippable = !activationHonored;
      entries.push({ state, skippable });
      if (skippable) for (const entry of entries) entry.skippable = true;
      index = entries.length - 1;
    },
    go(delta) {
      const target = index + delta;
      if (target < 0 || target >= entries.length) return;
      index = target;
      for (let i = 0; i < Math.abs(delta); i++) emit();
      invalidateActivation();
    },
    hardwareBack() {
      let target = index - 1;
      while (target >= 0 && entries[target].skippable) target -= 1;
      if (target < 0) return 'app-closed';
      index = target;
      emit();
      invalidateActivation();
      return 'popstate';
    },
    userGesture() {
      activationHonored = true;
      for (const entry of entries) entry.skippable = false;
    },
    onPopstate(listener) { listeners.length = 0; listeners.push(listener); }
  };
  return history;
}

function setup({ isPhotosTab = true, onAction = () => 'handled' } = {}) {
  const history = createChromeHistory();
  let photosTab = isPhotosTab;
  const controller = createPwaBackNavigation({
    history,
    location: { href: 'https://photokairos.example/' },
    getTargetDepth: () => (photosTab ? PWA_BACK_EXIT_DEPTH : PWA_BACK_POOL_DEPTH),
    onAction
  });
  history.onPopstate(() => controller.onPopstate());
  return {
    history,
    controller,
    setPhotosTab(value) { photosTab = value; controller.sync(); }
  };
}

// 1) Início/Fotos: duplo toque fecha o PWA, com aviso somente no primeiro toque.
{
  const actions = [];
  const { history, controller } = setup({
    onAction: () => { actions.push('tap'); return actions.length >= 2 ? 'exit' : 'handled'; }
  });

  // Sem interação real, o Chrome pode encerrar o PWA no primeiro toque; não há
  // como evitar essa limitação sem gesto do usuário.
  assert.equal(history.hardwareBack(), 'app-closed');

  history.userGesture();
  controller.markActivation();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(controller.depth, 1);

  assert.equal(history.hardwareBack(), 'popstate');
  assert.deepEqual(actions, ['tap']);
  assert.equal(controller.exiting, false);
  assert.equal(controller.depth, 0);
  assert.equal(history.length, 2);

  // Segundo Voltar não recria sentinela e fecha o aplicativo.
  assert.equal(history.hardwareBack(), 'app-closed');
  assert.deepEqual(actions, ['tap']);
  assert.equal(controller.depth, 0);
}

// 2) Toques consecutivos da Revisão (Resultado com erro) até Fotos e saída,
//    sem toque na tela entre eles: nenhum Voltar é perdido nem vira histórico.
{
  const actions = [];
  let currentStep = 4;
  let results = { list: [{ id: 'a', ok: false }] };
  const { history, controller, setPhotosTab } = setup({
    isPhotosTab: false,
    onAction: () => {
      if (currentStep === 4 && results) {
        actions.push('alterar-configuracoes');
        currentStep = 3;
        results = null;
        return 'handled';
      }
      if (currentStep === 1) {
        actions.push('exit-tap');
        return actions.filter(a => a === 'exit-tap').length >= 2 ? 'exit' : 'handled';
      }
      actions.push(`goTo(${currentStep - 1})`);
      currentStep -= 1;
      return 'handled';
    }
  });

  history.userGesture();
  controller.markActivation();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(controller.depth, PWA_BACK_POOL_DEPTH);
  const poolLength = history.length;

  // Resultado -> Alterar configurações (passo 3), sem criar entrada no popstate.
  assert.equal(history.hardwareBack(), 'popstate');
  assert.equal(controller.depth, PWA_BACK_POOL_DEPTH - 1);
  assert.equal(history.length, poolLength);
  assert.equal(actions.at(-1), 'alterar-configuracoes');

  // Passo 3 -> 2 -> 1 (Fotos); ao chegar a Fotos o pool é aparado para 1.
  assert.equal(history.hardwareBack(), 'popstate');
  assert.equal(actions.at(-1), 'goTo(2)');
  assert.equal(history.hardwareBack(), 'popstate');
  assert.equal(actions.at(-1), 'goTo(1)');
  setPhotosTab(true);
  assert.equal(controller.depth, 1);
  assert.equal(controller.suppressedPopstates, 0);

  // Dois toques seguidos em Fotos fecham o PWA.
  assert.equal(history.hardwareBack(), 'popstate');
  assert.equal(controller.depth, 0);
  assert.equal(history.hardwareBack(), 'app-closed');
  assert.equal(controller.depth, 0);
}

// 3) Nova sessão (processamento correto): reload preserva o sentinela de saída
//    sem exigir nova interação antes do primeiro Voltar em Fotos.
{
  const actions = [];
  const { history, controller } = setup({
    isPhotosTab: false,
    onAction: () => { actions.push('exit-tap'); return actions.length >= 2 ? 'exit' : 'handled'; }
  });
  history.userGesture();
  controller.markActivation();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(controller.depth, PWA_BACK_POOL_DEPTH);

  controller.prepareReload();
  assert.equal(controller.depth, 1);
  assert.equal(controller.suppressedPopstates, 0);

  // Recarga recreia o controlador lendo o estado do sentinela preservado.
  const reloaded = createPwaBackNavigation({
    history,
    location: { href: 'https://photokairos.example/' },
    getTargetDepth: () => 1,
    onAction: () => { actions.push('exit-tap'); return actions.length >= 2 ? 'exit' : 'handled'; }
  });
  history.onPopstate(() => reloaded.onPopstate());
  assert.equal(reloaded.depth, 1);

  assert.equal(history.hardwareBack(), 'popstate');
  assert.equal(reloaded.depth, 0);
  assert.equal(history.hardwareBack(), 'app-closed');
}

console.log('OK: sentinela PWA com ativação real, pool contra intervenção do Chrome, duplo toque e reload preservado.');
