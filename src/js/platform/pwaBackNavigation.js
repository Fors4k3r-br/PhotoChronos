/**
 * Sentinela de histórico para o botão físico Voltar no Android PWA.
 *
 * O Chrome aplica a "History Manipulation Intervention": entradas criadas por
 * pushState sem ativação real do usuário são marcadas como skippable, e após um
 * back/forward uma ativação antiga deixa de autorizar novas entradas até um novo
 * gesto do usuário. Por isso o sentinela é criado/ampliado somente com ativação
 * genuína (pool de entradas unskippable) e nunca dentro do popstate; a entrada
 * de saída é aparada para 1 ao voltar a Início/Fotos, permitindo que o segundo
 * toque feche o PWA.
 */
const HISTORY_STATE_KEY = 'photoKairosBackTrap';

export const PWA_BACK_POOL_DEPTH = 6;
export const PWA_BACK_EXIT_DEPTH = 1;

export function createPwaBackNavigation({
  history,
  location,
  getTargetDepth,
  onAction,
  onSuppressed = () => {}
} = {}) {
  let depth = 0;
  let exiting = false;
  let suppressedPopstates = 0;
  let hasActivation = false;
  let activationResetTimer = null;
  let failsafeTimer = null;

  try {
    const state = history?.state;
    if (state?.[HISTORY_STATE_KEY]) {
      depth = Math.max(PWA_BACK_EXIT_DEPTH, Number(state.depth) || PWA_BACK_EXIT_DEPTH);
    }
  } catch {}

  function clearFailsafe() {
    clearTimeout(failsafeTimer);
    failsafeTimer = null;
  }

  function pushSentinel() {
    try {
      depth += 1;
      history.pushState({ [HISTORY_STATE_KEY]: true, depth }, '', location?.href ?? '');
      return true;
    } catch {
      depth = Math.max(0, depth - 1);
      return false;
    }
  }

  function trimTo(target) {
    const steps = depth - target;
    if (steps <= 0) return;
    try {
      // Navegação programática não sofre a intervenção do botão do navegador.
      suppressedPopstates += steps;
      depth = target;
      history.go(-steps);
      clearFailsafe();
      failsafeTimer = setTimeout(() => {
        failsafeTimer = null;
        if (suppressedPopstates > 0) {
          suppressedPopstates = 0;
          sync();
        }
      }, 500);
    } catch {
      suppressedPopstates -= steps;
      depth += steps;
    }
  }

  function sync() {
    if (exiting || suppressedPopstates > 0) return;
    const requested = Number(getTargetDepth?.()) || 0;
    const target = Math.max(0, Math.min(PWA_BACK_POOL_DEPTH, requested));
    if (depth > target) {
      // Sempre conserva pelo menos um sentinela nas abas Início/Fotos: o primeiro
      // Voltar avisa e o segundo encerra o PWA sem voltar no histórico.
      trimTo(target);
    } else if (hasActivation && depth < target) {
      while (depth < target) {
        if (!pushSentinel()) break;
      }
    }
  }

  function markActivation() {
    hasActivation = true;
    clearTimeout(activationResetTimer);
    activationResetTimer = setTimeout(() => { hasActivation = false; }, 0);
    sync();
  }

  function prepareReload() {
    if (exiting || suppressedPopstates > 0) return;
    if (depth > PWA_BACK_EXIT_DEPTH) trimTo(PWA_BACK_EXIT_DEPTH);
    else if (hasActivation) {
      while (depth < PWA_BACK_EXIT_DEPTH) {
        if (!pushSentinel()) break;
      }
    }
  }

  function onPopstate() {
    // Após um back/forward o Chromium deixa de honrar ativações antigas para
    // criar entradas; nunca rearmar sentinela dentro do popstate.
    hasActivation = false;
    clearTimeout(activationResetTimer);
    activationResetTimer = null;
    if (suppressedPopstates > 0) {
      suppressedPopstates -= 1;
      if (suppressedPopstates === 0) clearFailsafe();
      onSuppressed();
      return 'suppressed';
    }
    depth = Math.max(0, depth - 1);
    if (exiting) return 'exiting';

    const action = onAction?.();
    if (action === 'exit') {
      exiting = true;
      if (depth > 0) trimTo(0);
      return 'exit';
    }
    // A ativação anterior ao Voltar não autoriza pushState no Chrome; apenas
    // apara o pool quando a navegação retorna a Início/Fotos.
    sync();
    return 'handled';
  }

  return {
    get depth() { return depth; },
    get exiting() { return exiting; },
    get suppressedPopstates() { return suppressedPopstates; },
    markActivation,
    prepareReload,
    sync,
    onPopstate
  };
}
