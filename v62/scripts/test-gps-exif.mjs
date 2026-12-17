import assert from 'node:assert/strict';
import { readJpegGps, readJpegDates, patchJpegDates } from '../src/js/metadata/jpegExif.js';

const JPEG_BASE64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAA/9oACAEBAwE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAwE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==';
const base = Buffer.from(JPEG_BASE64, 'base64');
const enc = new TextEncoder();

function makeGpsJpeg({ gps = true, redacted = false, zeroCoordinate = false, omitVersion = false, zeroVersion = false, zeroDenominators = false, signedRationals = false } = {}) {
  const tiff = new Uint8Array(512);
  const dv = new DataView(tiff.buffer);
  const u16 = (o, v) => dv.setUint16(o, v, true);
  const u32 = (o, v) => dv.setUint32(o, v, true);
  tiff.set([0x49, 0x49]); u16(2, 42); u32(4, 8);
  let cursor = 8;
  const ifd0Count = gps ? 2 : 1;
  u16(cursor, ifd0Count); cursor += 2;
  const exifEntry = cursor; u16(cursor, 0x8769); u16(cursor+2, 4); u32(cursor+4, 1); cursor += 12;
  let gpsEntry = null;
  if (gps) { gpsEntry = cursor; u16(cursor, 0x8825); u16(cursor+2, 4); u32(cursor+4, 1); cursor += 12; }
  u32(cursor, 0); cursor += 4;
  const exifIfd = cursor; u16(cursor, 2); cursor += 2;
  for (const tag of [0x9003, 0x9004]) { u16(cursor, tag); u16(cursor+2, 2); u32(cursor+4, 20); u32(cursor+8, cursor+12-exifIfd+0); cursor += 12; }
  u32(cursor, 0); cursor += 4;
  // Repair the two date value offsets and write their values.
  const exifEntriesStart = exifIfd + 2;
  let valuePos = cursor;
  for (let i=0;i<2;i++) { u32(exifEntriesStart+i*12+8, valuePos); tiff.set(enc.encode('2024:01:02 03:04:05\0'), valuePos); valuePos += 20; }
  cursor = valuePos;
  u32(exifEntry+8, exifIfd);

  if (gps) {
    const gpsIfd = cursor; u32(gpsEntry+8, gpsIfd);
    const entries = [
      ...(!omitVersion ? [{tag:0x0000,type:1,count:4,inline:(redacted || zeroVersion)?[0,0,0,0]:[2,3,0,0]}] : []),
      {tag:0x0001,type:2,count:2,inline:enc.encode(redacted?'\0\0':zeroCoordinate?'N\0':'S\0')},
      {tag:0x0002,type:signedRationals?10:5,count:3,values:(redacted||zeroCoordinate)?[0,0,0]:[22,43,0]},
      {tag:0x0003,type:2,count:2,inline:enc.encode(redacted?'\0\0':zeroCoordinate?'E\0':'W\0')},
      {tag:0x0004,type:signedRationals?10:5,count:3,values:(redacted||zeroCoordinate)?[0,0,0]:[45,34,0]},
      {tag:0x0005,type:1,count:1,inline:[0]},
      {tag:0x0006,type:signedRationals?10:5,count:1,values:[redacted||zeroCoordinate?0:1600]}
    ];
    u16(gpsIfd, entries.length);
    const entryStart = gpsIfd + 2;
    let dataPos = entryStart + entries.length*12 + 4;
    for (let i=0;i<entries.length;i++) {
      const e=entries[i], o=entryStart+i*12;
      u16(o,e.tag); u16(o+2,e.type); u32(o+4,e.count);
      if (e.inline) {
        for (let j=0;j<e.inline.length;j++) tiff[o+8+j]=e.inline[j];
      } else {
        u32(o+8,dataPos);
        for (const v of e.values) { if (e.type === 10) { dv.setInt32(dataPos,v,true); dv.setInt32(dataPos+4,zeroDenominators?0:1,true); } else { u32(dataPos,v); u32(dataPos+4,zeroDenominators?0:1); } dataPos+=8; }
      }
    }
    cursor = dataPos;
  }
  const payload = new Uint8Array(6+cursor); payload.set(enc.encode('Exif\0\0')); payload.set(tiff.slice(0,cursor),6);
  const seg = new Uint8Array(4+payload.length); seg.set([0xff,0xe1]); seg[2]=(payload.length+2)>>8; seg[3]=(payload.length+2)&255; seg.set(payload,4);
  return new File([base.slice(0,2),seg,base.slice(2)], 'gps-fixture.jpg', {type:'image/jpeg'});
}

