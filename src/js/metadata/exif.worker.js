// Worker do ExifTool/WASM. É reaproveitado entre fotos e recriado após qualquer erro.
import { parseMetadata, writeMetadata } from '@colorhythm/exiftool-wasm';
// O Vite não detecta o .wasm dentro da biblioteca; importamos com ?url para ele ir ao dist.
import wasmUrl from '@colorhythm/exiftool-wasm/dist/esm/zeroperl-nrhse5vr.wasm?url';

const EXPECTED_BYTES = 27792486;
let wasmBytes = null;

const progress = payload => self.postMessage({ type: 'progress', ...payload });

// Baixa o WASM em partes, informando o andamento.
async function loadWasm() {
  if (wasmBytes) return wasmBytes;
  progress({ phase: 'download', loaded: 0, total: EXPECTED_BYTES });
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`Falha ao baixar o motor ExifTool (HTTP ${res.status}).`);
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  let last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - last > 250) {
      last = now;
      progress({ phase: 'download', loaded, total: Math.max(EXPECTED_BYTES, loaded) });
    }
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  wasmBytes = bytes;
  progress({ phase: 'download', loaded, total: loaded });
  return wasmBytes;
}

const wasmFetch = async () => {
  const bytes = await loadWasm();
  return new Response(bytes.slice(), { headers: { 'Content-Type': 'application/wasm' } });
};

self.onmessage = async event => {
  const { op, file, args, tags, writeArgs = [] } = event.data;
  let heartbeat = null;
  try {
    await loadWasm();
    progress({ phase: 'run' });
    // Mantém o watchdog da página informado durante operações longas do WASM.
    heartbeat = setInterval(() => progress({ phase: 'run', heartbeat: true }), 15000);
    let result;
    if (op === 'parse') {
      result = await parseMetadata(file, { fetch: wasmFetch, args });
    } else {
      result = await writeMetadata(file, tags, { fetch: wasmFetch, args: writeArgs });
    }
    let data = result?.data;
    const transfer = [];
    if (data && typeof data !== 'string') {
      if (!(data instanceof Uint8Array)) data = new Uint8Array(data);
      transfer.push(data.buffer);
    }
    if (heartbeat) clearInterval(heartbeat);
    self.postMessage(
      { ok: true, result: { success: !!result?.success, data, error: result?.error, warnings: result?.warnings || (result?.success && result?.error ? result.error : '') } },
      transfer
    );
  } catch (err) {
    if (heartbeat) clearInterval(heartbeat);
    self.postMessage({ ok: false, error: err?.message || String(err) });
  }
};
