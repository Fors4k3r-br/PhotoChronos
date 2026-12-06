import { readPhotoMetadata, writePhotoDate, setEngineListener } from './metadata/engine.js';

const $ = s => document.querySelector(s);
const state = { items: [], preview: [], dragId: null };
const allowed = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'tif', 'tiff', 'webp']);
const ext = n => (n.split('.').pop() || '').toLowerCase();
const dateText = d =>
  d
    ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(d)
    : 'Data não identificada';

function status(t) {
  $('#status').textContent = t;
}

// ---- Barras de progresso (carregamento e processamento) ----
const bars = {
  load: { box: '#loadProgress', label: '#loadLabel', pct: '#loadPct', bar: '#loadBar' },
  proc: { box: '#procProgress', label: '#procLabel', pct: '#procPct', bar: '#procBar' }
};
function refreshDock() {
  const any = !$(bars.load.box).hidden || !$(bars.proc.box).hidden;
  $('#progressDock').hidden = !any;
  document.body.classList.toggle('has-progress', any);
}
function setProgress(kind, fraction, label) {
  const b = bars[kind];
  b.base = label;
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
  $(b.box).hidden = false;
  $(b.label).textContent = label;
  $(b.pct).textContent = `${pct}%`;
  $(b.bar).style.width = `${pct}%`;
  $(b.bar).classList.toggle('done', pct >= 100);
  refreshDock();
}
// Detalhe do motor ExifTool (download/execução) ao lado do rótulo da barra ativa.
setEngineListener(m => {
  let extra = '';
  if (m.phase === 'download' && m.loaded < m.total) {
    extra = ` · baixando motor ${Math.round((m.loaded / m.total) * 100)}% (${(m.loaded / 1048576).toFixed(0)}/${(m.total / 1048576).toFixed(0)} MB)`;
  } else if (m.phase === 'download') {
    extra = ' · iniciando motor…';
  } else if (m.phase === 'run') {
    extra = ' · processando…';
  }
  for (const kind of ['load', 'proc']) {
    const b = bars[kind];
    if (!$(b.box).hidden && b.base) $(b.label).textContent = b.base + extra;
  }
});

function hideProgress(kind, delay = 0) {
  setTimeout(() => {
    $(bars[kind].box).hidden = true;
    refreshDock();
  }, delay);
}

