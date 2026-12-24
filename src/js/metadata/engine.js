import { isJpegName, readJpegDates, patchJpegDates } from './jpegExif.js';
import { readPngMetadataFast, readWebpMetadataFast } from './imageMetaFast.js';

const STALL_MS = 90000;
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

// Identifica o formato pelos bytes reais; nome e MIME podem estar incorretos.
export async function detectImageFormat(file) {
  if (!file || typeof file.slice !== 'function') return null;
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'webp';
  if (bytes.length >= 4) {
    if (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) return 'tiff';
    if (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a) return 'tiff';
  }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp') {
    const brand = String.fromCharCode(...bytes.subarray(8, 12)).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].includes(brand)) return 'heic';
    if (['mif1', 'msf1'].includes(brand)) return 'heif';
  }
  return null;
}

function mimeForFormat(format) {
  switch (format) {
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'png': return 'image/png';
    case 'webp': return 'image/webp';
    case 'heic': case 'heif': return 'image/heic';
    case 'tif': case 'tiff': return 'image/tiff';
    default: return 'application/octet-stream';
  }
}

export function isSupportedImage(file) {
  const format = extensionOf(file.name);
  if (SUPPORTED.has(format)) return true;
  if (file.type && file.type.toLowerCase().startsWith('image/')) {
    const sub = file.type.slice('image/'.length).toLowerCase();
    return SUPPORTED.has(sub === 'jpeg' ? 'jpg' : sub);
  }
  return false;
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

// Leitura independente do GPS pelo ExifTool. Usada apenas pelo diagnóstico PWA
// quando o parser rápido classifica um JPEG como redacted; não grava metadados.
function findExifTag(tags, name) {
  if (!tags || typeof tags !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(tags, name)) return tags[name];
  const suffix = `:${name}`;
  const key = Object.keys(tags).find(candidate => candidate.endsWith(suffix));
  return key ? tags[key] : undefined;
}

export function summarizeExifToolGps(tags) {
  const version = findExifTag(tags, 'GPSVersionID');
  const latRefValue = findExifTag(tags, 'GPSLatitudeRef');
  const lonRefValue = findExifTag(tags, 'GPSLongitudeRef');
  const latValue = findExifTag(tags, 'GPSLatitude');
  const lonValue = findExifTag(tags, 'GPSLongitude');
  const altitudeValue = findExifTag(tags, 'GPSAltitude');
  const normalizeReference = value => {
    const text = String(value ?? '').trim().toUpperCase();
    if (text === 'NORTH') return 'N';
    if (text === 'SOUTH') return 'S';
    if (text === 'EAST') return 'E';
    if (text === 'WEST') return 'W';
    return text;
  };
  const latRef = normalizeReference(latRefValue);
  const lonRef = normalizeReference(lonRefValue);
  const lat = latValue === undefined || latValue === null || latValue === '' ? NaN : Number(latValue);
  const lon = lonValue === undefined || lonValue === null || lonValue === '' ? NaN : Number(lonValue);
  const altitude = altitudeValue === undefined || altitudeValue === null || altitudeValue === '' ? NaN : Number(altitudeValue);
  const hasLatitude = Number.isFinite(lat);
  const hasLongitude = Number.isFinite(lon);
  const hasAltitude = Number.isFinite(altitude);
  const hasLatRef = ['N', 'S'].includes(latRef);
  const hasLonRef = ['E', 'W'].includes(lonRef);
  const hasAnyGpsTag = version !== undefined || latRefValue !== undefined || lonRefValue !== undefined || latValue !== undefined || lonValue !== undefined || altitudeValue !== undefined;
  const coordinatesZero = hasLatitude && hasLongitude && lat === 0 && lon === 0;
  let status = 'incomplete';
  let reason = 'gps-tags-incomplete';
  if (!hasAnyGpsTag) {
    status = 'absent';
    reason = 'no-gps-tags-found-by-exiftool';
  } else if (hasLatitude && hasLongitude && hasLatRef && hasLonRef) {
    status = 'valid';
    reason = 'coordinates-and-references-valid';
  } else if (coordinatesZero && !hasLatRef && !hasLonRef) {
    status = 'redacted';
    reason = 'zero-coordinates-without-valid-references';
  }
  return {
    status,
    reason,
    gpsVersionPresent: version !== undefined,
    hasLatitude,
    hasLongitude,
    hasAltitude,
    hasLatitudeReference: hasLatRef,
    hasLongitudeReference: hasLonRef,
    referencesValid: hasLatRef && hasLonRef,
    coordinatesZero
  };
}

export async function readJpegGpsWithExifTool(file) {
  if (!file || typeof file.slice !== 'function') throw new Error('Arquivo JPEG indisponível para leitura pelo ExifTool.');
  const result = await runExif({
    op: 'parse',
    file,
    args: [
      '-json', '-G1', '-s', '-a',
      '-GPSVersionID', '-GPSLatitudeRef', '-GPSLongitudeRef',
      '-GPSLatitude#', '-GPSLongitude#', '-GPSAltitude#', '-GPSAltitudeRef'
    ]
  });
  return summarizeExifToolGps(parseJsonResult(result));
}

export async function readPhotoMetadata(file) {
  if (!isSupportedImage(file)) {
    throw new Error(`Formato não suportado: ${file.name}`);
  }

  const ext = extensionOf(file.name);
  const detectedFormat = await detectImageFormat(file);
  const actualFormat = detectedFormat || (file.type?.toLowerCase() === 'image/jpeg' ? 'jpg' : file.type?.toLowerCase() === 'image/webp' ? 'webp' : ext);
  let fastError = '';

  if (actualFormat === 'jpg' || actualFormat === 'jpeg') {
    try {
      const fast = await readJpegDates(file);
      if (fast.date) return fast;
      fastError = 'nenhum campo de data foi encontrado na leitura rápida';
    } catch (err) {
      fastError = err?.message || String(err);
    }
  }

  if (actualFormat === 'png') {
    try {
      const pngFast = await readPngMetadataFast(file);
      if (pngFast.date) return { tags: pngFast.tags, date: pngFast.date };
      if (pngFast.scannedAll && !pngFast.sawMetaChunk) {
        return { tags: pngFast.tags, date: null };
      }
      fastError = 'PNG sem data nos chunks iniciais; consultando ExifTool';
    } catch (err) {
      fastError = err?.message || String(err);
    }
  }

  if (actualFormat === 'webp') {
    try {
      const webpFast = await readWebpMetadataFast(file);
      if (webpFast.date) return { tags: webpFast.tags, date: webpFast.date };
      if (webpFast.scannedAll) {
        return { tags: webpFast.tags, date: null };
      }
      fastError = 'WEBP sem data nos chunks iniciais; consultando ExifTool';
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

export function verifyAllThreeExifFields(tags, stamp) {
  if (!tags || typeof tags !== 'object') return false;
  const norm = v => String(v || '').trim().replaceAll('-', ':');
  const dto = norm(tags['EXIF:DateTimeOriginal'] || tags['DateTimeOriginal']);
  const dtd = norm(tags['EXIF:DateTimeDigitized'] || tags['DateTimeDigitized'] || tags['EXIF:CreateDate'] || tags['CreateDate']);
  const dt = norm(tags['EXIF:ModifyDate'] || tags['IFD0:ModifyDate'] || tags['ModifyDate']);
  return dto.startsWith(stamp) && dtd.startsWith(stamp) && dt.startsWith(stamp);
}

export async function writePhotoDate(file, date, onStage = () => {}, { preserveLastModified = false, outputName = null } = {}) {
  if (!isSupportedImage(file)) {
    throw new Error(`Formato não suportado: ${file.name}`);
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error('Data/hora inválida.');
  }
  const detectedFormat = await detectImageFormat(file);
  const actualFormat = detectedFormat || (file.type?.toLowerCase() === 'image/jpeg' ? 'jpg' : file.type?.toLowerCase() === 'image/webp' ? 'webp' : extensionOf(file.name));
  const extension = extensionOf(file.name);
  const equivalentExtension = (extension === 'jpg' || extension === 'jpeg') && detectedFormat === 'jpg' || (extension === 'tif' || extension === 'tiff') && detectedFormat === 'tiff' || (extension === 'heic' || extension === 'heif') && (detectedFormat === 'heic' || detectedFormat === 'heif');
  const formatMismatch = detectedFormat && !equivalentExtension && extension !== detectedFormat;
  const plannedOutputName = String(outputName || file.name);
  const correctedOutputName = formatMismatch
    ? `${plannedOutputName.replace(/\.[^.]*$/, '')}.${detectedFormat}`
    : plannedOutputName;
  const stamp = toExifDate(date);
  const xmpStamp = `${stamp.slice(0, 10).replaceAll(':', '-')}T${stamp.slice(11)}`;
  const targetLastModified =
    preserveLastModified && Number.isFinite(file.lastModified) && file.lastModified > 0
      ? file.lastModified
      : date.getTime();

  const tzMinutes = -date.getTimezoneOffset();
  const tzAbs = Math.abs(tzMinutes);
  const offsetText = `${tzMinutes < 0 ? '-' : '+'}${String(Math.floor(tzAbs / 60)).padStart(2, '0')}:${String(tzAbs % 60).padStart(2, '0')}`;
  let fastError = '';
  if (actualFormat === 'jpg' || actualFormat === 'jpeg') {
    try {
      onStage('write');
      const patched = await patchJpegDates(file, stamp, xmpStamp, mimeForFormat(actualFormat), offsetText);
      if (patched) {
        onStage('verify');
        const check = await readJpegDates(patched);
        if (verifyAllThreeExifFields(check.tags, stamp)) {
          const modified = new File([patched], correctedOutputName, { type: mimeForFormat(actualFormat), lastModified: targetLastModified });
          return { file: modified, date: stamp, outputName: correctedOutputName, warnings: formatMismatch ? `O conteúdo foi identificado como ${actualFormat.toUpperCase()}; a cópia deve usar a extensão .${detectedFormat}.` : '' };
        }
        fastError = 'a verificação dos 3 campos EXIF (DateTimeOriginal, DateTimeDigitized, DateTime) falhou';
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
      writeArgs: ['-m'],
      tags: {
        DateTimeOriginal: stamp,
        DateTimeDigitized: stamp,
        CreateDate: stamp,
        ModifyDate: stamp,
        'XMP:DateCreated': xmpStamp,
        'XMP:CreateDate': xmpStamp,
        'XMP:ModifyDate': xmpStamp
      }
    });
    if (!result?.success || !result.data) {
      throw new Error(result?.error || `Não foi possível gravar metadados em ${file.name}`);
    }
    const bytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
    const modified = new File([bytes], correctedOutputName, {
      type: mimeForFormat(actualFormat) || file.type || mimeFor(file.name),
      lastModified: targetLastModified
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
    const mismatchWarning = formatMismatch ? `O conteúdo foi identificado como ${actualFormat.toUpperCase()}; a cópia deve usar a extensão .${detectedFormat}.` : '';
    return { file: modified, date: stamp, outputName: correctedOutputName, warnings: [result.warnings, mismatchWarning].filter(Boolean).join(' ') };
  } catch (err) {
    const error = normalizeWasmError(err);
    if (fastError) error.message += ` (gravação direta JPEG: ${fastError})`;
    throw error;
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
