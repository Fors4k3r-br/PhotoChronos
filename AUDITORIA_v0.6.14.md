# PhotoChronos v0.6.14 — auditoria das etapas de salvamento e revisão

## Alterações
- Reordenada a navegação para: 1 Fotos, 2 Datas, 3 Salvar, 4 Revisão.
- A etapa 3 concentra modo de salvamento, destino, organização e nomeação.
- A etapa 4 apresenta a revisão final, incluindo modo, destino, organização e nome previsto para cada cópia.
- O progresso e o resultado da exportação permanecem na etapa 4, evitando deslocar o usuário para uma etapa anterior durante a operação.
- Após a exportação, a navegação anterior fica bloqueada; o botão de retorno permite voltar às configurações para iniciar novamente.
- A revisão exibe nomes originais preservados no modo de substituição.

## Verificações
- A validação de sintaxe JavaScript deve ser executada com `npm run check`.
- A integridade do pacote ZIP deve ser validada com `unzip -t`.
- O build Vite e os testes reais em navegador/dispositivo dependem da instalação das dependências e ainda precisam ser executados no ambiente de publicação.

## Limitações conhecidas
- O nome mostrado na revisão é o nome planejado pelo lote. Ao gravar em uma pasta que já contenha um arquivo com o mesmo nome, o mecanismo de exportação pode acrescentar um sufixo para evitar sobrescrita; esse sufixo de conflito só é determinado no momento da gravação.

## Resultado efetivo nesta sessão
- `npm run check`: aprovado (todos os módulos listados passaram em `node --check`).
- HTML: IDs únicos e ordem/posicionamento das etapas conferidos por parser.
- `package.json`, `package-lock.json` (metadado raiz e pacote principal) e `changelog.js`: versão 0.6.14 coerente.
- Teste isolado de `planNames`: aprovados tokens de data/hora e sequência para nomes de arquivo.
- Build Vite: não executado porque `node_modules` não está presente; não foi possível validar a interface em navegador real nesta sessão.
