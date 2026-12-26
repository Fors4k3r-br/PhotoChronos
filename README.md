# PhotoKairos

A versão e o build ficam em `changelog.js`. Os comandos `npm run check` e `npm run build` atualizam os caches do Service Worker a partir de APP_BUILD.

## Minha conta · Etapa 2

O login é opcional. Na tela inicial, escolha a conta para consultar o saldo do servidor. O login envia a credencial Google ao Worker, que registra nome, e-mail e identificador da conta. A integração não envia fotos. O app guarda apenas a sessão do PhotoKairos e dados de exibição cifrados no IndexedDB. A chave não exportável fica na mesma origem. Proteja todos os sites compartilhando essa origem contra scripts não confiáveis. Se o armazenamento falhar, a sessão fica temporária. Sair remove a sessão local, sem revogar tokens já emitidos no servidor.

A conta inicia como Free por padrão, inclusive no APK Pro. A edição instalada não concede licença no D1. O saldo da conta é informativo nesta etapa. O APK Free mantém cotas e recompensas locais, o APK Pro segue ilimitado e a Web continua ilimitada em testes. Não há cobrança no D1 nem concessão de créditos remotos por anúncios. Nunca inclua SESSION_SECRET, senhas ou keystores no cliente.

### Instalação e testes

1. Copie os arquivos da pasta do projeto, incluindo .github, para a raiz do repositório. Preserve worker/wrangler.toml local. O Worker da etapa 1 e as migrações permanecem iguais.
2. Execute `npm ci`, `npm run check` e `npm run build`. Com Node 22.13 ou superior, rode também `node scripts/test-account-integration.mjs` para testar a sessão com chaves temporárias e SQLite em memória.
3. Publique pelo workflow do GitHub Pages. Em https://fors4k3r-br.github.io/PhotoKairos/ escolha Conectar conta Google e use o botão oficial. Confira nome, e-mail e saldo. Recarregue a página, teste Atualizar sem conexão e reconecte. Saia e recarregue novamente. Confirme que Começar ainda funciona sem login.
4. Gere Free e Pro com os workflows Android atualizados. No Free assinado com anúncios de teste, habilite permitir_ids_teste_apk_assinado apenas para teste interno. Cada cliente Android precisa corresponder ao pacote (br.com.photokairos.app.free ou br.com.photokairos.app.pro) e SHA-1 do certificado que assina a instalação. O Credential Manager usa o ID Web como destinatário do token.
5. Entre com a mesma conta nos dois APKs. Confira que o saldo remoto coincide com a Web. No console D1, use `SELECT edition, COUNT(*) FROM users WHERE google_sub IS NOT NULL GROUP BY edition;` para conferir os totais sem expor dados pessoais. Teste Voltar, galeria, GPS e exportação. A saída em um aparelho preserva as sessões independentes nos outros.
6. Para testar em outra origem, configure-a no OAuth Web e no CORS do Worker. O ambiente local não está autorizado por padrão. Não publique arquivos de configuração privada.

Aplicativo local para ajustar datas e horários de fotos, com edições Free e Pro.


## Backend de contas e créditos (Etapa 1)

A estrutura inicial do backend Cloudflare Workers + D1 está em `worker/`. Consulte `worker/README.md` para configuração do Worker, banco, autenticação Google, sessões e endpoints de cota. A rota de recompensa por anúncio permanece intencionalmente desabilitada até a validação SSV do AdMob; o app não pode conceder créditos por conta própria.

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
