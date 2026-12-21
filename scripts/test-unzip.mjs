import assert from 'node:assert/strict';
import { extractPhotoFilesFromZip } from '../src/js/unzip.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'photochronos-zip-'));
try {
  const original = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 1, 2, 3, 4]);
  writeFileSync(join(dir, 'Foto_original.jpg'), original);
  writeFileSync(join(dir, 'ignore.txt'), 'not an image');
  for (const [name, option] of [['stored.zip', '-0'], ['deflated.zip', '-9']]) {
    execFileSync('zip', ['-q', option, '-j', join(dir, name), join(dir, 'Foto_original.jpg'), join(dir, 'ignore.txt')]);
    const zipBytes = readFileSync(join(dir, name));
    const zip = new File([zipBytes], name, { type: 'application/zip' });
    const extracted = await extractPhotoFilesFromZip(zip);
    assert.equal(extracted.length, 1);
    assert.equal(extracted[0].file.name, 'Foto_original.jpg');
    assert.deepEqual(Buffer.from(await extracted[0].file.arrayBuffer()), original);
  }
  const invalid = new File([Buffer.from('not a zip')], 'bad.zip', { type: 'application/zip' });
  await assert.rejects(() => extractPhotoFilesFromZip(invalid), /ZIP inválido/);
  console.log('ZIP extraction tests passed (stored + deflate, image filtering, byte preservation, invalid ZIP).');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
