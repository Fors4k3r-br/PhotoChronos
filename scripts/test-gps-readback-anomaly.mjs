import assert from 'node:assert/strict';
import { readJpegGps } from '../src/js/metadata/jpegExif.js';
import { probeSavedFileReadback } from '../src/js/metadata/gpsReadbackProbe.js';

// Fixture autocontido: o teste não depende de /tmp, arquivos pessoais ou artefatos
// criados por etapas anteriores do CI.
const base = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//wAARCAABAAEDASIAAhEBAxEB/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//2Q==', 'base64');
const tiff = new Uint8Array(160);
const view = new DataView(tiff.buffer);
const u16 = (o, v) => view.setUint16(o, v, true);
const u32 = (o, v) => view.setUint32(o, v, true);
tiff.set([0x49, 0x49]); u16(2, 42); u32(4, 8);
u16(8, 1); u16(10, 0x8825); u16(12, 4); u32(14, 1); u32(18, 26); u32(22, 0);
const gps = 26; u16(gps, 4);
let entry = gps + 2;
for (const [tag, value] of [[1, 'S'], [3, 'W']]) {
  u16(entry, tag); u16(entry + 2, 2); u32(entry + 4, 2);
  tiff[entry + 8] = value.charCodeAt(0); tiff[entry + 9] = 0; entry += 12;
}
for (const [tag, values, offset] of [[2, [22, 1, 0], 86], [4, [45, 1, 0], 110]]) {
  u16(entry, tag); u16(entry + 2, 5); u32(entry + 4, 3); u32(entry + 8, offset); entry += 12;
  values.forEach((value, i) => { u32(offset + i * 8, value); u32(offset + i * 8 + 4, 1); });
}
u32(entry, 0);
const payload = new Uint8Array(6 + tiff.length);
payload.set([69, 120, 105, 102, 0, 0]); payload.set(tiff, 6);
const segment = new Uint8Array(4 + payload.length);
segment.set([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255]);
segment.set(payload, 4);
const sourceBytes = Buffer.concat([base.subarray(0, 2), Buffer.from(segment), base.subarray(2)]);
const asBlob = bytes => new Blob([bytes], { type: 'image/jpeg' });
const expected = asBlob(sourceBytes);
const expectedGps = await readJpegGps(expected);
assert.equal(expectedGps.status, 'valid');
assert.equal(expectedGps.latRef, 'S');
assert.equal(expectedGps.lonRef, 'W');

const anomalyBytes = Buffer.from(sourceBytes);
anomalyBytes[expectedGps.latRefByteOffset] = 0;
anomalyBytes[expectedGps.lonRefByteOffset] = 0;
const exactProbe = await probeSavedFileReadback(expected, expected);
assert.equal(exactProbe.verified, true, JSON.stringify(exactProbe));
assert.equal(exactProbe.verifiedBy, 'blob-arrayBuffer');
const nulReferenceProbe = await probeSavedFileReadback(expected, asBlob(anomalyBytes));
assert.equal(nulReferenceProbe.verified, false, JSON.stringify(nulReferenceProbe));
assert.equal(nulReferenceProbe.status, 'inconclusive');
assert.equal(nulReferenceProbe.reads.length, 3);
assert.ok(nulReferenceProbe.reads.every(read => read.matches === false));

const otherMismatchBytes = Buffer.from(anomalyBytes);
otherMismatchBytes[100] ^= 0x01;
const unrelatedProbe = await probeSavedFileReadback(expected, asBlob(otherMismatchBytes));
assert.equal(unrelatedProbe.verified, false);
assert.equal(unrelatedProbe.status, 'inconclusive');

console.log('OK: fixture JPEG autocontido; probe confirma leitura byte a byte exata e rejeita referências GPS zeradas ou qualquer outra divergência.');
