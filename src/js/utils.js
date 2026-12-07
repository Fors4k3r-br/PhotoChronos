// Funções puras e auxiliares de formatação (sem acesso ao DOM).

export const pad = n => String(n).padStart(2, '0');

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// 04/12/2026 22:30
export function formatDate(date, withSeconds = false) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '—';
  const base = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return withSeconds ? `${base}:${pad(date.getSeconds())}` : base;
}

// "2026:12:04 22:30:00" (EXIF) ou "2026-12-04T22:30:00" (XMP) -> "04/12/2026 22:30"
export function formatExifDate(value, withSeconds = false) {
  const m = String(value || '')
    .replaceAll('-', ':')
    .match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/);
  if (!m) return null;
  const base = `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
  return withSeconds ? `${base}:${m[6] || '00'}` : base;
}

// Data local -> "YYYY:MM:DD HH:MM:SS" (formato EXIF)
export function toExifStamp(date) {
  return `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// Normaliza data lida de EXIF/XMP para "YYYY:MM:DD HH:MM:SS"
export function normalizeStamp(value) {
  return String(value || '').replaceAll('-', ':').replace('T', ' ').slice(0, 19);
}

// Distribui `count` fotos entre `start` e `end` (inclusive), com horários em segundos inteiros.
// A primeira foto fica em `start` e a última em `end`.
export function distributeDates(start, end, count) {
  if (count <= 0) return { dates: [], stepMs: 0, sameTime: 0 };
  if (count === 1) return { dates: [new Date(start)], stepMs: 0, sameTime: 0 };
  const span = end.getTime() - start.getTime();
  const stepMs = span / (count - 1);
  const dates = [];
  for (let i = 0; i < count; i++) {
    const offset = i === count - 1 ? span : Math.round((i * stepMs) / 1000) * 1000;
    dates.push(new Date(start.getTime() + offset));
  }
  let sameTime = 0;
  for (let i = 1; i < dates.length; i++) if (dates[i].getTime() === dates[i - 1].getTime()) sameTime++;
  return { dates, stepMs, sameTime };
}

// 61020 ms -> "1 min 1 s"
export function formatStep(ms) {
  const total = Math.round(ms / 1000);
  if (total < 1) return 'menos de 1 segundo';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const parts = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (sec || !parts.length) parts.push(`${sec} s`);
  return parts.join(' ');
}

export function formatDuration(ms) {
  if (ms > 0 && ms < 60000) return formatStep(ms);
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return '0 min';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [];
  if (days) parts.push(plural(days, 'dia', 'dias'));
  if (hours) parts.push(`${hours} h`);
  if (mins) parts.push(`${mins} min`);
  return parts.join(' ');
}

export function outputName(name) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const suffix = dot > 0 ? name.slice(dot) : '';
  return `${stem}_datada${suffix}`;
}

// Traduz mensagens técnicas em algo compreensível. Retorna { text, tip }.
export function friendlyError(message) {
  const m = String(message || '');
  if (/parou de responder|Tempo esgotado/i.test(m)) {
    return { text: 'O processamento demorou demais.', tip: 'Tente novamente, de preferência com menos fotos por vez.' };
  }
  if (/Permiss/i.test(m)) {
    return { text: 'Sem permissão para gravar na pasta.', tip: 'Escolha a pasta de destino novamente e conceda a permissão.' };
  }
  if (/Formato não suportado/i.test(m)) {
    return { text: 'Formato de arquivo não suportado.', tip: 'Use JPG, PNG, HEIC, TIFF ou WEBP.' };
  }
  if (/verifica[çc][ãa]o|valida[çc][ãa]o|n[ãa]o corresponde/i.test(m)) {
    return { text: 'A data gravada não pôde ser confirmada.', tip: 'A cópia incompleta foi descartada e o original não foi alterado.' };
  }
  if (/WebAssembly|WASM|ExifTool|unreachable|async state/i.test(m)) {
    return { text: 'O motor de metadados falhou nesta foto.', tip: 'Tente novamente. Se persistir, a foto pode estar corrompida.' };
  }
  return { text: 'Não foi possível processar esta foto.', tip: '' };
}

// CSV com separador ";" e BOM UTF-8 (abre corretamente no Excel em português).
export function toCsv(headers, rows) {
  const cell = v => {
    const s = String(v ?? '');
    return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [headers, ...rows].map(r => r.map(cell).join(';'));
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

export function timestampForFile(date = new Date()) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
}
