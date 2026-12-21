const MAX_ENTRIES = 10000;
const MAX_ZIP_SIZE = 256 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED = 256 * 1024 * 1024;
const MAX_ENTRY_UNCOMPRESSED = 128 * 1024 * 1024;

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

function findEndOfCentralDirectory(view) {
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= min; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) return offset;
  }
  throw new Error('Arquivo ZIP inválido: diretório central não encontrado.');
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este navegador não oferece suporte à extração segura de arquivos ZIP.');
  }
  let stream;
  try {
    stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  } catch {
    throw new Error('Este navegador não oferece suporte à compressão utilizada no ZIP.');
  }
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function safeZipPath(path) {
  const normalized = path.replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || /^[a-z]:/i.test(normalized)) return null;
  const parts = normalized.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  if (parts.some(part => part.startsWith('.') || part === '__MACOSX')) return null;
  return parts.join('/');
}

/** Extracts supported image files from a ZIP without recompressing or rewriting their bytes. */
export async function extractPhotoFilesFromZip(file, { onProgress } = {}) {
  if (!file || !/\.zip$/i.test(file.name || '') && file.type !== 'application/zip' && file.type !== 'application/x-zip-compressed') {
    throw new Error('Selecione um arquivo ZIP válido.');
  }
  if (file.size > MAX_ZIP_SIZE) throw new Error('O arquivo ZIP excede o limite de 256 MB.');
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const eocd = findEndOfCentralDirectory(view);
  const commentLength = view.getUint16(eocd + 20, true);
  if (eocd + 22 + commentLength !== buffer.byteLength) throw new Error('Final do arquivo ZIP inválido.');
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const entryCount = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (disk || centralDisk || diskEntries !== entryCount) throw new Error('ZIP dividido em vários volumes não é suportado.');
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) throw new Error('ZIP64 não é suportado nesta versão.');
  if (!entryCount || entryCount > MAX_ENTRIES) throw new Error('O ZIP está vazio ou contém arquivos demais.');
  if (centralOffset + centralSize > eocd) throw new Error('Diretório central do ZIP inválido.');

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries = [];
  let cursor = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > eocd || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Estrutura do ZIP inválida no diretório central.');
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const recordEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (recordEnd > eocd) throw new Error('Nome ou metadados de arquivo ZIP truncados.');
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor = recordEnd;
    if (name.endsWith('/')) continue;
    const path = safeZipPath(name);
    if (!path) continue;
    if (flags & 1) throw new Error(`O arquivo ZIP contém conteúdo protegido por senha (${path}).`);
    if (flags & 0x40) throw new Error(`O arquivo ZIP usa criptografia não suportada (${path}).`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) throw new Error('Entradas ZIP64 não são suportadas.');
    if (uncompressedSize > MAX_ENTRY_UNCOMPRESSED) throw new Error(`O arquivo ${path} excede o limite de 128 MB.`);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) throw new Error('O conteúdo descompactado excede o limite de 256 MB.');
    if (method !== 0 && method !== 8) throw new Error(`Método de compactação não suportado em ${path}.`);
    if (localOffset + 30 > buffer.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`Cabeçalho local inválido em ${path}.`);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.byteLength) throw new Error(`Dados truncados em ${path}.`);
    entries.push({ path, method, expectedCrc, compressedSize, uncompressedSize, dataStart, dataEnd });
  }

  if (cursor !== centralOffset + centralSize) throw new Error('Tamanho do diretório central inconsistente.');

  const imageEntries = entries.filter(entry => /\.(jpe?g|png|heic|heif|tiff?|webp)$/i.test(entry.path));
  if (!imageEntries.length) throw new Error('Nenhuma foto compatível foi encontrada no ZIP.');
  const result = [];
  let completed = 0;
  for (const entry of imageEntries) {
    const compressed = bytes.subarray(entry.dataStart, entry.dataEnd);
    const content = entry.method === 0 ? compressed.slice() : await inflateRaw(compressed);
    if (content.byteLength !== entry.uncompressedSize) throw new Error(`Tamanho incorreto após extrair ${entry.path}.`);
    if (crc32(content) !== entry.expectedCrc) throw new Error(`Falha na verificação de integridade de ${entry.path}.`);
    const name = entry.path.split('/').pop();
    const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', webp: 'image/webp' })[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
    const extractedFile = new File([content], name, { type: mime, lastModified: file.lastModified || Date.now() });
    result.push({ file: extractedFile, relativePath: entry.path });
    completed++;
    onProgress?.(completed, imageEntries.length, entry.path);
  }
  return result;
}
