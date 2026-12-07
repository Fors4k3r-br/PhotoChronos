# Organizador de Fotos — Auditoria v0.6.2

## Base e escopo

- Base utilizada: pacote completo `organizador_de_fotos_v0.6.1.zip` fornecido pelo usuário.
- Versão atualizada para `0.6.2` em `package.json`, `package-lock.json` e na versão exibida pela aplicação.
- Cache do Service Worker atualizado para `photo-organizer-shell-v19`.
- Interface e fluxo principal mantidos; alterações concentradas em leitura EXIF, salvamento e segurança.

## Implementações

### Leitura EXIF JPEG em duas etapas

- O leitor JavaScript continua sendo a primeira tentativa e lê no máximo 192 KB.
- Se os segmentos JPEG não couberem nesse trecho, a estrutura estiver incompleta ou não houver data no leitor rápido, a leitura passa para o ExifTool/WASM.
- A leitura de fallback considera `DateTimeOriginal`, `DateTimeDigitized`, `CreateDate`, `ModifyDate` e datas XMP.
- Corrigida a referência a `fastError` que podia provocar erro secundário ao tratar falhas do ExifTool.
- O ExifTool permanece sob demanda e reutilizado pelo worker/fila já existente.

### Proteção ao substituir originais

- Antes de cada substituição, o arquivo original e o identificador do arquivo são gravados em IndexedDB.
- O backup é persistido antes de abrir o arquivo para escrita. Se o backup não puder ser gravado, a substituição daquele arquivo não começa.
- Após a gravação, a aplicação relê os metadados e confirma a data.
- A operação marca o backup como concluído antes da limpeza. Isso evita que uma interrupção entre a validação e a remoção reverta uma gravação já confirmada.
- Em falha, tenta restaurar os bytes originais e confere tamanho e SHA-256.
- Na próxima abertura, backups pendentes são recuperados automaticamente quando a permissão já está concedida. Se for necessária nova permissão, é exibido um painel para o usuário autorizar a restauração.

**Limite importante:** a recuperação depende de IndexedDB e da persistência do identificador de arquivo oferecida pelo navegador. Limpar os dados do site, remover a origem do navegador ou perder o acesso ao arquivo pode impedir a recuperação. A proteção reduz o risco, mas não substitui um backup externo.

### ZIP quando não há seletor de pasta

- As cópias são reunidas em um único ZIP em vez de disparar um download por foto.
- Os caminhos relativos/subpastas são preservados.
- O ZIP usa armazenamento sem compressão, para não recomprimir as imagens.
- O CRC32 é calculado por fluxo, reduzindo o pico de memória em lotes grandes.
- Mantém os nomes já planejados e as regras existentes para conflitos.

### Dependências e cache

- `package.json` e `package-lock.json` alinhados em `0.6.2`.
- O lockfile foi atualizado/verificado em modo offline (`npm install --package-lock-only --offline`).
- Script `npm run check` ampliado para incluir os novos módulos e o worker.

## Testes executados

| Teste | Resultado |
|---|---|
| Integridade do ZIP original v0.6.1 | Aprovado |
| Sintaxe JavaScript dos módulos, worker e configuração | Aprovado |
| Validação JSON de package.json, package-lock.json e manifest | Aprovado |
| Leitor JPEG: estrutura simples sem data | Aprovado |
| Leitor JPEG: segmento/metadados além de 192 KB aciona fallback | Aprovado |
| Gerador ZIP: nomes UTF-8 e estrutura de subpastas | Aprovado |
| Integridade do ZIP gerado (`unzip -t`) | Aprovado |
| Build de produção com Vite | **Não executado**: `npm ci` excedeu o tempo disponível; tentativa offline confirmou que o pacote Vite 6.4.1 não está no cache local |
| Recuperação IndexedDB/File System Access em navegador real | **Pendente**: requer teste no Chrome Android e em navegador desktop com arquivos reais |
| Gravação/validação real em JPEG, PNG, HEIC, TIFF e WEBP | **Pendente**: testes de integração com fotos reais ainda necessários |

## Recomendações para validação após publicar

1. Testar leitura de JPEG comum e de JPEG com segmento APP1/EXIF grande.
2. Testar cópia no diretório escolhido e cópia em ZIP no Android Chrome.
3. Testar substituição de uma foto descartável e conferir a data após reabrir o arquivo.
4. Interromper uma substituição de teste e verificar o painel de recuperação na próxima abertura.
5. Validar HEIC, TIFF, PNG e WEBP com amostras reais antes de usar substituição em lote.

## Arquivos alterados/adicionados

- `src/js/metadata/engine.js`
- `src/js/metadata/jpegExif.js`
- `src/js/metadata/recoveryStore.js` (novo)
- `src/js/zip.js` (novo)
- `src/js/app.js`
- `src/css/style.css`
- `package.json`
- `package-lock.json`
- `public/service-worker.js`
- `README.md`
