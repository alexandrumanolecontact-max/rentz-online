const assert = require('assert');
const { createDeck } = require('../server/deck');
const { RoomManager } = require('../server/roomManager');
const { RentzGame } = require('../server/gameEngine');
const { TIMERS, SUBGAMES } = require('../server/rulesConfig');

// Reducem timerele pentru rularea rapidă a testelor
TIMERS.TRICK_RESOLVE_MS = 5;
TIMERS.ROUND_SUMMARY_AUTO_MS = 30;

async function playFullTrickRound(game) {
  let cumulativeTrickPoints = 0;
  const scoresBeforeRound = Object.values(game.scores).reduce((a, b) => a + b, 0);

  while (game.phase === 'playing_tricks') {
    const scoresBeforeTrick = Object.values(game.scores).reduce((a, b) => a + b, 0);
    const numPlayers = game.numPlayers;
    for (let step = 0; step < numPlayers; step++) {
      const turnId = game.currentTurnPlayerId;
      const validIds = game.getPlayableTrickCards(turnId);
      assert(validIds.length > 0, 'Trebuie sa existe cel putin o carte jucabila');
      const res = game.playCard(turnId, validIds[0]);
      assert.strictEqual(res.ok, true);
    }
    assert.strictEqual(game.phase, 'trick_complete');
    // Verificam ca scorul s-a actualizat IMEDIAT la finalul mainii (trick_complete)!
    const scoresAfterTrick = Object.values(game.scores).reduce((a, b) => a + b, 0);
    assert.strictEqual(
      scoresAfterTrick - scoresBeforeTrick,
      game.lastTrickPoints,
      'Scorul total trebuie sa se actualizeze imediat dupa fiecare mana!'
    );
    cumulativeTrickPoints += game.lastTrickPoints;
    await new Promise((r) => setTimeout(r, 15));
  }

  // Verificam ca la finalul sub-jocului NU s-au dublat punctele deja adaugate pe parcurs!
  const scoresAfterRound = Object.values(game.scores).reduce((a, b) => a + b, 0);
  assert.strictEqual(
    scoresAfterRound - scoresBeforeRound,
    cumulativeTrickPoints,
    'Scorul final al rundei trebuie sa fie exact suma punctelor pe fiecare mana, fara dubla adunare!'
  );
}

