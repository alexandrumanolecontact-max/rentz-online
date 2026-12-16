/**
 * Motor tactic AI pentru Rentz Online (fără acces la cărțile adversarilor —
 * folosește exclusiv cărțile proprii, cărțile jucate deja și regulile fiecărui sub-joc).
 */

const { SUITS } = require('./rulesConfig');

function buildFullDeckList(minRank) {
  const all = [];
  for (const suit of SUITS) {
    for (let value = minRank; value <= 14; value++) {
      all.push({ id: `${suit}_${value}`, suit, value });
    }
  }
  return all;
}

/**
 * Calculează lista exactă a cărților încă nevăzute (aflate la ceilalți jucători).
 */
function getUnseenCards(game, botId) {
  const full = buildFullDeckList(game.minRank);
  const seenIds = new Set();

  for (const c of game.hands[botId] || []) {
    seenIds.add(c.id);
  }
  for (const c of Object.values(game.capturedCards || {}).flat()) {
    seenIds.add(c.id);
  }
  for (const entry of game.currentTrick || []) {
    if (entry?.card?.id) seenIds.add(entry.card.id);
  }

  return full.filter((c) => !seenIds.has(c.id));
}

function groupBySuit(cards) {
  const map = { spades: [], hearts: [], clubs: [], diamonds: [] };
  for (const c of cards) {
    if (map[c.suit]) map[c.suit].push(c);
  }
  for (const s of SUITS) {
    map[s].sort((a, b) => a.value - b.value);
  }
  return map;
}

/**
 * Decide dacă botul alege Pe Nevăzute (×2) sau Pe Văzute (×1).
 * Implicit preferă Pe Văzute (×1) ca să potrivească sub-jocul pe cărțile din mână,
 * dar riscă calculat Pe Nevăzute (×2) pe final de meci dacă este mult în urmă și mai are jocuri pozitive.
 */
function chooseBotBlindDecision(game, botId) {
  if (!game.allowBlind) return false;
  const avail = game.availableSubgames[botId] || [];
  if (avail.length <= 1) return false;

  const myScore = game.scores[botId] || 0;
  const maxOtherScore = Math.max(
    ...game.players.filter((p) => p.id !== botId).map((p) => game.scores[p.id] || 0)
  );
  const deficit = maxOtherScore - myScore;

  const positiveIds = new Set(['rentz', 'totals_plus', 'whist', 'ten_of_clubs']);
  const positiveLeft = avail.filter((id) => positiveIds.has(id)).length;

  // Dacă mai are ≤ 3 jocuri, e în urmă cu ≥ 350p și majoritatea jocurilor rămase sunt pozitive, forțează revenirea ×2
  if (avail.length <= 3 && deficit >= 350 && positiveLeft >= Math.ceil(avail.length * 0.66)) {
    return true;
  }
  return false;
}

/**
 * Evaluează fiecare sub-joc disponibil pe baza celor 8 cărți din mâna botului
 * (sau pe baza mediei strategice dacă runda a fost aleasă Pe Nevăzute).
 */
function chooseBotSubgame(game, botId) {
  const avail = game.availableSubgames[botId] || [];
  if (avail.length === 0) return null;
  if (avail.length === 1) return avail[0];

  // Dacă este Pe Nevăzute (cărți ascunse), preferăm sub-jocuri cu potențial mare pe plus și risc controlat
  if (game.isBlind) {
    const blindPriority = [
      'rentz',
      'whist',
      'totals_plus',
      'ten_of_clubs',
      'diamonds',
      'queens',
      'no_tricks',
      'king_of_hearts',
      'rentz_minus',
      'totals_minus',
    ];
    for (const pref of blindPriority) {
      if (avail.includes(pref)) return pref;
    }
    return avail[0];
  }

  const hand = game.hands[botId] || [];
  const bySuit = groupBySuit(hand);
  const minRank = game.minRank;
  const centerRank = game.centerRank;
  const midThreshold = Math.round((minRank + 14) / 2);

  let bestId = avail[0];
  let bestScore = -Infinity;

  for (const subId of avail) {
    const ev = evaluateSubgameForHand(subId, hand, bySuit, minRank, centerRank, midThreshold, game.numPlayers);
    if (ev > bestScore) {
      bestScore = ev;
      bestId = subId;
    }
  }

  return bestId;
}

