# PhotoKairos API (Cloudflare Workers + D1)

Backend inicial para identidade Google, sessão própria e consulta/consumo de créditos diários.

## Recursos nesta etapa

- `POST /api/auth/google`: valida a assinatura RS256 do ID token do Google usando as chaves públicas oficiais, confere emissor, expiração, e-mail verificado e `aud` autorizado; cria/recupera a conta por `google_sub`.
- `GET /api/status`: retorna edição e saldo da data corrente de `America/Sao_Paulo`.
- `POST /api/consume`: registra consumo com `operationId` idempotente e atualização condicional do saldo no D1.
- `GET /api/health`: verificação simples do serviço.
- `POST /api/reward-ad`: permanece desabilitado (HTTP 501) até a validação criptográfica do callback SSV do AdMob ser implementada. O cliente nunca deve poder conceder créditos por conta própria.

A edição Pro só pode ser concedida por configuração administrativa (`PRO_ADMIN_EMAILS`) nesta etapa. Não aceite `edition`, `userId` ou quantidade de bônus enviados pelo cliente como autoridade.

## Preparação Cloudflare

1. Crie o Worker `photokairos-api` e o banco D1 `photokairos-db`.
2. Copie `wrangler.toml.example` para `wrangler.toml` e preencha o `database_id` real.
3. Configure `GOOGLE_CLIENT_IDS`, `CORS_ORIGINS` e, opcionalmente, `PRO_ADMIN_EMAILS` em `[vars]`/configuração do Worker.
4. Cadastre o segredo `SESSION_SECRET` com pelo menos 32 caracteres aleatórios usando `wrangler secret put SESSION_SECRET`.
5. Aplique `npx wrangler d1 migrations apply photokairos-db --remote`.
6. Publique com `npx wrangler deploy`.

Não commite `wrangler.toml` com segredos. Mantenha `wrangler.toml.example` como modelo.

## Contratos

### `POST /api/auth/google`

Body: `{ "idToken": "<Google ID token>" }`.

Retorna `sessionToken`, `expiresIn` e `user` (`id`, `email`, `name`, `edition`). O token de sessão deve ser enviado nas demais rotas como `Authorization: Bearer <sessionToken>`.

### `GET /api/status`

Retorna `edition`, `quotaDate`, `unlimited`, `baseDailyLimit`, `dailyLimit`, `bonusPhotos`, `rewardCount`, `usedPhotos` e `remainingPhotos`.

### `POST /api/consume`

Body: `{ "operationId": "identificador-unico-por-exportacao", "photoCount": 3 }`. O identificador deve ser reutilizado em tentativas de sincronização da mesma exportação. A API só contabiliza fotos efetivamente salvas; a integração cliente deverá enviar o evento depois da confirmação de gravação.

## Observações de segurança e escopo

- Não confiar em `X-User-Id`; a identidade vem da sessão assinada pelo Worker.
- A sessão é assinada com `SESSION_SECRET`; rotacione-a com planejamento, pois a troca invalida sessões existentes.
- A cota base é 10 fotos por dia. Bônus serão sempre registrados pelo servidor e associados à data de São Paulo.
- A rota de recompensa está intencionalmente fechada até a integração SSV do AdMob. Não substitua essa validação por uma chamada autenticada do app.
- A integração do cliente, login visual, sincronização offline e botão “Adicionar créditos” pertencem às etapas seguintes; esta etapa não altera seleção de fotos, GPS, SAF, permissões ou AdMob nativo.
- Configure regras de rate limiting no Cloudflare antes de disponibilizar publicamente.
