import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const changelog = await readFile(new URL('../changelog.js', import.meta.url), 'utf8');
const nativePlugin = await readFile(new URL('../android-saf-bridge/PhotoChronosSAFPlugin.java', import.meta.url), 'utf8');

assert.match(app, /function recordGpsDiagnostic\(/, 'O PWA deve registrar diagnósticos GPS.');
assert.match(app, /function exportPhotoChronosDiagnostic\(/, 'O PWA deve exportar o relatório.');
assert.match(app, /originalGpsStatus/, 'O relatório deve comparar a leitura original.');
assert.match(app, /metadataSource/, 'O relatório deve identificar a origem lida.');
assert.match(app, /staging-failure/, 'O relatório deve registrar falhas de staging.');
assert.match(app, /hasLatitude: Array\.isArray/, 'Apenas a presença da latitude deve ser registrada.');
assert.match(app, /hasLongitude: Array\.isArray/, 'Apenas a presença da longitude deve ser registrada.');
assert.match(app, /Relatório sem coordenadas GPS/, 'O relatório deve declarar a exclusão de coordenadas.');
assert.doesNotMatch(app, /latitude:\s*item\.gpsInfo\.lat|longitude:\s*item\.gpsInfo\.lon/, 'Não pode exportar coordenadas GPS.');
assert.match(html, /exportPhotoChronosDiagnosticBtn/, 'A interface deve oferecer exportação do diagnóstico.');
assert.match(html, /não inclui coordenadas GPS[\s\S]*autorizar a inclusão das fotos originais no ZIP[\s\S]*metadados pessoais/i, 'A interface deve informar os limites de privacidade e pedir autorização antes dos anexos.');
assert.match(app, /window\.confirm\([\s\S]*incluir as fotos originais no arquivo ZIP/i, 'A inclusão de fotos originais deve depender de consentimento explícito.');
assert.match(app, /buildDiagnosticAttachmentRequests\(allRecords, classifyDiagnosticSeverity\)/, 'Fotos ligadas a erros/avisos devem poder ser anexadas.');
assert.match(app, /Não foi possível anexar as imagens[\s\S]*JSON foi salvo normalmente/, 'Falha nos anexos deve preservar a exportação JSON.');
assert.match(app, /PhotoChronos_diagnostico\.json/, 'O ZIP deve conter o JSON do diagnóstico.');
assert.match(html, /<details id="thumbDiagnosticDetails"/, 'O painel deve iniciar recolhido por padrão.');
assert.match(html, /thumbDiagnosticLed/, 'O painel deve apresentar um LED de situação.');
assert.match(app, /classifyDiagnosticSeverity\(record\)/, 'A lista deve usar a classificação comum de gravidade.');
assert.match(app, /source: 'staged-copy'/, 'A cópia temporária deve ser usada como alternativa para anexar a foto.');
assert.match(app, /const \{ itemId, occurrences \} = request/, 'cada foto distinta deve ser anexada uma vez, preservando todas as ocorrências');
assert.match(app, /preview-original-after-read-block/, 'quando a leitura binária falhar, ainda deve tentar gerar miniatura diretamente do File original');
assert.doesNotMatch(app, /if \(item\.readBlocked\) \{[\s\S]{0,500}?Arquivo sem acesso/, 'falha de staging não deve bloquear antecipadamente a tentativa de miniatura do File original');
assert.match(app, /Não foi possível anexar as imagens ao ZIP[\s\S]*JSON foi salvo normalmente/, 'Falha ao gerar ZIP deve resultar na exportação do JSON.');
assert.match(app, /if \(!isNativeAndroid && item\.gpsStatus === 'redacted' && item\.source !== 'gallery'\)/, 'A comparação independente deve ficar restrita ao PWA, fora da galeria que usa somente staging.');
assert.match(app, /sourceAndReadableBytesEqual/, 'O diagnóstico deve comparar os bytes do original e do staging.');
assert.match(changelog, /version: '0\.6\.56'[\s\S]*?build: 56/, 'A versão 0.6.56 deve estar registrada.');


assert.match(app, /preview-source-fallback/, 'A miniatura deve tentar uma segunda fonte quando a primeira falhar.');
assert.match(app, /preview-initial-source/, 'O diagnóstico deve registrar se a primeira miniatura usa original ou staging.');
assert.match(app, /await item\.stagingPromise/, 'A miniatura PWA deve aguardar a captura inicial antes de usar o File original.');
assert.match(app, /item\.previewBlob/, 'A miniatura deve priorizar o Blob materializado dos bytes capturados.');
assert.match(app, /URL\.revokeObjectURL/, 'URLs de miniatura que falharam devem ser revogadas antes da troca de fonte.');
assert.match(app, /createDiagnosticDocument/, 'O APK deve usar o seletor nativo para salvar o diagnóstico.');
assert.match(app, /await writeSafFile\(result\.uri, blob, mimeType\)/, 'O diagnóstico do APK deve ser gravado pelo SAF em blocos.');
assert.match(app, /await downloadDiagnosticBlob\(zip/, 'A exportação ZIP deve aguardar o salvamento nativo.');
assert.match(nativePlugin, /public void createDiagnosticDocument\(PluginCall call\)/, 'O plugin Android deve expor o seletor nativo de destino do diagnóstico.');
assert.match(nativePlugin, /Intent\.ACTION_CREATE_DOCUMENT[\s\S]*?createDiagnosticDocumentResult/, 'O plugin Android deve abrir ACTION_CREATE_DOCUMENT para o diagnóstico.');


assert.match(app, /diagnosticBtn\.textContent = 'Exportar diagnóstico'/, 'A tela de conclusão deve permitir exportar o diagnóstico diretamente.');
assert.match(app, /card\.append\(icon, title, where, stats, csvBtn, diagnosticBtn\)/, 'CSV e diagnóstico devem aparecer juntos na conclusão.');
assert.match(app, /startFromHomeWithPermissions/, 'O APK deve verificar permissões ao tocar em Começar.');
assert.match(nativePlugin, /READ_MEDIA_IMAGES/, 'O plugin deve declarar a permissão de leitura de imagens.');
assert.match(nativePlugin, /READ_MEDIA_VISUAL_USER_SELECTED/, 'O plugin deve tratar acesso parcial no Android 14+.');
assert.match(nativePlugin, /requestPermissionForAliases/, 'O Android 14+ deve solicitar os acessos de mídia em conjunto.');

console.log('OK: relatório PWA exportável, comparação GPS original/staging, erros de leitura e exclusão de coordenadas.');
