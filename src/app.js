import { outcome, classifyResults, outcomeLabel, resultDiagnostic, retryLabel, quotaText } from './js/exportResults.js';
import { mountAccount } from './js/account/panel.js';
import { APP_VERSION } from '../changelog.js';
import { isFreeEdition, isAppEditionConfigured, isNativeAndroidApp } from './js/platform/admobFree.js';
import {
  canPickDestinationFolder,
  describeFileAccessCapabilities,
  ensureWritablePermission,
  getSafBridge,
  overwriteTargetFile,
  readUpdatedFileFromTarget,
  readSafFile,
  pickNativeAndroidMedia,
  writeSafFile,
  writeSafCopyToTree,
  deleteSafUri,
  setKeepScreenOn
} from './js/platform/fileAccess.js';
import { readPhotoMetadata, readJpegGpsWithExifTool, writePhotoDate, setEngineListener } from './js/metadata/engine.js';
import { readJpegGps } from './js/metadata/jpegExif.js';
import { probeSavedFileReadback } from './js/metadata/gpsReadbackProbe.js';
import { sha256Hex, classifySaveWriteTrace, readGpsReferenceBytes, detectProviderGpsRedaction, shouldAcceptAndroidPwaReadbackLimitation } from './js/metadata/saveWriteTrace.js';
import { savePendingBackup, getBackup, markBackupCommitted, deleteBackup, listBackups } from './js/metadata/recoveryStore.js';
import { enableReorder, getGroupDropPosition } from './js/reorder.js';
import { createDiagnosticRecord, classifyDiagnosticSeverity, summarizeDiagnostics } from './js/diagnostics/diagnosticCore.js';
import { sanitizeDiagnosticData, makeDiagnosticPhotoPath, buildDiagnosticAttachmentRequests } from './js/diagnostics/diagnosticExport.js';
import { createZipBlob } from './js/zip.js';
import { detectPhotoKairosPlatform, getPlatformPolicy, Platform } from './js/platform/platformContext.js';
import { createPwaBackNavigation, PWA_BACK_EXIT_DEPTH, PWA_BACK_POOL_DEPTH } from './js/platform/pwaBackNavigation.js';
import { extractPhotoFilesFromZip } from './js/unzip.js';
import { DEFAULT_SETTINGS as DEFAULT_NAMING_SETTINGS, normalizeSettings, planNames, stampToCompact, validatePattern } from './js/naming.js';
import {
  stageGalleryFile,
  readStagedGalleryFile,
  removeStagedGalleryFile,
  clearAllStagedGalleryFiles,
  invalidateStagedGalleryOperations
} from './js/galleryStore.js';
import {
  pad, plural, formatDate, formatExifDate, formatDuration, friendlyError, toCsv, timestampForFile,
  toExifStamp, normalizeStamp, distributeDates, formatStep
} from './js/utils.js';

const $ = (s, root = document) => (root ? root.querySelector(s) : null);
const $$ = (s, root = document) => (root ? [...root.querySelectorAll(s)] : []);

function onEvent(target, eventName, handler, options) {
  if (!target || typeof target.addEventListener !== 'function') return;
  target.addEventListener(eventName, handler, options);
}

const allowed = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'tif', 'tiff', 'webp']);
const browserPreviewable = new Set(['jpg', 'jpeg', 'png', 'webp']);
const ext = n => (n.split('.').pop() || '').toLowerCase();
const isJpeg = item => item.format === 'jpg' || item.format === 'jpeg';
const PLATFORM_ID = detectPhotoKairosPlatform({ windowObject: window, userAgent: navigator.userAgent });
const PLATFORM_POLICY = getPlatformPolicy(PLATFORM_ID);
const isAndroid = PLATFORM_POLICY.isAndroid;
const isNativeAndroid = PLATFORM_POLICY.isNativeAndroid;
let importSessionGeneration = 0;
if (isNativeAndroid) document.documentElement.classList.add('capacitor-android');

function isSupportedImageFile(file) {
  const format = ext(file.name);
  if (allowed.has(format)) return true;
  if (file.type && file.type.toLowerCase().startsWith('image/')) {
    const sub = file.type.slice('image/'.length).toLowerCase();
    return allowed.has(sub === 'jpeg' ? 'jpg' : sub);
  }
  return false;
}

const INFO_MESSAGES = {
  pickFiles: 'Escolher fotos: abre o seletor de arquivos do aparelho e adiciona apenas fotos compatíveis.',
  pickZip: 'Importar ZIP: extrai fotos localmente, mantendo os bytes originais dos arquivos compactados. O ZIP não é enviado a servidores.',
  pickGallery: 'Escolher da galeria: abre o seletor de imagens da galeria do aparelho para importar fotos rapidamente.',
  pickFolder: 'Escolher pasta: importa fotos da pasta selecionada. No Android, usa o seletor nativo de pastas.'
};

function defaultDateParts() {
  const now = new Date();
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: '12:00:00'
  };
}

const state = {
  step: 1,
  maxStep: 1,
  items: [],
  groups: [], // { id, name, followQueue: true, mode: 'interval'|'window', startDate, startTime, intervalMin, endDate, endTime, memberIds: [] }
  entries: [], // sequência na grade da Etapa 1: { kind: 'photo', id } | { kind: 'group', id }
  preview: [], // [{ id, date, missingSourceDate }] na ordem da fila
  dateMode: 'interval', // 'interval' ou 'window'
  intervalChoice: '5',
  showSeconds: false,
  loading: false,
  exporting: false,
  mode: 'copy',
  preserveLastModified: false,
  namingSettings: normalizeSettings(DEFAULT_NAMING_SETTINGS),
  results: null,
  retryBaseResults: null,
  retryIds: null,
  gpsReplaceExcludedIds: new Set()
};
let homeView = true;
let pwaBackNavigation = null;
const NEW_SESSION_RELOAD_KEY = 'photokairos:activate-photos-after-reload';

let destinationHandle = null;

function getPreserveLastModified() {
  const el = $('#preserveLastModified');
  if (el) {
    state.preserveLastModified = Boolean(el.checked);
  }
  return Boolean(state.preserveLastModified);
}

function getDestinationLabelText(target) {
  if (!target) return null;
  if (target.kind === 'saf-tree') {
    return target.name || target.displayName || 'Pasta SAF escolhida';
  }
  return target.name || 'Pasta escolhida';
}

function hasWritableItemTarget(item) {
  return Boolean(item?.handle || item?.safUri);
}

let editingGroupId = null;
let draftGroupMemberIds = [];
let modalGroupMode = 'interval';
let modalFollowQueue = true;

/* ============================================================
   Tema, avisos via toast, botões (i) e diálogos
   ============================================================ */
