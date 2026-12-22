// Leitura e gravação rápida de datas em JPEG, em JavaScript puro (sem WASM).
// Os campos de data do EXIF têm tamanho fixo (20 bytes), então são alterados no próprio
// lugar: nada é recomprimido e o restante do arquivo (miniatura, MakerNote, pixels) fica
// idêntico. A leitura rápida cobre 192 KB; se os segmentos não couberem, o ExifTool assume.

const HEAD_BYTES = 2097152; // 2 MB: cobre blocos ICC/APP/MPF/GainMap extensos antes do EXIF
const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\0';
const TAG = {
  ModifyDate: 0x0132,
  ExifIFD: 0x8769,
  DateTimeOriginal: 0x9003,
  CreateDate: 0x9004,
  OffsetTime: 0x9010,
  OffsetTimeOriginal: 0x9011,
  OffsetTimeDigitized: 0x9012
};
const DATE_FIELDS = ['ModifyDate', 'DateTimeOriginal', 'CreateDate'];
const OFFSET_FIELDS = ['OffsetTime', 'OffsetTimeOriginal', 'OffsetTimeDigitized'];

export function isJpegName(name) {
  return /\.jpe?g$/i.test(name || '');
}

async function readHead(file, maxBytes = HEAD_BYTES) {
  return new Uint8Array(await file.slice(0, maxBytes).arrayBuffer());
}

async function readHeadWithSegments(file) {
  let bytes = await readHead(file, HEAD_BYTES);
  try {
    return { bytes, segments: scanSegments(bytes, file.size) };
  } catch (err) {
    // O EXIF pode estar depois de grandes segmentos APP/MPF/GainMap.
    // Só amplia a leitura quando o trecho inicial não alcançou o SOS.
    if (bytes.length < file.size) {
      bytes = await readHead(file, file.size);
      return { bytes, segments: scanSegments(bytes, file.size) };
    }
    throw err;
  }
}

function latin1(bytes, start, end) {
  let out = '';
  for (let i = start; i < end; i += 8192) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(end, i + 8192)));
  }
  return out;
}

function scanSegments(bytes, fileSize = bytes.length) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Arquivo não é um JPEG válido.');
  let tiff = -1;
  let exifSeg = null;
  let xmp = null;
  let insertAt = 2;
  let i = 2;
  let reachedImageData = false;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xda || marker === 0xd9) { reachedImageData = true; break; }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    const start = i + 4;
    const end = i + 2 + length;
    if (length < 2 || end > bytes.length) break;
    if (marker === 0xe0 && i === 2) insertAt = end; // após o APP0/JFIF
    if (marker === 0xe1) {
      if (tiff < 0 && latin1(bytes, start, start + 6) === 'Exif\0\0') {
        tiff = start + 6;
        exifSeg = { start: i, end };
      } else if (!xmp && latin1(bytes, start, start + XMP_HEADER.length) === XMP_HEADER) {
        xmp = { start: start + XMP_HEADER.length, end };
      }
    }
    i = end;
  }
  if (!reachedImageData) {
    if (bytes.length < fileSize) throw new Error('Os metadados JPEG ultrapassam o limite da leitura rápida; será usado o ExifTool.');
    throw new Error('Estrutura JPEG incompleta ou inválida; será usado o ExifTool.');
  }
  return { tiff, xmp, exifSeg, insertAt };
}

function parseTiff(bytes, tiff) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = latin1(bytes, tiff, tiff + 2);
  if (order !== 'II' && order !== 'MM') throw new Error('Cabeçalho EXIF inválido.');
  const le = order === 'II';
  const u16 = o => view.getUint16(o, le);
  const u32 = o => view.getUint32(o, le);
  if (u16(tiff + 2) !== 42) throw new Error('Cabeçalho TIFF inválido.');

  const fields = {}; // nome -> { offset, ok }
  const readIfd = (ifdOffset, wanted) => {
    const base = tiff + ifdOffset;
    if (base + 2 > bytes.length) throw new Error('IFD fora do trecho lido.');
    const count = u16(base);
    let exifPointer = null;
    for (let n = 0; n < count; n++) {
      const entry = base + 2 + n * 12;
      if (entry + 12 > bytes.length) throw new Error('IFD truncado.');
      const tag = u16(entry);
      const type = u16(entry + 2);
      const items = u32(entry + 4);
      if (tag === TAG.ExifIFD) exifPointer = u32(entry + 8);
      const name = wanted[tag];
      if (name && type === 2 && items === (OFFSET_FIELDS.includes(name) ? 7 : 20)) {
        const offset = tiff + u32(entry + 8);
        if (offset + 20 <= bytes.length) fields[name] = offset;
      }
    }
    return exifPointer;
  };

  const exifPointer = readIfd(u32(tiff + 4), { [TAG.ModifyDate]: 'ModifyDate' });
  if (exifPointer) {
    readIfd(exifPointer, {
      [TAG.DateTimeOriginal]: 'DateTimeOriginal',
      [TAG.CreateDate]: 'CreateDate',
      [TAG.OffsetTime]: 'OffsetTime',
      [TAG.OffsetTimeOriginal]: 'OffsetTimeOriginal',
      [TAG.OffsetTimeDigitized]: 'OffsetTimeDigitized'
    });
  }
  return fields;
}