function evaluateSubgameForHand(subId, hand, bySuit, minRank, centerRank, midThreshold, numPlayers) {
  const hasCard = (suit, value) => bySuit[suit].some((c) => c.value === value);
  const aces = hand.filter((c) => c.value === 14).length;
  const kings = hand.filter((c) => c.value === 13).length;
  const queens = hand.filter((c) => c.value === 12).length;
  const lowCards = hand.filter((c) => c.value <= minRank + 2).length;

  switch (subId) {
    case 'rentz': {
      let score = 40;
      const openers = hand.filter((c) => c.value === centerRank).length;
      const nearOpeners = hand.filter((c) => Math.abs(c.value - centerRank) === 1).length;
      score += openers * 85 + nearOpeners * 34 + aces * 26;

      // Penalizăm capetele de jos (minRank) izolate fără cărți de legătură pe aceeași culoare
      for (const s of SUITS) {
        const sc = bySuit[s];
        if (sc.some((c) => c.value === minRank)) {
          const bridgeCount = sc.filter((c) => c.value > minRank && c.value <= centerRank).length;
          if (bridgeCount === 0) score -= 55;
          else score -= 12;
        }
      }
      return score;
    }

    case 'rentz_minus': {
      // Exact opusul lui Rentz: vrem mână blocată (fără deschideri centrale, cu capete izolate) ca să terminăm ULTIMII (0 pct)!
      let score = 30;
      const openers = hand.filter((c) => c.value === centerRank).length;
      const nearOpeners = hand.filter((c) => Math.abs(c.value - centerRank) === 1).length;
      score -= openers * 72 + nearOpeners * 26 + aces * 18;

      for (const s of SUITS) {
        const sc = bySuit[s];
        if (sc.some((c) => c.value === minRank)) {
          const bridgeCount = sc.filter((c) => c.value > minRank && c.value <= centerRank).length;
          if (bridgeCount === 0) score += 58;
          else score += 14;
        }
        if (sc.some((c) => c.value === 14)) {
          const highBridge = sc.filter((c) => c.value < 14 && c.value >= centerRank).length;
          if (highBridge === 0) score += 34;
        }
      }
      return score;
    }

    case 'whist': {
      let expectedTricks = 0;
      for (const s of SUITS) {
        const sc = bySuit[s];
        if (sc.some((c) => c.value === 14)) expectedTricks += 1.0;
        if (sc.some((c) => c.value === 13) && sc.length >= 2) expectedTricks += 0.72;
        if (sc.some((c) => c.value === 12) && sc.length >= 3) expectedTricks += 0.48;
        if (sc.length >= 4) expectedTricks += (sc.length - 3) * 0.4;
      }
      const avgShare = 8 / numPlayers;
      return (expectedTricks - avgShare) * 65 + 20;
    }

    case 'ten_of_clubs': {
      const clubs = bySuit.clubs;
      const hasA = hasCard('clubs', 14);
      const hasK = hasCard('clubs', 13);
      const hasQ = hasCard('clubs', 12);
      const has10 = hasCard('clubs', 10);

      if (has10 && (hasA || (hasK && clubs.length >= 3) || clubs.length >= 4)) return 195;
      if (hasA && clubs.length >= 2) return 150;
      if (hasA) return 120;
      if (hasK && hasQ && clubs.length >= 3) return 95;
      if (has10 && clubs.length === 1) return -75; // 10♣ sec îl pierzi aproape sigur la A♣!
      return -25;
    }

    case 'totals_plus': {
      let score = evaluateSubgameForHand('whist', hand, bySuit, minRank, centerRank, midThreshold, numPlayers);
      const clubs = bySuit.clubs;
      if (hasCard('clubs', 14)) score += 90;
      if (hasCard('clubs', 10) && (hasCard('clubs', 14) || clubs.length >= 3)) score += 110;
      score += queens * 18;
      score += bySuit.diamonds.filter((c) => c.value >= 11).length * 22;
      return score;
    }

    case 'king_of_hearts': {
      const hearts = bySuit.hearts;
      if (hearts.length === 0) return 125; // Șicană la cupă = 100% imun la K♥!
      const hasAH = hasCard('hearts', 14);
      const hasKH = hasCard('hearts', 13);
      const smallHearts = hearts.filter((c) => c.value < 13).length;

      if (!hasAH && !hasKH) {
        return 95 + smallHearts * 10; // Doar cupe mai mici decât K♥ = foarte sigur!
      }
      if (hasKH) {
        if (smallHearts >= 3) return 35; // K♥ bine păzit
        if (hearts.length === 1) return -175; // K♥ sec = pericol uriaș!
        return -95;
      }
      if (hasAH) {
        if (smallHearts >= 3) return 20;
        return -130; // A♥ scurt riscă să înghită K♥!
      }
      return 0;
    }

    case 'queens': {
      let risk = 0;
      for (const s of SUITS) {
        const sc = bySuit[s];
        const lowSupport = sc.filter((c) => c.value < 12).length;
        for (const c of sc) {
          if (c.value >= 12 && lowSupport === 0) risk += 42;
          else if (c.value >= 12 && lowSupport === 1) risk += 18;
        }
      }
      return 75 - risk + lowCards * 10;
    }

    case 'diamonds': {
      const d = bySuit.diamonds;
      if (d.length === 0) return 115;
      const highDiamonds = d.filter((c) => c.value >= midThreshold).length;
      const highOtherWinners = hand.filter((c) => c.suit !== 'diamonds' && c.value >= 13).length;
      return 80 - d.length * 16 - highDiamonds * 24 - highOtherWinners * 14 + lowCards * 8;
    }

    case 'no_tricks': {
      let danger = aces * 52 + kings * 32 + queens * 16;
      return 75 - danger + lowCards * 16;
    }

    case 'totals_minus': {
      const khSafe = evaluateSubgameForHand('king_of_hearts', hand, bySuit, minRank, centerRank, midThreshold, numPlayers);
      const ntSafe = evaluateSubgameForHand('no_tricks', hand, bySuit, minRank, centerRank, midThreshold, numPlayers);
      const dCount = bySuit.diamonds.length;
      return (khSafe + ntSafe) * 0.65 - queens * 16 - dCount * 12;
    }

    default:
      return 0;
  }
}

