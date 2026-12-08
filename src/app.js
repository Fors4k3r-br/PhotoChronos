import { readPhotoMetadata, writePhotoDate, setEngineListener } from './metadata/engine.js';
import { enableReorder } from './reorder.js';
import {
  pad, plural, formatDate, formatExifDate, formatDuration, outputName, friendlyError, toCsv, timestampForFile,
  toExifStamp, normalizeStamp, distributeDates, formatStep
} from './utils.js';

const APP_VERSION = 'v0.6.5';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const allowed = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'tif', 'tiff', 'webp']);
const ext = n => (n.split('.').pop() || '').toLowerCase();
const isJpeg = item => item.format === 'jpg' || item.format === 'jpeg';

const INFO_MESSAGES = {
  pickFiles: {
    title: 'Escolher fotos',
    body: 'Seleciona arquivos individuais no aparelho. Útil para criar cópias ou baixar fotos ajustadas; para substituir originais em pasta com acesso de gravação, prefira Escolher pasta.'
  },
  pickGallery: {
    title: 'Escolher da galeria',
    body: 'Abre a seleção de imagens da galeria do dispositivo para importar fotos rapidamente.'
  },
  pickFolder: {
    title: 'Escolher pasta',
    body: 'Importa todas as fotos compatíveis de uma pasta (e subpastas). Quando o navegador oferece acesso de gravação à pasta, habilita também a substituição dos arquivos originais.'
  },
  groupPhotos: {
    title: 'Agrupar fotos selecionadas',
    body: 'Cria um grupo independente com as fotos selecionadas. Cada grupo pode ter seu próprio intervalo de data/hora, ser configurado ou desfeito, e ter fotos removidas individualmente retornando à lista normal na ordem original.'
  },
  removePhotos: {
    title: 'Remover da lista',
    body: 'Remove apenas desta sessão as fotos selecionadas. Os arquivos originais no aparelho ou na pasta não são apagados.'
  },
  replaceAndFolder: {
    title: 'Pasta de destino e substituir originais',
    body: 'Para substituir originais ou gravar cópias diretamente numa pasta, importe as fotos usando Escolher pasta e conceda permissão de gravação quando o navegador solicitar. Se não houver permissão de pasta, as cópias serão baixadas pelo navegador.'
  }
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
  groups: [], // { id, name, mode: 'interval'|'window', startDate, startTime, intervalMin, endDate, endTime, memberIds: [] }
  preview: [],
  dateMode: 'interval', // 'interval' (intervalo fixo) ou 'window' (início e fim)
  intervalChoice: '5', // minutos ou 'custom'
  showSeconds: false,
  loading: false,
  exporting: false,
  mode: 'copy',
  results: null
};

let destinationHandle = null;
let editingGroupId = null;
let modalGroupMode = 'interval';

