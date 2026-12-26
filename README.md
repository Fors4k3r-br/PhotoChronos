# PhotoKairos

A versão e o build ficam em `changelog.js`. Os comandos `npm run check` e `npm run build` atualizam os caches do Service Worker a partir de APP_BUILD.

## Atualização da 0.7.3 · Pendências

Copie o conteúdo de PhotoKairos-main para a raiz do projeto, incluindo as pastas ocultas. Preserve o wrangler.toml local. Se a Etapa 3 já está em produção, atualize apenas o cliente pelo GitHub Pages e pelos workflows dos APKs. Não republique o Worker, não recrie o segredo e não reaplique migrações.

A retomada vale para o lote aberto. Nova sessão descarta a fila. Mantenha o app aberto e a permissão da pasta até concluir. O botão Processar fotos pendentes considera apenas os itens sem créditos. Para erros, cancelamentos ou mudanças de configuração, use Alterar configurações. A numeração dos nomes é calculada sobre o lote original. O saldo na Revisão é uma consulta. O servidor autoriza novamente ao salvar.

### Roteiro de verificação

1. No APK Free com conta Free, confira cota, adicionais, fotos utilizadas, saldo e renovação. Selecione mais fotos do que o saldo, por exemplo 10 com 8 disponíveis. Use uma pasta vazia. Confira a previsão na Revisão.
2. Aceite salvar 8. Confira 8 salvas, 2 pendentes e 0 erros. Exporte CSV e diagnóstico. Procure a coluna Situação e a seção exportResults do JSON. Os contadores nessa seção representam o lote, separados dos avisos técnicos.
3. Toque em Processar fotos pendentes sem saldo. O aviso deve exibir apenas Entendi. Após a renovação ou liberação de créditos de teste, retome na mesma sessão. Verifique 10 arquivos distintos, incluindo os dois últimos com datas e nomes previstos, e apenas dois consumos adicionais.
4. Em outro lote parcial, use Alterar configurações e avance à Revisão. Confira a quantidade pendente no botão e na lista. Confirme que o APK Pro e a Web continuam ilimitados.

## Etapa 3 · Licença e consumo

No APK Free, é possível escolher e preparar fotos sem entrar. Para exportar, entre com Google e mantenha acesso à internet, inclusive com uma conta Pro. Para cópias, escolha uma pasta em Salvar. O aplicativo verifica a gravação antes de confirmar o consumo. O APK Pro e a Web continuam ilimitados, sem depender de login para exportar.

O servidor concede à conta Free dez fotos por dia de Brasília, mais bônus existentes no dia. A cota anterior do aparelho não é importada. A conta Pro dispensa a cota mesmo no APK Free. Instalar o APK Pro não promove a conta. Os anúncios premiados estão pausados até a validação SSV.

O app envia ao Worker a credencial Google durante o login. A sessão do PhotoKairos e os dados de exibição são cifrados no IndexedDB. Proteja todos os sites na mesma origem contra scripts não confiáveis. Sair remove a sessão local. Os eventos de cota não levam imagens, nomes ou coordenadas. Nunca inclua SESSION_SECRET, senhas ou keystores no repositório.

### Atualização a partir da Etapa 2

1. Copie o conteúdo de PhotoKairos-main para a raiz do projeto, incluindo .github. Preserve worker/wrangler.toml local e os segredos já configurados. Não há migração nova.
2. Na raiz, com Node 22.13 ou superior, execute `npm ci`, `npm run check`, `npm run test:account` e `npm run build`. O teste de integração usa SQLite em memória e credenciais simuladas.
3. Publique primeiro a nova API. Em PowerShell, a partir da raiz do projeto, faça a verificação e o envio da versão sem mudar o tráfego.

```powershell
Set-Location .\worker
npx.cmd wrangler deploy --dry-run
npx.cmd wrangler versions upload --message "PhotoKairos Etapa 3 - cotas"
npx.cmd wrangler versions list
```

