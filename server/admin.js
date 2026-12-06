const { createClient } = require('@supabase/supabase-js');
const {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  isAuthConfigured,
  isAdminUser,
  createServiceClient,
  verifyAccessToken,
} = require('./auth');
const { getVersionHistory, getCurrentVersionInfo } = require('./versionHistory');

const PRESENCE_TOUCH_COOLDOWN_MS = 5 * 60 * 1000; // max 1 update DB / 5 minute per utilizator
const lastPresenceTouchByUser = new Map();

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

/**
 * Înregistrează asincron în baza de date faptul că utilizatorul verificat a intrat online azi
 * (pentru statisticile de Admin: DAU / WAU / MAU, graficul pe 14 zile și ultima activitate).
 */
async function touchUserPresenceServer(userId) {
  if (!userId || !isAuthConfigured()) return;
  const now = Date.now();
  const prev = lastPresenceTouchByUser.get(userId) || 0;
  if (now - prev < PRESENCE_TOUCH_COOLDOWN_MS) return;
  lastPresenceTouchByUser.set(userId, now);

  if (lastPresenceTouchByUser.size > 2000) {
    for (const [uid, ts] of lastPresenceTouchByUser.entries()) {
      if (now - ts > PRESENCE_TOUCH_COOLDOWN_MS * 2) {
        lastPresenceTouchByUser.delete(uid);
      }
    }
  }

  const serviceClient = createServiceClient();
  if (!serviceClient) return;

  try {
    await serviceClient.rpc('record_user_presence', { p_user_id: userId });
  } catch (_err) {
    // Ignorăm erorile tranzitorii de rețea fără a afecta sesiunea jucătorului
  }
}

/**
 * Returnează toate statisticile panoului de Administrator, verificând strict atât token-ul JWT,
 * cât și perechea (username + email) a conturilor autorizate de administrator.
 */
