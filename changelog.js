export const APP_VERSION = '0.6.23';
export const APP_BUILD = 23;

export const CHANGELOG = [
  {
    version: '0.6.23',
    build: 23,
    date: '2026-12-10',
    changes: [
      'Adiciona validação automática de versão, build e integridade do changelog.js no fluxo de build e deploy.',
      'Torna o Service Worker mais resiliente offline, usando o index.html em cache como fallback em falhas de navegação.',
      'Exibe resumo detalhado em falhas de lote com o placar de acertos, a causa principal do erro e orientação para tentar novamente.'
    ]
  },
  {
    version: '0.6.22',
    build: 22,
    date: '2026-12-10',
    changes: [
      'Adiciona a aba Início com apresentação, recursos, privacidade e versão dinâmica.',
      'O PWA no Chrome Android carrega miniaturas sob demanda, preservando o comportamento eager do APK e do desktop.',
      'Após salvamento totalmente bem-sucedido, bloqueia Alterar configurações; em caso de falha ou resultado parcial, permite corrigir e tentar novamente.'
    ]
  },
  {
    version: '0.6.21',
    build: 21,
    date: '2026-12-10',
    changes: [
      'Implementa seleção de pastas de origem e destino no APK Android pelo Storage Access Framework (SAF).',
      'Mantém URLs das miniaturas estáveis durante a organização e evita recarregamentos lazy instáveis no WebView.',
      'Posiciona as barras de carregamento e revisão imediatamente abaixo das abas e compacta a barra inferior no APK.'
    ]
  },
  {
    version: '0.6.20',
    build: 20,
    date: '2026-12-10',
    changes: [
      'Usa ./node_modules/.bin/cap e ./node_modules/.bin/capacitor-assets no workflow android.yml evitando "could not determine executable to run" no npx.'
    ]
  },
  {
    version: '0.6.19',
    build: 19,
    date: '2026-12-10',
    changes: [
      'Corrige quebras de linha e escapes no workflow .github/workflows/android.yml e executa npx cap sync android após ajustar build.gradle e o plugin SAF.'
    ]
  },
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
  }
];