/**
 * Decide dacă botul refuză mâna la Rentz când are 4+ (sau 5+ în 3 jucători) capete.
 */
function decideBotRentzRefusal(game, botId) {
  const hand = game.hands[botId] || [];
  const minRank = game.minRank;
  const centerRank = game.centerRank;

  const openers = hand.filter((c) => c.value === centerRank).length;
  const minCapete = hand.filter((c) => c.value === minRank).length;
  const aces = hand.filter((c) => c.value === 14).length;

  // La Rentz Minus, o mână plină de capete blocate fără deschideri e excelentă (termini ultimul cu 0 pct)!
  if (game.currentSubgame?.type === 'negative') {
    if (openers >= 2 && aces >= 3) {
      return true;
    }
    return false;
  }

  // La Rentz clasic (+): capetele de jos (minRank) fără deschideri centrale blochează enorm mâna -> cere reshuffle!
  if (minCapete >= 2 && openers <= 1) {
    return true;
  }
  if (openers === 0) {
    return true;
  }
  return false;
}

/**
 * Alege cea mai bună carte validă la cele 8 sub-jocuri pe levate (mâini).
 */
function chooseBotTrickCard(game, botId) {
  const playableIds = game.getPlayableTrickCards(botId);
  if (playableIds.length === 0) return null;
  if (playableIds.length === 1) return playableIds[0];

  const hand = game.hands[botId] || [];
  const playableCards = hand.filter((c) => playableIds.includes(c.id));
  const subId = game.currentSubgame?.id || 'whist';
  const isNegative = game.currentSubgame?.type === 'negative';
  const unseen = getUnseenCards(game, botId);
  const bySuit = groupBySuit(hand);
  const unseenBySuit = groupBySuit(unseen);

  const trick = game.currentTrick || [];
  const remainingAfterMe = game.numPlayers - trick.length - 1;

  // CAZ 1: Botul deschide levata (primul la mână)
  if (trick.length === 0) {
    if (isNegative) {
      return chooseNegativeLead(playableCards, subId, bySuit, unseenBySuit, game.minRank);
    }
    return choosePositiveLead(playableCards, subId, bySuit, unseenBySuit);
  }

  const leadSuit = trick[0].card.suit;
  const followingSuit = playableCards[0].suit === leadSuit;

  let currentWinVal = trick[0].card.value;
  for (const entry of trick) {
    if (entry.card.suit === leadSuit && entry.card.value > currentWinVal) {
      currentWinVal = entry.card.value;
    }
  }

  // CAZ 2: Botul NU are la culoare (șicană / defosare — nu poate câștiga levata!)
  if (!followingSuit) {
    if (isNegative) {
      return chooseNegativeDiscard(playableCards, subId, bySuit, game.minRank);
    }
    return choosePositiveDiscard(playableCards, subId, bySuit);
  }

  // CAZ 3: Botul răspunde la culoarea cerută
  if (isNegative) {
    return chooseNegativeFollow(
      playableCards,
      subId,
      trick,
      currentWinVal,
      remainingAfterMe,
      unseenBySuit[leadSuit]
    );
  }

  return choosePositiveFollow(
    playableCards,
    subId,
    trick,
    currentWinVal,
    remainingAfterMe,
    unseenBySuit[leadSuit]
  );
}

