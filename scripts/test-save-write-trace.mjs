import assert from 'node:assert/strict';
import { sha256Hex, classifySaveWriteTrace, readGpsReferenceBytes } from '../src/js/metadata/saveWriteTrace.js';

const bytes = new Uint8Array([0xff, 0xd8, 0x53, 0x57, 0xff, 0xd9]);
const hash = await sha256Hex(bytes);
assert.match(hash, /^[a-f0-9]{64}$/);
assert.equal(await sha256Hex(new Blob([bytes])), hash);
assert.equal(classifySaveWriteTrace({ expectedHash: hash, payloadHash: hash, originalReadHash: hash, reopenedReadHash: hash }), 'all-hashes-match');
assert.equal(classifySaveWriteTrace({ expectedHash: hash, payloadHash: 'different' }), 'write-payload-divergence');
assert.equal(classifySaveWriteTrace({ expectedHash: hash, payloadHash: hash, originalReadHash: 'different' }), 'original-handle-read-divergence');
assert.equal(classifySaveWriteTrace({ expectedHash: hash, payloadHash: hash, originalReadHash: 'different', reopenedReadHash: 'different' }), 'both-readbacks-diverge-same-content');
assert.equal(classifySaveWriteTrace({ expectedHash: hash, payloadHash: hash, originalReadHash: 'different', reopenedReadHash: hash }), 'original-handle-read-divergence');
assert.equal(classifySaveWriteTrace({ expectedHash: hash, payloadHash: hash, originalReadHash: hash, reopenedReadHash: 'different' }), 'reopened-read-divergence');
assert.deepEqual(readGpsReferenceBytes(bytes, { latRefByteOffset: 2, lonRefByteOffset: 3 }), {
  latitudeReferenceByteOffset: 2, longitudeReferenceByteOffset: 3,
  latitudeReferenceByte: 0x53, longitudeReferenceByte: 0x57,
  latitudeReferenceHex: '53', longitudeReferenceHex: '57'
});
console.log('OK: SHA-256, classificação das etapas da gravação e captura dos bytes GPS sem coordenadas.');
