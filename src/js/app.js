import { readPhotoMetadata, writePhotoDate, setEngineListener } from './metadata/engine.js';
import { savePendingBackup, markBackupCommitted, deleteBackup, listBackups } from './metadata/recoveryStore.js';
import { createZipBlob } from './zip.js';
import { enableReorder } from './reorder.js';
import {
  TOKENS, PRESETS, normalizeSettings, detectPreset, validatePattern, planNames, stampToCompact
} from './naming.js';
import {
  pad, plural, formatDate, formatExifDate, formatDuration, friendlyError, toCsv, timestampForFile,
  toExifStamp, normalizeStamp, distributeDates, formatStep
} from './utils.js';

const APP_VERSION = 'v0.6.4';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const allowed = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'tif', 'tiff', 'webp']);
const ext = n => (n.split('.').pop() || '').toLowerCase();
const isJpeg = item => item.format === 'jpg' || item.format === 'jpeg';

const state = {
  step: 1,
  maxStep: 1,
  items: [],
  preview: [],
  dateMode: 'interval', // 'interval' (intervalo fixo) ou 'window' (início e fim)
  intervalChoice: '5', // minutos ou 'custom'
  showSeconds: false,
  loading: false,
  exporting: false,
  mode: 'copy',
  results: null,
  naming: null,
  plan: []
};

let destinationHandle = null;

// Erros inesperados aparecem na tela em vez de passarem despercebidos.
window.addEventListener('error', e => toast(`Erro: ${e.message}`, 'error', 9000));
window.addEventListener('unhandledrejection', e => toast(`Erro: ${e.reason?.message || e.reason}`, 'error', 9000));

/* ============================================================
   Tema, avisos e diálogos
   ============================================================ */
function safeStorage(action, key, value) {
  try {
    return action === 'get' ? localStorage.getItem(key) : localStorage.setItem(key, value);
  } catch {
    return null;
  }
}

const ICON_MOON =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z"/></svg>';
const ICON_SUN =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

// O ícone mostra a ação disponível: lua no tema claro (ir ao escuro) e sol no tema escuro.
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('meta[name="theme-color"]').content = theme === 'dark' ? '#0d1420' : '#172033';
  const button = $('#themeBtn');
  button.innerHTML = theme === 'dark' ? ICON_SUN : ICON_MOON;
  button.setAttribute('aria-label', theme === 'dark' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro');
  button.title = button.getAttribute('aria-label');
}
applyTheme(safeStorage('get', 'theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('#themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  safeStorage('set', 'theme', next);
};
$('#appVersion').textContent = APP_VERSION;

// As ajudas são apenas explicativas: começam recolhidas em toda abertura/recarregamento.
document.querySelectorAll('details.token-help, details.option-help').forEach(details => { details.open = false; });

let toastTimer;
function toast(message, kind = 'info', ms = 4200) {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function confirmDialog({ title, text, okLabel }) {
  return new Promise(resolve => {
    const dialog = $('#confirmDialog');
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    $('#confirmOk').textContent = okLabel;
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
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
  let timer = 0;
  const api = {
    base: '',
    suffix: '',
    visible: () => !root.hidden,
    set(fraction, text) {
      clearTimeout(timer); // uma nova atualização cancela um "esconder" pendente
      api.base = text;
      const value = Math.max(0, Math.min(100, Math.round(fraction * 100)));
      root.hidden = false;
      label.textContent = text + api.suffix;
      pct.textContent = `${value}%`;
      bar.style.width = `${value}%`;
      bar.classList.toggle('done', value >= 100);
    },
    refresh() {
      label.textContent = api.base + api.suffix;
    },
    hide(delay = 0) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        root.hidden = true;
      }, delay);
    }
  };
  return api;
}
const loadProgress = makeProgress($('#loadProgress'));
const saveProgress = makeProgress($('#saveProgress'));

// Detalhe do motor ExifTool (usado apenas em formatos que não são JPEG).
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
  state.step = step;
  state.maxStep = Math.max(state.maxStep, step);
  $$('.step').forEach(section => {
    section.hidden = Number(section.id.replace('step', '')) !== step;
  });
  if (step === 2) refreshTimeline();
  if (step === 3) refreshNamesStep();
  if (step === 4) renderReview();
  if (step === 5) refreshSaveStep();
  updateChrome();
  if (scroll) window.scrollTo({ top: 0, behavior: 'auto' });
}

