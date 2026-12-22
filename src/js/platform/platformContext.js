/** Identidade central do ambiente de execução do PhotoChronos. */
export const Platform = Object.freeze({
  ANDROID_APK: 'android-apk',
  ANDROID_PWA: 'android-pwa',
  DESKTOP_PWA: 'desktop-pwa'
});

export function detectPhotoChronosPlatform({ windowObject = globalThis.window, userAgent = globalThis.navigator?.userAgent || '' } = {}) {
  try {
    const capacitor = windowObject?.Capacitor;
    if (capacitor?.isNativePlatform?.() && String(capacitor?.getPlatform?.()).toLowerCase() === 'android') {
      return Platform.ANDROID_APK;
    }
  } catch {
    // Se a ponte nativa não responder, classifica pelo ambiente web disponível.
  }
  return /Android/i.test(String(userAgent)) ? Platform.ANDROID_PWA : Platform.DESKTOP_PWA;
}

/** Política explícita de aquisição; mantém as diferenças atuais entre plataformas. */
export function getPlatformPolicy(platform) {
  switch (platform) {
    case Platform.ANDROID_APK:
      return Object.freeze({
        platform,
        isNativeAndroid: true,
        isAndroid: true,
        requiresStaging: false,
        captureBeforeStorage: false,
        waitForGalleryBrowserReturn: false,
        nativeGallery: true,
        zipImport: false
      });
    case Platform.ANDROID_PWA:
      return Object.freeze({
        platform,
        isNativeAndroid: false,
        isAndroid: true,
        requiresStaging: true,
        captureBeforeStorage: true,
        waitForGalleryBrowserReturn: true,
        nativeGallery: false,
        zipImport: true
      });
    case Platform.DESKTOP_PWA:
      return Object.freeze({
        platform,
        isNativeAndroid: false,
        isAndroid: false,
        requiresStaging: true,
        captureBeforeStorage: true,
        waitForGalleryBrowserReturn: true,
        nativeGallery: false,
        zipImport: true
      });
    default:
      throw new Error(`Plataforma PhotoChronos não reconhecida: ${String(platform)}`);
  }
}

/** Equivalente ao case/of: executa somente o ramo da plataforma identificada. */
export function runForPlatform(platform, handlers) {
  switch (platform) {
    case Platform.ANDROID_APK: return handlers?.[Platform.ANDROID_APK]?.();
    case Platform.ANDROID_PWA: return handlers?.[Platform.ANDROID_PWA]?.();
    case Platform.DESKTOP_PWA: return handlers?.[Platform.DESKTOP_PWA]?.();
    default: throw new Error(`Plataforma PhotoChronos não reconhecida: ${String(platform)}`);
  }
}
