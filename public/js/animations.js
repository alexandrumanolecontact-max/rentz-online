import { createCardElement } from './cards.js';

const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Curbe de mișcare sobre, de cazinou (fără bounce / fără efecte copilărești)
const EASE_CARD_PLAY = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_TRICK_SWEEP = 'cubic-bezier(0.32, 0, 0.2, 1)';

const pendingOriginRects = new Map(); // cardId -> DOMRect (salvat la click-ul jucătorului)
let fxLayerEl = null;
let sweepTimeoutId = null;
let activeAnimations = new Set();

function ensureFxLayer() {
  if (fxLayerEl && document.body.contains(fxLayerEl)) {
    return fxLayerEl;
  }
  fxLayerEl = document.getElementById('card-fx-layer');
  if (!fxLayerEl) {
    fxLayerEl = document.createElement('div');
    fxLayerEl.id = 'card-fx-layer';
    fxLayerEl.className = 'card-fx-layer';
    fxLayerEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(fxLayerEl);
  }
  return fxLayerEl;
}

export function clearAllCardAnimations() {
  if (sweepTimeoutId) {
    clearTimeout(sweepTimeoutId);
    sweepTimeoutId = null;
  }
  for (const anim of activeAnimations) {
    try {
      anim.cancel();
    } catch {
      // ignore
    }
  }
  activeAnimations.clear();
  if (fxLayerEl) {
    fxLayerEl.innerHTML = '';
  }
}

/**
 * Salvează poziția exactă a cărții din mâna jucătorului în momentul atingerii,
 * astfel încât glisarea spre centrul mesei să plece fix din acel loc.
 */
export function recordHandCardOrigin(cardId, cardElement) {
  if (!cardId || !cardElement) return;
  const rect = cardElement.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    pendingOriginRects.set(cardId, rect);
  }
}

function getSeatOriginRect(playerId, myUserId) {
  if (playerId && playerId === myUserId) {
    const handEl = document.getElementById('my-hand');
    if (handEl) {
      const hr = handEl.getBoundingClientRect();
      if (hr.width > 0 && hr.height > 0) {
        return {
          left: hr.left + hr.width / 2 - 32,
          top: hr.top + 8,
          width: 64,
          height: 92,
        };
      }
    }
    const barEl = document.getElementById('my-seat-bar');
    if (barEl) return barEl.getBoundingClientRect();
  }

  if (playerId) {
    const oppEl = document.querySelector(`[data-player-seat-id="${CSS.escape(playerId)}"]`);
    if (oppEl) {
      return oppEl.getBoundingClientRect();
    }
  }
  return null;
}

function getWinnerTargetRect(winnerId, myUserId) {
  if (!winnerId) return null;
  if (winnerId === myUserId) {
    const barEl = document.getElementById('my-seat-bar');
    if (barEl) return barEl.getBoundingClientRect();
  }
  const oppEl = document.querySelector(`[data-player-seat-id="${CSS.escape(winnerId)}"]`);
  if (oppEl) return oppEl.getBoundingClientRect();
  return null;
}

function pulseWinnerSeat(winnerId, myUserId) {
  const el =
    winnerId === myUserId
      ? document.getElementById('my-seat-bar')
      : winnerId
      ? document.querySelector(`[data-player-seat-id="${CSS.escape(winnerId)}"]`)
      : null;
  if (!el) return;
  el.classList.remove('seat-trick-won-glow');
  // Forțăm reflow minim doar pe clasa de contur a scaunului câștigător
  void el.offsetWidth;
  el.classList.add('seat-trick-won-glow');
  setTimeout(() => {
    el.classList.remove('seat-trick-won-glow');
  }, 650);
}

/**
 * Animează fluid alunecarea unei cărți nou jucate din mâna jucătorului (sau din dreptul scaunului adversarului)
 * până în poziția ei exactă din centrul mesei.
 */