function updateChrome() {
  $$('.stepper li').forEach((li, index) => {
    const n = index + 1;
    const button = $('button', li);
    const dot = $('.dot', li);
    li.classList.toggle('active', n === state.step);
    li.classList.toggle('done', n < state.step);
    dot.textContent = n < state.step ? '✓' : String(n);
    button.disabled = Boolean(state.exporting || n > state.maxStep || (state.results && n < 5));
    if (n === state.step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });

  const back = $('#backBtn');
  const next = $('#nextBtn');
  back.hidden = state.step === 1;
  back.disabled = false;
  next.disabled = false;
  // Sem "disabled": o botão sempre responde (com um aviso) em vez de ficar mudo.
  next.setAttribute('aria-disabled', String(state.step === 1 && !state.items.length));
  back.textContent = 'Voltar';

  $('#t5').textContent = state.results ? 'Resultado' : state.exporting ? 'Salvando as fotos' : 'Como deseja salvar?';
  const count = state.items.length;
  switch (state.step) {
    case 1:
      next.textContent = count ? `Continuar · ${plural(count, 'foto', 'fotos')}` : 'Continuar';
      break;
    case 2:
      next.textContent = 'Continuar';
      break;
    case 3:
      next.textContent = 'Revisar';
      break;
    case 4:
      next.textContent = 'Continuar';
      break;
    case 5:
      if (state.results) {
        back.textContent = 'Salvar de novo';
        next.textContent = 'Nova sessão';
      } else if (state.exporting) {
        back.disabled = true;
        next.disabled = true;
        next.textContent = 'Salvando…';
      } else {
        next.textContent =
          state.mode === 'copy'
            ? `Salvar ${plural(count, 'cópia', 'cópias')}`
            : `Substituir ${plural(count, 'original', 'originais')}`;
      }
      break;
  }
}

$$('.stepper button').forEach(button => {
  button.onclick = () => {
    const target = Number(button.dataset.step);
    if (state.exporting || target > state.maxStep || target === state.step) return;
    goTo(target);
  };
});

$('#backBtn').onclick = () => {
  if (state.exporting) return;
  if (state.step === 5 && state.results) {
    state.results = null;
    showSaveForm();
    updateChrome();
    return;
  }
  goTo(state.step - 1);
};

$('#nextBtn').onclick = async () => {
  switch (state.step) {
    case 1:
      if (!state.items.length) return toast('Escolha ao menos uma foto para continuar.', 'error');
      if (state.loading) return toast('Aguarde um instante: lendo as datas das fotos…');
      goTo(2);
      break;
    case 2:
      if (!computePreview()) return;
      goTo(3);
      break;
    case 3: {
      const check = validatePattern(state.naming.pattern);
      if (!check.ok) {
        toast(check.error, 'error');
        $('#pattern').focus();
        return;
      }
      saveNaming();
      goTo(4);
      break;
    }
    case 4:
      goTo(5);
      break;
    case 5:
      if (state.results) resetSession();
      else await startExport();
      break;
  }
};

/* ============================================================
   Etapa 1 · Importar e organizar fotos
   ============================================================ */
function invalidatePreview() {
  state.preview = [];
  state.results = null;
  state.maxStep = 1;
}

// Miniaturas: o próprio navegador decodifica a foto já reduzida e só das imagens visíveis
// (loading="lazy"). Gerar miniaturas manualmente era lento em fotos de 24 MP.
const previewable = new Set(['jpg', 'jpeg', 'png', 'webp']);

function dateLine(item) {
  const formatted = formatExifDate(item.metadataDate);
  if (formatted) return { text: formatted, missing: false };
  return { text: item.metadataError ? 'Data não lida' : 'Sem data na foto', missing: true };
}

function renderGallery() {
  const hasItems = state.items.length > 0;
  $('#emptyState').hidden = hasItems;
  $('#listArea').hidden = !hasItems;
  $('#count').textContent = plural(state.items.length, 'foto', 'fotos');

  const selected = state.items.filter(x => x.selected);
  const selecting = selected.length > 0;
  $('#selectionBar').hidden = !selecting;
  $('#listToolbar').hidden = selecting;
  $('#selCount').textContent = selected.length === 1 ? '1 selecionada' : `${selected.length} selecionadas`;

  const gallery = $('#gallery');
  gallery.classList.toggle('selecting', selecting);
  gallery.replaceChildren();

  state.items.forEach((item, index) => {
    const card = document.createElement('article');
    card.className = 'photo' + (item.selected ? ' selected' : '');
    card.dataset.id = item.id;

    const thumb = document.createElement('div');
    thumb.className = 'thumb' + (item.thumb ? ' loading' : '');
    if (item.thumb) {
      const img = document.createElement('img');
      img.alt = item.file.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.onload = () => thumb.classList.remove('loading');
      img.onerror = () => {
        thumb.classList.remove('loading');
        img.remove();
        const none = document.createElement('div');
        none.className = 'no-preview';
        none.textContent = 'Sem prévia';
        thumb.append(none);
      };
      img.src = item.thumb;
      thumb.append(img);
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
    grip.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';

    const mark = document.createElement('span');
    mark.className = 'sel-mark';
    mark.textContent = item.selected ? '✓' : '';
    mark.setAttribute('aria-hidden', 'true');

    thumb.append(badge, grip, mark);

    const meta = document.createElement('div');
    meta.className = 'photo-meta';
    const name = document.createElement('div');
    name.className = 'photo-name';
    name.textContent = item.relativePath || item.file.name;
    const date = document.createElement('div');
    const line = dateLine(item);
    date.className = 'photo-date' + (line.missing ? ' missing' : '');
    date.textContent = line.text;
    meta.append(name, date);

    card.append(thumb, meta);
    gallery.append(card);
  });
}

// Toque curto: abre a foto (ou alterna a seleção). Toque longo: inicia a seleção.
(function setupGalleryGestures() {
  const gallery = $('#gallery');
  let press = null;
  const LONG_MS = 480;

  gallery.addEventListener('pointerdown', e => {
    if (e.target.closest('.grip')) return;
    const card = e.target.closest('.photo');
    if (!card) return;
    press = { card, x: e.clientX, y: e.clientY, long: false, timer: 0 };
    press.timer = setTimeout(() => {
      press.long = true;
      toggleSelection(card.dataset.id, true);
      navigator.vibrate?.(15);
    }, LONG_MS);
  });
  const cancelPress = () => {
    if (press) clearTimeout(press.timer);
  };
  gallery.addEventListener('pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress();
  });
  gallery.addEventListener('pointercancel', () => {
    cancelPress();
    press = null;
  });
  gallery.addEventListener('pointerup', () => cancelPress());
  gallery.addEventListener('contextmenu', e => e.preventDefault());

  gallery.addEventListener('click', e => {
    if (e.target.closest('.grip')) return;
    const card = e.target.closest('.photo');
    if (!card) return;
    if (press?.long) {
      press = null; // o toque longo já tratou este gesto
      return;
    }
    press = null;
    const selecting = state.items.some(x => x.selected);
    if (selecting) toggleSelection(card.dataset.id);
    else openViewer(card.dataset.id);
  });
})();

function toggleSelection(id, forceOn = false) {
  const item = state.items.find(x => x.id === id);
  if (!item) return;
  item.selected = forceOn ? true : !item.selected;
  renderGallery();
}

$('#selAllBtn').onclick = () => {
  const all = state.items.every(x => x.selected);
  state.items.forEach(x => (x.selected = !all));
  renderGallery();
};
$('#selCancelBtn').onclick = () => {
  state.items.forEach(x => (x.selected = false));
  renderGallery();
};
$('#selRemoveBtn').onclick = async () => {
  const chosen = state.items.filter(x => x.selected);
  if (!chosen.length) return;
  const ok = await confirmDialog({
    title: `Remover ${plural(chosen.length, 'foto', 'fotos')} da lista?`,
    text: 'Os arquivos não são apagados do aparelho. Eles só saem desta lista.',
    okLabel: 'Remover da lista'
  });
  if (!ok) return;
  chosen.forEach(releaseItem);
  state.items = state.items.filter(x => !x.selected);
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`${plural(chosen.length, 'foto removida', 'fotos removidas')} da lista.`);
};

function releaseItem(item) {
  if (item.thumb) URL.revokeObjectURL(item.thumb);
}

enableReorder($('#gallery'), (orderIds, focusId) => {
  const byId = new Map(state.items.map(x => [x.id, x]));
  state.items = orderIds.map(id => byId.get(id)).filter(Boolean);
  $('#sort').value = 'manual';
  invalidatePreview();
  renderGallery();
  updateChrome();
  $(`.photo[data-id="${focusId}"] .grip`)?.focus({ preventScroll: true });
});

$('#sort').onchange = e => {
  const v = e.target.value;
  const byName = (a, b) => a.file.name.localeCompare(b.file.name, 'pt-BR', { numeric: true });
  const byDate = (a, b) => (a.metadataDate || '￿').localeCompare(b.metadataDate || '￿');
  if (v === 'name-asc') state.items.sort(byName);
  if (v === 'name-desc') state.items.sort((a, b) => byName(b, a));
  if (v === 'date-asc') state.items.sort(byDate);
  if (v === 'date-desc') state.items.sort((a, b) => byDate(b, a));
  invalidatePreview();
  renderGallery();
  updateChrome();
};