function render() {
  const g = $('#gallery');
  g.replaceChildren();
  $('#count').textContent = `${state.items.length} fotografia(s)`;
  if (!state.items.length) {
    g.innerHTML = '<div class="empty">Adicione fotografias para começar.</div>';
    return;
  }
  for (const item of state.items) {
    const card = document.createElement('article');
    card.className = 'photo';
    card.draggable = true;
    card.dataset.id = item.id;

    const top = document.createElement('div');
    top.className = 'photo-top photo-info';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = item.selected;
    check.setAttribute('aria-label', 'Selecionar ' + item.file.name);
    check.onchange = () => {
      item.selected = check.checked;
    };
    const order = document.createElement('span');
    order.className = 'muted';
    order.textContent = '#' + (state.items.indexOf(item) + 1);
    top.append(check, order);

    if (item.url) {
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.file.name;
      card.append(img);
    } else {
      const no = document.createElement('div');
      no.className = 'no-preview';
      no.textContent = 'Prévia indisponível';
      card.append(no);
    }

    const info = document.createElement('div');
    info.className = 'photo-info';
    const name = document.createElement('div');
    name.className = 'photo-name';
    name.textContent = item.relativePath || item.file.name;
    const meta = document.createElement('div');
    meta.className = 'photo-date';
    meta.textContent = `${item.format.toUpperCase()} · ${item.metadataDate || 'Data EXIF não encontrada'}${item.metadataError ? ' · leitura parcial' : ''}`;
    info.append(top, name, meta);
    card.append(info);

    card.addEventListener('dragstart', () => {
      state.dragId = item.id;
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('dragover', e => e.preventDefault());
    card.addEventListener('drop', e => {
      e.preventDefault();
      const from = state.items.findIndex(x => x.id === state.dragId);
      const to = state.items.findIndex(x => x.id === item.id);
      if (from < 0 || to < 0 || from === to) return;
      const [m] = state.items.splice(from, 1);
      state.items.splice(to, 0, m);
      $('#sort').value = 'manual';
      render();
    });

    g.append(card);
  }
}

async function addFiles(entries, handlesByKey = new Map()) {
  let added = 0;
  const newlyAdded = [];

  for (const entry of entries) {
    const file = entry instanceof File ? entry : entry.file;
    const relativePath =
      entry instanceof File
        ? file.webkitRelativePath || file.name
        : entry.relativePath || file.name;
    const format = ext(file.name);
    if (!allowed.has(format)) continue;
    if (
      state.items.some(
        x =>
          x.relativePath === relativePath &&
          x.file.size === file.size &&
          x.file.lastModified === file.lastModified
      )
    ) {
      continue;
    }

    const id = crypto.randomUUID();
    let url = null;
    const isPreviewableRaster =
      (file.type &&
        file.type.startsWith('image/') &&
        !['image/heic', 'image/heif', 'image/tiff'].includes(file.type)) ||
      ['jpg', 'jpeg', 'png', 'webp'].includes(format);

    if (isPreviewableRaster) {
      url = URL.createObjectURL(file);
    }

    const handle =
      entry instanceof File
        ? handlesByKey.get(`${file.name}|${file.size}|${file.lastModified}`)
        : entry.handle;

    const item = {
      id,
      file,
      format,
      url,
      relativePath,
      selected: false,
      metadataDate: null,
      metadataError: null,
      handle: handle || null
    };
    state.items.push(item);
    newlyAdded.push(item);
    added++;
  }

  if (added) {
    render();
  }

  for (let n = 0; n < newlyAdded.length; n++) {
    const item = newlyAdded[n];
    status(`Lendo metadados: ${item.relativePath}`);
    setProgress('load', n / newlyAdded.length, `Carregando ${n + 1}/${newlyAdded.length} · ${item.file.name}`);
    try {
      const meta = await readPhotoMetadata(item.file);
      item.metadataDate = meta.date;
    } catch (err) {
      item.metadataError = err.message;
    }
  }
  if (newlyAdded.length) {
    setProgress('load', 1, `Carregamento concluído (${newlyAdded.length})`);
    hideProgress('load', 1500);
  }

  render();
  state.preview = [];
  $('#preview').textContent = 'Calcule novamente a sequência após alterar a lista.';
  $('#exportBtn').disabled = true;
  status(
    added
      ? `${added} fotografia(s) adicionada(s).`
      : 'Nenhum formato compatível foi encontrado. São aceitos JPG/JPEG, PNG, HEIC/HEIF, TIFF e WEBP.'
  );
}

// O seletor nativo <input type=file> é o caminho mais confiável no Chrome Android.
// O label associado ao input abre o diálogo diretamente, mesmo se a inicialização
// JavaScript sofrer algum atraso. Não chamamos showOpenFilePicker no Android, pois
// algumas versões encaminham a chamada ao seletor de fotos em vez do navegador de arquivos.
const isAndroid = /Android/i.test(navigator.userAgent);
if (!isAndroid && 'showOpenFilePicker' in window) {
  $('#pickFilesBtn').addEventListener('contextmenu', async event => {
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
      if (err.name !== 'AbortError') {
        status(`Não foi possível abrir o seletor avançado: ${err.message}`);
      }
    }
  });
}

$('#files').addEventListener('change', e => {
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
        continue;
      }
      if (handle.kind === 'file' && allowed.has(ext(name))) {
        const file = await handle.getFile();
        files.push({ file, handle, relativePath });
      }
    }
  }
  await walk(dirHandle);
  await addFiles(files);
  return files.length;
}

$('#pickFolderBtn').onclick = async () => {
  try {
    if ('showDirectoryPicker' in window) {
      const dir = await window.showDirectoryPicker({ mode: 'read' });
      const count = await importDirectoryHandle(dir);
      status(`${count} fotografia(s) importada(s) da pasta e subpastas.`);
    } else if ($('#folderFiles').files?.length) {
      await addFiles([...$('#folderFiles').files]);
      $('#folderFiles').value = '';
    } else {
      $('#folderFiles').click();
    }
  } catch (err) {
    if (err.name !== 'AbortError') {
      status(`Não foi possível importar a pasta: ${err.message}`);
    }
  }
};

$('#folderFiles').addEventListener('change', e => {
  addFiles([...e.target.files]);
  e.target.value = '';
});

let destinationHandle = null;
let destinationPermission = 'prompt';

