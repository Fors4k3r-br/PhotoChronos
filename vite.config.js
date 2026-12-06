import { defineConfig } from 'vite';

// GitHub Pages project sites are served below /<repository>/.
// Local development and user/organization Pages sites use a relative/root base.
const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1];
const isProjectPages = Boolean(
  process.env.GITHUB_ACTIONS && repositoryName && !repositoryName.endsWith('.github.io')
);
const base = process.env.VITE_BASE_PATH || (isProjectPages ? `/${repositoryName}/` : './');

export default defineConfig({
  base,
  publicDir: 'public',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    sourcemap: false
  }
});
