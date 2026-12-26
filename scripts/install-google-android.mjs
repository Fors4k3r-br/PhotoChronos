import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
const app = 'android/app';
const dir = app + '/src/main/java/br/com/photokairos/account';
mkdirSync(dir, { recursive: true });
copyFileSync('android-account/PhotoKairosGooglePlugin.java', dir + '/PhotoKairosGooglePlugin.java');
const file = app + '/build.gradle';
const gradle = readFileSync(file, 'utf8');
if (!gradle.includes('com.google.android.libraries.identity.googleid:googleid:')) {
  if (!/dependencies\s*\{/.test(gradle)) throw new Error('Bloco de dependências Android ausente.');
  writeFileSync(file, gradle.replace(/dependencies\s*\{/, `dependencies {
    implementation "androidx.credentials:credentials:1.5.0"
    implementation "androidx.credentials:credentials-play-services-auth:1.5.0"
    implementation "com.google.android.libraries.identity.googleid:googleid:1.1.1"`));
}
