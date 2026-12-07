const { createClient } = require('@supabase/supabase-js');
const {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  isAuthConfigured,
  createServiceClient,
  verifyAccessToken,
} = require('./auth');

function createAuthedClient(accessToken) {
  if (!isAuthConfigured() || !accessToken) return null;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function computeBlindEligibleForRow(row) {
  if (typeof row?.blind_eligible_rounds === 'number' && row.blind_eligible_rounds >= 0) {
    return row.blind_eligible_rounds;
  }
  const mMeta = Array.isArray(row?.matches) ? row.matches[0] : row?.matches;
  const ownRounds =
    mMeta && mMeta.num_players > 0 ? Math.round(mMeta.total_rounds / mMeta.num_players) : 9;
  if (ownRounds <= 2) return 0;
  return Math.max(0, ownRounds - 1);
}

function computeBlindRate(chosen, eligible) {
  if (!eligible || eligible <= 0) return 0;
  return Math.min(100, Math.round(((chosen || 0) / eligible) * 100));
}

function isValidUuid(str) {
  return (
    typeof str === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)
  );
}

/**
 * Salvează un meci finalizat în Supabase EXCLUSIV prin cheia privată de server (service_role),
 * astfel încât niciun utilizator să nu poată falsifica meciuri sau scoruri din browser.
 */
async function saveCompletedMatch(room, summary) {
  if (!isAuthConfigured() || !room || !summary) return { ok: false, skipped: true };

  // Meciurile solo de antrenament (1 singur om + boți) nu se înregistrează în Clasamentul Competitiv Global
  const realHumansCount = (summary.players || []).filter((sp) => !sp.wasBot).length;
  if (realHumansCount < 2) {
    return { ok: false, skipped: true, reason: 'solo_bot_practice' };
  }

  const serviceClient = createServiceClient();
  if (!serviceClient) {
    console.warn(
      'Meciul nu a putut fi salvat in clasament deoarece SUPABASE_SERVICE_ROLE_KEY nu este configurata pe server.'
    );
    return { ok: false, skipped: true };
  }

  const playersPayload = summary.players.map((sp) => ({
    user_id: isValidUuid(sp.userId) ? sp.userId : '',
    display_name: sp.displayName,
    place: sp.place,
    final_score: sp.finalScore,
    is_winner: sp.isWinner,
    is_zero_winner: sp.isZeroWinner,
    was_bot: sp.wasBot,
    blind_rounds_chosen: sp.blindRoundsChosen,
    blind_eligible_rounds: sp.blindEligibleRounds ?? 0,
    blind_net_points: sp.blindNetPoints,
    king_of_hearts_taken: sp.kingOfHeartsTaken,
    ten_of_clubs_taken: sp.tenOfClubsTaken,
  }));

  const winnerUuid = isValidUuid(summary.winnerUserId) ? summary.winnerUserId : null;

  const { data, error } = await serviceClient.rpc('record_completed_match', {
    p_room_code: room.code,
    p_num_players: summary.numPlayers,
    p_total_rounds: summary.totalRounds,
    p_winner_user_id: winnerUuid,
    p_winner_name: summary.winnerName,
    p_won_by_zero: summary.wonByZero,
    p_players: playersPayload,
  });

  if (error || !data) {
    console.error('Eroare record_completed_match:', error?.message || error);
    return { ok: false };
  }

  return { ok: true, matchId: data };
}

/**
 * Calculează statisticile complete, evoluția, palmaresul cu prietenii, ultimele 20 de meciuri și clasamentul general.
 */
