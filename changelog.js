export const APP_VERSION = '0.7.4';
export const APP_BUILD = 104;

export const CHANGELOG = [
  {
    version: '0.7.4',
    build: 104,
    date: '2026-12-26',
    changes: [
      'A conclusão, o CSV e o diagnóstico distinguem falta de créditos, cancelamento, proteção de GPS e erros reais.',
      'Processar fotos pendentes retoma somente as fotos que aguardam créditos, mantendo a ordem e as configurações do lote.',
      'A Revisão do APK Free mostra a disponibilidade da conta e quantas fotos poderão ficar pendentes.',
      'Minha conta detalha cota, bônus, consumo, saldo e renovação. O aviso de saldo esgotado tem apenas a opção Entendi.'
    ]
  },
  {
    version: '0.7.3',
    build: 103,
    date: '2026-12-26',
    changes: [
      'O APK Free exige login e internet ao exportar. A cota diária é compartilhada entre aparelhos pela conta Google.',
      'A conta Pro permite exportar sem limite no APK Free. O APK Pro e a versão Web continuam ilimitados.',
      'Reserva de saldo por foto, confirmação após salvar e retomada de confirmações pendentes sem débito duplicado.',
      'Anúncios premiados pausados até a validação de recompensas pelo servidor.'
    ]
  },
  {
    version: '0.7.2',
    build: 102,
    date: '2026-12-26',
    changes: [
      'Login opcional com Google na tela inicial da Web, PWA e APKs Android Free e Pro.',
      'Minha conta mostra a licença e o saldo informado pelo servidor, com atualização e saída neste dispositivo.',
      'Sessão local cifrada, com aviso de expiração e recuperação após falhas de conexão. Mantidas as regras locais de exportação.'
    ]
  },
  {
    version: '0.7.1',
    build: 101,
    date: '2026-12-26',
    changes: [
      'Worker: aceita os três Client IDs Google cadastrados separadamente no Cloudflare e valida também o aplicativo solicitante (azp) e os tempos obrigatórios do token.',
      'D1: separa o esquema legado já existente das novas colunas de identidade Google e das tabelas idempotentes de uso/recompensa por meio de migração incremental.',
      'Testes de importação PWA e política de toast importam APP_VERSION, APP_BUILD e CHANGELOG diretamente de changelog.js; a validação dos caches usa APP_BUILD, sem versões fixas.',
      'Mantém a recompensa Rewarded desabilitada até a validação SSV do AdMob e preserva os fluxos nativos do APK, GPS, SAF, permissões e funcionamento offline.'
    ]
  },
  {
    version: '0.7.0',
    build: 100,
    date: '2026-12-26',
    changes: [
      'Adiciona a estrutura inicial do backend Cloudflare Workers + D1 para contas Google, sessões autenticadas e cotas diárias.',
      'Implementa consulta de saldo e consumo idempotente de fotos no servidor, com data baseada em America/Sao_Paulo.',
      'Mantém a concessão de créditos por anúncio desabilitada até a validação SSV do AdMob; nenhuma recompensa pode ser criada pelo cliente.',
      'Não altera os fluxos nativos do APK, seleção de fotos, GPS, SAF, permissões ou funcionamento offline.'
    ]
  },
  {
    version: '0.6.99',
    build: 99,
    date: '2026-12-25',
    changes: [
      'Padroniza os toasts por categoria: sucesso 1.200 ms, informação 2.000 ms, aviso 2.500 ms e erro 3.000 ms.',
      'Remove notificações redundantes durante a extração do ZIP e antes da abertura do anúncio premiado; mantém as mensagens de conclusão e falha.',
      'Preserva o layout, as cores, as animações e os controles visuais do toast.'
    ]
  },
  {
    version: '0.6.98',
    build: 98,
    date: '2026-12-25',
    changes: [
      'No Android PWA e no Desktop PWA, Importar ZIP passa a ser a primeira opção e o botão principal da tela inicial de importação.',
      'Remove a cota diária de 10 fotos somente nos PWAs para permitir testes sem limitação; a cota e as recompensas do APK Free permanecem inalteradas.',
      'Mantém os fluxos nativos do APK Free/Pro sem alterações.'
    ]
  },
  {
    version: '0.6.97',
    build: 97,
    date: '2026-12-25',
    changes: [
      'Corrige no Android PWA o botão físico Voltar que só funcionava na primeira vez: o sentinela de histórico passa a ser criado apenas com ativação real do usuário, em um pool de entradas não ignoráveis pelo Chrome.',
      'Apara o histórico para um único sentinela ao entrar em Início/Fotos, preservando o duplo toque com aviso para fechar o PWA e evitando que o Voltar volte uma página do navegador.',
      'Mantém ações contextuais por aba e estado de processamento, o reload real de Nova sessão com retorno à aba Fotos e a implementação do APK Free/Pro integralmente inalterada.',
      'Sincroniza a duração do aviso com a janela curta do duplo toque e adiciona testes automatizados da gestão do histórico no PWA.'
    ]
  },
  {
    version: '0.6.96',
    build: 96,
    date: '2026-12-25',
    changes: [
      'Restaura os arquivos de identidade visual nativa branding/android/free e branding/android/pro necessários à geração dos ícones dos APKs.',
      'Preserva as correções de integração do botão físico Voltar e do espaçamento superior do APK da versão 0.6.95.'
    ]
  },
  {
    version: '0.6.95',
    build: 95,
    date: '2026-12-25',
    changes: [
      'Corrige a autodescoberta do plugin Capacitor App nos APKs Free e Pro, declarando a dependência antes do cap sync para registrar o evento físico backButton.',
      'Melhora o diagnóstico do registro do botão físico Voltar e confirma o listener instalado no runtime Android.',
      'Remove o safe-area-inset-top duplicado do cabeçalho APK; MainActivity já aplica os WindowInsets nativos.',
      'Preserva o reload real somente nos PWAs, com retorno à aba Fotos, e o reset em memória no APK.',
      'Mantém o tema aplicado antes do CSS para evitar flash visual.'
    ]
  },
  {
    version: '0.6.94',
    build: 94,
    date: '2026-12-24',
    changes: [
      'Implementa o botão Voltar por contexto: duplo toque para sair em Início/Fotos; navegação entre etapas; ações de Nova sessão ou Alterar configurações conforme o resultado.',
      'No Android PWA e Desktop PWA, Nova sessão recarrega a página e reabre na aba Fotos; APK mantém reset em memória.',
      'Aplica o tema antes do carregamento do CSS para evitar flash visual e prepara o registro do plugin Capacitor App nos builds Android.'
    ]
  },
  {
    version: '0.6.93',
    build: 93,
    date: '2026-12-24',
    changes: [
      'No Android PWA, o botão Nova sessão invalida operações antigas, limpa o staging temporário e recarrega a página para reinicializar o contexto JavaScript.',
      'APK Free/Pro e Desktop PWA mantêm o fluxo anterior de Nova sessão, sem recarga.'
    ]
  },
  {
    version: '0.6.92',
    build: 92,
    date: '2026-12-24',
    changes: [
      'No Android PWA, a importação de fotos extraídas de ZIP não aguarda mais a fila global de captura usada por outras origens.',
      'Nova sessão invalida filas e operações temporárias antigas; gravações atrasadas não podem reaparecer no OPFS/IndexedDB nem continuar alterando o estado da sessão seguinte.',
      'Adiciona proteção de geração de sessão ao staging do Android PWA, mantendo inalterados os fluxos APK Free/Pro e desktop.'
    ]
  },
  {
    version: '0.6.91',
    build: 91,
    date: '2026-12-24',
    changes: [
      'No Android PWA, valida o hash do JPEG processado e dos bytes enviados antes de fechar a gravação; a leitura posterior do destino passa a ser diagnóstica quando o provedor retorna a assinatura conhecida de GPS ocultado.',
      'A divergência de leitura compatível com redação GPS é registrada como atenção, sem reprovar a cópia nem repetir a gravação; falhas genéricas de integridade continuam bloqueando a aprovação.',
      'Se a leitura do destino não estiver disponível no Android PWA, registra a limitação separadamente após a gravação concluída; APK Free/Pro e desktop mantêm a validação anterior.',
      'Amplia a instrumentação SHA-256 para JPEGs gravados pelo Android PWA e adiciona testes que garantem que a exceção não se aplica ao APK nem ao desktop.'
    ]
  },
  {
    version: '0.6.90',
    build: 90,
    date: '2026-12-24',
    changes: [
      'No Android PWA, aplica a máscara de "Nome dos arquivos" no mesmo instante da alteração da data, para que o nome planejado na prévia seja o nome efetivamente gravado nas fotos importadas de ZIP, sem inserir separadores nem alterar tokens.',
      'Mantém a cópia na pasta escolhida quando o provedor Android oculta o GPS na leitura via File System Access, após tentar reescrever o arquivo em bloco único; não baixa mais uma segunda cópia redundante em Downloads.',
      'Registra separadamente a redação do provedor, a tentativa em bloco único e a confirmação dos bytes gravados no diagnóstico, sem expor coordenadas, e adiciona testes automatizados da máscara personalizada e da renomeação junto com a data.',
      'Mantém inalterados os fluxos nativos APK free/pro e desktop.'
    ]
  },
  {
    version: '0.6.89',
    build: 89,
    date: '2026-12-24',
    changes: [
      'Corrige a perda de coordenadas GPS ao salvar JPEGs importados de ZIP no Android PWA: detecta a redação de localização imposta pelo provedor Android/MediaStore e envia a cópia exata para Downloads, preserve os bytes e o GPS.',
      'Avisa ao escolher pastas de mídia (DCIM/Pictures) no Android PWA, onde o provedor pode ocultar os dados de localização por privacidade, recomendando Download/Documents ou a opção Baixar cópia.',
      'Registra a assinatura da redação do provedor no diagnóstico, sem expor coordenadas, e adiciona teste automatizado que distingue redação de GPS de corrupção genérica de gravação.',
      'Mantém inalterados os fluxos nativos APK free/pro e desktop.'
    ]
  },
  {
    version: '0.6.88',
    build: 88,
    date: '2026-12-23',
    changes: [
      'Adiciona rastreamento SHA-256 da gravação no Android PWA para JPEGs importados de ZIP, sem alterar o fluxo nativo APK/SAF.',
      'Calcula o hash do JPEG processado e dos blocos exatos enviados ao WritableFileStream; registra os bytes das referências GPS imediatamente antes da escrita, sem coordenadas.',
      'Após close(), calcula hashes e bytes GPS da leitura do handle original e do handle reaberto, classificando divergência no payload de escrita ou na leitura posterior.',
      'Mantém a validação byte a byte existente e preserva cópias inconclusivas para investigação; adiciona testes automatizados da classificação e do registro dos bytes GPS.'
    ]
  },
  {
    version: '0.6.87',
    build: 87,
    date: '2026-12-23',
    changes: [
      'Substitui a aceitação automática da anomalia de referências GPS zeradas por uma investigação de leitura independente no Android PWA ao salvar JPEGs provenientes de ZIP.',
      'Após fechar a gravação e reabrir o arquivo por um novo handle, testa arrayBuffer(), stream() e leitura em blocos de 1 MB; somente uma leitura integral byte a byte idêntica confirma a cópia.',
      'Registra resultados sem coordenadas pessoais, separa a observação do handle original da validação final e preserva cópias inconclusivas para investigação, sem declará-las concluídas.',
      'Adiciona testes automatizados para leitura exata e para rejeição de referências GPS convertidas em 0x00; mantém o fluxo nativo APK/SAF e demais plataformas fora desta instrumentação.'
    ]
  },
  {
    version: '0.6.86',
    build: 86,
    date: '2026-12-23',
    changes: [
      'Corrige a classificação da anomalia de leitura GPS no Android PWA para ZIPs JPEG: valida as referências na origem e exige que somente os dois bytes GPS sejam lidos como 0x00.',
      'Aplica a exceção restrita tanto à leitura do handle original quanto à reabertura do handle; qualquer outra divergência continua bloqueando a cópia.',
      'Mantém o APK/SAF e o Desktop PWA fora da exceção.'
    ]
  },
  {
    version: '0.6.85',
    build: 85,
    date: '2026-12-23',
    changes: [
      'Adota a identidade PhotoKairos, com logotipo principal e ícones distintos para as edições Free e Pro no PWA e nos APKs.',
      'No Android PWA, reconhece exclusivamente a anomalia de leitura FSA em que os dois bytes das referências GPS N/S e E/W retornam como NUL, desde que todos os demais bytes, coordenadas, versão e altitude permaneçam idênticos.',
      'Mantém bloqueio para qualquer outra divergência de integridade e registra a anomalia aceita como atenção no diagnóstico; fluxo nativo APK/SAF permanece preservado.'
    ]
  },
  {
    version: '0.6.84',
    build: 84,
    date: '2026-12-22',
    changes: [
      'No salvamento por File System Access do PWA/desktop, preserva a cópia quando a conferência byte a byte final detecta divergência, em vez de apagá-la automaticamente.',
      'Registra explicitamente o nome e o estado não validado da cópia preservada; a exportação continua marcada como falha e não contabiliza o arquivo como salvo com sucesso.',
      'Orienta a anexar o arquivo preservado junto ao diagnóstico para inspeção independente. Falhas diferentes de divergência continuam removendo arquivos incompletos; APK/SAF permanece inalterado.'
    ]
  },
  {
    version: '0.6.83',
    build: 83,
    date: '2026-12-22',
    changes: [
      'No PWA e desktop, grava cópias no File System Access com posições explícitas por bloco, evitando depender do cursor sequencial do stream.',
      'Após fechar a gravação, compara a leitura do handle original com uma segunda leitura obtida ao reabrir o arquivo pelo diretório, registrando diagnósticos independentes para localizar divergências persistidas ou de leitura.',
      'Mantém a verificação byte a byte obrigatória e a remoção de cópias incompletas; o fluxo Android APK/SAF não é alterado.'
    ]
  },
  {
    version: '0.6.82',
    build: 82,
    date: '2026-12-21',
    changes: [
      'Centraliza a identificação das plataformas Android APK, Android PWA e desktop PWA, com políticas explícitas de aquisição e despacho equivalente a case/of.',
      'Mantém o parser EXIF/GPS e o motor de processamento compartilhados, preservando as regras existentes de staging e seleção por plataforma.',
      'Adiciona checkpoints de diagnóstico GPS no Android PWA ao importar ZIP: arquivo de origem, resultado após gravação das datas e arquivo lido do destino, sem registrar coordenadas.',
      'Amplia os testes para confirmar que a extração ZIP preserva bytes e GPS e que a gravação direta de datas JPEG mantém as referências GPS.'
    ]
  },
  {
    version: '0.6.81',
    build: 81,
    date: '2026-12-21',
    changes: [
      'Na tela inicial do APK, ao tocar em Começar, verifica e solicita as permissões de leitura de mídia e acesso à localização GPS, respeitando as versões do Android e permitindo continuar se forem negadas.',
      'Na tela de conclusão do processamento, adiciona Exportar diagnóstico ao lado do relatório CSV, sem exigir nova sessão ou retorno às etapas anteriores.',
      'Mantém os fluxos de seleção, leitura e salvamento do PWA e desktop sem mudanças; preserva o CSS de referência dos toasts.'
    ]
  },
  {
    version: '0.6.80',
    build: 80,
    date: '2026-12-21',
    changes: [
      'Reverte a instrumentação experimental de dupla leitura do salvamento introduzida na versão 0.6.79, restaurando o fluxo de conferência da versão 0.6.78.',
      'Mantém os módulos de leitura GPS/EXIF, o staging e os fluxos nativos Android/SAF sem alterações em relação à base 0.6.78.',
      'Preserva integralmente o CSS de referência dos toasts e a duração de 1.800 ms.'
    ]
  },
  {
    version: '0.6.79',
    build: 79,
    date: '2026-12-21',
    changes: [
      'No PWA e desktop web, registra o fechamento da gravação e realiza duas leituras independentes do arquivo salvo para distinguir divergência persistente de inconsistência de leitura.',
      'Compara também as duas leituras entre si e registra tempos, quantidade de blocos, tamanhos e janelas hexadecimais limitadas da primeira divergência, sem incluir conteúdo completo nem coordenadas GPS.',
      'Preserva a verificação de integridade, o CSS de referência dos toasts e os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.78',
    build: 78,
    date: '2026-12-21',
    changes: [
      'Aplica integralmente o CSS de referência dos toasts, incluindo seletores por ID e classe, dimensionamento, estados visíveis, botão de fechar, quatro tipos de notificação e acessibilidade para movimento reduzido.',
      'Preserva a centralização, adaptação aos temas claro e escuro e duração de 1.800 ms implementadas na versão 0.6.77.',
      'Não altera o diagnóstico de integridade ao salvar nem os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.77',
    build: 77,
    date: '2026-12-21',
    changes: [
      'Amplia o diagnóstico de divergência ao salvar com janelas hexadecimais limitadas a 32 bytes antes e depois do primeiro byte divergente, sem registrar o conteúdo completo da foto.',
      'Padroniza os toasts nos tipos informação, aviso, erro e sucesso, preservando o CSS centralizado adaptado aos temas e a duração de 1.800 ms.',
      'Mantém as verificações de integridade, a ordem dos blocos da guia Salvar e os fluxos nativos do APK sem alterações.'
    ]
  },
  {
    version: '0.6.76',
    build: 76,
    date: '2026-12-21',
    changes: [
      'Move o bloco Pasta de destino para antes de Nome dos arquivos na guia Salvar, em todas as plataformas.',
      'Inclui uma seção saveIntegrity explícita no JSON de diagnóstico, com os bytes hexadecimais, posição da divergência, tamanhos, destino e modo de gravação.',
      'Identifica visualmente os registros de integridade no painel técnico. Não altera a lógica de gravação nem os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.75',
    build: 75,
    date: '2026-12-21',
    changes: [
      'Na gravação de cópias pelo File System Access, grava os bytes processados em blocos Uint8Array de 4 MB e mantém a conferência integral antes de confirmar o salvamento.',
      'O diagnóstico de integridade registra também os valores hexadecimais dos dois bytes na primeira divergência, sem registrar conteúdo da foto.',
      'Restaura o toast centralizado, com cores dos temas claro/escuro, transição suave e duração fixa de 1.800 ms.',
      'Mantém a alternância dos ícones de tema e os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.74',
    build: 74,
    date: '2026-12-21',
    changes: [
      'Adiciona diagnóstico detalhado da conferência byte a byte após salvar uma cópia, registrando tamanhos e a posição da primeira divergência sem expor conteúdo da foto nem ignorar falhas de integridade.',
      'Corrige a alternância visual dos ícones de lua e sol no botão de tema, mantendo o tema aplicado em document.documentElement.',
      'Mantém a importação ZIP, a espera de retorno do navegador e os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.73',
    build: 73,
    date: '2026-12-21',
    changes: [
      'Adiciona Importar ZIP no PWA e desktop: extrai fotos localmente sem regravar os bytes dos arquivos.',
      'Valida estrutura, tamanho e CRC-32 das entradas; rejeita arquivos protegidos, caminhos inseguros e formatos ZIP não suportados. O fluxo nativo do APK não foi alterado.'
    ]
  },
  {
    version: '0.6.72',
    build: 72,
    date: '2026-12-18',
    changes: [
      'Corrige o arraste de fotos entre grupos adjacentes: as bordas dos cartões de grupo permitem inserir a foto antes ou depois, sem exigir uma foto intermediária.',
      'Preserva a região central do cartão como destino para adicionar a foto ao grupo; aplica-se igualmente ao PWA, desktop e APK.'
    ]
  },
  {
    version: '0.6.71',
    build: 71,
    date: '2026-12-18',
    changes: [
      'No Android PWA em Escolher da galeria, aguarda o Chrome retomar visibilidade e foco de forma estável, com atraso mínimo de 250 ms e limite de 1,6 s, antes de iniciar a leitura dos arquivos.',
      'Mantém as referências dos arquivos selecionados vivas durante a espera e registra a duração da retomada nos diagnósticos.',
      'A espera aplica-se somente à galeria do PWA; fluxos nativos do APK permanecem inalterados.'
    ]
  },
  {
    version: '0.6.70',
    build: 70,
    date: '2026-12-18',
    changes: [
      'No Android PWA em Escolher da galeria, o primeiro arquivo de cada nova seleção inicia file.arrayBuffer() diretamente, sem aguardar a fila global de capturas de seleções anteriores.',
      'Mantém a leitura dos arquivos seguintes da mesma seleção estritamente sequencial por captureChain; as demais origens PWA continuam usando a fila global.',
      'A espera de permissão GPS continua depois do disparo imediato da primeira captura; fluxo nativo do APK preservado.'
    ]
  },
  {
    version: '0.6.69',
    build: 69,
    date: '2026-12-18',
    changes: [
      'No PWA em Escolher da galeria, inicia a primeira captura de bytes diretamente no evento de seleção; as capturas seguintes permanecem sequenciais.',
      'Após o staging da galeria no PWA, GPS, EXIF e miniaturas usam somente a cópia temporária; leituras diagnósticas do arquivo original foram removidas desse fluxo.',
      'Valida a igualdade integral byte a byte entre os dados capturados e o conteúdo relido do OPFS ou IndexedDB antes de marcar a cópia como concluída.',
      'Preserva a sinalização individual de cópia concluída/falha e a nova tentativa por foto; fluxo nativo do APK não alterado.'
    ]
  },
  {
    version: '0.6.68',
    build: 68,
    date: '2026-12-17',
    changes: [
      'No Android Chrome PWA, inicia a captura sequencial dos bytes em memória imediatamente no evento de seleção, antes de qualquer espera por permissão ou OPFS, evitando NotReadableError na primeira foto da galeria.',
      'Remove o fallback que reabria o seletor de arquivos no botão "Tentar novamente" dos cartões com falha, repetindo apenas a leitura e cópia temporária em memória e exibindo mensagem clara se o navegador já tiver revogado a permissão.'
    ]
  },
  {
    version: '0.6.67',
    build: 67,
    date: '2026-12-17',
    changes: [
      'No PWA (Escolher da Galeria), copia os arquivos selecionados sequencialmente para o cache temporário antes de iniciar a geração de miniaturas ou a leitura de metadados/EXIF, sem disparar leituras simultâneas.',
      'Valida o conteúdo gravado no cache temporário (tamanho, leitura de confirmação e assinatura binária não vazia) antes de considerar a cópia concluída.',
      'Impede a geração de miniaturas a partir do arquivo original quando a leitura ou cópia para o cache temporário falhar no PWA.',
      'Identifica individualmente cada foto que falhar na cópia com botão de nova tentativa individual, mantendo intactos os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.66',
    build: 66,
    date: '2026-12-17',
    changes: [
      'No Android PWA, inicia a prévia da primeira foto da galeria imediatamente após a seleção, antes do staging e da leitura de metadados.',
      'Prioriza a primeira miniatura com carregamento eager e alta prioridade, preservando as correções de captura, fallback e os fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.65',
    build: 65,
    date: '2026-12-17',
    changes: [
      'No PWA Android, inicia a primeira captura de bytes imediatamente no evento de seleção e serializa as leituras seguintes.',
      'Adiciona fallback por ReadableStream, registra stagedBackend e impede prévia pelo File original quando a leitura foi bloqueada.'
    ]
  },
  {
    version: '0.6.64',
    build: 64,
    date: '2026-12-17',
    changes: [
      'No PWA, serializa a captura inicial dos arquivos da galeria e reutiliza os bytes capturados como Blob para as miniaturas.',
      'A miniatura aguarda a captura/staging no PWA antes de usar o arquivo original e revoga URLs de prévia que falharam, sem alterar o fluxo nativo do APK.'
    ]
  },
  {
    version: '0.6.63',
    build: 63,
    date: '2026-12-17',
    changes: [
      'Na miniatura do PWA, tenta a fonte original e a cópia temporária como alternativas, sem bloquear a prévia quando a leitura binária falha.',
      'No APK, a exportação do diagnóstico volta a abrir o seletor nativo de destino e grava JSON/ZIP pelo Android SAF em blocos.'
    ]
  },
  {
    version: '0.6.62',
    build: 62,
    date: '2026-12-17',
    changes: [
      'No diagnóstico, anexa cada foto distinta uma única vez e relaciona no manifesto todas as ocorrências de erro/aviso associadas a ela.',
      'No PWA, se a leitura binária do arquivo da galeria falhar, ainda tenta gerar a miniatura diretamente do arquivo selecionado pelo navegador.'
    ]
  },
  {
    version: '0.6.61',
    build: 61,
    date: '2026-12-17',
    changes: [
      'No PWA, se a leitura binária do arquivo da galeria falhar, ainda tenta gerar a miniatura diretamente do arquivo selecionado pelo navegador.'
    ]
  },
  {
    version: '0.6.60',
    build: 60,
    date: '2026-12-17',
    changes: [
      'No PWA, captura os bytes dos arquivos imediatamente após a seleção, antes de acessar OPFS, e usa a cópia validada como fonte do processamento.',
      'Permite anexar fotos associadas a erros e avisos no diagnóstico; se a leitura da foto ou a criação do ZIP falhar, informa o usuário e exporta o JSON normalmente.'
    ]
  },
  {
    version: '0.6.59',
    build: 59,
    date: '2026-12-17',
    changes: [
      'Permite exportar o diagnóstico em JSON e, mediante autorização explícita, incluir no ZIP as fotos originais associadas somente a erros.',
      'Informa sobre metadados pessoais nas fotos, registra no manifesto anexos incluídos ou indisponíveis e remove campos de coordenadas GPS do JSON exportado.'
    ]
  },
  {
    version: '0.6.58',
    build: 58,
    date: '2026-12-17',
    changes: [
      'Reformula o painel comum de diagnóstico com LED de situação, expansão recolhida por padrão e contagem de erros, avisos e registros informativos.',
      'Ajusta a gravidade para que falhas de sondagem/fallback e GPS redigido ou incompleto sejam avisos, reservando o estado crítico para falhas terminais ou erros efetivos.'
    ]
  },
  {
    version: '0.6.57',
    build: 57,
    date: '2026-12-17',
    changes: [
      'Introduz um núcleo comum de diagnóstico com schema versionado, identificação padronizada de plataforma e módulo, classificação de gravidade e resumo consolidado.',
      'Mantém a coleta e os mecanismos específicos de cada plataforma; a interface e a exportação de fotos permanecem inalteradas nesta versão.'
    ]
  },
  {
    version: '0.6.56',
    build: 56,
    date: '2026-12-17',
    changes: [
      'No PWA, compara o diagnóstico GPS do parser rápido com uma leitura independente do ExifTool quando um JPEG é classificado como GPS zerado; verifica também se os bytes do arquivo original e do staging são idênticos.',
      'A comparação registra somente estados e indicadores, nunca coordenadas GPS nem conteúdo das fotos. A rotina não é executada no APK e não altera gravação ou processamento de metadados.'
    ]
  },
  {
    version: '0.6.55',
    build: 55,
    date: '2026-12-16',
    changes: [
      'Adiciona ao PWA um relatório técnico exportável com diagnóstico GPS/EXIF, origem da leitura, resultado do staging e falhas de acesso; não registra coordenadas nem conteúdo das fotos.',
      'Mantém o diagnóstico e a exportação restritos à interface web, sem alterar código ou fluxos nativos do APK.'
    ]
  },
  {
    version: '0.6.54',
    build: 54,
    date: '2026-12-16',
    changes: [
      'No PWA, unifica o cache temporário OPFS/IndexedDB para Escolher arquivo, Escolher pasta e Escolher da galeria; miniaturas, EXIF, GPS e processamento passam a usar a cópia temporária validada.',
      'Se a cópia temporária do PWA falhar ou ficar indisponível, o app não volta silenciosamente ao arquivo original. O fluxo nativo do APK permanece preservado.'
    ]
  },
  {
    version: '0.6.53',
    build: 53,
    date: '2026-12-16',
    changes: [
      'Corrige a importação da galeria no APK: solicita explicitamente ao Photo Picker o compartilhamento dos metadados de localização e lê a URI selecionada diretamente para criar a cópia temporária, respeitando a decisão do usuário no seletor.',
      'Registra se o compartilhamento de metadados GPS foi solicitado e o estado da permissão ACCESS_MEDIA_LOCATION; mantém a leitura GPS vinculada ao arquivo temporário e não altera os fluxos Escolher foto ou Escolher pasta.'
    ]
  },
  {
    version: '0.6.52',
    build: 52,
    date: '2026-12-16',
    changes: [
      'No APK Android 13 ou superior, abre o seletor nativo de fotos do sistema (Photo Picker), em vez do gerenciador de arquivos, mantendo seleção múltipla.',
      'Mantém a cópia temporária privada, a leitura em blocos, a validação integral dos bytes e a limpeza do cache após a transferência.',
      'Em versões anteriores do Android, utiliza o seletor de conteúdo de imagens como compatibilidade; não altera PWA, GPS, gravação EXIF, CSV ou AdMob Free.'
    ]
  },
  {
    version: '0.6.51',
    build: 51,
    date: '2026-12-16',
    changes: [
      'No APK Android, testa a importação da galeria por cópia nativa para arquivo temporário privado antes de transferir a foto ao processamento.',
      'Valida o tamanho integral da cópia temporária, remove o temporário após a transferência e mantém a URI original para a substituição somente ao final.',
      'Não altera o fluxo de seleção da PWA, GPS, gravação EXIF, CSV nativo, AdMob Free ou processamento de pastas.'
    ]
  },
  {
    version: '0.6.50',
    build: 50,
    date: '2026-12-16',
    changes: [
      'No APK Android, adiciona seletor nativo de múltiplas imagens via Storage Access Framework e leitura das URIs content:// pelo bridge SAF, sem depender do File temporário do WebView.',
      'Na PWA, inicia o staging da galeria imediatamente antes de esperas de permissão; arquivos com NotReadableError deixam de gerar tentativas de miniatura e recebem orientação de seleção alternativa.'
    ]
  },
  {
    version: '0.6.49',
    build: 49,
    date: '2026-12-16',
    changes: [
      'Investiga a leitura da galeria com teste imediato dos bytes antes de qualquer espera assíncrona de permissão GPS.',
      'Mantém o campo de seleção e as referências dos arquivos ativos até o término do staging, registrando o tempo de espera pela permissão sem alterar o fluxo GPS.'
    ]
  },
  {
    version: '0.6.48',
    build: 48,
    date: '2026-12-16',
    changes: [
      'Aprofunda o diagnóstico da miniatura da galeria: separa leitura File.arrayBuffer/FileReader, gravação direta e por bytes no OPFS, conferência de tamanho e fallback IndexedDB.',
      'Registra duração, bytes lidos, disponibilidade das APIs e erros de cada etapa, incluindo recuperação e leitura da cópia temporária; não registra conteúdo das fotos nem dados GPS.'
    ]
  },
  {
    version: '0.6.47',
    build: 47,
    date: '2026-12-16',
    changes: [
      'Torna o staging da galeria mais resiliente no Android: se a gravação direta de File no OPFS falhar, tenta leitura explícita por arrayBuffer/FileReader e gravação alternativa no OPFS ou IndexedDB.',
      'Registra o backend, modo de gravação e motivo do fallback para diagnosticar a primeira miniatura sem alterar GPS, CSV nativo ou AdMob Free.'
    ]
  },

  {
    version: '0.6.46',
    build: 46,
    date: '2026-12-16',
    changes: [
      'Adiciona painel visual para acompanhar as etapas do diagnóstico da primeira miniatura e botão para copiar os registros.',
      'Mantém a instrumentação técnica da v0.6.45 e preserva GPS, CSV nativo, AdMob Free e processamento das fotos.'
    ]
  },
  {
    version: '0.6.45',
    build: 45,
    date: '2026-12-16',
    changes: [
      'Adiciona diagnóstico temporário e detalhado do carregamento da primeira miniatura JPG da galeria (staging, URL temporária, eventos load/error e decodificação).',
      'Não altera o processamento EXIF/GPS, a exportação CSV nativa, o AdMob Free ou o comportamento de seleção e ordenação.'
    ]
  },
  {
    version: '0.6.44',
    build: 44,
    date: '2026-12-16',
    changes: [
      'Corrige a miniatura da primeira foto JPG escolhida da galeria no WebView Android: inicia a leitura após a inserção do elemento no DOM e remove a prioridade eager/high-priority exclusiva da primeira imagem.',
      'Preserva o staging da galeria, a exportação CSV nativa validada na v0.6.43, os fluxos GPS Android e o AdMob Free.'
    ]
  },
  {
    version: '0.6.43',
    build: 43,
    date: '2026-12-15',
    changes: [
      'Corrige a exportação do relatório CSV no APK usando o seletor nativo de destino do Android e gravação direta pelo plugin PhotoKairosSAF.',
      'Mantém o download por navegador no PWA e Desktop, sem alterar o fluxo de GPS ou o AdMob Free.'
    ]
  },
  {
    version: '0.6.42',
    build: 42,
    date: '2026-12-15',
    changes: [
      'Exporta o relatório CSV no APK Android pela folha de compartilhamento/salvamento do sistema, mantendo o download direto no navegador.',
      'Corrige a prévia da primeira foto da galeria, criando sua miniatura a partir do arquivo original antes do staging em segundo plano.',
      'Adiciona margem superior à tela de resultados e rolagem automática até a mensagem de conclusão.',
      'Amplia a leitura de segmentos JPEG para 2 MB com fallback para leitura completa e suporte a SRATIONAL no IFD GPS.',
      'Esclarece no PWA Android que o seletor/provedor do sistema pode omitir os dados GPS ao importar fotos.'
    ]
  },
  {
    version: '0.6.41',
    build: 41,
    date: '2026-12-15',
    changes: [
      'Corrige a prévia da primeira foto selecionada da galeria, priorizando seu carregamento e usando o arquivo original se a cópia temporária estiver indisponível ou incompleta.',
      'Valida o tamanho das cópias temporárias da galeria no OPFS e IndexedDB antes de reutilizá-las.',
      'Esclarece que dados GPS zerados ou incompletos não permitem atribuir a causa ao Android; mantém a proteção contra substituição de originais nessas condições.'
    ]
  },
  {
    version: '0.6.40',
    build: 40,
    date: '2026-12-15',
    changes: [
      'Evita falso positivo de GPS zerado: GPSVersionID inválido isoladamente não caracteriza remoção quando coordenadas e referências continuam válidas.',
      'Adiciona diagnóstico detalhado da leitura GPS também no PWA para investigar diferenças entre arquivo selecionado e metadados recebidos.',
      'Explica uma única vez as opções de acesso parcial/total e a permissão de localização antes da primeira solicitação Android.',
      'Atualiza os nomes dos caches do service worker para descartar recursos antigos após a atualização.'
    ]
  },
  {
    version: '0.6.39',
    build: 39,
    date: '2026-12-15',
    changes: [
      'Detecta no IFD GPS de JPEG os padrões de localização zerada recebidos na importação, sem confundir coordenadas legítimas em 0°.',
      'Exibe aviso único na Revisão e registra a situação GPS por foto no CSV e no resultado.',
      'Protege fotos com GPS zerado na substituição: permite substituir somente as demais ou exige confirmação explícita para substituir todas.',
      'Solicita ACCESS_MEDIA_LOCATION no Android e tenta ler o original via MediaStore.setRequireOriginal, incluindo conversão compatível de URI SAF.',
      'Adiciona diagnóstico Android do provedor/URI e do estado de permissão de localização.',
      'Integra testes EXIF, SAF e GPS ao comando check e restaura os scripts individuais de teste.',
      'Atualiza Vite para 6.4.6, versão corrigida dentro da linha 6.4.'
    ]
  },
  {
    version: '0.6.38',
    build: 38,
    date: '2026-12-14',
    changes: [
      'Confere a leitura SAF até o tamanho esperado e rejeita encerramentos sem sinalização de EOF.',
      'Valida a leitura após substituição usando o tamanho do novo arquivo, mesmo quando difere do original.',
      'Relê e compara o backup persistido antes de iniciar qualquer substituição de original.',
      'Marca substituições verificadas como confirmadas antes de limpar o backup, evitando restauração indevida após encerramento inesperado.'
    ]
  },
  {
    version: '0.6.37',
    build: 37,
    date: '2026-12-14',
    changes: [
      'Corrige a verificação rápida JPEG para reconhecer EXIF:ModifyDate, além das chaves IFD0:ModifyDate e ModifyDate.',
      'Executa a gravação alternativa pelo ExifTool com -m para não interromper por avisos menores, mantendo a validação posterior dos três campos.',
      'Diferencia avisos menores e falhas de confirmação nas mensagens apresentadas ao usuário.',
      'Adiciona testes automatizados de regressão para estruturas JPEG e integridade dos dados de imagem.'
    ]
  },
  {
    version: '0.6.36',
    build: 36,
    date: '2026-12-14',
    changes: [
      'Corrige a gravação rápida de JPEG com EXIF incompleto: agora cria os campos DateTimeOriginal, DateTimeDigitized (CreateDate) e DateTime quando algum deles estiver ausente.',
      'Só altera datas no próprio lugar quando os três campos EXIF obrigatórios já existem; caso contrário, reconstrói o bloco TIFF preservando as demais entradas.',
      'Mantém a validação individual dos três campos antes de considerar a gravação concluída.'
    ]
  },
  {
    version: '0.6.35',
    build: 35,
    date: '2026-12-13',
    changes: [
      'Identifica JPEG, PNG, WEBP, TIFF e HEIF pela assinatura interna do arquivo, sem depender apenas da extensão ou do MIME.',
      'Evita aplicar a gravação rápida JPEG a arquivos cujo conteúdo real é WEBP ou outro formato.',
      'Usa o MIME correspondente ao formato detectado e informa quando a extensão do nome não corresponde ao conteúdo.'
    ]
  },
  {
    version: '0.6.34',
    build: 34,
    date: '2026-12-13',
    changes: [
      'Reforça a integridade do streaming SAF com conferência do tamanho total lido e gravado.',
      'Permite cancelar cópias e substituições entre blocos e aborta a sessão em caso de cancelamento ou erro.',
      'Padroniza o limite nativo dos blocos em 256 KiB e sincroniza o encerramento das sessões de gravação.'
    ]
  },
  {
    version: '0.6.33',
    build: 33,
    date: '2026-12-13',
    changes: [
      'PWA e Desktop passam a importar somente fotos diretamente na pasta escolhida, ignorando subdiretórios.',
      'Android SAF recebe leitura e gravação em blocos, evitando transferir arquivos inteiros em uma única chamada Base64.',
      'Aplica streaming SAF na importação, substituição de originais, cópia para pasta e recuperação de backups.'
    ]
  },
  {
    version: '0.6.32',
    build: 32,
    date: '2026-12-13',
    changes: [
      'Corrige o registro do plugin nativo AdMob no APK Free, declarando-o para autodescoberta do Capacitor durante a geração do projeto Android.',
      'Valida no workflow se o AdMob aparece no registro de plugins nativos antes de compilar o APK.',
      'Preserva o diagnóstico de consentimento, a quota gratuita e a confirmação obrigatória da recompensa.'
    ]
  },
  {
    version: '0.6.31',
    build: 31,
    date: '2026-12-13',
    changes: [
      'Exibe diagnóstico detalhado quando o anúncio recompensado não carrega ou não é concluído.',
      'Registra separadamente as etapas de consentimento, inicialização, carregamento e exibição do AdMob.',
      'Mantém a cota gratuita e não concede fotos extras sem confirmação válida da recompensa.'
    ]
  },
  {
    version: '0.6.30',
    build: 30,
    date: '2026-12-13',
    changes: [
      'Bloqueia exportações quando a edição do aplicativo está ausente ou inválida, evitando liberar o modo Pro por fallback.',
      'Define explicitamente a edição Free no build do PWA e valida o armazenamento persistente antes de iniciar a cota diária.',
      'Permite nova tentativa de atualização do consentimento UMP quando anúncios ainda não podem ser solicitados.'
    ]
  },
  {
    version: '0.6.29',
    build: 29,
    date: '2026-12-13',
    changes: [
      'Integra o fluxo de consentimento UMP antes de solicitar anúncios na edição Free Android.',
      'Disponibiliza opções de privacidade dos anúncios quando exigidas pelo UMP.',
      'Preserva código, mensagem e detalhes dos erros do AdMob no console para diagnóstico.',
      'Confere os bytes restaurados antes de apagar backups de recuperação de originais.',
      'Remove fallbacks de versão/build dos workflows: changelog.js passa a ser obrigatório.'
    ]
  },
  {
    version: '0.6.28',
    build: 28,
    date: '2026-12-12',
    changes: [
      'Corrige a reordenação por arraste, mantendo a ordem visual e a ordem interna sincronizadas.',
      'Padroniza menus suspensos e caixas de seleção com os temas claro e escuro do aplicativo.'
    ]
  },
  {
    version: '0.6.27',
    build: 27,
    date: '2026-12-12',
    changes: [
      'Correções de segurança na substituição de originais, recuperação persistente e limpeza de cópias SAF.',
      'Nova tentativa processa somente fotos que falharam; watchdog do ExifTool recebe sinais periódicos.',
      'Opção controlada para permitir IDs oficiais de teste do AdMob em APK Free assinado.'
    ]
  },
  {
    version: '0.6.26',
    build: 26,
    date: '2026-12-12',
    changes: [
      'Corrige a marcação da barra de navegação para que apenas a aba Início fique ativa na tela inicial.',
      'Mantém a tela ativa (com esmaecimento padrão do sistema, sem bloqueio) durante o processamento e exportação de fotos no Android.',
      'Aplica a nova regra de cota diária Free (10 fotos) sem bônus cumulativo entre lotes e com bloqueio de extras quando offline.'
    ]
  },
  {
    version: '0.6.25',
    build: 25,
    date: '2026-12-11',
    changes: [
      'Corrige a concessão da recompensa AdMob: fotos extras só são liberadas após confirmação válida do anúncio premiado.',
      'Mantém a cota diária Free no PWA sem conceder recompensa automática fora do Android nativo.',
      'Contabiliza cada foto imediatamente após a confirmação do salvamento, inclusive em lotes parcialmente concluídos.',
      'Isola o plugin AdMob no build Android Free e impede IDs de teste em APKs assinados de produção.'
    ]
  },
  {
    version: '0.6.24',
    build: 24,
    date: '2026-12-11',
    changes: [
      'Integra anúncio premiado (Rewarded Ad) do AdMob na edição Free no Android nativo sem alterar a edição Pro.',
      'Aplica limite diário de 10 fotos na edição Free com opção de liberar fotos extras via anúncio premiado.'
    ]
  },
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
  }
];
