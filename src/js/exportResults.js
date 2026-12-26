// O resultado é cumulativo por item. Apenas o motivo explícito de cota
// habilita a retomada direta, sem incluir erros, cancelamentos ou GPS.
export function outcome(row) {
  if (row.ok) return 'saved';
  if (row.protectedGps) return 'protected';
  return row.outcome || 'error';
}

export function classifyResults(list) {
  const groups = { saved: [], pending: [], cancelled: [], protected: [], error: [], interrupted: [] };
  for (const row of list) groups[outcome(row)].push(row);
  return groups;
}

export function outcomeLabel(row) {
  if (row.ok) return row.mode === 'replace' ? 'Original atualizado' : 'Cópia salva';
  return {
    pending: 'Pendente por falta de créditos',
    cancelled: 'Cancelada pelo usuário',
    protected: 'Protegida por GPS (não substituída)',
    error: 'Erro de processamento',
    interrupted: 'Interrompida antes da gravação'
  }[outcome(row)];
}

export function resultDiagnostic(list) {
  const counts = Object.fromEntries(Object.entries(classifyResults(list)).map(([key, rows]) => [key, rows.length]));
  return { counts, items: list.map(row => ({ itemId: row.id, status: outcome(row), label: outcomeLabel(row) })) };
}

export function retryLabel(mode, count) {
  if (mode === 'replace') return count === 1 ? 'Substituir 1 original pendente' : 'Substituir ' + count + ' originais pendentes';
  return count === 1 ? 'Salvar 1 cópia pendente' : 'Salvar ' + count + ' cópias pendentes';
}

export function quotaText(status, count) {
  if (status.unlimited) return 'Processamento ilimitado';
  const n = status.remainingPhotos;
  const excess = Math.max(0, count - n);
  const batch = count === 1 ? '1 foto no lote.' : count + ' fotos no lote.';
  const warning = excess === 1 ? ' 1 ficará pendente.' : excess ? ' ' + excess + ' ficarão pendentes.' : '';
  return n + ' de ' + status.dailyLimit + ' fotos disponíveis. ' + batch + warning;
}