async function getAdminOverview({ accessToken, getLiveServerStats }) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) {
    return {
      ok: false,
      status: 401,
      error: verified.error || 'Sesiune neautentificată.',
    };
  }

  if (!isAdminUser(verified.user)) {
    return {
      ok: false,
      status: 403,
      error: 'Acces interzis. Acest panou este disponibil exclusiv administratorilor.',
    };
  }

  const live =
    typeof getLiveServerStats === 'function'
      ? getLiveServerStats()
      : {
          onlineNow: 0,
          peakOnlineSinceBoot: 0,
          serverStartedAt: Date.now(),
          uptimeSeconds: 0,
          onlinePlayers: [],
          roomSnapshot: {
            totalRooms: 0,
            lobbiesCount: 0,
            inGameCount: 0,
            publicRoomsCount: 0,
            privateRoomsCount: 0,
            humansInRooms: 0,
            humansInGame: 0,
            botsActive: 0,
            rooms: [],
          },
        };

  let dbStats = null;
  const serviceClient = createServiceClient();

  if (serviceClient) {
    const { data, error } = await serviceClient.rpc('get_admin_dashboard_stats');
    if (error || !data) {
      return {
        ok: false,
        status: 500,
        error: `Eroare la citirea statisticilor din baza de date: ${error?.message || 'necunoscută'}`,
      };
    }
    dbStats = data;
  } else {
    // Fallback read-only dacă SUPABASE_SERVICE_ROLE_KEY nu este setată în mediul local de dezvoltare
    const authedClient = createAuthedClient(accessToken);
    if (!authedClient) {
      return { ok: false, status: 500, error: 'Baza de date nu este configurată.' };
    }
    const [{ data: profiles }, { data: matches }, { data: matchPlayers }] = await Promise.all([
      authedClient
        .from('profiles')
        .select('id, username, display_name, avatar_url, created_at, last_seen_at')
        .order('created_at', { ascending: false })
        .limit(250),
      authedClient
        .from('matches')
        .select('id, room_code, num_players, total_rounds, winner_name, won_by_zero, created_at')
        .order('created_at', { ascending: false })
        .limit(100),
      authedClient
        .from('match_players')
        .select(
          'match_id, user_id, display_name, place, final_score, is_winner, is_zero_winner, was_bot, blind_rounds_chosen'
        )
        .limit(1000),
    ]);

    const profList = profiles || [];
    const matchList = matches || [];
    const mpList = matchPlayers || [];
    const sizes = {};
    let totalRoundsPlayed = 0;
    let zeroExactWins = 0;
    for (const m of matchList) {
      sizes[String(m.num_players)] = (sizes[String(m.num_players)] || 0) + 1;
      totalRoundsPlayed += m.total_rounds || 0;
      if (m.won_by_zero) zeroExactWins += 1;
    }

    dbStats = {
      kpis: {
        totalAccounts: profList.length,
        completedProfiles: profList.filter((p) => Boolean(p.display_name)).length,
        newAccountsToday: 0,
        newAccounts7d: 0,
        newAccounts30d: profList.length,
        activeToday: live.onlineNow,
        active7d: profList.length,
        active30d: profList.length,
        playersWithMatches: new Set(mpList.map((r) => r.user_id).filter(Boolean)).size,
        totalMatches: matchList.length,
        matchesToday: 0,
        matches7d: matchList.length,
        matches30d: matchList.length,
        totalRoundsPlayed,
        zeroExactWins,
        matchesWithBots: new Set(mpList.filter((r) => r.was_bot).map((r) => r.match_id)).size,
        totalBlindRounds: mpList.reduce((s, r) => s + (r.blind_rounds_chosen || 0), 0),
        acceptedFriendships: 0,
        pendingFriendships: 0,
      },
      matchesBySize: sizes,
      dailySeries: [],
      users: profList.map((p) => ({
        id: p.id,
        username: p.username,
        displayName: p.display_name,
        email: '— (necesită SUPABASE_SERVICE_ROLE_KEY)',
        avatarUrl: p.avatar_url || null,
        emailConfirmed: true,
        createdAt: p.created_at,
        lastSeenAt: p.last_seen_at || p.created_at,
        activeDays: 1,
        matchesPlayed: mpList.filter((r) => r.user_id === p.id).length,
        wins: mpList.filter((r) => r.user_id === p.id && r.is_winner).length,
        totalScore: mpList
          .filter((r) => r.user_id === p.id)
          .reduce((s, r) => s + (r.final_score || 0), 0),
      })),
      recentMatches: matchList.slice(0, 30).map((m) => ({
        id: m.id,
        roomCode: m.room_code,
        numPlayers: m.num_players,
        totalRounds: m.total_rounds,
        winnerName: m.winner_name,
        wonByZero: m.won_by_zero,
        createdAt: m.created_at,
        players: mpList
          .filter((r) => r.match_id === m.id)
          .sort((a, b) => a.place - b.place)
          .map((r) => ({
            userId: r.user_id,
            displayName: r.display_name,
            place: r.place,
            finalScore: r.final_score,
            isWinner: r.is_winner,
            isZeroWinner: r.is_zero_winner,
            wasBot: r.was_bot,
            blindRoundsChosen: r.blind_rounds_chosen,
          })),
      })),
    };
  }

  // Îmbogățim utilizatorii din DB cu starea live în timp real de pe server
  const onlineById = new Map((live.onlinePlayers || []).map((op) => [op.userId, op]));
  const enrichedUsers = (dbStats.users || []).map((u) => {
    const liveEntry = onlineById.get(u.id) || null;
    return {
      ...u,
      isAdmin: isAdminUser({ email: u.email, username: u.username }),
      online: Boolean(liveEntry),
      activity: liveEntry?.activity || 'offline',
      activityLabel: liveEntry?.activityLabel || 'Offline',
      roomCode: liveEntry?.roomCode || null,
      lastSeenAt: liveEntry ? new Date().toISOString() : u.lastSeenAt,
    };
  });

  // Ne asigurăm că activeToday reflectă în timp real inclusiv utilizatorii conectați chiar acum
  const kpis = { ...(dbStats.kpis || {}) };
  if (live.onlineNow > (kpis.activeToday || 0)) {
    kpis.activeToday = live.onlineNow;
  }
  if (kpis.activeToday > (kpis.active7d || 0)) {
    kpis.active7d = kpis.activeToday;
  }
  if (kpis.active7d > (kpis.active30d || 0)) {
    kpis.active30d = kpis.active7d;
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    currentVersion: getCurrentVersionInfo(),
    versionHistory: getVersionHistory(),
    live,
    kpis,
    matchesBySize: dbStats.matchesBySize || {},
    dailySeries: dbStats.dailySeries || [],
    users: enrichedUsers,
    recentMatches: dbStats.recentMatches || [],
  };
}

module.exports = {
  touchUserPresenceServer,
  getAdminOverview,
};
