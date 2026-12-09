// Única fonte da versão do app. A cada entrega, edite APENAS este arquivo:
//   - suba "version" e "build" (o build define o nome do cache do service worker);
//   - acrescente uma entrada nova no INÍCIO de "entries" com as mudanças, em linguagem simples.
const changelogData = {
  version: '0.6.11',
  build: 11,
  entries: [
    {
      version: '0.6.11',
      date: '2026-12-08',
      notes: [
        'Fila única na grade da Etapa 1 com suporte a grupos e modo "Seguir ordem da fila".',
        'Arraste unificado com rolagem automática nas bordas e bloqueio de troca ao passar foto sobre grupo.',
        'Confirmação ao soltar foto em grupo e seletor de arquivos separado no Android.'
      ]
    },
    {
      version: '0.6.10',
      date: '2026-12-07',
      notes: [
        'Ajustes iniciais de agrupamento e sincronização de datas.'
      ]
    }
  ]
};

globalThis.PHOTOCHRONOS_CHANGELOG = changelogData;

export const CHANGELOG = changelogData;
export const APP_VERSION = `v${changelogData.version}`;
export const APP_BUILD = changelogData.build;
