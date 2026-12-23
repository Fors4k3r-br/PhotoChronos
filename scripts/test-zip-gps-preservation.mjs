import assert from 'node:assert/strict';
import { extractPhotoFilesFromZip } from '../src/js/unzip.js';
import { readJpegGps, patchJpegDates } from '../src/js/metadata/jpegExif.js';
import { probeSavedFileReadback } from '../src/js/metadata/gpsReadbackProbe.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'photokairos-zip-gps-'));
try {
  const base = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAA/9oACAEBAwE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAwE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==', 'base64');
  const tiff = new Uint8Array(160); const dv = new DataView(tiff.buffer); const u16=(o,v)=>dv.setUint16(o,v,true); const u32=(o,v)=>dv.setUint32(o,v,true);
  tiff.set([0x49,0x49]); u16(2,42); u32(4,8); u16(8,1); u16(10,0x8825); u16(12,4); u32(14,1); u32(18,26); u32(22,0);
  const gps=26; u16(gps,4);
  const refs=[{tag:1,value:'S'},{tag:3,value:'W'}]; let pos=gps+2;
  for (const r of refs) { u16(pos,r.tag); u16(pos+2,2); u32(pos+4,2); tiff[pos+8]=r.value.charCodeAt(0); tiff[pos+9]=0; pos+=12; }
  u16(pos,2); u16(pos+2,5); u32(pos+4,3); u32(pos+8,86); pos+=12;
  u16(pos,4); u16(pos+2,5); u32(pos+4,3); u32(pos+8,110); pos+=12; u32(pos,0);
  for (let i=0;i<6;i++) { u32(86+i*8,[22,1,0,45,1,0][i]); u32(90+i*8,1); }
  const payload=new Uint8Array(6+tiff.length); payload.set([69,120,105,102,0,0]); payload.set(tiff,6);
  const seg=new Uint8Array(4+payload.length); seg.set([0xff,0xe1,(payload.length+2)>>8,(payload.length+2)&255]); seg.set(payload,4);
  const jpeg=Buffer.concat([base.subarray(0,2),Buffer.from(seg),base.subarray(2)]);
  const sourcePath=join(dir,'gps.jpg'); writeFileSync(sourcePath,jpeg);
  const zipPath=join(dir,'gps.zip'); execFileSync('zip',['-q','-0',zipPath,sourcePath],{cwd:dir});
  const zip=new File([readFileSync(zipPath)],'gps.zip',{type:'application/zip'});
  const extracted=await extractPhotoFilesFromZip(zip);
  assert.equal(extracted.length,1);
  const extractedBytes=Buffer.from(await extracted[0].file.arrayBuffer());
  assert.deepEqual(extractedBytes,jpeg,'a extração ZIP deve preservar cada byte da imagem original');
  const gpsRead=await readJpegGps(extracted[0].file);
  assert.equal(gpsRead.status,'valid'); assert.equal(gpsRead.latRef,'S'); assert.equal(gpsRead.lonRef,'W');
  const processed=await patchJpegDates(extracted[0].file,'2026:12:21 12:00:00','2026-12-21T12:00:00','image/jpeg','-03:00');
  const processedGps=await readJpegGps(processed);
  assert.equal(processedGps.status,'valid'); assert.equal(processedGps.latRef,'S'); assert.equal(processedGps.lonRef,'W');
  const processedBytes = new Uint8Array(await processed.arrayBuffer());
  const browserReadbackBytes = processedBytes.slice();
  browserReadbackBytes[processedGps.latRefByteOffset] = 0;
  browserReadbackBytes[processedGps.lonRefByteOffset] = 0;
  const browserReadback = new File([browserReadbackBytes], 'gps-readback.jpg', { type: 'image/jpeg' });
  const anomaly = await probeSavedFileReadback(processed, browserReadback);
  assert.equal(anomaly.verified, false, 'referências GPS N/S e E/W convertidas em NUL nunca podem aprovar a cópia');
  assert.equal(anomaly.status, 'inconclusive');
  const exact = await probeSavedFileReadback(processed, processed);
  assert.equal(exact.verified, true, 'o arquivo processado idêntico deve ser confirmado');
  const unrelatedBytes = browserReadbackBytes.slice();
  unrelatedBytes[100] ^= 1;
  const unrelated = await probeSavedFileReadback(processed, new File([unrelatedBytes], 'unrelated.jpg', { type: 'image/jpeg' }));
  assert.equal(unrelated.verified, false, 'qualquer divergência fora dos dois bytes GPS também deve bloquear a confirmação');
  console.log('OK: ZIP mantém GPS; leitura exata aprovada; referências GPS zeradas e divergências adicionais não aprovadas.');
} finally { rmSync(dir,{recursive:true,force:true}); }
