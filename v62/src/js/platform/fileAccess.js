const SAF_BRIDGE_GLOBAL = 'PhotoChronosSAF';

export function isAndroidCapacitor() {
  try {
    const cap = typeof window !== 'undefined' ? window.Capacitor : null;
    if (cap && typeof cap.isNativePlatform === 'function' && typeof cap.getPlatform === 'function') {
      return Boolean(cap.isNativePlatform() && cap.getPlatform() === 'android');
    }
    return Boolean(typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '') && window?.[SAF_BRIDGE_GLOBAL]);
  } catch {
    return false;
  }
}

export function getSafBridge() {
  if (typeof window === 'undefined') return null;
  if (window[SAF_BRIDGE_GLOBAL]) return window[SAF_BRIDGE_GLOBAL];
  if (window.Capacitor?.Plugins?.PhotoChronosSAF) return window.Capacitor.Plugins.PhotoChronosSAF;
  return null;
}

export function supportsDirectoryPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function supportsAndroidSaf() {
  return isAndroidCapacitor() && Boolean(getSafBridge());
}

export function canPickDestinationFolder() {
  return supportsDirectoryPicker() || supportsAndroidSaf();
}

export function describeFileAccessCapabilities() {
  const dirPicker = supportsDirectoryPicker();
  const androidSaf = supportsAndroidSaf();
  const androidNative = isAndroidCapacitor();

  return {
    dirPicker,
    androidSaf,
    androidNative,
    canPickDestination: dirPicker || androidSaf,
    canDirectReplaceInPicker: dirPicker,
    canDirectReplaceViaSaf: androidSaf
  };
}

export async function ensureWritablePermission(target) {
  if (!target) return false;
  if (typeof target.queryPermission === 'function' && typeof target.requestPermission === 'function') {
    const q = await target.queryPermission({ mode: 'readwrite' });
    if (q === 'granted') return true;
    const req = await target.requestPermission({ mode: 'readwrite' });
    return req === 'granted';
  }
  const bridge = getSafBridge();
  if (bridge && target.uri && typeof bridge.ensureWritePermission === 'function') {
    const res = await bridge.ensureWritePermission({ uri: target.uri });
    return Boolean(res?.granted ?? res);
  }
  return Boolean(target.writable);
}

export async function readUpdatedFileFromTarget(item) {
  if (item?.handle && typeof item.handle.getFile === 'function') {
    return await item.handle.getFile();
  }
  if (item?.safUri) {
    return await readSafFile(item.safUri, {
      name: item.file?.name,
      type: item.file?.type,
      lastModified: item.file?.lastModified,
      size: item.file?.size
    });
  }
  return item.file;
}

export async function overwriteTargetFile(item, newFileBytes, fallbackFile, options = {}) {
  if (item?.handle && typeof item.handle.createWritable === 'function') {
    const writable = await item.handle.createWritable();
    await writable.write(newFileBytes);
    await writable.close();
    return await item.handle.getFile();
  }

  const bridge = getSafBridge();
  if (bridge && item?.safUri) {
    const blob = newFileBytes instanceof Blob
      ? newFileBytes
      : new Blob([newFileBytes], { type: fallbackFile?.type || item.file?.type || 'image/jpeg' });
    await writeSafFile(item.safUri, blob, blob.type || fallbackFile?.type || item.file?.type || 'image/jpeg', options);
    // O tamanho do original pode ser diferente do arquivo novo (especialmente
    // quando a gravação JPEG passou pelo ExifTool). Validar contra o tamanho
    // efetivamente enviado, nunca contra item.file.size, que ainda é antigo.
    return await readSafFile(item.safUri, {
      name: item.file?.name || fallbackFile?.name || 'foto',
      type: blob.type || fallbackFile?.type || item.file?.type || 'application/octet-stream',
      lastModified: fallbackFile?.lastModified || item.file?.lastModified || 0,
      size: blob.size
    });
  }

  throw new Error('Gravação direta indisponível neste dispositivo ou navegador.');
}

