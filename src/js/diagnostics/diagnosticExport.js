/** Remove valores potencialmente identificáveis de localização GPS do relatório. */
const SENSITIVE_LOCATION_KEY = /^(?:(?:gps)?(?:latitude|longitude|coordinates?|altitude)(?:ref)?|gps(?:lat|lon|coord|alt|position).*|lat|lon)$/i;

export function sanitizeDiagnosticData(value) {
  if (Array.isArray(value)) return value.map(sanitizeDiagnosticData);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (SENSITIVE_LOCATION_KEY.test(normalizedKey)) continue;
    clean[key] = sanitizeDiagnosticData(entry);
  }
  return clean;
}

export function makeDiagnosticPhotoPath(filename, itemId = '') {
  const base = String(filename || 'foto').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
  const suffix = String(itemId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 12);
  return `fotos_originais/${suffix ? `${suffix}_` : ''}${base || 'foto'}`;
}
