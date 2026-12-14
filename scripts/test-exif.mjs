import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { verifyAllThreeExifFields } from '../src/js/metadata/engine.js';
import { patchJpegDates, readJpegDates } from '../src/js/metadata/jpegExif.js';

// JPEG 1x1 de referência; o trecho comprimido é comparado byte a byte após a gravação.
const JPEG_BASE64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIRAxEAPwD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAwE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAwE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==';
const baseJpeg = Buffer.from(JPEG_BASE64, 'base64');
const stamp = '2026:12:14 10:20:30';
const xmpStamp = '2026-12-14T10:20:30';

function makeExifJpeg({ endian = 'II', includeOriginal = true, includeDigitized = true, includeModify = true, reverseIfd = false } = {}) {
  const le = endian === 'II';
  const u16 = (b, o, v) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(o, v, le);
  const u32 = (b, o, v) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v, le);
  const enc = new TextEncoder();
  const tiff = new Uint8Array(256);
  tiff.set(enc.encode(endian), 0); u16(tiff, 2, 42); u32(tiff, 4, 8);
  const dates = [];
  let cursor = 8;
  const ifd0Entries = [];
  if (includeModify) ifd0Entries.push({ tag: 0x0132, value: 0 });
  ifd0Entries.push({ tag: 0x8769, pointer: true });
  if (reverseIfd) ifd0Entries.reverse();
  u16(tiff, cursor, ifd0Entries.length);
  const ifd0Start = cursor; cursor += 2;
  for (const e of ifd0Entries) {
    u16(tiff, cursor, e.tag); u16(tiff, cursor + 2, e.pointer ? 4 : 2); u32(tiff, cursor + 4, 1);
    e.entryOffset = cursor;
    if (!e.pointer) dates.push(e);
    cursor += 12;
  }
  u32(tiff, cursor, 0); cursor += 4;
  const exifOffset = cursor;
  const exifEntries = [];
  if (includeOriginal) exifEntries.push({ tag: 0x9003 });
  if (includeDigitized) exifEntries.push({ tag: 0x9004 });
  u16(tiff, cursor, exifEntries.length); cursor += 2;
  for (const e of exifEntries) { u16(tiff, cursor, e.tag); u16(tiff, cursor + 2, 2); u32(tiff, cursor + 4, 20); e.entryOffset = cursor; cursor += 12; }
  u32(tiff, cursor, 0); cursor += 4;
  for (const e of ifd0Entries) if (e.pointer) u32(tiff, e.entryOffset + 8, exifOffset);
  for (const e of dates.concat(exifEntries)) {
    const off = cursor; u32(tiff, e.entryOffset + 8, off);
    const value = enc.encode(stamp + '\0'); tiff.set(value, off); cursor += 20;
  }
  const used = tiff.slice(0, cursor);
  const payload = new Uint8Array(6 + used.length); payload.set(enc.encode('Exif\0\0')); payload.set(used, 6);
  const segment = new Uint8Array(4 + payload.length); segment.set([0xff, 0xe1]); segment[2] = (payload.length + 2) >> 8; segment[3] = (payload.length + 2) & 255; segment.set(payload, 4);
  return new Uint8Array([...baseJpeg.slice(0, 2), ...segment, ...baseJpeg.slice(2)]);
}

function jpegScanData(bytes) {
  for (let i = 2; i + 1 < bytes.length; i++) if (bytes[i] === 0xff && bytes[i + 1] === 0xda) return bytes.slice(i);
  throw new Error('JPEG fixture sem marcador SOS');
}

const cases = [
  ['sem EXIF', new Uint8Array(baseJpeg)],
  ['little-endian, IFD fora de ordem e sem DateTimeDigitized', makeExifJpeg({ endian: 'II', includeDigitized: false, reverseIfd: true })],
  ['big-endian', makeExifJpeg({ endian: 'MM', reverseIfd: true })],
  ['EXIF completo', makeExifJpeg({ includeOriginal: true, includeDigitized: true, includeModify: true })]
];

// Confirma que a integração do ExifTool encaminha -m via options.args até writeMetadata.
const engineSource = await readFile(new URL('./../src/js/metadata/engine.js', import.meta.url), 'utf8');
const workerSource = await readFile(new URL('./../src/js/metadata/exif.worker.js', import.meta.url), 'utf8');
assert.match(engineSource, /writeArgs:\s*\['-m'\]/);
assert.match(workerSource, /writeMetadata\(file, tags, \{ fetch: wasmFetch, args: writeArgs \}\)/);

// Regressão da chave retornada pelo leitor rápido e compatibilidade com os aliases antigos.
assert.equal(verifyAllThreeExifFields({ 'EXIF:DateTimeOriginal': stamp, 'EXIF:DateTimeDigitized': stamp, 'EXIF:ModifyDate': stamp }, stamp), true);
assert.equal(verifyAllThreeExifFields({ 'EXIF:DateTimeOriginal': stamp, 'EXIF:DateTimeDigitized': stamp, 'IFD0:ModifyDate': stamp }, stamp), true);
assert.equal(verifyAllThreeExifFields({ 'EXIF:DateTimeOriginal': stamp, 'EXIF:DateTimeDigitized': stamp, 'ModifyDate': stamp }, stamp), true);

for (const [name, bytes] of cases) {
  const original = new File([bytes], `${name.replaceAll(/[^a-z0-9]+/gi, '_')}.jpg`, { type: 'image/jpeg' });
  const patched = await patchJpegDates(original, stamp, xmpStamp, 'image/jpeg', '+00:00');
  assert.ok(patched, `${name}: patch JPEG não retornou arquivo`);
  const readback = await readJpegDates(patched);
  assert.equal(verifyAllThreeExifFields(readback.tags, stamp), true, `${name}: datas não confirmadas`);
  assert.deepEqual(jpegScanData(new Uint8Array(await patched.arrayBuffer())), jpegScanData(bytes), `${name}: dados JPEG comprimidos foram alterados`);
}

console.log(`OK: ${cases.length} fixtures JPEG, aliases EXIF/IFD0 e integridade do fluxo JPEG comprimido.`);
