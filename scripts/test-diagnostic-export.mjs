import assert from 'node:assert/strict';
import { makeDiagnosticPhotoPath, sanitizeDiagnosticData } from '../src/js/diagnostics/diagnosticExport.js';

const input = {
  stage: 'gps-read-complete',
  gpsStatus: 'redacted',
  hasLatitude: true,
  GPSLatitude: [22, 43, 0],
  GPSLatitudeRef: 'S',
  gpsLongitude: [45, 34, 0],
  altitude: 1600,
  nested: { latitude: 22.7, longitude: -45.5, safe: 'preserved' }
};
const safe = sanitizeDiagnosticData(input);
assert.equal(safe.gpsStatus, 'redacted');
assert.equal(safe.hasLatitude, true);
assert.equal('GPSLatitude' in safe, false);
assert.equal('GPSLatitudeRef' in safe, false);
assert.equal('gpsLongitude' in safe, false);
assert.equal('altitude' in safe, false);
assert.deepEqual(safe.nested, { safe: 'preserved' });
assert.equal(makeDiagnosticPhotoPath('../../foto original.jpg', 'abc-123'), 'fotos_originais/abc-123_foto original.jpg');
assert.equal(makeDiagnosticPhotoPath('C:\\private\\foto.jpg', 'x/y'), 'fotos_originais/xy_foto.jpg');
console.log('OK: sanitização de coordenadas GPS e caminhos seguros/únicos para anexos.');

const { createZipBlob } = await import('../src/js/zip.js');
const archive = await createZipBlob([
  { path: 'PhotoChronos_diagnostico.json', file: new Blob(['{}'], { type: 'application/json' }) },
  { path: makeDiagnosticPhotoPath('teste.jpg', 'id-123'), file: new Blob(['JPEG'], { type: 'image/jpeg' }) }
]);
const archiveBytes = new Uint8Array(await archive.arrayBuffer());
assert.deepEqual([...archiveBytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'A exportação ZIP deve começar com um cabeçalho ZIP válido.');
const archiveText = new TextDecoder().decode(archiveBytes);
assert.match(archiveText, /PhotoChronos_diagnostico\.json/);
assert.match(archiveText, /fotos_originais\/id-123_teste\.jpg/);
console.log('OK: geração de ZIP com JSON e arquivo original, preservando o conteúdo binário.');
