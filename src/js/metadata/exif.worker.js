// Worker descartável: cada operação roda em uma instância nova do ExifTool/WASM.
// Isso evita que um erro (ex.: "unreachable" por falta de memória no celular) deixe a
// instância compartilhada da biblioteca corrompida ("Invalid async state").
import { parseMetadata, writeMetadata } from '@colorhythm/exiftool-wasm';
import wasmUrl from '@colorhythm/exiftool-wasm/dist/esm/zeroperl-nrhse5vr.wasm?url';

// O Vite não detecta o .wasm dentro da biblioteca; importamos com ?url para ele ir ao dist.
const wasmFetch = () => fetch(wasmUrl);

self.onmessage = async event => {
  const { op, file, args, tags } = event.data;
  try {
    let result;
    if (op === 'parse') {
      result = await parseMetadata(file, { fetch: wasmFetch, args });
    } else {
      result = await writeMetadata(file, tags, { fetch: wasmFetch });
    }
    let data = result?.data;
    const transfer = [];
    if (data && typeof data !== 'string') {
      if (!(data instanceof Uint8Array)) data = new Uint8Array(data);
      transfer.push(data.buffer);
    }
    self.postMessage(
      { ok: true, result: { success: !!result?.success, data, error: result?.error, warnings: result?.warnings } },
      transfer
    );
  } catch (err) {
    self.postMessage({ ok: false, error: err?.message || String(err) });
  }
};
