import { defineConfig } from 'vite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

function copyChangelogPlugin() {
  return {
    name: 'copy-changelog-to-dist',
    closeBundle() {
      const src = resolve(__dirname, 'changelog.js');
      const outDir = resolve(__dirname, 'dist');
      const dest = resolve(outDir, 'changelog.js');
      if (!existsSync(src)) {
        throw new Error('changelog.js não encontrado na raiz do projeto.');
      }
      if (!existsSync(outDir)) {
        mkdirSync(outDir, { recursive: true });
      }
      copyFileSync(src, dest);
    }
  };
}

const includeNativeAdMob = process.env.VITE_ADMOB_NATIVE_PLUGIN === 'true';

export default defineConfig({
  base: './',
  plugins: [copyChangelogPlugin()],
  resolve: {
    // PWA e edição Pro não precisam instalar nem empacotar o plugin nativo.
    // O workflow Android Free ativa a inclusão após instalar o pacote.
    alias: includeNativeAdMob
      ? {}
      : {
          '@capacitor-community/admob': resolve(__dirname, 'src/js/platform/admobPluginStub.js')
        }
  },
  build: {
    outDir: 'dist',
    target: 'es2022'
  }
});