const validFile = makeGpsJpeg();
const valid = await readJpegGps(validFile);
assert.equal((await readJpegDates(validFile)).gps.status, 'valid', 'a leitura rápida de datas também expõe o estado GPS');
assert.equal(valid.status, 'valid');
assert.equal(valid.latRef, 'S'); assert.equal(valid.lonRef, 'W');
assert.deepEqual(valid.lat, [22,43,0]); assert.deepEqual(valid.lon, [45,34,0]);

// GPSVersionID zerado, sozinho, não deve acusar perda quando as coordenadas
// e as referências N/S e E/W continuam válidas.
const zeroVersionValidGps = await readJpegGps(makeGpsJpeg({zeroVersion:true}));
assert.equal(zeroVersionValidGps.status, 'valid');

// Aceita SRATIONAL (type 10) nos valores racionais do IFD GPS.
const signedRationalGps = await readJpegGps(makeGpsJpeg({signedRationals:true}));
assert.equal(signedRationalGps.status, 'valid');
assert.deepEqual(signedRationalGps.lat, [22,43,0]);

const redactedFile = makeGpsJpeg({redacted:true});
const redacted = await readJpegGps(redactedFile);
assert.equal((await readJpegDates(redactedFile)).gps.status, 'redacted');
assert.equal(redacted.status, 'redacted');
assert.equal(redacted.reason, 'coordinates-and-references-zero');

// Reproduz a forma observada nos arquivos reais: referências N/S e E/W nulas,
// sem GPSVersionID e racionais 0/0 (que um leitor EXIF apresenta como NaN).
const realRedaction = await readJpegGps(makeGpsJpeg({redacted:true, omitVersion:true, zeroDenominators:true}));
assert.equal(realRedaction.status, 'redacted');
assert.equal(realRedaction.reason, 'coordinates-and-references-zero');

const zeroCoordinate = await readJpegGps(makeGpsJpeg({zeroCoordinate:true}));
assert.equal(zeroCoordinate.status, 'valid', '0° com referências N/E é coordenada válida');

const noGps = await readJpegGps(makeGpsJpeg({gps:false}));
assert.equal(noGps.status, 'absent');

// Coloca o EXIF depois de mais de 2 MB de segmentos APP2 para exercitar o fallback.
const largeAppSegments = Array.from({ length: 33 }, () => {
  const segment = new Uint8Array(65537);
  segment.set([0xff, 0xe2, 0xff, 0xff]);
  return segment;
});
const largeJpeg = new File([validFile.slice(0, 2), ...largeAppSegments, validFile.slice(2)], 'large-app-before-exif.jpg', { type: 'image/jpeg' });
assert.equal((await readJpegGps(largeJpeg)).status, 'valid', 'o fallback deve localizar EXIF após segmentos maiores que 2 MB');

const stamp='2026:12:15 08:30:00';
const patchedValid = await patchJpegDates(validFile, stamp, '2026-12-15T08:30:00', 'image/jpeg', '-03:00');
assert.equal((await readJpegGps(patchedValid)).status, 'valid', 'a gravação de datas preserva o GPS válido');
const patched = await patchJpegDates(redactedFile, stamp, '2026-12-15T08:30:00', 'image/jpeg', '-03:00');
assert.ok(patched);
const after = await readJpegGps(patched);
assert.equal(after.status, 'redacted', 'a gravação das datas não deve alterar o estado GPS');
assert.deepEqual(after.version, redacted.version);
assert.deepEqual(after.lat, redacted.lat);
assert.deepEqual(after.lon, redacted.lon);

console.log('OK: GPS válido, SRATIONAL, fallback após 2 MB, GPSVersionID isolado, GPS zerado (incluindo racionais 0/0), ausência de GPS, coordenadas legítimas em 0° e preservação após patch de datas.');
