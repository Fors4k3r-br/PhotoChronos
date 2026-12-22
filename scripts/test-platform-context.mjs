import assert from 'node:assert/strict';
import { detectPhotoChronosPlatform, getPlatformPolicy, Platform, runForPlatform } from '../src/js/platform/platformContext.js';

const nativeWindow = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } };
assert.equal(detectPhotoChronosPlatform({ windowObject: nativeWindow, userAgent: 'Android' }), Platform.ANDROID_APK);
assert.equal(detectPhotoChronosPlatform({ windowObject: {}, userAgent: 'Mozilla Android' }), Platform.ANDROID_PWA);
assert.equal(detectPhotoChronosPlatform({ windowObject: {}, userAgent: 'Mozilla Windows' }), Platform.DESKTOP_PWA);
assert.equal(getPlatformPolicy(Platform.ANDROID_APK).requiresStaging, false);
assert.equal(getPlatformPolicy(Platform.ANDROID_APK).nativeGallery, true);
assert.equal(getPlatformPolicy(Platform.ANDROID_PWA).requiresStaging, true);
assert.equal(getPlatformPolicy(Platform.ANDROID_PWA).waitForGalleryBrowserReturn, true);
assert.equal(getPlatformPolicy(Platform.DESKTOP_PWA).waitForGalleryBrowserReturn, true);
const selected = runForPlatform(Platform.ANDROID_PWA, {
  [Platform.ANDROID_APK]: () => 'apk',
  [Platform.ANDROID_PWA]: () => 'android-pwa',
  [Platform.DESKTOP_PWA]: () => 'desktop'
});
assert.equal(selected, 'android-pwa');
assert.throws(() => getPlatformPolicy('unknown'), /não reconhecida/);
console.log('OK: detecção central, políticas isoladas e despacho equivalente a case/of nas três plataformas.');
