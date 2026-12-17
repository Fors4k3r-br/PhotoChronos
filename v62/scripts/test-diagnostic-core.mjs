import assert from 'node:assert/strict';
import { createDiagnosticRecord, classifyDiagnosticSeverity, summarizeDiagnostics, DIAGNOSTIC_SCHEMA_VERSION } from '../src/js/diagnostics/diagnosticCore.js';

const gpsAttention = createDiagnosticRecord({ itemId: 'a', platform: 'android-pwa', module: 'metadata.gps', gpsStatus: 'redacted' });
assert.equal(gpsAttention.schemaVersion, DIAGNOSTIC_SCHEMA_VERSION);
assert.equal(gpsAttention.id, 'a');
assert.equal(gpsAttention.severity, 'attention');
assert.equal(gpsAttention.platform, 'android-pwa');

const stagingError = createDiagnosticRecord({ stage: 'staging-failure', module: 'file-access' });
assert.equal(stagingError.severity, 'error');
assert.equal(classifyDiagnosticSeverity({ stage: 'staging-terminal-failure' }), 'error');
assert.equal(classifyDiagnosticSeverity({ stage: 'input-read-probe-failure' }), 'attention');
assert.equal(classifyDiagnosticSeverity({ stage: 'staged-fallback-failure' }), 'attention');
assert.equal(classifyDiagnosticSeverity({ gpsStatus: 'incomplete' }), 'attention');
assert.equal(classifyDiagnosticSeverity({ gpsStatus: 'redacted' }), 'attention');
assert.equal(classifyDiagnosticSeverity({ severity: 'info', stage: 'read-failure' }), 'info');

const summary = summarizeDiagnostics([gpsAttention, stagingError, createDiagnosticRecord({ stage: 'decode-success' })]);
assert.deepEqual(summary, { status: 'error', counts: { error: 1, attention: 1, info: 1 }, total: 3 });
console.log('Núcleo comum de diagnóstico: classificação, schema e resumo aprovados.');