const validExifDate = s => /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(s) && !s.startsWith('0000');


// Lê o IFD GPS sem depender do ExifTool. Não confunde coordenadas legítimas
// em 0° com redação: referências N/S e E/W válidas preservam a semântica.
function parseJpegGps(bytes, tiff) {
  if (tiff < 0) return { status: 'absent', reason: 'no-exif' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = latin1(bytes, tiff, tiff + 2);
  if (order !== 'II' && order !== 'MM') return { status: 'unknown', reason: 'invalid-byte-order' };
  const le = order === 'II';
  const u16 = o => o >= 0 && o + 2 <= bytes.length ? view.getUint16(o, le) : null;
  const u32 = o => o >= 0 && o + 4 <= bytes.length ? view.getUint32(o, le) : null;
  const s32 = o => o >= 0 && o + 4 <= bytes.length ? view.getInt32(o, le) : null;
  if (u16(tiff + 2) !== 42) return { status: 'unknown', reason: 'invalid-tiff' };
  const ifd0 = tiff + (u32(tiff + 4) ?? 0);
  const count = u16(ifd0);
  if (count == null) return { status: 'unknown', reason: 'truncated-ifd0' };
  let gpsOffset = null;
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > bytes.length) return { status: 'unknown', reason: 'truncated-ifd0-entry' };
    if (u16(entry) === 0x8825) {
      if (u16(entry + 2) !== 4 || u32(entry + 4) !== 1) return { status: 'unknown', reason: 'invalid-gps-pointer' };
      gpsOffset = tiff + (u32(entry + 8) ?? 0);
      break;
    }
  }
  if (gpsOffset == null) return { status: 'absent', reason: 'no-gps-ifd' };
  const gpsCount = u16(gpsOffset);
  if (gpsCount == null || gpsOffset + 2 + gpsCount * 12 > bytes.length) return { status: 'unknown', reason: 'truncated-gps-ifd' };

  const values = new Map();
  let latRefByteOffset = null;
  let lonRefByteOffset = null;
  for (let i = 0; i < gpsCount; i++) {
    const entry = gpsOffset + 2 + i * 12;
    const tag = u16(entry), type = u16(entry + 2), items = u32(entry + 4);
    const valueOrOffset = u32(entry + 8);
    if (tag === 0x0000 && type === 1 && items === 4) {
      values.set(tag, Array.from(bytes.subarray(entry + 8, entry + 12)));
    } else if ((tag === 0x0001 || tag === 0x0003) && type === 2 && items >= 2) {
      const start = tiff + valueOrOffset;
      const refOffset = items <= 4 ? entry + 8 : start;
      if (items <= 4) values.set(tag, latin1(bytes, entry + 8, entry + 8 + items).replace(/\0/g, '').trim());
      else if (start >= tiff && start + items <= bytes.length) values.set(tag, latin1(bytes, start, start + items).replace(/\0/g, '').trim());
      if (tag === 0x0001) latRefByteOffset = refOffset;
      if (tag === 0x0003) lonRefByteOffset = refOffset;
    } else if ((tag === 0x0002 || tag === 0x0004 || tag === 0x0006) && (type === 5 || type === 10) && items === (tag === 0x0006 ? 1 : 3)) {
      const start = tiff + valueOrOffset;
      if (start >= tiff && start + items * 8 <= bytes.length) {
        const rationals = [];
        for (let j = 0; j < items; j++) {
          const numerator = type === 10 ? s32(start + j * 8) : u32(start + j * 8);
          const denominator = type === 10 ? s32(start + j * 8 + 4) : u32(start + j * 8 + 4);
          rationals.push(denominator ? numerator / denominator : null);
        }
        values.set(tag, rationals);
      }
    } else if (tag === 0x0005 && type === 1 && items === 1) {
      values.set(tag, bytes[entry + 8]);
    }
  }

  const version = values.get(0x0000);
  const latRef = values.get(0x0001) || '';
  const lat = values.get(0x0002);
  const lonRef = values.get(0x0003) || '';
  const lon = values.get(0x0004);
  const altitude = values.get(0x0006);
  const allZeroOrInvalid = arr => Array.isArray(arr) && arr.length > 0 && arr.every(v => v === 0 || v === null);
  const coordinatesZero = allZeroOrInvalid(lat) && allZeroOrInvalid(lon) && (!altitude || allZeroOrInvalid(altitude));
  const refsMissing = !['N', 'S'].includes(latRef.toUpperCase()) && !['E', 'W'].includes(lonRef.toUpperCase());
  const bothRefsMissing = !latRef && !lonRef;
  const refsInvalid = (!!latRef && !['N', 'S'].includes(latRef.toUpperCase())) || (!!lonRef && !['E', 'W'].includes(lonRef.toUpperCase()));

  // GPSVersionID zerado, isoladamente, não prova que as coordenadas foram apagadas.
  // Alguns arquivos podem ter versão inválida/zerada e ainda conservar latitude,
  // longitude e referências válidas. Só classifica como redação quando os dados
  // de posição também estão zerados/inválidos e as referências foram apagadas.
  if (coordinatesZero && (bothRefsMissing || refsInvalid)) {
    return { status: 'redacted', reason: 'coordinates-and-references-zero', version, latRef, lat, lonRef, lon, altitude, latRefByteOffset, lonRefByteOffset };
  }
  if (['N', 'S'].includes(latRef.toUpperCase()) && ['E', 'W'].includes(lonRef.toUpperCase()) && lat?.length === 3 && lon?.length === 3 && lat.every(Number.isFinite) && lon.every(Number.isFinite)) {
    return { status: 'valid', version, latRef, lat, lonRef, lon, altitude, latRefByteOffset, lonRefByteOffset };
  }
  return { status: 'unknown', reason: refsMissing ? 'gps-fields-incomplete' : 'gps-fields-inconsistent', version, latRef, lat, lonRef, lon, altitude, latRefByteOffset, lonRefByteOffset };
}