export async function setKeepScreenOn(enabled) {
  const bridge = getSafBridge();
  if (!bridge || typeof bridge.setKeepScreenOn !== 'function') return false;
  try {
    const res = await bridge.setKeepScreenOn({ enabled: Boolean(enabled) });
    return Boolean(res?.ok ?? true);
  } catch {
    return false;
  }
}

export async function deleteSafUri(uri) {
  const bridge = getSafBridge();
  if (!bridge || !uri || typeof bridge.deleteUri !== 'function') return false;
  const result = await bridge.deleteUri({ uri });
  if (!result?.ok) throw new Error(result?.error || 'O Android SAF não confirmou a remoção da cópia incompleta.');
  return true;
}

const SAF_STREAM_CHUNK_SIZE = 256 * 1024;

function bytesToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 8192, bytes.length)));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function pickNativeAndroidMedia(beforeRead = null) {
  const bridge = getSafBridge();
  if (!isAndroidCapacitor() || !bridge || typeof bridge.pickMedia !== 'function') return null;

  const result = await bridge.pickMedia();
  if (result?.cancelled) return [];
  const rows = Array.isArray(result?.files) ? result.files : [];
  if (typeof beforeRead === 'function' && rows.length) await beforeRead(rows);
  const entries = [];

  for (const row of rows) {
    const uri = row?.safUri || row?.uri;
    if (!uri) continue;
    const name = row.name || 'foto';
    const type = row.mimeType || 'application/octet-stream';
    // Testa a rota nativa: URI original -> cópia privada -> leitura da cópia.
    // O original permanece associado à entrada para a substituição posterior.
    if (typeof bridge.stageMediaToCache !== 'function'
        || typeof bridge.beginReadStagedFile !== 'function'
        || typeof bridge.deleteStagedFile !== 'function') {
      throw new Error('A cópia temporária nativa não está disponível nesta versão do APK.');
    }
    const staged = await bridge.stageMediaToCache({ uri, name });
    if (!staged?.tempId || !Number.isFinite(Number(staged.size)) || Number(staged.size) <= 0) {
      throw new Error(`O Android não confirmou a cópia temporária de ${name}.`);
    }
    let file;
    let readSessionId = null;
    try {
      const opened = await bridge.beginReadStagedFile({ tempId: staged.tempId });
      if (!opened?.sessionId) throw new Error(`Não foi possível abrir a cópia temporária de ${name}.`);
      readSessionId = opened.sessionId;
      const chunks = [];
      let totalBytes = 0;
      while (true) {
        const result = await bridge.readFileChunk({ sessionId: readSessionId, length: SAF_STREAM_CHUNK_SIZE });
        if (!result || typeof result.base64 !== 'string') throw new Error(`Bloco inválido ao ler a cópia temporária de ${name}.`);
        const bytes = base64ToBytes(result.base64);
        const reportedBytes = Number(result.bytesRead);
        if (!Number.isInteger(reportedBytes) || reportedBytes !== bytes.length || bytes.length > SAF_STREAM_CHUNK_SIZE) {
          throw new Error(`Tamanho de bloco inconsistente na cópia temporária de ${name}.`);
        }
        if (bytes.length) { chunks.push(bytes); totalBytes += bytes.length; }
        if (result.eof === true) break;
        if (bytes.length === 0) throw new Error(`Leitura temporária interrompida antes do fim de ${name}.`);
      }
      if (totalBytes !== Number(staged.size)) {
        throw new Error(`Cópia temporária incompleta de ${name}: esperado ${staged.size}, recebido ${totalBytes} bytes.`);
      }
      file = new File(chunks, name, {
        type: staged.mimeType || type,
        lastModified: Number(row.lastModified || staged.lastModified || 0)
      });
      if (file.size !== totalBytes) throw new Error(`A cópia transferida de ${name} não passou na validação de tamanho.`);
      console.info('[PhotoChronos][Galeria nativa] Cópia temporária validada', {
        name,
        bytes: totalBytes,
        readRoute: staged.readRoute || null,
        photoPickerUri: staged.photoPickerUri ?? null,
        pickerLocationMetadataRequested: staged.pickerLocationMetadataRequested ?? null,
        mediaLocationPermission: staged.mediaLocationPermission ?? null
      });
    } finally {
      if (readSessionId) {
        try { await bridge.finishReadFile({ sessionId: readSessionId }); } catch {}
      }
      const cleanup = await bridge.deleteStagedFile({ tempId: staged.tempId }).catch(() => null);
      if (!cleanup?.ok) console.warn('[PhotoChronos][Galeria nativa] Não foi possível limpar a cópia temporária', { name, tempId: staged.tempId });
    }
    entries.push({ file, relativePath: name, safUri: row.canWrite ? uri : null });
  }
  return entries;
}