/* ---- Visualizador ---- */
let viewerUrl = null;
function openViewer(id) {
  const item = state.items.find(x => x.id === id);
  if (!item) return;
  if (['heic', 'heif', 'tif', 'tiff'].includes(item.format)) {
    toast('Este formato não tem visualização no navegador.');
    return;
  }
  viewerUrl = URL.createObjectURL(item.file);
  $('#viewerImg').src = viewerUrl;
  $('#viewerImg').alt = item.file.name;
  $('#viewerCaption').textContent = `${item.file.name} · ${dateLine(item).text}`;
  $('#viewer').showModal();
}
$('#viewerClose').onclick = () => $('#viewer').close();
$('#viewer').addEventListener('click', e => {
  if (e.target.id === 'viewer') $('#viewer').close();
});
$('#viewer').addEventListener('close', () => {
  $('#viewerImg').removeAttribute('src');
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = null;
});

/* ---- Importação ---- */
async function addFiles(entries, handlesByKey = new Map()) {
  const newlyAdded = [];

  for (const entry of entries) {
    const file = entry instanceof File ? entry : entry.file;
    const relativePath =
      entry instanceof File ? file.webkitRelativePath || file.name : entry.relativePath || file.name;
    const format = ext(file.name);
    if (!allowed.has(format)) continue;
    const duplicate = state.items.some(
      x => x.relativePath === relativePath && x.file.size === file.size && x.file.lastModified === file.lastModified
    );
    if (duplicate) continue;

    const handle =
      entry instanceof File ? handlesByKey.get(`${file.name}|${file.size}|${file.lastModified}`) : entry.handle;

    const item = {
      id: crypto.randomUUID(),
      file,
      format,
      thumb: previewable.has(format) ? URL.createObjectURL(file) : null,
      relativePath,
      selected: false,
      metadataDate: null,
      metadataError: null,
      handle: handle || null
    };
    state.items.push(item);
    newlyAdded.push(item);
  }

  if (!newlyAdded.length) {
    toast('Nenhuma foto compatível encontrada (JPG, PNG, HEIC, TIFF ou WEBP).', 'error');
    return;
  }

  invalidatePreview();
  $('#sort').value = 'manual';
  state.loading = true;
  renderGallery();
  updateChrome();

  const refreshCardDate = item => {
    const card = $(`.photo[data-id="${item.id}"]`);
    if (!card) return;
    const line = dateLine(item);
    const dateEl = $('.photo-date', card);
    dateEl.textContent = line.text;
    dateEl.classList.toggle('missing', line.missing);
  };

  // JPEG: leitura instantânea (só o início do arquivo).
  const quick = newlyAdded.filter(isJpeg);
  const background = newlyAdded.filter(x => !isJpeg(x));
  for (let n = 0; n < quick.length; n++) {
    const item = quick[n];
    loadProgress.set(n / quick.length, `Lendo datas ${n + 1} de ${quick.length} · ${item.file.name}`);
    try {
      item.metadataDate = (await readPhotoMetadata(item.file)).date;
    } catch (err) {
      item.metadataError = err.message;
    }
    refreshCardDate(item);
  }

  state.loading = false;
  updateChrome();
  const without = quick.filter(x => !x.metadataDate).length;
  const summary = plural(newlyAdded.length, 'foto adicionada', 'fotos adicionadas');
  if (quick.length) loadProgress.set(1, `${summary}`);
  loadProgress.hide(1400);
  toast(without ? `${summary} · ${without} sem data na foto.` : `${summary}.`, 'ok');

  // Outros formatos (PNG, HEIC, TIFF, WEBP) usam o motor mais lento: leitura em segundo plano,
  // sem bloquear o uso do aplicativo.
  for (let n = 0; n < background.length; n++) {
    const item = background[n];
    loadProgress.set(n / background.length, `Lendo datas de formatos não JPEG: ${n + 1} de ${background.length}`);
    try {
      item.metadataDate = (await readPhotoMetadata(item.file)).date;
    } catch (err) {
      item.metadataError = err.message;
    }
    refreshCardDate(item);
  }
  if (background.length) {
    loadProgress.set(1, 'Leitura concluída');
    loadProgress.hide(1400);
  }
}

// O seletor nativo <input type=file> é o caminho mais confiável no Chrome Android.
// Não usamos showOpenFilePicker no Android: algumas versões encaminham ao seletor de fotos.
const isAndroid = /Android/i.test(navigator.userAgent);
if (!isAndroid && 'showOpenFilePicker' in window) {
  $$('.js-pick-files').forEach(label =>
    label.addEventListener('contextmenu', async event => {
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
        await addFiles(entries);
      } catch (err) {
        if (err.name !== 'AbortError') toast(`Não foi possível abrir o seletor: ${err.message}`, 'error');
      }
    })
  );
}

$('#files').addEventListener('change', e => {
  addFiles([...e.target.files]);
  e.target.value = '';
});

// Botão "Galeria": existe só no Android (o campo #galeria filtra por imagens e abre o seletor de fotos).
if (isAndroid) $$('.js-pick-gallery').forEach(el => (el.hidden = false));
$('#galeria').addEventListener('change', e => {
  addFiles([...e.target.files]);
  e.target.value = '';
});
$('#folderFiles').addEventListener('change', e => {
  addFiles([...e.target.files]);
  e.target.value = '';
});

async function importDirectoryHandle(dirHandle) {
  const files = [];
  async function walk(dir, prefix = '') {
    for await (const [name, handle] of dir.entries()) {
      const relativePath = prefix ? `${prefix}/${name}` : name;
      if (handle.kind === 'directory') {
        await walk(handle, relativePath);
      } else if (handle.kind === 'file' && allowed.has(ext(name))) {
        files.push({ file: await handle.getFile(), handle, relativePath });
      }
    }
  }
  await walk(dirHandle);
  await addFiles(files);
}

