// Leitura rápida de metadados de data/hora para PNG e WEBP em JavaScript puro,
// evitando carregar o ExifTool WASM (27,7 MB) em capturas de tela e imagens comuns.

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function latin1(bytes, start, end) {
  let out = '';
  for (let i = start; i < end; i += 8192) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(end, i + 8192)));
  }
  return out;
}

function utf8(bytes, start, end) {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(start, end));
}

function normalizeIsoOrExifDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{4})[-:](\d{2})[-:](\d{2})[T\s](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  if (m[1] === '0000') return null;
  return `${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
}

function parseExifTiffBuffer(bytes, tiffOffset) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tiffOffset + 8 > bytes.length) return {};
  const order = latin1(bytes, tiffOffset, tiffOffset + 2);
  if (order !== 'II' && order !== 'MM') return {};
  const le = order === 'II';
  const u16 = o => (o + 2 <= bytes.length ? view.getUint16(o, le) : 0);
  const u32 = o => (o + 4 <= bytes.length ? view.getUint32(o, le) : 0);
  if (u16(tiffOffset + 2) !== 42) return {};

  const tags = {};
  const readIfd = (relOffset, map) => {
    const base = tiffOffset + relOffset;
    if (base + 2 > bytes.length) return null;
    const count = u16(base);
    let exifPtr = null;
    for (let i = 0; i < count; i++) {
      const ent = base + 2 + i * 12;
      if (ent + 12 > bytes.length) break;
      const tag = u16(ent);
      const type = u16(ent + 2);
      const items = u32(ent + 4);
      if (tag === 0x8769) exifPtr = u32(ent + 8);
      const name = map[tag];
      if (name && type === 2 && items >= 19) {
        const off = tiffOffset + u32(ent + 8);
        if (off + 19 <= bytes.length) {
          const val = normalizeIsoOrExifDate(latin1(bytes, off, off + 19));
          if (val) tags[name] = val;
        }
      }
    }
    return exifPtr;
  };

  const exifPtr = readIfd(u32(tiffOffset + 4), { 0x0132: 'IFD0:ModifyDate' });
  if (exifPtr) {
    readIfd(exifPtr, {
      0x9003: 'EXIF:DateTimeOriginal',
      0x9004: 'EXIF:DateTimeDigitized'
    });
  }
  return tags;
}

function parseXmpText(text, tags) {
  const m = text.match(
    /(?:exif:DateTimeOriginal|exif:DateTimeDigitized|xmp:CreateDate|photoshop:DateCreated|xmp:ModifyDate|CreateDate|DateCreated|DateTimeOriginal)\s*(?:=\s*"|>\s*)(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})/
  );
  if (m) {
    const norm = normalizeIsoOrExifDate(m[1]);
    if (norm) tags['XMP:DateCreated'] = norm;
  }
}

export async function readPngMetadataFast(file) {
  const headSize = Math.min(file.size, 524288);
  const head = new Uint8Array(await file.slice(0, headSize).arrayBuffer());
  if (head.length < 8) return { tags: {}, date: null, scannedAll: true, sawMetaChunk: false };
  for (let i = 0; i < 8; i++) {
    if (head[i] !== PNG_SIG[i]) throw new Error('Assinatura PNG inválida.');
  }

  const tags = {};
  let sawEnd = false;
  let sawMetaChunk = false;

  const scanChunks = bytes => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 8;
    while (pos + 12 <= bytes.length) {
      const len = dv.getUint32(pos, false);
      const type = latin1(bytes, pos + 4, pos + 8);
      const dataStart = pos + 8;
      const dataEnd = dataStart + len;
      if (dataEnd + 4 > bytes.length) break;

      if (type === 'IEND') {
        sawEnd = true;
        break;
      }

      if (type === 'eXIf') {
        sawMetaChunk = true;
        Object.assign(tags, parseExifTiffBuffer(bytes, dataStart));
      } else if (type === 'tIME' && len >= 7) {
        sawMetaChunk = true;
        const y = dv.getUint16(dataStart, false);
        const mo = String(bytes[dataStart + 2]).padStart(2, '0');
        const d = String(bytes[dataStart + 3]).padStart(2, '0');
        const h = String(bytes[dataStart + 4]).padStart(2, '0');
        const mi = String(bytes[dataStart + 5]).padStart(2, '0');
        const s = String(bytes[dataStart + 6]).padStart(2, '0');
        const norm = normalizeIsoOrExifDate(`${y}:${mo}:${d} ${h}:${mi}:${s}`);
        if (norm) tags['PNG:ModifyDate'] = norm;
      } else if (type === 'tEXt' || type === 'iTXt') {
        sawMetaChunk = true;
        const rawText = type === 'iTXt' ? utf8(bytes, dataStart, dataEnd) : latin1(bytes, dataStart, dataEnd);
        if (rawText.includes('XML:com.adobe.xmp')) {
          parseXmpText(rawText, tags);
        } else {
          const nul = rawText.indexOf('\0');
          if (nul > 0) {
            const key = rawText.slice(0, nul).trim();
            const val = rawText.slice(nul + 1).replace(/^\0+/, '').trim();
            if (/^(Creation Time|DateTimeOriginal|CreateDate|ModifyDate|date:create|date:modify)$/i.test(key)) {
              const norm = normalizeIsoOrExifDate(val);
              if (norm) tags[`PNG:${key}`] = norm;
            }
          }
        }
      }

      pos = dataEnd + 4;
    }
  };

  scanChunks(head);

  const date =
    tags['EXIF:DateTimeOriginal'] ||
    tags['EXIF:DateTimeDigitized'] ||
    tags['XMP:DateCreated'] ||
    tags['PNG:DateTimeOriginal'] ||
    tags['PNG:CreateDate'] ||
    tags['PNG:Creation Time'] ||
    tags['IFD0:ModifyDate'] ||
    tags['PNG:ModifyDate'] ||
    null;

  return { tags, date, scannedAll: sawEnd || headSize === file.size, sawMetaChunk };
}

export async function readWebpMetadataFast(file) {
  const headSize = Math.min(file.size, 262144);
  const bytes = new Uint8Array(await file.slice(0, headSize).arrayBuffer());
  if (bytes.length < 12) return { tags: {}, date: null, scannedAll: true };
  if (latin1(bytes, 0, 4) !== 'RIFF' || latin1(bytes, 8, 12) !== 'WEBP') {
    throw new Error('Assinatura WEBP inválida.');
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags = {};
  let pos = 12;
  let reachedEnd = false;

  while (pos + 8 <= bytes.length) {
    const fourcc = latin1(bytes, pos, pos + 4);
    const size = dv.getUint32(pos + 4, true);
    const start = pos + 8;
    const end = start + size;
    if (end > bytes.length) break;

    if (fourcc === 'EXIF') {
      const hasHeader = latin1(bytes, start, start + 6) === 'Exif\0\0';
      Object.assign(tags, parseExifTiffBuffer(bytes, hasHeader ? start + 6 : start));
    } else if (fourcc === 'XMP ') {
      parseXmpText(utf8(bytes, start, end), tags);
    }

    pos = end + (size % 2);
    if (pos >= file.size) reachedEnd = true;
  }

  const date =
    tags['EXIF:DateTimeOriginal'] ||
    tags['EXIF:DateTimeDigitized'] ||
    tags['XMP:DateCreated'] ||
    tags['IFD0:ModifyDate'] ||
    null;

  return { tags, date, scannedAll: reachedEnd };
}
