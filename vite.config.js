import { defineConfig } from 'vite';

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1] || 'organizador_de_fotos';
const base = process.env.VITE_BASE_PATH || `/${repositoryName}/`;

export default defineConfig({
  base,
  publicDir: 'public',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    sourcemap: false
  }
});
