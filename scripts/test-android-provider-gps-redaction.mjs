import assert from 'node:assert/strict';
import { detectProviderGpsRedaction, sha256Hex, shouldAcceptAndroidPwaReadbackLimitation } from '../src/js/metadata/saveWriteTrace.js';
import { readJpegGps } from '../src/js/metadata/jpegExif.js';

// Fixture autocontida com GPS válido (S/W) e duas tags de referência inline.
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

// Redação do provedor: zera somente os valores das tags GPS, mantém tamanho/IFD.
const redactedBytes = Buffer.from(sourceBytes);
redactedBytes[expectedGps.latRefByteOffset] = 0;
redactedBytes[expectedGps.lonRefByteOffset] = 0;
const tiffBase = 12;
for (const offset of [86, 110]) redactedBytes.fill(0, tiffBase + offset, tiffBase + offset + 24);
const redacted = asBlob(redactedBytes);
assert.equal((await readJpegGps(redacted)).status, 'redacted');

const expectedHash = await sha256Hex(sourceBytes);
const traces = { expectedHash, payloadHash: expectedHash, originalReadHash: await sha256Hex(redactedBytes), reopenedReadHash: await sha256Hex(redactedBytes) };
const detected = await detectProviderGpsRedaction(expected, redacted, traces);
assert.equal(detected.detected, true, JSON.stringify(detected));
assert.equal(detected.reason, 'android-provider-gps-redaction');
const differingOffsets = [];
for (let i = 0; i < sourceBytes.length; i++) {
  if (sourceBytes[i] !== redactedBytes[i]) differingOffsets.push(i);
}
assert.equal(detected.firstDifferingOffset, differingOffsets[0]);
assert.equal(detected.firstDifferingOffset, expectedGps.latRefByteOffset);
assert.equal(detected.lastDifferingOffset, differingOffsets[differingOffsets.length - 1]);

// Divergência fora do GPS não é classificada como redação de localização.
const corruptedBytes = Buffer.from(redactedBytes);
corruptedBytes[sourceBytes.length - 10] ^= 0x01;
assert.equal((await detectProviderGpsRedaction(expected, asBlob(corruptedBytes), traces)).detected, false);
// Payload divergente também não é redação do provedor.
assert.equal((await detectProviderGpsRedaction(expected, redacted, { ...traces, payloadHash: 'different' })).detected, false);
// Leituras divergentes entre si não são redação consistente do provedor.
assert.equal((await detectProviderGpsRedaction(expected, redacted, { ...traces, reopenedReadHash: expectedHash })).detected, false);

assert.equal(shouldAcceptAndroidPwaReadbackLimitation('android-pwa', true), true);
assert.equal(shouldAcceptAndroidPwaReadbackLimitation('android-apk', true), false);
assert.equal(shouldAcceptAndroidPwaReadbackLimitation('desktop-pwa', true), false);
assert.equal(shouldAcceptAndroidPwaReadbackLimitation('android-pwa', false), false);
assert.equal((await detectProviderGpsRedaction(expected, redacted, { ...traces, originalReadHash: null })).detected, true);
console.log('OK: detecta redação de GPS, aceita leitura limitada apenas no Android PWA e rejeita corrupção genérica/payload divergente.');


