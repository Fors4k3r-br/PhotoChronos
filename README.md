# Organizador de Fotos — PWA para GitHub Pages

Aplicação estática para organizar fotografias e ajustar datas EXIF/XMP localmente no navegador.

## Formatos aceitos
JPG, JPEG, PNG, HEIC, HEIF, TIF, TIFF e WEBP. JPG e JPEG usam o mesmo tratamento de imagem.

## Motor de metadados
O projeto integra `@colorhythm/exiftool-wasm` para leitura e gravação local. A API de escrita devolve os bytes modificados; o código relê o resultado e confere a data antes de exportar. O suporte de cada formato depende da estrutura interna do arquivo e deve ser validado com arquivos reais. A biblioteca informa execução no navegador sem upload para servidor: https://github.com/colorhythm/exiftool-wasm

## Executar localmente
Requer Node.js 22 e npm.

```bash
npm install
npm run check
npm run dev
```

## Build de produção

```bash
npm run build
npm run preview
```

## Publicar no GitHub Free
1. Crie um repositório no GitHub e envie todo o conteúdo desta pasta para a branch `main`.
2. No GitHub, abra **Settings → Pages**.
3. Em **Build and deployment → Source**, selecione **GitHub Actions**.
4. O workflow `.github/workflows/deploy.yml` compila e publica automaticamente a cada push na branch `main`.
5. A URL será `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/` (ou a raiz `https://SEU-USUARIO.github.io/` se o repositório for o site de usuário).

O `vite.config.js` identifica o repositório automaticamente no GitHub Actions e define `/NOME-DO-REPOSITORIO/` como base. Localmente usa `./`.

## Dependências e lockfile
As dependências diretas estão fixadas em versões exatas no `package.json`. O workflow usa `npm ci` automaticamente quando `package-lock.json` existir; na primeira publicação, antes do lockfile, usa `npm install`. O ambiente de preparação não conseguiu acessar `registry.npmjs.org` (erro DNS EAI_AGAIN), portanto não foi possível gerar e validar o lockfile aqui. Recomendo gerar e enviar o lockfile antes da publicação executando localmente:

```bash
npm install
```

Inclua o `package-lock.json` no GitHub. Nas execuções seguintes, o workflow passará automaticamente a usar `npm ci`.

## Privacidade e limites
- As fotografias são processadas localmente; não são enviadas ao GitHub Pages.
- O GitHub hospeda somente os arquivos estáticos da aplicação.
- O Service Worker armazena recursos do aplicativo, não fotografias selecionadas pelo usuário.
- O navegador pode limitar acesso a arquivos e substituição direta, especialmente no Android.
- Alterar o arquivo local não atualiza automaticamente uma cópia já existente no Google Fotos; poderá ser necessário reenviar a foto.
- A substituição direta só deve ser usada em navegadores que concedam permissão de escrita. O código tenta validar a gravação e restaurar o conteúdo anterior em caso de falha; para arquivos insubstituíveis, prefira exportar cópias.
