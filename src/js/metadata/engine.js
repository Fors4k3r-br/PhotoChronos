import { isJpegName, readJpegDates, patchJpegDates } from './jpegExif.js';

// Todas as chamadas ao ExifTool passam por uma fila (uma por vez). O worker é reaproveitado
// por algumas fotos (evita baixar/compilar o WASM de 27 MB a cada operação) e é recriado
// após qualquer erro ou travamento, para nunca reutilizar uma instância corrompida.
const STALL_MS = 90000; // sem nenhuma atividade do worker
const MAX_OPS_PER_WORKER = 6;
let queue = Promise.resolve();
let worker = null;
let opsInWorker = 0;
let listener = () => {};

export function setEngineListener(fn) {
  listener = typeof fn === 'function' ? fn : () => {};
}

function killWorker() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  opsInWorker = 0;
}

function getWorker() {
  if (!worker || opsInWorker >= MAX_OPS_PER_WORKER) {
    killWorker();
    worker = new Worker(new URL('./exif.worker.js', import.meta.url), { type: 'module' });
  }
  opsInWorker++;
  return worker;
}

function runInWorker(payload) {
  return new Promise((resolve, reject) => {
    const w = getWorker();
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      w.onmessage = null;
      w.onerror = null;
    };
    const fail = err => {
      cleanup();
      killWorker();
      reject(err);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => fail(new Error('O motor do ExifTool parou de responder (sem atividade por 90 s).')),
        STALL_MS
      );
    };
    w.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress') {
        listener(m);
        arm();
        return;
      }
      cleanup();
      if (m.ok) {
        resolve(m.result);
      } else {
        killWorker();
        reject(new Error(m.error));
      }
    };
    w.onerror = e => fail(new Error(e.message || 'Falha ao iniciar o worker do ExifTool.'));
    arm();
    w.postMessage(payload);
  });
}

function runExif(payload) {
  const job = queue.then(async () => {
    try {
      return await runInWorker(payload);
    } catch (first) {
      // Uma nova tentativa, já com worker e instância limpos.
      return await runInWorker(payload).catch(() => {
        throw first;
      });
    }
  });
  queue = job.catch(() => {});
  return job;
}

const SUPPORTED = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'tif', 'tiff', 'webp']);

export function extensionOf(name) {
  return (name.split('.').pop() || '').toLowerCase();
}

export function isSupportedImage(file) {
  return SUPPORTED.has(extensionOf(file.name));
}

