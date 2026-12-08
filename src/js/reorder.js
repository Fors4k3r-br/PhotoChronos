// Reordenação por arrastar usando Pointer Events (funciona com mouse e toque).
// O arraste só começa na alça (.grip), então rolar a página com o dedo continua normal.
//
// Durante o arraste os cartões NÃO são movidos no DOM (isso faria o navegador soltar a
// captura do ponteiro); a ordem visual é alterada com a propriedade CSS "order".

export function enableReorder(container, onReorder) {
  if (!container || typeof container.addEventListener !== 'function') return;

  let drag = null;

  const cards = () => [...container.querySelectorAll('.photo')];

  function applyOrder() {
    const byId = new Map(cards().map(c => [c.dataset.id, c]));
    drag.order.forEach((id, index) => {
      const card = byId.get(id);
      if (card) card.style.order = String(index);
    });
  }

  function moveOver(x, y) {
    if (!drag) return;
    const hit = document.elementFromPoint(x, y)?.closest?.('.photo') || null;
    for (const card of cards()) {
      if (card === drag.card) continue;
      const r = card.getBoundingClientRect();
      const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      if (!inside && hit !== card) continue;

      // Se estiver arrastando uma foto individual sobre um grupo, não troca de lugar na grade
      // (o app.js captura o soltar para confirmar e colocar a foto dentro do grupo).
      const draggingIsGroup = (drag.id || '').startsWith('group:');
      const targetIsGroup = (card.dataset.id || '').startsWith('group:');
      if (!draggingIsGroup && targetIsGroup) return;

      const from = drag.order.indexOf(drag.id);
      const to = drag.order.indexOf(card.dataset.id);
      if (from < 0 || to < 0 || from === to) return;

      drag.order.splice(from, 1);
      drag.order.splice(to, 0, drag.id);
      applyOrder();
      return;
    }
  }

  function autoScroll() {
    if (!drag) return;
    const topEdge = 110; // abaixo das etapas
    const bottomEdge = window.innerHeight - 130; // acima da barra de ações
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

    const { card, id, order, before } = drag;
    drag = null;
    card.classList.remove('dragging');
    container.classList.remove('reordering');

    const currentCards = cards();
    currentCards.forEach(c => (c.style.order = ''));

    // Reordena os nós no DOM seguindo a ordem visual final antes de notificar o app.
    const byId = new Map(currentCards.map(c => [c.dataset.id, c]));
    order.forEach(itemId => {
      const el = byId.get(itemId);
      if (el && el.parentElement === container) container.appendChild(el);
    });

    if (order.join() !== before) onReorder?.(order, id);
  };

  container.addEventListener('pointerdown', e => {
    const grip = e.target?.closest?.('.grip');
    if (!grip || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const card = grip.closest('.photo');
    if (!card) return;

    e.preventDefault();
    e.stopPropagation();
    try {
      grip.setPointerCapture(e.pointerId);
    } catch {}

    const order = cards().map(c => c.dataset.id);
    drag = {
      card,
      id: card.dataset.id,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      order,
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
