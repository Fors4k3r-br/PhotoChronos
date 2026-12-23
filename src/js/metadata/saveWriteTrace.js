/** Instrumentação de integridade da gravação FSA, sem registrar coordenadas GPS. */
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