function safeStorage(action, key, value) {
  try {
    return action === 'get' ? localStorage.getItem(key) : localStorage.setItem(key, value);
  } catch {
    return null;
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const metaTheme = $('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = theme === 'dark' ? '#0d1420' : '#172033';
}
applyTheme(safeStorage('get', 'theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

const themeBtn = $('#themeBtn');
if (themeBtn) {
  themeBtn.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    safeStorage('set', 'theme', next);
  };
}

const verEl = $('#appVersion');
if (verEl) verEl.textContent = `${APP_VERSION} · ${isFreeEdition() ? 'Free' : 'Pro'}`;
const editionSuffix = isFreeEdition() ? ' Free' : ' Pro';
document.title = `PhotoKairos${editionSuffix} · ${APP_VERSION}`;

let toastTimer;
function hideToast() {
  const el = $('#toast');
  if (el) el.classList.remove('show');
  clearTimeout(toastTimer);
}

function toast(message, kind = 'info', durationMs = null) {
  const el = $('#toast');
  const messageEl = $('#toastMessage');
  if (!el || !messageEl) return;
  const aliases = { ok: 'success', warn: 'warning' };
  const requestedKind = String(kind || 'info').toLowerCase();
  const normalizedKind = aliases[requestedKind] || (['info', 'warning', 'error', 'success'].includes(requestedKind) ? requestedKind : 'info');
  messageEl.textContent = message;
  el.className = `toast show ${normalizedKind}`;
  el.dataset.type = normalizedKind;
  const standardDurations = { success: 1200, info: 2000, warning: 2500, error: 3000 };
  const requestedDuration = Number(durationMs);
  const effectiveDuration = Number.isFinite(requestedDuration) && requestedDuration > 0
    ? requestedDuration
    : standardDurations[normalizedKind];
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, effectiveDuration);
}

onEvent($('#toastClose'), 'click', hideToast);

// As recompensas voltarão com a validação SSV. Não iniciar o SDK no login.
function syncGalleryButtonVisibility() {
  const showGallery = Boolean(isAndroid);
  $$('.js-pick-gallery').forEach(el => {
    el.hidden = !showGallery;
  });
  $$('.js-gallery-wrap').forEach(wrap => {
    wrap.hidden = !showGallery;
  });
}
syncGalleryButtonVisibility();

onEvent(document, 'click', e => {
  const infoBtn = e.target?.closest?.('.info-btn');
  if (!infoBtn) return;
  e.preventDefault();
  e.stopPropagation();
  const msg = INFO_MESSAGES[infoBtn.dataset.infoKey];
  if (msg) toast(msg, 'info');
}, true);

let activeConfirmResolver = null;

function confirmDialog({ title, text, okLabel, informational = false }) {
  return new Promise(resolve => {
    const dialog = $('#confirmDialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      if (informational) {
        window.alert(title + '\n\n' + text);
        resolve(true);
        return;
      }
      resolve(window.confirm(`${title}\n\n${text}`));
      return;
    }
    if (activeConfirmResolver) {
      activeConfirmResolver(false);
      activeConfirmResolver = null;
    }
    const titleEl = $('#confirmTitle');
    const textEl = $('#confirmText');
    const okEl = $('#confirmOk');
    if (titleEl) titleEl.textContent = title;
    if (textEl) textEl.textContent = text;
    dialog.querySelector('[value="cancel"]').hidden = informational;
    if (okEl) {
      okEl.textContent = okLabel;
      okEl.classList.toggle('danger', !informational);
      okEl.classList.toggle('primary', informational);
    }
    dialog.returnValue = 'cancel';
    activeConfirmResolver = accepted => {
      activeConfirmResolver = null;
      resolve(Boolean(accepted));
    };
    const onClose = () => {
      if (activeConfirmResolver) activeConfirmResolver(dialog.returnValue === 'ok');
    };
    dialog.addEventListener('close', onClose, { once: true });
    dialog.showModal();
  });
}

function chooseGpsReplacement(items, otherCount) {
  return new Promise(resolve => {
    const dialog = $('#gpsReplaceDialog');
    if (!dialog || typeof dialog.showModal !== 'function') { resolve('cancel'); return; }
    const count = items.length;
    const title = $('#gpsReplaceTitle');
    const text = $('#gpsReplaceText');
    const middle = $('#gpsReplaceOthers');
    const details = $('#gpsReplaceDetails');
    const names = $('#gpsReplaceNames');
    if (title) title.textContent = `${count} ${count === 1 ? 'foto perderia' : 'fotos perderiam'} a localização`;
    if (text) text.textContent = 'A leitura encontrou dados GPS zerados ou incompletos nestas fotos, mas não é possível determinar se isso ocorreu no arquivo original ou durante o acesso. Substituir pode manter essa ausência de localização no original e não poderá ser desfeito.';
    if (middle) {
      middle.hidden = otherCount <= 0;
      middle.textContent = `Substituir só as outras ${otherCount}`;
    }
    if (names) {
      names.replaceChildren();
      for (const item of items) { const li = document.createElement('li'); li.textContent = item.file.name; names.append(li); }
    }
    if (details) details.open = false;
    dialog.returnValue = 'cancel';
    const onClose = () => resolve(dialog.returnValue || 'cancel');
    dialog.addEventListener('close', onClose, { once: true });
    dialog.showModal();
  });
}

/* ============================================================
   Barras de progresso
   ============================================================ */
function makeProgress(root) {
  const label = $('.label', root);
  const pct = $('.pct', root);
  const bar = $('.bar', root);
  const api = {
    base: '',
    suffix: '',
    visible: () => Boolean(root && !root.hidden),
    set(fraction, text) {
      if (!root) return;
      api.base = text;
      const value = Math.max(0, Math.min(100, Math.round(fraction * 100)));
      root.hidden = false;
      if (label) label.textContent = text + api.suffix;
      if (pct) pct.textContent = `${value}%`;
      if (bar) {
        bar.style.width = `${value}%`;
        bar.classList.toggle('done', value >= 100);
      }
    },
    refresh() {
      if (root && label) label.textContent = api.base + api.suffix;
    },
    hide(delay = 0) {
      if (!root) return;
      setTimeout(() => {
        root.hidden = true;
      }, delay);
    }
  };
  return api;
}
const loadProgress = makeProgress($('#loadProgress'));
const saveProgress = makeProgress($('#saveProgress'));

let loadCancelRequested = false;
const cancelLoadBtn = $('#cancelLoadBtn');

async function requestCancelLoad() {
  if (!state.loading || loadCancelRequested) return;
  const ok = await confirmDialog({
    title: 'Cancelar carregamento?',
    text: 'As fotos já carregadas permanecem na lista e as restantes não serão processadas.',
    okLabel: 'Sim, cancelar'
  });
  if (!ok || !state.loading || loadCancelRequested) return;
  loadCancelRequested = true;
  if (cancelLoadBtn) cancelLoadBtn.disabled = true;
  toast('Cancelando carregamento…', 'info');
}

if (cancelLoadBtn) {
  cancelLoadBtn.onclick = () => {
    void requestCancelLoad();
  };
}

let exportCancelRequested = false;
const cancelSaveBtn = $('#cancelSaveBtn');

async function requestCancelExport() {
  if (!state.exporting || exportCancelRequested) return;
  const ok = await confirmDialog({
    title: 'Cancelar salvamento?',
    text: 'As fotos já concluídas permanecem salvas e as próximas da fila não serão processadas.',
    okLabel: 'Sim, cancelar'
  });
  if (!ok || !state.exporting || exportCancelRequested) return;
  exportCancelRequested = true;
  if (cancelSaveBtn) cancelSaveBtn.disabled = true;
  toast('Cancelando processamento…', 'info');
}

if (cancelSaveBtn) {
  cancelSaveBtn.onclick = () => {
    void requestCancelExport();
  };
}

setEngineListener(m => {
  let suffix = '';
  if (m.phase === 'download' && m.loaded < m.total) {
    suffix = ` · baixando motor ${Math.round((m.loaded / m.total) * 100)}% (${(m.loaded / 1048576).toFixed(0)}/${(m.total / 1048576).toFixed(0)} MB)`;
  } else if (m.phase === 'download') {
    suffix = ' · iniciando motor…';
  } else if (m.phase === 'run') {
    suffix = ' · processando…';
  }
  for (const p of [loadProgress, saveProgress]) {
    p.suffix = suffix;
    if (p.visible()) p.refresh();
  }
});

/* ============================================================
   Navegação entre etapas
   ============================================================ */
function goTo(step, { scroll = true } = {}) {
  homeView = false;
  const home = $('#homeSection');
  if (home) home.hidden = true;
  const actionBar = $('.action-bar');
  if (actionBar) actionBar.hidden = false;
  state.step = step;
  state.maxStep = Math.max(state.maxStep, step);
  $$('.step').forEach(section => {
    section.hidden = Number(section.id.replace('step', '')) !== step;
  });
  if (step === 2) refreshTimeline();
  if (step === 3) refreshSaveStep();
  if (step === 4 && !state.results) renderReview();
  updateChrome();
  pwaBackNavigation?.sync();
  if (scroll) window.scrollTo({ top: 0, behavior: 'auto' });
}

function updateChrome() {
  const homeNav = $('.home-nav');
  if (homeNav) homeNav.classList.toggle('active', homeView);
  $$('.stepper li:not(.home-nav)').forEach((li, index) => {
    const n = index + 1;
    const button = $('button', li);
    const dot = $('.dot', li);
    const isCurrentStep = !homeView && n === state.step;
    const isDoneStep = !homeView && n < state.step;
    li.classList.toggle('active', isCurrentStep);
    li.classList.toggle('done', isDoneStep);
    if (dot) dot.textContent = isDoneStep ? '✓' : String(n);
    if (button) {
      button.disabled = Boolean(state.exporting || n > state.maxStep || (state.results && n < 4));
      if (isCurrentStep) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    }
  });

  const back = $('#backBtn');
  const next = $('#nextBtn');
  if (!back || !next) return;
  back.hidden = state.step === 1;
  back.disabled = false;
  next.disabled = false;
  back.textContent = 'Voltar';

  $('#reviewContent').hidden = Boolean(state.results);
  const t4 = $('#t4');
  if (t4) {
    t4.textContent = state.results ? 'Resultado' : state.exporting ? 'Salvando as fotos' : 'Como deseja salvar?';
  }
  const count = state.items.length;
  switch (state.step) {
    case 1:
      next.textContent = count ? `Continuar · ${plural(count, 'foto', 'fotos')}` : 'Continuar';
      next.disabled = !count || state.loading;
      break;
    case 2:
      next.textContent = 'Configurar salvamento';
      break;
    case 3:
      next.textContent = 'Revisar';
      break;
    case 4:
      if (state.results) {
        const allSucceeded = state.results.list.length > 0 && state.results.list.every(result => result.ok);
        back.textContent = 'Alterar configurações';
        back.disabled = allSucceeded;
        back.title = allSucceeded ? 'O salvamento foi concluído com sucesso. Inicie uma nova sessão para alterar as configurações.' : 'Permite ajustar as fotos que ainda não foram salvas.';
        next.textContent = 'Nova sessão';
      } else if (state.exporting) {
        back.disabled = true;
        next.disabled = true;
        next.textContent = 'Salvando…';
      } else {
        next.textContent = state.retryIds ? retryLabel(state.mode, state.retryIds.size) :
          state.mode === 'copy'
            ? `Salvar ${plural(count, 'cópia', 'cópias')}`
            : `Substituir ${plural(count, 'original', 'originais')}`;
      }
      break;
  }
}

const homeNavButton = $('[data-home]');
function showHome() {
  homeView = true;
  $$('.step').forEach(section => { section.hidden = true; });
  const home = $('#homeSection');
  if (home) home.hidden = false;
  const actionBar = $('.action-bar');
  if (actionBar) actionBar.hidden = true;
  updateChrome();
  pwaBackNavigation?.sync();
  window.scrollTo({ top: 0, behavior: 'auto' });
}
if (homeNavButton) homeNavButton.onclick = () => { if (!preparingExport && !state.exporting) showHome(); };
const startFromHome = $('#startFromHome');
async function startFromHomeWithPermissions() {
  if (isNativeAndroid) {
    const bridge = getSafBridge();
    try {
      const readState = typeof bridge?.getMediaReadPermissions === 'function'
        ? await bridge.getMediaReadPermissions()
        : { granted: true, required: false };
      const gpsState = typeof bridge?.getMediaLocationPermission === 'function'
        ? await bridge.getMediaLocationPermission()
        : { granted: true, required: false };
      if ((!readState.granted && readState.required) || (!gpsState.granted && gpsState.required)) {
        const shouldContinue = await showMediaPermissionInfoOnce();
        if (shouldContinue) {
          if (!readState.granted && readState.required && typeof bridge?.requestMediaReadPermissions === 'function') {
            const readResult = await bridge.requestMediaReadPermissions();
            console.info('[PhotoKairos][Android] Permissões de leitura de mídia:', readResult);
          }
          await requestAndroidGpsPermission();
        }
      }
    } catch (permissionError) {
      console.warn('[PhotoKairos][Android] Não foi possível verificar as permissões iniciais:', permissionError);
      toast('Não foi possível verificar todas as permissões. Você poderá concedê-las quando usar os recursos correspondentes.', 'warning');
    }
  }
  goTo(1);
}
if (startFromHome) startFromHome.onclick = () => { void startFromHomeWithPermissions(); };

$$('.stepper button[data-step]').forEach(button => {
  button.onclick = () => {
    const target = Number(button.dataset.step);
    if (preparingExport || state.exporting || target > state.maxStep || target === state.step) return;
    goTo(target);
  };
});

const backBtn = $('#backBtn');
if (backBtn) {
  backBtn.onclick = () => {
    if (preparingExport || state.exporting) return;
    lastExitBackAt = 0;
    if (state.step === 4 && state.results) {
      const allSucceeded = state.results.list.length > 0 && state.results.list.every(result => result.ok);
      if (allSucceeded) return;
      state.retryBaseResults = [...state.results.list];
      const failedIds = state.results.list.filter(result => !result.ok).map(result => result.id).filter(Boolean);
      state.retryIds = new Set(failedIds.length ? failedIds : state.items.map(item => item.id));
      state.results = null;
      showSaveForm();
      goTo(3);
      return;
    }
    goTo(state.step - 1);
  };
}

const nextBtn = $('#nextBtn');
if (nextBtn) {
  nextBtn.onclick = async () => {
    if (preparingExport || state.exporting) return;
    switch (state.step) {
      case 1:
        if (state.loading) return toast('Aguarde o carregamento das fotos terminar.', 'warning');
        if (!state.items.length) return toast('Adicione ao menos uma foto.', 'error');
        goTo(2);
        break;
      case 2:
        if (!computePreview()) return;
        goTo(3);
        break;
      case 3:
        collectNamingSettings();
        if (state.mode === 'copy' && !validatePattern(state.namingSettings.pattern).ok) {
          toast('Corrija o modelo de nome dos arquivos antes de continuar.', 'error');
          namingPatternEl?.focus();
          return;
        }
        goTo(4);
        break;
      case 4:
        if (state.results) {
          const ok = await confirmDialog({
            title: 'Iniciar nova sessão?',
            text: 'A lista de fotos, os grupos e a prévia desta sessão serão descartados.',
            okLabel: 'Nova sessão'
          });
          if (ok) await resetSession();
        } else {
          await startExport();
        }
        break;
    }
  };
}

/* ============================================================
   Botão físico Voltar (APK) e navegação Voltar (PWA)
   ============================================================ */
let lastExitBackAt = 0;
const EXIT_DOUBLE_TAP_MS = 1500;

function handleBackNavigation({ nativeExit = false } = {}) {
  if (state.exporting || state.loading) return 'handled';
  if (preparingExport) return 'handled';

  if (homeView || state.step === 1) {
    const now = Date.now();
    if (now - lastExitBackAt <= EXIT_DOUBLE_TAP_MS) {
      lastExitBackAt = 0;
      if (nativeExit) {
        const appPlugin = window.Capacitor?.Plugins?.App;
        try {
          if (typeof appPlugin?.exitApp === 'function') appPlugin.exitApp();
          else console.warn('Plugin Capacitor App indisponível para encerrar o APK.');
        } catch (err) { console.warn('Não foi possível encerrar o APK:', err); }
        return 'exit';
      }
      // No PWA, o controlador já deixou apenas um sentinela ao entrar em
      // Início/Fotos e não recria entradas após a confirmação: o próximo Voltar
      // encerra o aplicativo instalado sem voltar no histórico do navegador.
      return 'exit';
    }
    lastExitBackAt = now;
    toast('Toque novamente em Voltar para fechar o aplicativo.', 'info', EXIT_DOUBLE_TAP_MS);
    return 'handled';
  }

  lastExitBackAt = 0;
  if (state.step === 4 && state.results) {
    const allSucceeded = state.results.list.length > 0 && state.results.list.every(result => result.ok);
    if (allSucceeded) nextBtn?.click(); // mesma confirmação e ação de Nova sessão
    else backBtn?.click(); // mesma lógica de Alterar configurações
    return 'handled';
  }

  if (state.step === 4) {
    if (state.exporting) return 'handled';
    goTo(3); // ainda não houve processamento: retorna à etapa anterior
    return 'handled';
  }

  goTo(state.step - 1);
  return 'handled';
}

function installBackNavigation() {
  if (isNativeAndroid) {
    // O plugin precisa estar no capacitor.plugins.json gerado pelo cap sync.
    // Acesso via bridge global evita importar o pacote nativo no bundle PWA.
    const appPlugin = window.Capacitor?.Plugins?.App;
    if (typeof appPlugin?.addListener === 'function') {
      Promise.resolve(appPlugin.addListener('backButton', () => {
        handleBackNavigation({ nativeExit: true });
      })).then(listener => {
        window.__photoKairosBackButtonListener = listener;
        console.info('[PhotoKairos][Android] Botão físico Voltar registrado.');
      }).catch(err => console.error('[PhotoKairos][Android] Falha ao registrar botão Voltar:', err));
    } else {
      console.error('[PhotoKairos][Android] Plugin Capacitor App ausente. Confira capacitor.plugins.json no APK.');
    }
    return;
  }
  if (PLATFORM_ID !== Platform.ANDROID_PWA) return;

  // O Chromium marca entradas de histórico criadas sem ativação real como
  // "skippable" e deixa de honrar ativações antigas após um back/forward. Por
  // isso o sentinela é ampliado somente em gestos confiáveis do usuário e nunca
  // dentro do popstate; o pool cobre toques consecutivos sem toque na tela.
  pwaBackNavigation = createPwaBackNavigation({
    history: window.history,
    location: window.location,
    getTargetDepth: () => (homeView || state.step === 1 ? PWA_BACK_EXIT_DEPTH : PWA_BACK_POOL_DEPTH),
    onAction: () => handleBackNavigation()
  });
  window.__photoKairosPwaBackNavigation = pwaBackNavigation;
  onEvent(window, 'popstate', () => pwaBackNavigation?.onPopstate());
  for (const eventName of ['pointerup', 'touchend', 'click', 'keydown']) {
    onEvent(document, eventName, event => {
      if (event?.isTrusted === false) return;
      pwaBackNavigation?.markActivation();
    }, { capture: true, passive: true });
  }
  onEvent(window, 'pageshow', () => pwaBackNavigation?.sync());
}

/* ============================================================
   Extração de data de apoio pelo nome do arquivo (quando sem EXIF)
   ============================================================ */
function extractDateFromFilename(filename) {
  if (!filename) return null;
  let m = filename.match(/(?:^|[^0-9])(20\d{2}|19\d{2})([01]\d)([0-3]\d)[_-]([0-2]\d)([0-5]\d)([0-5]\d)(?:[^0-9]|$)/);
  if (m) {
    const [, y, mo, d, h, mi, s] = m;
    const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    if (!Number.isNaN(dt.getTime()) && dt.getMonth() === Number(mo) - 1 && dt.getDate() === Number(d)) {
      return `${y}:${mo}:${d} ${h}:${mi}:${s}`;
    }
  }
  m = filename.match(/(?:^|[^0-9])(20\d{2}|19\d{2})[-_]?([01]\d)[-]?([0-3]\d)(?:[^0-9]|$)/);
  if (m) {
    const [, y, mo, d] = m;
    const dt = new Date(Number(y), Number(mo) - 1, Number(d), 12, 0, 0);
    if (!Number.isNaN(dt.getTime()) && dt.getMonth() === Number(mo) - 1 && dt.getDate() === Number(d)) {
      return `${y}:${mo}:${d} 12:00:00`;
    }
  }
  return null;
}

/* ============================================================
   Acesso à fonte canônica temporária no PWA
   ============================================================ */
async function resolveReadableSourceFile(item) {
  if (item.stagedRef) {
    const staged = await readStagedGalleryFile(item.stagedRef, {
      name: item.file.name,
      type: item.file.type,
      lastModified: item.file.lastModified,
      size: item.file.size
    });
    if (staged && staged.size === item.file.size) return staged;
    if (item.requiresStaging) throw new Error(`A cópia temporária de ${item.file.name} está indisponível ou incompleta.`);
  } else if (item.requiresStaging) {
    throw new Error(`O arquivo ${item.file.name} não possui cópia temporária validada.`);
  }

  try {
    await item.file.slice(0, 1).arrayBuffer();
    return item.file;
  } catch (err) {
    if (item.handle?.getFile) {
      const fresh = await item.handle.getFile();
      item.file = fresh;
      return fresh;
    }
    throw new Error(`Falha ao ler o arquivo de origem (${item.file.name}): ${err.message}`);
  }
}

/* ============================================================
   Miniatura leve sob demanda com <img loading="lazy">
   ============================================================ */
function recordThumbDiagnostic(item, stage, details = {}) {
  // Diagnóstico temporário da primeira miniatura; não altera o arquivo nem o fluxo EXIF.
  const record = createDiagnosticRecord({
    at: new Date().toISOString(),
    itemId: item?.id || null,
    selectionIndex: item ? state.entries.findIndex(entry => entry.kind === 'photo' && entry.id === item.id) : null,
    file: item?.file?.name || null,
    size: item?.file?.size ?? null,
    type: item?.file?.type || null,
    source: item?.source || null,
    stagedBackend: item?.stagedRef?.backend || null,
    stage,
    ...details,
    module: 'thumbnail',
    platform: PLATFORM_ID
  });
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(record);
  console.info('[PhotoKairos][THUMB-DIAG]', record);
  renderThumbDiagnosticPanel();
}

const THUMB_DIAG_LABELS = {
  'element-created': 'Imagem identificada',
  'input-read-probe-start': 'Teste imediato de leitura iniciado',
  'input-read-probe-success': 'Teste imediato de leitura concluído',
  'input-read-probe-failure': 'Falha no teste imediato de leitura',
  'gps-permission-wait-start': 'Início da espera pela permissão GPS',
  'gps-permission-wait-complete': 'Fim da espera pela permissão GPS',
  'raf-not-connected': 'Elemento não foi inserido na galeria',
  'raf-connected': 'Elemento inserido na galeria',
  'object-url-created': 'URL temporária criada',
  'src-assigned': 'Arquivo associado à miniatura',
  'image-load': 'Imagem carregada',
  'image-error': 'Falha ao carregar imagem',
  'decode-success': 'Decodificação concluída',
  'decode-failure': 'Falha na decodificação',
  'apply-file-empty': 'Arquivo ausente',
  'staged-fallback-start': 'Iniciada tentativa pela cópia temporária',
  'staged-fallback-read': 'Cópia temporária recuperada',
  'staging-start': 'Iniciada gravação temporária',
  'staging-success': 'Gravação temporária concluída',
  'staging-failure': 'Falha na gravação temporária',
  'staging-capabilities': 'Capacidades de leitura disponíveis',
  'opfs-directory': 'Disponibilidade do diretório OPFS',
  'opfs-file-write-start': 'Início da gravação direta no OPFS',
  'opfs-file-write-complete': 'Gravação direta concluída',
  'opfs-file-write-failure': 'Falha na gravação direta',
  'opfs-file-verify': 'Conferência da gravação direta',
  'opfs-partial-cleanup-success': 'Limpeza da gravação parcial concluída',
  'opfs-partial-cleanup-failure': 'Falha ao limpar gravação parcial',
  'arraybuffer-start': 'Início da leitura por arrayBuffer',
  'arraybuffer-success': 'Leitura por arrayBuffer concluída',
  'arraybuffer-failure': 'Falha na leitura por arrayBuffer',
  'filereader-start': 'Início da leitura por FileReader',
  'filereader-success': 'Leitura por FileReader concluída',
  'filereader-failure': 'Falha na leitura por FileReader',
  'opfs-bytes-write-start': 'Início da gravação de bytes no OPFS',
  'opfs-bytes-write-complete': 'Gravação de bytes no OPFS concluída',
  'opfs-bytes-write-failure': 'Falha na gravação de bytes no OPFS',
  'opfs-bytes-verify': 'Conferência dos bytes no OPFS',
  'idb-write-start': 'Início da gravação no IndexedDB',
  'idb-write-complete': 'Gravação no IndexedDB concluída',
  'staging-complete': 'Staging finalizado',
  'staging-terminal-failure': 'Falha definitiva no staging',
  'staged-read-start': 'Início da recuperação temporária',
  'staged-opfs-read': 'Leitura da cópia OPFS',
  'staged-idb-read': 'Leitura da cópia IndexedDB',
  'staged-idb-missing': 'Cópia ausente no IndexedDB',
  'staged-fallback-failure': 'Falha na recuperação da cópia temporária',
  'android-provider-gps-redaction': 'GPS ocultado pelo provedor Android',
  'single-blob-write-retry': 'Nova gravação em bloco único',
  'android-provider-gps-readback-hidden': 'GPS ocultado na leitura; bytes exatos gravados',
  'android-provider-gps-readback-limited': 'Leitura limitada pelo provedor Android; gravação concluída',
  'android-pwa-readback-unavailable': 'Leitura do destino indisponível no Android PWA',
  'save-integrity-readback-limited': 'Integridade do envio validada; leitura do destino limitada',
  'save-integrity-readback-unavailable': 'Integridade do envio validada; leitura do destino indisponível'
};

function renderThumbDiagnosticPanel() {
  const panel = document.getElementById('thumbDiagnosticPanel');
  const list = document.getElementById('thumbDiagnosticList');
  const summary = document.getElementById('thumbDiagnosticSummary');
  const led = document.getElementById('thumbDiagnosticLed');
  if (!panel || !list) return;
  const thumbRecords = window.__PHOTOKAIROS_THUMB_DIAGNOSTICS || [];
  const gpsRecords = window.__PHOTOKAIROS_GPS_DIAGNOSTICS || [];
  const records = [
    ...thumbRecords.map(record => ({ ...record, diagnosticType: 'miniatura' })),
    ...gpsRecords.map(record => ({ ...record, diagnosticType: 'GPS/EXIF' }))
  ].sort((a, b) => String(a.at || a.timestamp || '').localeCompare(String(b.at || b.timestamp || '')));
  if (!records.length) return;
  panel.hidden = false;
  const diagnosticSummary = summarizeDiagnostics(records);
  const statusLabels = {
    ok: 'Sem erros ou avisos',
    attention: 'Atenção necessária',
    error: 'Erro detectado'
  };
  if (summary) {
    const { error, attention, info } = diagnosticSummary.counts;
    summary.textContent = `${statusLabels[diagnosticSummary.status]} · ${error} erro(s) · ${attention} atenção · ${info} informativo(s)`;
  }
  if (led) {
    led.dataset.status = diagnosticSummary.status;
    led.setAttribute('aria-label', statusLabels[diagnosticSummary.status]);
    led.title = statusLabels[diagnosticSummary.status];
  }
  list.replaceChildren();
  records.forEach((record, index) => {
    const row = document.createElement('li');
    const severity = classifyDiagnosticSeverity(record);
    const title = document.createElement('strong');
    const recordLabel = record.module === 'save.integrity'
      ? `Integridade da gravação · ${record.file || 'foto'}`
      : (record.diagnosticType === 'GPS/EXIF' ? 'GPS/EXIF · ' + (record.file || 'foto') : (THUMB_DIAG_LABELS[record.stage] || record.stage));
    title.textContent = `${index + 1}. ${recordLabel}`;
    title.className = `thumb-diag-${severity}`;
    const detail = document.createElement('small');
    const values = Object.entries(record)
      .filter(([key]) => !['at', 'timestamp', 'itemId', 'id', 'file', 'stage', 'diagnosticType', 'severity', 'schemaVersion'].includes(key))
      .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`);
    detail.textContent = `${record.stage || record.diagnosticType} · ${values.join(' · ') || 'Sem detalhes adicionais'}`;
    row.append(title, detail);
    list.append(row);
  });
}

async function compareFileBytesInChunks(first, second, chunkSize = 1024 * 1024) {
  if (!first || !second || first.size !== second.size) return false;
  for (let offset = 0; offset < first.size; offset += chunkSize) {
    const end = Math.min(first.size, offset + chunkSize);
    const [a, b] = await Promise.all([
      first.slice(offset, end).arrayBuffer(),
      second.slice(offset, end).arrayBuffer()
    ]);
    const left = new Uint8Array(a);
    const right = new Uint8Array(b);
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  }
  return true;
}

function recordGpsDiagnostic(item, details = {}) {
  // Nunca incluir coordenadas ou conteúdo binário no relatório.
  const record = createDiagnosticRecord({
    at: new Date().toISOString(),
    itemId: item?.id || null,
    file: item?.file?.name || null,
    fileSize: item?.file?.size ?? null,
    mimeType: item?.file?.type || null,
    source: item?.source || null,
    platform: PLATFORM_ID,
    stagedBackend: item?.stagedRef?.backend || null,
    stagedSize: item?.stagedFile?.size ?? null,
    userAgent: navigator.userAgent,
    module: 'metadata.gps',
    ...details
  });
  window.__PHOTOKAIROS_GPS_DIAGNOSTICS ||= [];
  window.__PHOTOKAIROS_GPS_DIAGNOSTICS.push(record);
  renderThumbDiagnosticPanel();
}

async function downloadDiagnosticBlob(blob, filename) {
  // No APK, o download por <a download> dentro do WebView não abre de forma
  // confiável o seletor de destino. Usa ACTION_CREATE_DOCUMENT via SAF e
  // grava o conteúdo em blocos, inclusive quando o diagnóstico é um ZIP grande.
  if (isNativeAndroid) {
    const bridge = getSafBridge();
    if (!bridge || typeof bridge.createDiagnosticDocument !== 'function') {
      throw new Error('O salvamento nativo do diagnóstico não está disponível neste APK.');
    }
    const mimeType = blob.type || 'application/octet-stream';
    const result = await bridge.createDiagnosticDocument({ filename, mimeType });
    if (result?.cancelled) return { cancelled: true };
    if (!result?.uri) throw new Error('O Android não retornou o destino escolhido para o diagnóstico.');
    await writeSafFile(result.uri, blob, mimeType);
    return { saved: true, native: true };
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return { saved: true, native: false };
}

function buildPhotoKairosDiagnosticPayload(records, attachments = [], attachmentsConsent = 'not-requested') {
  const safeGps = sanitizeDiagnosticData(window.__PHOTOKAIROS_GPS_DIAGNOSTICS || []);
  const allFileAccess = window.__PHOTOKAIROS_THUMB_DIAGNOSTICS || [];
  const safeFileAccess = sanitizeDiagnosticData(allFileAccess);
  // Integridade da gravação fica em uma seção própria do JSON para facilitar
  // a localização do diagnóstico, sem depender de procurar em fileAccess.
  const safeSaveIntegrity = sanitizeDiagnosticData(allFileAccess.filter(record => record?.module === 'save.integrity'));
  return {
    app: 'PhotoKairos',
    diagnosticSchemaVersion: 1,
    exportResults: resultDiagnostic(state.results?.list || state.retryBaseResults || []),
    diagnosticSummary: summarizeDiagnostics(records),
    version: document.getElementById('appVersion')?.textContent || null,
    exportedAt: new Date().toISOString(),
    platform: PLATFORM_ID,
    userAgent: navigator.userAgent,
    note: 'Relatório sem coordenadas GPS e sem conteúdo binário das fotos. As fotos originais só são incluídas quando há autorização explícita.',
    photoAttachmentsConsent: attachmentsConsent,
    photoAttachments: attachments,
    gps: safeGps,
    fileAccess: safeFileAccess,
    saveIntegrity: safeSaveIntegrity
  };
}

async function exportPhotoKairosDiagnostic() {
  const allRecords = [
    ...(window.__PHOTOKAIROS_GPS_DIAGNOSTICS || []),
    ...(window.__PHOTOKAIROS_THUMB_DIAGNOSTICS || [])
  ];
  const diagnosticSummary = summarizeDiagnostics(allRecords);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  // Fotos associadas a erros (vermelho) ou avisos (laranja) podem ser anexadas.
  // Uma solicitação por foto distinta; todas as ocorrências ficam relacionadas no manifesto.
  const attachmentRequests = buildDiagnosticAttachmentRequests(allRecords, classifyDiagnosticSeverity);
  let includeOriginals = false;

  if (attachmentRequests.length) {
    includeOriginals = window.confirm(
      `O diagnóstico contém ${allRecords.filter(record => ['error', 'attention'].includes(classifyDiagnosticSeverity(record))).length} ocorrência(s) de erro/aviso em ${attachmentRequests.length} foto(s) distinta(s). Cada foto será anexada uma única vez.\n\n` +
      'Deseja incluir as fotos originais no arquivo ZIP?\n\n' +
      'Atenção: as fotos podem conter localização GPS, data, horário e outros metadados pessoais. ' +
      'Os arquivos originais serão incluídos sem alteração. Compartilhe o ZIP somente se estiver de acordo.'
    );
  }

  const attachmentEntries = [];
  const attachmentManifest = [];
  if (includeOriginals) {
    for (const request of attachmentRequests) {
      const { itemId, occurrences } = request;
      const item = state.items.find(candidate => candidate.id === itemId);
      let accessError = null;
      const candidates = [];
      if (item?.file) candidates.push({ file: item.file, source: 'original' });
      if (item?.handle?.getFile) {
        try { candidates.push({ file: await item.handle.getFile(), source: 'file-handle' }); }
        catch (error) { accessError = String(error?.message || error).slice(0, 240); }
      }
      if (item?.safUri) {
        try {
          const safFile = await readSafFile(item.safUri, {
            name: item.file?.name || 'foto', type: item.file?.type || 'application/octet-stream',
            lastModified: item.file?.lastModified || 0, size: item.file?.size
          });
          candidates.push({ file: safFile, source: 'saf-original' });
        } catch (error) { accessError = String(error?.message || error).slice(0, 240); }
      }
      // A cópia temporária foi capturada logo após a seleção e pode continuar legível
      // mesmo quando o provedor Android revoga o acesso ao File original.
      if (item?.stagedFile) candidates.push({ file: item.stagedFile, source: 'staged-copy' });

      let attachmentBlob = null;
      let attachmentName = item?.file?.name || `foto-${itemId}`;
      let attachmentSource = null;
      for (const candidate of candidates) {
        try {
          if (!candidate.file || typeof candidate.file.arrayBuffer !== 'function') continue;
          const bytes = await candidate.file.arrayBuffer();
          if (bytes.byteLength !== candidate.file.size) throw new Error(`Leitura incompleta (${bytes.byteLength} de ${candidate.file.size} bytes).`);
          attachmentBlob = new Blob([bytes], { type: candidate.file.type || 'application/octet-stream' });
          attachmentName = candidate.file.name || attachmentName;
          attachmentSource = candidate.source;
          break;
        } catch (error) {
          accessError = String(error?.message || error).slice(0, 240);
        }
      }

      if (attachmentBlob) {
        const path = makeDiagnosticPhotoPath(attachmentName, itemId);
        attachmentEntries.push({ path, file: attachmentBlob });
        attachmentManifest.push({
          itemId, occurrences, file: path, size: attachmentBlob.size,
          included: true, source: attachmentSource
        });
      } else {
        attachmentManifest.push({
          itemId, occurrences, file: item?.file?.name || null, included: false,
          reason: accessError || 'Arquivo original e cópia temporária indisponíveis nesta sessão.'
        });
      }
    }
  }

  const payload = buildPhotoKairosDiagnosticPayload(
    allRecords, attachmentManifest, attachmentRequests.length ? (includeOriginals ? 'granted' : 'declined') : 'not-requested'
  );
  const jsonBlob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });

  if (attachmentEntries.length) {
    try {
      const zip = await createZipBlob([
        { path: 'PhotoKairos_diagnostico.json', file: jsonBlob },
        ...attachmentEntries
      ]);
      const saved = await downloadDiagnosticBlob(zip, `PhotoKairos_diagnostico_${timestamp}.zip`);
      if (saved?.cancelled) return;
      const unavailable = attachmentManifest.filter(entry => !entry.included).length;
      toast(
        unavailable
          ? `Diagnóstico ZIP salvo. ${attachmentEntries.length} foto(s) anexada(s); ${unavailable} indisponível(is).`
          : `Diagnóstico ZIP salvo com ${attachmentEntries.length} foto(s).`,
        unavailable ? 'warning' : 'ok'
      );
      return;
    } catch (zipError) {
      console.warn('[PhotoKairos] Falha ao criar ZIP do diagnóstico; exportando JSON.', zipError);
      const saved = await downloadDiagnosticBlob(jsonBlob, `PhotoKairos_diagnostico_${timestamp}.json`);
      if (saved?.cancelled) return;
      toast('Não foi possível anexar as imagens ao ZIP. O diagnóstico JSON foi salvo normalmente.', 'warning');
      return;
    }
  }

  const saved = await downloadDiagnosticBlob(jsonBlob, `PhotoKairos_diagnostico_${timestamp}.json`);
  if (saved?.cancelled) return;
  if (includeOriginals) {
    toast('Não foi possível anexar as imagens. O diagnóstico JSON foi salvo normalmente.', 'warning');
  } else {
    toast('Diagnóstico JSON salvo sem anexos de fotos.', 'ok');
  }
}
async function copyThumbDiagnostic() {
  const records = window.__PHOTOKAIROS_THUMB_DIAGNOSTICS || [];
  if (!records.length) return;
  const payload = JSON.stringify(records, null, 2);
  const button = document.getElementById('copyThumbDiagnosticBtn');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload);
    } else {
      const area = document.createElement('textarea');
      area.value = payload;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      if (!copied) throw new Error('O navegador não permitiu copiar automaticamente.');
    }
    if (button) button.textContent = 'Diagnóstico copiado';
  } catch (error) {
    if (button) button.textContent = 'Não foi possível copiar';
    console.warn('[PhotoKairos][THUMB-DIAG] Falha ao copiar diagnóstico', error);
  }
}

const exportDiagnosticButton = document.getElementById('exportPhotoKairosDiagnosticBtn');
if (exportDiagnosticButton) exportDiagnosticButton.addEventListener('click', () => {
  exportPhotoKairosDiagnostic().catch(error => {
    console.error('[PhotoKairos][DIAGNOSTIC] Falha ao exportar relatório:', error);
    toast(`Não foi possível exportar o diagnóstico: ${error?.message || error}`, 'error');
  });
});

// Inicia a decodificação da primeira miniatura ainda no fluxo síncrono
// da seleção, antes de qualquer espera por staging ou processamento EXIF.
// Isso recupera a prioridade usada na 0.6.42 sem alterar o fluxo nativo do APK.
function primeGalleryThumbnail(item) {
  if (!item?.file || item.thumbnailUrl || !browserPreviewable.has(item.format)) return false;
  try {
    item.thumbnailUrl = URL.createObjectURL(item.file);
    item.thumbnailFile = item.file;
    item.prioritizeThumbnail = true;
    const warmup = new Image();
    warmup.decoding = 'async';
    warmup.fetchPriority = 'high';
    warmup.src = item.thumbnailUrl;
    item.thumbnailWarmupImage = warmup;
    recordThumbDiagnostic(item, 'gallery-preview-prime-start', {
      fileSize: item.file.size, fileType: item.file.type || null,
      urlCreated: Boolean(item.thumbnailUrl), beforeStaging: true
    });
    if (typeof warmup.decode === 'function') {
      item.thumbnailWarmupPromise = warmup.decode().then(() => {
        item.previewWarmupSucceeded = true;
        item.thumbnailWarmupImage = null;
        recordThumbDiagnostic(item, 'gallery-preview-prime-success', {
          naturalWidth: warmup.naturalWidth, naturalHeight: warmup.naturalHeight
        });
        return true;
      }).catch(error => {
        item.previewWarmupSucceeded = false;
        item.thumbnailWarmupImage = null;
        recordThumbDiagnostic(item, 'gallery-preview-prime-failure', {
          errorName: error?.name || null, errorMessage: error?.message || String(error)
        });
        return false;
      });
    }
    return true;
  } catch (error) {
    recordThumbDiagnostic(item, 'gallery-preview-prime-failure', {
      errorName: error?.name || null, errorMessage: error?.message || String(error)
    });
    return false;
  }
}

function createLazyThumbImage(item, altText = '') {
  const img = document.createElement('img');
  const galleryPhotoIndex = item.source === 'gallery' ? state.entries.findIndex(entry => entry.kind === 'photo' && entry.id === item.id) : -1;
  const isDiagnosticGalleryPhoto = galleryPhotoIndex >= 0 && galleryPhotoIndex < 3;
  const isPwaGallery = item.source === 'gallery' && !isNativeAndroid;
  if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'element-created', {
    previewable: browserPreviewable.has(item.format), format: item.format,
    fileLastModified: item.file?.lastModified ?? null,
    fileConstructor: item.file?.constructor?.name || null,
    fileIsBlob: item.file instanceof Blob,
    userAgent: navigator.userAgent, isAndroid, isNativeAndroid
  });
  img.addEventListener('load', () => {
    if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'image-load', {
      naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight,
      complete: img.complete, currentSrc: img.currentSrc || null
    });
  });
  img.alt = altText;
  const prioritizeThumbnail = Boolean(item.prioritizeThumbnail);
  img.loading = (isAndroid && !isNativeAndroid && !prioritizeThumbnail) ? 'lazy' : 'eager';
  if (prioritizeThumbnail) img.fetchPriority = 'high';
  img.decoding = 'async';

  const applyFile = (file, replace = false) => {
    if (!file) return false;
    if (replace || (item.thumbnailUrl && item.thumbnailFile !== file)) releaseThumbnail(item);
    if (!item.thumbnailUrl) {
      item.thumbnailUrl = URL.createObjectURL(file);
      item.thumbnailFile = file;
      if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'object-url-created', {
        fileSize: file.size, fileType: file.type || null,
        source: file === item.previewBlob ? 'captured-blob' : (file === item.stagedFile ? 'staged-file' : 'original-file'),
        urlCreated: Boolean(item.thumbnailUrl)
      });
    }
    img.src = item.thumbnailUrl;
    if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'src-assigned', {
      connected: img.isConnected, loading: img.loading,
      fileSize: file.size, srcSet: Boolean(img.src)
    });
    if (isDiagnosticGalleryPhoto && typeof img.decode === 'function') {
      img.decode().then(() => recordThumbDiagnostic(item, 'decode-success', {
        naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight
      })).catch(error => recordThumbDiagnostic(item, 'decode-failure', {
        errorName: error?.name || null, errorMessage: error?.message || String(error)
      }));
    }
    return true;
  };

  let previewFiles = [];
  let previewFileIndex = -1;
  let triedStagedFallback = false;
  let fallbackInProgress = false;
  const refreshPreviewFiles = () => {
    const candidates = isPwaGallery
      ? ((item.copyFailed || item.readBlocked) ? [] : [item.stagedFile, item.previewBlob])
      : [item.stagedFile || item.file, item.file, item.stagedFile];
    previewFiles = [...new Set(candidates.filter(Boolean))];
  };
  const showPreviewUnavailable = error => {
    if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'preview-all-sources-failed', {
      errorName: error?.name || null, errorMessage: error?.message || String(error)
    });
    const box = img.parentElement;
    img.remove();
    if (box && !$('.no-preview', box)) {
      const none = document.createElement('div');
      none.className = 'no-preview';
      none.textContent = 'Prévia indisponível';
      box.append(none);
    }
  };
  const tryNextSource = async error => {
    if (fallbackInProgress) return;
    fallbackInProgress = true;
    try {
      // No PWA, nunca troca para o File original enquanto a captura inicial
      // estiver pendente: os bytes capturados são a fonte prioritária da prévia.
      if (isPwaGallery && item.stagingPromise) {
        try {
          if (item.previewBlobPromise) await item.previewBlobPromise;
          const stagedRef = await item.stagingPromise;
          if (stagedRef?.previewBlob) item.previewBlob = stagedRef.previewBlob;
          if (stagedRef && !item.stagedRef) item.stagedRef = stagedRef;
        } catch (stageError) {
          if (stageError?.previewBlob) item.previewBlob = stageError.previewBlob;
          if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'preview-staging-wait-failure', {
            errorName: stageError?.name || null,
            previewBlobReady: Boolean(item.previewBlob)
          });
        }
      }
      refreshPreviewFiles();
      if (previewFileIndex + 1 < previewFiles.length) {
        previewFileIndex += 1;
        const nextFile = previewFiles[previewFileIndex];
        if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'preview-source-fallback', {
          source: nextFile === item.previewBlob ? 'captured-blob' : (nextFile === item.file ? 'original-file' : 'staged-file'),
          fileSize: nextFile.size, fileType: nextFile.type || null
        });
        applyFile(nextFile, true);
        return;
      }
      if (!triedStagedFallback && item.stagedRef) {
        triedStagedFallback = true;
        if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'staged-fallback-start');
        const staged = await readStagedGalleryFile(item.stagedRef, {
          name: item.file.name, type: item.file.type, lastModified: item.file.lastModified, size: item.file.size
        }, (stage, details) => recordThumbDiagnostic(item, stage, details));
        if (staged && staged.size === item.file.size) {
          if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'staged-fallback-read', { stagedSize: staged.size, stagedType: staged.type || null });
          applyFile(staged, true);
          return;
        }
      }
      showPreviewUnavailable(error || new Error('Nenhuma fonte de prévia válida.'));
    } catch (fallbackError) {
      showPreviewUnavailable(fallbackError);
    } finally {
      fallbackInProgress = false;
    }
  };
  img.onerror = () => {
    if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'image-error', {
      complete: img.complete, naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight, currentSrc: img.currentSrc || null,
      connected: img.isConnected, triedStagedFallback, previewFileIndex
    });
    releaseThumbnail(item);
    tryNextSource(new Error('Falha ao decodificar a fonte da miniatura.'));
  };

  const startPreview = async () => {
    if (!img.isConnected) {
      if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'raf-not-connected');
      return;
    }
    if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'raf-connected', {
      loading: img.loading, parentTag: img.parentElement?.tagName || null
    });
    if (item.readBlocked && isDiagnosticGalleryPhoto) {
      recordThumbDiagnostic(item, 'preview-original-after-read-block', {
        fileSize: item.file?.size ?? null, fileType: item.file?.type || null,
        waitingForCapturedBytes: Boolean(isPwaGallery && item.stagingPromise)
      });
    }
    if (isPwaGallery && item.stagingPromise) {
      try {
        if (item.previewBlobPromise) await item.previewBlobPromise;
        if (!item.previewBlob) {
          const stagedRef = await item.stagingPromise;
          if (stagedRef?.previewBlob) item.previewBlob = stagedRef.previewBlob;
          if (stagedRef && !item.stagedRef) item.stagedRef = stagedRef;
        }
      } catch (stageError) {
        if (stageError?.previewBlob) item.previewBlob = stageError.previewBlob;
        if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'preview-staging-wait-failure', {
          errorName: stageError?.name || null, previewBlobReady: Boolean(item.previewBlob)
        });
      }
    }
    refreshPreviewFiles();
    if (isPwaGallery && item.thumbnailWarmupPromise && !item.previewWarmupSucceeded) {
      await item.thumbnailWarmupPromise;
    }
    if (isPwaGallery && (item.copyFailed || item.readBlocked || (!item.stagedFile && !item.previewBlob && !item.previewWarmupSucceeded))) {
      if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'preview-original-after-read-block', {
        fileSize: item.file?.size ?? null, fileType: item.file?.type || null,
        blocked: true, copyFailed: Boolean(item.copyFailed), previewBlobReady: false,
        previewWarmupSucceeded: Boolean(item.previewWarmupSucceeded),
        originalFallbackSuppressed: true
      });
      showPreviewUnavailable(new Error('A cópia temporária desta foto falhou. Clique em "Tentar novamente" no cartão.'));
      return;
    }
    const initialFile = previewFiles[0] || (isPwaGallery ? null : item.file);
    if (isDiagnosticGalleryPhoto) recordThumbDiagnostic(item, 'preview-initial-source', {
      source: initialFile === item.previewBlob ? 'captured-blob' : (initialFile === item.file ? 'original-file' : 'staged-file'),
      readBlocked: Boolean(item.readBlocked), fileSize: initialFile?.size ?? null,
      stagingSettled: !isPwaGallery || !item.stagingPromise || Boolean(item.previewBlob)
    });
    if (initialFile) {
      previewFileIndex = 0;
      applyFile(initialFile, Boolean(item.thumbnailUrl && item.thumbnailFile !== initialFile));
    } else {
      showPreviewUnavailable(new Error('Arquivo sem fonte para pré-visualização.'));
    }
  };

  requestAnimationFrame(() => { startPreview().catch(error => showPreviewUnavailable(error)); });
  return img;
}

function releaseThumbnail(item) {
  if (item?.thumbnailUrl) {
    URL.revokeObjectURL(item.thumbnailUrl);
    item.thumbnailUrl = null;
    item.thumbnailFile = null;
  }
}

/* ============================================================
   Etapa 1 · Fila única baseada na grade, grupos e ordenação
   ============================================================ */
function invalidatePreview() {
  state.preview = [];
  state.results = null;
  state.retryBaseResults = null;
  state.retryIds = null;
  state.maxStep = 1;
}

function getGroupedItemIds() {
  const set = new Set();
  for (const g of state.groups) {
    for (const id of g.memberIds) set.add(id);
  }
  return set;
}

function getUngroupedItems() {
  const groupedIds = getGroupedItemIds();
  return state.items.filter(item => !groupedIds.has(item.id));
}

function findGroupById(groupId) {
  return state.groups.find(g => g.id === groupId) || null;
}

function findGroupContainingItem(itemId) {
  return state.groups.find(g => g.memberIds.includes(itemId)) || null;
}

function syncEntriesWithState() {
  const groupedIds = getGroupedItemIds();
  const validItemIds = new Set(state.items.map(x => x.id));
  const validGroupIds = new Set(state.groups.map(g => g.id));

  const nextEntries = [];
  const seenPhotoIds = new Set();
  const seenGroupIds = new Set();

  for (const entry of state.entries) {
    if (entry.kind === 'group') {
      if (validGroupIds.has(entry.id) && !seenGroupIds.has(entry.id)) {
        seenGroupIds.add(entry.id);
        nextEntries.push({ kind: 'group', id: entry.id });
      }
    } else if (entry.kind === 'photo') {
      if (validItemIds.has(entry.id) && !groupedIds.has(entry.id) && !seenPhotoIds.has(entry.id)) {
        seenPhotoIds.add(entry.id);
        nextEntries.push({ kind: 'photo', id: entry.id });
      }
    }
  }

  for (const g of state.groups) {
    if (!seenGroupIds.has(g.id)) {
      seenGroupIds.add(g.id);
      nextEntries.push({ kind: 'group', id: g.id });
    }
  }

  for (const item of state.items) {
    if (!groupedIds.has(item.id) && !seenPhotoIds.has(item.id)) {
      seenPhotoIds.add(item.id);
      nextEntries.push({ kind: 'photo', id: item.id });
    }
  }

  state.entries = nextEntries;
}

function getQueueItems() {
  syncEntriesWithState();
  const byPhotoId = new Map(state.items.map(item => [item.id, item]));
  const byGroupId = new Map(state.groups.map(group => [group.id, group]));
  const queue = [];
  const seen = new Set();

  for (const entry of state.entries) {
    if (entry.kind === 'group') {
      const group = byGroupId.get(entry.id);
      if (!group) continue;
      for (const memberId of group.memberIds) {
        const item = byPhotoId.get(memberId);
        if (item && !seen.has(item.id)) {
          seen.add(item.id);
          queue.push({ item, group });
        }
      }
    } else if (entry.kind === 'photo') {
      const item = byPhotoId.get(entry.id);
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        queue.push({ item, group: null });
      }
    }
  }

  for (const item of state.items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      queue.push({ item, group: findGroupContainingItem(item.id) });
    }
  }

  return queue;
}

async function addPhotoToGroup(photoId, groupId, { askConfirm = true } = {}) {
  const group = findGroupById(groupId);
  if (!group) return false;
  if (group.memberIds.includes(photoId)) return false;

  const item = state.items.find(x => x.id === photoId);
  if (askConfirm) {
    const ok = await confirmDialog({
      title: `Adicionar foto ao "${group.name}"?`,
      text: `Deseja colocar "${item?.file.name || 'esta foto'}" dentro do grupo "${group.name}"?`,
      okLabel: 'Adicionar ao grupo'
    });
    if (!ok) return false;
  }

  for (const g of state.groups) {
    g.memberIds = g.memberIds.filter(id => id !== photoId);
  }
  state.groups = state.groups.filter(g => g.memberIds.length > 0);

  group.memberIds.push(photoId);
  state.entries = state.entries.filter(en => !(en.kind === 'photo' && en.id === photoId));
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`"${item?.file.name || 'Foto'}" adicionada ao ${group.name}.`, 'ok');
  return true;
}

function dateLine(item) {
  const formatted = formatExifDate(item.metadataDate);
  if (formatted) {
    return { text: item.dateFromName ? `${formatted} (nome)` : formatted, missing: false };
  }
  return { text: item.metadataError ? 'Data não lida' : 'Sem data na foto', missing: true };
}

function formatGroupScheduleSummary(group) {
  const followQueue = group.followQueue !== false;
  if (followQueue) return 'Segue a fila';
  const startDt = parsePartsDateTime(group.startDate, group.startTime);
  const startLabel = startDt ? formatDate(startDt, true) : `${group.startDate} ${group.startTime}`;
  if (group.mode === 'window') {
    return `Janela · início ${startLabel}`;
  }
  return group.intervalMin > 0
    ? `Intervalo ${group.intervalMin} min · ${startLabel}`
    : `Mesmo horário · ${startLabel}`;
}

function renderGallery() {
  const hasItems = state.items.length > 0;
  const emptyEl = $('#emptyState');
  const listEl = $('#listArea');
  const countEl = $('#count');
  if (emptyEl) emptyEl.hidden = hasItems;
  if (listEl) listEl.hidden = !hasItems;
  if (countEl) countEl.textContent = plural(state.items.length, 'foto', 'fotos');
  syncGalleryButtonVisibility();
  syncEntriesWithState();

  const selected = state.items.filter(x => x.selected);
  const selecting = selected.length > 0;
  const selBar = $('#selectionBar');
  const toolbar = $('#listToolbar');
  const selCount = $('#selCount');
  if (selBar) selBar.hidden = !selecting;
  if (toolbar) toolbar.hidden = selecting;
  if (selCount) selCount.textContent = selected.length === 1 ? '1 selecionada' : `${selected.length} selecionadas`;

  const gallery = $('#gallery');
  if (!gallery) return;
  gallery.classList.toggle('selecting', selecting);
  gallery.replaceChildren();

  const byPhotoId = new Map(state.items.map(x => [x.id, x]));
  const byGroupId = new Map(state.groups.map(g => [g.id, g]));

  const gripSvg =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';

  state.entries.forEach((entry, index) => {
    if (entry.kind === 'group') {
      const group = byGroupId.get(entry.id);
      if (!group) return;
      const members = group.memberIds.map(id => byPhotoId.get(id)).filter(Boolean);

      const card = document.createElement('article');
      card.className = 'photo group-card';
      card.dataset.id = `group:${group.id}`;

      const thumb = document.createElement('div');
      thumb.className = 'thumb group-thumb';

      for (let c = 0; c < 4; c++) {
        const cell = document.createElement('div');
        cell.className = 'group-mini-cell';
        const m = members[c];
        if (m && browserPreviewable.has(m.format)) {
          cell.append(createLazyThumbImage(m, ''));
        } else {
          cell.innerHTML =
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="10.5" r="1.4"/><path d="m21 16-4.5-4.5L8 19"/></svg>';
        }
        thumb.append(cell);
      }

      const badge = document.createElement('span');
      badge.className = 'badge-order group-badge';
      badge.textContent = String(index + 1);

      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'grip';
      grip.setAttribute('aria-label', `Mover ${group.name}. Use as setas do teclado ou arraste.`);
      grip.innerHTML = gripSvg;

      const stackPill = document.createElement('span');
      stackPill.className = 'group-stack-badge';
      stackPill.innerHTML =
        '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="4" width="13" height="13" rx="2"/><path d="M8 20h11a1 1 0 0 0 1-1V8"/></svg>';
      const pillTxt = document.createElement('span');
      pillTxt.textContent = `${members.length} fotos`;
      stackPill.append(pillTxt);

      thumb.append(badge, grip, stackPill);

      const meta = document.createElement('div');
      meta.className = 'photo-meta';
      const name = document.createElement('div');
      name.className = 'photo-name';
      name.textContent = group.name;
      const date = document.createElement('div');
      date.className = 'photo-date' + (group.followQueue !== false ? ' group-follow-badge' : '');
      date.textContent = formatGroupScheduleSummary(group);
      meta.append(name, date);

      card.append(thumb, meta);
      gallery.append(card);
      return;
    }

    const item = byPhotoId.get(entry.id);
    if (!item) return;

    const card = document.createElement('article');
    card.className = 'photo' + (item.selected ? ' selected' : '');
    card.dataset.id = item.id;

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (browserPreviewable.has(item.format)) {
      thumb.append(createLazyThumbImage(item, item.file.name));
    } else {
      const none = document.createElement('div');
      none.className = 'no-preview';
      none.textContent = 'Sem prévia';
      thumb.append(none);
    }

    const badge = document.createElement('span');
    badge.className = 'badge-order';
    badge.textContent = String(index + 1);

    const grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'grip';
    grip.setAttribute('aria-label', `Reordenar ${item.file.name}. Use as setas do teclado ou arraste.`);
    grip.innerHTML = gripSvg;

    const mark = document.createElement('span');
    mark.className = 'sel-mark';
    mark.textContent = item.selected ? '✓' : '';
    mark.setAttribute('aria-hidden', 'true');

    thumb.append(badge, grip, mark);

    if (item.copyFailed) {
      card.classList.add('copy-failed');
    }

    const meta = document.createElement('div');
    meta.className = 'photo-meta';
    const name = document.createElement('div');
    name.className = 'photo-name';
    name.textContent = item.relativePath || item.file.name;
    const date = document.createElement('div');
    if (item.copyFailed) {
      date.className = 'photo-date missing copy-failed-msg';
      date.textContent = 'Falha ao copiar da galeria';
      date.title = item.metadataError || 'Falha ao copiar o arquivo para o cache temporário.';
    } else {
      const line = dateLine(item);
      date.className = 'photo-date' + (line.missing ? ' missing' : '');
      date.textContent = line.text;
    }
    meta.append(name, date);

    if (item.copyFailed) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn ghost sm js-retry-copy';
      retryBtn.textContent = 'Tentar novamente';
      retryBtn.setAttribute('aria-label', `Tentar copiar novamente ${item.file.name}`);
      retryBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        retrySingleGalleryCopy(item.id);
      });
      meta.append(retryBtn);
    }

    card.append(thumb, meta);
    gallery.append(card);
  });
}

function handleGroupSelected() {
  const chosen = state.items.filter(x => x.selected);
  if (!chosen.length) {
    toast('Selecione pelo menos 1 foto para criar um grupo.', 'error');
    return;
  }
  syncEntriesWithState();
  const selectedIds = new Set(chosen.map(item => item.id));
  const firstSelectedEntry = state.entries.findIndex(entry => entry.kind === 'photo' && selectedIds.has(entry.id));

  const defs = defaultDateParts();
  const groupNumber = state.groups.length + 1;
  const newGroup = {
    id: crypto.randomUUID(),
    name: `Grupo ${groupNumber}`,
    followQueue: true,
    mode: state.dateMode,
    startDate: $('#startDate')?.value || defs.date,
    startTime: $('#startTime')?.value || defs.time,
    intervalMin: Math.max(0, selectedInterval() || 5),
    endDate: $('#endDate')?.value || defs.date,
    endTime: $('#endTime')?.value || '13:00:00',
    memberIds: chosen.map(item => item.id)
  };
  state.groups.push(newGroup);

  const nextEntries = [];
  let groupInserted = false;
  state.entries.forEach((entry, index) => {
    if (entry.kind === 'photo' && selectedIds.has(entry.id)) {
      if (!groupInserted && (index === firstSelectedEntry || firstSelectedEntry < 0)) {
        nextEntries.push({ kind: 'group', id: newGroup.id });
        groupInserted = true;
      }
      return;
    }
    nextEntries.push(entry);
  });
  if (!groupInserted) nextEntries.push({ kind: 'group', id: newGroup.id });
  state.entries = nextEntries;

  state.items.forEach(item => (item.selected = false));
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`${newGroup.name} criado com ${plural(chosen.length, 'foto', 'fotos')}. Clique nele para configurar.`, 'ok');
}

const selGroupBtn = $('#selGroupBtn');
onEvent(selGroupBtn, 'click', e => {
  e.preventDefault();
  e.stopPropagation();
  handleGroupSelected();
});

async function ungroupGroup(groupId, { askConfirm = true } = {}) {
  const idx = state.groups.findIndex(g => g.id === groupId);
  if (idx < 0) return false;
  const group = state.groups[idx];
  if (askConfirm) {
    const ok = await confirmDialog({
      title: `Desfazer "${group.name}"?`,
      text: 'As fotos voltam a ficar soltas na grade na posição deste grupo.',
      okLabel: 'Desfazer grupo'
    });
    if (!ok) return false;
  }
  const entryIdx = state.entries.findIndex(en => en.kind === 'group' && en.id === groupId);
  const replacementEntries = group.memberIds.map(id => ({ kind: 'photo', id }));
  state.groups.splice(idx, 1);
  if (entryIdx >= 0) {
    state.entries.splice(entryIdx, 1, ...replacementEntries);
  }
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`Grupo "${group.name}" desfeito.`);
  return true;
}

function renderGroupMembersList() {
  const ul = $('#groupMembersList');
  const summary = $('#groupMembersSummary');
  if (!ul) return;
  ul.replaceChildren();

  const byId = new Map(state.items.map(x => [x.id, x]));
  const validIds = draftGroupMemberIds.filter(id => byId.has(id));
  draftGroupMemberIds = validIds;

  if (summary) {
    summary.textContent = `${plural(validIds.length, 'foto no grupo', 'fotos no grupo')}. Use ↑ e ↓ para alterar a ordem.`;
  }

  validIds.forEach((id, idx) => {
    const item = byId.get(id);
    if (!item) return;
    const li = document.createElement('li');
    li.className = 'group-order-row';

    const thumb = document.createElement('div');
    thumb.className = 'group-order-thumb';
    if (browserPreviewable.has(item.format)) {
      thumb.append(createLazyThumbImage(item, ''));
    }

    const name = document.createElement('span');
    name.className = 'group-order-name';
    name.textContent = `${idx + 1}. ${item.file.name}`;

    const btns = document.createElement('div');
    btns.className = 'group-order-btns';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'mini-move-btn';
    upBtn.textContent = '↑';
    upBtn.title = 'Subir posição';
    upBtn.disabled = idx === 0;
    upBtn.onclick = () => {
      if (idx <= 0) return;
      const copy = [...draftGroupMemberIds];
      [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
      draftGroupMemberIds = copy;
      renderGroupMembersList();
    };

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'mini-move-btn';
    downBtn.textContent = '↓';
    downBtn.title = 'Descer posição';
    downBtn.disabled = idx === validIds.length - 1;
    downBtn.onclick = () => {
      if (idx >= validIds.length - 1) return;
      const copy = [...draftGroupMemberIds];
      [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
      draftGroupMemberIds = copy;
      renderGroupMembersList();
    };

    const remBtn = document.createElement('button');
    remBtn.type = 'button';
    remBtn.className = 'mini-move-btn remove';
    remBtn.textContent = '✕';
    remBtn.title = 'Tirar foto do grupo';
    remBtn.onclick = async () => {
      const ok = await confirmDialog({
        title: `Tirar "${item.file.name}" do grupo?`,
        text: 'A foto voltará a aparecer como item separado na grade.',
        okLabel: 'Tirar do grupo'
      });
      if (!ok) return;
      draftGroupMemberIds = draftGroupMemberIds.filter(x => x !== id);
      renderGroupMembersList();
    };

    btns.append(upBtn, downBtn, remBtn);
    li.append(thumb, name, btns);
    ul.append(li);
  });
}

function syncGroupConfigModalMode() {
  const followCheckbox = $('#groupFollowQueue');
  if (followCheckbox) followCheckbox.checked = Boolean(modalFollowQueue);

  const scheduleFields = $('#groupScheduleFields');
  if (scheduleFields) {
    scheduleFields.classList.toggle('group-config-locked', Boolean(modalFollowQueue));
    scheduleFields.setAttribute('aria-disabled', String(Boolean(modalFollowQueue)));
  }

  $$('#groupModeTabs button').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.gmode === modalGroupMode));
    btn.disabled = Boolean(modalFollowQueue);
  });
  const isWin = modalGroupMode === 'window';
  const intField = $('#groupIntervalField');
  const winFields = $('#groupWindowFields');
  if (intField) intField.hidden = isWin;
  if (winFields) winFields.hidden = !isWin;
}

onEvent($('#groupFollowQueue'), 'change', e => {
  modalFollowQueue = Boolean(e.target?.checked);
  syncGroupConfigModalMode();
});

$$('#groupModeTabs button').forEach(btn => {
  btn.onclick = () => {
    if (modalFollowQueue) return;
    modalGroupMode = btn.dataset.gmode;
    syncGroupConfigModalMode();
  };
});

function openGroupConfig(groupId) {
  const group = findGroupById(groupId);
  const dialog = $('#groupConfigDialog');
  if (!group || !dialog) return;
  editingGroupId = groupId;
  draftGroupMemberIds = [...group.memberIds];
  modalFollowQueue = group.followQueue !== false;
  modalGroupMode = group.mode || 'interval';
  $('#groupConfigTitle').textContent = `Configurar ${group.name}`;
  $('#groupNameInput').value = group.name;
  $('#groupStartDate').value = group.startDate;
  $('#groupStartTime').value = group.startTime;
  $('#groupIntervalMin').value = String(group.intervalMin ?? 5);
  $('#groupEndDate').value = group.endDate || group.startDate;
  $('#groupEndTime').value = group.endTime || '13:00:00';
  syncGroupConfigModalMode();
  renderGroupMembersList();
  dialog.showModal();
}

const groupUngroupBtn = $('#groupUngroupBtn');
if (groupUngroupBtn) {
  groupUngroupBtn.onclick = async () => {
    if (!editingGroupId) return;
    const targetId = editingGroupId;
    const removed = await ungroupGroup(targetId, { askConfirm: true });
    if (!removed) return;
    editingGroupId = null;
    draftGroupMemberIds = [];
    $('#groupConfigDialog')?.close();
  };
}

const groupConfigCancel = $('#groupConfigCancel');
if (groupConfigCancel) {
  groupConfigCancel.onclick = () => {
    editingGroupId = null;
    draftGroupMemberIds = [];
    $('#groupConfigDialog')?.close();
  };
}

const groupConfigForm = $('#groupConfigForm');
onEvent(groupConfigForm, 'submit', e => {
  e.preventDefault();
  if (!editingGroupId) return;
  const group = findGroupById(editingGroupId);
  if (!group) return;

  const startDate = $('#groupStartDate')?.value;
  const startTime = $('#groupStartTime')?.value;
  if (!modalFollowQueue) {
    if (!startDate || !startTime) {
      toast('Informe data e hora iniciais válidas para o grupo.', 'error');
      return;
    }
    if (modalGroupMode === 'window') {
      const endDate = $('#groupEndDate')?.value || startDate;
      const endTime = $('#groupEndTime')?.value || startTime;
      const s = parsePartsDateTime(startDate, startTime);
      const en = parsePartsDateTime(endDate, endTime);
      if (!s || !en || en < s) {
        toast('No modo Início e fim, o horário final deve ser igual ou posterior ao inicial.', 'error');
        return;
      }
      group.endDate = endDate;
      group.endTime = endTime;
    } else {
      const mins = Number($('#groupIntervalMin')?.value);
      if (!Number.isFinite(mins) || mins < 0) {
        toast('O intervalo deve ser um número igual ou maior que zero.', 'error');
        return;
      }
      group.intervalMin = mins;
    }
  }

  const removedFromGroup = group.memberIds.filter(id => !draftGroupMemberIds.includes(id));
  group.name = ($('#groupNameInput')?.value || '').trim() || group.name;
  group.followQueue = Boolean(modalFollowQueue);
  group.mode = modalGroupMode;
  if (startDate) group.startDate = startDate;
  if (startTime) group.startTime = startTime;
  group.memberIds = [...draftGroupMemberIds];

  if (group.memberIds.length === 0) {
    const entryIdx = state.entries.findIndex(en => en.kind === 'group' && en.id === group.id);
    state.groups = state.groups.filter(g => g.id !== group.id);
    if (entryIdx >= 0) state.entries.splice(entryIdx, 1);
  } else if (removedFromGroup.length > 0) {
    const entryIdx = state.entries.findIndex(en => en.kind === 'group' && en.id === group.id);
    const insertAt = entryIdx >= 0 ? entryIdx + 1 : state.entries.length;
    state.entries.splice(insertAt, 0, ...removedFromGroup.map(id => ({ kind: 'photo', id })));
  }

  editingGroupId = null;
  draftGroupMemberIds = [];
  $('#groupConfigDialog')?.close();
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`Configuração do ${group.name} salva.`, 'ok');
});

(function setupDropPhotoIntoGroup() {
  const gallery = $('#gallery');
  if (!gallery) return;
  let draggingPhotoId = null;
  let hoveredGroupCard = null;

  function clearHover() {
    if (hoveredGroupCard) {
      hoveredGroupCard.classList.remove('drop-target');
      hoveredGroupCard = null;
    }
  }

  onEvent(gallery, 'pointerdown', e => {
    const grip = e.target?.closest?.('.grip');
    if (!grip) return;
    const card = grip.closest('.photo');
    const rawId = card?.dataset?.id || '';
    if (!rawId || rawId.startsWith('group:')) return;
    draggingPhotoId = rawId;
  });

  onEvent(window, 'pointermove', e => {
    if (!draggingPhotoId) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const candidate = el?.closest?.('.photo.group-card') || null;
    const groupCard = candidate && getGroupDropPosition(
      candidate.getBoundingClientRect(), e.clientX, e.clientY
    ) === 'inside' ? candidate : null;
    if (groupCard !== hoveredGroupCard) {
      clearHover();
      if (groupCard) {
        groupCard.classList.add('drop-target');
        hoveredGroupCard = groupCard;
      }
    }
  });

  onEvent(window, 'pointerup', async () => {
    if (!draggingPhotoId) return;
    const photoId = draggingPhotoId;
    const targetGroupId = hoveredGroupCard?.dataset?.id?.startsWith('group:')
      ? hoveredGroupCard.dataset.id.slice('group:'.length)
      : null;
    draggingPhotoId = null;
    clearHover();
    if (targetGroupId) {
      await addPhotoToGroup(photoId, targetGroupId, { askConfirm: true });
    }
  });

  onEvent(window, 'pointercancel', () => {
    draggingPhotoId = null;
    clearHover();
  });
})();

(function setupGalleryGestures() {
  const gallery = $('#gallery');
  if (!gallery) return;
  let press = null;
  const LONG_MS = 480;

  onEvent(gallery, 'pointerdown', e => {
    if (e.target?.closest?.('.grip')) return;
    const card = e.target?.closest?.('.photo');
    if (!card) return;
    const rawId = card.dataset.id || '';
    if (rawId.startsWith('group:')) return;
    press = { card, x: e.clientX, y: e.clientY, long: false, timer: 0 };
    press.timer = setTimeout(() => {
      press.long = true;
      toggleSelection(rawId, true);
      navigator.vibrate?.(15);
    }, LONG_MS);
  });
  const cancelPress = () => {
    if (press) clearTimeout(press.timer);
  };
  onEvent(gallery, 'pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress();
  });
  onEvent(gallery, 'pointercancel', () => {
    cancelPress();
    press = null;
  });
  onEvent(gallery, 'pointerup', () => cancelPress());
  onEvent(gallery, 'contextmenu', e => e.preventDefault());

  onEvent(gallery, 'click', e => {
    if (e.target?.closest?.('.grip')) return;
    const card = e.target?.closest?.('.photo');
    if (!card) return;
    if (press?.long) {
      press = null;
      return;
    }
    press = null;
    const rawId = card.dataset.id || '';
    if (rawId.startsWith('group:')) {
      openGroupConfig(rawId.slice('group:'.length));
      return;
    }
    const selecting = state.items.some(x => x.selected);
    if (selecting) toggleSelection(rawId);
    else openViewer(rawId);
  });
})();

function toggleSelection(id, forceOn = false) {
  const item = state.items.find(x => x.id === id);
  if (!item) return;
  item.selected = forceOn ? true : !item.selected;
  renderGallery();
}

const selAllBtn = $('#selAllBtn');
if (selAllBtn) {
  selAllBtn.onclick = () => {
    const ungrouped = getUngroupedItems();
    const targetPool = ungrouped.length ? ungrouped : state.items;
    const all = targetPool.every(x => x.selected);
    targetPool.forEach(x => (x.selected = !all));
    renderGallery();
  };
}

const selCancelBtn = $('#selCancelBtn');
if (selCancelBtn) {
  selCancelBtn.onclick = () => {
    state.items.forEach(x => (x.selected = false));
    renderGallery();
  };
}

const selRemoveBtn = $('#selRemoveBtn');
if (selRemoveBtn) {
  selRemoveBtn.onclick = async () => {
    const chosen = state.items.filter(x => x.selected);
    if (!chosen.length) return;
    const ok = await confirmDialog({
      title: `Remover ${plural(chosen.length, 'foto', 'fotos')} da lista?`,
      text: 'Os arquivos não são apagados do aparelho. Eles só saem desta lista.',
      okLabel: 'Remover da lista'
    });
    if (!ok) return;
    const removedIds = new Set(chosen.map(x => x.id));
    await Promise.all(chosen.map(releaseItem));
    state.groups.forEach(g => {
      g.memberIds = g.memberIds.filter(id => !removedIds.has(id));
    });
    state.groups = state.groups.filter(g => g.memberIds.length > 0);
    state.items = state.items.filter(x => !removedIds.has(x.id));
    invalidatePreview();
    renderGallery();
    updateChrome();
    toast(`${plural(chosen.length, 'foto removida', 'fotos removidas')} da lista.`);
  };
}

async function releaseItem(item) {
  releaseThumbnail(item);
  if (item.stagedRef) {
    await removeStagedGalleryFile(item.stagedRef);
    item.stagedRef = null;
  }
}

enableReorder($('#gallery'), (orderIds, focusId) => {
  const parsed = orderIds.map(raw =>
    raw.startsWith('group:') ? { kind: 'group', id: raw.slice('group:'.length) } : { kind: 'photo', id: raw }
  );
  state.entries = parsed;
  invalidatePreview();
  renderGallery();
  updateChrome();
  $(`.photo[data-id="${focusId}"] .grip`)?.focus({ preventScroll: true });
});

let currentSortValue = 'manual';
const sortEl = $('#sort');
if (sortEl) {
  sortEl.onchange = async e => {
    const v = e.target.value;
    if (v === currentSortValue) return;

    if (state.items.length > 1) {
      const hasGroups = state.groups.length > 0;
      const ok = await confirmDialog({
        title: 'Reordenar a fila?',
        text: hasGroups
          ? 'A ordem atual da grade será substituída. Grupos permanecem como cartões na posição correspondente às suas fotos.'
          : 'A ordem atual das fotos na grade será substituída pela ordenação escolhida.',
        okLabel: 'Ordenar'
      });
      if (!ok) {
        e.target.value = currentSortValue;
        return;
      }
    }

    currentSortValue = v;
    const byName = (a, b) => a.file.name.localeCompare(b.file.name, 'pt-BR', { numeric: true });
    const byDate = (a, b) => (a.metadataDate || '\uffff').localeCompare(b.metadataDate || '\uffff');
    const sortedItems = [...state.items];
    if (v === 'name-asc') sortedItems.sort(byName);
    if (v === 'name-desc') sortedItems.sort((a, b) => byName(b, a));
    if (v === 'date-asc') sortedItems.sort(byDate);
    if (v === 'date-desc') sortedItems.sort((a, b) => byDate(b, a));

    const nextEntries = [];
    const insertedGroupIds = new Set();
    for (const item of sortedItems) {
      const grp = findGroupContainingItem(item.id);
      if (grp) {
        if (!insertedGroupIds.has(grp.id)) {
          insertedGroupIds.add(grp.id);
          nextEntries.push({ kind: 'group', id: grp.id });
        }
      } else {
        nextEntries.push({ kind: 'photo', id: item.id });
      }
    }
    state.items = sortedItems;
    state.entries = nextEntries;
    invalidatePreview();
    renderGallery();
    updateChrome();
  };
}

/* ---- Visualizador ---- */
let viewerUrl = null;
async function openViewer(id) {
  const item = state.items.find(x => x.id === id);
  const viewer = $('#viewer');
  if (!item || !viewer || typeof viewer.showModal !== 'function') return;
  if (!browserPreviewable.has(item.format)) {
    toast('Este formato não tem visualização no navegador.', 'warning');
    return;
  }
  try {
    const srcFile = await resolveReadableSourceFile(item);
    if (viewerUrl) {
      URL.revokeObjectURL(viewerUrl);
      viewerUrl = null;
    }
    viewerUrl = URL.createObjectURL(srcFile);
    const img = $('#viewerImg');
    const cap = $('#viewerCaption');
    if (img) {
      img.src = viewerUrl;
      img.alt = item.file.name;
    }
    if (cap) cap.textContent = `${item.file.name} · ${dateLine(item).text}`;
    viewer.showModal();
  } catch (err) {
    toast(friendlyError(err.message).text, 'error');
  }
}

const viewerClose = $('#viewerClose');
if (viewerClose) viewerClose.onclick = () => $('#viewer')?.close();
const viewerEl = $('#viewer');
onEvent(viewerEl, 'click', e => {
  if (e.target?.id === 'viewer') viewerEl.close();
});
onEvent(viewerEl, 'close', () => {
  const img = $('#viewerImg');
  if (img) img.removeAttribute('src');
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = null;
});

/* ---- Importação ---- */
const MEDIA_PERMISSION_NOTE_KEY = 'photokairos.media-location-explained.v1';

async function showMediaPermissionInfoOnce() {
  if (safeStorage('get', MEDIA_PERMISSION_NOTE_KEY) === '1') return true;
  const dialog = $('#mediaPermissionInfoDialog');
  if (!dialog || typeof dialog.showModal !== 'function') {
    window.alert('Para escolher fotos diretamente e preservar a localização GPS original, o PhotoKairos precisa de acesso às fotos. No Android 14 ou superior, você pode permitir acesso total ou selecionar apenas algumas fotos. Também será solicitada a permissão específica para ler a localização GPS dos metadados. Você poderá continuar mesmo se não conceder alguma delas.');
    safeStorage('set', MEDIA_PERMISSION_NOTE_KEY, '1');
    return true;
  }
  return await new Promise(resolve => {
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close', () => {
      // A explicação é apresentada apenas uma vez, mesmo se o usuário fechar a nota.
      safeStorage('set', MEDIA_PERMISSION_NOTE_KEY, '1');
      resolve(dialog.returnValue === 'continue');
    }, { once: true });
    dialog.showModal();
  });
}

async function requestAndroidGpsPermission() {
  if (!isNativeAndroid) return { required: false, granted: false };
  const bridge = getSafBridge();
  if (typeof bridge?.requestMediaLocationPermission !== 'function') return { required: true, granted: false };
  try {
    if (typeof bridge.getMediaLocationPermission === 'function') {
      const current = await bridge.getMediaLocationPermission();
      if (current?.granted) return current;
    }
    const shouldContinue = await showMediaPermissionInfoOnce();
    if (!shouldContinue) return { required: true, granted: false, cancelled: true };
    const permission = await bridge.requestMediaLocationPermission();
    console.info('[PhotoKairos][GPS][Android] Permissão ACCESS_MEDIA_LOCATION:', {
      required: permission?.required ?? null,
      granted: Boolean(permission?.granted)
    });
    return permission || { required: true, granted: false };
  } catch (permissionError) {
    console.warn('[PhotoKairos][GPS][Android] Não foi possível solicitar ACCESS_MEDIA_LOCATION:', permissionError);
    return { required: true, granted: false, error: permissionError.message };
  }
}

async function retrySingleGalleryCopy(itemId) {
  const item = state.items.find(x => x.id === itemId);
  if (!item) return;

  try {
    const sourceFile = item.file;
    const stagedRef = await stageGalleryFile(
      item.id,
      sourceFile,
      (stage, details) => recordThumbDiagnostic(item, stage, details),
      {
        captureBeforeStorage: PLATFORM_POLICY.captureBeforeStorage,
        onPreviewBlob: blob => {
          item.previewBlob = blob;
        }
      }
    );
    const stagedFile = await readStagedGalleryFile(stagedRef, {
      name: sourceFile.name,
      type: sourceFile.type,
      lastModified: sourceFile.lastModified,
      size: sourceFile.size
    });
    if (!stagedFile || stagedFile.size !== sourceFile.size) {
      throw new Error('A cópia temporária não passou na validação de conteúdo.');
    }
    releaseThumbnail(item);
    item.file = sourceFile;
    item.relativePath = sourceFile.webkitRelativePath || sourceFile.name;
    item.stagedRef = stagedRef;
    item.stagedFile = stagedFile;
    if (stagedRef?.previewBlob) item.previewBlob = stagedRef.previewBlob;
    item.copyFailed = false;
    item.copyStatus = 'success';
    item.readBlocked = false;
    item.metadataError = null;

    if (isJpeg(item)) {
      try {
        item.gpsInfo = await readJpegGps(stagedFile);
        item.gpsStatus = item.gpsInfo.status;
      } catch (gpsErr) {
        item.gpsStatus = 'unknown';
        item.gpsInfo = { status: 'unknown', reason: gpsErr?.message || 'gps-error' };
      }
    }
    const meta = await readPhotoMetadata(stagedFile);
    if (meta.date) {
      item.metadataDate = meta.date;
      item.dateFromName = false;
    } else {
      const nameDate = extractDateFromFilename(sourceFile.name);
      if (nameDate) {
        item.metadataDate = nameDate;
        item.dateFromName = true;
      }
    }
    renderGallery();
    updateChrome();
    toast(`Cópia concluída: ${sourceFile.name}`, 'ok');
  } catch (retryErr) {
    if (item.stagedRef) {
      await removeStagedGalleryFile(item.stagedRef).catch(() => {});
      item.stagedRef = null;
    }
    item.stagedFile = null;
    item.previewBlob = null;
    item.copyFailed = true;
    item.copyStatus = 'failed';
    item.readBlocked = true;
    const isRevoked = retryErr?.name === 'NotReadableError' || /NotReadableError/i.test(retryErr?.message || '');
    item.metadataError = isRevoked
      ? `O navegador revogou o acesso temporário ao arquivo "${item.file.name}". Remova este cartão e selecione a foto novamente pela galeria.`
      : `Falha ao copiar "${item.file.name}" para o cache temporário: ${retryErr?.message || retryErr}`;
    renderGallery();
    toast(item.metadataError, 'error');
  }
}

async function addFiles(entries, handlesByKey = new Map(), { source = 'files', mediaLocationPermissionChecked = false, browserReturnWaitMs = null } = {}) {
  const sessionGeneration = importSessionGeneration;
  const isStaleSession = () => sessionGeneration !== importSessionGeneration;
  if (state.loading) {
    toast('Aguarde o carregamento atual terminar.', 'warning');
    return;
  }

  const candidateItems = [];

  for (const entry of entries) {
    const file = entry instanceof File ? entry : entry.file;
    const relativePath =
      entry instanceof File ? file.webkitRelativePath || file.name : entry.relativePath || file.name;
    if (!isSupportedImageFile(file)) continue;
    const format = ext(file.name) || (file.type?.split('/')[1]?.toLowerCase() === 'jpeg' ? 'jpg' : file.type?.split('/')[1]?.toLowerCase()) || 'jpg';
    const duplicate = state.items.some(
      x => x.relativePath === relativePath && x.file.size === file.size && x.file.lastModified === file.lastModified
    );
    if (duplicate) continue;

    const handle =
      entry instanceof File ? handlesByKey.get(`${file.name}|${file.size}|${file.lastModified}`) : entry.handle;

    candidateItems.push({
      id: crypto.randomUUID(),
      file,
      source,
      stagedRef: null,
      stagedFile: null,
      copyStatus: (!isNativeAndroid && source === 'gallery') ? 'pending' : 'not_required',
      requiresStaging: PLATFORM_POLICY.requiresStaging,
      format,
      relativePath,
      selected: false,
      metadataDate: null,
      dateFromName: false,
      metadataError: null,
      gpsStatus: 'not_checked',
      gpsInfo: null,
      handle: handle || entry.handle || null,
      safUri: entry.safUri || null
    });
  }

  if (!candidateItems.length) {
    toast('Nenhuma foto compatível encontrada (JPG, PNG, HEIC, TIFF ou WEBP).', 'error');
    return;
  }

  // No PWA, todas as origens usam a mesma cópia temporária validada.
  // No APK, preserva-se exatamente a regra anterior: staging JS apenas na galeria.
  const shouldStageFiles = PLATFORM_POLICY.requiresStaging || (PLATFORM_ID === Platform.ANDROID_APK && source === 'gallery');
  const isPwaGalleryImport = source === 'gallery' && !isNativeAndroid;

  // Inicia a captura sequencial dos bytes em memória imediatamente no mesmo tick
  // do evento de seleção (antes de qualquer await de permissão ou OPFS) para que
  // o Android Chrome PWA não revogue o descritor temporário, mantendo a ordem
  // estrita (cópia validada → renderização das miniaturas → leitura de metadados).
  const immediateStagingPromises = new Map();
  if (shouldStageFiles) {
    let captureChain = null;
    for (let i = 0; i < candidateItems.length; i++) {
      const item = candidateItems[i];
      if (i < 3) recordThumbDiagnostic(item, 'staging-start', {
        size: item.file.size,
        type: item.file.type || null,
        initiatedImmediately: true,
        sequentialPwaGallery: isPwaGalleryImport,
        browserReturnWaitMs: isPwaGalleryImport ? browserReturnWaitMs : null
      });
      let resolvePreviewBlob;
      item.previewBlobPromise = new Promise(resolve => { resolvePreviewBlob = resolve; });
      const runStage = () => stageGalleryFile(
        item.id,
        item.file,
        i < 3 ? (stage, details) => recordThumbDiagnostic(item, stage, details) : undefined,
        {
          captureBeforeStorage: PLATFORM_POLICY.captureBeforeStorage,
          // A galeria PWA usa captureChain local: não deve aguardar a fila
          // global, que pode pertencer a uma seleção anterior já concluída.
          bypassCaptureQueue: isPwaGalleryImport || (PLATFORM_ID === Platform.ANDROID_PWA && source === 'zip'),
          sessionGuard: PLATFORM_ID === Platform.ANDROID_PWA,
          onPreviewBlob: blob => {
            item.previewBlob = blob;
            resolvePreviewBlob(blob);
          }
        }
      );
      // A primeira captura começa imediatamente no mesmo stack do evento change;
      // somente os arquivos seguintes aguardam a conclusão do anterior.
      const stagingPromise = isPwaGalleryImport
        ? (i === 0 ? (captureChain = runStage()) : (captureChain = captureChain.then(runStage, runStage)))
        : runStage();
      stagingPromise.then(stagedRef => {
        if (!item.previewBlob) resolvePreviewBlob(stagedRef?.previewBlob || null);
      }).catch(stageError => {
        if (stageError?.previewBlob) item.previewBlob = stageError.previewBlob;
        resolvePreviewBlob(item.previewBlob || null);
      });
      immediateStagingPromises.set(item.id, stagingPromise);
      item.stagingPromise = stagingPromise;
    }
  }

  let permissionWaitStarted = null;
  if (candidateItems.some(isJpeg) && !mediaLocationPermissionChecked) {
    permissionWaitStarted = performance.now();
    if (source === 'gallery' && candidateItems[0]) {
      recordThumbDiagnostic(candidateItems[0], 'gps-permission-wait-start', {
        inputStillRetained: true
      });
    }
    await requestAndroidGpsPermission();
    if (isStaleSession()) return;
    if (source === 'gallery' && candidateItems[0]) {
      recordThumbDiagnostic(candidateItems[0], 'gps-permission-wait-complete', {
        durationMs: Math.round((performance.now() - permissionWaitStarted) * 10) / 10,
        inputStillRetained: true
      });
    }
  }

  loadCancelRequested = false;
  state.loading = true;
  await setKeepScreenOn(true);
  if (isStaleSession()) { await setKeepScreenOn(false); return; }
  if (cancelLoadBtn) {
    cancelLoadBtn.hidden = false;
    cancelLoadBtn.disabled = false;
  }
  loadProgress.set(0, 'Iniciando carregamento…');
  updateChrome();

  const addedItems = [];
  let wasCancelled = false;

  try {
    // As miniaturas são iniciadas após o staging e depois que seus elementos
    // estiverem conectados ao DOM, evitando corrida no primeiro JPG da galeria.

    // No PWA, arquivos, pastas e galeria são lidos a partir da cópia temporária.
    // O fluxo nativo do APK permanece inalterado.
    if (shouldStageFiles) {
      for (let i = 0; i < candidateItems.length; i++) {
        if (loadCancelRequested) {
          wasCancelled = true;
          break;
        }
        const item = candidateItems[i];
        loadProgress.set((i / candidateItems.length) * 0.4, `Salvando cópia temporária ${i + 1} de ${candidateItems.length} · ${item.file.name}`);
        try {

          const stagingPromise = immediateStagingPromises.get(item.id) || stageGalleryFile(
            item.id,
            item.file,
            i < 3 ? (stage, details) => recordThumbDiagnostic(item, stage, details) : undefined
          );
          item.stagedRef = await stagingPromise;
          if (isStaleSession()) {
            if (item.stagedRef) await removeStagedGalleryFile(item.stagedRef).catch(() => {});
            return;
          }
          if (item.stagedRef?.previewBlob) item.previewBlob = item.stagedRef.previewBlob;
          if (item.requiresStaging) {
            item.stagedFile = await readStagedGalleryFile(item.stagedRef, {
              name: item.file.name, type: item.file.type, lastModified: item.file.lastModified, size: item.file.size
            });
            if (isStaleSession()) {
              if (item.stagedRef) await removeStagedGalleryFile(item.stagedRef).catch(() => {});
              return;
            }
            if (!item.stagedFile || item.stagedFile.size !== item.file.size) throw new Error('A cópia temporária não passou na validação de leitura.');
          }
          item.copyFailed = false;
          if (isPwaGalleryImport) item.copyStatus = 'success';
          item.readBlocked = false;
          if (i < 3) recordThumbDiagnostic(item, 'staging-success', {
            backend: item.stagedRef?.backend || null,
            stagedBackend: item.stagedRef?.stagedBackend || null,
            writeMode: item.stagedRef?.writeMode || null,
            fallbackReason: item.stagedRef?.fallbackReason || null
          });
        } catch (stageErr) {
          if (i < 3) recordThumbDiagnostic(item, 'staging-failure', {
            errorName: stageErr?.name || null,
            errorMessage: stageErr?.message || String(stageErr)
          });
          if (isPwaGalleryImport) {
            if (item.stagedRef) {
              await removeStagedGalleryFile(item.stagedRef).catch(() => {});
              item.stagedRef = null;
            }
            item.stagedFile = null;
            item.previewBlob = null;
            item.copyFailed = true;
            item.copyStatus = 'failed';
            item.readBlocked = true;
            item.metadataError = `Falha ao copiar "${item.file.name}" para o cache temporário: ${stageErr?.message || 'erro de leitura'}`;
          } else {
            if (stageErr?.previewBlob) item.previewBlob = stageErr.previewBlob;
            if (item.requiresStaging || stageErr?.name === 'NotReadableError' || /NotReadableError/i.test(stageErr?.message || '')) {
              item.readBlocked = true;
              item.metadataError = `O navegador não permitiu criar uma cópia temporária legível (${item.file.name}).`;
            } else {
              item.metadataError = `Falha ao criar/validar a cópia temporária (${item.file.name}): ${stageErr.message}`;
            }
          }
        }
        if (isStaleSession()) return;
        if (loadCancelRequested) {
          if (item.stagedRef) {
            await removeStagedGalleryFile(item.stagedRef).catch(() => {});
            item.stagedRef = null;
          }
          wasCancelled = true;
          break;
        }
        state.items.push(item);
        state.entries.push({ kind: 'photo', id: item.id });
        addedItems.push(item);
      }
    } else {
      state.items.push(...candidateItems);
      state.entries.push(...candidateItems.map(item => ({ kind: 'photo', id: item.id })));
      addedItems.push(...candidateItems);
    }

    if (addedItems.length > 0) {
      invalidatePreview();
      currentSortValue = 'manual';
      if ($('#sort')) $('#sort').value = 'manual';
      renderGallery();
      updateChrome();
    }

    const baseFraction = shouldStageFiles ? 0.4 : 0;
    const spanFraction = 1 - baseFraction;

    for (let n = 0; n < addedItems.length; n++) {
      if (isStaleSession()) return;
      if (loadCancelRequested) {
        wasCancelled = true;
        break;
      }
      const item = addedItems[n];
      loadProgress.set(baseFraction + (n / addedItems.length) * spanFraction, `Carregando ${n + 1} de ${addedItems.length} · ${item.file.name}`);

      if (item.copyFailed) {
        continue;
      }

      try {
        const readableFile = await resolveReadableSourceFile(item);
        if (isJpeg(item)) {
          try {
            let originalGpsStatus = 'not_compared';
            let originalGpsReason = null;
            if (item.requiresStaging && !(item.source === 'gallery' && !isNativeAndroid)) {
              try {
                const originalGps = await readJpegGps(item.file);
                originalGpsStatus = originalGps.status;
                originalGpsReason = originalGps.reason || null;
              } catch (originalGpsError) {
                originalGpsStatus = 'read_failed';
                originalGpsReason = originalGpsError?.name || originalGpsError?.message || 'read-error';
              }
            }
            item.gpsInfo = await readJpegGps(readableFile);
            item.gpsStatus = item.gpsInfo.status;
            console.info('[PhotoKairos][GPS] Diagnóstico da leitura:', {
              platform: isNativeAndroid ? 'android' : 'web',
              file: item.file.name,
              fileSize: item.file.size,
              source: item.source,
              originalGpsStatus,
              originalGpsReason,
              metadataSource: item.stagedRef ? item.stagedRef.backend : 'original',
              stagedSize: item.stagedFile?.size ?? null,
              stagedBackend: item.stagedRef?.backend || null,
              uriScheme: item.safUri ? (() => { try { return new URL(item.safUri).protocol; } catch { return 'uri-desconhecida'; } })() : item.handle ? 'file-system-handle' : 'file-picker',
              uriAuthority: item.safUri ? (() => { try { return new URL(item.safUri).host; } catch { return 'desconhecida'; } })() : null,
              gpsStatus: item.gpsStatus,
              gpsReason: item.gpsInfo.reason || null,
              gpsVersion: item.gpsInfo.version || null,
              latitudeReference: item.gpsInfo.latRef || null,
              hasLatitude: Array.isArray(item.gpsInfo.lat),
              longitudeReference: item.gpsInfo.lonRef || null,
              hasLongitude: Array.isArray(item.gpsInfo.lon),
              hasAltitude: Array.isArray(item.gpsInfo.altitude)
            });
            let exifToolComparison = null;
            // O ExifTool é consultado somente no PWA e somente quando o parser rápido
            // acusa GPS zerado. O fluxo nativo do APK não executa esta rotina.
            if (!isNativeAndroid && item.gpsStatus === 'redacted' && item.source !== 'gallery') {
              try {
                const exifToolOriginal = await readJpegGpsWithExifTool(item.file);
                const readableIsOriginal = readableFile === item.file;
                const exifToolReadable = readableIsOriginal
                  ? exifToolOriginal
                  : await readJpegGpsWithExifTool(readableFile);
                const sourceAndStagedBytesEqual = readableIsOriginal
                  ? true
                  : await compareFileBytesInChunks(item.file, readableFile);
                exifToolComparison = {
                  source: exifToolOriginal,
                  readable: exifToolReadable,
                  sourceAndReadableAreSameObject: readableIsOriginal,
                  sourceAndReadableBytesEqual: sourceAndStagedBytesEqual
                };
              } catch (exifToolError) {
                exifToolComparison = {
                  error: exifToolError?.name || 'ExifToolError',
                  message: String(exifToolError?.message || 'ExifTool GPS diagnostic failed').slice(0, 240)
                };
              }
            }
            item.gpsDiagnosticRecorded = true;
            recordGpsDiagnostic(item, {
              stage: 'gps-read-complete', originalGpsStatus, originalGpsReason,
              exifToolComparison,
              gpsStatus: item.gpsStatus, gpsReason: item.gpsInfo.reason || null,
              metadataSource: item.stagedRef?.backend || 'original',
              stagedSize: item.stagedFile?.size ?? null,
              sizeMatches: item.stagedFile ? item.stagedFile.size === item.file.size : null,
              gpsVersionPresent: Boolean(item.gpsInfo.version),
              hasLatitude: Array.isArray(item.gpsInfo.lat),
              hasLongitude: Array.isArray(item.gpsInfo.lon),
              hasAltitude: Array.isArray(item.gpsInfo.altitude)
            });
          } catch (gpsError) {
            item.gpsStatus = 'unknown';
            item.gpsInfo = { status: 'unknown', reason: gpsError.message };
            item.gpsDiagnosticRecorded = true;
            recordGpsDiagnostic(item, { stage: 'gps-read-error', gpsStatus: 'unknown', gpsReason: gpsError?.name || gpsError?.message || 'read-error' });
          }
        }
        const meta = await readPhotoMetadata(readableFile);
        if (isStaleSession()) return;
        if (meta.date) {
          item.metadataDate = meta.date;
          item.dateFromName = false;
        } else {
          const nameDate = extractDateFromFilename(item.file.name);
          if (nameDate) {
            item.metadataDate = nameDate;
            item.dateFromName = true;
          }
        }
      } catch (err) {
        if (isJpeg(item) && !item.gpsDiagnosticRecorded) {
          let originalStatus = 'not_read';
          let originalReason = null;
          if (item.source === 'gallery' && !isNativeAndroid) {
            originalStatus = 'not_compared';
            originalReason = 'original-read-skipped-after-gallery-staging';
          } else {
            try {
              const originalGps = await readJpegGps(item.file);
              originalStatus = originalGps.status;
              originalReason = originalGps.reason || null;
            } catch (diagnosticReadError) {
              originalStatus = 'read_failed';
              originalReason = diagnosticReadError?.name || diagnosticReadError?.message || 'read-error';
            }
          }
          recordGpsDiagnostic(item, {
            stage: item.stagedRef ? 'metadata-read-failure' : (item.readBlocked ? 'staging-failure' : 'source-read-failure'),
            originalGpsStatus: originalStatus, originalGpsReason: originalReason,
            gpsStatus: 'not_read', gpsReason: err?.name || err?.message || 'metadata-read-error',
            metadataSource: item.stagedRef?.backend || 'unavailable',
            stagingRequired: Boolean(item.requiresStaging), readBlocked: Boolean(item.readBlocked)
          });
          item.gpsDiagnosticRecorded = true;
        }
        if (isJpeg(item) && item.gpsStatus === 'not_checked' && !item.readBlocked) {
          try {
            item.gpsInfo = await readJpegGps(await resolveReadableSourceFile(item));
            item.gpsStatus = item.gpsInfo.status;
          } catch (gpsError) {
            item.gpsStatus = 'unknown';
            item.gpsInfo = { status: 'unknown', reason: gpsError.message };
          }
        }
        const nameDate = extractDateFromFilename(item.file.name);
        if (nameDate) {
          item.metadataDate = nameDate;
          item.dateFromName = true;
        } else {
          item.metadataError = item.metadataError || err.message;
        }
      }

      const card = $(`.photo[data-id="${item.id}"]`);
      if (card) {
        const line = dateLine(item);
        const dateEl = $('.photo-date', card);
        if (dateEl) {
          dateEl.textContent = line.text;
          dateEl.classList.toggle('missing', line.missing);
        }
      }
    }
  } finally {
    if (isStaleSession()) return;
    state.loading = false;
    loadCancelRequested = false;
    if (cancelLoadBtn) {
      cancelLoadBtn.hidden = true;
      cancelLoadBtn.disabled = false;
    }
    if (!state.exporting) {
      await setKeepScreenOn(false);
    }
  }

  if (wasCancelled) {
    loadProgress.hide();
    renderGallery();
    updateChrome();
    toast(
      addedItems.length
        ? `Carregamento cancelado · ${plural(addedItems.length, 'foto adicionada', 'fotos adicionadas')}.`
        : 'Carregamento cancelado.',
      'info'
    );
    return;
  }

  loadProgress.set(1, `${plural(addedItems.length, 'foto carregada', 'fotos carregadas')}`);
  loadProgress.hide(1400);
  updateChrome();
  const without = addedItems.filter(x => !x.metadataDate).length;
  toast(
    without
      ? `${plural(addedItems.length, 'foto adicionada', 'fotos adicionadas')} · ${without} sem data na foto.`
      : `${plural(addedItems.length, 'foto adicionada', 'fotos adicionadas')}.`,
    'ok'
  );
}

if (!isAndroid && 'showOpenFilePicker' in window) {
  $$('.js-pick-files').forEach(label =>
    onEvent(label, 'contextmenu', async event => {
      event.preventDefault();
      try {
        const handles = await window.showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: 'Imagens',
              accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.tif', '.tiff', '.webp'] }
            }
          ]
        });
        const entries = [];
        for (const handle of handles) {
          entries.push({ file: await handle.getFile(), handle, relativePath: handle.name });
        }
        await addFiles(entries, new Map(), { source: 'files' });
      } catch (err) {
        if (err.name !== 'AbortError') toast(`Não foi possível abrir o seletor: ${err.message}`, 'error');
      }
    })
  );
}

onEvent($('#files'), 'change', e => {
  addFiles([...(e.target.files || [])], new Map(), { source: 'files' });
  e.target.value = '';
});
onEvent($('#zipFiles'), 'change', async e => {
  if (!PLATFORM_POLICY.zipImport) return;
  const zip = e.target.files?.[0];
  e.target.value = '';
  if (!zip) return;
  try {
    const entries = await extractPhotoFilesFromZip(zip);
    await addFiles(entries, new Map(), { source: 'zip' });
  } catch (error) {
    toast(`Não foi possível importar o ZIP: ${error?.message || error}`, 'error');
  }
});
onEvent(document, 'click', async e => {
  const picker = e.target?.closest?.('.js-pick-gallery');
  if (!picker || !isNativeAndroid) return;
  e.preventDefault();
  const nativeBridge = getSafBridge();
  if (!nativeBridge || typeof nativeBridge.pickMedia !== 'function') {
    $('#galeria')?.click();
    return;
  }
  try {
    let nativePermissionChecked = false;
    const nativeEntries = await pickNativeAndroidMedia(async rows => {
      const hasJpeg = rows.some(row => /\.jpe?g$/i.test(row?.name || '') || /^image\/jpeg$/i.test(row?.mimeType || ''));
      if (hasJpeg) {
        await requestAndroidGpsPermission();
        nativePermissionChecked = true;
      }
    });
    if (nativeEntries === null) {
      $('#galeria')?.click();
      return;
    }
    if (nativeEntries.length) await addFiles(nativeEntries, new Map(), { source: 'gallery', mediaLocationPermissionChecked: nativePermissionChecked });
  } catch (error) {
    console.error('[PhotoKairos][Galeria nativa] Falha ao selecionar/importar mídia:', error);
    toast(`Não foi possível importar as fotos selecionadas: ${error?.message || error}`, 'error');
  }
}, true);

async function waitForPwaGalleryBrowserReturn() {
  const started = performance.now();
  const minimumDelayMs = 250;
  const stableWindowMs = 120;
  const maximumWaitMs = 1600;
  const isReturned = () => document.visibilityState === 'visible' &&
    (typeof document.hasFocus !== 'function' || document.hasFocus());

  // O evento change pode chegar enquanto o Chrome ainda está retomando o foco
  // depois do seletor Android. Aguarda visibilidade/foco estáveis antes de ler
  // qualquer File; o limite evita bloquear a importação em navegadores que não
  // reportam hasFocus() de forma confiável.
  await new Promise(resolve => {
    let stableTimer = null;
    let minimumTimer = null;
    let maximumTimer = null;
    let finished = false;
    const cleanup = () => {
      if (stableTimer !== null) clearTimeout(stableTimer);
      if (minimumTimer !== null) clearTimeout(minimumTimer);
      if (maximumTimer !== null) clearTimeout(maximumTimer);
      window.removeEventListener('focus', evaluate);
      window.removeEventListener('pageshow', evaluate);
      document.removeEventListener('visibilitychange', evaluate);
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve();
    };
    const evaluate = () => {
      if (finished) return;
      if (stableTimer !== null) clearTimeout(stableTimer);
      stableTimer = null;
      if (performance.now() - started < minimumDelayMs || !isReturned()) return;
      stableTimer = setTimeout(finish, stableWindowMs);
    };
    window.addEventListener('focus', evaluate);
    window.addEventListener('pageshow', evaluate);
    document.addEventListener('visibilitychange', evaluate);
    minimumTimer = setTimeout(evaluate, minimumDelayMs);
    maximumTimer = setTimeout(finish, maximumWaitMs);
    evaluate();
  });

  return Math.round((performance.now() - started) * 10) / 10;
}

onEvent($('#galeria'), 'change', async e => {
  const input = e.target;
  const selectedFiles = [...(input.files || [])];
  try {
    // Mantém o input e as referências dos arquivos vivos durante a retomada
    // do Chrome e até o staging terminar. Aplica-se somente ao PWA da galeria.
    const browserReturnWaitMs = PLATFORM_POLICY.waitForGalleryBrowserReturn && selectedFiles.length
      ? await waitForPwaGalleryBrowserReturn()
      : null;
    await addFiles(selectedFiles, new Map(), { source: 'gallery', browserReturnWaitMs });
  } finally {
    input.value = '';
  }
});
onEvent($('#folderFiles'), 'change', e => {
  // O input webkitdirectory entrega também arquivos de subpastas; mantém apenas o nível escolhido.
  const selected = [...(e.target.files || [])];
  const files = selected.filter(file => {
    const relative = String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
    return relative.split('/').filter(Boolean).length <= 2;
  });
  if (files.length < selected.length) {
    toast(`${selected.length - files.length} arquivo(s) de subpastas ignorado(s).`, 'info');
  }
  addFiles(files.map(file => ({ file, relativePath: file.name })), new Map(), { source: 'folder' });
  e.target.value = '';
});

async function importDirectoryHandle(dirHandle) {
  const files = [];
  // Importa somente arquivos diretamente dentro da pasta selecionada; subdiretórios são ignorados.
  for await (const [name, handle] of dirHandle.entries()) {
    if (handle.kind === 'file' && allowed.has(ext(name))) {
      files.push({ file: await handle.getFile(), handle, relativePath: name });
    }
  }
  await addFiles(files, new Map(), { source: 'folder' });
}

async function importSafDirectory() {
  const bridge = getSafBridge();
  if (!bridge?.pickDirectory || !bridge?.listFiles || (!bridge?.beginReadFile && !bridge?.readFileBase64)) {
    throw new Error('O seletor de pastas SAF não está disponível nesta versão do APK.');
  }
  const picked = await bridge.pickDirectory();
  if (!picked?.uri) return;
  const listing = await bridge.listFiles({ treeUri: picked.uri, recursive: false });
  const files = listing?.files || [];
  if (!files.length) {
    toast('Nenhuma foto compatível encontrada diretamente nesta pasta.', 'error');
    return;
  }
  if (files.some(file => /\.jpe?g$/i.test(file.name || ''))) await requestAndroidGpsPermission();
  const entries = [];
  loadCancelRequested = false;
  state.loading = true;
  await setKeepScreenOn(true);
  if (cancelLoadBtn) {
    cancelLoadBtn.hidden = false;
    cancelLoadBtn.disabled = false;
  }
  let wasCancelled = false;
  try {
    for (let i = 0; i < files.length; i++) {
      if (loadCancelRequested) {
        wasCancelled = true;
        break;
      }
      const source = files[i];
      loadProgress.set(i / files.length, `Lendo ${i + 1} de ${files.length} · ${source.name}`);
      const file = await readSafFile(source.uri, {
        name: source.name,
        type: source.mimeType || 'application/octet-stream',
        lastModified: Number(source.lastModified || 0),
        size: Number(source.size || 0)
      });
      if (loadCancelRequested) {
        wasCancelled = true;
        break;
      }
      if (!file.size) continue;
      entries.push({ file, relativePath: source.relativePath || source.name, safUri: source.uri });
    }
  } catch (error) {
    loadProgress.hide();
    throw error;
  } finally {
    state.loading = false;
    loadCancelRequested = false;
    if (cancelLoadBtn) {
      cancelLoadBtn.hidden = true;
      cancelLoadBtn.disabled = false;
    }
    if (!state.exporting) {
      await setKeepScreenOn(false);
    }
    updateChrome();
  }
  if (wasCancelled) {
    loadProgress.hide();
    toast('Leitura da pasta cancelada.', 'info');
    return;
  }
  if (entries.length) await addFiles(entries, new Map(), { source: 'folder', mediaLocationPermissionChecked: files.some(file => /\.jpe?g$/i.test(file.name || '')) });
}

$$('.js-pick-folder').forEach(button => {
  button.onclick = async () => {
    try {
      const caps = describeFileAccessCapabilities();
      if (caps.androidSaf) {
        await importSafDirectory();
      } else if ('showDirectoryPicker' in window) {
        await importDirectoryHandle(await window.showDirectoryPicker({ mode: 'read' }));
      } else {
        $('#folderFiles')?.click();
      }
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Não foi possível importar a pasta: ${err.message}`, 'error');
    }
  };
});

