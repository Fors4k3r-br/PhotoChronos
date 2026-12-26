# PhotoKairos v0.7.0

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