Confira com `npx.cmd wrangler versions view ID_DA_VERSAO` a presença de SESSION_SECRET, DB, CORS_ORIGINS e dos três clientes Google. Substitua ID_DA_VERSAO pelo identificador recebido. Em seguida use `npx.cmd wrangler versions deploy`, selecione a versão enviada e destine 100% do tráfego. Confirme com `npx.cmd wrangler deployments status`. Não recrie o segredo. Sem a API atualizada, o novo APK Free bloqueia a exportação.
4. Atualize o GitHub Pages e gere os APKs nos dois workflows. No Free assinado com IDs AdMob de teste, use a opção permitir_ids_teste_apk_assinado somente para teste interno. Preserve as chaves de assinatura atuais.
5. Não distribua APKs antigos como clientes da cota compartilhada. Eles ainda usam a regra local.

### Teste com fotos descartáveis

- APK Free desconectado da conta ou sem internet deve impedir a exportação. Entre, escolha uma pasta vazia e salve duas cópias com uma conta Free de saldo 10. Atualize o painel no Desktop e confira 8 disponíveis. Atualizar de novo não muda o valor.
- Cancele antes de gravar ou negue a permissão e confirme que o consumo não sobe. Teste um lote maior que o saldo e aceite apenas as fotos disponíveis. Ao repetir, os sucessos anteriores ficam fora da tentativa.
- Promova a conta de teste para Pro no D1 e clique em Atualizar. No APK Free, confirme exportação sem débito. Volte para Free e confira a retomada do saldo anterior. Web e APK Pro não debitam.
- Em caso de queda após salvar, reconecte e toque em Atualizar no mesmo APK Free. Não repita a gravação já concluída. Veja os limites de recuperação em worker/README.md.

```sql
SELECT quota_date, used_photos, bonus_photos, reward_count
FROM daily_quotas ORDER BY quota_date DESC LIMIT 10;
```

## Identidade visual

- `branding/pwa/free/`: ícones PWA da edição Free.
- `branding/pwa/pro/`: ícones PWA da edição Pro.
- `branding/android/free/` e `branding/android/pro/`: camadas foreground/background para ícones adaptativos Android e XML.
- `branding/logo/`: logotipo principal e favicon usados na tela Início e no navegador.
- `public/icons/`: conjunto Free de fallback. O build Vite seleciona a edição pelo valor `VITE_APP_EDITION` e substitui os ícones/manifesto no `dist`.
- A tela Início usa o logotipo principal `photokairos-logo-512.png`; o nome da edição aparece junto à versão.

## Builds

- PWA Free: `VITE_APP_EDITION=free npm run build`
- PWA Pro: `VITE_APP_EDITION=pro npm run build`
- APK Free/Pro: workflows `android_free.yml` e `android.yml`; cada workflow seleciona os assets nativos correspondentes.

## Integridade GPS no Android PWA

Ao salvar cópias importadas de ZIP pelo File System Access API, a validação continua byte a byte. A exceção é deliberadamente restrita à anomalia documentada do Android PWA em que **somente** os dois bytes dos valores `GPSLatitudeRef` e `GPSLongitudeRef` são lidos como `0x00` no readback, enquanto:

- o JPEG de origem tem referências válidas `N/S` e `E/W`;
- coordenadas, versão GPS e altitude permanecem idênticas;
- os offsets das duas referências continuam os mesmos;
- o tamanho do arquivo permanece igual;
- todos os demais bytes são idênticos.

A exceção vale apenas para Android PWA + fotos JPEG importadas de ZIP. A ocorrência é registrada como atenção no diagnóstico. Qualquer outra divergência continua bloqueando a validação e preservando a cópia não validada para investigação, conforme a política anterior. Desktop PWA e APK/SAF não usam essa exceção.

## Verificações

`npm run check` executa verificações de sintaxe e testes automatizados, incluindo um caso sintético para a anomalia GPS e outro que garante a rejeição de qualquer divergência adicional.


## v0.6.86

Correção da validação de leitura GPS no Android PWA para JPEGs importados de ZIP: a exceção aceita somente os dois bytes de referência GPS que retornam como `0x00`, após confirmar que todos os demais bytes e o tamanho permanecem idênticos. A mesma classificação é aplicada à leitura pelo handle original e pelo handle reaberto. APK/SAF e Desktop PWA permanecem fora da exceção.