export async function readJpegGps(file) {
  const { bytes, segments: { tiff } } = await readHeadWithSegments(file);
  return parseJpegGps(bytes, tiff);
}

export async function readJpegDates(file) {
  const { bytes, segments: { tiff, xmp } } = await readHeadWithSegments(file);
  const tags = {};
  if (tiff >= 0) {
    const fields = parseTiff(bytes, tiff);
    for (const [name, offset] of Object.entries(fields)) {
      if (!DATE_FIELDS.includes(name)) continue;
      const text = latin1(bytes, offset, offset + 19);
      if (validExifDate(text)) tags[`EXIF:${name}`] = text;
    }
  }
  if (xmp) {
    const text = latin1(bytes, xmp.start, xmp.end);
    const m = text.match(/(?:CreateDate|DateCreated|DateTimeOriginal)\s*(?:=\s*"|>\s*)(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})/);
    if (m) tags['XMP:DateCreated'] = `${m[1].replaceAll('-', ':')} ${m[2]}`;
  }
  const date =
    tags['EXIF:DateTimeOriginal'] || tags['EXIF:CreateDate'] || tags['XMP:DateCreated'] || tags['EXIF:ModifyDate'] || null;
  return { tags, date, gps: parseJpegGps(bytes, tiff) };
}

// Reconstrói o bloco TIFF acrescentando (no fim) os campos de data. Os dados já existentes
// ficam nos mesmos deslocamentos, então MakerNote e demais tags continuam válidos.
function rebuildTiff(tiffIn, stamp, offsetText) {
  let base = tiffIn;
  if (!base) {
    base = new Uint8Array(14);
    base.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]); // 'II', 42, IFD0 em 8 (vazio)
  }
  const le = latin1(base, 0, 2) !== 'MM';
  if (latin1(base, 0, 2) !== 'II' && !(!le)) throw new Error('Cabeçalho EXIF inválido.');
  const buf = new Uint8Array(base.length + 4096);
  buf.set(base);
  const dv = new DataView(buf.buffer);
  let end = base.length;
  const align = () => { if (end % 2) end++; };
  const tagOf = e => (le ? e[0] | (e[1] << 8) : (e[0] << 8) | e[1]);

  const readIfd = offset => {
    if (offset < 8 || offset + 2 > base.length) throw new Error('IFD inválido.');
    const n = dv.getUint16(offset, le);
    if (offset + 2 + n * 12 + 4 > base.length) throw new Error('IFD truncado.');
    const entries = [];
    for (let k = 0; k < n; k++) entries.push(buf.slice(offset + 2 + k * 12, offset + 14 + k * 12));
    return { entries, next: dv.getUint32(offset + 2 + n * 12, le) };
  };
  const makeEntry = (tag, type, count, value) => {
    const e = new Uint8Array(12);
    const d = new DataView(e.buffer);
    d.setUint16(0, tag, le);
    d.setUint16(2, type, le);
    d.setUint32(4, count, le);
    d.setUint32(8, value, le);
    return e;
  };
  const writeString = (text = stamp, size = 20) => {
    align();
    const off = end;
    for (let k = 0; k < size - 1; k++) buf[off + k] = text.charCodeAt(k);
    buf[off + size - 1] = 0;
    end += size;
    return off;
  };
  const writeIfd = (entries, next) => {
    entries.sort((x, y) => tagOf(x) - tagOf(y));
    align();
    const off = end;
    dv.setUint16(off, entries.length, le);
    entries.forEach((e, k) => buf.set(e, off + 2 + k * 12));
    dv.setUint32(off + 2 + entries.length * 12, next, le);
    end += 2 + entries.length * 12 + 4;
    return off;
  };

  const ifd0 = readIfd(dv.getUint32(4, le));
  const pointer = ifd0.entries.find(e => tagOf(e) === TAG.ExifIFD);
  let exif = { entries: [], next: 0 };
  if (pointer) exif = readIfd(new DataView(pointer.buffer).getUint32(8, le));
  const drop = [TAG.DateTimeOriginal, TAG.CreateDate, TAG.OffsetTime, TAG.OffsetTimeOriginal, TAG.OffsetTimeDigitized];
  exif.entries = exif.entries.filter(e => !drop.includes(tagOf(e)));
  exif.entries.push(makeEntry(TAG.DateTimeOriginal, 2, 20, writeString()));
  exif.entries.push(makeEntry(TAG.CreateDate, 2, 20, writeString()));
  for (const tag of [TAG.OffsetTime, TAG.OffsetTimeOriginal, TAG.OffsetTimeDigitized]) {
    exif.entries.push(makeEntry(tag, 2, 7, writeString(offsetText, 7)));
  }
  const exifOffset = writeIfd(exif.entries, exif.next);

  ifd0.entries = ifd0.entries.filter(e => tagOf(e) !== TAG.ExifIFD && tagOf(e) !== TAG.ModifyDate);
  ifd0.entries.push(makeEntry(TAG.ExifIFD, 4, 1, exifOffset));
  ifd0.entries.push(makeEntry(TAG.ModifyDate, 2, 20, writeString()));
  dv.setUint32(4, writeIfd(ifd0.entries, ifd0.next), le);
  align();
  return buf.slice(0, end);
}

