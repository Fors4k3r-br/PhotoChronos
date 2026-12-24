import assert from 'node:assert/strict';
import { createZipBlob } from '../src/js/zip.js';
import { extractPhotoFilesFromZip } from '../src/js/unzip.js';
import { normalizeSettings, planNames, validatePattern } from '../src/js/naming.js';

// Máscara exata fornecida pelo usuário: nenhum separador ou token é alterado.
const MASK = '{hora}{original}{mes}{dia}{antes}{n}';
const settings = normalizeSettings({
  pattern: MASK, seqStart: 1, seqDigits: 3,
  extCase: 'keep', jpegToJpg: false, folders: 'keep', onConflict: 'number'
});
assert.equal(settings.pattern, MASK);
assert.equal(settings.preset, 'custom');
assert.equal(validatePattern(MASK).ok, true);

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const first = new File([jpegBytes], '20261206_171204.jpg', { type: 'image/jpeg' });
const second = new File([jpegBytes], '20261206_171210.jpg', { type: 'image/jpeg' });
const zipBlob = await createZipBlob([
  { path: 'Viagem/20261206_171204.jpg', file: first },
  { path: 'Viagem/20261206_171210.jpg', file: second }
]);
const zip = new File([zipBlob], 'fotos.zip', { type: 'application/zip' });
const extracted = await extractPhotoFilesFromZip(zip);
assert.equal(extracted.length, 2);
assert.equal(extracted[0].file.name, '20261206_171204.jpg');
assert.equal(extracted[0].relativePath, 'Viagem/20261206_171204.jpg');

const date = new Date(2026, 11, 24, 10, 30, 45);
const entries = extracted.map(({ file, relativePath }) => ({
  fileName: file.name, relativePath, date, previous: '20261206'
}));
const planned = planNames(entries, settings);
assert.deepEqual(planned.map(item => item.folder), ['Viagem', 'Viagem']);
assert.equal(planned[0].name, '10304520261206_171204122420261206001.jpg');
assert.equal(planned[1].name, '10304520261206_171210122420261206002.jpg');

// Sem data anterior conhecida, {antes} vira "semdata"; a máscara segue intacta.
assert.equal(planNames([{ ...entries[0], previous: null }], settings)[0].name, '10304520261206_1712041224semdata001.jpg');

// Pastas e extensões obedecem às configurações sem tocar na máscara.
const flat = planNames(entries, { ...settings, folders: 'flat', extCase: 'upper' });
assert.equal(flat[0].folder, '');
assert.equal(flat[0].name, '10304520261206_171204122420261206001.JPG');
const byDate = planNames(entries, { ...settings, folders: 'bydate' });
assert.equal(byDate[0].folder, '2026/12');

// Com {n} na máscara, a própria sequência distingue entradas repetidas.
const withSequence = planNames([entries[0], entries[0]], settings);
assert.equal(withSequence[0].name, '10304520261206_171204122420261206001.jpg');
assert.equal(withSequence[1].name, '10304520261206_171204122420261206002.jpg');
// Sem {n}, conflitos reais recebem sufixo numérico sem alterar a máscara.
const noSequence = normalizeSettings({ pattern: '{hora}{original}{mes}{dia}{antes}' });
const conflict = planNames([entries[0], entries[0]], noSequence);
assert.equal(conflict[0].name, '10304520261206_171204122420261206.jpg');
assert.equal(conflict[1].name, '10304520261206_171204122420261206_2.jpg');

// Máscara com separadores também é respeitada literalmente.
const separated = normalizeSettings({ pattern: '{hora}_{original}_{data}_{antes}_{n}', seqStart: 1 });
assert.equal(validatePattern(separated.pattern).ok, true);
assert.equal(planNames([entries[0]], separated)[0].name, '103045_20261206_171204_20261224_20261206_001.jpg');

console.log('OK: máscara personalizada do usuário é aplicada integralmente às fotos extraídas de ZIP.');