/* ============================================================
   Tema, avisos, botões (i) e diálogos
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
  $('meta[name="theme-color"]').content = theme === 'dark' ? '#0d1420' : '#172033';
}
applyTheme(safeStorage('get', 'theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('#themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  safeStorage('set', 'theme', next);
};
$('#appVersion').textContent = APP_VERSION;

// Botões "i" de informação com caixa fechável
function openInfoPopover(key) {
  const info = INFO_MESSAGES[key];
  if (!info) return;
  const pop = $('#infoPopover');
  $('#infoPopoverTitle').textContent = info.title;
  $('#infoPopoverBody').textContent = info.body;
  pop.hidden = false;
}

$('#infoPopoverClose').onclick = () => {
  $('#infoPopover').hidden = true;
};

$$('.info-btn').forEach(btn => {
  btn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    openInfoPopover(btn.dataset.infoKey);
  });
});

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
  const api = {
    base: '',
    suffix: '',
    visible: () => !root.hidden,
    set(fraction, text) {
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
      setTimeout(() => {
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
const STEP_COUNT = 4;

function goTo(step, { scroll = true } = {}) {
  state.step = step;
  state.maxStep = Math.max(state.maxStep, step);
  $$('.step').forEach(section => {
    section.hidden = Number(section.id.replace('step', '')) !== step;
  });
  if (step === 2) refreshTimeline();
  if (step === 3) renderReview();
  if (step === 4) refreshSaveStep();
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
    button.disabled = Boolean(state.exporting || n > state.maxStep || (state.results && n < 4));
    if (n === state.step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });

  const back = $('#backBtn');
  const next = $('#nextBtn');
  back.hidden = state.step === 1;
  back.disabled = false;
  next.disabled = false;
  back.textContent = 'Voltar';

  $('#t4').textContent = state.results ? 'Resultado' : state.exporting ? 'Salvando as fotos' : 'Como deseja salvar?';
  const count = state.items.length;
  switch (state.step) {
    case 1:
      next.textContent = count ? `Continuar · ${plural(count, 'foto', 'fotos')}` : 'Continuar';
      next.disabled = !count || state.loading;
      break;
    case 2:
      next.textContent = 'Revisar';
      break;
    case 3:
      next.textContent = 'Continuar';
      break;
    case 4:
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
  if (state.step === 4 && state.results) {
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
      if (state.loading) return toast('Aguarde o carregamento das fotos terminar.');
      if (!state.items.length) return toast('Adicione ao menos uma foto.', 'error');
      goTo(2);
      break;
    case 2:
      if (!computePreview()) return;
      goTo(3);
      break;
    case 3:
      goTo(4);
      break;
    case 4:
      if (state.results) resetSession();
      else await startExport();
      break;
  }
};

/* ============================================================
   Extração de data de apoio pelo nome do arquivo (quando sem EXIF)
   ============================================================ */
