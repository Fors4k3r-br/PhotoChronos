export const APP_VERSION = '0.6.15';
export const APP_BUILD = 15;

export const CHANGELOG = [
  {
    version: '0.6.15',
    build: 15,
    date: '2026-12-09',
    changes: [
      'Move o bloco "Nome dos arquivos" para cima de "Pasta de destino" na etapa de salvamento.',
      'Torna os campos disponíveis ({original}, {data}, {hora}, {ano}, {mes}, {dia}, {n}, {antes}) clicáveis para preencher o modelo do nome.',
      'Adiciona controles numéricos com auto-incremento em Número inicial e Quantidade de digito da sequência.'
    ]
  },
  {
    version: '0.6.14',
    build: 14,
    date: '2026-12-09',
    changes: [
      'Reorganiza a etapa de salvamento antes da revisão final.',
      'Move a revisão para a última aba e exibe modo, destino e nomes previstos.',
      'Mantém o progresso e o resultado da exportação na última aba.'
    ]
  },
  {
    version: '0.6.13',
    build: 13,
    date: '2026-12-09',
    changes: [
      'Recupera as opções de nomeação das cópias na etapa Como deseja salvar.',
      'Integra modelos de nome, sequência, extensão e organização de subpastas ao fluxo de exportação.',
      'Adiciona validação do padrão e prévia do primeiro nome antes de salvar.'
    ]
  },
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