$$('.js-pick-folder').forEach(button => {
  button.onclick = async () => {
    try {
      if ('showDirectoryPicker' in window) {
        await importDirectoryHandle(await window.showDirectoryPicker({ mode: 'readwrite' }));
      } else {
        $('#folderFiles').click();
      }
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Não foi possível importar a pasta: ${err.message}`, 'error');
    }
  };
});

/* ============================================================
   Etapa 2 · Datas
   ============================================================ */
let endDateTouched = false;
(function initDates() {
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  $('#startDate').value = today;
  $('#endDate').value = today;
})();

function selectedInterval() {
  if (state.intervalChoice === 'custom') return Number($('#interval').value);
  return Number(state.intervalChoice);
}

function syncChips() {
  $$('#intervalChips .chip').forEach(chip => {
    chip.setAttribute('aria-checked', String(chip.dataset.min === state.intervalChoice));
  });
  $('#customInterval').hidden = state.intervalChoice !== 'custom';
}

function syncMode() {
  $$('#dateModeTabs button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === state.dateMode)));
  const windowMode = state.dateMode === 'window';
  $('#intervalBlock').hidden = windowMode;
  $('#windowBlock').hidden = !windowMode;
  $('#modeHelp').textContent = windowMode
    ? 'Informe o horário da primeira e da última foto. O app distribui as demais em intervalos iguais.'
    : 'Informe o horário da primeira foto e quanto tempo separa uma foto da outra.';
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
    if (state.intervalChoice === 'custom') $('#interval').focus();
  };
});
$('#endDate').addEventListener('input', () => {
  endDateTouched = true;
});
$('#startDate').addEventListener('input', () => {
  // A data final acompanha a inicial até o usuário alterá-la manualmente.
  if (!endDateTouched) $('#endDate').value = $('#startDate').value;
});
['startDate', 'startTime', 'interval', 'endDate', 'endTime'].forEach(id => $(`#${id}`).addEventListener('input', refreshTimeline));
syncChips();
syncMode();

function parseDateTime(dateId, timeId) {
  const d = $(`#${dateId}`).value;
  let t = $(`#${timeId}`).value;
  if (!d || !t) return null;
  if (t.length === 5) t += ':00';
  const value = new Date(`${d}T${t}`);
  return Number.isNaN(value.getTime()) ? null : value;
}

// Calcula o cronograma conforme o modo escolhido. Retorna { error } ou os dados do cronograma.
function buildSchedule(count) {
  const start = parseDateTime('startDate', 'startTime');
  if (!start) return { error: 'Informe uma data e uma hora iniciais válidas.' };

  if (state.dateMode === 'window') {
    const end = parseDateTime('endDate', 'endTime');
    if (!end) return { error: 'Informe uma data e uma hora finais válidas.' };
    if (end < start) return { error: 'O horário final deve ser igual ou posterior ao inicial.' };
    const { dates, stepMs, sameTime } = distributeDates(start, end, count);
    return { start, end, dates, stepMs, sameTime, windowMode: true };
  }

  const mins = selectedInterval();
  if (!Number.isFinite(mins) || mins < 0) {
    return { error: 'O intervalo deve ser um número de minutos igual ou maior que zero.' };
  }
  const stepMs = mins * 60000;
  const dates = Array.from({ length: count }, (_, i) => new Date(start.getTime() + i * stepMs));
  return { start, end: dates[dates.length - 1] || start, dates, stepMs, sameTime: 0, windowMode: false };
}

function refreshTimeline() {
  const box = $('#timeline');
  const n = state.items.length;
  const schedule = buildSchedule(n);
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
  if (schedule.error) {
    const row = document.createElement('div');
    row.className = 'sum-row sum-warn';
    row.textContent = schedule.error;
    box.append(row);
    return;
  }
  const seconds = schedule.windowMode || schedule.dates.some(d => d.getSeconds() !== 0);
  const first = schedule.dates[0];
  const last = schedule.dates[schedule.dates.length - 1];
  addRow('Primeira foto', formatDate(first, seconds));
  addRow('Última foto', formatDate(last, seconds));
  if (n > 1) {
    addRow(schedule.windowMode ? 'Intervalo calculado' : 'Intervalo', schedule.stepMs ? `${formatStep(schedule.stepMs)} entre fotos` : 'mesmo horário');
    addRow('Duração total', last - first > 0 ? formatDuration(last - first) : '—');
  }
  addRow('Fotos', String(n));
  if (schedule.sameTime > 0) {
    addRow('Atenção', 'algumas fotos ficam com o mesmo horário (menos de 1 s entre elas)', true);
  }
  if (schedule.windowMode && n === 1) {
    addRow('Atenção', 'com uma só foto, vale apenas o horário inicial', true);
  }
}

function computePreview() {
  const schedule = buildSchedule(state.items.length);
  if (schedule.error) {
    toast(schedule.error, 'error');
    return false;
  }
  state.showSeconds = schedule.windowMode || schedule.dates.some(d => d.getSeconds() !== 0);
  state.preview = state.items.map((item, i) => ({ id: item.id, date: schedule.dates[i] }));
  return true;
}

/* ============================================================
   Etapa 3 · Nomes dos arquivos
   ============================================================ */
function loadNaming() {
  try {
    return normalizeSettings(JSON.parse(safeStorage('get', 'naming') || 'null'));
  } catch {
    return normalizeSettings(null);
  }
}
function saveNaming() {
  safeStorage('set', 'naming', JSON.stringify(state.naming));
}
state.naming = loadNaming();

let patternCaret = null;

(function buildTokenHelp() {
  const dl = $('#tokenHelp');
  for (const [key, text] of Object.entries(TOKENS)) {
    const dt = document.createElement('dt');
    dt.textContent = `{${key}}`;
    const dd = document.createElement('dd');
    dd.textContent = text;
    dl.append(dt, dd);
  }
})();

function syncNamesForm() {
  const n = state.naming;
  $('#pattern').value = n.pattern;
  $$('#presetChips .chip').forEach(chip => chip.setAttribute('aria-checked', String(chip.dataset.preset === n.preset)));
  $('#seqStart').value = String(n.seqStart);
  $('#seqDigits').value = String(n.seqDigits);
  $$('#extTabs button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.ext === n.extCase)));
  $('#jpegToJpg').checked = n.jpegToJpg;
  $$('input[name="folders"]').forEach(r => (r.checked = r.value === n.folders));
  $$('input[name="onConflict"]').forEach(r => (r.checked = r.value === n.onConflict));
  $('#numberingBlock').hidden = !n.pattern.includes('{n}');
}

function computePlan() {
  if (state.preview.length !== state.items.length) {
    const schedule = buildSchedule(state.items.length);
    if (schedule.error) {
      state.plan = [];
      return state.plan;
    }
    state.preview = state.items.map((item, i) => ({ id: item.id, date: schedule.dates[i] }));
  }
  state.plan = planNames(
    state.items.map((item, i) => ({
      fileName: item.file.name,
      relativePath: item.relativePath,
      date: state.preview[i].date,
      previous: stampToCompact(item.metadataDate)
    })),
    state.naming
  );
  return state.plan;
}

function refreshNamesStep() {
  syncNamesForm();
  refreshNamesPreview();
}

function refreshNamesPreview() {
  const box = $('#namesPreview');
  const input = $('#pattern');
  const errorEl = $('#patternError');
  const check = validatePattern(state.naming.pattern);
  errorEl.hidden = check.ok;
  errorEl.textContent = check.error;
  input.setAttribute('aria-invalid', String(!check.ok));
  box.replaceChildren();

  const title = document.createElement('div');
  title.className = 'plan-title';
  title.textContent = 'Prévia dos nomes';
  box.append(title);

  if (!check.ok) {
    const note = document.createElement('div');
    note.className = 'plan-note sum-warn';
    note.textContent = 'Corrija o padrão para ver a prévia.';
    box.append(note);
    return;
  }
  const plan = computePlan();
  if (!plan.length) {
    const note = document.createElement('div');
    note.className = 'plan-note';
    note.textContent = 'Defina as datas na etapa anterior para ver a prévia.';
    box.append(note);
    return;
  }
  const show = Math.min(4, plan.length);
  for (let i = 0; i < show; i++) {
    const row = document.createElement('div');
    row.className = 'plan-row';
    const from = document.createElement('span');
    from.className = 'from';
    from.textContent = state.items[i].relativePath || state.items[i].file.name;
    const to = document.createElement('span');
    to.className = 'to';
    to.textContent = '→ ' + [plan[i].folder, plan[i].name].filter(Boolean).join('/');
    row.append(from, to);
    box.append(row);
  }
  if (plan.length > show) {
    const more = document.createElement('div');
    more.className = 'plan-note';
    more.textContent = `… e mais ${plural(plan.length - show, 'foto', 'fotos')}. A lista completa aparece na revisão.`;
    box.append(more);
  }
  const repeated = plan.filter(p => p.renamed).length;
  if (repeated) {
    const note = document.createElement('div');
    note.className = 'plan-note';
    note.textContent = `${plural(repeated, 'nome repetido recebeu', 'nomes repetidos receberam')} um número (_2, _3…) para não coincidir.`;
    box.append(note);
  }
}

function namingChanged({ resync = false } = {}) {
  invalidateAfterNaming();
  if (resync) syncNamesForm();
  else $('#numberingBlock').hidden = !state.naming.pattern.includes('{n}');
  saveNaming();
  refreshNamesPreview();
}
function invalidateAfterNaming() {
  state.results = null;
  state.maxStep = Math.min(state.maxStep, 3);
  updateChrome();
}

$$('#presetChips .chip').forEach(chip => {
  chip.onclick = () => {
    const key = chip.dataset.preset;
    if (key === 'custom') {
      state.naming.preset = 'custom';
      syncNamesForm();
      $('#pattern').focus();
      return;
    }
    state.naming.pattern = PRESETS[key].pattern;
    state.naming.preset = key;
    namingChanged({ resync: true });
  };
});

const patternInput = $('#pattern');
const rememberCaret = () => (patternCaret = [patternInput.selectionStart, patternInput.selectionEnd]);
['keyup', 'click', 'select', 'blur'].forEach(ev => patternInput.addEventListener(ev, rememberCaret));
patternInput.addEventListener('input', () => {
  rememberCaret();
  state.naming.pattern = patternInput.value;
  state.naming.preset = detectPreset(patternInput.value);
  $$('#presetChips .chip').forEach(chip =>
    chip.setAttribute('aria-checked', String(chip.dataset.preset === state.naming.preset))
  );
  namingChanged();
});

// Inserir um campo no padrão sem abrir o teclado do celular.
$$('#tokenRow .token').forEach(button => {
  button.onclick = () => {
    const text = `{${button.dataset.token}}`;
    const value = patternInput.value;
    const [start, end] = patternCaret || [value.length, value.length];
    patternInput.value = value.slice(0, start) + text + value.slice(end);
    const caret = start + text.length;
    patternCaret = [caret, caret];
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));
  };
});

$('#seqStart').addEventListener('input', e => {
  const v = Math.trunc(Number(e.target.value));
  if (Number.isFinite(v) && v >= 0 && v <= 999999) state.naming.seqStart = v;
  namingChanged();
});
$('#seqDigits').addEventListener('change', e => {
  state.naming.seqDigits = Number(e.target.value);
  namingChanged();
});
$$('#extTabs button').forEach(b => {
  b.onclick = () => {
    state.naming.extCase = b.dataset.ext;
    namingChanged({ resync: true });
  };
});
$('#jpegToJpg').addEventListener('change', e => {
  state.naming.jpegToJpg = e.target.checked;
  namingChanged();
});
$$('input[name="folders"]').forEach(r =>
  r.addEventListener('change', () => {
    state.naming.folders = r.value;
    namingChanged();
  })
);
$$('input[name="onConflict"]').forEach(r =>
  r.addEventListener('change', () => {
    state.naming.onConflict = r.value;
    namingChanged();
  })
);

/* ============================================================
   Etapa 4 · Revisar (antes → depois)
   ============================================================ */
function renderReview() {
  if (state.preview.length !== state.items.length) computePreview();
  computePlan();
  const list = $('#reviewList');
  list.replaceChildren();
  const first = state.preview[0]?.date;
  const last = state.preview[state.preview.length - 1]?.date;
  $('#reviewSummary').textContent = `${plural(state.items.length, 'foto', 'fotos')} · de ${formatDate(first, state.showSeconds)} a ${formatDate(last, state.showSeconds)}`;

  const slow = state.items.filter(x => !isJpeg(x)).length;
  const notice = $('#reviewNotice');
  notice.hidden = !slow;
  if (slow) {
    notice.textContent = `${plural(slow, 'arquivo não é', 'arquivos não são')} JPEG e usa${slow === 1 ? '' : 'm'} um motor mais lento (a primeira gravação pode levar alguns minutos).`;
  }

  state.items.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = 'review-item';

    const thumb = document.createElement('div');
    thumb.className = 'review-thumb';
    if (item.thumb) {
      const img = document.createElement('img');
      img.src = item.thumb;
      img.alt = '';
      thumb.append(img);
    }

    const info = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'review-name';
    name.textContent = `${i + 1}. ${item.file.name}`;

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
    fresh.textContent = formatDate(state.preview[i].date, state.showSeconds);
    dates.append(old, arrow, fresh);

    info.append(name, dates);
    const planned = state.plan[i];
    if (planned) {
      const newName = document.createElement('div');
      newName.className = 'review-newname';
      const arrow2 = document.createElement('span');
      arrow2.className = 'arrow';
      arrow2.textContent = '→';
      newName.append(arrow2, document.createTextNode([planned.folder, planned.name].filter(Boolean).join('/')));
      info.append(newName);
    }
    li.append(thumb, info);
    list.append(li);
  });
}

/* ============================================================
   Etapa 5 · Salvar
   ============================================================ */
$$('input[name="mode"]').forEach(radio =>
  radio.addEventListener('change', () => {
    state.mode = $('input[name="mode"]:checked').value;
    refreshSaveStep();
    updateChrome();
  })
);

function refreshSaveStep() {
  // Só oferecemos substituição quando TODOS os itens vieram de handles reais
  // de arquivos com suporte à escrita. File objects do seletor HTML não bastam.
  const canReplace = state.items.length > 0 && state.items.every(item =>
    item.handle && item.handle.kind === 'file' &&
    typeof item.handle.getFile === 'function' &&
    typeof item.handle.createWritable === 'function'
  );
  const replaceOption = $('#replaceOption');
  const replaceInput = $('input', replaceOption);
  replaceInput.disabled = !canReplace;
  replaceOption.classList.toggle('disabled', !canReplace);
  $('#replaceHint').textContent = canReplace
    ? 'Grava as novas datas diretamente nos arquivos e mantém os nomes. Cada original é restaurado se algo falhar.'
    : 'Indisponível para esta seleção. Para substituir com segurança, importe as fotos por “Escolher pasta” ou por um seletor que forneça acesso gravável aos arquivos. No Android, o seletor comum de fotos não fornece esse acesso.';
  if (!canReplace && state.mode === 'replace') {
    state.mode = 'copy';
    $('input[name="mode"][value="copy"]').checked = true;
  }
  $('#copyDestination').hidden = state.mode !== 'copy';
  if (!('showDirectoryPicker' in window)) {
    $('#destinationLabel').textContent =
      'Este navegador não permite escolher uma pasta. As cópias serão baixadas pelo navegador, uma a uma.';
    $('#chooseDestinationBtn').hidden = true;
  }
  updateChrome();
}

$('#chooseDestinationBtn').onclick = async () => {
  try {
    // O seletor precisa ser chamado diretamente durante o toque do usuário.
    const selected = await window.showDirectoryPicker({ id: 'photo-organizer-output', mode: 'readwrite' });
    const permission = await selected.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') throw new Error('Permissão de gravação não concedida para a pasta escolhida.');
    destinationHandle = selected;
    $('#destinationLabel').textContent = `Pasta escolhida: ${selected.name}. As cópias são gravadas nela, sem sobrescrever arquivos existentes.`;
    $('#chooseDestinationBtn').textContent = 'Trocar pasta';
    toast(`Destino pronto: ${selected.name}`, 'ok');
  } catch (err) {
    if (err.name !== 'AbortError') toast(`Não foi possível escolher a pasta: ${err.message}`, 'error');
  }
};

function showSaveForm() {
  $('#saveForm').hidden = false;
  $('#resultCard').hidden = true;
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

async function directoryForFolder(folder) {
  let directory = destinationHandle;
  for (const part of String(folder || '').split('/').filter(Boolean)) {
    directory = await directory.getDirectoryHandle(part, { create: true });
  }
  return directory;
}

async function fileExists(directory, name) {
  try {
    await directory.getFileHandle(name, { create: false });
    return true;
  } catch (err) {
    if (err?.name === 'NotFoundError') return false;
    throw err;
  }
}

class SkipError extends Error {}

const confirmsDate = (checked, date) => normalizeStamp(checked).startsWith(toExifStamp(date));

// File objects obtidos de FileSystemFileHandle podem ficar obsoletos quando o
// navegador revoga/atualiza a referência durante um lote. Reobtemos o arquivo
// imediatamente antes de ler seus bytes e confirmamos que ele não foi trocado.
async function getCurrentSourceFile(item) {
  if (!item.handle || typeof item.handle.getFile !== 'function') return item.file;

  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const current = await item.handle.getFile();
      if (current.size !== item.file.size || current.lastModified !== item.file.lastModified) {
        throw new Error(`O arquivo “${item.file.name}” foi alterado desde a importação. Importe a pasta novamente antes de continuar.`);
      }
      // Força uma leitura pequena agora, para detectar referências sem acesso
      // antes de iniciar o processamento pesado/geração do ZIP.
      await current.slice(0, 1).arrayBuffer();
      item.file = current;
      return current;
    } catch (err) {
      lastError = err;
      if (err.message?.includes('foi alterado desde a importação')) throw err;
    }
  }

  throw new Error(`Não foi possível ler “${item.file.name}”. O navegador pode ter perdido o acesso ao arquivo de origem. Selecione novamente a pasta e tente outra vez. Detalhes: ${lastError?.message || 'acesso indisponível'}`);
}