function extractDateFromFilename(filename) {
  if (!filename) return null;
  // Padrão YYYYMMDD_HHMMSS ou YYYYMMDD-HHMMSS (ex.: 20261206_212825.jpg, IMG_20261018_172323_HDR.jpg)
  let m = filename.match(/(?:^|[^0-9])(20\d{2}|19\d{2})([01]\d)([0-3]\d)[_-]([0-2]\d)([0-5]\d)([0-5]\d)(?:[^0-9]|$)/);
  if (m) {
    const [, y, mo, d, h, mi, s] = m;
    const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    if (!Number.isNaN(dt.getTime()) && dt.getMonth() === Number(mo) - 1 && dt.getDate() === Number(d)) {
      return `${y}:${mo}:${d} ${h}:${mi}:${s}`;
    }
  }
  // Padrão WhatsApp / data YYYY-MM-DD ou YYYYMMDD (ex.: IMG-20261206-WA0012.jpeg)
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
   Etapa 1 · Importar, agrupar e organizar fotos
   ============================================================ */
function invalidatePreview() {
  state.preview = [];
  state.results = null;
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

async function makeThumb(file) {
  if (!window.createImageBitmap) return null;
  try {
    const bitmap = await createImageBitmap(file, { resizeWidth: 420, resizeQuality: 'medium' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    canvas.width = canvas.height = 0;
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  }
}

function setThumb(item) {
  const card = $(`.photo[data-id="${item.id}"]`);
  if (card) {
    const box = $('.thumb', card);
    box.classList.remove('loading');
    if (item.thumb) {
      let img = $('img', box);
      if (!img) {
        img = document.createElement('img');
        img.alt = item.file.name;
        img.decoding = 'async';
        box.append(img);
      }
      img.src = item.thumb;
      $('.no-preview', box)?.remove();
    } else if (!$('.no-preview', box)) {
      const none = document.createElement('div');
      none.className = 'no-preview';
      none.textContent = 'Sem prévia';
      box.append(none);
    }
  }

  const gThumb = $(`.group-item-thumb[data-item-id="${item.id}"]`);
  if (gThumb && item.thumb && !$('img', gThumb)) {
    const img = document.createElement('img');
    img.src = item.thumb;
    img.alt = item.file.name;
    img.decoding = 'async';
    gThumb.replaceChildren(img);
  }
}

function dateLine(item) {
  const formatted = formatExifDate(item.metadataDate);
  if (formatted) {
    return { text: item.dateFromName ? `${formatted} (nome)` : formatted, missing: false };
  }
  return { text: item.metadataError ? 'Data não lida' : 'Sem data na foto', missing: true };
}

function formatGroupScheduleSummary(group, memberCount) {
  const startDt = parsePartsDateTime(group.startDate, group.startTime);
  const startLabel = startDt ? formatDate(startDt, true) : `${group.startDate} ${group.startTime}`;
  if (group.mode === 'window') {
    const endDt = parsePartsDateTime(group.endDate, group.endTime);
    const endLabel = endDt ? formatDate(endDt, true) : `${group.endDate} ${group.endTime}`;
    return `Janela: ${startLabel} até ${endLabel} (${memberCount} ${plural(memberCount, 'foto', 'fotos')})`;
  }
  const stepText = group.intervalMin > 0 ? `${group.intervalMin} min entre fotos` : 'mesmo horário';
  return `Início: ${startLabel} · ${stepText}`;
}

function renderGroups() {
  const container = $('#groupsContainer');
  container.replaceChildren();
  if (!state.groups.length) return;

  const byId = new Map(state.items.map(x => [x.id, x]));

  state.groups.forEach((group, idx) => {
    const members = group.memberIds.map(id => byId.get(id)).filter(Boolean);
    const card = document.createElement('section');
    card.className = 'group-card';
    card.dataset.groupId = group.id;

    const header = document.createElement('div');
    header.className = 'group-header';

    const titleBox = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'group-title';
    title.textContent = group.name || `Grupo ${idx + 1}`;
    const sched = document.createElement('p');
    sched.className = 'group-schedule';
    sched.textContent = formatGroupScheduleSummary(group, members.length);
    titleBox.append(title, sched);

    const actions = document.createElement('div');
    actions.className = 'group-actions';

    const cfgBtn = document.createElement('button');
    cfgBtn.type = 'button';
    cfgBtn.className = 'group-icon-btn';
    cfgBtn.title = 'Configurar intervalo de data e hora do grupo';
    cfgBtn.setAttribute('aria-label', `Configurar ${title.textContent}`);
    cfgBtn.textContent = '⚙';
    cfgBtn.onclick = () => openGroupConfig(group.id);

    const ungroupBtn = document.createElement('button');
    ungroupBtn.type = 'button';
    ungroupBtn.className = 'group-icon-btn ungroup';
    ungroupBtn.title = 'Desfazer agrupamento';
    ungroupBtn.setAttribute('aria-label', `Desfazer agrupamento ${title.textContent}`);
    ungroupBtn.textContent = '↩';
    ungroupBtn.onclick = () => ungroupGroup(group.id);

    actions.append(cfgBtn, ungroupBtn);
    header.append(titleBox, actions);

    const list = document.createElement('div');
    list.className = 'group-items';

    members.forEach((item, mIdx) => {
      const row = document.createElement('div');
      row.className = 'group-item-row';

      const thumbBox = document.createElement('div');
      thumbBox.className = 'group-item-thumb';
      thumbBox.dataset.itemId = item.id;
      if (item.thumb) {
        const img = document.createElement('img');
        img.src = item.thumb;
        img.alt = item.file.name;
        img.decoding = 'async';
        thumbBox.append(img);
      }

      const info = document.createElement('div');
      info.className = 'group-item-info';
      const name = document.createElement('div');
      name.className = 'group-item-name';
      name.textContent = `${mIdx + 1}. ${item.relativePath || item.file.name}`;
      const sub = document.createElement('div');
      sub.className = 'group-item-sub';
      sub.textContent = dateLine(item).text;
      info.append(name, sub);

      const remBtn = document.createElement('button');
      remBtn.type = 'button';
      remBtn.className = 'group-remove-item';
      remBtn.title = 'Tirar foto do grupo (volta para a lista normal na ordem original)';
      remBtn.setAttribute('aria-label', `Remover ${item.file.name} do grupo`);
      remBtn.textContent = '✕';
      remBtn.onclick = () => removeItemFromGroup(group.id, item.id);

      row.append(thumbBox, info, remBtn);
      list.append(row);
    });

    card.append(header, list);
    container.append(card);
  });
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

  renderGroups();

  const ungrouped = getUngroupedItems();
  const gallery = $('#gallery');
  gallery.classList.toggle('selecting', selecting);
  gallery.replaceChildren();

  ungrouped.forEach((item, index) => {
    const card = document.createElement('article');
    card.className = 'photo' + (item.selected ? ' selected' : '');
    card.dataset.id = item.id;

    const thumb = document.createElement('div');
    thumb.className = 'thumb' + (item.thumb || item.thumbDone ? '' : ' loading');
    if (item.thumb) {
      const img = document.createElement('img');
      img.src = item.thumb;
      img.alt = item.file.name;
      img.decoding = 'async';
      thumb.append(img);
    } else if (item.thumbDone) {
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

// Agrupar selecionadas
$('#selGroupBtn').onclick = () => {
  const chosen = state.items.filter(x => x.selected);
  if (chosen.length < 2) {
    toast('Selecione pelo menos 2 fotos para criar um grupo.', 'error');
    return;
  }
  const defaults = defaultDateParts();
  const groupNumber = state.groups.length + 1;
  const newGroup = {
    id: crypto.randomUUID(),
    name: `Grupo ${groupNumber}`,
    mode: state.dateMode,
    startDate: $('#startDate').value || defaults.date,
    startTime: $('#startTime').value || defaults.time,
    intervalMin: Math.max(0, selectedInterval() || 5),
    endDate: $('#endDate').value || defaults.date,
    endTime: $('#endTime').value || '13:00:00',
    memberIds: chosen.map(item => item.id)
  };
  state.groups.push(newGroup);
  state.items.forEach(item => (item.selected = false));
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`${newGroup.name} criado com ${plural(chosen.length, 'foto', 'fotos')}.`, 'ok');
};

function ungroupGroup(groupId) {
  const idx = state.groups.findIndex(g => g.id === groupId);
  if (idx < 0) return;
  const group = state.groups[idx];
  state.groups.splice(idx, 1);
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast(`Agrupamento "${group.name}" desfeito. As fotos voltaram para a lista normal.`);
}

function removeItemFromGroup(groupId, itemId) {
  const group = findGroupById(groupId);
  if (!group) return;
  group.memberIds = group.memberIds.filter(id => id !== itemId);
  if (group.memberIds.length === 0) {
    state.groups = state.groups.filter(g => g.id !== groupId);
  }
  // Como state.items mantém a ordem original das fotos, ao sair do grupo
  // a foto volta automaticamente para a galeria principal na sua ordem original.
  invalidatePreview();
  renderGallery();
  updateChrome();
  toast('Foto devolvida para a lista normal na ordem original.');
}

// Modal de configuração individual de cada grupo
function syncGroupConfigModalMode() {
  $$('#groupModeTabs button').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.gmode === modalGroupMode));
  });
  const isWin = modalGroupMode === 'window';
  $('#groupIntervalField').hidden = isWin;
  $('#groupWindowFields').hidden = !isWin;
}

$$('#groupModeTabs button').forEach(btn => {
  btn.onclick = () => {
    modalGroupMode = btn.dataset.gmode;
    syncGroupConfigModalMode();
  };
});

function openGroupConfig(groupId) {
  const group = findGroupById(groupId);
  if (!group) return;
  editingGroupId = groupId;
  modalGroupMode = group.mode || 'interval';
  $('#groupConfigTitle').textContent = `Configurar ${group.name}`;
  $('#groupNameInput').value = group.name;
  $('#groupStartDate').value = group.startDate;
  $('#groupStartTime').value = group.startTime;
  $('#groupIntervalMin').value = String(group.intervalMin ?? 5);
  $('#groupEndDate').value = group.endDate || group.startDate;
  $('#groupEndTime').value = group.endTime || '13:00:00';
  syncGroupConfigModalMode();
  $('#groupConfigDialog').showModal();
}

$('#groupConfigCancel').onclick = () => {
  editingGroupId = null;
  $('#groupConfigDialog').close();
};

$('#groupConfigForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!editingGroupId) return;
  const group = findGroupById(editingGroupId);
  if (!group) return;

  const startDate = $('#groupStartDate').value;
  const startTime = $('#groupStartTime').value;
  if (!startDate || !startTime) {
    toast('Informe data e hora iniciais válidas para o grupo.', 'error');
    return;
  }

  if (modalGroupMode === 'window') {
    const endDate = $('#groupEndDate').value || startDate;
    const endTime = $('#groupEndTime').value || startTime;
    const s = parsePartsDateTime(startDate, startTime);
    const en = parsePartsDateTime(endDate, endTime);
    if (!s || !en || en < s) {
      toast('No modo Início e fim, o horário final deve ser igual ou posterior ao inicial.', 'error');
      return;
    }
    group.endDate = endDate;
    group.endTime = endTime;
  } else {
    const mins = Number($('#groupIntervalMin').value);
    if (!Number.isFinite(mins) || mins < 0) {
      toast('O intervalo deve ser um número igual ou maior que zero.', 'error');
      return;
    }
    group.intervalMin = mins;
  }

  group.name = ($('#groupNameInput').value || '').trim() || group.name;
  group.mode = modalGroupMode;
  group.startDate = startDate;
  group.startTime = startTime;

  editingGroupId = null;
  $('#groupConfigDialog').close();
  invalidatePreview();
  renderGallery();
  toast(`Configuração do ${group.name} atualizada.`, 'ok');
});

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
  const ungrouped = getUngroupedItems();
  const targetPool = ungrouped.length ? ungrouped : state.items;
  const all = targetPool.every(x => x.selected);
  targetPool.forEach(x => (x.selected = !all));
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
  const removedIds = new Set(chosen.map(x => x.id));
  chosen.forEach(releaseItem);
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

function releaseItem(item) {
  if (item.thumb) URL.revokeObjectURL(item.thumb);
}

enableReorder($('#gallery'), (orderIds, focusId) => {
  const groupedIds = getGroupedItemIds();
  const byId = new Map(state.items.map(x => [x.id, x]));
  const reorderedUngrouped = orderIds.map(id => byId.get(id)).filter(Boolean);
  let uIdx = 0;
  state.items = state.items.map(item => (groupedIds.has(item.id) ? item : reorderedUngrouped[uIdx++]));
  $('#sort').value = 'manual';
  invalidatePreview();
  renderGallery();
  updateChrome();
  $(`.photo[data-id="${focusId}"] .grip`)?.focus({ preventScroll: true });
});

$('#sort').onchange = e => {
  const v = e.target.value;
  const byName = (a, b) => a.file.name.localeCompare(b.file.name, 'pt-BR', { numeric: true });
  const byDate = (a, b) => (a.metadataDate || '\uffff').localeCompare(b.metadataDate || '\uffff');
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
      thumb: null,
      thumbDone: false,
      relativePath,
      selected: false,
      metadataDate: null,
      dateFromName: false,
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

  for (let n = 0; n < newlyAdded.length; n++) {
    const item = newlyAdded[n];
    loadProgress.set(n / newlyAdded.length, `Carregando ${n + 1} de ${newlyAdded.length} · ${item.file.name}`);
    try {
      const meta = await readPhotoMetadata(item.file);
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
      const nameDate = extractDateFromFilename(item.file.name);
      if (nameDate) {
        item.metadataDate = nameDate;
        item.dateFromName = true;
      } else {
        item.metadataError = err.message;
      }
    }
    item.thumb = await makeThumb(item.file);
    item.thumbDone = true;
    const card = $(`.photo[data-id="${item.id}"]`);
    if (card) {
      const line = dateLine(item);
      const dateEl = $('.photo-date', card);
      dateEl.textContent = line.text;
      dateEl.classList.toggle('missing', line.missing);
    }
    const gSub = $(`.group-item-thumb[data-item-id="${item.id}"]`)?.closest('.group-item-row')?.querySelector('.group-item-sub');
    if (gSub) gSub.textContent = dateLine(item).text;
    setThumb(item);
  }

  state.loading = false;
  loadProgress.set(1, `${plural(newlyAdded.length, 'foto carregada', 'fotos carregadas')}`);
  loadProgress.hide(1400);
  updateChrome();
  const without = newlyAdded.filter(x => !x.metadataDate).length;
  toast(
    without
      ? `${plural(newlyAdded.length, 'foto adicionada', 'fotos adicionadas')} · ${without} sem data na foto.`
      : `${plural(newlyAdded.length, 'foto adicionada', 'fotos adicionadas')}.`,
    'ok'
  );
}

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
        await importDirectoryHandle(await window.showDirectoryPicker({ mode: 'read' }));
      } else {
        $('#folderFiles').click();
      }
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Não foi possível importar a pasta: ${err.message}`, 'error');
    }
  };
});

/* ============================================================
   Etapa 2 · Datas (geral + por grupo)
   ============================================================ */
let endDateTouched = false;
(function initDates() {
  const defs = defaultDateParts();
  $('#startDate').value = defs.date;
  $('#endDate').value = defs.date;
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
  if (!endDateTouched) $('#endDate').value = $('#startDate').value;
});
['startDate', 'startTime', 'interval', 'endDate', 'endTime'].forEach(id => $(`#${id}`).addEventListener('input', refreshTimeline));
syncChips();
syncMode();

function parsePartsDateTime(d, t) {
  if (!d || !t) return null;
  const normTime = t.length === 5 ? `${t}:00` : t;
  const value = new Date(`${d}T${normTime}`);
  return Number.isNaN(value.getTime()) ? null : value;
}

function parseDateTime(dateId, timeId) {
  return parsePartsDateTime($(`#${dateId}`).value, $(`#${timeId}`).value);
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
      startDate: $('#startDate').value,
      startTime: $('#startTime').value,
      intervalMin: selectedInterval(),
      endDate: $('#endDate').value,
      endTime: $('#endTime').value
    },
    count
  );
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
  if (state.groups.length > 0) {
    addRow('Grupos ativos', `${state.groups.length} com intervalo próprio`);
  }
  if (schedule.sameTime > 0) {
    addRow('Atenção', 'algumas fotos ficam com o mesmo horário (menos de 1 s entre elas)', true);
  }
  if (schedule.windowMode && n === 1) {
    addRow('Atenção', 'com uma só foto, vale apenas o horário inicial', true);
  }
}