$('#chooseDestinationBtn').onclick = async () => {
  try {
    if (!('showDirectoryPicker' in window)) {
      destinationHandle = null;
      $('#destinationLabel').textContent =
        'Este navegador não permite selecionar uma pasta diretamente. As cópias serão exportadas pelo mecanismo de download do navegador.';
      status('Seleção direta de pasta indisponível neste navegador.');
      return;
    }
    // O seletor precisa ser chamado diretamente durante o clique do usuário.
    const selected = await window.showDirectoryPicker({
      id: 'photo-organizer-output',
      mode: 'readwrite'
    });
    const permission = await selected.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      throw new Error('Permissão de gravação não concedida para a pasta escolhida.');
    }
    destinationHandle = selected;
    destinationPermission = permission;
    $('#destinationLabel').textContent = `Destino escolhido: ${destinationHandle.name}. As cópias serão gravadas nesta pasta, sem sobrescrever arquivos existentes.`;
    status(`Pasta de destino pronta para gravação: ${destinationHandle.name}`);
  } catch (err) {
    if (err.name !== 'AbortError') {
      status(`Não foi possível escolher o destino: ${err.message}`);
    }
  }
};

document.querySelectorAll('input[name="mode"]').forEach(r =>
  r.addEventListener('change', () => {
    const copy = document.querySelector('input[name="mode"]:checked').value === 'copy';
    $('#copyDestination').hidden = !copy;
    $('#exportBtn').textContent = copy ? 'Salvar cópias modificadas' : 'Substituir originais';
  })
);

$('#clearBtn').onclick = () => {
  state.items.forEach(x => x.url && URL.revokeObjectURL(x.url));
  state.items = [];
  state.preview = [];
  render();
  $('#preview').textContent = 'Aguardando cálculo.';
  $('#exportBtn').disabled = true;
  $('#savedFiles').replaceChildren();
  status('Lista limpa.');
};

$('#selectAll').onchange = e => {
  state.items.forEach(x => {
    x.selected = e.target.checked;
  });
  render();
};

$('#sort').onchange = e => {
  const v = e.target.value;
  if (v === 'name-asc') {
    state.items.sort((a, b) => a.file.name.localeCompare(b.file.name, 'pt-BR', { numeric: true }));
  }
  if (v === 'name-desc') {
    state.items.sort((a, b) => b.file.name.localeCompare(a.file.name, 'pt-BR', { numeric: true }));
  }
  if (v === 'date-asc') {
    state.items.sort((a, b) => (a.metadataDate || '').localeCompare(b.metadataDate || ''));
  }
  if (v === 'date-desc') {
    state.items.sort((a, b) => (b.metadataDate || '').localeCompare(a.metadataDate || ''));
  }
  render();
};

$('#previewBtn').onclick = () => {
  if (!state.items.length) {
    status('Adicione fotografias primeiro.');
    return;
  }
  const d = $('#startDate').value;
  const t = $('#startTime').value;
  const mins = Number($('#interval').value);
  if (!d || !t || !Number.isFinite(mins) || mins < 0) {
    status('Informe data, hora e intervalo válidos.');
    return;
  }
  const start = new Date(`${d}T${t}:00`);
  if (Number.isNaN(start.getTime())) {
    status('Data ou hora inválida.');
    return;
  }
  state.preview = state.items.map((item, i) => ({
    id: item.id,
    date: new Date(start.getTime() + i * mins * 60000)
  }));
  const p = $('#preview');
  p.replaceChildren();
  state.preview.forEach((v, i) => {
    const row = document.createElement('div');
    row.className = 'preview-row';
    const a = document.createElement('span');
    a.textContent = `${i + 1}. ${state.items[i].file.name}`;
    const b = document.createElement('strong');
    b.textContent = dateText(v.date);
    row.append(a, b);
    p.append(row);
  });
  $('#exportBtn').disabled = false;
  status('Sequência calculada. As datas serão gravadas nos metadados das cópias durante a exportação.');
};

function uniqueOutputName(name, index) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const suffix = dot > 0 ? name.slice(dot) : '';
  return `${stem}_datada${suffix}`;
}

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
  const relative = item.relativePath || item.file.name;
  const parts = relative.split('/').filter(Boolean);
  parts.pop();
  let directory = destinationHandle;
  for (const part of parts) {
    directory = await directory.getDirectoryHandle(part, { create: true });
  }
  return { directory, relativeFolder: parts.join('/') };
}

