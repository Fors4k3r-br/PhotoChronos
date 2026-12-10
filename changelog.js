export const APP_VERSION = '0.6.18';
export const APP_BUILD = 18;

export const CHANGELOG = [
  {
    version: '0.6.18',
    build: 18,
    date: '2026-12-10',
    changes: [
      'Adiciona o workflow .github/workflows/android.yml para compilar e gerar o APK Android via Capacitor no GitHub Actions.',
      'Adiciona capacitor.config.json com webDir apontando para dist e integra PhotoChronosSAFPlugin no build Android.'
    ]
  },
  {
    version: '0.6.17',
    build: 17,
    date: '2026-12-10',
    changes: [
      'Liga o controle preserveLastModified na interface e na exportação de cópias e substituição de originais em src/app.js.',
      'Integra os fluxos de fileAccess.js (File System Access API e ponte Android SAF) na seleção de pasta, permissões, leitura e gravação.'
    ]
  },
  {
    version: '0.6.16',
    build: 16,
    date: '2026-12-10',
    changes: [
      'Conclui a integração de src/app.js com leitura rápida de metadados PNG/WEBP, suporte a preserveLastModified e ponte Android SAF.',
      'Atualiza a política network-first do Service Worker para entradas críticas e consolida a fonte única de versão.'
    ]
  },
  {
    version: '0.6.15',
    build: 15,
    date: '2026-12-09',
    changes: [
      'Move o bloco "Nome dos arquivos" para cima de "Pasta de destino" na etapa de salvamento.',
      'Torna os campos disponíveis ({original}, {data}, {hora}, {ano}, {mes}, {dia}, {n}, {antes}) clicáveis para preencher o modelo do nome.',
      'Adiciona controles numéricos com auto-incremento em Número inicial e Quantidade de digito da sequência.'
    ]
  }
];