function cardSelfPenaltyInNegative(card, subId) {
  let pen = 0;
  if ((subId === 'king_of_hearts' || subId === 'totals_minus') && card.suit === 'hearts' && card.value === 13) {
    pen += 200;
  }
  if ((subId === 'queens' || subId === 'totals_minus') && card.value === 12) {
    pen += 30;
  }
  if ((subId === 'diamonds' || subId === 'totals_minus') && card.suit === 'diamonds') {
    pen += 20;
  }
  return pen;
}

function trickCurrentPenaltyPoints(trick, subId) {
  let pen = 0;
  if (subId === 'no_tricks' || subId === 'totals_minus') pen += 50;
  for (const e of trick) {
    pen += cardSelfPenaltyInNegative(e.card, subId);
  }
  return pen;
}

function chooseNegativeDiscard(playableCards, subId, bySuit, minRank) {
  // Când nu avem la culoare pe joc negativ, aruncăm cea mai periculoasă carte din mână!
  let best = playableCards[0];
  let bestUrgency = -Infinity;

  for (const c of playableCards) {
    let urgency = c.value * 10;
    const suitLen = bySuit[c.suit].length;

    // Prioritate absolută: scapă de Popa de Inimă Roșie (K♥), apoi de Asul de Cupă (A♥)!
    if (subId === 'king_of_hearts' || subId === 'totals_minus') {
      if (c.suit === 'hearts' && c.value === 13) urgency += 10000;
      else if (c.suit === 'hearts' && c.value === 14) urgency += 5500;
    }

    // Scapă de Dame și de Așii/Regii de deasupra Damelor
    if (subId === 'queens' || subId === 'totals_minus') {
      if (c.value === 12) urgency += 2600;
      else if (c.value >= 13) urgency += 1400;
    }

    // Scapă de Romburi mari
    if (subId === 'diamonds' || subId === 'totals_minus') {
      if (c.suit === 'diamonds') urgency += 1500 + c.value * 25;
    }

    // Bonus tactic dacă aruncarea acestei cărți mari creează o șicană nouă (suitLen === 1)
    if (suitLen === 1 && c.value > minRank + 2) {
      urgency += 240;
    } else if (suitLen === 2 && c.value >= 12) {
      urgency += 110;
    }

    if (urgency > bestUrgency) {
      bestUrgency = urgency;
      best = c;
    }
  }

  return best.id;
}

