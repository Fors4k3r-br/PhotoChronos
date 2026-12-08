# PhotoChronos v0.6.9 — ajustes de interface

## Implementado
- Na configuração de grupo, os botões “Desfazer grupo”, “Cancelar” e “Salvar grupo” agora usam uma grade de três colunas, mantendo-os alinhados na mesma linha inclusive em telas estreitas.
- Os três botões principais da primeira tela (“Escolher fotos”, “Escolher da galeria” e “Escolher pasta”) mantêm o ícone de informação visualmente dentro do canto superior direito do botão.
- Removidos os ícones de informação duplicados dos botões compactos da barra de ferramentas; assim, existem somente três controles de informação no HTML.
- Toast agora mostra um botão “×” para fechar a mensagem imediatamente. O fechamento manual também cancela o temporizador automático.
- Versão atualizada para 0.6.9 e cache do Service Worker para photo-organizer-shell-v24.

## Verificações realizadas
- `npm run check`: aprovado (verificação sintática dos módulos JavaScript, incluindo o ponto de entrada `src/app.js`).
- HTML analisado com `html.parser`: aprovado.
- `package.json` e `package-lock.json`: versão 0.6.9 alinhada.
- Contagem de ícones de informação no HTML: exatamente 3; nenhum ícone nos botões compactos.
- ZIP: integridade verificada com `unzip -t`.

## Pendente
- Build de produção Vite não executado: dependência local `node_modules/.bin/vite` não está instalada neste ambiente.
- Teste visual/funcional real em Chrome Android e desktop ainda necessário.