/* ============================================================
   Etapa 2 · Cálculo de datas na fila + resumo corrigido
   ============================================================ */
let endDateTouched = false;
(function initDates() {
  const defs = defaultDateParts();
  const sd = $('#startDate');
  const ed = $('#endDate');
  if (sd) sd.value = defs.date;
  if (ed) ed.value = defs.date;
})();

function selectedInterval() {
  if (state.intervalChoice === 'custom') return Number($('#interval')?.value);
  return Number(state.intervalChoice);
}

function syncChips() {
  $$('#intervalChips .chip').forEach(chip => {
    chip.setAttribute('aria-checked', String(chip.dataset.min === state.intervalChoice));
  });
  const customBox = $('#customInterval');
  if (customBox) customBox.hidden = state.intervalChoice !== 'custom';
}

function syncMode() {
  $$('#dateModeTabs button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === state.dateMode)));
  const windowMode = state.dateMode === 'window';
  const intBlock = $('#intervalBlock');
  const winBlock = $('#windowBlock');
  const help = $('#modeHelp');
  if (intBlock) intBlock.hidden = windowMode;
  if (winBlock) winBlock.hidden = !windowMode;
  if (help) {
    help.textContent = windowMode
      ? 'Informe o horário da primeira e da última foto que seguem a fila. O app distribui as demais em intervalos iguais.'
      : 'Informe o horário inicial e o intervalo da série geral; fotos e grupos com "Seguir ordem da fila" avançam no mesmo contador.';
  }
}

$$('#dateModeTabs button').forEach(button => {
  button.onclick = () => {
    state.dateMode = button.dataset.mode;
    syncMode();
    refreshTimeline();
  };
});
$$('#intervalChips .chip').forEach(chip => {
  chip.onclick = () => {
    state.intervalChoice = chip.dataset.min;
    syncChips();
    refreshTimeline();
    if (state.intervalChoice === 'custom') $('#interval')?.focus();
  };
});
onEvent($('#endDate'), 'input', () => {
  endDateTouched = true;
});
onEvent($('#startDate'), 'input', () => {
  const sd = $('#startDate');
  const ed = $('#endDate');
  if (!endDateTouched && sd && ed) ed.value = sd.value;
});
['startDate', 'startTime', 'interval', 'endDate', 'endTime'].forEach(id =>
  onEvent($(`#${id}`), 'input', refreshTimeline)
);
syncChips();
syncMode();

function parsePartsDateTime(d, t) {
  if (!d || !t) return null;
  const normTime = t.length === 5 ? `${t}:00` : t;
  const value = new Date(`${d}T${normTime}`);
  return Number.isNaN(value.getTime()) ? null : value;
}

function computeSeriesForConfig({ mode, startDate, startTime, intervalMin, endDate, endTime }, count) {
  const start = parsePartsDateTime(startDate, startTime);
  if (!start) return { error: 'Informe uma data e uma hora iniciais válidas.' };

  if (mode === 'window') {
    const end = parsePartsDateTime(endDate, endTime);
    if (!end) return { error: 'Informe uma data e uma hora finais válidas.' };
    if (end < start) return { error: 'O horário final deve ser igual ou posterior ao inicial.' };
    const { dates, stepMs, sameTime } = distributeDates(start, end, count);
    return { start, end, dates, stepMs, sameTime, windowMode: true };
  }

  const mins = Number(intervalMin);
  if (!Number.isFinite(mins) || mins < 0) {
    return { error: 'O intervalo deve ser um número de minutos igual ou maior que zero.' };
  }
  const stepMs = mins * 60000;
  const dates = Array.from({ length: count }, (_, i) => new Date(start.getTime() + i * stepMs));
  return { start, end: dates[dates.length - 1] || start, dates, stepMs, sameTime: 0, windowMode: false };
}

function buildSchedule(count) {
  return computeSeriesForConfig(
    {
      mode: state.dateMode,
      startDate: $('#startDate')?.value,
      startTime: $('#startTime')?.value,
      intervalMin: selectedInterval(),
      endDate: $('#endDate')?.value,
      endTime: $('#endTime')?.value
    },
    count
  );
}

function evaluateQueuePreview() {
  const queue = getQueueItems();
  const followingQueue = queue.filter(({ group }) => !group || group.followQueue !== false);
  const baseSchedule = buildSchedule(followingQueue.length);
  if (baseSchedule.error) return { error: baseSchedule.error };

  const dateById = new Map();
  let anySeconds = baseSchedule.windowMode || baseSchedule.dates.some(d => d.getSeconds() !== 0);

  followingQueue.forEach(({ item }, idx) => {
    dateById.set(item.id, baseSchedule.dates[idx]);
  });

  const detachedGroups = [];
  const seenDetached = new Set();
  for (const { group } of queue) {
    if (group && group.followQueue === false && !seenDetached.has(group.id)) {
      seenDetached.add(group.id);
      const orderedMembers = group.memberIds.filter(id => queue.some(q => q.item.id === id));
      detachedGroups.push({ group, memberIds: orderedMembers });
    }
  }

  for (const { group, memberIds } of detachedGroups) {
    const gSched = computeSeriesForConfig(group, memberIds.length);
    if (gSched.error) return { error: `${group.name}: ${gSched.error}` };
    if (gSched.windowMode || gSched.dates.some(d => d.getSeconds() !== 0)) anySeconds = true;
    memberIds.forEach((itemId, idx) => {
      dateById.set(itemId, gSched.dates[idx]);
    });
  }

  const fallbackNow = new Date();
  const preview = queue.map(({ item, group }) => {
    const missingSourceDate = !item.metadataDate;
    const rawDate = dateById.get(item.id) || fallbackNow;
    return {
      id: item.id,
      date: rawDate,
      missingSourceDate,
      groupId: group ? group.id : null
    };
  });

  return {
    preview,
    baseSchedule,
    followingCount: followingQueue.length,
    detachedGroupCount: detachedGroups.length,
    anySeconds
  };
}

function refreshTimeline() {
  const box = $('#timeline');
  if (!box) return;
  box.replaceChildren();
  const addRow = (label, value, warn = false) => {
    const row = document.createElement('div');
    row.className = 'sum-row' + (warn ? ' sum-warn' : '');
    const a = document.createElement('span');
    a.textContent = label;
    const b = document.createElement('strong');
    b.textContent = value;
    row.append(a, b);
    box.append(row);
  };

  const evalRes = evaluateQueuePreview();
  if (evalRes.error) {
    const row = document.createElement('div');
    row.className = 'sum-row sum-warn';
    row.textContent = evalRes.error;
    box.append(row);
    return;
  }

  const { preview, baseSchedule, followingCount, detachedGroupCount, anySeconds } = evalRes;
  const followingDates = preview
    .filter(p => !p.groupId || findGroupById(p.groupId)?.followQueue !== false)
    .map(p => p.date);
  const first = followingDates[0] || baseSchedule.dates[0];
  const last = followingDates[followingDates.length - 1] || baseSchedule.dates[baseSchedule.dates.length - 1];

  if (followingCount > 0 && first && last) {
    addRow('Primeira da série geral', formatDate(first, anySeconds));
    addRow('Última da série geral', formatDate(last, anySeconds));
    if (followingCount > 1) {
      addRow(
        baseSchedule.windowMode ? 'Intervalo calculado' : 'Intervalo',
        baseSchedule.stepMs ? `${formatStep(baseSchedule.stepMs)} entre fotos` : 'mesmo horário'
      );
      addRow('Duração da série geral', last - first > 0 ? formatDuration(last - first) : '—');
    }
  } else {
    addRow('Série geral', 'nenhuma foto seguindo a fila');
  }

  addRow('Fotos na série geral', `${followingCount} de ${state.items.length}`);
  if (detachedGroupCount > 0) {
    addRow(
      'Grupos com série própria',
      `${detachedGroupCount} fora da contagem geral`,
      true
    );
  }
  if (baseSchedule.sameTime > 0) {
    addRow('Atenção', 'algumas fotos ficam com o mesmo horário (menos de 1 s entre elas)', true);
  }
  if (baseSchedule.windowMode && followingCount === 1) {
    addRow('Atenção', 'com uma só foto na série geral, vale apenas o horário inicial', true);
  }
}

function computePreview({ silent = false } = {}) {
  const evalRes = evaluateQueuePreview();
  if (evalRes.error) {
    if (!silent) toast(evalRes.error, 'error');
    return false;
  }
  state.showSeconds = evalRes.anySeconds;
  state.preview = evalRes.preview.map(({ id, date, missingSourceDate }) => ({ id, date, missingSourceDate }));
  return true;
}

/* ============================================================
   Etapa 3 · Revisar (na ordem da fila, faixa real e avisos)
   ============================================================ */
function findDuplicateTimestamps(previewList) {
  const counts = new Map();
  for (const entry of previewList) {
    const ts = entry.date instanceof Date ? entry.date.getTime() : NaN;
    if (!Number.isFinite(ts)) continue;
    counts.set(ts, (counts.get(ts) || 0) + 1);
  }
  const repeatedDates = [];
  for (const [ts, count] of counts.entries()) {
    if (count > 1) repeatedDates.push(new Date(ts));
  }
  repeatedDates.sort((a, b) => a - b);
  return repeatedDates;
}

let reviewSequence = 0;
async function refreshReviewQuota(count) {
  const box = $('#reviewQuota');
  const seq = ++reviewSequence;
  box.hidden = true;
  if (!isNativeAndroidApp() || !isFreeEdition() || state.step !== 4 || state.exporting || state.results) return;
  box.hidden = false;
  box.classList.remove('short');
  box.textContent = 'Consultando créditos…';
  try {
    const status = await account.preview();
    if (seq !== reviewSequence) return;
    if (!status) {
      box.textContent = 'Entre com Google em Minha conta para exportar.';
      return;
    }
    box.classList.toggle('short', !status.unlimited && status.remainingPhotos < count);
    box.textContent = quotaText(status, count);
  } catch {
    if (seq === reviewSequence) box.textContent = 'Saldo indisponível. Confira a conexão e atualize Minha conta.';
  }
}

function renderReview() {
  if (state.preview.length !== state.items.length) computePreview();
  const entries = state.retryIds ? state.preview.filter(p => state.retryIds.has(p.id)) : state.preview;
  const items = state.retryIds ? state.items.filter(item => state.retryIds.has(item.id)) : state.items;
  void refreshReviewQuota(entries.length);
  const itemById = new Map(state.items.map(item => [item.id, item]));
  const list = $('#reviewList');
  if (!list) return;
  list.replaceChildren();

  const validDates = entries.map(p => p.date).filter(d => d instanceof Date && !Number.isNaN(d.getTime()));
  let minDate = null;
  let maxDate = null;
  for (const d of validDates) {
    if (!minDate || d < minDate) minDate = d;
    if (!maxDate || d > maxDate) maxDate = d;
  }

  const sumEl = $('#reviewSummary');
  if (sumEl) {
    const rangeText =
      minDate && maxDate
        ? ` · de ${formatDate(minDate, state.showSeconds)} a ${formatDate(maxDate, state.showSeconds)}`
        : '';
    sumEl.textContent = `${plural(entries.length, state.retryIds ? 'foto pendente' : 'foto', state.retryIds ? 'fotos pendentes' : 'fotos')}${rangeText}`;
  }

  const saveSummary = $('#reviewSaveSummary');
  if (saveSummary) {
    saveSummary.replaceChildren();
    const modeLine = document.createElement('p');
    modeLine.textContent = state.mode === 'copy' ? 'Modo: criar cópias' : 'Modo: substituir originais (nomes preservados)';
    saveSummary.append(modeLine);
    const keepModLine = document.createElement('p');
    keepModLine.textContent = `Data do sistema de arquivos: ${getPreserveLastModified() ? 'manter original' : 'atualizar para nova data'}`;
    saveSummary.append(keepModLine);
    if (state.mode === 'copy') {
      const destinationLine = document.createElement('p');
      destinationLine.textContent = destinationHandle
        ? `Destino: ${getDestinationLabelText(destinationHandle)}`
        : isFreeEdition() && isNativeAndroidApp() ? 'Destino: escolha uma pasta em Salvar' : 'Destino: downloads do navegador';
      saveSummary.append(destinationLine);
      const settings = normalizeSettings(state.namingSettings);
      const namingLine = document.createElement('p');
      namingLine.textContent = `Nomeação: ${settings.preset === 'custom' ? 'personalizada' : settings.preset === 'datetime' ? 'data e hora' : settings.preset === 'sequence' ? 'sequência numerada' : 'nome original + sufixo'}`;
      saveSummary.append(namingLine);
      const foldersLine = document.createElement('p');
      const folderLabels = { keep: 'manter subpastas originais', flat: 'tudo na mesma pasta', bydate: 'organizar por ano/mês' };
      foldersLine.textContent = `Pastas: ${destinationHandle ? (folderLabels[settings.folders] || 'padrão') : 'não disponíveis nos downloads do navegador'}`;
      saveSummary.append(foldersLine);
    }
  }

  let plannedNames = new Map();
  if (state.mode === 'copy' && validatePattern(state.namingSettings.pattern).ok) {
    try { plannedNames = new Map(getNamedExportPairs().map(pair => [pair.item.id, pair.output])); } catch { plannedNames = new Map(); }
  }

  const notices = [];
  const duplicates = findDuplicateTimestamps(entries);
  if (duplicates.length > 0) {
    const sample = duplicates.slice(0, 3).map(d => formatDate(d, state.showSeconds)).join(', ');
    const more = duplicates.length > 3 ? ` (+${duplicates.length - 3})` : '';
    notices.push(`Horários repetidos detectados (${duplicates.length} ${duplicates.length === 1 ? 'horário coincide' : 'horários coincidem'}): ${sample}${more}.`);
  }

  const missingOriginCount = entries.filter(p => p.missingSourceDate).length;
  if (missingOriginCount > 0) {
    notices.push(`${plural(missingOriginCount, 'foto não possui', 'fotos não possuem')} data na origem (EXIF ou nome do arquivo).`);
  }

  const slow = items.filter(x => !isJpeg(x)).length;
  if (slow > 0) {
    notices.push(`${plural(slow, 'arquivo não é', 'arquivos não são')} JPEG e usa${slow === 1 ? '' : 'm'} um motor mais lento (a primeira gravação pode levar alguns minutos).`);
  }

  const gpsRedactedItems = items.filter(item => item.gpsStatus === 'redacted');
  if (gpsRedactedItems.length > 0) {
    const gpsMessage = isAndroid && !isNativeAndroid
      ? 'No PWA Android, o seletor/provedor de arquivos do sistema pode entregar a foto sem os dados de localização por privacidade. Para preservar o GPS original no Android, utilize o aplicativo APK com permissão de localização de mídia.'
      : 'Os dados GPS chegaram zerados ou incompletos; não é possível determinar apenas pela leitura onde ocorreu a alteração.';
    notices.push(`${gpsRedactedItems.length} de ${items.length} fotos chegaram sem coordenadas GPS. ${gpsMessage}`);
  }

  const notice = $('#reviewNotice');
  if (notice) {
    notice.replaceChildren();
    notice.hidden = notices.length === 0;
    for (const message of notices) {
      const line = document.createElement('div');
      line.textContent = message;
      notice.append(line);
    }
    if (gpsRedactedItems.length > 0) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Lista de fotos';
      const names = document.createElement('ul');
      for (const item of gpsRedactedItems) {
        const li = document.createElement('li');
        li.textContent = item.file.name;
        names.append(li);
      }
      details.append(summary, names);
      notice.append(details);
    }
  }

  state.preview.forEach((entry, i) => {
    if (state.retryIds && !state.retryIds.has(entry.id)) return;
    const item = itemById.get(entry.id);
    if (!item) return;

    const li = document.createElement('li');
    li.className = 'review-item';

    const thumb = document.createElement('div');
    thumb.className = 'review-thumb';
    if (browserPreviewable.has(item.format)) {
      thumb.append(createLazyThumbImage(item, ''));
    }

    const info = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'review-name';
    const grp = findGroupContainingItem(item.id);
    name.textContent = `${i + 1}. ${item.file.name}${grp ? ` [${grp.name}]` : ''}`;

    const dates = document.createElement('div');
    dates.className = 'review-dates';
    const old = document.createElement('span');
    const oldText = formatExifDate(item.metadataDate, state.showSeconds);
    old.className = 'old' + (oldText ? '' : ' none');
    old.textContent = oldText || 'sem data';
    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '→';
    arrow.setAttribute('aria-label', 'passa a ser');
    const fresh = document.createElement('span');
    fresh.className = 'new';
    fresh.textContent = formatDate(entry.date, state.showSeconds);
    dates.append(old, arrow, fresh);

    info.append(name, dates);
    if (state.mode === 'copy') {
      const output = plannedNames.get(item.id);
      if (output) {
        const outputName = document.createElement('div');
        outputName.className = 'review-output-name';
        outputName.textContent = `Será salvo como: ${[output.folder, output.name].filter(Boolean).join('/')}`;
        info.append(outputName);
      }
    }
    li.append(thumb, info);
    list.append(li);
  });
}