function formatExifDate(value) {
  const m = String(value || '').replaceAll('-', ':').match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : String(value || '—');
}

async function saveCopyToDirectory(item, date, index, onStage = () => {}) {
  if (!destinationHandle) {
    throw new Error('Escolha uma pasta de destino antes de salvar.');
  }
  const permission = await destinationHandle.queryPermission({ mode: 'readwrite' });
  if (permission !== 'granted') {
    const requested = await destinationHandle.requestPermission({ mode: 'readwrite' });
    if (requested !== 'granted') {
      throw new Error('Permissão de gravação revogada ou negada.');
    }
  }
  const result = await writePhotoDate(item.file, date, onStage);
  onStage('save');
  const { directory, relativeFolder } = await outputDirectoryFor(item);
  const base = uniqueOutputName(item.file.name, index);
  const name = await unusedNameInDirectory(directory, base);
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
    const pad = n => String(n).padStart(2, '0');
    const expected = `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    const actual = String(check.date || '').replaceAll('-', ':');
    if (!actual.startsWith(expected)) {
      throw new Error('A cópia gravada não passou na verificação da data EXIF/XMP.');
    }
    return {
      name,
      path: [relativeFolder, name].filter(Boolean).join('/'),
      size: saved.size,
      date: check.date
    };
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
        throw new Error(
          `${err.message} Além disso, não foi possível remover a cópia incompleta (${name}): ${cleanupErr.message}`
        );
      }
    }
    throw err;
  }
}

async function downloadCopy(item, date, index, onStage = () => {}) {
  const result = await writePhotoDate(item.file, date, onStage);
  onStage('save');
  const url = URL.createObjectURL(result.file);
  const a = document.createElement('a');
  a.href = url;
  a.download = uniqueOutputName(item.file.name, index);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return result;
}

let confirmTimer = null;
let exporting = false;
const exportBtn = $('#exportBtn');
const exportLabel = () => ($('input[name=mode]:checked').value === 'copy' ? 'Salvar cópias modificadas' : 'Substituir originais');

// Confirmação dentro da página (o confirm() nativo é bloqueado/ignorado em alguns navegadores móveis).
function needsConfirmation(message) {
  if (exportBtn.dataset.confirming === '1') {
    clearTimeout(confirmTimer);
    delete exportBtn.dataset.confirming;
    exportBtn.textContent = exportLabel();
    return false;
  }
  exportBtn.dataset.confirming = '1';
  exportBtn.textContent = 'Toque novamente para confirmar';
  status(message);
  confirmTimer = setTimeout(() => {
    delete exportBtn.dataset.confirming;
    exportBtn.textContent = exportLabel();
    status('Confirmação expirada. Toque no botão para tentar de novo.');
  }, 10000);
  return true;
}

exportBtn.onclick = async () => {
  if (exporting) return;
  if (!state.preview.length) {
    status('Calcule a sequência antes de salvar.');
    return;
  }
  try {
    await runExport();
  } catch (err) {
    status(`Erro inesperado: ${err.message}`);
    hideProgress('proc');
  } finally {
    exporting = false;
    exportBtn.disabled = false;
  }
};

async function runExport() {

  const mode = document.querySelector('input[name=mode]:checked').value;

  if (mode === 'replace') {
    const missing = state.items.filter(x => !x.handle);
    if (missing.length) {
      status(
        `Substituição cancelada: ${missing.length} arquivo(s) não foram selecionados com permissão de escrita. Use 'Selecionar com permissão de escrita' para todos os arquivos.`
      );
      return;
    }
    if (
      needsConfirmation(
        `ATENÇÃO: ${state.items.length} arquivo(s) original(is) serão substituídos. Cada original fica temporariamente em memória para restauração em caso de falha. Toque novamente no botão para confirmar.`
      )
    ) {
      return;
    }
    exporting = true;
    exportBtn.disabled = true;

    let ok = 0;
    const errors = [];
    for (let i = 0; i < state.items.length; i++) {
      const item = state.items[i];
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
        const result = await writePhotoDate(item.file, state.preview[i].date, stage =>
          setProgress('proc', (i + (stage === 'write' ? 0 : 0.5)) / state.items.length, `Foto ${i + 1}/${state.items.length} · ${item.file.name} — ${stage === 'write' ? 'gravando metadados' : 'verificando'}`)
        );
        const writable = await item.handle.createWritable();
        await writable.write(result.file);
        await writable.close();
        const reread = await item.handle.getFile();
        const check = await readPhotoMetadata(reread);
        const expected = state.preview[i].date;
        const expectedPrefix = `${expected.getFullYear()}:${String(expected.getMonth() + 1).padStart(2, '0')}:${String(expected.getDate()).padStart(2, '0')} ${String(expected.getHours()).padStart(2, '0')}:${String(expected.getMinutes()).padStart(2, '0')}`;
        if (!check.date || !String(check.date).startsWith(expectedPrefix)) {
          throw new Error('A verificação após substituição não confirmou a data.');
        }
        item.file = reread;
        item.metadataDate = check.date;
        ok++;
      } catch (err) {
        try {
          if (backup) {
            const rollback = await item.handle.createWritable();
            await rollback.write(backup);
            await rollback.close();
          }
        } catch (rollbackErr) {
          errors.push(
            `${item.file.name}: FALHA CRÍTICA: ${err.message}; restauração também falhou: ${rollbackErr.message}`
          );
          continue;
        }
        errors.push(`${item.file.name}: ${err.message} (original restaurado)`);
      }
      setProgress('proc', (i + 1) / state.items.length, `Foto ${i + 1}/${state.items.length} · ${item.file.name} — concluída`);
      status(`Substituições verificadas ${ok}/${state.items.length}…`);
    }
    hideProgress('proc', 4000);
    render();
    status(
      `Substituição concluída: ${ok} arquivo(s) verificado(s); ${errors.length} erro(s). ${errors.slice(0, 3).join(' | ')}`
    );
    return;
  }

  if (destinationHandle && destinationPermission !== 'granted') {
    const permission = await destinationHandle.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      status('Salvamento cancelado: a pasta não concedeu permissão de gravação.');
      return;
    }
  }

  exporting = true;
  exportBtn.disabled = true;
  $('#savedFiles').replaceChildren();
  status('Iniciando…');

  let ok = 0;
  const errors = [];
  const savedNames = [];
  const total = state.items.length;
  const stageInfo = destinationHandle
    ? { write: [0, 'gravando data nos metadados'], verify: [0.4, 'verificando metadados'], save: [0.65, 'salvando na pasta'], check: [0.85, 'conferindo a cópia'] }
    : { write: [0, 'gravando data nos metadados'], verify: [0.5, 'verificando metadados'], save: [0.9, 'enviando para download'] };
  for (let i = 0; i < total; i++) {
    const name = state.items[i].file.name;
    const onStage = stage => {
      const [frac, text] = stageInfo[stage] || [0, stage];
      setProgress('proc', (i + frac) / total, `Foto ${i + 1}/${total} · ${name} — ${text}`);
    };
    onStage('write');
    try {
      if (destinationHandle) {
        const saved = await saveCopyToDirectory(state.items[i], state.preview[i].date, i, onStage);
        savedNames.push(`${saved.path} — data EXIF gravada: ${formatExifDate(saved.date)}`);
      } else {
        await downloadCopy(state.items[i], state.preview[i].date, i, onStage);
      }
      ok++;
    } catch (err) {
      errors.push(`${name}: ${err.message}`);
    }
    setProgress('proc', (i + 1) / total, `Foto ${i + 1}/${total} · ${name} — concluída`);
    status(`Salvando e verificando ${i + 1}/${total}…`);
  }
  setProgress('proc', 1, `Processamento concluído: ${ok}/${total}`);
  hideProgress('proc', 4000);

  const destinationSummary = destinationHandle
    ? ` em “${destinationHandle.name}”`
    : ' pelo download do navegador';
  status(
    `Concluído: ${ok} cópia(s) salva(s)${destinationSummary} e ${errors.length} erro(s).`
  );
  const report = $('#savedFiles');
  report.replaceChildren();
  for (const path of savedNames) {
    const li = document.createElement('li');
    li.textContent = `Salvo: ${path}`;
    report.append(li);
  }
  for (const message of errors) {
    const li = document.createElement('li');
    li.textContent = `ERRO: ${message}`;
    report.append(li);
  }
}

$('#themeBtn').onclick = () => document.body.classList.toggle('dark');

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}service-worker.js`, { scope: import.meta.env.BASE_URL })
      .catch(err =>
        status(`Aplicação disponível, mas o modo offline não foi ativado: ${err.message}`)
      );
  });
}

render();
