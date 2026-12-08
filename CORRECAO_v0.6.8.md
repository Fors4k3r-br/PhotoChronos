# Correção PhotoChronos v0.6.8

## Problema identificado
O HTML carregava `src/js/app.js` (código antigo), que tentava registrar um evento em `#infoPopoverClose`, elemento inexistente no HTML. Isso causava `Cannot read properties of null (reading 'addEventListener')` e interrompia a inicialização.

## Correções
- O HTML agora carrega `src/app.js`, a entrada mais recente, que registra eventos de forma defensiva quando elementos opcionais não existem.
- Corrigido o caminho de importação do motor de metadados para `src/js/metadata/engine.js`.
- Adicionado `accept` ao seletor de arquivos e ao seletor de pasta para as extensões JPG/JPEG, PNG, HEIC/HEIF, TIF/TIFF e WEBP, mantendo os inputs nativos do navegador.
- Cache do service worker atualizado para v23.
- Versões de `package.json` e `package-lock.json` alinhadas em 0.6.8.

## Verificações
- Verificação de sintaxe JavaScript executada com `node --check`.
- JSON de package e lockfile validado.
- Integridade do ZIP validada.
- Build Vite e teste real no navegador/dispositivo não foram executados nesta correção.