// Retorna um novo File com as datas gravadas (alterando no lugar ou criando os campos EXIF
// que faltam), ou null se não for possível (o chamador usa o ExifTool).
export async function patchJpegDates(file, stamp, xmpStamp, mime, offsetText = '+00:00') {
  const { bytes, segments: { tiff, xmp, exifSeg, insertAt } } = await readHeadWithSegments(file);
  const work = bytes.slice();

  if (xmp) {
    const text = latin1(work, xmp.start, xmp.end);
    const replaced = text.replace(
      /((?:xmp:(?:CreateDate|ModifyDate|MetadataDate)|photoshop:DateCreated|exif:DateTime(?:Original|Digitized))\s*(?:=\s*"|>\s*))\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/g,
      (_, head) => head + xmpStamp
    );
    if (replaced.length === text.length) {
      for (let k = 0; k < replaced.length; k++) work[xmp.start + k] = replaced.charCodeAt(k);
    }
  }

  const fields = tiff >= 0 ? parseTiff(work, tiff) : {};
  // Só é seguro alterar os valores no próprio lugar quando os três campos
  // obrigatórios já existem. Caso contrário, reconstruímos o TIFF para criar
  // também DateTimeDigitized (EXIF CreateDate), sem deixar a validação parcial.
  if (fields.DateTimeOriginal && fields.CreateDate && fields.ModifyDate) {
    for (const [name, offset] of Object.entries(fields)) {
      if (OFFSET_FIELDS.includes(name)) {
        // O fuso do EXIF deve acompanhar o horário informado (senão a Galeria converte a hora)
        for (let k = 0; k < 6; k++) work[offset + k] = offsetText.charCodeAt(k);
        work[offset + 6] = 0;
      } else {
        for (let k = 0; k < 19; k++) work[offset + k] = stamp.charCodeAt(k);
        work[offset + 19] = 0;
      }
    }
    return new File([work, file.slice(bytes.length)], file.name, { type: mime });
  }

  // EXIF ausente ou incompleto: cria/estende o bloco e garante os três campos.
  const newTiff = rebuildTiff(tiff >= 0 ? work.slice(tiff, exifSeg.end) : null, stamp, offsetText);
  const segmentLength = 2 + 6 + newTiff.length;
  if (segmentLength > 65535) return null;
  const segment = new Uint8Array(2 + segmentLength);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment[2] = segmentLength >> 8;
  segment[3] = segmentLength & 255;
  segment.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
  segment.set(newTiff, 10);
  const cutStart = tiff >= 0 ? exifSeg.start : insertAt;
  const cutEnd = tiff >= 0 ? exifSeg.end : insertAt;
  return new File([work.slice(0, cutStart), segment, work.slice(cutEnd), file.slice(bytes.length)], file.name, {
    type: mime
  });
}