onEvent($('#preserveLastModified'), 'change', e => {
  state.preserveLastModified = Boolean(e.target?.checked);
  renderReview();
});

/* ============================================================
   Etapa 4 · Salvar (seguindo a fila)
   ============================================================ */
$$('input[name="mode"]').forEach(radio =>
  onEvent(radio, 'change', () => {
    const checked = $('input[name="mode"]:checked');
    if (checked) state.mode = checked.value;
    refreshSaveStep();
    updateChrome();
  })
);

function refreshSaveStep() {
  const caps = describeFileAccessCapabilities();
  const canPickDest = canPickDestinationFolder();
  const canReplace =
    state.items.length > 0 &&
    state.items.every(x => Boolean(x.handle) || (caps.androidSaf && Boolean(x.safUri)));

  const preserveEl = $('#preserveLastModified');
  if (preserveEl) {
    preserveEl.checked = Boolean(state.preserveLastModified);
    preserveEl.disabled = Boolean(state.exporting);
  }

  const replaceOption = $('#replaceOption');
  const replaceInput = replaceOption ? $('input', replaceOption) : null;
  if (replaceInput) replaceInput.disabled = !canReplace;
  if (replaceOption) replaceOption.classList.toggle('disabled', !canReplace);
  const hint = $('#replaceHint');
  if (hint) {
    hint.textContent = canReplace
      ? 'Grava as novas datas diretamente nos arquivos. Cada original é restaurado se algo falhar.'
      : caps.androidNative
        ? 'Indisponível para estes itens. No Android SAF, exige arquivos com URI gravável concedida.'
        : 'Indisponível neste aparelho ou navegador. Exige fotos escolhidas por “Escolher pasta” com permissão de gravação (em geral, no computador).';
  }
  if (!canReplace && state.mode === 'replace') {
    state.mode = 'copy';
  state.preserveLastModified = false;
    const copyRadio = $('input[name="mode"][value="copy"]');
    if (copyRadio) copyRadio.checked = true;
  }
  const copyDest = $('#copyDestination');
  if (copyDest) copyDest.hidden = state.mode !== 'copy';
  const namingControls = $('#namingControls');
  if (namingControls) namingControls.querySelectorAll('input, select, button').forEach(el => { el.disabled = state.mode !== 'copy'; });
  const namingOptions = $('#namingOptions');
  if (namingOptions) namingOptions.hidden = state.mode !== 'copy';
  const namingFolders = $('#namingFolders');
  if (namingFolders && !canPickDest) {
    namingFolders.disabled = true;
    namingFolders.value = 'flat';
    const folderHelp = $('#namingFolderHelp');
    if (folderHelp) folderHelp.textContent = 'Este navegador não permite escolher uma pasta; os downloads serão salvos sem subpastas.';
  } else if (namingFolders) {
    namingFolders.disabled = state.mode !== 'copy';
  }
  refreshNamingPreview();
  const destLabel = $('#destinationLabel');
  const destBtn = $('#chooseDestinationBtn');
  if (!canPickDest) {
    if (destLabel) {
      destLabel.textContent =
        'Este navegador não permite escolher uma pasta. As cópias serão baixadas pelo navegador, uma a uma.';
    }
    if (destBtn) destBtn.hidden = true;
  } else {
    if (destBtn) {
      destBtn.hidden = false;
      destBtn.textContent = destinationHandle ? 'Trocar pasta' : 'Escolher pasta';
    }
    if (destLabel && !destinationHandle) {
      destLabel.textContent = caps.androidSaf
        ? (isFreeEdition() && isNativeAndroidApp()
          ? 'Escolha uma pasta no Android para confirmar a gravação das cópias.'
          : 'Nenhuma pasta SAF escolhida. Escolha uma pasta no Android ou deixe para baixar/compartilhar.')
        : 'Nenhuma pasta escolhida. Por padrão, as cópias serão enviadas aos downloads do navegador.';
    }
  }
  updateChrome();
}

