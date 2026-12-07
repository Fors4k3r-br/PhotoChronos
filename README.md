# PhotoChronos — PWA para GitHub Pages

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


## Importação e destino de arquivos (v0.3.1)
- **Selecionar arquivos** usa `showOpenFilePicker()` em navegadores compatíveis. O seletor não restringe o usuário à biblioteca de fotos; ele pode navegar pelos locais e diretórios apresentados pelo sistema. O fallback é um `<input type="file" multiple>` sem filtro `accept`, e a aplicação filtra as extensões após a seleção.
- **Selecionar pasta** usa `showDirectoryPicker()` e percorre recursivamente as subpastas. O fallback usa `webkitdirectory` quando disponível.
- **Destino das cópias** usa `showDirectoryPicker({mode:'readwrite'})` e grava cada cópia diretamente na pasta escolhida. Se a importação veio de uma pasta, a estrutura de subpastas é recriada no destino. Os arquivos recebem sufixo `_datada`; se já existir um nome igual, é acrescentado um número, sem sobrescrever o arquivo existente.
- Antes de gravar, a aplicação solicita/confere permissão de escrita. Depois de gravar, relê o arquivo e confere tamanho e data EXIF/XMP. Se a validação falhar, tenta remover somente a cópia incompleta. A tela apresenta a lista dos caminhos gravados e os erros.
- Se `showDirectoryPicker()` não existir, o fallback é o download do navegador (normalmente Downloads); nesse modo o navegador não permite que a aplicação imponha uma pasta arbitrária. No Chrome para Android 132 ou superior, a seleção de pasta é suportada.
- JPG e JPEG, PNG, HEIC/HEIF, TIFF e WEBP continuam aceitos. Arquivos não suportados são ignorados com aviso.

### Compatibilidade
A File System Access API está disponível no Chrome para Android a partir da versão 132 e no Chrome/Edge desktop em versões compatíveis. Firefox e Safari não oferecem os mesmos seletores de sistema; nesses casos a aplicação usa os controles de arquivo HTML e downloads. A disponibilidade real depende do navegador, HTTPS e permissões concedidas. Consulte [Chrome for Developers](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access) e [compatibilidade da File System Access API](https://web-platform-dx.github.io/web-features-explorer/features/file-system-access/).


## Correção do seletor no Chrome Android (v0.3.2)
O botão **Selecionar arquivos** agora é um `label` associado diretamente ao `input[type=file]`, acionando o seletor nativo do Android sem depender da File System Access API. No Android, não usamos `showOpenFilePicker`, que em determinadas versões pode encaminhar para um seletor de fotos limitado ou falhar. O input não usa `display:none`/`hidden`, permanecendo acessível ao mecanismo de seleção. Os arquivos continuam filtrados pela aplicação após a seleção (JPG/JPEG, PNG, HEIC/HEIF, TIFF e WEBP).


## Atualizações da versão 0.6.2

- Leitura JPEG em duas etapas: leitor leve primeiro e ExifTool como fallback quando os segmentos EXIF/XMP ultrapassam 192 KB, a estrutura está incompleta ou nenhuma data é encontrada.
- Backup persistente em IndexedDB antes da substituição de cada original. A recuperação verifica o SHA-256 e pode ser retomada na próxima abertura quando houver uma interrupção.
- Quando não há suporte à escolha de pasta, as cópias são reunidas em um ZIP com a estrutura de subpastas preservada. O ZIP é armazenado sem recomprimir as imagens.
- `package.json`, `package-lock.json`, versão exibida e cache do Service Worker atualizados para 0.6.2.

A proteção persistente depende do suporte do navegador a IndexedDB e à serialização de identificadores de arquivos (File System Access API). Se o armazenamento de backup não puder ser confirmado, a substituição daquele original é interrompida antes da gravação.
