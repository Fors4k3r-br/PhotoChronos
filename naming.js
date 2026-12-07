// Regras de nomeação dos arquivos de saída (lógica pura, sem DOM).

export const TOKENS = {
  original: 'Nome original, sem a extensão',
  data: 'Nova data (AAAAMMDD)',
  hora: 'Nova hora (HHMMSS)',
  ano: 'Ano da nova data (AAAA)',
  mes: 'Mês da nova data (MM)',
  dia: 'Dia da nova data (DD)',
  n: 'Número de sequência (ordem da lista)',
  antes: 'Data anterior da foto (AAAAMMDD, ou “semdata”)'
};

export const PRESETS = {
  suffix: { label: 'Original + sufixo', pattern: '{original}_datada' },
  datetime: { label: 'Data e hora', pattern: '{data}_{hora}' },
  sequence: { label: 'Sequência', pattern: 'Foto_{n}' },
  custom: { label: 'Personalizado', pattern: null }
};

export const DEFAULT_SETTINGS = {
  preset: 'suffix',
  pattern: '{original}_datada',
  seqStart: 1,
  seqDigits: 3,
  extCase: 'keep', // 'keep' | 'lower' | 'upper'
  jpegToJpg: false,
  folders: 'keep', // 'keep' | 'flat' | 'bydate'
  onConflict: 'number' // 'number' | 'skip'
};

const pad = (n, size = 2) => String(n).padStart(size, '0');

export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return s;
  if (typeof raw.pattern === 'string') s.pattern = raw.pattern.slice(0, 200);
  s.preset = detectPreset(s.pattern);
  const start = Math.trunc(Number(raw.seqStart));
  if (Number.isFinite(start) && start >= 0 && start <= 999999) s.seqStart = start;
  const digits = Math.trunc(Number(raw.seqDigits));
  if (Number.isFinite(digits) && digits >= 1 && digits <= 8) s.seqDigits = digits;
  if (['keep', 'lower', 'upper'].includes(raw.extCase)) s.extCase = raw.extCase;
  s.jpegToJpg = raw.jpegToJpg === true;
  if (['keep', 'flat', 'bydate'].includes(raw.folders)) s.folders = raw.folders;
  if (['number', 'skip'].includes(raw.onConflict)) s.onConflict = raw.onConflict;
  return s;
}

export function detectPreset(pattern) {
  for (const [key, preset] of Object.entries(PRESETS)) {
    if (preset.pattern && preset.pattern === pattern) return key;
  }
  return 'custom';
}

// Retorna { ok, error }
export function validatePattern(pattern) {
  const text = String(pattern ?? '');
  const stripped = text.replace(/\{[^}]*\}/g, '').trim();
  if (!text.trim()) return { ok: false, error: 'Digite um padrão para o nome.' };
  const found = [...text.matchAll(/\{([^}]*)\}/g)].map(m => m[1]);
  const unknown = [...new Set(found.filter(name => !(name in TOKENS)))];
  if (unknown.length) {
    return { ok: false, error: `Campo desconhecido: ${unknown.map(u => `{${u}}`).join(', ')}.` };
  }
  if (/[{}]/.test(text.replace(/\{[^}]*\}/g, ''))) {
    return { ok: false, error: 'Chaves { } desemparelhadas no padrão.' };
  }
  if (!found.length && !stripped) return { ok: false, error: 'Digite um padrão para o nome.' };
  return { ok: true, error: '' };
}

export function sanitizeName(text) {
  let s = String(text)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  if (s.length > 150) s = s.slice(0, 150).replace(/[\s.]+$/g, '');
  return s || 'foto';
}

export function splitName(fileName) {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return { stem: fileName, ext: '' };
  return { stem: fileName.slice(0, dot), ext: fileName.slice(dot) };
}

function adjustExtension(ext, settings) {
  if (!ext) return '';
  let base = ext.slice(1);
  if (settings.jpegToJpg && base.toLowerCase() === 'jpeg') {
    base = base === base.toUpperCase() ? 'JPG' : 'jpg';
  }
  if (settings.extCase === 'lower') base = base.toLowerCase();
  if (settings.extCase === 'upper') base = base.toUpperCase();
  return `.${base}`;
}

function fillPattern(pattern, ctx, settings) {
  const d = ctx.date;
  const values = {
    original: ctx.stem,
    data: `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`,
    hora: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
    ano: String(d.getFullYear()),
    mes: pad(d.getMonth() + 1),
    dia: pad(d.getDate()),
    n: pad(settings.seqStart + ctx.index, settings.seqDigits),
    antes: ctx.previous || 'semdata'
  };
  return pattern.replace(/\{([^}]*)\}/g, (_, key) => values[key] ?? '');
}

// "2026:12:04 22:30:00" -> "20261204" (ou null)
export function stampToCompact(value) {
  const m = String(value || '').replaceAll('-', ':').match(/^(\d{4}):(\d{2}):(\d{2})/);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

function folderFor(entry, date, settings) {
  if (settings.folders === 'flat') return '';
  if (settings.folders === 'bydate') return `${date.getFullYear()}/${pad(date.getMonth() + 1)}`;
  const parts = (entry.relativePath || entry.fileName).split('/').filter(Boolean);
  parts.pop();
  return parts.map(sanitizeName).join('/');
}

// entries: [{ fileName, relativePath, date: Date, previous: 'AAAAMMDD' | null }]
// Retorna: [{ folder, name, renamedForUniqueness }]
export function planNames(entries, settings) {
  const used = new Set();
  return entries.map((entry, index) => {
    const { stem, ext } = splitName(entry.fileName);
    const filled = fillPattern(settings.pattern, { stem, date: entry.date, index, previous: entry.previous }, settings);
    const base = sanitizeName(filled);
    const extension = adjustExtension(ext, settings);
    const folder = folderFor(entry, entry.date, settings);

    let name = `${base}${extension}`;
    let renamed = false;
    let counter = 2;
    // Nomes repetidos dentro do próprio lote sempre recebem número (_2, _3...).
    while (used.has(`${folder}/${name}`.toLowerCase())) {
      name = `${base}_${counter++}${extension}`;
      renamed = true;
    }
    used.add(`${folder}/${name}`.toLowerCase());
    return { folder, name, renamed };
  });
}