function chooseNegativeFollow(playableCards, subId, trick, currentWinVal, remainingAfterMe, unseenLeadSuit) {
  const duckCards = playableCards.filter((c) => c.value < currentWinVal);
  const overCards = playableCards.filter((c) => c.value > currentWinVal);

  // Dacă putem băga SUB cartea mare de pe masă, scăpăm de cea mai mare/periculoasă carte care totuși NU ia mâna!
  if (duckCards.length > 0) {
    let bestDuck = duckCards[0];
    let bestDuckScore = -Infinity;
    for (const c of duckCards) {
      let s = c.value * 10;
      // Lovitură de maestru: dacă A♥ e pe masă, aruncă K♥ direct sub el!
      if ((subId === 'king_of_hearts' || subId === 'totals_minus') && c.suit === 'hearts' && c.value === 13) {
        s += 9000;
      }
      // Dacă A sau K e pe masă, aruncă Dama direct sub el!
      if ((subId === 'queens' || subId === 'totals_minus') && c.value === 12) {
        s += 3000;
      }
      if (s > bestDuckScore) {
        bestDuckScore = s;
        bestDuck = c;
      }
    }
    return bestDuck.id;
  }

  // Toate cărțile noastre bat cartea curentă de pe masă (suntem forțați să trecem peste)
  if (remainingAfterMe === 0) {
    // Suntem ULTIMUL la mână -> luăm levata garantat!
    // Scăpăm de cea mai MARE carte din culoare care NU ne adaugă penalizare suplimentară inutilă (ex. dăm A♠ în loc de Q♠ la Dame!)
    overCards.sort((a, b) => {
      const penDiff = cardSelfPenaltyInNegative(a, subId) - cardSelfPenaltyInNegative(b, subId);
      if (penDiff !== 0) return penDiff;
      return b.value - a.value;
    });
    return overCards[0].id;
  }

  // Mai urmează jucători după noi: jucăm cea mai MICĂ carte peste, sperând că următorul ne depășește!
  // (Evitând pe cât posibil să punem chiar noi K♥ sau Q dacă avem o carte neutră apropiată, sau dacă nu sunt cărți mai mari rămase)
  const sortedOver = overCards.slice().sort((a, b) => {
    const aHasHigherUnseen = unseenLeadSuit.some((u) => u.value > a.value);
    const bHasHigherUnseen = unseenLeadSuit.some((u) => u.value > b.value);
    const aSelfRisk = !aHasHigherUnseen ? cardSelfPenaltyInNegative(a, subId) : 0;
    const bSelfRisk = !bHasHigherUnseen ? cardSelfPenaltyInNegative(b, subId) : 0;
    if (aSelfRisk !== bSelfRisk) return aSelfRisk - bSelfRisk;
    return a.value - b.value;
  });

  // Excepție tactică la K♥: dacă avem K♥ și știm sigur că A♥ este încă în mâinile jucătorilor care urmează după noi,
  // nu jucăm K♥ în orb decât dacă suntem forțați; jucăm cea mai mică carte peste.
  if (subId === 'king_of_hearts' || subId === 'totals_minus') {
    const nonKH = sortedOver.filter((c) => !(c.suit === 'hearts' && c.value === 13));
    if (nonKH.length > 0) return nonKH[0].id;
  }

  return sortedOver[0].id;
}

