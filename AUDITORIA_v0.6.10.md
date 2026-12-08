# PhotoChronos v0.6.10 — ajustes visuais e posição do grupo

## Implementado
- Ícones “i” passam a usar as variáveis de cor do tema: texto/borda de acordo com o botão e contraste automático no tema claro/escuro.
- Botão de fechar do Toast usa vermelho com texto branco e estado hover mais escuro.
- Ao criar um grupo, o cartão do grupo ocupa a posição da primeira foto selecionada na ordem atual da grade. As demais fotos selecionadas deixam de ocupar posições individuais porque passam a integrar o grupo.
- Versão atualizada para 0.6.10 e cache do Service Worker para photo-organizer-shell-v25.

## Verificações
- Verificação sintática JavaScript (`npm run check`).
- Validação JSON de package.json e package-lock.json.
- Integridade do arquivo ZIP.

## Pendente
- Build de produção Vite e testes visuais/funcionais reais em Chrome Android e desktop.
