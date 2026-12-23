import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { classifyGpsReferenceReadbackAnomaly } from '../src/js/metadata/gpsReadbackAnomaly.js';

const sourceBytes = await readFile('/tmp/gps-source.jpg');
const asBlob = bytes => new Blob([bytes], { type: 'image/jpeg' });
const expected = asBlob(sourceBytes);
const expectedGps = await (await import('../src/js/metadata/jpegExif.js')).readJpegGps(expected);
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
otherMismatchBytes[1000] ^= 0x01;
const rejected = await classifyGpsReferenceReadbackAnomaly(expected, asBlob(otherMismatchBytes));
assert.equal(rejected.accepted, false);
assert.equal(rejected.reason, 'non-gps-byte-mismatch');

const oneRefOnlyBytes = Buffer.from(sourceBytes);
oneRefOnlyBytes[expectedGps.latRefByteOffset] = 0;
const oneRefOnly = await classifyGpsReferenceReadbackAnomaly(expected, asBlob(oneRefOnlyBytes));
assert.equal(oneRefOnly.accepted, false);
assert.equal(oneRefOnly.reason, 'unexpected-gps-reference-mismatch-count');

console.log('OK: aceita somente as duas referências GPS S/W convertidas em 0x00; rejeita qualquer outro byte divergente.');