function chooseNegativeLead(playableCards, subId, bySuit, unseenBySuit, minRank) {
  let best = playableCards[0];
  let bestScore = -Infinity;

  const khUnseen = unseenBySuit.hearts.some((c) => c.value === 13);
  const iHaveAH = bySuit.hearts.some((c) => c.value === 14);
  const iHaveKH = bySuit.hearts.some((c) => c.value === 13);

  for (const c of playableCards) {
    const unseenHigher = unseenBySuit[c.suit].filter((u) => u.value > c.value).length;
    const unseenLower = unseenBySuit[c.suit].filter((u) => u.value < c.value).length;

    // Vrem cărți mici unde adversarii au multe cărți mai mari și puține mai mici
    let score = unseenHigher * 28 - unseenLower * 35 - (c.value - minRank) * 12;

    if (subId === 'king_of_hearts' || subId === 'totals_minus') {
      if (c.suit === 'hearts' && c.value >= 13) {
        score -= 5000; // Nu deschide niciodată cu K♥ sau A♥!
      } else if (c.suit === 'hearts' && c.value < 13 && khUnseen && !iHaveAH && !iHaveKH) {
        // Vânătoare: nu avem nici A♥ nici K♥, deci deschidem cu cupă mică ca să scoatem K♥ la adversari!
        score += 180;
      }
    }

    if ((subId === 'queens' || subId === 'totals_minus') && c.value >= 12) {
      score -= 400;
    }

    if ((subId === 'diamonds' || subId === 'totals_minus') && c.suit === 'diamonds' && unseenLower > 0) {
      score -= 180;
    }

    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best.id;
}

function cardValueToProtectInPositive(card, subId) {
  let val = 0;
  if ((subId === 'ten_of_clubs' || subId === 'totals_plus') && card.suit === 'clubs' && card.value === 10) {
    val += 2000; // Nu fă NICIODATĂ cadou 10♣ adversarului!
  }
  if (subId === 'totals_plus') {
    if (card.value === 12) val += 300;
    if (card.suit === 'diamonds') val += 200;
  }
  return val + card.value * 4;
}

function choosePositiveDiscard(playableCards, subId, bySuit) {
  // Nu avem la culoare pe joc pozitiv -> aruncăm cea mai mică și lipsită de puncte carte!
  const sorted = playableCards.slice().sort((a, b) => {
    const diff = cardValueToProtectInPositive(a, subId) - cardValueToProtectInPositive(b, subId);
    if (diff !== 0) return diff;
    return bySuit[a.suit].length - bySuit[b.suit].length;
  });
  return sorted[0].id;
}

function choosePositiveFollow(playableCards, subId, trick, currentWinVal, remainingAfterMe, unseenLeadSuit) {
  const overCards = playableCards.filter((c) => c.value > currentWinVal);
  const underCards = playableCards.filter((c) => c.value < currentWinVal);

  const tenClubsInTrick = trick.some((e) => e.card.suit === 'clubs' && e.card.value === 10);

  // Dacă NU putem bate cartea de pe masă, dăm cea mai slabă carte fără să oferim puncte cadou adversarului!
  if (overCards.length === 0) {
    underCards.sort((a, b) => cardValueToProtectInPositive(a, subId) - cardValueToProtectInPositive(b, subId));
    return underCards[0].id;
  }

  // Dacă 10♣ este pe masă la 10♣ / Totale Plus -> câștigă levata cu cea mai sigură carte!
  if (tenClubsInTrick && (subId === 'ten_of_clubs' || subId === 'totals_plus')) {
    if (remainingAfterMe === 0) {
      overCards.sort((a, b) => a.value - b.value); // Ultimul la mână: câștigă economic
      return overCards[0].id;
    }
    overCards.sort((a, b) => b.value - a.value); // Asigură captura cu cea mai mare treflă!
    return overCards[0].id;
  }

  // Dacă avem 10♣ în mână la treflă:
  if (subId === 'ten_of_clubs' || subId === 'totals_plus') {
    const tenCard = overCards.find((c) => c.suit === 'clubs' && c.value === 10);
    if (tenCard) {
      const higherUnseenClubs = unseenLeadSuit.filter((u) => u.value > 10).length;
      // Dacă sunt ultimul sau nu mai există cărți peste 10♣ la adversari, ÎNCASEAZĂ 10♣ ACUM!
      if (remainingAfterMe === 0 || higherUnseenClubs === 0) {
        return tenCard.id;
      }
      // Altfel nu risca 10♣ în fața A♣/K♣ nevăzute dacă avem altă carte!
      const alternatives = playableCards.filter((c) => c.id !== tenCard.id);
      if (alternatives.length > 0) {
        const masterAlt = alternatives.find((c) => !unseenLeadSuit.some((u) => u.value > c.value) && c.value > currentWinVal);
        if (masterAlt) return masterAlt.id;
        alternatives.sort((a, b) => cardValueToProtectInPositive(a, subId) - cardValueToProtectInPositive(b, subId));
        return alternatives[0].id;
      }
    }
  }

  // La sub-jocul strict „10 de Treflă”, celelalte culori nu dau puncte pe mână -> economisim sau scăpăm de cărți mici
  if (subId === 'ten_of_clubs' && playableCards[0].suit !== 'clubs') {
    playableCards.sort((a, b) => a.value - b.value);
    return playableCards[0].id;
  }

  // La Whist și Totale Plus vrem să câștigăm levata!
  if (remainingAfterMe === 0) {
    // Ultimul la mână: câștigăm cu cea mai mică carte câștigătoare (sau cu 10♣/Q/♦ câștigătoare ca să ne încasăm propriile puncte!)
    if (subId === 'totals_plus') {
      const bonusWinner = overCards.find((c) => c.value === 12 || c.suit === 'diamonds');
      if (bonusWinner) return bonusWinner.id;
    }
    overCards.sort((a, b) => a.value - b.value);
    return overCards[0].id;
  }

  // Mai urmează jucători după noi: dacă avem cartea șefă absolută pe culoare (nimeni nu mai are mai mare), o jucăm!
  const bossCards = overCards.filter((c) => !unseenLeadSuit.some((u) => u.value > c.value));
  if (bossCards.length > 0) {
    bossCards.sort((a, b) => a.value - b.value); // Dacă avem A și K consecutive, K ia la fel de sigur ca A
    return bossCards[0].id;
  }

  // Dacă nu avem cartea șefă dar avem cărți mici de sacrificiu și levata nu e mare, putem fie forța cu o carte medie-mare, fie păstra
  overCards.sort((a, b) => b.value - a.value);
  return overCards[0].id;
}

function choosePositiveLead(playableCards, subId, bySuit, unseenBySuit) {
  // La „10 de Treflă”: dacă avem A♣ (fără 10♣), atacăm trefla ca să capturăm 10♣-le adversarilor!
  if (subId === 'ten_of_clubs' || subId === 'totals_plus') {
    const hasAClubs = bySuit.clubs.some((c) => c.value === 14);
    const has10Clubs = bySuit.clubs.some((c) => c.value === 10);
    const tenClubsUnseen = unseenBySuit.clubs.some((u) => u.value === 10);

    if (hasAClubs && has10Clubs) {
      // Avem atât A♣ cât și 10♣: scoatem întâi A♣ ca să curățăm treflele adversarilor!
      const aceClubs = playableCards.find((c) => c.suit === 'clubs' && c.value === 14);
      if (aceClubs) return aceClubs.id;
    }
    if (hasAClubs && !has10Clubs && tenClubsUnseen) {
      const aceClubs = playableCards.find((c) => c.suit === 'clubs' && c.value === 14);
      if (aceClubs) return aceClubs.id;
    }
    if (has10Clubs && !hasAClubs && unseenBySuit.clubs.some((u) => u.value > 10)) {
      // Protejăm 10♣: evităm să deschidem noi trefla în A♣-le adversarului dacă avem alte culori!
      const nonClubs = playableCards.filter((c) => c.suit !== 'clubs');
      if (nonClubs.length > 0) {
        return chooseBestBossOrSafeLead(nonClubs, subId, unseenBySuit);
      }
    }
  }

  return chooseBestBossOrSafeLead(playableCards, subId, unseenBySuit);
}

function chooseBestBossOrSafeLead(candidates, subId, unseenBySuit) {
  // 1. Încasăm cărțile șefe garantate (unde nu mai există nicio carte mai mare la adversari!)
  const bossCards = candidates.filter(
    (c) => !unseenBySuit[c.suit].some((u) => u.value > c.value)
  );
  if (bossCards.length > 0 && subId !== 'ten_of_clubs') {
    // La Totale Plus preferăm cărțile șefe de Romb sau Damă șefă
    bossCards.sort((a, b) => {
      const bonusA = subId === 'totals_plus' && (a.suit === 'diamonds' || a.value === 12) ? 50 : 0;
      const bonusB = subId === 'totals_plus' && (b.suit === 'diamonds' || b.value === 12) ? 50 : 0;
      if (bonusB !== bonusA) return bonusB - bonusA;
      return b.value - a.value;
    });
    return bossCards[0].id;
  }

  // 2. Altfel deschidem cu o carte mică (fără să dăm cadou Dame / Romburi mari la Totale Plus)
  const sorted = candidates.slice().sort((a, b) => {
    return cardValueToProtectInPositive(a, subId) - cardValueToProtectInPositive(b, subId);
  });
  return sorted[0].id;
}

/**
 * Alege cea mai strategică mutare la sub-jocul de etalare Rentz:
 * - Joacă Asul pentru mutarea bonus (+1)
 * - Deschide și avansează culorile unde botul are capete/cozi lungi în mână
 * - Blochează adversarii (ține în mână cărțile centrale sau Regii unde botul NU mai are cărți în spate!)
 */
function chooseBotRentzCard(game, botId) {
  const playableIds = game.getPlayableRentzCards(botId);
  if (playableIds.length === 0) return null;
  if (playableIds.length === 1) return playableIds[0];

  const hand = game.hands[botId] || [];
  const playableCards = hand.filter((c) => playableIds.includes(c.id));
  const minRank = game.minRank;
  const centerRank = game.centerRank;
  const isNegativeRentz = game.currentSubgame?.type === 'negative';

  const nextActive = game.getNextActiveRentzPlayer(botId);
  const nextOpponentAlmostOut = nextActive && (game.hands[nextActive.id] || []).length <= 2;

  let best = playableCards[0];
  let bestScore = -Infinity;

  for (const c of playableCards) {
    let score = 0;
    const sameSuit = hand.filter((h) => h.suit === c.suit && h.id !== c.id);

    if (isNegativeRentz) {
      // Strategia Rentz Minus: evităm să terminăm primii, ajutăm adversarii să își dea cărțile și ținem Asul blocat!
      if (c.value === 14) {
        score -= 230; // Asul forțează încă o mutare (scapi de 2 cărți odată — foarte periculos pe minus!)
      }

      if (c.value === minRank) {
        // Nu sări peste un adversar care e pe cale să termine — vrei ca el să ia -400 înaintea ta!
        score += nextOpponentAlmostOut ? -125 : 15;
      }

      if (c.value === centerRank) {
        // Deschidem culorile unde NOI nu avem cărți ca să le dăm drumul adversarilor!
        if (sameSuit.length === 0) {
          score += 140;
        } else {
          const hasExtreme = sameSuit.some((h) => h.value === minRank || h.value === 14);
          score -= sameSuit.length * 48 + (hasExtreme ? 28 : 0);
        }
      } else if (c.value > centerRank) {
        const myHigher = sameSuit.filter((h) => h.value > c.value);
        if (myHigher.length > 0) {
          score -= myHigher.length * 56;
        } else {
          // Nu avem nimic mai sus: jucarea ei (mai ales K) îi împinge pe adversari să joace Asul!
          score += c.value === 13 ? 155 : 92;
        }
      } else if (c.value < centerRank) {
        const myLower = sameSuit.filter((h) => h.value < c.value);
        if (myLower.length > 0) {
          score -= myLower.length * 58;
        } else {
          score += 88;
        }
      }
    } else {
      // Strategia Rentz Clasic (+): scăpăm primii de cărți!
      // 1. Asul oferă imediat încă o mutare (scapi de 2 cărți într-un singur rând!)
      if (c.value === 14) {
        score += 220;
      }

      // 2. Capătul minim îl sare pe următorul jucător (excelent mai ales când următorul mai are 1–2 cărți!)
      if (c.value === minRank) {
        score += nextOpponentAlmostOut ? 135 : 55;
      }

      // 3. Evaluăm deblocarea propriilor cărți vs. deblocarea cărților adversarilor!
      if (c.value === centerRank) {
        // Deschiderea unei culori noi: deschide culorile unde NOI avem multe cărți și blochează culorile unde nu mai avem nimic!
        if (sameSuit.length === 0) {
          score -= 130; // Ține cartea de mijloc în mână ca să blochezi toată culoarea adversarilor!
        } else {
          const hasExtreme = sameSuit.some((h) => h.value === minRank || h.value === 14);
          score += sameSuit.length * 52 + (hasExtreme ? 40 : 0);
        }
      } else if (c.value > centerRank) {
        const myHigher = sameSuit.filter((h) => h.value > c.value);
        if (myHigher.length > 0) {
          const maxDist = Math.max(...myHigher.map((h) => h.value - centerRank));
          score += myHigher.length * 60 + maxDist * 12;
        } else {
          // Nu mai avem nicio carte mai sus pe această culoare -> jucarea ei ajută DOAR adversarii!
          score -= c.value === 13 ? 145 : 85; // Nu da Regele ca să faci cadou Asul (+1 mutare) unui adversar!
        }
      } else if (c.value < centerRank) {
        const myLower = sameSuit.filter((h) => h.value < c.value);
        if (myLower.length > 0) {
          const maxDist = Math.max(...myLower.map((h) => centerRank - h.value));
          score += myLower.length * 65 + maxDist * 14;
        } else {
          score -= 80; // Nu deschide în jos pentru adversari dacă tu nu mai ai cărți acolo!
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best.id;
}

module.exports = {
  chooseBotBlindDecision,
  chooseBotSubgame,
  decideBotRentzRefusal,
  chooseBotTrickCard,
  chooseBotRentzCard,
};
