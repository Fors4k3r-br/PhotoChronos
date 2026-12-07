# PhotoChronos — Atualização v0.6.3

## Alterações

### Ajuda contextual
- Cada opção de organização de pastas agora possui uma explicação expansível independente.
- A ajuda geral dos campos do padrão de nome foi renomeada para “Entenda os campos do nome”.
- Todas as caixas de ajuda iniciam recolhidas; o JavaScript também força esse estado ao abrir/recarregar a aplicação.
- As escolhas funcionais do usuário não são alteradas por abrir ou fechar as explicações.

### Disponibilidade de “Substituir originais”
- A elegibilidade agora verifica se todos os itens possuem um `FileSystemFileHandle` real com `getFile()` e `createWritable()`, em vez de aceitar qualquer valor truthy em `handle`.
- A importação por pasta solicita acesso `readwrite` desde a seleção, evitando receber handles somente de leitura e depois apresentar uma opção que não poderá gravar.
- A gravação continua verificando/solicitando a permissão de escrita antes de cada substituição e mantendo o mecanismo de backup persistente e validação pós-gravação.
- O seletor comum `<input type=file>` não fornece handles graváveis; nesses casos a substituição permanece desabilitada por segurança. No Android, esse é o fluxo usado para escolher fotos individualmente. A importação de pasta pode habilitar a substituição se o navegador oferecer a API de diretórios e conceder acesso gravável.

## Verificações
- `npm run check`: aprovado (sintaxe dos módulos JS).
- JSON de `package.json`, `package-lock.json` e `public/manifest.json`: validado.
- Integridade do ZIP final: validada com `unzip -t`.
- Build Vite: não executado neste ambiente; depende da instalação das dependências (`npm ci`).
- Teste funcional em Chrome Android/desktop com permissões reais e arquivos reais: pendente.