const namingPresetEl = $('#namingPreset');
const namingPatternEl = $('#namingPattern');
const namingPatternErrorEl = $('#namingPatternError');
const namingPreviewEl = $('#namingPreview');

function collectNamingSettings() {
  state.namingSettings = normalizeSettings({
    pattern: namingPatternEl?.value ?? state.namingSettings.pattern,
    seqStart: $('#namingSeqStart')?.value,
    seqDigits: $('#namingSeqDigits')?.value,
    extCase: $('#namingExtCase')?.value,
    jpegToJpg: $('#namingJpegToJpg')?.checked,
    folders: $('#namingFolders')?.value
  });
  if (namingPresetEl) namingPresetEl.value = state.namingSettings.preset;
}

function refreshNamingPreview() {
  collectNamingSettings();
  const validation = validatePattern(state.namingSettings.pattern);
  if (namingPatternErrorEl) {
    namingPatternErrorEl.textContent = validation.error;
    namingPatternErrorEl.hidden = validation.ok;
  }
  if (namingPatternEl) namingPatternEl.setAttribute('aria-invalid', String(!validation.ok));
  if (!namingPreviewEl) return;
  if (!validation.ok) {
    namingPreviewEl.textContent = 'Prévia indisponível até corrigir o modelo.';
    return;
  }
  const pairs = getOrderedExportPairs({ silent: true });
  if (!pairs.length) {
    namingPreviewEl.textContent = 'Prévia: importe fotos e calcule as datas para visualizar o nome.';
    return;
  }
  const first = pairs[0];
  const previewSettings = normalizeSettings(state.namingSettings);
  if (!destinationHandle) previewSettings.folders = 'flat';
  const planned = planNames([{
    fileName: first.item.file.name,
    relativePath: first.item.relativePath || first.item.file.name,
    date: first.date,
    previous: stampToCompact(first.item.metadataDate)
  }], previewSettings)[0];
  namingPreviewEl.textContent = `Prévia do primeiro arquivo: ${planned.folder ? `${planned.folder}/` : ''}${planned.name}`;
}

