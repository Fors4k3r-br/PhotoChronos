# PhotoChronos — Atualização v0.6.4

## Alterações

### Aviso na primeira etapa
- Incluído aviso visível na aba **Fotos** informando que a substituição dos originais exige importar por **Escolher pasta** e depende do suporte do navegador à permissão de gravação.
- Esclarece que selecionar fotos individualmente permite criar cópias, mas não substituir os originais.

### Leitura confiável durante o processamento
- Antes de processar uma foto obtida por `FileSystemFileHandle`, o aplicativo solicita uma referência `File` atualizada por `getFile()` e testa a leitura de um pequeno trecho.
- A referência atualizada só é aceita se tamanho e `lastModified` continuarem iguais aos dados importados; se o arquivo mudou, o processamento é interrompido para evitar alterar um arquivo diferente do revisado.
- A atualização é aplicada tanto ao fluxo de cópias quanto ao de substituição de originais.
- Na validação de uma cópia gravada, o aplicativo tenta obter e ler novamente a referência uma segunda vez antes de declarar erro. Se ainda falhar, apresenta mensagem que diferencia falha de validação de falha de gravação.
- Nenhuma falha de leitura é ignorada e a cópia incompleta continua sendo removida pelo mecanismo de segurança existente.

## Verificações
- `npm run check`: aprovado (sintaxe dos módulos JavaScript).
- `package.json`, `package-lock.json` e `manifest.json`: JSON válido; versões do pacote alinhadas em 0.6.4.
- HTML principal: analisado com parser HTML padrão do Python.
- Service Worker: cache atualizado para `photo-organizer-shell-v22`.
- ZIP: integridade verificada com `unzip -t`.
- Build Vite: não concluído neste ambiente; `npm ci` excedeu o tempo disponível e, em seguida, `vite` não estava instalado. Não declarar build de produção aprovado.
- Teste real com navegador/Android, permissões e arquivos do usuário: pendente.

## Observação sobre o erro reportado
A mensagem técnica indica falha ao ler uma referência de arquivo durante a leitura rápida/ExifTool. Ela não comprova, por si só, que a pasta de destino perdeu permissão de gravação. A v0.6.4 atualiza as referências de origem antes do processamento e repete a leitura de validação da cópia recém-gravada uma vez, mantendo a validação estrita.
