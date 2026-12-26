import { APP_BUILD } from '../changelog.js';
import { readFileSync, writeFileSync } from 'node:fs';
const path = new URL('../public/service-worker.js', import.meta.url);
const source = readFileSync(path, 'utf8');
const next = source.replace(/photokairos-(shell|assets)-v\d+/g, (_, group) => 'photokairos-' + group + '-v' + APP_BUILD);
if (next !== source) writeFileSync(path, next);