function computePreview() {
  const ungrouped = getUngroupedItems();
  const baseSchedule = buildSchedule(ungrouped.length);
  if (baseSchedule.error) {
    toast(baseSchedule.error, 'error');
    return false;
  }

  const dateById = new Map();
  let anySeconds = baseSchedule.windowMode || baseSchedule.dates.some(d => d.getSeconds() !== 0);

  ungrouped.forEach((item, idx) => {
    dateById.set(item.id, baseSchedule.dates[idx]);
  });

  for (const group of state.groups) {
    const gSched = computeSeriesForConfig(group, group.memberIds.length);
    if (gSched.error) {
      toast(`${group.name}: ${gSched.error}`, 'error');
      return false;
    }
    if (gSched.windowMode || gSched.dates.some(d => d.getSeconds() !== 0)) anySeconds = true;
    group.memberIds.forEach((itemId, idx) => {
      dateById.set(itemId, gSched.dates[idx]);
    });
  }

  state.showSeconds = anySeconds;
  state.preview = state.items.map(item => ({
    id: item.id,
    date: dateById.get(item.id) || new Date()
  }));
  return true;
}

/* ============================================================
   Etapa 3 · Revisar (antes → depois)
   ============================================================ */
function renderReview() {
  if (state.preview.length !== state.items.length) computePreview();
  const previewById = new Map(state.preview.map(p => [p.id, p.date]));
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
    fresh.textContent = formatDate(previewById.get(item.id) || new Date(), state.showSeconds);
    dates.append(old, arrow, fresh);

    info.append(name, dates);
    li.append(thumb, info);
    list.append(li);
  });
}