async function getProfileStats({ accessToken }) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) {
    return verified;
  }

  const client = createAuthedClient(accessToken);
  if (!client) {
    return { ok: false, error: 'Baza de date nu este configurată.' };
  }

  const userId = verified.user.id;

  // 1. Preluăm toate participările utilizatorului (pentru statistici all-time exacte)
  const { data: myRows, error: myErr } = await client
    .from('match_players')
    .select(
      'match_id, place, final_score, is_winner, is_zero_winner, was_bot, blind_rounds_chosen, blind_eligible_rounds, blind_net_points, king_of_hearts_taken, ten_of_clubs_taken, created_at, matches(num_players, total_rounds)'
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (myErr) {
    return { ok: false, error: 'Nu s-au putut încărca statisticile profilului.' };
  }

  const allEntries = myRows || [];
  const totalMatches = allEntries.length;

  let wins = 0;
  let podiums = 0;
  let zeroWins = 0;
  let totalScore = 0;
  let bestScore = null;
  let worstScore = null;
  let blindRoundsChosen = 0;
  let blindEligibleRounds = 0;
  let blindNetPoints = 0;
  let kingOfHeartsTaken = 0;
  let tenOfClubsTaken = 0;

  for (const r of allEntries) {
    if (r.is_winner) wins += 1;
    if (r.place <= 3) podiums += 1;
    if (r.is_zero_winner) zeroWins += 1;
    totalScore += r.final_score;
    if (bestScore === null || r.final_score > bestScore) bestScore = r.final_score;
    if (worstScore === null || r.final_score < worstScore) worstScore = r.final_score;
    blindRoundsChosen += r.blind_rounds_chosen || 0;
    blindEligibleRounds += computeBlindEligibleForRow(r);
    blindNetPoints += r.blind_net_points || 0;
    kingOfHeartsTaken += r.king_of_hearts_taken || 0;
    tenOfClubsTaken += r.ten_of_clubs_taken || 0;
  }
  const blindRate = computeBlindRate(blindRoundsChosen, blindEligibleRounds);

  // Calcul serie de victorii (curentă și maximă) — parcurgem cronologic de la cel mai vechi la cel mai nou
  const chronological = allEntries.slice().reverse();
  let currentWinStreak = 0;
  let bestWinStreak = 0;
  let runningStreak = 0;
  for (const r of chronological) {
    if (r.is_winner) {
      runningStreak += 1;
      if (runningStreak > bestWinStreak) bestWinStreak = runningStreak;
    } else {
      runningStreak = 0;
    }
  }
  currentWinStreak = runningStreak;

  const winRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;
  const avgScore = totalMatches > 0 ? Math.round(totalScore / totalMatches) : 0;

  // Evoluția pe ultimele 20 de meciuri (în ordine cronologică stânga -> dreapta pentru grafic)
  const last20Entries = allEntries.slice(0, 20);
  const evolution = last20Entries
    .slice()
    .reverse()
    .map((r, idx) => ({
      index: idx + 1,
      matchId: r.match_id,
      place: r.place,
      score: r.final_score,
      isWinner: r.is_winner,
      isZeroWinner: r.is_zero_winner,
      createdAt: r.created_at,
    }));

  // 2. Detaliile complete ale ultimelor 20 de meciuri (cine a jucat, cât a făcut fiecare)
  let recentMatches = [];
  const recentMatchIds = last20Entries.map((r) => r.match_id);

  if (recentMatchIds.length > 0) {
    const [{ data: matchHeaders }, { data: participants }] = await Promise.all([
      client
        .from('matches')
        .select('id, room_code, num_players, total_rounds, winner_name, won_by_zero, created_at')
        .in('id', recentMatchIds)
        .order('created_at', { ascending: false }),
      client
        .from('match_players')
        .select(
          'match_id, user_id, display_name, place, final_score, is_winner, is_zero_winner, was_bot, blind_rounds_chosen'
        )
        .in('match_id', recentMatchIds)
        .order('place', { ascending: true }),
    ]);

    const playersByMatch = {};
    for (const p of participants || []) {
      if (!playersByMatch[p.match_id]) playersByMatch[p.match_id] = [];
      playersByMatch[p.match_id].push({
        userId: p.user_id,
        displayName: p.display_name,
        place: p.place,
        finalScore: p.final_score,
        isWinner: p.is_winner,
        isZeroWinner: p.is_zero_winner,
        wasBot: p.was_bot,
        blindRoundsChosen: p.blind_rounds_chosen || 0,
        isMe: p.user_id === userId,
      });
    }

    recentMatches = (matchHeaders || []).map((m) => {
      const mPlayers = playersByMatch[m.id] || [];
      const meInMatch = mPlayers.find((pl) => pl.isMe) || null;
      return {
        id: m.id,
        roomCode: m.room_code,
        numPlayers: m.num_players,
        totalRounds: m.total_rounds,
        winnerName: m.winner_name,
        wonByZero: m.won_by_zero,
        createdAt: m.created_at,
        myPlace: meInMatch?.place || null,
        myScore: meInMatch?.finalScore ?? 0,
        myIsWinner: Boolean(meInMatch?.isWinner),
        myIsZeroWinner: Boolean(meInMatch?.isZeroWinner),
        players: mPlayers,
      };
    });
  }

  // 3. Palmares direct cu prietenii (din ultimele meciuri comune) + Clasament General (Leaderboard)
  const [{ data: allMpRows }, { data: allProfiles }] = await Promise.all([
    client
      .from('match_players')
      .select('match_id, user_id, display_name, place, final_score, is_winner, is_zero_winner')
      .not('user_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000),
    client.from('profiles').select('id, display_name, avatar_url'),
  ]);

  const latestNameById = {};
  const avatarById = {};
  for (const prof of allProfiles || []) {
    if (prof.display_name) latestNameById[prof.id] = prof.display_name;
    if (prof.avatar_url) avatarById[prof.id] = prof.avatar_url;
  }

  for (const m of recentMatches) {
    for (const pl of m.players) {
      pl.avatarUrl = pl.userId ? avatarById[pl.userId] || null : null;
    }
  }

  // Agregăm Clasamentul General între conturi
  const lbMap = new Map();
  for (const row of allMpRows || []) {
    if (!row.user_id) continue;
    let acc = lbMap.get(row.user_id);
    if (!acc) {
      acc = {
        userId: row.user_id,
        displayName: latestNameById[row.user_id] || row.display_name,
        avatarUrl: avatarById[row.user_id] || null,
        matches: 0,
        wins: 0,
        zeroWins: 0,
        totalScore: 0,
        bestScore: row.final_score,
      };
      lbMap.set(row.user_id, acc);
    }
    acc.matches += 1;
    if (row.is_winner) acc.wins += 1;
    if (row.is_zero_winner) acc.zeroWins += 1;
    acc.totalScore += row.final_score;
    if (row.final_score > acc.bestScore) acc.bestScore = row.final_score;
  }

  const leaderboard = Array.from(lbMap.values())
    .map((item) => ({
      ...item,
      winRate: item.matches > 0 ? Math.round((item.wins / item.matches) * 100) : 0,
      isMe: item.userId === userId,
    }))
    .sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.totalScore - a.totalScore;
    })
    .slice(0, 20);

  // Agregăm rivalitățile directe din meciurile comune ale utilizatorului
  const myMatchSet = new Set(allEntries.map((e) => e.match_id));
  const myPlaceByMatch = new Map(allEntries.map((e) => [e.match_id, e.place]));
  const rivalsMap = new Map();

  for (const row of allMpRows || []) {
    if (!row.user_id || row.user_id === userId || !myMatchSet.has(row.match_id)) continue;
    let r = rivalsMap.get(row.user_id);
    if (!r) {
      r = {
        userId: row.user_id,
        displayName: latestNameById[row.user_id] || row.display_name,
        sharedMatches: 0,
        finishedAhead: 0,
        finishedBehind: 0,
      };
      rivalsMap.set(row.user_id, r);
    }
    r.sharedMatches += 1;
    const myPl = myPlaceByMatch.get(row.match_id);
    if (typeof myPl === 'number') {
      if (myPl < row.place) r.finishedAhead += 1;
      else if (myPl > row.place) r.finishedBehind += 1;
    }
  }

  const headToHead = Array.from(rivalsMap.values())
    .sort((a, b) => b.sharedMatches - a.sharedMatches)
    .slice(0, 6);

  return {
    ok: true,
    user: verified.user,
    overview: {
      totalMatches,
      wins,
      winRate,
      podiums,
      zeroWins,
      totalScore,
      avgScore,
      bestScore: bestScore ?? 0,
      worstScore: worstScore ?? 0,
      currentWinStreak,
      bestWinStreak,
      blindRoundsChosen,
      blindEligibleRounds,
      blindRate,
      blindNetPoints,
      kingOfHeartsTaken,
      tenOfClubsTaken,
    },
    evolution,
    recentMatches,
    headToHead,
    leaderboard,
  };
}

