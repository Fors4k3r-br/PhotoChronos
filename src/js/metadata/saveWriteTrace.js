/** Instrumentação de integridade da gravação FSA, sem registrar coordenadas GPS. */
import { readJpegGps } from './jpegExif.js';


/** Só o Android PWA pode tratar a redação GPS de leitura como limitação, nunca APK ou desktop. */
export function shouldAcceptAndroidPwaReadbackLimitation(platform, redactionDetected) {
  return platform === 'android-pwa' && redactionDetected === true;
}

export async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = value instanceof Blob
    ? await value.arrayBuffer()
    : value instanceof Uint8Array
      ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
      : value;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function classifySaveWriteTrace({ expectedHash, payloadHash, originalReadHash, reopenedReadHash } = {}) {
  if (!expectedHash || !payloadHash) return 'hash-unavailable';
  if (expectedHash !== payloadHash) return 'write-payload-divergence';
  if (originalReadHash && reopenedReadHash) {
    if (originalReadHash === expectedHash && reopenedReadHash === expectedHash) return 'all-hashes-match';
    if (originalReadHash === expectedHash) return 'reopened-read-divergence';
    if (reopenedReadHash === expectedHash) return 'original-handle-read-divergence';
    return originalReadHash === reopenedReadHash
      ? 'both-readbacks-diverge-same-content'
      : 'readbacks-diverge-differently';
  }
  if (originalReadHash) return originalReadHash === expectedHash
    ? 'original-read-matches-reopened-unavailable'
    : 'original-handle-read-divergence';
  if (reopenedReadHash) return reopenedReadHash === expectedHash
    ? 'reopened-read-matches-original-unavailable'
    : 'reopened-read-divergence';
  return 'write-payload-matches-readback-unavailable';
}

export function readGpsReferenceBytes(bytes, gps = {}) {
  const at = offset => Number.isInteger(offset) && offset >= 0 && offset < bytes.length ? bytes[offset] : null;
  const latitude = at(gps.latRefByteOffset);
  const longitude = at(gps.lonRefByteOffset);
  return {
    latitudeReferenceByteOffset: gps.latRefByteOffset ?? null,
    longitudeReferenceByteOffset: gps.lonRefByteOffset ?? null,
    latitudeReferenceByte: latitude,
    longitudeReferenceByte: longitude,
    latitudeReferenceHex: latitude == null ? null : latitude.toString(16).padStart(2, '0'),
    longitudeReferenceHex: longitude == null ? null : longitude.toString(16).padStart(2, '0')
  };
}

/**
 * Detecta a assinatura de redação de localização do provedor Android/MediaStore:
 * o payload gravado é byte a byte idêntico ao processado, mas as duas leituras
 * posteriores (handle original e reaberto) devolvem o mesmo conteúdo com apenas
 * os valores das tags GPS zerados, preservando tamanho, IFD e demais metadados.
 * Não registra coordenadas: apenas contagem e intervalo dos bytes divergentes.
 */
export async function detectProviderGpsRedaction(expectedFile, actualFile, {
  expectedHash,
  payloadHash,
  originalReadHash,
  reopenedReadHash
} = {}) {
  const base = { detected: false, reason: 'no-signature', differingByteCount: 0, firstDifferingOffset: null, lastDifferingOffset: null };
  if (!expectedFile || !actualFile || expectedFile.size !== actualFile.size) {
    return { ...base, reason: 'size-mismatch' };
  }
  if (!expectedHash || !payloadHash || expectedHash !== payloadHash) {
    return { ...base, reason: 'payload-divergence' };
  }
  if (!reopenedReadHash || reopenedReadHash === expectedHash ||
      (originalReadHash && originalReadHash !== reopenedReadHash)) {
    return { ...base, reason: 'readback-not-consistent' };
  }
  const expected = new Uint8Array(await expectedFile.arrayBuffer());
  const actual = new Uint8Array(await actualFile.arrayBuffer());
  const differing = [];
  for (let i = 0; i < expected.length; i++) {
    if (expected[i] !== actual[i]) differing.push(i);
  }
  if (!differing.length) return { ...base, reason: 'no-differences' };
  if (!differing.every(offset => actual[offset] === 0 && expected[offset] !== 0)) {
    return { ...base, reason: 'non-zeroing-differences', differingByteCount: differing.length, firstDifferingOffset: differing[0], lastDifferingOffset: differing[differing.length - 1] };
  }
  let expectedGps;
  let actualGps;
  try {
    expectedGps = await readJpegGps(expectedFile);
    actualGps = await readJpegGps(actualFile);
  } catch {
    return { ...base, reason: 'gps-parse-failed', differingByteCount: differing.length, firstDifferingOffset: differing[0], lastDifferingOffset: differing[differing.length - 1] };
  }
  if (expectedGps?.status !== 'valid' || actualGps?.status !== 'redacted') {
    return { ...base, reason: 'gps-status-mismatch', differingByteCount: differing.length, firstDifferingOffset: differing[0], lastDifferingOffset: differing[differing.length - 1] };
  }
  const gpsStart = Math.min(expectedGps.latRefByteOffset ?? Infinity, expectedGps.lonRefByteOffset ?? Infinity);
  if (!Number.isFinite(gpsStart) || differing[0] < gpsStart) {
    return { ...base, reason: 'differences-outside-gps', differingByteCount: differing.length, firstDifferingOffset: differing[0], lastDifferingOffset: differing[differing.length - 1] };
  }
  return {
    detected: true,
    reason: 'android-provider-gps-redaction',
    differingByteCount: differing.length,
    firstDifferingOffset: differing[0],
    lastDifferingOffset: differing[differing.length - 1]
  };
}
