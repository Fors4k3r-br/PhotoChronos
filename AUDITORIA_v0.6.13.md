# PhotoChronos v0.6.13 — implementação e auditoria

## Implementação
- Reativada a seção recolhível **Nome dos arquivos** na etapa 4.
- Presets: nome original + `_datada`, data/hora, sequência e personalizado.
- Campos personalizados: `{original}`, `{data}`, `{hora}`, `{ano}`, `{mes}`, `{dia}`, `{n}` e `{antes}`.
- Configuração de início e largura da sequência, caixa da extensão, conversão `.jpeg` para `.jpg` e organização de subpastas.
- Prévia do primeiro nome e validação de tokens desconhecidos/chaves incompletas.
- Nomes aplicados ao fluxo de cópias tanto para downloads como para pasta escolhida; o relatório CSV mantém o nome original e registra o caminho/nome salvo.
- Substituição de originais não renomeia arquivos, preservando os nomes existentes.
- Na pasta escolhida, a organização pode manter subpastas, achatar a estrutura ou criar pastas por ano/mês. Em downloads do navegador, a API não permite criar subpastas; os arquivos são baixados no nível padrão.
- Colisões de nomes dentro do lote e nomes já existentes na pasta de destino recebem sufixo numérico para evitar sobrescrita.

## Versão
- `APP_VERSION`: 0.6.13
- `APP_BUILD`: 13
- `package.json` e `package-lock.json`: 0.6.13

## Verificações executadas
- `npm run check`: aprovado (sintaxe dos módulos listados no script).
- Parse do `index.html`: aprovado.
- Consistência das versões `package.json` / `package-lock.json`: aprovada.
- Testes isolados de `naming.js`: presets personalizados, campos, sequência, organização ano/mês, validação de padrão e colisão de nomes: aprovados.

## Limitações dos testes
- `npm ci --no-audit --no-fund` excedeu o tempo limite do ambiente.
- Por isso, o build Vite não pôde ser executado.
- Não foi possível executar testes de interface em navegador/aparelho nesta sessão. Recomenda-se validar a prévia e exportação real antes da publicação.