/**
 * Returnează profilul public și statisticile unui alt jucător (ex. un prieten),
 * inclusiv palmaresul direct (Head-to-Head) față de utilizatorul curent și starea prieteniei.
 */
async function getPublicPlayerProfile({
  accessToken,
  targetUserId,
  getUserPresence = () => ({ online: false, activity: 'offline', activityLabel: 'Offline' }),
}) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) return verified;

  if (!isValidUuid(targetUserId)) {
    return { ok: false, error: 'Profil de jucător invalid.' };
  }

  const client = createAuthedClient(accessToken);
  if (!client) return { ok: false, error: 'Baza de date nu este configurată.' };

  const viewerId = verified.user.id;

  const { data: targetProf, error: profErr } = await client
    .from('profiles')
    .select('id, display_name, avatar_url, created_at')
    .eq('id', targetUserId)
    .maybeSingle();

  if (profErr || !targetProf || !targetProf.display_name) {
    return { ok: false, error: 'Profilul jucătorului nu a fost găsit.' };
  }

  let relation = 'self';
  let friendshipId = null;
  if (targetUserId !== viewerId) {
    const low = viewerId < targetUserId ? viewerId : targetUserId;
    const high = viewerId < targetUserId ? targetUserId : viewerId;
    const { data: relRow } = await client
      .from('friendships')
      .select('id, requester_id, addressee_id, status')
      .eq('pair_low', low)
      .eq('pair_high', high)
      .maybeSingle();

    if (!relRow) {
      relation = 'none';
    } else if (relRow.status === 'accepted') {
      relation = 'friends';
      friendshipId = relRow.id;
    } else {
      relation = relRow.addressee_id === viewerId ? 'incoming' : 'outgoing';
      friendshipId = relRow.id;
    }
  }

  const [{ data: targetRows }, { data: viewerRows }] = await Promise.all([
    client
      .from('match_players')
      .select(
        'match_id, place, final_score, is_winner, is_zero_winner, blind_rounds_chosen, blind_eligible_rounds, blind_net_points, king_of_hearts_taken, ten_of_clubs_taken, created_at, matches(num_players, total_rounds)'
      )
      .eq('user_id', targetUserId)
      .order('created_at', { ascending: false }),
    targetUserId !== viewerId
      ? client
          .from('match_players')
          .select('match_id, place')
          .eq('user_id', viewerId)
      : Promise.resolve({ data: [] }),
  ]);

  const entries = targetRows || [];
  const totalMatches = entries.length;
  let wins = 0;
  let podiums = 0;
  let zeroWins = 0;
  let totalScore = 0;
  let bestScore = null;
  let blindRoundsChosen = 0;
  let blindEligibleRounds = 0;
  let kingOfHeartsTaken = 0;
  let tenOfClubsTaken = 0;

  for (const r of entries) {
    if (r.is_winner) wins += 1;
    if (r.place <= 3) podiums += 1;
    if (r.is_zero_winner) zeroWins += 1;
    totalScore += r.final_score;
    if (bestScore === null || r.final_score > bestScore) bestScore = r.final_score;
    blindRoundsChosen += r.blind_rounds_chosen || 0;
    blindEligibleRounds += computeBlindEligibleForRow(r);
    kingOfHeartsTaken += r.king_of_hearts_taken || 0;
    tenOfClubsTaken += r.ten_of_clubs_taken || 0;
  }
  const blindRate = computeBlindRate(blindRoundsChosen, blindEligibleRounds);

  const chrono = entries.slice().reverse();
  let bestWinStreak = 0;
  let run = 0;
  for (const r of chrono) {
    if (r.is_winner) {
      run += 1;
      if (run > bestWinStreak) bestWinStreak = run;
    } else {
      run = 0;
    }
  }

  const winRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;
  const avgScore = totalMatches > 0 ? Math.round(totalScore / totalMatches) : 0;

  const evolution = entries
    .slice(0, 20)
    .reverse()
    .map((r, idx) => ({
      index: idx + 1,
      matchId: r.match_id,
      place: r.place,
      score: r.final_score,
      isWinner: r.is_winner,
      isZeroWinner: r.is_zero_winner,
      createdAt: r.created_at,
    }));

  // Palmares direct (Viewer vs Target)
  let vsMe = null;
  if (targetUserId !== viewerId) {
    const viewerPlaceMap = new Map((viewerRows || []).map((vr) => [vr.match_id, vr.place]));
    let sharedMatches = 0;
    let myWinsVsTarget = 0;
    let targetWinsVsMe = 0;
    for (const r of entries) {
      if (!viewerPlaceMap.has(r.match_id)) continue;
      sharedMatches += 1;
      const myPl = viewerPlaceMap.get(r.match_id);
      if (myPl < r.place) myWinsVsTarget += 1;
      else if (r.place < myPl) targetWinsVsMe += 1;
    }
    vsMe = { sharedMatches, myWinsVsTarget, targetWinsVsMe };
  }

  // Ultimele 10 meciuri ale jucătorului
  let recentMatches = [];
  const last10Ids = entries.slice(0, 10).map((r) => r.match_id);
  if (last10Ids.length > 0) {
    const [{ data: matchHeaders }, { data: participants }, { data: allProfs }] = await Promise.all([
      client
        .from('matches')
        .select('id, num_players, total_rounds, winner_name, won_by_zero, created_at')
        .in('id', last10Ids)
        .order('created_at', { ascending: false }),
      client
        .from('match_players')
        .select('match_id, user_id, display_name, place, final_score, is_winner, is_zero_winner')
        .in('match_id', last10Ids)
        .order('place', { ascending: true }),
      client.from('profiles').select('id, avatar_url'),
    ]);

    const avMap = {};
    for (const ap of allProfs || []) {
      if (ap.avatar_url) avMap[ap.id] = ap.avatar_url;
    }

    const byMatch = {};
    for (const p of participants || []) {
      if (!byMatch[p.match_id]) byMatch[p.match_id] = [];
      byMatch[p.match_id].push({
        userId: p.user_id,
        displayName: p.display_name,
        avatarUrl: p.user_id ? avMap[p.user_id] || null : null,
        place: p.place,
        finalScore: p.final_score,
        isWinner: p.is_winner,
        isZeroWinner: p.is_zero_winner,
        isTarget: p.user_id === targetUserId,
      });
    }

    recentMatches = (matchHeaders || []).map((m) => {
      const mPlayers = byMatch[m.id] || [];
      const tEntry = mPlayers.find((pl) => pl.isTarget) || null;
      return {
        id: m.id,
        numPlayers: m.num_players,
        totalRounds: m.total_rounds,
        winnerName: m.winner_name,
        wonByZero: m.won_by_zero,
        createdAt: m.created_at,
        targetPlace: tEntry?.place || null,
        targetScore: tEntry?.finalScore ?? 0,
        targetIsWinner: Boolean(tEntry?.isWinner),
        players: mPlayers,
      };
    });
  }

  const pres = getUserPresence(targetUserId) || {
    online: false,
    activity: 'offline',
    activityLabel: 'Offline',
  };

  return {
    ok: true,
    player: {
      userId: targetProf.id,
      displayName: targetProf.display_name,
      avatarUrl: targetProf.avatar_url || null,
      createdAt: targetProf.created_at,
      online: Boolean(pres.online),
      activity: pres.activity || 'offline',
      activityLabel: pres.activityLabel || 'Offline',
      relation,
      friendshipId,
    },
    overview: {
      totalMatches,
      wins,
      winRate,
      podiums,
      zeroWins,
      totalScore,
      avgScore,
      bestScore: bestScore ?? 0,
      bestWinStreak,
      blindRoundsChosen,
      blindEligibleRounds,
      blindRate,
      kingOfHeartsTaken,
      tenOfClubsTaken,
    },
    vsMe,
    evolution,
    recentMatches,
  };
}

module.exports = {
  saveCompletedMatch,
  getProfileStats,
  getPublicPlayerProfile,
  computeBlindEligibleForRow,
  computeBlindRate,
};