export function animatePlayedCardToTarget({
  card,
  playerId,
  myUserId,
  targetCardEl,
  durationMs = 260,
  enabled = true,
}) {
  const savedOrigin = card?.id ? pendingOriginRects.get(card.id) : null;
  if (card?.id) {
    pendingOriginRects.delete(card.id);
  }

  if (!enabled || REDUCED_MOTION || !card || !targetCardEl) return;
  if (typeof targetCardEl.animate !== 'function') return;

  const targetRect = targetCardEl.getBoundingClientRect();
  if (targetRect.width === 0 || targetRect.height === 0) return;

  const sourceRect = savedOrigin || getSeatOriginRect(playerId, myUserId);
  if (!sourceRect || (sourceRect.width === 0 && sourceRect.height === 0)) return;

  const layer = ensureFxLayer();
  const ghost = createCardElement(card);
  ghost.classList.add('fx-flying-card');
  ghost.style.width = `${targetRect.width}px`;
  ghost.style.height = `${targetRect.height}px`;

  const startCenterX = sourceRect.left + sourceRect.width / 2;
  const startCenterY = sourceRect.top + sourceRect.height / 2;
  const endCenterX = targetRect.left + targetRect.width / 2;
  const endCenterY = targetRect.top + targetRect.height / 2;

  const dx = startCenterX - endCenterX;
  const dy = startCenterY - endCenterY;

  // Dacă distanța e neglijabilă, nu mai rulăm animația
  if (Math.hypot(dx, dy) < 12) return;

  const isFromOpponent = playerId !== myUserId;
  const startScale = savedOrigin
    ? Math.max(0.82, Math.min(1.08, sourceRect.width / targetRect.width))
    : isFromOpponent
    ? 0.62
    : 0.92;

  // Unghi inițial foarte discret (ca o carte așezată natural cu mâna pe postav)
  const subtleTiltDeg = Math.max(-4.5, Math.min(4.5, dx * 0.018));

  ghost.style.left = `${targetRect.left}px`;
  ghost.style.top = `${targetRect.top}px`;

  targetCardEl.style.opacity = '0';
  layer.appendChild(ghost);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    targetCardEl.style.opacity = '';
    ghost.remove();
  };

  const anim = ghost.animate(
    [
      {
        transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${startScale.toFixed(
          3
        )}) rotate(${subtleTiltDeg.toFixed(2)}deg)`,
        opacity: isFromOpponent ? 0.82 : 0.98,
      },
      {
        transform: 'translate3d(0px, 0px, 0) scale(1) rotate(0deg)',
        opacity: 1,
      },
    ],
    {
      duration: durationMs,
      easing: EASE_CARD_PLAY,
      fill: 'forwards',
    }
  );

  activeAnimations.add(anim);
  const finishHandler = () => {
    activeAnimations.delete(anim);
    cleanup();
  };
  anim.onfinish = finishHandler;
  anim.oncancel = finishHandler;
  setTimeout(finishHandler, durationMs + 90);
}

/**
 * La finalul unei levate (în fereastra serverului de 1600ms din trick_complete),
 * lasă mai întâi cărțile vizibile pentru citirea câștigătorului, apoi le strânge lin în teanc în centru
 * și le trimite fluid către scaunul jucătorului care a luat mâna.
 */
export function scheduleTrickCollectSweep({
  winnerId,
  myUserId,
  delayBeforeSweepMs = 960,
  sweepDurationMs = 520,
  enabled = true,
}) {
  if (sweepTimeoutId) {
    clearTimeout(sweepTimeoutId);
    sweepTimeoutId = null;
  }
  if (!enabled || REDUCED_MOTION || !winnerId) return;

  sweepTimeoutId = setTimeout(() => {
    sweepTimeoutId = null;
    runTrickCollectSweepNow(winnerId, myUserId, sweepDurationMs);
  }, delayBeforeSweepMs);
}

function runTrickCollectSweepNow(winnerId, myUserId, durationMs) {
  const slots = Array.from(document.querySelectorAll('#table-center .played-card-slot'));
  if (slots.length === 0) return;

  const destRect = getWinnerTargetRect(winnerId, myUserId);
  if (!destRect || destRect.width === 0) return;

  const cardItems = [];
  let sumX = 0;
  let sumY = 0;

  for (const slot of slots) {
    const cardEl = slot.querySelector('.playing-card');
    if (!cardEl || typeof cardEl.animate !== 'function') continue;
    const rect = cardEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    cardItems.push({ slot, cardEl, rect });
    sumX += rect.left + rect.width / 2;
    sumY += rect.top + rect.height / 2;
  }

  if (cardItems.length === 0) return;

  const gatherCenterX = sumX / cardItems.length;
  const gatherCenterY = sumY / cardItems.length;
  const destCenterX = destRect.left + destRect.width / 2;
  const destCenterY = destRect.top + destRect.height / 2;

  const layer = ensureFxLayer();

  // Estompăm lin sloturile statice (inclusiv etichetele de nume) când teancul începe să se strângă
  for (const { slot } of cardItems) {
    slot.style.transition = 'opacity 110ms ease-out';
    slot.style.opacity = '0';
  }

  cardItems.forEach(({ cardEl, rect }, idx) => {
    const ghost = cardEl.cloneNode(true);
    ghost.classList.remove('playable', 'selected-confirm');
    ghost.classList.add('fx-flying-card');
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.opacity = '1';
    layer.appendChild(ghost);

    const startCenterX = rect.left + rect.width / 2;
    const startCenterY = rect.top + rect.height / 2;

    // Decalaj infim în teancul strâns ca să arate ca un pachet real de cărți adunate
    const stackOffsetX = (idx - (cardItems.length - 1) / 2) * 2.5;
    const stackOffsetY = -idx * 1.2;
    const stackRotateDeg = (idx - (cardItems.length - 1) / 2) * 2.2;

    const gatherDx = gatherCenterX - startCenterX + stackOffsetX;
    const gatherDy = gatherCenterY - startCenterY + stackOffsetY;

    const finalDx = destCenterX - startCenterX;
    const finalDy = destCenterY - startCenterY;

    const anim = ghost.animate(
      [
        {
          transform: 'translate3d(0px, 0px, 0) scale(1) rotate(0deg)',
          opacity: 1,
          offset: 0,
        },
        {
          transform: `translate3d(${gatherDx.toFixed(1)}px, ${gatherDy.toFixed(
            1
          )}px, 0) scale(0.95) rotate(${stackRotateDeg.toFixed(2)}deg)`,
          opacity: 1,
          offset: 0.38,
        },
        {
          transform: `translate3d(${finalDx.toFixed(1)}px, ${finalDy.toFixed(
            1
          )}px, 0) scale(0.46) rotate(${(stackRotateDeg * 0.5).toFixed(2)}deg)`,
          opacity: 0.08,
          offset: 1,
        },
      ],
      {
        duration: durationMs,
        easing: EASE_TRICK_SWEEP,
        fill: 'forwards',
      }
    );

    activeAnimations.add(anim);
    let removed = false;
    const done = () => {
      if (removed) return;
      removed = true;
      activeAnimations.delete(anim);
      ghost.remove();
    };
    anim.onfinish = done;
    anim.oncancel = done;
    setTimeout(done, durationMs + 100);
  });

  setTimeout(() => {
    pulseWinnerSeat(winnerId, myUserId);
  }, Math.round(durationMs * 0.78));
}
