// Todas as chamadas ao ExifTool passam por uma fila (uma por vez) e rodam em um Worker novo.
const TIMEOUT_MS = 120000;
let queue = Promise.resolve();

function runInWorker(payload) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./exif.worker.js', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error('Tempo esgotado ao processar o arquivo.'));
    }, TIMEOUT_MS);
    const done = fn => value => {
      clearTimeout(timer);
      worker.terminate();
      fn(value);
    };
    worker.onmessage = e => (e.data.ok ? done(resolve)(e.data.result) : done(reject)(new Error(e.data.error)));
    worker.onerror = e => done(reject)(new Error(e.message || 'Falha no worker do ExifTool.'));
    worker.postMessage(payload);
  });
}

function runExif(payload) {
  const job = queue.then(async () => {
    try {
      return await runInWorker(payload);
    } catch (first) {
      // Uma nova tentativa, já com instância limpa.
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
  try {
    const result = await runExif({
      op: 'parse',
      file,
      args: [
        '-json',
        '-G1',
        '-s',
        '-a',
        '-DateTimeOriginal',
        '-CreateDate',
        '-ModifyDate',
        '-SubSecTimeOriginal',
        '-OffsetTimeOriginal',
        '-FileType',
        '-ImageWidth',
        '-ImageHeight'
      ]
    });
    const tags = parseJsonResult(result);
    const date =
      tags['EXIF:DateTimeOriginal'] ||
      tags['DateTimeOriginal'] ||
      tags['EXIF:CreateDate'] ||
      tags['CreateDate'] ||
      tags['XMP:DateCreated'] ||
      tags['XMP:CreateDate'] ||
      tags['IFD0:ModifyDate'] ||
      tags['ModifyDate'] ||
      null;
    return { tags, date: date ? String(date) : null };
  } catch (err) {
    throw normalizeWasmError(err);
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
      check.date && String(check.date).replaceAll('-', ':').startsWith(stamp.slice(0, 16));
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
