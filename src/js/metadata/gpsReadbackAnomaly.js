import { readJpegGps } from './jpegExif.js';

const VALID_LAT_REFS = new Set(['N', 'S']);
const VALID_LON_REFS = new Set(['E', 'W']);

/**
 * Detecta exclusivamente a anomalia observada no Android PWA/FSA:
 * os dois bytes dos valores GPSLatitudeRef/GPSLongitudeRef são devolvidos
 * como NUL, embora coordenadas e todos os demais bytes permaneçam idênticos.
 * Não é uma validação genérica nem substitui a comparação integral.
 */
export async function classifyGpsReferenceReadbackAnomaly(expected, actual) {
  if (!expected || !actual || expected.size !== actual.size || !expected.size) {
    return { accepted: false, reason: 'size-mismatch' };
  }
  const [expectedGps, actualGps] = await Promise.all([readJpegGps(expected), readJpegGps(actual)]);
  if (expectedGps.status !== 'valid' || actualGps.status === 'valid') {
    return { accepted: false, reason: 'gps-state-not-matching-anomaly' };
  }
  if (!VALID_LAT_REFS.has(String(expectedGps.latRef).toUpperCase()) || !VALID_LON_REFS.has(String(expectedGps.lonRef).toUpperCase())) {
    return { accepted: false, reason: 'source-gps-references-invalid' };
  }
  const offsets = [expectedGps.latRefByteOffset, expectedGps.lonRefByteOffset];
  if (offsets.some(value => !Number.isInteger(value)) || offsets[0] === offsets[1]) {
    return { accepted: false, reason: 'gps-reference-offsets-unavailable' };
  }
  if (actualGps.latRefByteOffset !== offsets[0] || actualGps.lonRefByteOffset !== offsets[1]) {
    return { accepted: false, reason: 'gps-reference-layout-changed' };
  }
  if (JSON.stringify(expectedGps.lat) !== JSON.stringify(actualGps.lat) ||
      JSON.stringify(expectedGps.lon) !== JSON.stringify(actualGps.lon) ||
      JSON.stringify(expectedGps.version) !== JSON.stringify(actualGps.version) ||
      JSON.stringify(expectedGps.altitude) !== JSON.stringify(actualGps.altitude)) {
    return { accepted: false, reason: 'gps-values-changed' };
  }

  const allowed = new Map([
    [offsets[0], expectedGps.latRef.toUpperCase().charCodeAt(0)],
    [offsets[1], expectedGps.lonRef.toUpperCase().charCodeAt(0)]
  ]);
  let mismatchCount = 0;
  const chunkSize = 256 * 1024;
  for (let offset = 0; offset < expected.size; offset += chunkSize) {
    const [aBuffer, bBuffer] = await Promise.all([
      expected.slice(offset, offset + chunkSize).arrayBuffer(),
      actual.slice(offset, offset + chunkSize).arrayBuffer()
    ]);
    const a = new Uint8Array(aBuffer);
    const b = new Uint8Array(bBuffer);
    if (a.length !== b.length) return { accepted: false, reason: 'read-length-mismatch' };
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      const absolute = offset + i;
      if (!allowed.has(absolute) || a[i] !== allowed.get(absolute) || b[i] !== 0) {
        return { accepted: false, reason: 'non-gps-byte-mismatch', mismatchOffset: absolute };
      }
      mismatchCount++;
    }
  }
  if (mismatchCount !== 2) return { accepted: false, reason: 'unexpected-gps-reference-mismatch-count', mismatchCount };
  return {
    accepted: true,
    reason: 'android-pwa-fsa-gps-reference-readback-anomaly',
    mismatchCount,
    referenceOffsets: offsets
  };
}
