# PhotoKairos API (Cloudflare Workers + D1)

Backend para identidade Google, sessão própria e consulta/consumo de créditos diários.

## Recursos nesta etapa

- `POST /api/auth/google`: valida a assinatura RS256 do ID token do Google usando as chaves públicas oficiais, confere emissor, expiração, e-mail verificado e `aud` autorizado; cria/recupera a conta por `google_sub`.
- `GET /api/status`: retorna edição e saldo da data corrente de `America/Sao_Paulo`.
- `POST /api/consume`: registra consumo com `operationId` idempotente e atualização condicional do saldo no D1.
- `GET /api/health`: verificação simples do serviço.
- `POST /api/reward-ad`: permanece desabilitado (HTTP 501) até a validação criptográfica do callback SSV do AdMob ser implementada. O cliente nunca deve poder conceder créditos por conta própria.

A licença é administrada no D1 ou por PRO_ADMIN_EMAILS. Não aceite `edition`, `userId` ou quantidade de bônus enviados pelo cliente como autoridade.

## Preparação Cloudflare

1. Crie o Worker `photokairos-api` e o banco D1 `photokairos-db`.
2. Copie `wrangler.toml.example` para `wrangler.toml` e preencha o `database_id` real.
3. Configure `GOOGLE_CLIENT_ID_FREE`, `GOOGLE_CLIENT_ID_PRO`, `GOOGLE_CLIENT_ID_WEB` e `CORS_ORIGINS` como variáveis de texto. Use `https://fors4k3r-br.github.io,https://localhost` para permitir o PWA publicado e o WebView Android do Capacitor. Opcionalmente, configure `PRO_ADMIN_EMAILS` para contas administrativas Pro. Os três Client IDs são públicos; não os cadastre como secrets.
4. Cadastre o segredo `SESSION_SECRET` com pelo menos 32 caracteres aleatórios usando `wrangler secret put SESSION_SECRET`.
5. Confira o histórico com `npx wrangler d1 migrations list photokairos-db --remote` e, após confirmar que `0001_initial.sql` ainda não foi aplicado, aplique `npx wrangler d1 migrations apply photokairos-db --remote`. A migração `0002` acrescenta os campos Google e as tabelas de eventos ao esquema-base legado.
6. Publique com `npx wrangler deploy`.

Não commite `wrangler.toml` com segredos. Mantenha `wrangler.toml.example` como modelo.

## Contratos

### `POST /api/auth/google`

Body: `{ "idToken": "<Google ID token>" }`.

Retorna `sessionToken`, `expiresIn` e `user` (`id`, `email`, `name`, `edition`). O token de sessão deve ser enviado nas demais rotas como `Authorization: Bearer <sessionToken>`.

### `GET /api/status`

Além da licença, data e contadores, retorna `accountId` e `reservedPhotos`. O saldo exclui reservas ativas. A virada do dia segue America/Sao_Paulo.

### Reserva e confirmação por foto

As rotas POST autenticadas abaixo recebem JSON com `operationId`, um UUID novo para cada tentativa de gravação. Repita o mesmo ID ao reenviar uma requisição sem resposta.

- `/api/reserve` verifica a licença. Para Pro, devolve unlimited sem evento. Para Free, reserva uma foto por até 15 minutos. O lote transacional D1 impede que duas solicitações obtenham o último crédito.
- `/api/commit` confirma uma reserva após a gravação validada, na data da reserva. Reenvios não repetem o débito.
- `/api/cancel` encerra a reserva sem débito após erro ou cancelamento. Eventos vencidos deixam de contar automaticamente, mesmo se o registro continuar pending.
- `/api/consume` continua aceitando operationId e photoCount para consumo direto, respeitando as reservas.

Se faltar rede após a gravação, o app interrompe o lote e guarda a ação e o UUID por conta para sincronização. Reservas vencidas não são debitadas retroativamente. Uma interrupção entre a gravação e o registro local da confirmação pode deixar uma foto sem débito. O servidor não consegue verificar diretamente gravações locais em clientes modificados. Uma nova exportação deliberada cria outro evento.

## Observações de segurança e escopo

- Não confiar em `X-User-Id`; a identidade vem da sessão assinada pelo Worker.
- A sessão é assinada com `SESSION_SECRET`; rotacione-a com planejamento, pois a troca invalida sessões existentes.
- A cota base é 10 fotos por dia. Bônus serão sempre registrados pelo servidor e associados à data de São Paulo.
- A rota de recompensa está intencionalmente fechada até a integração SSV do AdMob. Não substitua essa validação por uma chamada autenticada do app.
- Configure regras de rate limiting no Cloudflare antes de disponibilizar publicamente.
