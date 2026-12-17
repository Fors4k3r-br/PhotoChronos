import assert from 'node:assert/strict';
import { summarizeExifToolGps } from '../src/js/metadata/engine.js';

const valid = summarizeExifToolGps({
  'GPS:GPSVersionID': '2 3 0 0',
  'GPS:GPSLatitudeRef': 'South',
  'GPS:GPSLongitudeRef': 'West',
  'GPS:GPSLatitude': 22.7167,
  'GPS:GPSLongitude': 45.5667,
  'GPS:GPSAltitude': 1600
});
assert.equal(valid.status, 'valid');
assert.equal(valid.referencesValid, true);
assert.equal(valid.hasAltitude, true);
assert.equal(Object.hasOwn(valid, 'latitude'), false, 'o resumo não pode expor coordenadas');

const zeroWithoutRefs = summarizeExifToolGps({
  'GPS:GPSLatitude': 0,
  'GPS:GPSLongitude': 0
});
assert.equal(zeroWithoutRefs.status, 'redacted');
assert.equal(zeroWithoutRefs.coordinatesZero, true);

const zeroWithRefs = summarizeExifToolGps({
  'GPS:GPSLatitudeRef': 'N',
  'GPS:GPSLongitudeRef': 'E',
  'GPS:GPSLatitude': 0,
  'GPS:GPSLongitude': 0
});
assert.equal(zeroWithRefs.status, 'valid', '0°,0° com referências válidas é uma coordenada legítima');

const absent = summarizeExifToolGps({});
assert.equal(absent.status, 'absent');

const incomplete = summarizeExifToolGps({ 'GPS:GPSLatitude': 22.7 });
assert.equal(incomplete.status, 'incomplete');

console.log('OK: classificação independente do ExifTool, coordenadas 0° legítimas e resumo sem exposição de coordenadas.');