function insertTokenIntoPattern(token) {
  if (!namingPatternEl || namingPatternEl.disabled) return;
  const current = namingPatternEl.value || '';
  const hasSelection =
    typeof namingPatternEl.selectionStart === 'number' &&
    typeof namingPatternEl.selectionEnd === 'number';
  const start = hasSelection ? namingPatternEl.selectionStart : current.length;
  const end = hasSelection ? namingPatternEl.selectionEnd : current.length;

  namingPatternEl.value = current.slice(0, start) + token + current.slice(end);
  const caret = start + token.length;
  namingPatternEl.focus();
  if (typeof namingPatternEl.setSelectionRange === 'function') {
    namingPatternEl.setSelectionRange(caret, caret);
  }
  if (namingPresetEl && namingPresetEl.value !== 'custom') {
    namingPresetEl.value = 'custom';
  }
  refreshNamingPreview();
}

$$('#namingTokens .token-chip').forEach(chip => {
  onEvent(chip, 'click', () => {
    const token = chip.dataset.token;
    if (token) insertTokenIntoPattern(token);
  });
});

function stepNumericInput(input, delta) {
  if (!input || input.disabled) return false;
  const min = input.min !== '' ? Number(input.min) : -Infinity;
  const max = input.max !== '' ? Number(input.max) : Infinity;
  const stepAttr = Number(input.step);
  const baseStep = Number.isFinite(stepAttr) && stepAttr > 0 ? stepAttr : 1;
  const raw = Number(input.value);
  const current = Number.isFinite(raw) ? raw : (Number.isFinite(min) ? min : 0);
  const next = Math.max(min, Math.min(max, current + delta * baseStep));
  if (next === current) return false;
  input.value = String(next);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

$$('.step-num-btn').forEach(btn => {
  let holdTimeout = null;
  let holdInterval = null;

  const stopAutoStep = () => {
    clearTimeout(holdTimeout);
    clearInterval(holdInterval);
    holdTimeout = null;
    holdInterval = null;
  };

  const startAutoStep = e => {
    if (btn.disabled) return;
    e.preventDefault();
    stopAutoStep();
    const targetId = btn.dataset.target;
    const dir = Number(btn.dataset.dir) || 1;
    const input = targetId ? $(`#${targetId}`) : null;
    if (!input) return;

    stepNumericInput(input, dir);
    holdTimeout = setTimeout(() => {
      holdInterval = setInterval(() => {
        if (!stepNumericInput(input, dir)) stopAutoStep();
      }, 90);
    }, 340);
  };

  onEvent(btn, 'pointerdown', startAutoStep);
  onEvent(btn, 'pointerup', stopAutoStep);
  onEvent(btn, 'pointerleave', stopAutoStep);
  onEvent(btn, 'pointercancel', stopAutoStep);
  onEvent(btn, 'keydown', e => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      const targetId = btn.dataset.target;
      const dir = Number(btn.dataset.dir) || 1;
      const input = targetId ? $(`#${targetId}`) : null;
      stepNumericInput(input, dir);
    }
  });
});

if (namingPresetEl) {
  namingPresetEl.addEventListener('change', () => {
    const preset = namingPresetEl.value;
    const patterns = { suffix: '{original}_datada', datetime: '{data}_{hora}', sequence: 'Foto_{n}' };
    if (patterns[preset] && namingPatternEl) namingPatternEl.value = patterns[preset];
    else if (preset === 'custom' && namingPatternEl && ['{original}_datada', '{data}_{hora}', 'Foto_{n}'].includes(namingPatternEl.value)) namingPatternEl.value = '{original}_{data}_{hora}';
    refreshNamingPreview();
  });
}
for (const control of ['#namingPattern', '#namingSeqStart', '#namingSeqDigits', '#namingExtCase', '#namingJpegToJpg', '#namingFolders']) {
  const el = $(control);
  if (el) el.addEventListener('input', refreshNamingPreview);
  if (el && el.tagName === 'SELECT') el.addEventListener('change', refreshNamingPreview);
}

const ANDROID_MEDIA_FOLDER = /^(?:DCIM|Pictures|Photos|Photo|Camera|Gallery|Movies)$/i;

function isAndroidMediaFolderDestination(folderPath = '') {
  if (PLATFORM_ID !== Platform.ANDROID_PWA) return false;
  const first = String(folderPath || '').split('/').filter(Boolean)[0]
    || String(destinationHandle?.name || '').trim();
  return ANDROID_MEDIA_FOLDER.test(first);
}

function warnAndroidMediaFolderDestination(folderPath = '') {
  if (!isAndroidMediaFolderDestination(folderPath)) return false;
  toast('No PWA Android, pastas de mídia (DCIM/Pictures) podem ocultar o GPS por privacidade. Prefira Download/Documents ou a opção Baixar cópia.', 'warning');
  return true;
}