async function saveCopyToDirectory(item, date, onStage, planned) {
  const permission = await destinationHandle.queryPermission({ mode: 'readwrite' });
  if (permission !== 'granted') {
    const requested = await destinationHandle.requestPermission({ mode: 'readwrite' });
    if (requested !== 'granted') throw new Error('Permissão de gravação revogada ou negada.');
  }
  const directory = await directoryForFolder(planned.folder);
  const relativeFolder = planned.folder;
  let name = planned.name;
  if (state.naming.onConflict === 'skip') {
    // Verifica antes de processar, para não gastar tempo numa foto que será pulada.
    if (await fileExists(directory, name)) {
      throw new SkipError([relativeFolder, name].filter(Boolean).join('/'));
    }
  } else {
    name = await unusedNameInDirectory(directory, name);
  }
  const sourceFile = await getCurrentSourceFile(item);
  const result = await writePhotoDate(sourceFile, date, onStage);
  onStage('save');
  let created = false;
  let writable = null;
  try {
    const handle = await directory.getFileHandle(name, { create: true });
    created = true;
    writable = await handle.createWritable({ keepExistingData: false });
    await writable.write(result.file);
    await writable.close();
    writable = null;
    let saved = null;
    let check = null;
    let readError = null;
    onStage('check');
    // Alguns navegadores devolvem uma referência File que fica inválida logo
    // após a gravação. Reobtemos o arquivo uma vez antes de declarar falha.
    for (let attempt = 0; attempt < 2; attempt++) {
      saved = await handle.getFile();
      if (saved.size !== result.file.size) {
        throw new Error('O tamanho da cópia gravada não corresponde ao arquivo processado.');
      }
      try {
        await saved.slice(0, 1).arrayBuffer();
        check = await readPhotoMetadata(saved);
        readError = null;
        break;
      } catch (err) {
        readError = err;
      }
    }
    if (readError) {
      throw new Error(`A cópia foi gravada, mas o navegador não conseguiu relê-la para validar os metadados. Tente novamente ou escolha outra pasta de destino. Detalhes: ${readError.message}`);
    }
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
    if (created) {
      try {
        await directory.removeEntry(name);
      } catch (cleanupErr) {
        throw new Error(`${err.message} Além disso, não foi possível remover a cópia incompleta (${name}): ${cleanupErr.message}`);
      }
    }
    throw err;
  }
}

