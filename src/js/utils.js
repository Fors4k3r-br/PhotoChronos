export const pad = n => String(n).padStart(2, '0');

export const plural = (count, singular, many) => `${count} ${count === 1 ? singular : many}`;

export function formatDate(date, withSeconds = false) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const d = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  const t = withSeconds
    ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${d} ${t}`;
}

export function formatExifDate(stamp, withSeconds = false) {
  if (!stamp) return '';
  const m = String(stamp).match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return String(stamp);
  const [, y, mo, d, h, mi, s = '00'] = m;
  return withSeconds ? `${d}/${mo}/${y} ${h}:${mi}:${s}` : `${d}/${mo}/${y} ${h}:${mi}`;
}

export function toExifStamp(date) {
  return `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function normalizeStamp(stamp) {
  return String(stamp || '').trim().replace(/-/g, ':');
}

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (s || !parts.length) parts.push(`${s} s`);
  return parts.join(' ');
}

export function formatStep(stepMs) {
  if (stepMs < 60000) {
    const sec = Math.round((stepMs / 1000) * 10) / 10;
    return `${sec} s`;
  }
  const min = Math.round((stepMs / 60000) * 10) / 10;
  return `${min} min`;
}

export function distributeDates(start, end, count) {
  if (count <= 0) return { dates: [], stepMs: 0, sameTime: 0 };
  if (count === 1) return { dates: [new Date(start.getTime())], stepMs: 0, sameTime: 0 };
  const span = end.getTime() - start.getTime();
  const stepMs = span / (count - 1);
  const dates = Array.from({ length: count }, (_, i) => new Date(Math.round(start.getTime() + i * stepMs)));
  let sameTime = 0;
  for (let i = 1; i < dates.length; i++) {
    if (Math.floor(dates[i].getTime() / 1000) === Math.floor(dates[i - 1].getTime() / 1000)) {
      sameTime++;
    }
  }
  return { dates, stepMs, sameTime };
}

export function outputName(filename) {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return `${filename}_datada`;
  return `${filename.slice(0, dot)}_datada${filename.slice(dot)}`;
}

export function timestampForFile(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function toCsv(headers, rows) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '\uFEFF' + [headers.map(esc).join(';'), ...rows.map(r => r.map(esc).join(';'))].join('\r\n');
}

export function friendlyError(raw) {
  const msg = String(raw || '');
  const lower = msg.toLowerCase();

  // 1. REGRA PRIORITÁRIA: Falha ao ler o arquivo de origem (antes de permissão de pasta)
  if (
    lower.includes('falha ao ler o arquivo de origem') ||
    lower.includes('could not be read') ||
    lower.includes('notreadableerror') ||
    lower.includes('after a reference to a file was acquired')
  ) {
    return {
      text: 'Não foi possível ler o arquivo de origem selecionado da galeria.',
      tip: 'O Android revogou ou expirou o acesso temporário ao arquivo (comum para itens de álbuns externos/nuvem ou após o navegador ir para segundo plano). Selecione a foto novamente.'
    };
  }

  // 2. Permissão de gravação na pasta de destino
  if (
    lower.includes('permissão') ||
    lower.includes('permission') ||
    lower.includes('notallowederror') ||
    lower.includes('securityerror')
  ) {
    return {
      text: 'Sem permissão para gravar na pasta.',
      tip: 'Escolha a pasta de destino novamente e conceda a permissão.'
    };
  }

  // 3. Espaço em disco / cota
  if (lower.includes('quota') || lower.includes('space') || lower.includes('espaço')) {
    return {
      text: 'Espaço insuficiente no armazenamento do aparelho.',
      tip: 'Libere espaço e tente salvar novamente.'
    };
  }

  // 4. Avisos menores do ExifTool: informativos, não equivalem a formato incompatível.
  if (lower.includes('entries in ifd0 were out of sequence') || lower.includes('minor warning') || lower.includes('aviso menor')) {
    return {
      text: 'O arquivo contém avisos menores na estrutura dos metadados.',
      tip: 'O PhotoChronos tentou preservar os metadados existentes e validar novamente as três datas. Confira os detalhes técnicos se a gravação não for concluída.'
    };
  }

  // 5. Verificação da data gravada
  if (lower.includes('verificação') || lower.includes('não confirmou') || lower.includes('validação da data gravada')) {
    return {
      text: 'Não foi possível confirmar todas as datas gravadas no arquivo.',
      tip: 'O arquivo original foi preservado. Isso pode indicar uma falha de gravação ou leitura dos metadados, não necessariamente um formato incompatível.'
    };
  }

  return {
    text: 'Não foi possível concluir a gravação desta foto.',
    tip: msg ? 'Veja os detalhes técnicos abaixo.' : ''
  };
}