async function runTests() {
  console.log('1. Verificare pachet de carti pentru 3, 4, 5, 6 jucatori si cele 9 sub-jocuri...');
  assert.strictEqual(SUBGAMES.length, 9, 'Trebuie sa fie exact 9 sub-jocuri');
  for (const n of [3, 4, 5, 6]) {
    const deck = createDeck(n);
    assert.strictEqual(deck.length, n * 8, `Pachetul pentru ${n} jucatori trebuie sa aiba ${n * 8} carti`);
  }

  console.log('2. Verificare creare camera, cod invitatie, join, min/max si auto-start la Ready...');
  const rm = new RoomManager();
  const c1 = rm.createRoom('p1', 'Andrei', 'sock1');
  assert.strictEqual(c1.ok, true);
  const code = c1.room.code;

  assert.strictEqual(rm.joinRoom('p2', 'Mihai', code.toLowerCase(), 'sock2').ok, true);
  assert.strictEqual(rm.joinRoom('p3', 'Elena', code, 'sock3').ok, true);
  assert.strictEqual(rm.joinRoom('p4', 'Vlad', code, 'sock4').ok, true);
  rm.toggleReady('p1');
  rm.toggleReady('p2');
  rm.toggleReady('p3');
  assert.strictEqual(rm.toggleReady('p4').started, true);
  c1.room.game.destroy();

  console.log('3. Verificare Pe Vazute (x1) vs Pe Nevazute (x2) + ascunderea cartilor pe server...');
  const players = [
    { id: 'p1', nickname: 'Andrei' },
    { id: 'p2', nickname: 'Mihai' },
    { id: 'p3', nickname: 'Elena' },
    { id: 'p4', nickname: 'Vlad' },
  ];
  const game = new RentzGame(players);

  // La inceputul rundei nimeni nu isi vede cartile pe fir (anti-cheat)
  assert.strictEqual(game.phase, 'deciding_blind');
  const preState = game.getStateForPlayer('p1');
  assert.strictEqual(preState.myHand.length, 0, 'Cartile nu trebuie trimise inainte de decizia Pe Vazute / Pe Nevazute');
  assert.strictEqual(preState.hiddenHandCount, 8);

  // Testam toate cele 8 jocuri pe maini: primele 4 Pe Vazute (x1), urmatoarele 4 Pe Nevazute (x2)!
  const testCases4P = [
    { chooser: 'p1', blind: false, subgame: 'whist', expectedSum: 400 },
    { chooser: 'p2', blind: false, subgame: 'no_tricks', expectedSum: -400 },
    { chooser: 'p3', blind: true, subgame: 'king_of_hearts', expectedSum: -400 }, // -200 * 2
    { chooser: 'p4', blind: true, subgame: 'ten_of_clubs', expectedSum: 400 },    // +200 * 2
    { chooser: 'p1', blind: false, subgame: 'queens', expectedSum: -120 },
    { chooser: 'p2', blind: true, subgame: 'diamonds', expectedSum: -320 },       // -160 * 2
    { chooser: 'p3', blind: true, subgame: 'totals_plus', expectedSum: 1760 },    // +880 * 2
    { chooser: 'p4', blind: true, subgame: 'totals_minus', expectedSum: -1760 },  // -880 * 2
  ];

  for (const tc of testCases4P) {
    assert.strictEqual(game.phase, 'deciding_blind');
    assert.strictEqual(game.chooserId, tc.chooser);
    assert.strictEqual(game.chooseBlindMode(tc.chooser, tc.blind).ok, true);
    assert.strictEqual(game.phase, 'choosing_subgame');

    const chooserState = game.getStateForPlayer(tc.chooser);
    if (tc.blind) {
      assert.strictEqual(
        chooserState.myHand.length,
        0,
        'La Pe Nevazute cartile trebuie sa ramana ascunse pana dupa alegerea sub-jocului!'
      );
      assert.strictEqual(chooserState.hiddenHandCount, 8);
    } else {
      assert.strictEqual(chooserState.myHand.length, 8, 'La Pe Vazute cartile trebuie sa fie vizibile!');
    }

    assert.strictEqual(game.chooseSubgame(tc.chooser, tc.subgame).ok, true);
    assert.strictEqual(
      game.getStateForPlayer(tc.chooser).myHand.length,
      8,
      'Dupa alegerea sub-jocului cartile trebuie sa devina vizibile!'
    );

    await playFullTrickRound(game);
    assert.strictEqual(game.phase, 'round_summary');
    const roundSum = Object.values(game.lastRoundSummary.deltas).reduce((a, b) => a + b, 0);
    assert.strictEqual(
      roundSum,
      tc.expectedSum,
      `Suma la ${tc.subgame} (blind=${tc.blind}) trebuie sa fie ${tc.expectedSum}, dar a fost ${roundSum}`
    );
    players.forEach((p) => game.acknowledgeRoundSummary(p.id));
  }

  console.log('4. Verificare directa pe carte la Totale Plus si Totale Minus (K♥ = 0 la Plus, 10♣ = 0 la Minus, x1 si x2)...');
  const cardCheckGame = new RentzGame(players);
  const trickWithKH = [
    { suit: 'hearts', value: 14 },
    { suit: 'hearts', value: 13 }, // K♥
    { suit: 'hearts', value: 9 },
    { suit: 'hearts', value: 8 },
  ];
  const trickWith10C = [
    { suit: 'clubs', value: 14 },
    { suit: 'clubs', value: 10 }, // 10♣
    { suit: 'clubs', value: 9 },
    { suit: 'clubs', value: 8 },
  ];

  // Totale Plus x1 (Pe Vazute)
  cardCheckGame.currentSubgame = { id: 'totals_plus' };
  cardCheckGame.scoreMultiplier = 1;
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWithKH).total,
    50,
    'La Totale Plus x1, K♥ trebuie sa valoreze 0 (doar +50 mana Whist)!'
  );
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWith10C).total,
    250,
    'La Totale Plus x1, 10♣ trebuie sa adauge +200 (+50 mana = +250)!'
  );

  // Totale Plus x2 (Pe Nevazute)
  cardCheckGame.scoreMultiplier = 2;
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWithKH).total,
    100,
    'La Totale Plus x2, K♥ trebuie sa valoreze 0 (doar +100 mana Whist)!'
  );
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWith10C).total,
    500,
    'La Totale Plus x2, 10♣ trebuie sa adauge +400 (+100 mana = +500)!'
  );

  // Totale Minus x1 (Pe Vazute)
  cardCheckGame.currentSubgame = { id: 'totals_minus' };
  cardCheckGame.scoreMultiplier = 1;
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWith10C).total,
    -50,
    'La Totale Minus x1, 10♣ trebuie sa valoreze 0 (doar -50 mana No Tricks)!'
  );
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWithKH).total,
    -250,
    'La Totale Minus x1, K♥ trebuie sa scada -200 (-50 mana = -250)!'
  );

  // Totale Minus x2 (Pe Nevazute)
  cardCheckGame.scoreMultiplier = 2;
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWith10C).total,
    -100,
    'La Totale Minus x2, 10♣ trebuie sa valoreze 0 (doar -100 mana No Tricks)!'
  );
  assert.strictEqual(
    cardCheckGame.calculateTrickPoints(trickWithKH).total,
    -500,
    'La Totale Minus x2, K♥ trebuie sa scada -400 (-100 mana = -500)!'
  );
  cardCheckGame.destroy();

  console.log('4b. Verificare sub-joc Rentz Pe Nevazute (800 / 400 / 200 / 0)...');
  assert.strictEqual(game.chooserId, 'p1');
  assert.strictEqual(game.chooseBlindMode('p1', true).ok, true);
  assert.strictEqual(game.getStateForPlayer('p1').myHand.length, 0);
  assert.strictEqual(game.chooseSubgame('p1', 'rentz').ok, true);
  assert.strictEqual(game.getStateForPlayer('p1').myHand.length, 8);
  // Daca din intamplare cineva a primit 4+ capete la aceasta impartire aleatorie, alege sa continue pentru testul 4b
  while (game.phase === 'checking_rentz_refusal') {
    assert.strictEqual(game.decideRentzRefusal(game.currentTurnPlayerId, false).ok, true);
  }

  let safetyCounter = 0;
  while (game.phase === 'playing_rentz' && safetyCounter < 500) {
    safetyCounter++;
    const turnId = game.currentTurnPlayerId;
    const valid = game.getPlayableRentzCards(turnId);
    if (valid.length > 0) {
      assert.strictEqual(game.playCard(turnId, valid[0]).ok, true);
    } else {
      assert.strictEqual(game.passRentzTurn(turnId).ok, true);
    }
  }

  assert.strictEqual(game.phase, 'round_summary');
  const rentzDeltas = Object.values(game.lastRoundSummary.deltas).sort((a, b) => b - a);
  assert.deepStrictEqual(
    rentzDeltas,
    [800, 400, 200, 0],
    'Punctajul la Rentz Pe Nevazute trebuie sa fie 800, 400, 200, 0'
  );

  game.destroy();

  console.log('5. Verificare timer 30s + delay 3s si alegere automata de carte valida...');
  TIMERS.TURN_VISIBLE_MS = 60;
  TIMERS.TURN_GRACE_MS = 60;
  const timerGame = new RentzGame(players);
  timerGame.chooseBlindMode('p1', false);
  timerGame.chooseSubgame('p1', 'whist');
  assert.strictEqual(timerGame.currentTurnPlayerId, 'p1');

  // La 75ms suntem deja la secunda 0 vizibila (60ms), DAR inauntrul ferestrei de gratie (+60ms)!
  await new Promise((r) => setTimeout(r, 75));
  assert.strictEqual(
    timerGame.getStateForPlayer('p1').turnRemainingMs,
    0,
    'Timerul vizibil a ajuns la 0'
  );
  assert.strictEqual(
    timerGame.currentTrick.length,
    0,
    'In timpul delay-ului de gratie de dupa secunda 0 cartea NU trebuie jucata fortat inca!'
  );
  // Jucatorul p1 pune manual chiar in fereastra de gratie -> reuseste!
  const p1Valid = timerGame.getPlayableTrickCards('p1');
  assert.strictEqual(timerGame.playCard('p1', p1Valid[0]).ok, true);
  assert.strictEqual(timerGame.currentTurnPlayerId, 'p2');

  // Acum p2 NU pune nicio carte nici dupa expirarea completa (60ms + 60ms = 120ms) -> serverul joaca automat o carte valida!
  const p2ValidBefore = timerGame.getPlayableTrickCards('p2');
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(timerGame.currentTrick.length, 2, 'p2 trebuia sa puna automat o carte!');
  assert(
    p2ValidBefore.includes(timerGame.currentTrick[1].card.id),
    'Cartea aleasa automat trebuie sa fie din cartile valide disponibile acelei maini!'
  );
  assert.strictEqual(timerGame.currentTurnPlayerId, 'p3');
  timerGame.destroy();
  TIMERS.TURN_VISIBLE_MS = 30000;
  TIMERS.TURN_GRACE_MS = 3000;

  console.log('6. Verificare Bot la iesire voluntara + sistem AFK (2x timeout -> a 3-a oara 10s intra in AFK -> Reia Jocul)...');
  TIMERS.TURN_VISIBLE_MS = 100;
  TIMERS.TURN_GRACE_MS = 25;
  TIMERS.AFK_THIRD_STRIKE_MS = 65;
  TIMERS.BOT_ACTION_DELAY_MS = 15;

  const rmBot = new RoomManager();
  rmBot.createRoom('u1', 'Alex', 's1');
  const bCode = rmBot.getRoomByPlayer('u1').code;
  rmBot.joinRoom('u2', 'Mihai', bCode, 's2');
  rmBot.joinRoom('u3', 'Elena', bCode, 's3');
  rmBot.toggleReady('u1');
  rmBot.toggleReady('u2');
  rmBot.toggleReady('u3');

  const activeRoom = rmBot.rooms.get(bCode);
  assert.strictEqual(activeRoom.status, 'in_game');

  // u1 alege Pe Vazute -> Whist
  activeRoom.game.chooseBlindMode('u1', false);
  activeRoom.game.chooseSubgame('u1', 'whist');

  // u2 paraseste voluntar meciul -> jocul NU se opreste, iar cand ii vine randul u2 (Bot) muta automat!
  const leaveRes = rmBot.leaveRoom('u2');
  assert.strictEqual(activeRoom.status, 'in_game', 'Meciul trebuie sa continue cand iese un jucator!');
  assert.strictEqual(leaveRes.deleted, undefined);
  assert.strictEqual(rmBot.getRoomByPlayer('u2'), null, 'u2 a iesit voluntar si nu mai e legat de camera');

  // u1 joaca prima carte -> randul trece la u2 (Bot), care pune automat o carte valida in ~15ms!
  activeRoom.game.playCard('u1', activeRoom.game.getPlayableTrickCards('u1')[0]);
  await new Promise((r) => setTimeout(r, 35));
  assert.strictEqual(activeRoom.game.currentTurnPlayerId, 'u3', 'Botul lui u2 trebuia sa fi jucat automat!');

  // Testam acum cele 3 abateri consecutive pe u3:
  // Abaterea 1: expira timerul complet -> consecutiveTimeouts devine 1, isAfk ramane false
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(activeRoom.game.seatMeta['u3'].consecutiveTimeouts, 1);
  assert.strictEqual(activeRoom.game.seatMeta['u3'].isAfk, false);

  // Asteptam rezolvarea mainii 1 + deschiderea mainii 2 pana ajunge iar randul la u3
  await new Promise((r) => setTimeout(r, 30));
  while (activeRoom.game.currentTurnPlayerId !== 'u3') {
    const cur = activeRoom.game.currentTurnPlayerId;
    if (cur && !activeRoom.game.isSeatAutomated(cur)) {
      activeRoom.game.playCard(cur, activeRoom.game.getPlayableTrickCards(cur)[0]);
    }
    await new Promise((r) => setTimeout(r, 15));
  }

  // Abaterea 2 pe u3: expira iar timerul complet -> consecutiveTimeouts devine 2, isAfk inca false
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(activeRoom.game.seatMeta['u3'].consecutiveTimeouts, 2);
  assert.strictEqual(activeRoom.game.seatMeta['u3'].isAfk, false);

  // Ajungem la a 3-a tura a lui u3 -> turnIsAfkWarning trebuie sa fie true, iar dupa doar AFK_THIRD_STRIKE_MS (65ms < 125ms!) intra in AFK!
  await new Promise((r) => setTimeout(r, 30));
  while (activeRoom.game.currentTurnPlayerId !== 'u3') {
    const cur = activeRoom.game.currentTurnPlayerId;
    if (cur && !activeRoom.game.isSeatAutomated(cur)) {
      activeRoom.game.playCard(cur, activeRoom.game.getPlayableTrickCards(cur)[0]);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.strictEqual(activeRoom.game.getStateForPlayer('u3').turnIsAfkWarning, true);
  await new Promise((r) => setTimeout(r, 85));
  assert.strictEqual(activeRoom.game.seatMeta['u3'].isAfk, true, 'La a 3-a abatere trebuia sa intre in AFK la pragul de 20s!');

  // u3 inca este in camera (reconectare la login il baga direct in meci!) si apasa Reia Jocul -> iese din AFK!
  const reconU3 = rmBot.reconnectSession('u3', 's3_new', 'Elena');
  assert.strictEqual(reconU3.ok, true, 'Jucatorul AFK reconectat la cont intra automat inapoi in meciul activ!');
  assert.strictEqual(activeRoom.game.resumeFromAfk('u3').ok, true);
  assert.strictEqual(activeRoom.game.seatMeta['u3'].isAfk, false);
  assert.strictEqual(activeRoom.game.seatMeta['u3'].consecutiveTimeouts, 0);

  activeRoom.game.destroy();
  TIMERS.TURN_VISIBLE_MS = 30000;
  TIMERS.TURN_GRACE_MS = 3000;
  TIMERS.AFK_THIRD_STRIKE_MS = 10000;
  TIMERS.BOT_ACTION_DELAY_MS = 400;

  console.log('7. Verificare timer comun 30s (+3s) pentru alegerea Pe Vazute / Nevazute + sub-joc -> fallback Nevazute (x2) + joc random...');
  TIMERS.TURN_VISIBLE_MS = 80;
  TIMERS.TURN_GRACE_MS = 30;
  const selGame = new RentzGame(players);
  assert.strictEqual(selGame.phase, 'deciding_blind');
  const startRem = selGame.getStateForPlayer('p1').turnRemainingMs;
  assert(typeof startRem === 'number' && startRem > 0, 'Timerul de selectie trebuie sa fie pornit inca de la deciding_blind');

  // Chiar daca p1 da click pe "Pe Vazute" dupa 40ms, timerul NU se reseteaza (continua aceleasi secunde),
  // iar daca nu alege si sub-jocul pana la expirare (80+30=110ms), intra fortat pe NEVAZUTE (x2) + sub-joc random!
  await new Promise((r) => setTimeout(r, 40));
  selGame.chooseBlindMode('p1', false);
  const afterModeRem = selGame.getStateForPlayer('p1').turnRemainingMs;
  assert(afterModeRem < 55, 'Timerul NU trebuie resetat intre alegerea Pe Vazute si alegerea sub-jocului!');

  // Asteptam restul timpului (~90ms) fara sa alegem sub-jocul
  await new Promise((r) => setTimeout(r, 95));
  assert.strictEqual(selGame.isBlind, true, 'Daca expira timpul de selectie, jocul trebuie fortat pe NEVAZUTE!');
  assert.strictEqual(selGame.scoreMultiplier, 2, 'Multiplicatorul trebuie sa fie 2 (la dublu)!');
  assert(selGame.currentSubgame !== null, 'Un sub-joc random din cele disponibile trebuie sa fi fost ales!');
  assert(
    selGame.phase === 'playing_tricks' ||
      selGame.phase === 'playing_rentz' ||
      selGame.phase === 'checking_rentz_refusal',
    'Runda trebuie sa fi inceput automat!'
  );
  selGame.destroy();
  TIMERS.TURN_VISIBLE_MS = 30000;
  TIMERS.TURN_GRACE_MS = 3000;

  console.log('8. Verificare regula capete la Rentz (5+ capete in 3 jucatori, 4+ capete in 4-6 jucatori; Cazul 1 & Cazul 2)...');
  const threePlayers = [
    { id: 'a1', nickname: 'Alex' },
    { id: 'a2', nickname: 'Bogdan' },
    { id: 'a3', nickname: 'Cristi' },
  ];

  // Verificam mai intai ca in 3 jucatori cu DOAR 4 capete NU se declanseaza refuzul (trebuie 5+)!
  const cap3Only4 = new RentzGame(threePlayers);
  assert.strictEqual(cap3Only4.minCapeteForRefusal, 5);
  cap3Only4.chooseBlindMode('a1', false);
  cap3Only4.hands['a2'] = [
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' },
    { id: 'clubs_9', suit: 'clubs', value: 9, label: '9', symbol: '♣' },
    { id: 'diamonds_9', suit: 'diamonds', value: 9, label: '9', symbol: '♦' },
    { id: 'spades_11', suit: 'spades', value: 11, label: 'J', symbol: '♠' },
    { id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' },
    { id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' },
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' },
  ];
  cap3Only4.hands['a1'] = [
    { id: 'spades_12', suit: 'spades', value: 12, label: 'Q', symbol: '♠' },
    { id: 'hearts_12', suit: 'hearts', value: 12, label: 'Q', symbol: '♥' },
    { id: 'clubs_12', suit: 'clubs', value: 12, label: 'Q', symbol: '♣' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
    { id: 'spades_10', suit: 'spades', value: 10, label: '10', symbol: '♠' },
    { id: 'hearts_10', suit: 'hearts', value: 10, label: '10', symbol: '♥' },
    { id: 'clubs_14', suit: 'clubs', value: 14, label: 'A', symbol: '♣' },
    { id: 'spades_9', suit: 'spades', value: 9, label: '9', symbol: '♠' },
  ];
  cap3Only4.hands['a3'] = [
    { id: 'spades_13', suit: 'spades', value: 13, label: 'K', symbol: '♠' },
    { id: 'hearts_13', suit: 'hearts', value: 13, label: 'K', symbol: '♥' },
    { id: 'clubs_13', suit: 'clubs', value: 13, label: 'K', symbol: '♣' },
    { id: 'diamonds_13', suit: 'diamonds', value: 13, label: 'K', symbol: '♦' },
    { id: 'clubs_10', suit: 'clubs', value: 10, label: '10', symbol: '♣' },
    { id: 'diamonds_10', suit: 'diamonds', value: 10, label: '10', symbol: '♦' },
    { id: 'diamonds_14', suit: 'diamonds', value: 14, label: 'A', symbol: '♦' },
    { id: 'hearts_9', suit: 'hearts', value: 9, label: '9', symbol: '♥' },
  ];
  assert.strictEqual(cap3Only4.chooseSubgame('a1', 'rentz').ok, true);
  assert.strictEqual(cap3Only4.phase, 'playing_rentz', 'In 3 jucatori 4 capete NU trebuie sa declanseze refuzul!');
  cap3Only4.destroy();

  // --- CAZUL 1 in 3 jucatori cu 5 capete: Pe Nevazute (x2) ---
  const capGame = new RentzGame(threePlayers);
  capGame.chooseBlindMode('a1', true);
  capGame.hands['a2'] = [
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' },
    { id: 'clubs_14', suit: 'clubs', value: 14, label: 'A', symbol: '♣' },
    { id: 'clubs_9', suit: 'clubs', value: 9, label: '9', symbol: '♣' },
    { id: 'diamonds_9', suit: 'diamonds', value: 9, label: '9', symbol: '♦' }, // 5 capete!
    { id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' },
    { id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' },
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' },
  ];
  capGame.hands['a1'] = [
    { id: 'spades_12', suit: 'spades', value: 12, label: 'Q', symbol: '♠' },
    { id: 'hearts_12', suit: 'hearts', value: 12, label: 'Q', symbol: '♥' },
    { id: 'clubs_12', suit: 'clubs', value: 12, label: 'Q', symbol: '♣' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
    { id: 'spades_10', suit: 'spades', value: 10, label: '10', symbol: '♠' },
    { id: 'hearts_10', suit: 'hearts', value: 10, label: '10', symbol: '♥' },
    { id: 'clubs_10', suit: 'clubs', value: 10, label: '10', symbol: '♣' },
    { id: 'diamonds_10', suit: 'diamonds', value: 10, label: '10', symbol: '♦' },
  ];
  capGame.hands['a3'] = [
    { id: 'spades_13', suit: 'spades', value: 13, label: 'K', symbol: '♠' },
    { id: 'hearts_13', suit: 'hearts', value: 13, label: 'K', symbol: '♥' },
    { id: 'clubs_13', suit: 'clubs', value: 13, label: 'K', symbol: '♣' },
    { id: 'diamonds_13', suit: 'diamonds', value: 13, label: 'K', symbol: '♦' },
    { id: 'spades_11', suit: 'spades', value: 11, label: 'J', symbol: '♠' },
    { id: 'diamonds_14', suit: 'diamonds', value: 14, label: 'A', symbol: '♦' },
    { id: 'spades_9', suit: 'spades', value: 9, label: '9', symbol: '♠' },
    { id: 'hearts_9', suit: 'hearts', value: 9, label: '9', symbol: '♥' },
  ];

  assert.strictEqual(capGame.chooseSubgame('a1', 'rentz').ok, true);
  assert.strictEqual(capGame.phase, 'checking_rentz_refusal');
  assert.strictEqual(capGame.currentTurnPlayerId, 'a2');

  assert.strictEqual(capGame.decideRentzRefusal('a2', true).ok, true);
  assert.strictEqual(capGame.isBlind, true);
  assert.strictEqual(capGame.scoreMultiplier, 2);
  assert.strictEqual(capGame.currentSubgame.id, 'rentz');
  while (capGame.phase === 'checking_rentz_refusal') {
    assert.strictEqual(capGame.decideRentzRefusal(capGame.currentTurnPlayerId, false).ok, true);
  }
  assert.strictEqual(capGame.phase, 'playing_rentz');
  capGame.destroy();

  // --- CAZUL 2 in 4 jucatori cu 4 capete: Pe Vazute (x1) ---
  const capGame2 = new RentzGame(players);
  assert.strictEqual(capGame2.minCapeteForRefusal, 4);
  capGame2.chooseBlindMode('p1', false);
  // Fortam 4 capete (doi Asi + doi de 7) in mana lui p2, si restul fara 4 capete
  capGame2.hands['p2'] = [
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' },
    { id: 'clubs_7', suit: 'clubs', value: 7, label: '7', symbol: '♣' },
    { id: 'diamonds_7', suit: 'diamonds', value: 7, label: '7', symbol: '♦' }, // 4 capete in 4p!
    { id: 'spades_11', suit: 'spades', value: 11, label: 'J', symbol: '♠' },
    { id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' },
    { id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' },
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' },
  ];
  capGame2.hands['p1'] = capGame2.hands['p1'].map((c, idx) => ({
    id: `spades_${8 + (idx % 4)}`,
    suit: 'spades',
    value: 9,
    label: '9',
    symbol: '♠',
  }));
  capGame2.hands['p3'] = capGame2.hands['p1'];
  capGame2.hands['p4'] = capGame2.hands['p1'];

  assert.strictEqual(capGame2.chooseSubgame('p1', 'rentz').ok, true);
  assert.strictEqual(capGame2.phase, 'checking_rentz_refusal');
  assert.strictEqual(capGame2.decideRentzRefusal('p2', true).ok, true);
  assert.strictEqual(capGame2.phase, 'choosing_subgame');
  assert.strictEqual(capGame2.isBlind, false);
  assert.strictEqual(capGame2.scoreMultiplier, 1);
  assert.strictEqual(capGame2.cardsRevealed, true);
  assert(
    capGame2.availableSubgames['p1'].includes('rentz'),
    'Rentz trebuie sa redevina disponibil ca p1 sa poata alege tot Rentz sau alt joc!'
  );
  assert.strictEqual(capGame2.chooseSubgame('p1', 'whist').ok, true);
  assert.strictEqual(capGame2.phase, 'playing_tricks');
  capGame2.destroy();

  console.log('9. Verificare ultimul joc ramas al unui jucator -> porneste direct pe puncte normale (x1, fara Pe Nevazute)...');
  const lastSubGame = new RentzGame(players);
  // Simulam ca p2 mai are doar 1 singur joc disponibil ('whist') si urmeaza runda lui p2
  lastSubGame.availableSubgames['p2'] = ['whist'];
  lastSubGame.roundNumber = 1; // startNextRound il va incrementa la 2 -> chooserIdx = 1 ('p2')
  lastSubGame.startNextRound();

  assert.strictEqual(lastSubGame.chooserId, 'p2');
  assert.strictEqual(lastSubGame.isBlind, false, 'Ultimul joc nu poate fi jucat Pe Nevazute!');
  assert.strictEqual(lastSubGame.scoreMultiplier, 1, 'Ultimul joc trebuie jucat la punctaj normal (x1)!');
  assert.strictEqual(lastSubGame.cardsRevealed, true, 'Cartile trebuie sa fie direct vizibile!');
  assert.strictEqual(lastSubGame.currentSubgame.id, 'whist');
  assert.strictEqual(lastSubGame.phase, 'playing_tricks', 'Ultimul joc trebuie sa inceapa direct!');
  lastSubGame.destroy();

  console.log('10. Verificare regula speciala de final: 0 puncte exact la game_over = Locul 1 Castigator...');
  const zeroWinGame = new RentzGame(players);
  zeroWinGame.scores = { p1: 850, p2: 0, p3: 420, p4: -150 };
  // In timpul partidei (nu e game_over), p1 (850) este pe primul loc
  assert.strictEqual(zeroWinGame.getStandings()[0].id, 'p1');
  // La finalul partidei (game_over), p2 (cu 0 puncte exact!) urca pe Locul 1 peste 850!
  zeroWinGame.phase = 'game_over';
  const finalStandings = zeroWinGame.getStandings();
  assert.strictEqual(finalStandings[0].id, 'p2', 'Jucatorul cu exact 0 puncte la final trebuie sa fie pe Locul 1!');
  assert.strictEqual(finalStandings[0].isZeroWinner, true);
  assert.strictEqual(finalStandings[1].id, 'p1');
  assert.strictEqual(finalStandings[2].id, 'p3');
  assert.strictEqual(finalStandings[3].id, 'p4');
  // Iar daca nimeni nu are 0 la final, castiga cel cu punctajul cel mai mare
  zeroWinGame.scores = { p1: 850, p2: 100, p3: 920, p4: -150 };
  assert.strictEqual(zeroWinGame.getStandings()[0].id, 'p3');

  // Verificam si buildMatchEndSummary() folosit pentru istoricul meciurilor si statistici
  zeroWinGame.scores = { p1: 600, p2: 0, p3: 600, p4: -200 };
  zeroWinGame.blindRoundsChosen['p1'] = 3;
  zeroWinGame.blindNetPoints['p1'] = 420;
  zeroWinGame.kingOfHeartsTakenCount['p4'] = 2;
  zeroWinGame.tenOfClubsTakenCount['p2'] = 1;
  const matchEndSummary = zeroWinGame.buildMatchEndSummary();
  assert.strictEqual(matchEndSummary.wonByZero, true);
  assert.strictEqual(matchEndSummary.winnerUserId, 'p2');
  assert.strictEqual(matchEndSummary.players[0].place, 1);
  assert.strictEqual(matchEndSummary.players[0].isZeroWinner, true);
  assert.strictEqual(matchEndSummary.players[1].place, 2);
  assert.strictEqual(matchEndSummary.players[2].place, 2, 'Egalitatea la 600p primeste acelasi loc 2!');
  assert.strictEqual(matchEndSummary.players[3].place, 4);
  zeroWinGame.destroy();

  console.log('11. Verificare avatare profil in lobby, in timpul meciului si actualizare live la schimbarea pozei...');
  const rmAv = new RoomManager();
  const av1 = 'https://rziznxiotbnzexktzxgd.supabase.co/storage/v1/object/public/avatars/u1/avatar.webp?v=1';
  const av2 = 'https://rziznxiotbnzexktzxgd.supabase.co/storage/v1/object/public/avatars/u2/avatar.webp?v=1';
  rmAv.createRoom('u1', 'Alex', 's1', '', av1);
  const avCode = rmAv.getRoomByPlayer('u1').code;
  rmAv.joinRoom('u2', 'Mihai', avCode, 's2', '', av2);
  rmAv.joinRoom('u3', 'Elena', avCode, 's3', '', null);

  const lobbyView = rmAv.serializeRoomForPlayer(rmAv.rooms.get(avCode), 'u1');
  assert.strictEqual(lobbyView.players[0].avatarUrl, av1);
  assert.strictEqual(lobbyView.players[1].avatarUrl, av2);
  assert.strictEqual(lobbyView.players[2].avatarUrl, null);

  rmAv.toggleReady('u1');
  rmAv.toggleReady('u2');
  rmAv.toggleReady('u3');
  const avRoom = rmAv.rooms.get(avCode);
  avRoom.game.chooseBlindMode('u1', false);
  avRoom.game.chooseSubgame('u1', 'whist');
  avRoom.game.playCard('u1', avRoom.game.getPlayableTrickCards('u1')[0]);

  const gameViewBefore = avRoom.game.getStateForPlayer('u2');
  assert.strictEqual(gameViewBefore.players.find((p) => p.id === 'u1').avatarUrl, av1);
  assert.strictEqual(gameViewBefore.currentTrick[0].avatarUrl, av1);

  // u1 isi schimba avatarul in timpul meciului -> se propaga instant in camera si in joc
  const av1Updated = 'https://rziznxiotbnzexktzxgd.supabase.co/storage/v1/object/public/avatars/u1/avatar.webp?v=2';
  rmAv.reconnectSession('u1', 's1', 'Alex', '', av1Updated);
  const gameViewAfter = avRoom.game.getStateForPlayer('u2');
  assert.strictEqual(gameViewAfter.players.find((p) => p.id === 'u1').avatarUrl, av1Updated);
  assert.strictEqual(gameViewAfter.standings.find((p) => p.id === 'u1').avatarUrl, av1Updated);
  avRoom.game.destroy();

  console.log('12. Verificare Camere Publice vs Private, setari lobby (maxPlayers, allowBlind, Scurt 5 jocuri, timer custom, Kick)...');
  const rmPub = new RoomManager();
  // Camera privata nu apare in lista publica
  rmPub.createRoom('priv1', 'Andrei', 'sp1', '', null, { isPublic: false });
  assert.strictEqual(rmPub.getPublicRoomsList().length, 0, 'Camerele private NU trebuie sa apara in lista publica!');

  // Camera publica custom: max 4 jucatori, requireFullRoom=true, 15s Blitz, Doar Pe Vazute, Meci Scurt (5 jocuri)
  const pubCreate = rmPub.createRoom('pub1', 'Vlad', 'spub1', '', null, {
    isPublic: true,
    roomName: 'Meci Rapid de Seara',
    maxPlayers: 4,
    requireFullRoom: true,
    turnSeconds: 15,
    allowBlind: false,
    gamePreset: 'short',
  });
  assert.strictEqual(pubCreate.ok, true);
  const pubList1 = rmPub.getPublicRoomsList();
  assert.strictEqual(pubList1.length, 1);
  assert.strictEqual(pubList1[0].roomName, 'Meci Rapid de Seara');
  assert.strictEqual(pubList1[0].maxPlayers, 4);
  assert.strictEqual(pubList1[0].minPlayers, 4, 'Cu requireFullRoom=true, minPlayers devine egal cu maxPlayers (4)!');

  const pubCode = pubList1[0].code;
  rmPub.joinRoom('pub2', 'Ioana', pubCode, 'spub2');
  rmPub.joinRoom('pub3', 'Dan', pubCode, 'spub3');

  // La 3/4 jucatori cu requireFullRoom=true, NU se poate da Ready inca!
  assert.strictEqual(rmPub.toggleReady('pub1').ok, false);

  // Quick join gaseste camera publica deschisa (3/4 jucatori)
  assert.strictEqual(rmPub.findQuickJoinPublicRoom().code, pubCode);

  // Host da kick lui pub3, apoi intra pub4 si pub5 (iar al 5-lea e respins fiindca maxPlayers = 4!)
  const kickRes = rmPub.kickPlayer('pub1', 'pub3');
  assert.strictEqual(kickRes.ok, true);
  assert.strictEqual(rmPub.getRoomByPlayer('pub3'), null);

  rmPub.joinRoom('pub3b', 'Matei', pubCode, 'spub3b');
  rmPub.joinRoom('pub4', 'Sorin', pubCode, 'spub4');
  assert.strictEqual(rmPub.joinRoom('pub5', 'Extra', pubCode, 'spub5').ok, false, 'Al 5-lea jucator trebuie respins la maxPlayers=4!');
  assert.strictEqual(rmPub.findQuickJoinPublicRoom(), null, 'Camera plina 4/4 nu mai apare la Quick Join!');

  // Toti cei 4 dau Ready -> incepe meciul (camera dispare din lista de lobby-uri publice deschise)
  rmPub.toggleReady('pub1');
  rmPub.toggleReady('pub2');
  rmPub.toggleReady('pub3b');
  const startPub = rmPub.toggleReady('pub4');
  assert.strictEqual(startPub.started, true);
  assert.strictEqual(rmPub.getPublicRoomsList().length, 0, 'Dupa inceperea meciului camera iese din lista de lobby-uri publice!');

  const pubGame = rmPub.rooms.get(pubCode).game;
  const pubState = pubGame.getStateForPlayer('pub1');
  assert.strictEqual(pubState.phase, 'choosing_subgame', 'Cu allowBlind=false se sare direct la alegerea sub-jocului Pe Vazute!');
  assert.strictEqual(pubState.isBlind, false);
  assert.strictEqual(pubState.cardsRevealed, true);
  assert.strictEqual(pubState.subgamesCatalog.length, 5, 'Meciul Scurt contine cele 5 sub-jocuri principale!');
  assert.strictEqual(pubState.totalRounds, 20, '4 jucatori x 5 jocuri = 20 runde!');
  assert.strictEqual(pubState.turnTotalMs, 15000, 'Timerul pe mutare trebuie sa fie 15s (15000ms)!');

  // Testam si comutarea vizibilitatii Privat -> Public din lobby
  const privRoom = rmPub.getRoomByPlayer('priv1');
  assert.strictEqual(rmPub.updateRoomSettings('priv1', { isPublic: true }).ok, true);
  assert.strictEqual(privRoom.isPublic, true);
  assert.strictEqual(rmPub.getPublicRoomsList().length, 1);
  pubGame.destroy();

  console.log('13. Verificare server Express + Socket.IO si fisiere frontend...');
  const { server, io } = require('../server/index');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  for (const route of [
    '/',
    '/reguli-rentz',
    '/robots.txt',
    '/sitemap.xml',
    '/api/health',
    '/api/auth/config',
    '/css/styles.css',
    '/js/app.js',
    '/js/cards.js',
    '/js/animations.js',
    '/js/sound.js',
    '/manifest.webmanifest',
    '/sw.js',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/og-banner.jpg',
    '/socket.io/socket.io.js',
    '/vendor/supabase/supabase.js',
  ]) {
    const res = await fetch(`${baseUrl}${route}`);
    assert.strictEqual(res.status, 200, `Ruta ${route} trebuie sa raspunda cu 200 OK`);
  }

  // Verificare continut SEO dinamic (fara tokenuri nerezolvate {{SITE_ORIGIN}})
  const homeHtml = await (await fetch(`${baseUrl}/`)).text();
  assert(!homeHtml.includes('{{SITE_ORIGIN}}'), 'Tokenul {{SITE_ORIGIN}} trebuie inlocuit dinamic!');
  assert(homeHtml.includes('application/ld+json'), 'Schema.org JSON-LD trebuie sa fie prezenta pe prima pagina!');
  assert(homeHtml.includes(`${baseUrl}/icons/og-banner.jpg`), 'Imaginea OpenGraph trebuie sa contina domeniul curent!');

  const sitemapXml = await (await fetch(`${baseUrl}/sitemap.xml`)).text();
  assert(sitemapXml.includes(`<loc>${baseUrl}/</loc>`), 'Sitemap-ul trebuie sa includa pagina principala!');
  assert(sitemapXml.includes(`<loc>${baseUrl}/reguli-rentz</loc>`), 'Sitemap-ul trebuie sa includa pagina de reguli!');

  console.log('14. Verificare headere HTTP de securitate (CSP, X-Frame-Options), anti-CSRF Origin si SocketSecurityGuard...');
  const secRes = await fetch(`${baseUrl}/api/health`);
  assert(secRes.headers.get('content-security-policy')?.includes("script-src 'self'"), 'CSP trebuie sa fie activ!');
  assert.strictEqual(secRes.headers.get('x-frame-options'), 'DENY');
  assert.strictEqual(secRes.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(secRes.headers.get('x-powered-by'), null, 'Headerul x-powered-by trebuie ascuns!');

  // Cerere POST cross-origin de pe un site extern malitios trebuie blocata cu 403!
  const csrfRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://evil-attacker-site.example',
    },
    body: JSON.stringify({ identifier: 'test', password: '123' }),
  });
  assert.strictEqual(csrfRes.status, 403, 'POST cross-origin neautorizat trebuie blocat cu 403!');

  // Verificare unitara SocketSecurityGuard (limita IP, anti-flood pachete si limita creare camere)
  const { SocketSecurityGuard } = require('../server/security');
  const guard = new SocketSecurityGuard({
    maxSocketsPerIp: 2,
    eventWindowMs: 5000,
    maxEventsPerWindow: 3,
    disconnectThreshold: 5,
    roomCreateWindowMs: 60000,
    maxRoomCreatesPerWindow: 2,
  });
  assert.strictEqual(guard.tryRegisterConnection('1.2.3.4'), true);
  assert.strictEqual(guard.tryRegisterConnection('1.2.3.4'), true);
  assert.strictEqual(guard.tryRegisterConnection('1.2.3.4'), false, 'A 3-a conexiune peste prag trebuie respinsa!');
  guard.releaseConnection('1.2.3.4');
  assert.strictEqual(guard.tryRegisterConnection('1.2.3.4'), true);

  const evLimiter = guard.createSocketEventLimiter();
  assert.strictEqual(evLimiter().allowed, true);
  assert.strictEqual(evLimiter().allowed, true);
  assert.strictEqual(evLimiter().allowed, true);
  assert.strictEqual(evLimiter().allowed, false, 'Flood-ul peste maxEventsPerWindow trebuie blocat!');
  assert.strictEqual(evLimiter().shouldDisconnect, false);
  assert.strictEqual(evLimiter().shouldDisconnect, true, 'La depasirea disconnectThreshold socketul abuziv este deconectat!');

  assert.strictEqual(guard.canCreateRoom('u1'), true);
  assert.strictEqual(guard.canCreateRoom('u1'), true);
  assert.strictEqual(guard.canCreateRoom('u1'), false, 'Spam-ul la creare camere trebuie limitat!');

  const { ALLOWED_EMOTES } = require('../server/rulesConfig');
  assert(ALLOWED_EMOTES.includes('😂') && ALLOWED_EMOTES.includes('💔'), 'Paleta de emoji-uri trebuie sa contina doar emoji-urile permise!');
  assert(!ALLOWED_EMOTES.some((e) => e.length > 4), 'Nu sunt permise mesaje text in paleta de reactii!');
  assert.strictEqual(guard.canSendEmote('u1'), true);
  assert.strictEqual(guard.canSendEmote('u1'), false, 'Cooldown-ul anti-spam intre emoji-uri trebuie aplicat!');

  // Verificare cooldown invitatii prieteni si protectie rute /api/friends neautentificate
  assert.strictEqual(guard.canInviteFriend('u1', 'u2'), true);
  assert.strictEqual(guard.canInviteFriend('u1', 'u2'), false, 'Cooldown-ul anti-spam pe invitatia aceluiasi prieten trebuie aplicat!');
  assert.strictEqual(guard.canInviteFriend('u1', 'u3'), true, 'Poti invita simultan un alt prieten din lista!');

  const unauthFriendsRes = await fetch(`${baseUrl}/api/friends`);
  assert.strictEqual(unauthFriendsRes.status, 401, 'Ruta /api/friends fara token trebuie sa raspunda cu 401!');

  console.log('15. Verificare Adaugare Boti in Lobby (pornire in 1 sau 2 oameni) + Tactica Smart AI (K♥, 10♣, Rentz)...');
  const {
    chooseBotSubgame,
    chooseBotTrickCard,
    chooseBotRentzCard,
  } = require('../server/botAI');

  // A) Lobby: 1 singur om adauga 2 Boti, da Ready -> meciul porneste direct!
  const rmSolo = new RoomManager();
  rmSolo.createRoom('h1', 'SoloHost', 'sh1');
  const soloCode = rmSolo.getRoomByPlayer('h1').code;
  const addB1 = rmSolo.addBotToLobby('h1');
  const addB2 = rmSolo.addBotToLobby('h1');
  assert.strictEqual(addB1.ok, true);
  assert.strictEqual(addB2.ok, true);
  assert.strictEqual(rmSolo.rooms.get(soloCode).players.length, 3);

  const soloStart = rmSolo.toggleReady('h1');
  assert.strictEqual(soloStart.started, true, 'Cu 2 Boti Ready in lobby, cand Hostul da Ready meciul trebuie sa inceapa imediat!');
  const soloGame = rmSolo.rooms.get(soloCode).game;
  const botPlayerObj = rmSolo.rooms.get(soloCode).players.find((p) => p.isBot);
  assert.strictEqual(
    soloGame.seatMeta[botPlayerObj.id].isBot,
    true,
    'Botii adaugati in Lobby TREBUIE marcati isBot=true in RentzGame inca din prima secunda!'
  );

  // Verificam ca intr-un meci de Rentz cu 2 oameni + 1 Bot din lobby, Botul muta IMEDIAT fara sa astepte expirarea celor 30s!
  TIMERS.BOT_ACTION_DELAY_MS = 20;
  const rmRentzBot = new RoomManager();
  rmRentzBot.createRoom('hu1', 'Om1', 'shu1');
  const rbCode = rmRentzBot.getRoomByPlayer('hu1').code;
  rmRentzBot.joinRoom('hu2', 'Om2', rbCode, 'shu2');
  const addedLobbyBot = rmRentzBot.addBotToLobby('hu1');
  rmRentzBot.toggleReady('hu1');
  rmRentzBot.toggleReady('hu2');
  const rbGame = rmRentzBot.rooms.get(rbCode).game;
  assert.strictEqual(rbGame.seatMeta[addedLobbyBot.botId].isBot, true);

  rbGame.chooseBlindMode('hu1', false);
  // Setam maini fara 5+ capete ca sa intre direct in playing_rentz (3 jucatori -> deschidere cu Q = 12)
  rbGame.hands['hu1'] = [
    { id: 'spades_12', suit: 'spades', value: 12, label: 'Q', symbol: '♠' },
    { id: 'spades_11', suit: 'spades', value: 11, label: 'J', symbol: '♠' },
    { id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' },
    { id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' },
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' },
    { id: 'spades_10', suit: 'spades', value: 10, label: '10', symbol: '♠' },
    { id: 'hearts_10', suit: 'hearts', value: 10, label: '10', symbol: '♥' },
    { id: 'clubs_10', suit: 'clubs', value: 10, label: '10', symbol: '♣' },
  ];
  rbGame.hands['hu2'] = [
    { id: 'hearts_12', suit: 'hearts', value: 12, label: 'Q', symbol: '♥' },
    { id: 'spades_13', suit: 'spades', value: 13, label: 'K', symbol: '♠' },
    { id: 'hearts_13', suit: 'hearts', value: 13, label: 'K', symbol: '♥' },
    { id: 'clubs_13', suit: 'clubs', value: 13, label: 'K', symbol: '♣' },
    { id: 'diamonds_13', suit: 'diamonds', value: 13, label: 'K', symbol: '♦' },
    { id: 'diamonds_10', suit: 'diamonds', value: 10, label: '10', symbol: '♦' },
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_9', suit: 'hearts', value: 9, label: '9', symbol: '♥' },
  ];
  rbGame.hands[addedLobbyBot.botId] = [
    { id: 'clubs_12', suit: 'clubs', value: 12, label: 'Q', symbol: '♣' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
    { id: 'clubs_14', suit: 'clubs', value: 14, label: 'A', symbol: '♣' },
    { id: 'diamonds_14', suit: 'diamonds', value: 14, label: 'A', symbol: '♦' },
    { id: 'spades_9', suit: 'spades', value: 9, label: '9', symbol: '♠' },
    { id: 'clubs_9', suit: 'clubs', value: 9, label: '9', symbol: '♣' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' },
    { id: 'diamonds_9', suit: 'diamonds', value: 9, label: '9', symbol: '♦' }, // 6 capete? stai: punem doar 2 capete!
  ];
  rbGame.hands[addedLobbyBot.botId] = [
    { id: 'clubs_12', suit: 'clubs', value: 12, label: 'Q', symbol: '♣' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
    { id: 'clubs_14', suit: 'clubs', value: 14, label: 'A', symbol: '♣' },
    { id: 'spades_9', suit: 'spades', value: 9, label: '9', symbol: '♠' },
    { id: 'clubs_9', suit: 'clubs', value: 9, label: '9', symbol: '♣' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' }, // 4 capete < 5 in 3p!
    { id: 'diamonds_14', suit: 'diamonds', value: 10, label: '10', symbol: '♦' },
    { id: 'hearts_9b', suit: 'hearts', value: 10, label: '10', symbol: '♥' },
  ];
  rbGame.chooseSubgame('hu1', 'rentz');
  assert.strictEqual(rbGame.phase, 'playing_rentz');
  rbGame.playCard('hu1', 'spades_12'); // randul trece la hu2
  rbGame.playCard('hu2', 'hearts_12'); // randul trece la Botul din lobby!
  assert.strictEqual(rbGame.currentTurnPlayerId, addedLobbyBot.botId);
  assert.strictEqual(rbGame.turnTimer, null, 'Botul NU trebuie sa porneasca timerul uman de 30s!');
  await new Promise((r) => setTimeout(r, 45));
  assert.strictEqual(rbGame.hands[addedLobbyBot.botId].length, 7, 'Botul din lobby trebuia sa puna cartea imediat!');
  assert.strictEqual(rbGame.currentTurnPlayerId, 'hu1', 'Randul trebuia sa revina imediat la hu1!');
  rbGame.destroy();
  TIMERS.BOT_ACTION_DELAY_MS = 280;

  soloGame.destroy();

  // Daca singurul om iese din camera cu Boti, camera se sterge complet fara zombie bots
  rmSolo.leaveRoom('h1');
  assert.strictEqual(rmSolo.rooms.has(soloCode), false, 'Camera doar cu Boti ramasi trebuie stearsa automat!');

  // B) Tactica AI la Popa de Inima Rosie: defosare K♥ pe sicana + aruncare K♥ sub A♥!
  const aiGame = new RentzGame(players);
  aiGame.chooseBlindMode('p1', false);
  aiGame.chooseSubgame('p1', 'king_of_hearts');

  // p2 nu are pica (are K♥, 8♣, 7♦) cand p1 deschide cu 9♠ -> Botul TREBUIE sa scape imediat de K♥!
  aiGame.currentTurnPlayerId = 'p2';
  aiGame.currentTrick = [
    { playerId: 'p1', nickname: 'Ana', card: { id: 'spades_9', suit: 'spades', value: 9, label: '9', symbol: '♠' } },
  ];
  aiGame.hands['p2'] = [
    { id: 'hearts_13', suit: 'hearts', value: 13, label: 'K', symbol: '♥' },
    { id: 'clubs_8', suit: 'clubs', value: 8, label: '8', symbol: '♣' },
    { id: 'diamonds_7', suit: 'diamonds', value: 7, label: '7', symbol: '♦' },
  ];
  assert.strictEqual(chooseBotTrickCard(aiGame, 'p2'), 'hearts_13', 'Pe sicana la K♥, Botul trebuie sa arunce imediat Popa de Inima Rosie!');

  // Cand p1 deschide cu A♥, iar p2 are K♥ si 8♥ -> Botul arunca K♥ direct sub A♥!
  aiGame.currentTrick = [
    { playerId: 'p1', nickname: 'Ana', card: { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' } },
  ];
  aiGame.hands['p2'] = [
    { id: 'hearts_13', suit: 'hearts', value: 13, label: 'K', symbol: '♥' },
    { id: 'hearts_8', suit: 'hearts', value: 8, label: '8', symbol: '♥' },
  ];
  assert.strictEqual(chooseBotTrickCard(aiGame, 'p2'), 'hearts_13', 'Sub A♥ de pe masa, Botul trebuie sa scape de K♥!');

  // C) Tactica AI la Totale Plus: pe sicana NU face niciodata cadou 10♣ adversarului!
  aiGame.currentSubgame = { id: 'totals_plus', name: 'Totale Plus', type: 'positive', mode: 'tricks' };
  aiGame.currentTrick = [
    { playerId: 'p1', nickname: 'Ana', card: { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' } },
  ];
  aiGame.hands['p2'] = [
    { id: 'clubs_10', suit: 'clubs', value: 10, label: '10', symbol: '♣' },
    { id: 'hearts_8', suit: 'hearts', value: 8, label: '8', symbol: '♥' },
  ];
  assert.strictEqual(chooseBotTrickCard(aiGame, 'p2'), 'hearts_8', 'La Totale Plus, Botul NU are voie sa faca cadou 10♣ pe sicana!');

  // D) Tactica AI la alegerea sub-jocului pe mana monstruoasa pozitiva
  aiGame.hands['p2'] = [
    { id: 'clubs_14', suit: 'clubs', value: 14, label: 'A', symbol: '♣' },
    { id: 'clubs_13', suit: 'clubs', value: 13, label: 'K', symbol: '♣' },
    { id: 'clubs_10', suit: 'clubs', value: 10, label: '10', symbol: '♣' },
    { id: 'diamonds_14', suit: 'diamonds', value: 14, label: 'A', symbol: '♦' },
    { id: 'diamonds_13', suit: 'diamonds', value: 13, label: 'K', symbol: '♦' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' },
  ];
  const smartPickedSub = chooseBotSubgame(aiGame, 'p2');
  assert(
    ['totals_plus', 'ten_of_clubs', 'whist'].includes(smartPickedSub),
    `Pe o mana plina de Asi si 10♣ protejat, Botul trebuie sa aleaga un joc pozitiv puternic (a ales ${smartPickedSub})!`
  );

  // E) Tactica AI la sub-jocul Rentz: deschide culoarea unde are coada lunga, NU culoarea unde J este sec!
  aiGame.currentSubgame = { id: 'rentz', name: 'Rentz', type: 'positive', mode: 'rentz' };
  aiGame.phase = 'playing_rentz';
  aiGame.rentzBoard = { spades: null, hearts: null, clubs: null, diamonds: null };
  aiGame.currentTurnPlayerId = 'p2';
  aiGame.hands['p2'] = [
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' }, // J♦ sec (ajuta doar adversarii!)
    { id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' },       // J♣ cu 10♣, 8♣, 7♣ in spate!
    { id: 'clubs_10', suit: 'clubs', value: 10, label: '10', symbol: '♣' },
    { id: 'clubs_8', suit: 'clubs', value: 8, label: '8', symbol: '♣' },
    { id: 'clubs_7', suit: 'clubs', value: 7, label: '7', symbol: '♣' },
  ];
  assert.strictEqual(
    chooseBotRentzCard(aiGame, 'p2'),
    'clubs_11',
    'La Rentz, Botul trebuie sa deschida culoarea unde are carti de deblocat si sa tina J♦ sec ca blocaj!'
  );
  aiGame.destroy();

  console.log('16. Verificare Panou Administrator: acces strict pe cele 2 conturi autorizate + snapshot live...');
  const { isAdminUser } = require('../server/auth');
  assert.strictEqual(
    isAdminUser({ accountUsername: 'contfinal2', email: 'manole.mail99@gmail.com' }),
    true,
    'Contul contfinal2 + manole.mail99@gmail.com trebuie recunoscut ca Admin!'
  );
  assert.strictEqual(
    isAdminUser({ accountUsername: 'alexdga99', email: 'alexandru.manole.contact@gmail.com' }),
    true,
    'Contul alexdga99 + alexandru.manole.contact@gmail.com trebuie recunoscut ca Admin!'
  );
  assert.strictEqual(
    isAdminUser({ accountUsername: 'CONTFINAL2', email: 'MANOLE.MAIL99@GMAIL.COM' }),
    true,
    'Verificarea Admin trebuie sa fie case-insensitive!'
  );
  assert.strictEqual(
    isAdminUser({ accountUsername: 'contfinal2', email: 'altcineva@gmail.com' }),
    false,
    'Username admin cu alt email NU are voie sa primeasca acces Admin!'
  );
  assert.strictEqual(
    isAdminUser({ accountUsername: 'alt_user', email: 'manole.mail99@gmail.com' }),
    false,
    'Email admin cu alt username NU are voie sa primeasca acces Admin!'
  );
  assert.strictEqual(
    isAdminUser({ accountUsername: 'jucator_normal', email: 'jucator@example.com' }),
    false,
    'Un cont obisnuit NU are voie sa fie Admin!'
  );

  const unauthAdminRes = await fetch(`${baseUrl}/api/admin/overview`);
  assert.strictEqual(
    unauthAdminRes.status,
    401,
    'Ruta /api/admin/overview fara token valid trebuie sa raspunda cu 401!'
  );

  const rmSnap = new RoomManager();
  rmSnap.createRoom('adm1', 'HostSnap', 's_adm1', '', null, { isPublic: true });
  rmSnap.addBotToLobby('adm1');
  const snap = rmSnap.getAdminLiveSnapshot();
  assert.strictEqual(snap.totalRooms, 1);
  assert.strictEqual(snap.lobbiesCount, 1);
  assert.strictEqual(snap.publicRoomsCount, 1);
  assert.strictEqual(snap.humansInRooms, 1);
  assert.strictEqual(snap.botsActive, 1);
  assert.strictEqual(snap.rooms[0].players.length, 2);

  console.log('17. Verificare sistem versiuni: V1.0 pe primul commit, +0.1/commit, /api/version si istoric complet...');
  const {
    formatVersionFromIndex,
    getVersionHistory,
    getCurrentVersionInfo,
  } = require('../server/versionHistory');
  assert.strictEqual(formatVersionFromIndex(0), 'V1.0');
  assert.strictEqual(formatVersionFromIndex(1), 'V1.1');
  assert.strictEqual(formatVersionFromIndex(9), 'V1.9');
  assert.strictEqual(formatVersionFromIndex(10), 'V2.0');
  assert.strictEqual(formatVersionFromIndex(35), 'V4.5');

  const verHistory = getVersionHistory();
  assert(verHistory.length >= 35, 'Istoricul trebuie sa contina cel putin cele 35 de commit-uri!');
  assert.strictEqual(verHistory[0].version, 'V1.0');
  assert.strictEqual(verHistory[0].subject, 'Initial Rentz multiplayer game');
  assert.strictEqual(verHistory[0].isInitial, true);
  assert.strictEqual(verHistory[verHistory.length - 1].isLatest, true);
  assert.strictEqual(verHistory[verHistory.length - 1].version, getCurrentVersionInfo().version);

  const verApiRes = await fetch(`${baseUrl}/api/version`);
  assert.strictEqual(verApiRes.status, 200);
  const verApiJson = await verApiRes.json();
  assert.strictEqual(verApiJson.ok, true);
  assert.strictEqual(verApiJson.version, getCurrentVersionInfo().version);

  console.log('18. Verificare mod Doar Totale x2 (totals_blind): 1x Totale Plus + 1x Totale Minus / jucator, AMBELE pe 2x Nevazute...');
  const rmTb = new RoomManager();
  rmTb.createRoom('tb1', 'Ana', 's_tb1', '', null, {
    isPublic: false,
    gamePreset: 'totals_blind',
    allowBlind: false, // Chiar daca clientul trimite false, totals_blind forteaza allowBlind=true si x2 pe ambele runde!
  });
  const tbRoom = rmTb.getRoomByPlayer('tb1');
  assert.strictEqual(tbRoom.settings.gamePreset, 'totals_blind');
  assert.strictEqual(tbRoom.settings.allowBlind, true);

  const tbGame4 = new RentzGame(players, () => {}, () => {}, { gamePreset: 'totals_blind' });
  assert.strictEqual(tbGame4.totalRounds, 8, 'In 4 jucatori, modul totals_blind trebuie sa aiba exact 4 * 2 = 8 runde!');
  tbGame4.destroy();

  const tbGame = new RentzGame(players.slice(0, 3), () => {}, () => {}, {
    gamePreset: 'totals_blind',
  });
  assert.strictEqual(tbGame.totalRounds, 6, 'In 3 jucatori, modul totals_blind trebuie sa aiba exact 3 * 2 = 6 runde!');
  assert.deepStrictEqual(
    tbGame.availableSubgames['p1'].slice().sort(),
    ['totals_minus', 'totals_plus'],
    'Fiecare jucator trebuie sa aiba exact 1x Totale Plus si 1x Totale Minus!'
  );
  // Runda 1: sare direct in choosing_subgame pe 2x cu cartile ascunse!
  assert.strictEqual(tbGame.phase, 'choosing_subgame');
  assert.strictEqual(tbGame.isBlind, true);
  assert.strictEqual(tbGame.scoreMultiplier, 2);
  assert.strictEqual(tbGame.cardsRevealed, false, 'La alegerea primului joc in totals_blind cartile trebuie sa fie ascunse!');

  tbGame.chooseSubgame('p1', 'totals_plus');
  assert.strictEqual(tbGame.phase, 'playing_tricks');
  assert.strictEqual(tbGame.cardsRevealed, true);
  assert.strictEqual(tbGame.scoreMultiplier, 2);
  tbGame.finishRound({ p1: 100, p2: 50, p3: 0 }, 'Test R1', { alreadyAppliedToScores: true });

  // Runda 2 (p2 alege primul sau joc)
  tbGame.startNextRound();
  assert.strictEqual(tbGame.chooserId, 'p2');
  assert.strictEqual(tbGame.isBlind, true);
  assert.strictEqual(tbGame.scoreMultiplier, 2);
  tbGame.chooseSubgame('p2', 'totals_minus');
  tbGame.finishRound({ p1: 0, p2: -100, p3: 0 }, 'Test R2', { alreadyAppliedToScores: true });

  // Runda 3 (p3 alege primul sau joc)
  tbGame.startNextRound();
  assert.strictEqual(tbGame.chooserId, 'p3');
  assert.strictEqual(tbGame.isBlind, true);
  assert.strictEqual(tbGame.scoreMultiplier, 2);
  tbGame.chooseSubgame('p3', 'totals_plus');
  tbGame.finishRound({ p1: 0, p2: 0, p3: 200 }, 'Test R3', { alreadyAppliedToScores: true });

  // Runda 4 (al 2-lea si ultimul joc al lui p1 -> TREBUIE sa porneasca automat tot pe 2x Nevazute, NU pe x1!)
  tbGame.startNextRound();
  assert.strictEqual(tbGame.chooserId, 'p1');
  assert.strictEqual(tbGame.phase, 'playing_tricks');
  assert.strictEqual(tbGame.currentSubgame.id, 'totals_minus');
  assert.strictEqual(tbGame.isBlind, true, 'Al doilea joc (ultimul ramas) in totals_blind TREBUIE sa fie tot Pe Nevazute (isBlind=true)!');
  assert.strictEqual(tbGame.scoreMultiplier, 2, 'Al doilea joc (ultimul ramas) in totals_blind TREBUIE sa aiba multiplicator 2x!');
  tbGame.destroy();

  console.log('19. Verificare mod Doar Rentz (rentz_only): 2x Rentz (+) + 2x Rentz Minus (-) / jucator, clasic +-400/200/100 (x1), reshuffle la capete...');
  const rmRo = new RoomManager();
  rmRo.createRoom('ro1', 'Ana', 's_ro1', '', null, {
    isPublic: true,
    gamePreset: 'rentz_only',
    allowBlind: true, // In rentz_only, allowBlind se forteaza false (doar clasic x1: +-400/200/100)
  });
  const roRoom = rmRo.getRoomByPlayer('ro1');
  assert.strictEqual(roRoom.settings.gamePreset, 'rentz_only');
  assert.strictEqual(roRoom.settings.allowBlind, false);

  const roGame4 = new RentzGame(players, () => {}, () => {}, { gamePreset: 'rentz_only' });
  assert.strictEqual(roGame4.totalRounds, 16, 'In 4 jucatori, Doar Rentz trebuie sa aiba exact 4 * 4 = 16 runde!');
  assert.strictEqual(roGame4.isBlind, false);
  assert.strictEqual(roGame4.scoreMultiplier, 1);
  assert.strictEqual(roGame4.cardsRevealed, true);
  assert.strictEqual(roGame4.phase, 'choosing_subgame', 'In Doar Rentz cu 2x Plus + 2x Minus, runda 1 lasa jucatorul sa aleaga intre Rentz si Rentz Minus!');
  assert.strictEqual(roGame4.availableSubgames['p1'].filter((id) => id === 'rentz').length, 2);
  assert.strictEqual(roGame4.availableSubgames['p1'].filter((id) => id === 'rentz_minus').length, 2);

  // p1 alege Rentz Minus in Runda 1
  assert.strictEqual(roGame4.chooseSubgame('p1', 'rentz_minus').ok, true);
  assert.strictEqual(roGame4.currentSubgame.id, 'rentz_minus');
  assert(
    roGame4.phase === 'playing_rentz' || roGame4.phase === 'checking_rentz_refusal',
    'Dupa alegerea Rentz Minus trebuie sa intre in playing_rentz sau checking_rentz_refusal!'
  );
  assert.strictEqual(roGame4.availableSubgames['p1'].filter((id) => id === 'rentz_minus').length, 1);
  assert.strictEqual(roGame4.availableSubgames['p1'].filter((id) => id === 'rentz').length, 2);

  // Refuz de capete cand p1 mai are AMBELE tipuri (rentz + rentz_minus) -> reintra in choosing_subgame cu rentz_minus pus inapoi (2x)
  roGame4.phase = 'checking_rentz_refusal';
  roGame4.rentzRefusalCandidates = ['p2'];
  roGame4.currentTurnPlayerId = 'p2';
  const refResSwitch = roGame4.decideRentzRefusal('p2', true);
  assert.strictEqual(refResSwitch.ok, true);
  assert.strictEqual(roGame4.isBlind, false);
  assert.strictEqual(roGame4.scoreMultiplier, 1);
  assert.strictEqual(roGame4.phase, 'choosing_subgame', 'Cand alegatorul are si Rentz+ si Rentz-, dupa refuz re-alege!');
  assert.strictEqual(roGame4.availableSubgames['p1'].filter((id) => id === 'rentz_minus').length, 2);

  // Refuz de capete cand p1 mai are DOAR un singur tip ramas (ex. doar rentz) -> ramane direct pe rentz x1!
  roGame4.availableSubgames['p1'] = ['rentz'];
  assert.strictEqual(roGame4.chooseSubgame('p1', 'rentz').ok, true);
  roGame4.phase = 'checking_rentz_refusal';
  roGame4.rentzRefusalCandidates = ['p2'];
  roGame4.currentTurnPlayerId = 'p2';
  const refResSingle = roGame4.decideRentzRefusal('p2', true);
  assert.strictEqual(refResSingle.ok, true);
  assert.strictEqual(roGame4.currentSubgame.id, 'rentz');
  assert(
    roGame4.phase === 'playing_rentz' || roGame4.phase === 'checking_rentz_refusal',
    'Cand alegatorul mai are un singur tip ramas, reshuffle ramane direct pe acel joc!'
  );
  assert.strictEqual(roGame4.availableSubgames['p1'].length, 0);

  // Verificam punctajul clasic 400 / 200 / 100 / 0 la final de runda
  roGame4.finishRound({ p1: 400, p2: 200, p3: 100, p4: 0 }, 'Test Rentz Only R1');
  assert.strictEqual(roGame4.scores['p1'], 400);
  assert.strictEqual(roGame4.scores['p2'], 200);
  assert.strictEqual(roGame4.scores['p3'], 100);
  assert.strictEqual(roGame4.scores['p4'], 0);
  roGame4.destroy();

  const roGame3 = new RentzGame(players.slice(0, 3), () => {}, () => {}, {
    gamePreset: 'rentz_only',
  });
  assert.strictEqual(roGame3.totalRounds, 12, 'In 3 jucatori, Doar Rentz trebuie sa aiba exact 3 * 4 = 12 runde!');
  // Simulam toate cele 12 runde (2x Rentz + 2x Rentz Minus / jucator) pana la game_over
  for (let r = 1; r <= 12; r++) {
    assert.strictEqual(roGame3.roundNumber, r);
    assert.strictEqual(roGame3.scoreMultiplier, 1);
    assert.strictEqual(roGame3.isBlind, false);
    if (roGame3.phase === 'choosing_subgame') {
      const nextChoice = roGame3.availableSubgames[roGame3.chooserId][0];
      assert.strictEqual(roGame3.chooseSubgame(roGame3.chooserId, nextChoice).ok, true);
    }
    assert(roGame3.currentSubgame.id === 'rentz' || roGame3.currentSubgame.id === 'rentz_minus');
    const isNeg = roGame3.currentSubgame.type === 'negative';
    roGame3.finishRound(
      isNeg ? { p1: -400, p2: -200, p3: -100 } : { p1: 400, p2: 200, p3: 100 },
      `Test R${r}`
    );
    if (r < 12) roGame3.startNextRound();
  }
  assert.strictEqual(roGame3.phase, 'game_over');
  assert.strictEqual(roGame3.availableSubgames['p1'].length, 0);
  assert.strictEqual(roGame3.availableSubgames['p2'].length, 0);
  assert.strictEqual(roGame3.availableSubgames['p3'].length, 0);
  assert.strictEqual(roGame3.scores['p1'], 0, '6x +400 si 6x -400 trebuie sa dea exact 0!');
  assert.strictEqual(roGame3.blindEligibleRounds['p1'], 0, 'In Doar Rentz nu exista alegere vazute/nevazute!');
  roGame3.destroy();

  console.log('20. Verificare procent runde Pe Nevazute (exclusiv rundele unde jucatorul are de ales, fara ultima runda automata)...');
  const { computeBlindEligibleForRow, computeBlindRate } = require('../server/stats');
  assert.strictEqual(computeBlindEligibleForRow({ matches: { num_players: 5, total_rounds: 45 } }), 8);
  assert.strictEqual(computeBlindEligibleForRow({ matches: { num_players: 3, total_rounds: 15 } }), 4);
  assert.strictEqual(computeBlindEligibleForRow({ matches: { num_players: 3, total_rounds: 6 } }), 0);
  assert.strictEqual(computeBlindEligibleForRow({ blind_eligible_rounds: 0, matches: { num_players: 4, total_rounds: 36 } }), 0);
  assert.strictEqual(computeBlindRate(8, 8), 100);
  assert.strictEqual(computeBlindRate(12, 12), 100);
  assert.strictEqual(computeBlindRate(23, 24), 96);
  assert.strictEqual(computeBlindRate(0, 0), 0);

  // Simulare meci Scurt (5 jocuri/jucator) in 3 jucatori unde p1 alege MEREU Pe Nevazute (4/4 la alegere + a 5-a automata x1)
  const brGame = new RentzGame(players.slice(0, 3), () => {}, () => {}, { gamePreset: 'short', allowBlind: true });
  for (let r = 1; r <= brGame.totalRounds; r++) {
    const cid = brGame.chooserId;
    if (brGame.phase === 'deciding_blind') {
      // p1 alege mereu Nevazute, p2 alege mereu Vazute, p3 alterneaza
      const pickBlind = cid === 'p1' ? true : cid === 'p2' ? false : r % 2 === 1;
      brGame.chooseBlindMode(cid, pickBlind);
      const nextSub = brGame.availableSubgames[cid][0];
      brGame.chooseSubgame(cid, nextSub);
    }
    brGame.finishRound({ p1: 10, p2: 0, p3: 0 }, `BR R${r}`);
    if (r < brGame.totalRounds) brGame.startNextRound();
  }
  const brSummary = brGame.buildMatchEndSummary();
  const p1Sum = brSummary.players.find((p) => p.userId === 'p1');
  const p2Sum = brSummary.players.find((p) => p.userId === 'p2');
  assert.strictEqual(p1Sum.blindEligibleRounds, 4, 'Ultima runda automata (a 5-a) NU trebuie numarata la runde eligibile!');
  assert.strictEqual(p1Sum.blindRoundsChosen, 4);
  assert.strictEqual(computeBlindRate(p1Sum.blindRoundsChosen, p1Sum.blindEligibleRounds), 100, 'Cand alegi mereu Nevazute trebuie sa ai 100%!');
  assert.strictEqual(p2Sum.blindEligibleRounds, 4);
  assert.strictEqual(p2Sum.blindRoundsChosen, 0);
  assert.strictEqual(computeBlindRate(p2Sum.blindRoundsChosen, p2Sum.blindEligibleRounds), 0);
  brGame.destroy();

  console.log('21. Verificare mod Guest Demo izolat (fara cont, 3 jucatori cu 2 boti, fara join cu cod, curatare instant la disconnect)...');
  const rmGuest = new RoomManager();
  const demoRes = rmGuest.createGuestDemoMatch('guest_demo01', 'sock_guest_demo01');
  assert.strictEqual(demoRes.ok, true, 'Guest Demo trebuie sa porneasca instant!');
  const demoRoom = demoRes.room;
  assert.strictEqual(demoRoom.isGuestDemo, true);
  assert.strictEqual(demoRoom.isPublic, false);
  assert.strictEqual(demoRoom.status, 'in_game');
  assert.strictEqual(demoRoom.settings.gamePreset, 'short');
  assert.strictEqual(demoRoom.settings.allowBlind, true);
  assert.strictEqual(demoRoom.players.length, 3);
  assert.strictEqual(demoRoom.players[0].id, 'guest_demo01');
  assert.strictEqual(demoRoom.players[0].nickname, 'Vizitator');
  assert.strictEqual(Boolean(demoRoom.players[0].isBot), false);
  assert.strictEqual(Boolean(demoRoom.players[1].isBot), true);
  assert.strictEqual(Boolean(demoRoom.players[2].isBot), true);
  assert.strictEqual(demoRoom.game.totalRounds, 15, 'Guest Demo (short, 3 jucatori) trebuie sa aiba 15 runde!');
  assert.strictEqual(demoRoom.game.chooserId, 'guest_demo01', 'Vizitatorul trebuie sa aleaga primul in runda 1!');
  assert.strictEqual(
    rmGuest.getPublicRoomsList().some((r) => r.code === demoRoom.code),
    false,
    'Camera Guest Demo NU trebuie sa apara in lista de camere publice!'
  );
  const joinDemoRes = rmGuest.joinRoom(demoRoom.code, 'real_u1', 'Ion', 'sock_real_u1');
  assert.strictEqual(joinDemoRes.ok, false, 'Niciun alt jucator nu trebuie sa poata intra cu cod in camera Demo!');
  const updDemoRes = rmGuest.updateRoomSettings('guest_demo01', { isPublic: true });
  assert.strictEqual(updDemoRes.ok, false, 'Camera Guest Demo nu poate fi modificata sau facuta publica!');
  const serDemo = rmGuest.serializeRoomForPlayer(demoRoom, 'guest_demo01');
  assert.strictEqual(serDemo.isGuestDemo, true);
  const snapDuringDemo = rmGuest.getAdminLiveSnapshot();
  assert.strictEqual(snapDuringDemo.guestDemosActive, 1);
  assert.strictEqual(snapDuringDemo.rooms[0].isGuestDemo, true);
  const discDemoRes = rmGuest.handleSocketDisconnect('sock_guest_demo01');
  assert.strictEqual(discDemoRes.deleted, true, 'La disconnect, camera Guest Demo trebuie stearsa instant!');
  assert.strictEqual(discDemoRes.wasGuestDemo, true);
  assert.strictEqual(rmGuest.getRoomByPlayer('guest_demo01'), null);
  assert.strictEqual(rmGuest.getAdminLiveSnapshot().guestDemosActive, 0);

  console.log('22. Verificare generator SVG carti clasice personalizate (toate cele 48 de carti + spate R)...');
  const fs = require('fs');
  const path = require('path');
  const cardsSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'cards.js'), 'utf8');
  const prevDocument = global.document;
  global.document = {
    createElement(tag) {
      const classes = new Set();
      const attrs = {};
      return {
        tag,
        dataset: {},
        innerHTML: '',
        _className: '',
        get className() {
          return this._className;
        },
        set className(v) {
          this._className = v;
          classes.clear();
          String(v)
            .split(/\s+/)
            .filter(Boolean)
            .forEach((c) => classes.add(c));
        },
        classList: {
          add(c) {
            classes.add(c);
          },
          contains(c) {
            return classes.has(c);
          },
        },
        setAttribute(k, v) {
          attrs[k] = v;
        },
        getAttribute(k) {
          return attrs[k];
        },
        addEventListener() {},
      };
    },
  };
  try {
    const cardsMod = await import(
      'data:text/javascript;base64,' + Buffer.from(cardsSource, 'utf8').toString('base64')
    );
    const allSuits = ['spades', 'hearts', 'clubs', 'diamonds'];
    let verifiedCount = 0;
    for (const s of allSuits) {
      for (let v = 3; v <= 14; v++) {
        const el = cardsMod.createCardElement(
          {
            id: `${s}_${v}`,
            suit: s,
            value: v,
            label: cardsMod.getRankLabel(v),
            symbol: cardsMod.getSuitSymbol(s),
          },
          { playable: true }
        );
        assert(!el.innerHTML.includes('undefined'), `undefined in ${s}_${v}`);
        assert(!el.innerHTML.includes('NaN'), `NaN in ${s}_${v}`);
        assert(!/\bid=/.test(el.innerHTML), `id SVG duplicabil in ${s}_${v}`);
        const opens = (el.innerHTML.match(/<svg\b/g) || []).length;
        const closes = (el.innerHTML.match(/<\/svg>/g) || []).length;
        assert.strictEqual(opens, closes, `SVG neinchis corect in ${s}_${v}`);
        if (v <= 10) {
          const pipSvg = el.innerHTML.match(/<svg class="card-pip-svg"[\s\S]*?<\/svg>/)[0];
          const pipCount = (pipSvg.match(/<g transform="translate\(/g) || []).length;
          assert.strictEqual(pipCount, v, `Numar incorect de simboluri pip pentru ${s}_${v}: ${pipCount}`);
          assert(el.classList.contains('is-number'));
        } else if (v <= 13) {
          assert(el.classList.contains('is-court'));
        } else {
          assert(el.classList.contains('is-ace'));
        }
        if (s === 'hearts' && v === 13) assert(el.classList.contains('card-signature-kh'));
        if (s === 'clubs' && v === 10) assert(el.classList.contains('card-signature-10c'));
        if (v === 10) assert(el.innerHTML.includes('is-ten'));
        assert(el.getAttribute('aria-label'), `Lipseste aria-label pentru ${s}_${v}`);
        verifiedCount += 1;
      }
    }
    assert.strictEqual(verifiedCount, 48);
    const backEl = cardsMod.createFaceDownCardElement();
    assert(!backEl.innerHTML.includes('undefined') && !backEl.innerHTML.includes('NaN'));
    assert(!/\bid=/.test(backEl.innerHTML), 'Spatele cartii nu trebuie sa foloseasca id-uri SVG duplicate');
    assert.strictEqual(
      (backEl.innerHTML.match(/<svg\b/g) || []).length,
      (backEl.innerHTML.match(/<\/svg>/g) || []).length
    );
    const stylesSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'styles.css'), 'utf8');
    assert(
      /\.playing-card\s*\{[^}]*isolation:\s*isolate/s.test(stylesSrc),
      'CSS .playing-card trebuie sa aiba isolation: isolate ca sa nu se intercaleze colturile pe telefon!'
    );
  } finally {
    if (prevDocument === undefined) {
      delete global.document;
    } else {
      global.document = prevDocument;
    }
  }

  console.log('23. Verificare optiune extra Rentz Minus (-400/-200/-100 x1, -800/-400/-200 x2, capete, Bot AI)...');
  const { decideBotRentzRefusal } = require('../server/botAI');
  const rmRm = new RoomManager();
  // 23a. Implicit (standard full) NU include Rentz Minus
  rmRm.createRoom('rm_std', 'Ana', 's_rm_std', '', null, { isPublic: true, gamePreset: 'full' });
  const stdRoom = rmRm.getRoomByPlayer('rm_std');
  assert.strictEqual(stdRoom.settings.includeRentzMinus, false, 'Standard Meci Complet NU trebuie sa includa Rentz Minus implicit!');

  // 23b. Pe modurile non-full (ex. short), includeRentzMinus este fortat false
  rmRm.createRoom('rm_short', 'Radu', 's_rm_short', '', null, {
    isPublic: false,
    gamePreset: 'short',
    includeRentzMinus: true,
  });
  assert.strictEqual(rmRm.getRoomByPlayer('rm_short').settings.includeRentzMinus, false);

  // 23c. Pe Meci Complet cu includeRentzMinus=true -> 10 jocuri / jucator (40 runde in 4p)
  rmRm.createRoom('rm_ext', 'Vlad', 's_rm_ext', '', null, {
    isPublic: false,
    gamePreset: 'full',
    includeRentzMinus: true,
  });
  const extRoom = rmRm.getRoomByPlayer('rm_ext');
  assert.strictEqual(extRoom.settings.includeRentzMinus, true);

  const rmGame = new RentzGame(players, () => {}, () => {}, {
    gamePreset: 'full',
    includeRentzMinus: true,
    allowBlind: true,
  });
  assert.strictEqual(rmGame.totalRounds, 40, 'In 4 jucatori cu Rentz Minus extra trebuie sa fie 40 de runde!');
  assert.strictEqual(rmGame.subgamesList.length, 10);
  assert(rmGame.availableSubgames['p1'].includes('rentz_minus'));
  assert(rmGame.availableSubgames['p1'].includes('rentz'));

  // Runda 1: p1 alege Rentz Minus PE VAZUTE (x1) -> simulam final cu p2 locul 1, p3 locul 2, p4 locul 3, p1 locul 4
  rmGame.chooseBlindMode('p1', false);
  // Setam maini fara 4+ capete ca sa intre direct in playing_rentz
  rmGame.hands['p1'] = [{ id: 'spades_11', suit: 'spades', value: 11, label: 'J', symbol: '♠' }];
  rmGame.hands['p2'] = [{ id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' }];
  rmGame.hands['p3'] = [{ id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' }];
  rmGame.hands['p4'] = [
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
  ];
  const pickRmRes = rmGame.chooseSubgame('p1', 'rentz_minus');
  assert.strictEqual(pickRmRes.ok, true);
  assert.strictEqual(rmGame.phase, 'playing_rentz');
  assert.strictEqual(rmGame.currentSubgame.id, 'rentz_minus');
  // p1 pune J♠ (termina locul 1 -> -400), p2 pune J♥ (locul 2 -> -200), p3 pune J♣ (locul 3 -> -100), p4 ramane ultimul (0 pct!)
  assert.strictEqual(rmGame.playCard('p1', 'spades_11').ok, true);
  assert.strictEqual(rmGame.playCard('p2', 'hearts_11').ok, true);
  assert.strictEqual(rmGame.playCard('p3', 'clubs_11').ok, true);
  assert.strictEqual(rmGame.phase, 'round_summary');
  assert.strictEqual(rmGame.scores['p1'], -400, 'Locul 1 la Rentz Minus (x1) trebuie sa scada -400 pct!');
  assert.strictEqual(rmGame.scores['p2'], -200, 'Locul 2 la Rentz Minus (x1) trebuie sa scada -200 pct!');
  assert.strictEqual(rmGame.scores['p3'], -100, 'Locul 3 la Rentz Minus (x1) trebuie sa scada -100 pct!');
  assert.strictEqual(rmGame.scores['p4'], 0, 'Ultimul jucator la Rentz Minus trebuie sa primeasca 0 pct!');

  // Runda 2: p2 alege Rentz Minus PE NEVAZUTE (x2) -> -800 / -400 / -200 / 0
  rmGame.startNextRound();
  assert.strictEqual(rmGame.chooserId, 'p2');
  rmGame.chooseBlindMode('p2', true);
  rmGame.hands['p2'] = [{ id: 'spades_11', suit: 'spades', value: 11, label: 'J', symbol: '♠' }];
  rmGame.hands['p3'] = [{ id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' }];
  rmGame.hands['p4'] = [{ id: 'clubs_11', suit: 'clubs', value: 11, label: 'J', symbol: '♣' }];
  rmGame.hands['p1'] = [
    { id: 'diamonds_11', suit: 'diamonds', value: 11, label: 'J', symbol: '♦' },
    { id: 'diamonds_12', suit: 'diamonds', value: 12, label: 'Q', symbol: '♦' },
  ];
  assert.strictEqual(rmGame.chooseSubgame('p2', 'rentz_minus').ok, true);
  assert.strictEqual(rmGame.playCard('p2', 'spades_11').ok, true);
  assert.strictEqual(rmGame.playCard('p3', 'hearts_11').ok, true);
  assert.strictEqual(rmGame.playCard('p4', 'clubs_11').ok, true);
  assert.strictEqual(rmGame.lastRoundSummary.deltas['p2'], -800, 'Locul 1 la Rentz Minus Pe Nevazute (x2) = -800!');
  assert.strictEqual(rmGame.lastRoundSummary.deltas['p3'], -400, 'Locul 2 la Rentz Minus Pe Nevazute (x2) = -400!');
  assert.strictEqual(rmGame.lastRoundSummary.deltas['p4'], -200, 'Locul 3 la Rentz Minus Pe Nevazute (x2) = -200!');
  assert.strictEqual(rmGame.lastRoundSummary.deltas['p1'], 0);

  // Runda 3: p3 alege Rentz Minus Pe Vazute si p4 refuza cu 4 capete -> rentz_minus (NU rentz) revine in availableSubgames[p3]!
  rmGame.startNextRound();
  assert.strictEqual(rmGame.chooserId, 'p3');
  rmGame.availableSubgames['p3'] = ['rentz_minus', 'whist']; // rentz clasic deja jucat
  rmGame.chooseBlindMode('p3', false);
  rmGame.hands['p4'] = [
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_14', suit: 'hearts', value: 14, label: 'A', symbol: '♥' },
    { id: 'clubs_7', suit: 'clubs', value: 7, label: '7', symbol: '♣' },
    { id: 'diamonds_7', suit: 'diamonds', value: 7, label: '7', symbol: '♦' },
    { id: 'spades_8', suit: 'spades', value: 8, label: '8', symbol: '♠' },
    { id: 'hearts_8', suit: 'hearts', value: 8, label: '8', symbol: '♥' },
    { id: 'clubs_8', suit: 'clubs', value: 8, label: '8', symbol: '♣' },
    { id: 'diamonds_8', suit: 'diamonds', value: 8, label: '8', symbol: '♦' },
  ];
  assert.strictEqual(rmGame.chooseSubgame('p3', 'rentz_minus').ok, true);
  assert.strictEqual(rmGame.phase, 'checking_rentz_refusal');
  // Botul cu 4 capete blocate (0 deschideri) NU refuza in Rentz Minus (e o mana buna pt minus!)
  assert.strictEqual(decideBotRentzRefusal(rmGame, 'p4'), false);
  const refRm = rmGame.decideRentzRefusal(rmGame.currentTurnPlayerId, true);
  assert.strictEqual(refRm.ok, true);
  assert.strictEqual(rmGame.phase, 'choosing_subgame');
  assert(rmGame.availableSubgames['p3'].includes('rentz_minus'), 'Dupa refuz Pe Vazute, rentz_minus trebuie pus inapoi in lista alegatorului!');
  assert(!rmGame.availableSubgames['p3'].includes('rentz'), 'Nu trebuie sa introduca gresit rentz clasic cand fusese ales rentz_minus!');

  // Verificam ca in Rentz Minus botul EVITA sa joace Asul cand are alta mutare valida
  rmGame.currentSubgame = { id: 'rentz_minus', name: 'Rentz Minus', type: 'negative', mode: 'rentz' };
  rmGame.phase = 'playing_rentz';
  rmGame.currentTurnPlayerId = 'p1';
  rmGame.rentzBoard = {
    spades: { low: 11, high: 13 }, // A♠ e jucabil
    hearts: null, // J♥ (centerRank=11) e jucabil si nu mai are alte cupe
    clubs: null,
    diamonds: null,
  };
  rmGame.hands['p1'] = [
    { id: 'spades_14', suit: 'spades', value: 14, label: 'A', symbol: '♠' },
    { id: 'hearts_11', suit: 'hearts', value: 11, label: 'J', symbol: '♥' },
    { id: 'clubs_7', suit: 'clubs', value: 7, label: '7', symbol: '♣' },
  ];
  assert.strictEqual(
    chooseBotRentzCard(rmGame, 'p1'),
    'hearts_11',
    'In Rentz Minus, botul trebuie sa evite Asul (care ii da mutare extra) si sa deschida culoarea unde nu mai are carti!'
  );
  rmGame.destroy();

  io.close();
  await new Promise((resolve) => server.close(resolve));

  console.log('TOATE TESTELE AU TRECUT CU SUCCES!');
}

runTests().catch((err) => {
  console.error('Eroare in teste:', err);
  process.exit(1);
});