async function downloadCopy(item, date, onStage, planned) {
  const sourceFile = await getCurrentSourceFile(item);
  const result = await writePhotoDate(sourceFile, date, onStage);
  onStage('save');
  return { file: result.file, savedAs: [planned.folder, planned.name].filter(Boolean).join('/'), confirmed: result.date };
}


async function downloadZip(entries) {
  const zip = await createZipBlob(entries);
  const url = URL.createObjectURL(zip);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fotos_datadas_${timestampForFile()}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return a.download;
}

async function exportCopies(results) {
  const total = state.items.length;
  const useDirectory = Boolean(destinationHandle);
  const zipEntries = [];
  const stages = useDirectory
    ? { write: [0, 'gravando a data'], verify: [0.4, 'verificando'], save: [0.65, 'salvando na pasta'], check: [0.85, 'conferindo a cópia'] }
    : { write: [0, 'gravando a data'], verify: [0.5, 'verificando'], save: [0.9, 'preparando para o ZIP'] };

  for (let i = 0; i < total; i++) {
    const item = state.items[i];
    const date = state.preview[i].date;
    const onStage = stage => {
      const [fraction, text] = stages[stage] || [0, stage];
      saveProgress.set((i + fraction) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — ${text}`);
    };
    onStage('write');
    const row = { name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true) };
    try {
      const planned = state.plan[i];
      if (useDirectory) {
        const out = await saveCopyToDirectory(item, date, onStage, planned);
        results.push({ ...row, ok: true, savedAs: out.savedAs, confirmed: formatExifDate(out.confirmed, true) || row.newDate, error: '' });
      } else {
        const out = await downloadCopy(item, date, onStage, planned);
        zipEntries.push({ path: out.savedAs, file: out.file });
        results.push({ ...row, ok: true, savedAs: out.savedAs, confirmed: formatExifDate(out.confirmed, true) || row.newDate, error: '' });
      }
    } catch (err) {
      if (err instanceof SkipError) {
        results.push({ ...row, ok: true, skipped: true, savedAs: err.message, confirmed: '', error: '' });
      } else {
        results.push({ ...row, ok: false, savedAs: '', confirmed: '', error: err.message });
      }
    }
    saveProgress.set((i + 1) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — concluída`);
  }

  if (!useDirectory && zipEntries.length) {
    saveProgress.set(0.99, `Compactando ${zipEntries.length} arquivo(s) em ZIP…`);
    const archiveName = await downloadZip(zipEntries);
    for (const result of results) {
      if (result.ok && !result.skipped) result.savedAs = `${archiveName} → ${result.savedAs}`;
    }
  }
}

async function digestBlob(blob) {
  const bytes = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
}

async function restorePersistentBackup(record, requestPermission = false) {
  const handle = record.handle;
  // No botão de recuperação, solicitar a permissão é a primeira operação assíncrona
  // para preservar a ativação do gesto do usuário exigida pelo navegador.
  const permission = requestPermission
    ? await handle.requestPermission({ mode: 'readwrite' })
    : await handle.queryPermission({ mode: 'readwrite' });
  if (permission !== 'granted') return false;

  const writable = await handle.createWritable();
  try {
    await writable.write(record.blob);
    await writable.close();
  } catch (err) {
    try { await writable.abort(); } catch {}
    throw err;
  }
  const restored = await handle.getFile();
  if (restored.size !== record.size || await digestBlob(restored) !== record.sha256) {
    throw new Error(`A restauração de ${record.name} não passou na conferência de integridade.`);
  }
  await deleteBackup(record.id);
  return true;
}

function showRecoveryPanel(records) {
  let panel = document.querySelector('#recoveryPanel');
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'recoveryPanel';
    panel.className = 'recovery-panel';
    panel.setAttribute('role', 'alert');
    document.body.prepend(panel);
  }
  panel.replaceChildren();
  const title = document.createElement('strong');
  title.textContent = 'Há originais aguardando recuperação';
  const detail = document.createElement('p');
  detail.textContent = `${records.length} backup(s) de segurança foram preservados. Conceda acesso à pasta original para restaurá-los.`;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Restaurar originais';
  button.onclick = async () => {
    button.disabled = true;
    let restored = 0;
    const errors = [];
    for (const record of records) {
      try {
        if (await restorePersistentBackup(record, true)) restored++;
        else errors.push(`${record.name}: permissão não concedida`);
      } catch (err) { errors.push(`${record.name}: ${err.message}`); }
    }
    if (errors.length) {
      detail.textContent = `Restaurados: ${restored}. Pendentes: ${errors.join(' · ')}`;
      button.disabled = false;
    } else {
      panel.remove();
      toast(`${restored} original(is) restaurado(s) com integridade confirmada.`, 'ok', 8000);
    }
  };
  panel.append(title, detail, button);
}

