import { defineConfig } from 'vite';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function copyBrandAssetsPlugin() {
  return {
    name: 'photokairos-brand-assets',
    closeBundle() {
      const outDir = resolve(__dirname, 'dist');
      const edition = process.env.VITE_APP_EDITION === 'pro' ? 'pro' : 'free';
      const pwaDir = resolve(__dirname, 'branding/pwa', edition);
      const logoDir = resolve(__dirname, 'branding/logo');
      const iconsDir = resolve(outDir, 'icons');
      const logoOut = resolve(outDir, 'logo');
      mkdirSync(iconsDir, { recursive: true });
      mkdirSync(logoOut, { recursive: true });
      for (const name of ['icon-180.png', 'icon-192.png', 'icon-512.png', 'maskable-192.png', 'maskable-512.png']) {
        const src = resolve(pwaDir, name);
        if (!existsSync(src)) throw new Error(`Ícone PhotoKairos ausente: ${src}`);
        copyFileSync(src, resolve(iconsDir, name));
      }
      for (const name of ['photokairos-logo-512.png', 'favicon.ico']) {
        const src = resolve(logoDir, name);
        if (!existsSync(src)) throw new Error(`Logo PhotoKairos ausente: ${src}`);
        copyFileSync(src, resolve(logoOut, name));
      }
      const manifestPath = resolve(outDir, 'manifest.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      manifest.name = `PhotoKairos ${edition === 'pro' ? 'Pro' : 'Free'}`;
      manifest.short_name = `Kairos ${edition === 'pro' ? 'Pro' : 'Free'}`;
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      const changelogSource = resolve(__dirname, 'changelog.js');
      if (!existsSync(changelogSource)) throw new Error('changelog.js não encontrado na raiz do projeto.');
      copyFileSync(changelogSource, resolve(outDir, 'changelog.js'));
      console.log(`Identidade PhotoKairos ${edition.toUpperCase()} aplicada ao dist.`);
    }
  };
}

const includeNativeAdMob = process.env.VITE_ADMOB_NATIVE_PLUGIN === 'true';

export default defineConfig({
  base: './',
  plugins: [copyBrandAssetsPlugin()],
  resolve: {
    alias: includeNativeAdMob
      ? {}
      : { '@capacitor-community/admob': resolve(__dirname, 'src/js/platform/admobPluginStub.js') }
  },
  build: { outDir: 'dist', target: 'es2022' }
});