export async function readSafFile(uri, metadata = {}) {
  const bridge = getSafBridge();
  if (!bridge || typeof bridge.beginReadFile !== 'function' || typeof bridge.readFileChunk !== 'function' || typeof bridge.finishReadFile !== 'function') {
    if (bridge && typeof bridge.readFileBase64 === 'function') {
      const legacy = await bridge.readFileBase64({ uri });
      if (!legacy?.base64) throw new Error('O Android SAF não retornou o conteúdo do arquivo.');
      return new File([base64ToBytes(legacy.base64)], metadata.name || 'foto', {
        type: metadata.type || 'application/octet-stream',
        lastModified: Number(legacy.lastModified || metadata.lastModified || 0)
      });
    }
    throw new Error('Leitura em blocos não está disponível nesta versão do Android SAF.');
  }

  const opened = await bridge.beginReadFile({ uri });
  if (!opened?.sessionId) throw new Error('Não foi possível iniciar a leitura em blocos via SAF.');
  const chunks = [];
  let totalBytes = 0;
  const expectedSize = metadata.size ?? opened.size;
  let lastModified = Number(opened.lastModified || metadata.lastModified || 0);
  try {
    while (true) {
      const result = await bridge.readFileChunk({ sessionId: opened.sessionId, length: SAF_STREAM_CHUNK_SIZE });
      if (!result || typeof result.base64 !== 'string') throw new Error('O Android SAF retornou um bloco inválido.');
      const bytes = base64ToBytes(result.base64);
      const reportedBytes = Number(result.bytesRead);
      if (!Number.isInteger(reportedBytes) || reportedBytes < 0 || reportedBytes !== bytes.length || bytes.length > SAF_STREAM_CHUNK_SIZE) {
        throw new Error('O Android SAF retornou um tamanho de bloco inconsistente.');
      }
      if (bytes.length) { chunks.push(bytes); totalBytes += bytes.length; }
      if (result.eof === true) break;
      if (bytes.length === 0) {
        throw new Error('O Android SAF encerrou a leitura sem sinalizar o fim do arquivo.');
      }
    }
  } finally {
    try { await bridge.finishReadFile({ sessionId: opened.sessionId }); } catch {}
  }
  if (expectedSize != null && Number.isFinite(Number(expectedSize)) && Number(expectedSize) >= 0 && totalBytes !== Number(expectedSize)) {
    throw new Error(`Leitura SAF incompleta: esperado ${Number(expectedSize)} bytes, recebido ${totalBytes}.`);
  }
  return new File(chunks, metadata.name || 'foto', {
    type: metadata.type || 'application/octet-stream',
    lastModified
  });
}

