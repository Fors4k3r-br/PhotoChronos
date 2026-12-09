export const APP_VERSION = '0.6.12';
export const APP_BUILD = 12;

export const CHANGELOG = [
  {
    version: '0.6.12',
    build: 12,
    date: '2026-12-09',
    changes: [
      'Copia changelog.js para dist no build e torna a instalação do Service Worker resiliente no GitHub Pages.',
      'Corrige friendlyError para distinguir erro de leitura do arquivo de origem de permissão da pasta de destino.',
      'Armazena fotos importadas da galeria no armazenamento privado em disco (OPFS/IndexedDB) em vez da RAM.',
      'Carrega miniaturas com <img loading="lazy"> para reduzir tempo de importação e uso de memória.'
    ]
  },
  {
    version: '0.6.11',
    build: 11,
    date: '2026-12-08',
    changes: [
      'Versão base com botão separado para galeria no Android e controle centralizado via changelog.js.'
    ]
  }
];
