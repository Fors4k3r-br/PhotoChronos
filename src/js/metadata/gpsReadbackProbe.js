import { readJpegGps } from './jpegExif.js';

const CHUNK_SIZE = 1024 * 1024;

async function readByArrayBuffer(file) {
  return new Uint8Array(await file.arrayBuffer());
}

async function readByStream(file) {
  if (typeof file.stream !== 'function') throw new Error('stream-unavailable');
  const reader = file.stream().getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  } finally {
    reader.releaseLock?.();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

async function readBySlices(file) {
  const result = new Uint8Array(file.size);
  for (let offset = 0; offset < file.size; offset += CHUNK_SIZE) {
    const part = new Uint8Array(await file.slice(offset, Math.min(file.size, offset + CHUNK_SIZE)).arrayBuffer());
    result.set(part, offset);
  }
  return result;
}

function compareBytes(expected, actual) {
  if (expected.length !== actual.length) return { matches: false, reason: 'size-mismatch', expectedSize: expected.length, actualSize: actual.length };
  for (let i = 0; i < expected.length; i++) {
    if (expected[i] !== actual[i]) return { matches: false, reason: 'byte-mismatch', firstMismatchOffset: i, expectedByte: expected[i], actualByte: actual[i] };
  }
  return { matches: true, reason: null, firstMismatchOffset: null };
}

/**
 * Probes a File returned by File System Access through independent Blob read APIs.
 * It never treats GPS-reference NUL bytes as success: only an exact full-byte match
 * can prove the saved file. GPS metadata is also parsed from each independent snapshot.
 */
export async function probeSavedFileReadback(expectedFile, savedFile) {
  if (!expectedFile || !savedFile || expectedFile.size !== savedFile.size) {
    return { verified: false, status: 'inconclusive', reason: 'size-mismatch', reads: [] };
  }
  const expected = new Uint8Array(await expectedFile.arrayBuffer());
  const methods = [
    ['blob-arrayBuffer', readByArrayBuffer],
    ['blob-stream', readByStream],
    ['blob-sliced-1mb', readBySlices]
  ];
  const reads = [];
  for (const [method, read] of methods) {
    try {
      const bytes = await read(savedFile);
      const comparison = compareBytes(expected, bytes);
      let gps = null;
      try { gps = await readJpegGps(new Blob([bytes], { type: savedFile.type || 'image/jpeg' })); }
      catch (error) { gps = { status: 'read-failed', reason: error?.name || 'gps-parse-failed' }; }
      reads.push({ method, ...comparison, gpsStatus: gps?.status || 'unknown', gpsReason: gps?.reason || null,
        latitudeReference: gps?.latRef || null, longitudeReference: gps?.lonRef || null,
        latitudeReferenceByteOffset: gps?.latRefByteOffset ?? null,
        longitudeReferenceByteOffset: gps?.lonRefByteOffset ?? null,
        coordinatesValid: gps?.status === 'valid' && Array.isArray(gps.lat) && Array.isArray(gps.lon) });
      if (comparison.matches) {
        return { verified: true, status: 'verified', reason: 'exact-independent-readback', verifiedBy: method, reads };
      }
    } catch (error) {
      reads.push({ method, matches: false, reason: error?.message || 'read-failed', errorName: error?.name || null });
    }
  }
  return { verified: false, status: 'inconclusive', reason: 'no-independent-read-produced-exact-bytes', reads };
}