/* ============================================================
   Etapa 4 · Salvar
   ============================================================ */
$$('input[name="mode"]').forEach(radio =>
  radio.addEventListener('change', () => {
    state.mode = $('input[name="mode"]:checked').value;
    refreshSaveStep();
    updateChrome();
  })
);

function refreshSaveStep() {
  const canReplace = state.items.length > 0 && state.items.every(x => x.handle);
  const replaceOption = $('#replaceOption');
  const replaceInput = $('input', replaceOption);
  replaceInput.disabled = !canReplace;
  replaceOption.classList.toggle('disabled', !canReplace);
  $('#replaceHint').textContent = canReplace
    ? 'Grava as novas datas diretamente nos arquivos. Cada original é restaurado se algo falhar.'
    : 'Indisponível neste aparelho ou navegador. Exige fotos escolhidas por “Escolher pasta” com permissão de gravação (em geral, no computador).';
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

async function outputDirectoryFor(item) {
  const parts = (item.relativePath || item.file.name).split('/').filter(Boolean);
  parts.pop();
  let directory = destinationHandle;
  for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  return { directory, relativeFolder: parts.join('/') };
}

const confirmsDate = (checked, date) => normalizeStamp(checked).startsWith(toExifStamp(date));

async function saveCopyToDirectory(item, date, onStage) {
  const permission = await destinationHandle.queryPermission({ mode: 'readwrite' });
  if (permission !== 'granted') {
    const requested = await destinationHandle.requestPermission({ mode: 'readwrite' });
    if (requested !== 'granted') throw new Error('Permissão de gravação revogada ou negada.');
  }
  const result = await writePhotoDate(item.file, date, onStage);
  onStage('save');
  const { directory, relativeFolder } = await outputDirectoryFor(item);
  const name = await unusedNameInDirectory(directory, outputName(item.file.name));
  let created = false;
  let writable = null;
  try {
    const handle = await directory.getFileHandle(name, { create: true });
    created = true;
    writable = await handle.createWritable({ keepExistingData: false });
    await writable.write(result.file);
    await writable.close();
    writable = null;
    const saved = await handle.getFile();
    if (saved.size !== result.file.size) {
      throw new Error('O tamanho da cópia gravada não corresponde ao arquivo processado.');
    }
    onStage('check');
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

async function downloadCopy(item, date, onStage) {
  const result = await writePhotoDate(item.file, date, onStage);
  onStage('save');
  const url = URL.createObjectURL(result.file);
  const a = document.createElement('a');
  a.href = url;
  a.download = outputName(item.file.name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return { savedAs: a.download, confirmed: result.date };
}

async function exportCopies(results) {
  const total = state.items.length;
  const stages = destinationHandle
    ? { write: [0, 'gravando a data'], verify: [0.4, 'verificando'], save: [0.65, 'salvando na pasta'], check: [0.85, 'conferindo a cópia'] }
    : { write: [0, 'gravando a data'], verify: [0.5, 'verificando'], save: [0.9, 'enviando para download'] };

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
      const out = destinationHandle ? await saveCopyToDirectory(item, date, onStage) : await downloadCopy(item, date, onStage);
      results.push({ ...row, ok: true, savedAs: out.savedAs, confirmed: formatExifDate(out.confirmed, true) || row.newDate, error: '' });
    } catch (err) {
      results.push({ ...row, ok: false, savedAs: '', confirmed: '', error: err.message });
    }
    saveProgress.set((i + 1) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — concluída`);
  }
}

async function exportReplace(results) {
  const total = state.items.length;
  for (let i = 0; i < total; i++) {
    const item = state.items[i];
    const date = state.preview[i].date;
    const row = { name: item.file.name, oldDate: formatExifDate(item.metadataDate, true) || '', newDate: formatDate(date, true) };
    let backup = null;
    try {
      if (
        item.handle.queryPermission &&
        (await item.handle.queryPermission({ mode: 'readwrite' })) !== 'granted'
      ) {
        const permission = await item.handle.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') throw new Error('Permissão de escrita não concedida.');
      }
      backup = await item.file.arrayBuffer();
      const result = await writePhotoDate(item.file, date, stage =>
        saveProgress.set(
          (i + (stage === 'write' ? 0 : 0.5)) / total,
          `Foto ${i + 1} de ${total} · ${item.file.name} — ${stage === 'write' ? 'gravando a data' : 'verificando'}`
        )
      );
      const writable = await item.handle.createWritable();
      await writable.write(result.file);
      await writable.close();
      const reread = await item.handle.getFile();
      const check = await readPhotoMetadata(reread);
      if (!confirmsDate(check.date, date)) {
        throw new Error('A verificação após substituição não confirmou a data.');
      }
      item.file = reread;
      item.metadataDate = check.date;
      item.dateFromName = false;
      results.push({ ...row, ok: true, savedAs: item.file.name, confirmed: formatExifDate(check.date, true) || row.newDate, error: '' });
    } catch (err) {
      let message = `${err.message} (original restaurado)`;
      try {
        if (backup) {
          const rollback = await item.handle.createWritable();
          await rollback.write(backup);
          await rollback.close();
        }
      } catch (rollbackErr) {
        message = `FALHA CRÍTICA: ${err.message}; a restauração também falhou: ${rollbackErr.message}`;
      }
      results.push({ ...row, ok: false, savedAs: '', confirmed: '', error: message });
    }
    saveProgress.set((i + 1) / total, `Foto ${i + 1} de ${total} · ${item.file.name} — concluída`);
  }
}

async function startExport() {
  if (state.exporting) return;
  if (state.preview.length !== state.items.length && !computePreview()) return;

  if (state.mode === 'replace') {
    const ok = await confirmDialog({
      title: `Substituir ${plural(state.items.length, 'original', 'originais')}?`,
      text: 'Os arquivos originais serão alterados. Cada um é mantido na memória e restaurado automaticamente se a gravação falhar.',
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
  const okList = list.filter(r => r.ok);
  const failList = list.filter(r => !r.ok);
  const card = $('#resultCard');
  card.replaceChildren();
  card.hidden = false;

  const kind = failList.length === 0 ? 'ok' : okList.length ? 'warn' : 'bad';
  const icon = document.createElement('div');
  icon.className = `result-icon ${kind}`;
  icon.textContent = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : '✕';

  const title = document.createElement('h3');
  title.textContent =
    kind === 'ok'
      ? mode === 'copy' ? 'Tudo certo!' : 'Originais atualizados!'
      : kind === 'warn'
        ? 'Concluído com avisos'
        : 'Nenhuma foto foi salva';

  const where = document.createElement('p');
  where.className = 'where muted';
  if (mode === 'replace') where.textContent = 'As datas foram gravadas diretamente nos arquivos originais.';
  else if (destination) where.textContent = `As cópias estão na pasta “${destination}”.`;
  else where.textContent = 'As cópias foram enviadas aos downloads do navegador.';

  const stats = document.createElement('div');
  stats.className = 'stats';
  const s1 = document.createElement('span');
  s1.className = 'stat ok';
  s1.textContent =
    mode === 'copy'
      ? plural(okList.length, 'foto salva', 'fotos salvas')
      : plural(okList.length, 'foto atualizada', 'fotos atualizadas');
  stats.append(s1);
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
    r.ok ? (mode === 'copy' ? 'Cópia salva' : 'Original atualizado') : 'Erro',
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
  state.groups = [];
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
