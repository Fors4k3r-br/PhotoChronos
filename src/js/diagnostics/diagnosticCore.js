/** Núcleo comum e independente de plataforma para normalizar eventos de diagnóstico. */
export const DIAGNOSTIC_SCHEMA_VERSION = 1;

export function classifyDiagnosticSeverity(record = {}) {
  const explicit = String(record.severity || '').toLowerCase();
  if (['error', 'attention', 'info'].includes(explicit)) return explicit;

  const stage = String(record.stage || '').toLowerCase();
  const status = String(record.gpsStatus || record.originalGpsStatus || record.status || '').toLowerCase();
  // Somente falhas terminais ou erros efetivos de leitura/processamento ficam em vermelho.
  if (/^(staging-failure|staging-terminal-failure|gps-read-error|metadata-read-error|read-failed|write-failed)$/.test(stage)) return 'error';
  if (['error', 'failed', 'failure', 'not-readable', 'read_failed'].includes(status)) return 'error';
  // Falhas de sondagem/fallback e GPS redigido/incompleto são avisos: podem existir
  // caminhos alternativos bem-sucedidos e não significam, isoladamente, perda de dados.
  if (/(failure|failed|fallback)/.test(stage)) return 'attention';
  if (['redacted', 'incomplete', 'unknown', 'not_read', 'not-checked'].includes(status)) return 'attention';
  return 'info';
}

export function createDiagnosticRecord(input = {}) {
  const platform = input.platform || 'unknown';
  const module = input.module || (input.diagnosticType === 'GPS/EXIF' ? 'metadata.gps' : 'file-access');
  const severity = classifyDiagnosticSeverity(input);
  return {
    schemaVersion: DIAGNOSTIC_SCHEMA_VERSION,
    id: input.id || input.itemId || null,
    timestamp: input.timestamp || input.at || new Date().toISOString(),
    platform,
    module,
    severity,
    status: input.status || input.gpsStatus || input.originalGpsStatus || 'recorded',
    ...input
  };
}

export function summarizeDiagnostics(records = []) {
  const counts = { error: 0, attention: 0, info: 0 };
  for (const record of records) counts[classifyDiagnosticSeverity(record)]++;
  const status = counts.error ? 'error' : counts.attention ? 'attention' : 'ok';
  return { status, counts, total: records.length };
}