function normalizeWasmError(err) {
  const msg = err?.message || String(err || 'Erro desconhecido');
  if (msg.includes('expected magic word 00 61 73 6d') || msg.includes('3c 21 44 4f')) {
    return new Error(
      'O ficheiro WebAssembly (WASM) do ExifTool devolveu HTML em vez do binário WASM. Verifique o caminho base (base) no vite.config.js e o cache do navegador/Service Worker.'
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

function parseJsonResult(result) {
  if (!result?.success) {
    throw new Error(result?.error || 'Falha ao ler metadados.');
  }
  if (typeof result.data === 'string') {
    const trimmed = result.data.trim();
    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
      throw normalizeWasmError(new Error('Resposta HTML recebida ao carregar recurso WASM.'));
    }
    try {
      return JSON.parse(trimmed)[0] || {};
    } catch {
      throw new Error('O motor retornou metadados em formato inesperado.');
    }
  }
  if (Array.isArray(result.data)) return result.data[0] || {};
  return result.data || {};
}

export async function readPhotoMetadata(file) {
  if (!isSupportedImage(file)) {
    throw new Error(`Formato não suportado: ${file.name}`);
  }

  // JPEG usa primeiro o leitor leve. O ExifTool só entra quando o bloco está
  // incompleto/fora do padrão ou quando a leitura rápida não encontra uma data.
  let fastError = '';
  if (isJpegName(file.name)) {
    try {
      const fast = await readJpegDates(file);
      if (fast.date) return fast;
      fastError = 'nenhum campo de data foi encontrado na leitura rápida';
    } catch (err) {
      fastError = err?.message || String(err);
    }
  }

  try {
    const result = await runExif({
      op: 'parse',
      file,
      args: [
        '-json', '-G1', '-s', '-a',
        '-DateTimeOriginal', '-DateTimeDigitized', '-CreateDate', '-ModifyDate',
        '-SubSecTimeOriginal', '-OffsetTimeOriginal', '-OffsetTimeDigitized',
        '-XMP:DateCreated', '-XMP:CreateDate', '-XMP:ModifyDate',
        '-FileType', '-ImageWidth', '-ImageHeight'
      ]
    });
    const tags = parseJsonResult(result);
    const date =
      tags['EXIF:DateTimeOriginal'] || tags['DateTimeOriginal'] ||
      tags['EXIF:DateTimeDigitized'] || tags['DateTimeDigitized'] ||
      tags['EXIF:CreateDate'] || tags['CreateDate'] ||
      tags['XMP:DateCreated'] || tags['XMP:CreateDate'] ||
      tags['IFD0:ModifyDate'] || tags['ModifyDate'] || tags['XMP:ModifyDate'] || null;
    return { tags, date: date ? String(date) : null };
  } catch (err) {
    const error = normalizeWasmError(err);
    if (fastError) error.message += ` (leitura rápida: ${fastError})`;
    throw error;
  }
}

function toExifDate(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export async function writePhotoDate(file, date, onStage = () => {}) {
  if (!isSupportedImage(file)) {
    throw new Error(`Formato não suportado: ${file.name}`);
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error('Data/hora inválida.');
  }
  const stamp = toExifDate(date);
  const xmpStamp = `${stamp.slice(0, 10).replaceAll(':', '-')}T${stamp.slice(11)}`;

  const tzMinutes = -date.getTimezoneOffset();
  const tzAbs = Math.abs(tzMinutes);
  const offsetText = `${tzMinutes < 0 ? '-' : '+'}${String(Math.floor(tzAbs / 60)).padStart(2, '0')}:${String(tzAbs % 60).padStart(2, '0')}`;
  let fastError = '';
  if (isJpegName(file.name)) {
    try {
      onStage('write');
      const patched = await patchJpegDates(file, stamp, xmpStamp, file.type || mimeFor(file.name), offsetText);
      if (patched) {
        onStage('verify');
        const check = await readJpegDates(patched);
        if (check.date && String(check.date).startsWith(stamp)) {
          const modified = new File([patched], file.name, { type: patched.type, lastModified: date.getTime() });
          return { file: modified, date: stamp, warnings: '' };
        }
        fastError = 'a verificação da data gravada falhou';
      } else {
        fastError = 'bloco EXIF sem espaço para as datas';
      }
    } catch (err) {
      fastError = err?.message || String(err);
    }
  }

  try {
    onStage('write');
    const result = await runExif({
      op: 'write',
      file,
      tags: {
        AllDates: stamp,
        'XMP:DateCreated': xmpStamp,
        'XMP:CreateDate': xmpStamp,
        'XMP:ModifyDate': xmpStamp
      }
    });
    if (!result?.success || !result.data) {
      throw new Error(result?.error || `Não foi possível gravar metadados em ${file.name}`);
    }
    const bytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
    const modified = new File([bytes], file.name, {
      type: file.type || mimeFor(file.name),
      lastModified: date.getTime()
    });
    onStage('verify');
    const check = await readPhotoMetadata(modified);
    const verified =
      check.date && String(check.date).replaceAll('-', ':').startsWith(stamp);
    if (!verified) {
      throw new Error(
        `A validação da data gravada falhou em ${file.name}. O arquivo original foi preservado.`
      );
    }
    return { file: modified, date: stamp, warnings: result.warnings || '' };
  } catch (err) {
    throw normalizeWasmError(err);
  }
}

export function mimeFor(name) {
  switch (extensionOf(name)) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'heic':
    case 'heif':
      return 'image/heic';
    case 'tif':
    case 'tiff':
      return 'image/tiff';
    case 'webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}