export async function writeSafFile(uri, data, mimeType = 'application/octet-stream', options = {}) {
  const bridge = getSafBridge();
  if (!bridge || typeof bridge.beginWriteFile !== 'function' || typeof bridge.writeFileChunk !== 'function' || typeof bridge.finishWriteFile !== 'function') {
    if (bridge && typeof bridge.writeFileBase64 === 'function') {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const result = await bridge.writeFileBase64({ uri, base64: bytesToBase64(bytes), mimeType });
      if (!result?.ok) throw new Error(result?.error || 'Falha ao gravar arquivo via Android SAF.');
      return result;
    }
    throw new Error('Gravação em blocos não está disponível nesta versão do Android SAF.');
  }

  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
  const opened = await bridge.beginWriteFile({ uri, expectedBytes: blob.size });
  if (!opened?.sessionId) throw new Error('Não foi possível iniciar a gravação em blocos via SAF.');
  try {
    let totalWritten = 0;
    for (let offset = 0; offset < blob.size; offset += SAF_STREAM_CHUNK_SIZE) {
      if (options.shouldCancel?.()) throw new Error('Gravação SAF cancelada pelo usuário.');
      const bytes = new Uint8Array(await blob.slice(offset, offset + SAF_STREAM_CHUNK_SIZE).arrayBuffer());
      const result = await bridge.writeFileChunk({ sessionId: opened.sessionId, base64: bytesToBase64(bytes) });
      if (!result?.ok || Number(result.bytesWritten) !== bytes.length) {
        throw new Error(result?.error || 'O Android SAF não confirmou a gravação de um bloco completo.');
      }
      totalWritten += bytes.length;
    }
    if (options.shouldCancel?.()) throw new Error('Gravação SAF cancelada pelo usuário.');
    if (totalWritten !== blob.size) throw new Error(`Gravação SAF incompleta: esperado ${blob.size} bytes, enviados ${totalWritten}.`);
    const finished = await bridge.finishWriteFile({ sessionId: opened.sessionId });
    if (!finished?.ok) throw new Error(finished?.error || 'O Android SAF não confirmou a finalização da gravação.');
    return finished;
  } catch (error) {
    try { await bridge.abortWriteFile({ sessionId: opened.sessionId }); } catch {}
    throw error;
  }
}

export async function writeSafCopyToTree(treeUri, relativeFolder, fileName, mimeType, data, options = {}) {
  const bridge = getSafBridge();
  if (!bridge || typeof bridge.beginCopyToTree !== 'function' || typeof bridge.writeFileChunk !== 'function' || typeof bridge.finishCopyToTree !== 'function') {
    if (bridge && typeof bridge.writeCopyToTree === 'function') {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const result = await bridge.writeCopyToTree({ treeUri, relativeFolder, fileName, mimeType, base64: bytesToBase64(bytes) });
      if (!result?.ok) throw new Error(result?.error || 'Falha ao gravar cópia via Android SAF.');
      return result;
    }
    throw new Error('Cópia em blocos não está disponível nesta versão do Android SAF.');
  }

  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
  const opened = await bridge.beginCopyToTree({ treeUri, relativeFolder, fileName, mimeType, expectedBytes: blob.size });
  if (!opened?.sessionId || !opened?.uri) throw new Error('Não foi possível iniciar a cópia em blocos via SAF.');
  try {
    let totalWritten = 0;
    for (let offset = 0; offset < blob.size; offset += SAF_STREAM_CHUNK_SIZE) {
      if (options.shouldCancel?.()) throw new Error('Cópia SAF cancelada pelo usuário.');
      const bytes = new Uint8Array(await blob.slice(offset, offset + SAF_STREAM_CHUNK_SIZE).arrayBuffer());
      const result = await bridge.writeFileChunk({ sessionId: opened.sessionId, base64: bytesToBase64(bytes) });
      if (!result?.ok || Number(result.bytesWritten) !== bytes.length) {
        throw new Error(result?.error || 'O Android SAF não confirmou a gravação de um bloco completo.');
      }
      totalWritten += bytes.length;
    }
    if (options.shouldCancel?.()) throw new Error('Cópia SAF cancelada pelo usuário.');
    if (totalWritten !== blob.size) throw new Error(`Cópia SAF incompleta: esperado ${blob.size} bytes, enviados ${totalWritten}.`);
    const finished = await bridge.finishCopyToTree({ sessionId: opened.sessionId });
    if (!finished?.ok || !finished?.uri) throw new Error(finished?.error || 'O Android SAF não confirmou a cópia.');
    return finished;
  } catch (error) {
    try { await bridge.abortWriteFile({ sessionId: opened.sessionId }); } catch {}
    throw error;
  }
}