const chooseDestinationBtn = $('#chooseDestinationBtn');
if (chooseDestinationBtn) {
  chooseDestinationBtn.onclick = async () => {
    try {
      const caps = describeFileAccessCapabilities();
      if (caps.androidSaf) {
        const bridge = getSafBridge();
        if (typeof bridge?.pickDirectory === 'function') {
          const picked = await bridge.pickDirectory();
          if (!picked?.uri) return;
          const okPerm = await ensureWritablePermission({ uri: picked.uri, writable: true });
          if (!okPerm) throw new Error('Permissão de gravação não concedida para a pasta SAF escolhida.');
          const label = picked.name || picked.displayName || 'Pasta SAF';
          destinationHandle = { kind: 'saf-tree', uri: picked.uri, name: label, writable: true };
          refreshNamingPreview();
          const destLabel = $('#destinationLabel');
          if (destLabel) {
            destLabel.textContent = `Pasta SAF escolhida: ${label}. As cópias são gravadas nela, sem sobrescrever arquivos existentes.`;
          }
          chooseDestinationBtn.textContent = 'Trocar pasta';
          toast(`Destino SAF pronto: ${label}`, 'ok');
          return;
        }
      }
      if (typeof window.showDirectoryPicker !== 'function') {
        throw new Error('Seletor de pasta indisponível neste ambiente.');
      }
      const selected = await window.showDirectoryPicker({ id: 'photo-organizer-output', mode: 'readwrite' });
      const okPerm = await ensureWritablePermission(selected);
      if (!okPerm) throw new Error('Permissão de gravação não concedida para a pasta escolhida.');
      destinationHandle = selected;
      refreshNamingPreview();
      warnAndroidMediaFolderDestination(selected.name);
      const destLabel = $('#destinationLabel');
      if (destLabel) {
        destLabel.textContent = `Pasta escolhida: ${selected.name}. As cópias são gravadas nela, sem sobrescrever arquivos existentes.`;
      }
      chooseDestinationBtn.textContent = 'Trocar pasta';
      toast(`Destino pronto: ${selected.name}`, 'ok');
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Não foi possível escolher a pasta: ${err.message}`, 'error');
    }
  };
}

function showSaveForm() {
  const saveForm = $('#saveForm');
  const resCard = $('#resultCard');
  if (saveForm) saveForm.hidden = false;
  if (resCard) resCard.hidden = true;
  saveProgress.hide();
  refreshSaveStep();
}

/* ---- Gravação ---- */
async function unusedNameInDirectory(directory, requestedName) {
  const dot = requestedName.lastIndexOf('.');
  const stem = dot > 0 ? requestedName.slice(0, dot) : requestedName;
  const suffix = dot > 0 ? requestedName.slice(dot) : '';
  let candidate = requestedName;
  for (let number = 2; number < 10000; number++) {
    try {
      await directory.getFileHandle(candidate, { create: false });
      candidate = `${stem}_${number}${suffix}`;
    } catch (err) {
      if (err?.name === 'NotFoundError') return candidate;
      throw err;
    }
  }
  throw new Error(`Não foi possível encontrar um nome livre para ${requestedName}.`);
}

async function outputDirectoryFor(relativeFolder = '') {
  const parts = String(relativeFolder || '').split('/').filter(Boolean);
  let directory = destinationHandle;
  for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  return { directory, relativeFolder: parts.join('/') };
}

const confirmsDate = (checked, date) => normalizeStamp(checked).startsWith(toExifStamp(date));

async function recordZipSaveGpsCheckpoint(item, stage, file) {
  // Instrumentação temporária e sem coordenadas: localiza se as referências GPS
  // mudam na transformação EXIF ou somente depois da gravação pelo navegador.
  if (PLATFORM_ID !== Platform.ANDROID_PWA || item?.source !== 'zip' || !isJpeg(item) || !file) return;
  try {
    const gps = await readJpegGps(file);
    const record = createDiagnosticRecord({
      at: new Date().toISOString(),
      itemId: item.id,
      file: item.file?.name || file.name,
      fileSize: file.size,
      source: item.source,
      stage,
      status: gps.status,
      reason: gps.reason || null,
      latitudeReference: gps.latRef || null,
      longitudeReference: gps.lonRef || null,
      latitudeReferenceByteOffset: gps.latRefByteOffset ?? null,
      longitudeReferenceByteOffset: gps.lonRefByteOffset ?? null,
      module: 'save.gps-checkpoint',
      platform: PLATFORM_ID
    });
    window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
    window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(record);
    console.info('[PhotoKairos][ZIP-GPS-CHECKPOINT]', record);
  } catch (error) {
    const record = createDiagnosticRecord({
      at: new Date().toISOString(), itemId: item?.id || null,
      file: item?.file?.name || file.name, stage,
      status: 'read-failed', reason: error?.name || error?.message || 'read-error',
      module: 'save.gps-checkpoint', platform: PLATFORM_ID
    });
    window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
    window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(record);
    console.warn('[PhotoKairos][ZIP-GPS-CHECKPOINT]', record);
  }
}

function recordGpsReadbackProbe(item, fileName, probe, target) {
  const record = createDiagnosticRecord({
    at: new Date().toISOString(), itemId: item?.id || null, file: fileName,
    stage: probe.verified ? 'gps-readback-independently-verified' : 'gps-readback-inconclusive',
    severity: probe.verified ? 'info' : 'attention',
    status: probe.status, target, reason: probe.reason || null,
    verifiedBy: probe.verifiedBy || null,
    reads: (probe.reads || []).map(read => ({
      method: read.method, matches: Boolean(read.matches), reason: read.reason || null,
      firstMismatchOffset: read.firstMismatchOffset ?? null,
      expectedByte: Number.isInteger(read.expectedByte) ? read.expectedByte : null,
      actualByte: Number.isInteger(read.actualByte) ? read.actualByte : null,
      gpsStatus: read.gpsStatus || null, gpsReason: read.gpsReason || null,
      latitudeReference: read.latitudeReference || null,
      longitudeReference: read.longitudeReference || null,
      latitudeReferenceByteOffset: read.latitudeReferenceByteOffset ?? null,
      longitudeReferenceByteOffset: read.longitudeReferenceByteOffset ?? null,
      coordinatesValid: read.coordinatesValid ?? null
    })),
    platform: PLATFORM_ID, module: 'save.gps-readback-probe'
  });
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(record);
  console.info('[PhotoKairos][GPS-READBACK-PROBE]', record);
  renderThumbDiagnosticPanel();
}

async function recordZipWriteTrace(item, fileName, details) {
  const record = createDiagnosticRecord({
    at: new Date().toISOString(), itemId: item?.id || null, file: fileName,
    stage: 'zip-jpeg-write-trace', severity: 'info',
    status: details.classification || 'recorded',
    expectedSize: details.expectedSize ?? null,
    payloadSize: details.payloadSize ?? null,
    expectedSha256: details.expectedHash || null,
    writePayloadSha256: details.payloadHash || null,
    originalReadSha256: details.originalReadHash || null,
    reopenedReadSha256: details.reopenedReadHash || null,
    classification: details.classification || null,
    gpsBeforeWrite: details.gpsBeforeWrite || null,
    gpsPayload: details.gpsPayload || null,
    gpsOriginalRead: details.gpsOriginalRead || null,
    gpsReopenedRead: details.gpsReopenedRead || null,
    hashAlgorithm: 'SHA-256',
    platform: PLATFORM_ID, module: 'save.write-trace'
  });
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(record);
  console.info('[PhotoKairos][SAVE-WRITE-TRACE]', record);
  renderThumbDiagnosticPanel();
}

async function getGpsReferenceSnapshot(file) {
  try {
    const gps = await readJpegGps(file);
    if (gps?.status !== 'valid') return { status: gps?.status || 'unknown', reason: gps?.reason || null };
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { status: 'valid', ...readGpsReferenceBytes(bytes, gps) };
  } catch (error) {
    return { status: 'read-failed', reason: error?.name || error?.message || 'read-failed' };
  }
}

// No PWA Android, a máscara definida pelo usuário é aplicada ao arquivo já na
// gravação da data, para que o nome planejado na prévia seja o nome salvo.
// APK/desktop mantêm o comportamento anterior (nome derivado da origem).
function copyOutputNameForWrite(output) {
  return PLATFORM_ID === Platform.ANDROID_PWA ? (output?.name || null) : null;
}

async function saveCopyToDirectory(item, date, output, onStage) {
  const sourceFile = await resolveReadableSourceFile(item);
  const preserveLastModified = getPreserveLastModified();
  await recordZipSaveGpsCheckpoint(item, 'source-before-date-write', sourceFile);

  if (destinationHandle?.kind === 'saf-tree') {
    const okPerm = await ensureWritablePermission(destinationHandle);
    if (!okPerm) throw new Error('Permissão de gravação na pasta SAF revogada ou negada.');
    const result = await writePhotoDate(sourceFile, date, onStage, { preserveLastModified, outputName: copyOutputNameForWrite(output) });
    await recordZipSaveGpsCheckpoint(item, 'processed-after-date-write', result.file);
    onStage('save');
    const bridge = getSafBridge();
    if (!bridge || (!bridge.beginCopyToTree && !bridge.writeCopyToTree)) {
      throw new Error('Ponte Android SAF indisponível para gravar na pasta escolhida.');
    }
    const outputName = result.outputName || output.name;
    const folderParts = String(output.folder || '').split('/').filter(Boolean);
    const relFolder = folderParts.join('/');
    let written = null;
    try {
      written = await writeSafCopyToTree(
        destinationHandle.uri,
        relFolder,
        outputName,
        result.file.type || item.file?.type || 'image/jpeg',
        result.file,
        { shouldCancel: () => exportCancelRequested }
      );
      if (!written?.ok || !written?.uri) {
        throw new Error(written?.error || 'Falha ao gravar cópia na pasta via Android SAF.');
      }
    onStage('check');
    const saved = await readUpdatedFileFromTarget({ safUri: written.uri, file: result.file });
    if (!await matchesFileBytes(result.file, saved)) {
      throw new Error('A cópia gravada via SAF não corresponde byte a byte ao arquivo processado.');
    }
    const check = await readPhotoMetadata(saved);
    if (!confirmsDate(check.date, date)) {
      throw new Error('A cópia gravada via SAF não passou na verificação da data.');
    }
    const savedName = written.displayName || outputName;
    return { savedAs: [relFolder, savedName].filter(Boolean).join('/'), confirmed: check.date };
    } catch (err) {
      if (written?.uri) {
        try { await deleteSafUri(written.uri); }
        catch (cleanupErr) { throw new Error(`${err.message} Além disso, não foi possível remover a cópia incompleta: ${cleanupErr.message}`); }
      }
      throw err;
    }
  }

  const okPerm = await ensureWritablePermission(destinationHandle);
  if (!okPerm) throw new Error('Permissão de gravação na pasta revogada ou negada.');
  const result = await writePhotoDate(sourceFile, date, onStage, { preserveLastModified, outputName: copyOutputNameForWrite(output) });
  await recordZipSaveGpsCheckpoint(item, 'processed-after-date-write', result.file);
  onStage('save');
  const { directory, relativeFolder } = await outputDirectoryFor(output.folder);
  const name = await unusedNameInDirectory(directory, result.outputName || output.name);
  let created = false;
  let writable = null;
  let preserveUnverifiedCopy = false;
  let keepCreatedOnError = false;
  try {
    const handle = await directory.getFileHandle(name, { create: true });
    created = true;
    const traceWrite = PLATFORM_ID === Platform.ANDROID_PWA && isJpeg(item);
    const expectedHash = traceWrite ? await sha256Hex(result.file) : null;
    const gpsBeforeWrite = traceWrite ? await getGpsReferenceSnapshot(result.file) : null;
    const payloadChunks = traceWrite ? [] : null;
    writable = await handle.createWritable({ keepExistingData: false });
    // Grava cada bloco em uma posição explícita. No Android PWA/JPEG,
    // conserva exatamente os arrays enviados ao writer para calcular seu hash.
    const writeChunkSize = 4 * 1024 * 1024;
    for (let offset = 0; offset < result.file.size; offset += writeChunkSize) {
      const chunk = new Uint8Array(await result.file.slice(offset, offset + writeChunkSize).arrayBuffer());
      if (payloadChunks) payloadChunks.push(new Uint8Array(chunk));
      await writable.write({ type: 'write', position: offset, data: chunk });
    }
    let payloadHash = null;
    let gpsPayload = null;
    if (payloadChunks) {
      const payloadBytes = new Uint8Array(payloadChunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
      let payloadOffset = 0;
      for (const chunk of payloadChunks) { payloadBytes.set(chunk, payloadOffset); payloadOffset += chunk.byteLength; }
      payloadHash = await sha256Hex(payloadBytes);
      gpsPayload = gpsBeforeWrite?.status === 'valid'
        ? readGpsReferenceBytes(payloadBytes, { latRefByteOffset: gpsBeforeWrite.latitudeReferenceByteOffset, lonRefByteOffset: gpsBeforeWrite.longitudeReferenceByteOffset })
        : gpsBeforeWrite;
    }
    // No Android PWA, a aprovação da gravação exige que o payload completo
    // entregue ao WritableFileStream seja idêntico ao arquivo processado.
    // A checagem ocorre antes de close(); divergência aborta a gravação.
    if (traceWrite && (!expectedHash || !payloadHash || expectedHash !== payloadHash)) {
      throw new Error('Os bytes preparados para gravação não correspondem ao JPEG processado (SHA-256 indisponível ou divergente).');
    }
    await writable.close();
    writable = null;
    onStage('check');

    // Etapa 1: leitura pelo handle original. É apenas uma observação; não
    // aprova nem reprova a gravação isoladamente.
    let firstRead = null;
    let firstReadIntegrity = { matches: false, reason: 'readback-unavailable' };
    let originalReadHash = null;
    let gpsOriginalRead = null;
    try {
      firstRead = await readUpdatedFileFromTarget({ handle, file: result.file });
      firstReadIntegrity = await compareFileBytesDetailed(result.file, firstRead);
      if (traceWrite) {
        originalReadHash = await sha256Hex(firstRead);
        gpsOriginalRead = await getGpsReferenceSnapshot(firstRead);
        const firstProbe = await probeSavedFileReadback(result.file, firstRead);
        recordGpsReadbackProbe(item, name, firstProbe, 'file-system-access-original-handle');
      }
    } catch (readError) {
      if (!traceWrite) throw readError;
      const readRecord = createDiagnosticRecord({
        at: new Date().toISOString(), itemId: item?.id || null, file: name,
        stage: 'android-pwa-readback-unavailable', severity: 'attention',
        status: 'write-completed-readback-unavailable', target: 'file-system-access-original-handle',
        reason: readError?.name || 'readback-failed', writeCompleted: true,
        expectedSize: result.file.size, expectedSha256: expectedHash,
        writePayloadSha256: payloadHash, platform: PLATFORM_ID, module: 'save.write-trace'
      });
      window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
      window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(readRecord);
      renderThumbDiagnosticPanel();
    }

    // Etapa 2: obter um novo handle e testar três APIs independentes de leitura
    // do Blob (arrayBuffer, stream e slices). Só uma leitura integral e exata
    // pode confirmar a cópia; referências GPS zeradas nunca são aceitas como êxito.
    let reopenedHandle = null;
    let saved = null;
    let integrity = null;
    try {
      reopenedHandle = await directory.getFileHandle(name, { create: false });
      saved = await readUpdatedFileFromTarget({ handle: reopenedHandle, file: result.file });
      await recordZipSaveGpsCheckpoint(item, 'saved-file-readback', saved);
      integrity = await compareFileBytesDetailed(result.file, saved);
    } catch (readError) {
      if (!traceWrite) throw readError;
      const unavailableIntegrity = {
        matches: false, expectedSize: result.file.size, actualSize: null,
        firstMismatchOffset: null, reason: 'readback-unavailable'
      };
      recordSaveIntegrityDiagnostic(item, result.file, null, unavailableIntegrity,
        'file-system-access-reopened-handle', 'readback-diagnostic-only', {
          stage: 'save-integrity-readback-unavailable', severity: 'attention',
          status: 'write-payload-verified-readback-unavailable'
        });
      const readRecord = createDiagnosticRecord({
        at: new Date().toISOString(), itemId: item?.id || null, file: name,
        stage: 'android-pwa-readback-unavailable', severity: 'attention',
        status: 'write-completed-readback-unavailable', target: 'file-system-access-reopened-handle',
        reason: readError?.name || 'readback-failed', writeCompleted: true,
        expectedSize: result.file.size, expectedSha256: expectedHash,
        writePayloadSha256: payloadHash, platform: PLATFORM_ID, module: 'save.write-trace'
      });
      window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
      window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(readRecord);
      renderThumbDiagnosticPanel();
      keepCreatedOnError = true;
      return { savedAs: [relativeFolder, name].filter(Boolean).join('/'), confirmed: result.date };
    }
    let readbackProbe = null;
    let reopenedReadHash = null;
    let gpsReopenedRead = null;
    if (traceWrite) {
      reopenedReadHash = await sha256Hex(saved);
      gpsReopenedRead = await getGpsReferenceSnapshot(saved);
      const classification = classifySaveWriteTrace({ expectedHash, payloadHash, originalReadHash, reopenedReadHash });
      await recordZipWriteTrace(item, name, {
        expectedSize: result.file.size, payloadSize: payloadChunks?.reduce((sum, chunk) => sum + chunk.byteLength, 0) ?? null,
        expectedHash, payloadHash, originalReadHash, reopenedReadHash, classification,
        gpsBeforeWrite, gpsPayload, gpsOriginalRead, gpsReopenedRead
      });
    }
    if (traceWrite) {
      readbackProbe = await probeSavedFileReadback(result.file, saved);
      recordGpsReadbackProbe(item, name, readbackProbe, 'file-system-access-reopened-handle');
      if (readbackProbe.verified) {
        integrity = { ...integrity, matches: true, reason: 'exact-independent-readback',
          firstMismatchOffset: null, expectedByte: null, actualByte: null };
      } else {
        integrity = { ...integrity, matches: false, reason: 'independent-readback-inconclusive' };
      }
    }
    let redaction = null;
    if (!integrity.matches && traceWrite) {
      redaction = await detectProviderGpsRedaction(result.file, saved, {
        expectedHash, payloadHash, originalReadHash, reopenedReadHash
      });
    }
    if (shouldAcceptAndroidPwaReadbackLimitation(PLATFORM_ID, redaction?.detected)) {
      recordSaveIntegrityDiagnostic(item, result.file, saved, {
        ...integrity, reason: 'android-provider-gps-readback-limited'
      }, 'file-system-access-reopened-handle', 'readback-diagnostic-only', {
        stage: 'save-integrity-readback-limited', severity: 'attention',
        status: 'write-payload-verified-readback-limited'
      });
    } else {
      recordSaveIntegrityDiagnostic(item, result.file, saved, integrity,
        'file-system-access-reopened-handle', 'independent-arraybuffer-stream-sliced-readback');
    }
    if (!integrity.matches) {
      if (shouldAcceptAndroidPwaReadbackLimitation(PLATFORM_ID, redaction?.detected)) {
        const redactionRecord = createDiagnosticRecord({
          at: new Date().toISOString(), itemId: item?.id || null, file: name,
          stage: 'android-provider-gps-redaction', severity: 'attention',
          status: 'provider-gps-redaction', target: 'file-system-access',
          reason: redaction.reason, classification: 'android-provider-gps-redaction',
          attempt: 'chunked-position-write',
          differingByteCount: redaction.differingByteCount,
          firstDifferingOffset: redaction.firstDifferingOffset,
          lastDifferingOffset: redaction.lastDifferingOffset,
          expectedFile: output?.name || null,
          platform: PLATFORM_ID, module: 'save.write-trace'
        });
        window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
        window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(redactionRecord);
        console.warn('[PhotoKairos][ANDROID-PROVIDER-GPS-REDACTION]', redactionRecord);
        renderThumbDiagnosticPanel();

        // A assinatura foi confirmada: o hash do arquivo processado é igual
        // ao hash dos bytes enviados e o write/close terminou sem erro. A
        // leitura FSA é mantida apenas como diagnóstico, pois pode ocultar GPS.
        // Não repetimos a gravação nem exigimos uma leitura que o provedor pode
        // alterar; divergências fora dessa assinatura continuam sendo erro.
        keepCreatedOnError = true;
        const folderCopyName = [relativeFolder, name].filter(Boolean).join('/');
        const providerNote = createDiagnosticRecord({
          at: new Date().toISOString(), itemId: item?.id || null, file: folderCopyName,
          stage: 'android-provider-gps-readback-limited', severity: 'attention',
          status: 'write-completed-readback-limited', target: 'file-system-access',
          attempt: 'single-pass-write', keptDirectoryCopy: folderCopyName,
          expectedSize: result.file.size, expectedSha256: expectedHash,
          writePayloadSha256: payloadHash,
          readbackSha256: reopenedReadHash,
          readbackVerified: false, writeCompleted: true,
          reason: 'provider-returned-gps-redacted-content',
          platform: PLATFORM_ID, module: 'save.write-trace'
        });
        window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
        window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(providerNote);
        console.warn('[PhotoKairos][ANDROID-PWA-READBACK-LIMITED]', providerNote);
        renderThumbDiagnosticPanel();
        return { savedAs: folderCopyName, confirmed: result.date };
      }
      preserveUnverifiedCopy = true;
      const firstReadNote = firstReadIntegrity.matches
        ? ' O handle original leu os bytes corretamente, mas as leituras independentes do handle reaberto não confirmaram o conteúdo.'
        : ' Nenhum caminho independente confirmou byte a byte o conteúdo salvo.';
      throw new Error(`A cópia gravada não pôde ser validada com segurança (esperado: ${integrity.expectedSize} bytes; lido: ${integrity.actualSize} bytes${integrity.firstMismatchOffset == null ? '' : `; primeira divergência no byte ${integrity.firstMismatchOffset}`}).${firstReadNote} A cópia foi preservada para investigação; não foi declarada como concluída.`);
    }
    const check = await readPhotoMetadata(saved);
    if (!confirmsDate(check.date, date)) {
      throw new Error('A cópia gravada não passou na verificação da data.');
    }
    return { savedAs: [relativeFolder, name].filter(Boolean).join('/'), confirmed: check.date };
  } catch (err) {
    if (writable) {
      try {
        await writable.abort();
      } catch {}
    }
    if (created && preserveUnverifiedCopy) {
      const preservedRecord = createDiagnosticRecord({
        at: new Date().toISOString(), itemId: item?.id || null, file: name,
        stage: 'unverified-copy-preserved', severity: 'attention',
        status: 'preserved-for-independent-check', target: 'file-system-access',
        reason: 'byte-integrity-mismatch', expectedFile: output?.name || null,
        platform: PLATFORM_ID, module: 'save.integrity'
      });
      window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
      window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(preservedRecord);
      console.warn('[PhotoKairos][UNVERIFIED-COPY-PRESERVED]', preservedRecord);
      renderThumbDiagnosticPanel();
      throw new Error(`${err.message} O arquivo “${name}” foi PRESERVADO na pasta de destino apenas para investigação. Ele não foi validado e não deve ser usado como cópia final. Se possível, anexe esse arquivo original à conversa junto com o diagnóstico.`);
    }
    if (created && !keepCreatedOnError) {
      try {
        await directory.removeEntry(name);
      } catch (cleanupErr) {
        throw new Error(`${err.message} Além disso, não foi possível remover a cópia incompleta (${name}): ${cleanupErr.message}`);
      }
    }
    throw err;
  }
}

async function downloadCopy(item, date, output, onStage) {
  const sourceFile = await resolveReadableSourceFile(item);
  const result = await writePhotoDate(sourceFile, date, onStage, { preserveLastModified: getPreserveLastModified(), outputName: copyOutputNameForWrite(output) });
  onStage('save');
  const url = URL.createObjectURL(result.file);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.outputName || output.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return { savedAs: a.download, confirmed: result.date };
}

function getOrderedExportPairs({ silent = false } = {}) {
  if (state.preview.length !== state.items.length) {
    if (!computePreview({ silent })) return [];
  }
  const itemById = new Map(state.items.map(item => [item.id, item]));
  return state.preview
    .map(p => ({ item: itemById.get(p.id), date: p.date }))
    .filter(pair => Boolean(pair.item));
}

function getNamedExportPairs() {
  // A máscara fornecida pelo usuário é aplicada a todas as origens, inclusive
  // fotos extraídas de ZIP: o nome da entrada alimenta {original} e o caminho
  // interno alimenta as subpastas quando folders = 'keep'.
  const pairs = getOrderedExportPairs();
  const settings = normalizeSettings(state.namingSettings);
  if (!destinationHandle) settings.folders = 'flat'; // Downloads do navegador não permitem criar subpastas.
  const names = planNames(pairs.map(({ item, date }) => ({
    fileName: item.file.name,
    relativePath: item.relativePath || item.file.name,
    date,
    previous: stampToCompact(item.metadataDate)
  })), settings);
  return pairs.map((pair, index) => ({ ...pair, output: names[index] }));
}

function upsertExportResult(results, result) {
  const index = results.findIndex(existing => existing.id === result.id);
  if (index >= 0) results[index] = result;
  else results.push(result);
}

async function exportCopies(results, maxCount = null, quota = null) {
  const allPairs = getNamedExportPairs().filter(pair => !state.retryIds || state.retryIds.has(pair.item.id));
  const pairs = Number.isInteger(maxCount) && maxCount >= 0 ? allPairs.slice(0, maxCount) : allPairs;
  const total = pairs.length;
  let processed = 0;
  let stopReason = '';
  let quotaStopped = false;
  const stages = destinationHandle
    ? { write: [0, 'gravando a data'], verify: [0.4, 'verificando'], save: [0.65, 'salvando na pasta'], check: [0.85, 'conferindo a cópia'] }
    : { write: [0, 'gravando a data'], verify: [0.5, 'verificando'], save: [0.9, 'enviando para download'] };

  for (let i = 0; i < total; i++) {
    if (exportCancelRequested) break;
    let reservation = null;
    if (quota) {
      try { reservation = await quota.reserve(); }
      catch (error) { quotaStopped = error.code === 'QUOTA_LIMIT'; stopReason = error.message; toast(stopReason, 'warn'); break; }
      if (exportCancelRequested) {
        await quota.finish(reservation, false).catch(() => toast('Liberação de saldo pendente.', 'warn'));
        break;
      }
    }
    let saved = false;
    const { item, date } = pairs[i];
    const onStage = stage => {
      const [fraction, text] = stages[stage] || [0, stage];
      saveProgress.set((i + fraction) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — ${text}`);
    };
    onStage('write');
    const row = { id: item.id, name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true), gpsStatus: item.gpsStatus || 'not_checked' };
    try {
      const out = destinationHandle ? await saveCopyToDirectory(item, date, pairs[i].output, onStage) : await downloadCopy(item, date, pairs[i].output, onStage);
      upsertExportResult(results, { ...row, ok: true, savedAs: out.savedAs, confirmed: formatExifDate(out.confirmed, true) || row.newDate, error: '' });
      saved = true;
    } catch (err) {
      upsertExportResult(results, { ...row, ok: false, savedAs: '', confirmed: '', outcome: exportCancelRequested && /^Cópia SAF cancelada pelo usuário\.$/.test(err.message) ? 'cancelled' : 'error', error: err.message });
    }
    saveProgress.set((i + 1) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — concluída`);
    processed = i + 1;
    // Uma falha de rede após a gravação nunca dispara restauração do arquivo.
    if (reservation) {
      try { await quota.finish(reservation, saved); }
      catch {
        stopReason = 'Sincronização pendente. Reconecte-se e atualize Minha conta.';
        toast(stopReason, 'warn');
        break;
      }
    }
  }
  for (const { item, date } of allPairs.slice(processed)) {
    upsertExportResult(results, { id: item.id, name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true), gpsStatus: item.gpsStatus || 'not_checked', ok: false, savedAs: '', confirmed: '', outcome: exportCancelRequested ? 'cancelled' : stopReason && !quotaStopped ? 'interrupted' : 'pending',
      error: exportCancelRequested ? 'Processamento cancelado antes desta foto.' : stopReason || 'Foto não processada nesta execução por limite de cota.' });
  }
}

async function readIntegrityByteWindow(file, mismatchOffset, radius = 32) {
  if (!file || typeof file.slice !== 'function' || !Number.isInteger(mismatchOffset)) return null;
  const start = Math.max(0, mismatchOffset - radius);
  const end = Math.min(Number(file.size) || 0, mismatchOffset + radius + 1);
  if (end <= start) return { start, length: 0, hex: '' };
  const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
  return { start, length: bytes.length, hex: Array.from(bytes, value => value.toString(16).padStart(2, '0')).join(' ') };
}

async function compareFileBytesDetailed(expected, actual) {
  const expectedSize = Number(expected?.size) || 0;
  const actualSize = Number(actual?.size) || 0;
  if (!expected || !actual || typeof expected.slice !== 'function' || typeof actual.slice !== 'function') {
    return { matches: false, expectedSize, actualSize, firstMismatchOffset: null, reason: 'file-unreadable' };
  }
  if (expectedSize !== actualSize) {
    return { matches: false, expectedSize, actualSize, firstMismatchOffset: null, reason: 'size-mismatch' };
  }
  const chunkSize = 256 * 1024;
  for (let offset = 0; offset < expectedSize; offset += chunkSize) {
    const [expectedBuffer, actualBuffer] = await Promise.all([
      expected.slice(offset, offset + chunkSize).arrayBuffer(),
      actual.slice(offset, offset + chunkSize).arrayBuffer()
    ]);
    const a = new Uint8Array(expectedBuffer);
    const b = new Uint8Array(actualBuffer);
    if (a.length !== b.length) {
      const firstMismatchOffset = offset + Math.min(a.length, b.length);
      const [expectedWindow, actualWindow] = await Promise.all([
        readIntegrityByteWindow(expected, firstMismatchOffset),
        readIntegrityByteWindow(actual, firstMismatchOffset)
      ]);
      return { matches: false, expectedSize, actualSize, firstMismatchOffset, expectedWindow, actualWindow, reason: 'chunk-length-mismatch' };
    }
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        const firstMismatchOffset = offset + i;
        const [expectedWindow, actualWindow] = await Promise.all([
          readIntegrityByteWindow(expected, firstMismatchOffset),
          readIntegrityByteWindow(actual, firstMismatchOffset)
        ]);
        return { matches: false, expectedSize, actualSize, firstMismatchOffset, expectedByte: a[i], actualByte: b[i], expectedWindow, actualWindow, reason: 'byte-mismatch' };
      }
    }
  }
  return { matches: true, expectedSize, actualSize, firstMismatchOffset: null, reason: null };
}

async function matchesFileBytes(expected, actual) {
  return (await compareFileBytesDetailed(expected, actual)).matches;
}

function recordSaveIntegrityDiagnostic(item, expected, actual, integrity, target, writeMode = null, overrides = {}) {
  const record = createDiagnosticRecord({
    at: new Date().toISOString(), itemId: item?.id || null,
    file: item?.file?.name || expected?.name || null,
    fileSize: item?.file?.size ?? null, source: item?.source || null,
    stagedBackend: item?.stagedRef?.backend || null,
    stage: overrides.stage || (integrity.matches ? 'save-integrity-verified' : 'save-integrity-failure'),
    severity: overrides.severity || (integrity.matches ? 'info' : 'error'),
    status: overrides.status || (integrity.matches ? 'verified' : 'mismatch'), target,
    expectedSize: integrity.expectedSize, actualSize: integrity.actualSize,
    firstMismatchOffset: integrity.firstMismatchOffset,
    expectedByteHex: Number.isInteger(integrity.expectedByte) ? integrity.expectedByte.toString(16).padStart(2, '0') : null,
    actualByteHex: Number.isInteger(integrity.actualByte) ? integrity.actualByte.toString(16).padStart(2, '0') : null,
    byteWindowRadius: 32,
    expectedWindowStart: integrity.expectedWindow?.start ?? null,
    expectedWindowLength: integrity.expectedWindow?.length ?? null,
    expectedWindowHex: integrity.expectedWindow?.hex ?? null,
    actualWindowStart: integrity.actualWindow?.start ?? null,
    actualWindowLength: integrity.actualWindow?.length ?? null,
    actualWindowHex: integrity.actualWindow?.hex ?? null,
    reason: integrity.reason, writeMode,
    processedType: expected?.type || null, savedType: actual?.type || null,
    platform: PLATFORM_ID,
    module: 'save.integrity'
  });
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS ||= [];
  window.__PHOTOKAIROS_THUMB_DIAGNOSTICS.push(record);
  console.info('[PhotoKairos][SAVE-INTEGRITY]', record);
  renderThumbDiagnosticPanel();
}

async function exportReplace(results, maxCount = null, quota = null) {
  const allPairs = getOrderedExportPairs().filter(pair => (!state.retryIds || state.retryIds.has(pair.item.id)) && !state.gpsReplaceExcludedIds.has(pair.item.id));
  const pairs = Number.isInteger(maxCount) && maxCount >= 0 ? allPairs.slice(0, maxCount) : allPairs;
  const total = pairs.length;
  let processed = 0;
  let stopReason = '';
  let quotaStopped = false;
  const preserveLastModified = getPreserveLastModified();
  for (let i = 0; i < total; i++) {
    if (exportCancelRequested) break;
    let reservation = null;
    if (quota) {
      try { reservation = await quota.reserve(); }
      catch (error) { quotaStopped = error.code === 'QUOTA_LIMIT'; stopReason = error.message; toast(stopReason, 'warn'); break; }
      if (exportCancelRequested) {
        await quota.finish(reservation, false).catch(() => toast('Liberação de saldo pendente.', 'warn'));
        break;
      }
    }
    let saved = false;
    const { item, date } = pairs[i];
    const row = { id: item.id, name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true), gpsStatus: item.gpsStatus || 'not_checked' };
    let backup = null;
    let recoveryId = null;
    try {
      const targetRef = item.handle || (item.safUri ? { uri: item.safUri, writable: true } : null);
      const okPerm = await ensureWritablePermission(targetRef);
      if (!okPerm) throw new Error('Permissão de escrita não concedida.');
      const sourceFile = await resolveReadableSourceFile(item);
      backup = sourceFile;
      recoveryId = `replace-${item.id}-${Date.now()}`;
      await savePendingBackup({ id: recoveryId, name: item.file.name, safUri: item.safUri || null, handle: item.handle || null, bytes: backup });
      const persistedBackup = await getBackup(recoveryId);
      if (!persistedBackup?.bytes || !await matchesFileBytes(backup, persistedBackup.bytes)) {
        throw new Error('O backup de segurança não passou na conferência de integridade. O original não será substituído.');
      }
      const result = await writePhotoDate(
        sourceFile,
        date,
        stage =>
          saveProgress.set(
            (i + (stage === 'write' ? 0 : 0.5)) / total,
            `Foto ${i + 1} de ${total} · ${item.file.name} — ${stage === 'write' ? 'gravando a data' : 'verificando'}`
          ),
        { preserveLastModified }
      );
      const reread = await overwriteTargetFile(item, result.file, sourceFile, { shouldCancel: () => exportCancelRequested });
      if (!await matchesFileBytes(result.file, reread)) {
        throw new Error('O arquivo substituído não corresponde byte a byte ao conteúdo processado.');
      }
      const check = await readPhotoMetadata(reread);
      if (!confirmsDate(check.date, date)) {
        throw new Error('A verificação após substituição não confirmou a data.');
      }
      releaseThumbnail(item);
      item.file = reread;
      item.metadataDate = check.date;
      item.dateFromName = false;
      // Marca como confirmado antes da limpeza. Se o app fechar entre estas
      // operações, a próxima abertura remove o backup sem restaurar o original.
      await markBackupCommitted(recoveryId);
      try { await deleteBackup(recoveryId); }
      catch (cleanupErr) { console.warn('Substituição validada; backup confirmado será limpo na próxima abertura:', cleanupErr); }
      upsertExportResult(results, { ...row, ok: true, savedAs: item.file.name, confirmed: formatExifDate(check.date, true) || row.newDate, error: '' });
      saved = true;
    } catch (err) {
      let message = `${err.message} (original restaurado)`;
      try {
        if (backup) {
          const restored = await overwriteTargetFile(item, backup, item.file);
          if (!await matchesFileBytes(backup, restored)) {
            throw new Error('A restauração foi gravada, mas a leitura de conferência não corresponde ao backup original.');
          }
          item.file = restored;
          try {
            const restoredMetadata = await readPhotoMetadata(restored);
            if (restoredMetadata.date) item.metadataDate = restoredMetadata.date;
          } catch (metadataErr) {
            console.warn(`Original restaurado, mas não foi possível reler seus metadados (${item.file.name}):`, metadataErr);
          }
        }
      } catch (rollbackErr) {
        message = `FALHA CRÍTICA: ${err.message}; a restauração também falhou: ${rollbackErr.message}. O backup persistente foi mantido para recuperação na próxima abertura.`;
      }
      if (backup && !message.startsWith('FALHA CRÍTICA:')) { try { await deleteBackup(recoveryId); } catch {} }
      upsertExportResult(results, { ...row, ok: false, savedAs: '', confirmed: '', outcome: exportCancelRequested && !message.startsWith('FALHA CRÍTICA') && /^Gravação SAF cancelada pelo usuário\.$/.test(err.message) ? 'cancelled' : 'error', error: message });
    }
    saveProgress.set((i + 1) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — concluída`);
    processed = i + 1;
    // Uma falha de rede após a gravação nunca dispara restauração do arquivo.
    if (reservation) {
      try { await quota.finish(reservation, saved); }
      catch {
        stopReason = 'Sincronização pendente. Reconecte-se e atualize Minha conta.';
        toast(stopReason, 'warn');
        break;
      }
    }
  }
  for (const { item, date } of allPairs.slice(processed)) {
    upsertExportResult(results, { id: item.id, name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true), gpsStatus: item.gpsStatus || 'not_checked', ok: false, savedAs: '', confirmed: '', outcome: exportCancelRequested ? 'cancelled' : stopReason && !quotaStopped ? 'interrupted' : 'pending',
      error: exportCancelRequested ? 'Processamento cancelado antes desta foto.' : stopReason || 'Foto não processada nesta execução por limite de cota.' });
  }
}

