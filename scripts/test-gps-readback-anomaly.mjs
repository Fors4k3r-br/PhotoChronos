import assert from 'node:assert/strict';
import { classifyGpsReferenceReadbackAnomaly } from '../src/js/metadata/gpsReadbackAnomaly.js';
import { readJpegGps } from '../src/js/metadata/jpegExif.js';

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
const accepted = await classifyGpsReferenceReadbackAnomaly(expected, asBlob(anomalyBytes));
assert.equal(accepted.accepted, true, JSON.stringify(accepted));
assert.equal(accepted.mismatchCount, 2);

const otherMismatchBytes = Buffer.from(anomalyBytes);
otherMismatchBytes[100] ^= 0x01;
const rejected = await classifyGpsReferenceReadbackAnomaly(expected, asBlob(otherMismatchBytes));
assert.equal(rejected.accepted, false);
assert.equal(rejected.reason, 'non-gps-byte-mismatch');

const oneRefOnlyBytes = Buffer.from(sourceBytes);
oneRefOnlyBytes[expectedGps.latRefByteOffset] = 0;
const oneRefOnly = await classifyGpsReferenceReadbackAnomaly(expected, asBlob(oneRefOnlyBytes));
assert.equal(oneRefOnly.accepted, false);
assert.equal(oneRefOnly.reason, 'unexpected-gps-reference-mismatch-count');

console.log('OK: fixture JPEG autocontido; aceita somente as duas referências GPS S/W convertidas em 0x00; rejeita qualquer outro byte divergente.');
