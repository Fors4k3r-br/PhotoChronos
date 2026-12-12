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
  const bridge = getSafBridge();
  if (bridge && item?.safUri && typeof bridge.readFileBase64 === 'function') {
    const res = await bridge.readFileBase64({ uri: item.safUri });
    if (res?.base64) {
      const bin = atob(res.base64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new File([arr], item.file.name, {
        type: item.file.type || 'application/octet-stream',
        lastModified: res.lastModified || item.file.lastModified
      });
    }
  }
  return item.file;
}

export async function overwriteTargetFile(item, newFileBytes, fallbackFile) {
  if (item?.handle && typeof item.handle.createWritable === 'function') {
    const writable = await item.handle.createWritable();
    await writable.write(newFileBytes);
    await writable.close();
    return await item.handle.getFile();
  }

  const bridge = getSafBridge();
  if (bridge && item?.safUri && typeof bridge.writeFileBase64 === 'function') {
    const u8 = newFileBytes instanceof Uint8Array ? newFileBytes : new Uint8Array(await newFileBytes.arrayBuffer());
    let binary = '';
    for (let i = 0; i < u8.length; i += 8192) {
      binary += String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + 8192)));
    }
    const res = await bridge.writeFileBase64({
      uri: item.safUri,
      base64: btoa(binary),
      mimeType: fallbackFile?.type || item.file?.type || 'image/jpeg'
    });
    if (!res?.ok) {
      throw new Error(res?.error || 'Falha ao gravar arquivo via Android SAF.');
    }
    return await readUpdatedFileFromTarget(item);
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