async function initializeRecovery() {
  try {
    const records = await listBackups();
    const pending = [];
    for (const record of records) {
      if (record.status === 'committed') {
        await deleteBackup(record.id);
        continue;
      }
      try {
        if (await restorePersistentBackup(record, false)) {
          toast(`O original “${record.name}” foi recuperado após uma interrupção.`, 'ok', 8000);
          continue;
        }
      } catch (err) {
        console.error('Falha na recuperação automática:', err);
      }
      pending.push(record);
    }
    if (pending.length) showRecoveryPanel(pending);
  } catch (err) {
    console.error('Não foi possível verificar backups de recuperação:', err);
    toast(`Atenção: não foi possível verificar backups pendentes: ${err.message}`, 'error', 9000);
  }
}

async function exportReplace(results) {
  const total = state.items.length;
  for (let i = 0; i < total; i++) {
    const item = state.items[i];
    const date = state.preview[i].date;
    const row = { name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true) };
    let backupRecord = null;
    try {
      if (
        item.handle.queryPermission &&
        (await item.handle.queryPermission({ mode: 'readwrite' })) !== 'granted'
      ) {
        const permission = await item.handle.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') throw new Error('Permissão de escrita não concedida.');
      }

      // Atualiza a referência do arquivo após confirmar a permissão de acesso.
      // O backup e o processamento usam exatamente os mesmos bytes recém-lidos.
      const sourceFile = await getCurrentSourceFile(item);

      // O backup persistente é gravado e confirmado antes de tocar no original.
      const sha256 = await digestBlob(sourceFile);
      backupRecord = {
        id: crypto.randomUUID(),
        handle: item.handle,
        blob: sourceFile,
        name: sourceFile.name,
        size: sourceFile.size,
        sha256
      };
      await savePendingBackup(backupRecord);

      const result = await writePhotoDate(sourceFile, date, stage =>
        saveProgress.set(
          (i + (stage === 'write' ? 0 : 0.5)) / total,
          `Foto ${i + 1} de ${total} · ${item.file.name} — ${stage === 'write' ? 'gravando a data' : 'verificando'}`
        )
      );
      const writable = await item.handle.createWritable();
      try {
        await writable.write(result.file);
        await writable.close();
      } catch (err) {
        try { await writable.abort(); } catch {}
        throw err;
      }
      const reread = await item.handle.getFile();
      const check = await readPhotoMetadata(reread);
      if (!confirmsDate(check.date, date)) {
        throw new Error('A verificação após substituição não confirmou a data.');
      }

      // Marca como concluído antes de excluir: se a aba fechar neste intervalo,
      // a inicialização remove o backup sem reverter uma gravação já validada.
      await markBackupCommitted(backupRecord.id);
      try { await deleteBackup(backupRecord.id); } catch (cleanupErr) {
        console.warn('Backup concluído aguardando limpeza:', cleanupErr);
      }
      item.file = reread;
      item.metadataDate = check.date;
      results.push({ ...row, ok: true, savedAs: item.file.name, confirmed: formatExifDate(check.date, true) || row.newDate, error: '' });
    } catch (err) {
      let message = `${err.message} (original restaurado)`;
      if (backupRecord) {
        try {
          const restored = await restorePersistentBackup(backupRecord, false);
          if (!restored) {
            message = `${err.message} (backup persistente preservado; conceda acesso para restaurar o original)`;
          }
        } catch (rollbackErr) {
          message = `FALHA CRÍTICA: ${err.message}; a restauração também falhou: ${rollbackErr.message}. O backup permanece armazenado para recuperação.`;
        }
      }
      results.push({ ...row, ok: false, savedAs: '', confirmed: '', error: message });
    }
    saveProgress.set((i + 1) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — concluída`);
  }
}

async function startExport() {
  if (state.exporting) return;
  if (state.preview.length !== state.items.length && !computePreview()) return;
  const check = validatePattern(state.naming.pattern);
  if (!check.ok) {
    toast(check.error, 'error');
    return;
  }
  computePlan();

  if (state.mode === 'replace') {
    const ok = await confirmDialog({
      title: `Substituir ${plural(state.items.length, 'original', 'originais')}?`,
      text: 'Antes de alterar cada original, o aplicativo cria um backup persistente no armazenamento do navegador. Se a operação falhar, tentará restaurá-lo; se o navegador fechar inesperadamente, a recuperação será oferecida na próxima abertura.',
      okLabel: 'Substituir originais'
    });
    if (!ok) return;
  } else if (destinationHandle) {
    const permission = await destinationHandle.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      toast('A pasta não concedeu permissão de gravação.', 'error');
      return;
    }
  }

  state.exporting = true;
  $('#saveForm').hidden = true;
  $('#resultCard').hidden = true;
  saveProgress.set(0, 'Iniciando…');
  updateChrome();
  window.scrollTo({ top: 0, behavior: 'auto' });

  const results = [];
  try {
    if (state.mode === 'replace') await exportReplace(results);
    else await exportCopies(results);
  } catch (err) {
    toast(`Erro inesperado: ${err.message}`, 'error', 7000);
  } finally {
    state.exporting = false;
  }
  state.results = { list: results, mode: state.mode, destination: destinationHandle?.name || null };
  saveProgress.hide();
  renderResult();
  updateChrome();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ---- Resultado ---- */
function renderResult() {
  const { list, mode, destination } = state.results;
  const okList = list.filter(r => r.ok && !r.skipped);
  const skipList = list.filter(r => r.skipped);
  const failList = list.filter(r => !r.ok);
  const card = $('#resultCard');
  card.replaceChildren();
  card.hidden = false;

  const nothingNew = okList.length === 0 && skipList.length > 0 && failList.length === 0;
  const kind = nothingNew ? 'warn' : failList.length === 0 && !(skipList.length && !okList.length) ? 'ok' : okList.length ? 'warn' : 'bad';
  const icon = document.createElement('div');
  icon.className = `result-icon ${kind}`;
  icon.textContent = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : '✕';

  const title = document.createElement('h3');
  title.textContent =
    kind === 'ok'
      ? mode === 'copy' ? 'Tudo certo!' : 'Originais atualizados!'
      : nothingNew
        ? 'Nenhuma foto nova'
        : kind === 'warn'
          ? 'Concluído com avisos'
          : 'Nenhuma foto foi salva';

  const where = document.createElement('p');
  where.className = 'where muted';
  if (mode === 'replace') where.textContent = 'As datas foram gravadas diretamente nos arquivos originais.';
  else if (destination) where.textContent = `As cópias estão na pasta “${destination}”.`;
  else where.textContent = 'As cópias foram reunidas em um arquivo ZIP nos downloads do navegador.';

  const stats = document.createElement('div');
  stats.className = 'stats';
  const s1 = document.createElement('span');
  s1.className = 'stat ok';
  s1.textContent =
    mode === 'copy'
      ? plural(okList.length, 'foto salva', 'fotos salvas')
      : plural(okList.length, 'foto atualizada', 'fotos atualizadas');
  stats.append(s1);
  if (skipList.length) {
    const sk = document.createElement('span');
    sk.className = 'stat skip';
    sk.textContent = plural(skipList.length, 'ignorada', 'ignoradas');
    stats.append(sk);
  }
  if (failList.length) {
    const s2 = document.createElement('span');
    s2.className = 'stat bad';
    s2.textContent = plural(failList.length, 'erro', 'erros');
    stats.append(s2);
  }

  const csvBtn = document.createElement('button');
  csvBtn.type = 'button';
  csvBtn.className = 'btn secondary';
  csvBtn.textContent = 'Baixar relatório (CSV)';
  csvBtn.onclick = downloadReport;

  card.append(icon, title, where, stats, csvBtn);

  if (failList.length) {
    const h = document.createElement('h4');
    h.textContent = 'Fotos com problema';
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

  if (skipList.length) {
    const h = document.createElement('h4');
    h.textContent = 'Fotos ignoradas (o arquivo já existia)';
    const ul = document.createElement('ul');
    ul.className = 'result-list';
    for (const r of skipList) {
      const li = document.createElement('li');
      li.innerHTML = '<div class="r-name"></div><div class="r-sub"></div>';
      $('.r-name', li).textContent = r.savedAs;
      $('.r-sub', li).textContent = `Origem: ${r.name}`;
      ul.append(li);
    }
    card.append(h, ul);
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

function downloadReport() {
  const { list, mode } = state.results;
  const headers = ['Arquivo original', 'Arquivo salvo', 'Data anterior', 'Nova data', 'Data confirmada', 'Situação', 'Observação'];
  const rows = list.map(r => [
    r.name,
    r.savedAs,
    r.oldDate || 'sem data',
    r.newDate,
    r.confirmed,
    r.skipped ? 'Ignorada (já existia)' : r.ok ? (mode === 'copy' ? 'Cópia salva' : 'Original atualizado') : 'Erro',
    r.ok ? '' : friendlyError(r.error).text + ' | ' + r.error
  ]);
  const blob = new Blob([toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `relatorio_organizador_${timestampForFile()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

function resetSession() {
  state.items.forEach(releaseItem);
  state.items = [];
  state.preview = [];
  state.results = null;
  state.maxStep = 1;
  state.exporting = false;
  $('#sort').value = 'manual';
  showSaveForm();
  renderGallery();
  goTo(1);
  toast('Nova sessão iniciada.');
}

/* ============================================================
   Início
   ============================================================ */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}service-worker.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => {});
  });
}

renderGallery();
goTo(1, { scroll: false });
initializeRecovery();
window.__appReady = true;
