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