let preparingExport = false;
async function startExport() {
  if (preparingExport || state.exporting) return;
  preparingExport = true;
  try { await runExport(); }
  finally { preparingExport = false; }
}

async function runExport() {
  if (!isAppEditionConfigured()) {
    toast('A edição deste aplicativo não foi identificada. A conversão foi bloqueada por segurança. Atualize o aplicativo ou reinstale a versão correta.', 'error');
    console.error('[PhotoKairos] Edição ausente ou inválida; exportação bloqueada.');
    return;
  }
  if (state.mode === 'copy') {
    if (!state.results) collectNamingSettings();
    const namingValidation = validatePattern(state.namingSettings.pattern);
    if (!namingValidation.ok) {
      if (namingPatternErrorEl) { namingPatternErrorEl.textContent = namingValidation.error; namingPatternErrorEl.hidden = false; }
      namingPatternEl?.focus();
      toast('Corrija o modelo de nome dos arquivos antes de salvar.', 'error');
      return;
    }
  }
  if (state.preview.length !== state.items.length && !computePreview()) return;

  exportCancelRequested = false;
  let gpsReplacementConfirmed = false;
  state.gpsReplaceExcludedIds = new Set();
  if (state.mode === 'replace') {
    const gpsRedactedItems = state.items.filter(item => item.gpsStatus === 'redacted' && (!state.retryIds || state.retryIds.has(item.id)));
    if (gpsRedactedItems.length > 0) {
      const otherCount = state.items.filter(item => (!state.retryIds || state.retryIds.has(item.id)) && item.gpsStatus !== 'redacted').length;
      const choice = await chooseGpsReplacement(gpsRedactedItems, otherCount);
      if (choice === 'cancel') return;
      gpsReplacementConfirmed = true;
      if (choice === 'others') state.gpsReplaceExcludedIds = new Set(gpsRedactedItems.map(item => item.id));
    }
  }

  const pendingItems = state.items.filter(item => !state.retryIds || state.retryIds.has(item.id));
  const pendingCount = pendingItems.filter(item => !state.gpsReplaceExcludedIds.has(item.id)).length;
  let allowedBatchCount = pendingCount;
  let quota = null;
  if (pendingCount && isFreeEdition() && isNativeAndroidApp()) {
    try { quota = await account.authorize(); }
    catch (error) {
      toast(error.message, 'error');
      return;
    }
    if (state.mode === 'copy' && !destinationHandle) {
      toast('Em Salvar, escolha uma pasta para que o aplicativo possa verificar cada cópia.', 'warn');
      goTo(3);
      return;
    }
    if (quota.remaining === 0) {
      await confirmDialog({ title: 'Saldo diário esgotado',
        informational: true,
        text: 'Não há créditos disponíveis agora. A cota diária é renovada à meia-noite, no horário de Brasília.',
        okLabel: 'Entendi' });
      return;
    }
    if (pendingCount > quota.remaining) {
      allowedBatchCount = quota.remaining;
      const accepted = await confirmDialog({
        title: 'Saldo insuficiente para todo o lote',
        text: `Você selecionou ${pendingCount} fotos. Deseja salvar apenas as primeiras ${allowedBatchCount}? As demais ficarão pendentes.`,
        okLabel: `Salvar ${allowedBatchCount}`
      });
      if (!accepted) return;
    }
  }

  if (state.mode === 'replace') {
    if (!gpsReplacementConfirmed) {
      const ok = await confirmDialog({
        title: `Substituir ${plural(allowedBatchCount, 'original', 'originais')}?`,
        text: 'Antes de alterar cada original, o aplicativo salva um backup persistente. Se a gravação falhar, tenta restaurá-lo automaticamente; se o aplicativo for encerrado inesperadamente, oferecerá a recuperação na próxima abertura.',
        okLabel: 'Substituir originais'
      });
      if (!ok) return;
    }
  } else if (destinationHandle) {
    const okPerm = await ensureWritablePermission(destinationHandle);
    if (!okPerm) {
      toast('A pasta não concedeu permissão de gravação.', 'error');
      return;
    }
  }

  state.results = null;
  state.exporting = true;
  ++reviewSequence;
  $('#reviewQuota').hidden = true;
  await setKeepScreenOn(true);
  if (cancelSaveBtn) {
    cancelSaveBtn.hidden = false;
    cancelSaveBtn.disabled = false;
  }
  const saveForm = $('#saveForm');
  const resCard = $('#resultCard');
  if (saveForm) saveForm.hidden = true;
  if (resCard) resCard.hidden = true;
  saveProgress.set(0, 'Iniciando…');
  updateChrome();
  window.scrollTo({ top: 0, behavior: 'auto' });

  const results = state.retryBaseResults ? [...state.retryBaseResults] : [];
  for (const item of pendingItems.filter(item => state.gpsReplaceExcludedIds.has(item.id))) {
    const preview = state.preview.find(entry => entry.id === item.id);
    upsertExportResult(results, {
      id: item.id, name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '',
      newDate: preview ? formatDate(preview.date, true) : '', confirmed: '', savedAs: '', ok: false,
      protectedGps: true, gpsStatus: 'redacted', error: 'Dados GPS zerados/incompletos na leitura; original protegido e não substituído.'
    });
  }
  const wasCancelled = () => exportCancelRequested;
  try {
    if (state.mode === 'replace') await exportReplace(results, allowedBatchCount, quota);
    else await exportCopies(results, allowedBatchCount, quota);
  } catch (err) {
    toast(`Erro inesperado: ${err.message}`, 'error');
  } finally {
    const cancelled = wasCancelled();
    state.exporting = false;
    if (cancelSaveBtn) {
      cancelSaveBtn.hidden = true;
      cancelSaveBtn.disabled = false;
    }
    exportCancelRequested = false;
    await setKeepScreenOn(false);
    if (cancelled) {
      toast(`Processamento cancelado · ${plural(results.filter(r => r.ok).length, 'foto concluída', 'fotos concluídas')}.`, 'info');
    }
  }
  for (const row of results) row.mode ??= state.mode;
  state.results = { list: results, mode: state.mode, destination: destinationHandle?.name || null };
  state.retryBaseResults = null;
  state.retryIds = null;
  saveProgress.hide();
  renderResult();
  if (quota) void account.sync();
  updateChrome();
  const resultCard = $('#resultCard');
  if (resultCard) {
    requestAnimationFrame(() => {
      resultCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

// Mantém a lista acumulada visível se a autorização ou a permissão falhar.
// A máscara continua planejada sobre o lote original, antes do filtro de IDs.
async function resumePending() {
  if (state.exporting || preparingExport || !state.results) return;
  const previous = state.results;
  const ids = previous.list.filter(row => outcome(row) === 'pending').map(row => row.id);
  if (!ids.length) return;
  state.retryBaseResults = [...previous.list];
  state.retryIds = new Set(ids);
  try { await startExport(); }
  finally {
    if (state.results === previous) {
      state.retryIds = null;
      state.retryBaseResults = null;
    }
  }
}

function appendIncomplete(card, rows, title, message, allowRetry = false) {
  if (!rows.length) return;
  const section = document.createElement('section');
  section.className = 'incomplete-group';
  const heading = document.createElement('h4');
  heading.textContent = title;
  const note = document.createElement('p');
  note.textContent = message;
  section.append(heading, note);
  if (allowRetry) {
    const retry = document.createElement('button');
    retry.id = 'resumePending';
    retry.type = 'button';
    retry.className = 'btn primary';
    retry.textContent = 'Processar fotos pendentes';
    retry.onclick = resumePending;
    section.append(retry);
  }
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = plural(rows.length, 'foto', 'fotos');
  const ul = document.createElement('ul');
  ul.className = 'result-list';
  for (const row of rows) {
    const li = document.createElement('li');
    li.textContent = row.name;
    ul.append(li);
  }
  details.append(summary, ul);
  section.append(details);
  card.append(section);
}

/* ---- Resultado ---- */
function renderResult() {
  const { list, mode, destination } = state.results;
  const { saved: okList, protected: protectedList, error: failList, pending, cancelled, interrupted } = classifyResults(list);
  const card = $('#resultCard');
  if (!card) return;
  card.replaceChildren();
  card.hidden = false;
  const partial = pending.length || cancelled.length || interrupted.length;
  const kind = list.length && okList.length === list.length ? 'ok'
    : failList.length === list.length && list.length ? 'bad' : 'warn';
  const icon = document.createElement('div');
  icon.className = `result-icon ${kind}`;
  icon.textContent = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : '✕';

  const title = document.createElement('h3');
  title.textContent = kind === 'ok' ? (mode === 'copy' ? 'Tudo certo!' : 'Originais atualizados!')
    : kind === 'bad' ? 'Nenhuma foto foi salva'
    : cancelled.length === list.length ? 'Processamento cancelado'
    : partial ? 'Processamento parcial' : 'Concluído com avisos';

  const where = document.createElement('p');
  where.className = 'where muted';
  const notes = [];
  if (okList.length) {
    if (mode === 'replace') notes.push('As datas foram gravadas nos originais confirmados.');
    else notes.push(destination ? `As cópias estão na pasta “${destination}”.` : 'As cópias foram enviadas aos downloads do navegador.');
  }
  if (failList.length) notes.push('Veja os erros abaixo e use “Alterar configurações” para tentar novamente.');
  if (protectedList.length) notes.push('Os originais protegidos não foram substituídos.');
  where.textContent = notes.join(' ');
  where.hidden = !notes.length;
  const gpsRedactedCount = okList.filter(r => r.gpsStatus === 'redacted').length + protectedList.length;

  const stats = document.createElement('div');
  stats.className = 'stats';
  const s1 = document.createElement('span');
  s1.className = 'stat ok';
  s1.textContent =
    mode === 'copy'
      ? plural(okList.length, 'foto salva', 'fotos salvas')
      : plural(okList.length, 'foto atualizada', 'fotos atualizadas');
  stats.append(s1);
  const addStat = (value, style) => {
    const badge = document.createElement('span');
    badge.className = 'stat ' + style;
    badge.textContent = value;
    stats.append(badge);
  };
  if (pending.length) addStat(plural(pending.length, 'foto pendente', 'fotos pendentes'), 'warn');
  if (cancelled.length) addStat(plural(cancelled.length, 'foto cancelada', 'fotos canceladas'), 'neutral');
  if (interrupted.length) addStat(plural(interrupted.length, 'foto interrompida', 'fotos interrompidas'), 'neutral');
  if (failList.length || partial) addStat(plural(failList.length, 'erro', 'erros'), failList.length ? 'bad' : 'neutral');

  const csvBtn = document.createElement('button');
  csvBtn.type = 'button';
  csvBtn.className = 'btn secondary';
  csvBtn.textContent = 'Baixar relatório (CSV)';
  csvBtn.onclick = downloadReport;

  const diagnosticBtn = document.createElement('button');
  diagnosticBtn.type = 'button';
  diagnosticBtn.className = 'btn secondary';
  diagnosticBtn.textContent = 'Exportar diagnóstico';
  diagnosticBtn.onclick = () => exportPhotoKairosDiagnostic().catch(error => {
    console.error('[PhotoKairos][DIAGNOSTIC] Falha ao exportar relatório:', error);
    toast(`Não foi possível exportar o diagnóstico: ${error?.message || error}`, 'error');
  });

  card.append(icon, title, where, stats, csvBtn, diagnosticBtn);
  const notices = document.createDocumentFragment();
  appendIncomplete(notices, pending, 'Fotos pendentes por falta de créditos',
    'Quando houver créditos, retome estas fotos sem repetir as que já foram salvas. Mantenha esta sessão aberta.', true);
  appendIncomplete(notices, cancelled, 'Fotos canceladas', 'Você cancelou o processamento. Use “Alterar configurações” para tentar novamente.');
  appendIncomplete(notices, interrupted, 'Processamento interrompido', interrupted[0]?.error || 'Verifique sua conexão e tente novamente.');
  card.insertBefore(notices, csvBtn);
  if (gpsRedactedCount > 0) {
    const gpsWarning = document.createElement('p');
    gpsWarning.className = 'muted';
    const platformNote = isAndroid && !isNativeAndroid
      ? 'No PWA Android, o seletor/provedor do sistema pode omitir o GPS por privacidade. Para preservar a localização original, utilize o APK com permissão de localização de mídia.'
      : 'Os dados GPS chegaram zerados ou incompletos; a origem da alteração não pôde ser determinada.';
    const replacedWithoutGps = gpsRedactedCount - protectedList.length;
    gpsWarning.textContent = mode === 'copy'
      ? `${gpsRedactedCount} ${gpsRedactedCount === 1 ? 'foto chegou' : 'fotos chegaram'} sem coordenadas GPS; as cópias correspondentes não terão localização. ${platformNote}`
      : protectedList.length && replacedWithoutGps
        ? `${protectedList.length} ${protectedList.length === 1 ? 'foto foi protegida' : 'fotos foram protegidas'} e ${replacedWithoutGps} ${replacedWithoutGps === 1 ? 'original foi substituído' : 'originais foram substituídos após confirmação'} apesar da ausência de coordenadas GPS. ${platformNote}`
        : protectedList.length
          ? `${protectedList.length} ${protectedList.length === 1 ? 'foto apresentou' : 'fotos apresentaram'} dados GPS zerados/incompletos e foram protegidas contra substituição. ${platformNote}`
          : `${gpsRedactedCount} ${gpsRedactedCount === 1 ? 'original foi substituído' : 'originais foram substituídos'} após confirmação, embora os dados GPS estivessem zerados/incompletos. ${platformNote}`;
    card.insertBefore(gpsWarning, csvBtn);
  }

  if (protectedList.length) {
    const protectedStat = document.createElement('span');
    protectedStat.className = 'stat warn';
    protectedStat.textContent = plural(protectedList.length, 'foto protegida (não substituída)', 'fotos protegidas (não substituídas)');
    stats.append(protectedStat);
  }

  if (failList.length) {
    const h = document.createElement('h4');
    h.textContent = 'Erros de processamento';
    const ul = document.createElement('ul');
    ul.className = 'result-list';
    for (const r of failList) {
      const f = friendlyError(r.error);
      const li = document.createElement('li');
      li.className = 'fail';
      li.innerHTML = '<div class="r-name"></div><div class="r-sub"></div>';
      $('.r-name', li).textContent = r.name;
      $('.r-sub', li).textContent = [f.text, f.tip].filter(Boolean).join(' ');
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Detalhes técnicos';
      const code = document.createElement('div');
      code.textContent = r.error;
      details.append(summary, code);
      li.append(details);
      ul.append(li);
    }
    card.append(h, ul);
  }

  if (protectedList.length) {
    const h = document.createElement('h4');
    h.textContent = 'Fotos protegidas (GPS incompleto/zerado)';
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Lista de fotos';
    const ul = document.createElement('ul');
    ul.className = 'result-list';
    for (const r of protectedList) {
      const li = document.createElement('li');
      li.textContent = r.name;
      ul.append(li);
    }
    details.append(summary, ul);
    card.append(h, details);
  }

  if (okList.length) {
    const h = document.createElement('h4');
    h.textContent = mode === 'copy' ? 'Fotos salvas' : 'Fotos atualizadas';
    const ul = document.createElement('ul');
    ul.className = 'result-list';
    for (const r of okList) {
      const li = document.createElement('li');
      li.innerHTML = '<div class="r-name"></div><div class="r-sub"></div>';
      $('.r-name', li).textContent = r.savedAs || r.name;
      $('.r-sub', li).textContent = `Data gravada e confirmada: ${r.confirmed}`;
      ul.append(li);
    }
    card.append(h, ul);
  }
}

async function downloadReport() {
  const { list } = state.results;
  const headers = ['Arquivo original', 'Arquivo salvo', 'Data anterior', 'Nova data', 'Data confirmada', 'GPS na importação', 'Situação', 'Observação'];
  const rows = list.map(r => [
    r.name,
    r.savedAs,
    r.oldDate || 'sem data',
    r.newDate,
    r.confirmed,
    r.gpsStatus === 'redacted' ? 'GPS zerado/incompleto na leitura' : r.gpsStatus === 'valid' ? 'GPS válido' : r.gpsStatus === 'absent' ? 'Sem GPS' : 'Não verificado',
    outcomeLabel(r),
    outcome(r) === 'error' ? friendlyError(r.error).text + ' | ' + r.error : r.error || ''
  ]);
  const csvContent = toCsv(headers, rows);
  const filename = `relatorio_organizador_${timestampForFile()}.csv`;
  const csvFile = new File([csvContent], filename, { type: 'text/csv;charset=utf-8' });

  if (isNativeAndroid) {
    const bridge = getSafBridge();
    if (!bridge || typeof bridge.saveCsv !== 'function') {
      toast('Não foi possível abrir o salvamento nativo do CSV. Atualize o APK para a versão mais recente.', 'error');
      return;
    }
    try {
      const result = await bridge.saveCsv({ filename, content: csvContent });
      if (result?.cancelled) return;
      if (!result?.saved) throw new Error('O Android não confirmou a gravação do arquivo.');
      toast('Relatório CSV salvo com sucesso.', 'success');
      return;
    } catch (err) {
      toast(`Não foi possível salvar o relatório CSV: ${err?.message || err}`, 'error');
      return;
    }
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

async function resetSession() {
  if (!isNativeAndroid) {
    // Nos dois PWAs, o refresh real recria o contexto JS e retorna à aba Fotos.
    // O APK mantém o reset em memória e preserva seus fluxos nativos.
    // Arma o sentinela ainda na ativação do clique de "Nova sessão", para que a
    // entrada sobreviva ao reload com o duplo toque de saída já funcional.
    pwaBackNavigation?.prepareReload();
    importSessionGeneration += 1;
    invalidateStagedGalleryOperations();
    loadCancelRequested = true;
    exportCancelRequested = true;
    if (cancelLoadBtn) {
      cancelLoadBtn.hidden = true;
      cancelLoadBtn.disabled = false;
    }
    if (cancelSaveBtn) {
      cancelSaveBtn.hidden = true;
      cancelSaveBtn.disabled = false;
    }
    try { await setKeepScreenOn(false); } catch (err) {
      console.warn('Não foi possível liberar a tela antes de reiniciar a sessão:', err);
    }
    try { await clearAllStagedGalleryFiles(); } catch (err) {
      console.warn('Não foi possível limpar todo o staging antes do refresh:', err);
    }
    try { sessionStorage.setItem(NEW_SESSION_RELOAD_KEY, '1'); } catch {}
    window.location.reload();
    return;
  }
  loadCancelRequested = false;
  exportCancelRequested = false;
  if (cancelLoadBtn) {
    cancelLoadBtn.hidden = true;
    cancelLoadBtn.disabled = false;
  }
  if (cancelSaveBtn) {
    cancelSaveBtn.hidden = true;
    cancelSaveBtn.disabled = false;
  }
  await setKeepScreenOn(false);
  await clearAllStagedGalleryFiles();
  const defs = defaultDateParts();
  state.items.forEach(releaseThumbnail);
  state.items = [];
  state.groups = [];
  state.entries = [];
  state.preview = [];
  state.dateMode = 'interval';
  state.intervalChoice = '5';
  state.showSeconds = false;
  state.loading = false;
  state.exporting = false;
  state.mode = 'copy';
  state.results = null;
  state.retryBaseResults = null;
  state.retryIds = null;
  state.maxStep = 1;
  destinationHandle = null;
  endDateTouched = false;
  currentSortValue = 'manual';
  if ($('#sort')) $('#sort').value = 'manual';
  if ($('#startDate')) $('#startDate').value = defs.date;
  if ($('#endDate')) $('#endDate').value = defs.date;
  if ($('#startTime')) $('#startTime').value = defs.time;
  if ($('#endTime')) $('#endTime').value = '13:00:00';
  if ($('#interval')) $('#interval').value = '5';
  const copyRadio = $('input[name="mode"][value="copy"]');
  if (copyRadio) copyRadio.checked = true;
  if ($('#chooseDestinationBtn')) $('#chooseDestinationBtn').textContent = 'Escolher pasta';
  if ($('#destinationLabel') && 'showDirectoryPicker' in window) {
    $('#destinationLabel').textContent = 'Nenhuma pasta escolhida. Por padrão, as cópias serão enviadas aos downloads do navegador.';
  }
  syncChips();
  syncMode();
  showSaveForm();
  renderGallery();
  goTo(1);
  toast('Nova sessão iniciada.');
}


async function offerPendingOriginalRecovery() {
  let records = [];
  try { records = await listBackups(); }
  catch (err) { console.warn('Não foi possível consultar backups de recuperação:', err); return; }
  // Backups marcados como committed pertencem a substituições já verificadas;
  // podem ser descartados, nunca usados para restaurar um original antigo.
  for (const record of records.filter(item => item.status === 'committed')) {
    try { await deleteBackup(record.id); }
    catch (err) { console.warn(`Não foi possível limpar o backup confirmado ${record.name}:`, err); }
  }
  const pending = records.filter(record => record.status === 'pending');
  if (!pending.length) return;
  const accepted = await confirmDialog({
    title: 'Recuperação de originais pendente',
    text: `Foi encontrado ${pending.length} backup(s) de segurança de uma substituição interrompida. Deseja restaurar os arquivos originais agora?`,
    okLabel: 'Restaurar originais'
  });
  if (!accepted) { toast('Os backups de segurança foram mantidos para recuperação posterior.', 'warn'); return; }
  let restored = 0;
  for (const record of pending) {
    try {
      const blob = record.bytes instanceof Blob ? record.bytes : new Blob([record.bytes]);
      let restoredFile;
      if (record.safUri) {
        const bridge = getSafBridge();
        if ((!bridge?.beginWriteFile || !bridge?.beginReadFile) && (!bridge?.writeFileBase64 || !bridge?.readFileBase64)) throw new Error('Ponte Android SAF indisponível para gravar e validar a restauração.');
        await writeSafFile(record.safUri, blob, blob.type || 'application/octet-stream');
        restoredFile = await readSafFile(record.safUri, {
          name: record.name,
          type: blob.type || 'application/octet-stream',
          size: blob.size
        });
      } else if (record.handle?.createWritable) {
        let permission = await record.handle.queryPermission?.({ mode: 'readwrite' });
        if (permission !== 'granted' && typeof record.handle.requestPermission === 'function') permission = await record.handle.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') throw new Error('Permissão do arquivo não está disponível.');
        const writable = await record.handle.createWritable();
        await writable.write(blob);
        await writable.close();
        restoredFile = await record.handle.getFile();
      } else {
        throw new Error('Não há referência gravável para restaurar este original.');
      }
      if (!await matchesFileBytes(blob, restoredFile)) {
        throw new Error('A restauração foi gravada, mas a conferência dos bytes não corresponde ao backup. O backup foi mantido.');
      }
      await deleteBackup(record.id);
      restored++;
    } catch (err) { console.error(`Falha na recuperação de ${record.name}:`, err); }
  }
  toast(`${restored} de ${pending.length} original(is) restaurado(s).`, restored === pending.length ? 'ok' : 'warn');
}

/* ============================================================
   Início
   ============================================================ */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  onEvent(window, 'load', () => {
    clearAllStagedGalleryFiles().catch(() => {});
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}service-worker.js`, {
        scope: import.meta.env.BASE_URL,
        type: 'module'
      })
      .catch(() => {});
  });
}

renderGallery();
let activatePhotosAfterReload = false;
try {
  activatePhotosAfterReload = sessionStorage.getItem(NEW_SESSION_RELOAD_KEY) === '1';
  if (activatePhotosAfterReload) sessionStorage.removeItem(NEW_SESSION_RELOAD_KEY);
} catch {}
if (activatePhotosAfterReload) goTo(1);
else showHome();
installBackNavigation();
window.__appReady = true;
setTimeout(() => offerPendingOriginalRecovery(), 0);
const account = mountAccount({
  android: isNativeAndroidApp(),
  free: isFreeEdition()
});
