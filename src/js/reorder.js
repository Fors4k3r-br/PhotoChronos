// Reordenação por arrastar usando Pointer Events (mouse e toque).
// A ordem é atualizada diretamente no DOM durante o arraste. Isso evita
// divergência entre a ordem visual do CSS Grid e a ordem real dos cartões.

// Define a mesma zona de soltura para os dois gestos: inserir antes/depois
// de um grupo pelas bordas ou adicionar a foto ao grupo pela região central.
export function getGroupDropPosition(rect, x, y) {
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const distances = [
    { edge: 'left', value: Math.max(0, (x - rect.left) / width) },
    { edge: 'right', value: Math.max(0, (rect.right - x) / width) },
    { edge: 'top', value: Math.max(0, (y - rect.top) / height) },
    { edge: 'bottom', value: Math.max(0, (rect.bottom - y) / height) }
  ];
  distances.sort((a, b) => a.value - b.value);
  const nearest = distances[0];
  if (nearest.value > 0.22) return 'inside';
  return nearest.edge === 'left' || nearest.edge === 'top' ? 'before' : 'after';
}

export function enableReorder(container, onReorder) {
  if (!container || typeof container.addEventListener !== 'function') return;

  let drag = null;
  const cards = () => [...container.querySelectorAll(':scope > .photo')];

  function moveOver(x, y) {
    if (!drag) return;
    const target = document.elementFromPoint(x, y)?.closest?.('.photo') || null;
    if (!target || target === drag.card || target.parentElement !== container) return;

    const draggingIsGroup = (drag.id || '').startsWith('group:');
    const targetIsGroup = (target.dataset.id || '').startsWith('group:');
    const rect = target.getBoundingClientRect();
    let insertBefore;

    if (!draggingIsGroup && targetIsGroup) {
      // O centro continua reservado para adicionar a foto ao grupo. As bordas
      // passam a funcionar como zonas explícitas de inserção antes/depois.
      const position = getGroupDropPosition(rect, x, y);
      if (position === 'inside') return;
      insertBefore = position === 'before';
    } else {
      // Em uma grade, usa o eixo dominante: horizontal na mesma linha e
      // vertical ao alcançar outra linha.
      const sameRow = y >= rect.top && y <= rect.bottom;
      insertBefore = sameRow ? x < rect.left + rect.width / 2 : y < rect.top + rect.height / 2;
    }
    const reference = insertBefore ? target : target.nextElementSibling;
    if (reference === drag.card) return;
    if (reference) container.insertBefore(drag.card, reference);
    else container.appendChild(drag.card);
  }

  function autoScroll() {
    if (!drag) return;
    const topEdge = 110;
    const bottomEdge = window.innerHeight - 130;
    if (drag.y < topEdge) window.scrollBy(0, -16);
    else if (drag.y > bottomEdge) window.scrollBy(0, 16);
    else {
      drag.raf = requestAnimationFrame(autoScroll);
      return;
    }
    moveOver(drag.x, drag.y);
    drag.raf = requestAnimationFrame(autoScroll);
  }

  const onMove = e => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    moveOver(drag.x, drag.y);
  };

  const finish = e => {
    if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.pointerId)) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    cancelAnimationFrame(drag.raf);

    const { card, id, before } = drag;
    drag = null;
    card.classList.remove('dragging');
    container.classList.remove('reordering');

    const order = cards().map(c => c.dataset.id);
    if (order.join() !== before) onReorder?.(order, id);
  };

  container.addEventListener('pointerdown', e => {
    const grip = e.target?.closest?.('.grip');
    if (!grip || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const card = grip.closest('.photo');
    if (!card || card.parentElement !== container) return;

    e.preventDefault();
    e.stopPropagation();
    try { grip.setPointerCapture(e.pointerId); } catch {}

    const order = cards().map(c => c.dataset.id);
    drag = {
      card,
      id: card.dataset.id,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      before: order.join(),
      raf: 0
    };

    card.classList.add('dragging');
    container.classList.add('reordering');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    drag.raf = requestAnimationFrame(autoScroll);
  });

  // Teclado: setas na alça movem o item uma posição.
  container.addEventListener('keydown', e => {
    const grip = e.target?.closest?.('.grip');
    if (!grip) return;
    const card = grip.closest('.photo');
    if (!card) return;
    const list = cards();
    const index = list.indexOf(card);
    let target = -1;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target = index - 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target = index + 1;
    if (target < 0 || target >= list.length) return;

    e.preventDefault();
    const order = list.map(c => c.dataset.id);
    const [moved] = order.splice(index, 1);
    order.splice(target, 0, moved);
    onReorder?.(order, card.dataset.id);
  });
}
