export function enableReorder(container, onReorder) {
  if (!container || typeof container.addEventListener !== 'function') return;

  let dragging = null;
  let pointerId = null;
  let offsetX = 0;
  let offsetY = 0;

  function getOrderIds() {
    return [...container.querySelectorAll('.photo')].map(el => el.dataset.id).filter(Boolean);
  }

  function moveCard(card, direction) {
    if (!card) return;
    const sibling = direction < 0 ? card.previousElementSibling : card.nextElementSibling;
    if (!sibling) return;
    if (direction < 0) container.insertBefore(card, sibling);
    else container.insertBefore(sibling, card);
    onReorder?.(getOrderIds(), card.dataset.id);
  }

  container.addEventListener('keydown', e => {
    const grip = e.target?.closest?.('.grip');
    if (!grip) return;
    const card = grip.closest('.photo');
    if (!card) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveCard(card, -1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveCard(card, 1);
    }
  });

  container.addEventListener('pointerdown', e => {
    const grip = e.target?.closest?.('.grip');
    if (!grip || e.button !== 0) return;
    const card = grip.closest('.photo');
    if (!card) return;

    e.preventDefault();
    dragging = card;
    pointerId = e.pointerId;
    const rect = card.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;

    card.classList.add('dragging');
    container.classList.add('reordering');
    grip.setPointerCapture?.(pointerId);
  });

  container.addEventListener('pointermove', e => {
    if (!dragging || e.pointerId !== pointerId) return;
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.photo');
    if (!target || target === dragging || target.parentElement !== container) return;

    // Se estiver arrastando uma foto individual sobre um grupo, não troca de lugar na grade
    // (o app.js captura o soltar para colocar a foto dentro do grupo)
    const draggingIsGroup = (dragging.dataset.id || '').startsWith('group:');
    const targetIsGroup = (target.dataset.id || '').startsWith('group:');
    if (!draggingIsGroup && targetIsGroup) return;

    const cards = [...container.querySelectorAll('.photo')];
    const fromIdx = cards.indexOf(dragging);
    const toIdx = cards.indexOf(target);
    if (fromIdx < 0 || toIdx < 0) return;

    if (fromIdx < toIdx) container.insertBefore(dragging, target.nextElementSibling);
    else container.insertBefore(dragging, target);
  });

  function finishDrag(e) {
    if (!dragging || (e && e.pointerId !== undefined && e.pointerId !== pointerId)) return;
    const movedId = dragging.dataset.id;
    dragging.classList.remove('dragging');
    container.classList.remove('reordering');
    dragging = null;
    pointerId = null;
    onReorder?.(getOrderIds(), movedId);
  }

  container.addEventListener('pointerup', finishDrag);
  container.addEventListener('pointercancel', finishDrag);
}
