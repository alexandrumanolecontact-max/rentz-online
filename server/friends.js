const { createClient } = require('@supabase/supabase-js');
const {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  isAuthConfigured,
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

function isValidUuid(str) {
  return (
    typeof str === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)
  );
}

function defaultPresence() {
  return { online: false, activity: 'offline', activityLabel: 'Offline' };
}

async function getFriendsOverview({ accessToken, getUserPresence = defaultPresence }) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) return verified;

  const client = createAuthedClient(accessToken);
  if (!client) return { ok: false, error: 'Baza de date nu este configurată.' };

  const myId = verified.user.id;

  const { data: rows, error } = await client
    .from('friendships')
    .select('id, requester_id, addressee_id, status, created_at')
    .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`)
    .order('created_at', { ascending: false });

  if (error) {
    return { ok: false, error: 'Nu s-a putut încărca lista de prieteni.' };
  }

  const allRows = rows || [];
  const otherIds = Array.from(
    new Set(
      allRows.map((r) => (r.requester_id === myId ? r.addressee_id : r.requester_id))
    )
  );

  const profileMap = new Map();
  if (otherIds.length > 0) {
    const { data: profiles } = await client
      .from('profiles')
      .select('id, display_name, avatar_url, created_at')
      .in('id', otherIds);

    for (const p of profiles || []) {
      profileMap.set(p.id, p);
    }
  }

  const friends = [];
  const incomingRequests = [];
  const outgoingRequests = [];

  for (const r of allRows) {
    const otherId = r.requester_id === myId ? r.addressee_id : r.requester_id;
    const prof = profileMap.get(otherId);
    if (!prof || !prof.display_name) continue;

    const pres = getUserPresence(otherId) || defaultPresence();
    const item = {
      friendshipId: r.id,
      userId: otherId,
      displayName: prof.display_name,
      avatarUrl: prof.avatar_url || null,
      online: Boolean(pres.online),
      activity: pres.activity || 'offline',
      activityLabel: pres.activityLabel || (pres.online ? 'Online' : 'Offline'),
      createdAt: r.created_at,
    };

    if (r.status === 'accepted') {
      friends.push(item);
    } else if (r.addressee_id === myId) {
      incomingRequests.push(item);
    } else {
      outgoingRequests.push(item);
    }
  }

  friends.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    return a.displayName.localeCompare(b.displayName, 'ro');
  });

  return {
    ok: true,
    friends,
    incomingRequests,
    outgoingRequests,
  };
}

async function searchUsersForFriendship({
  accessToken,
  query,
  getUserPresence = defaultPresence,
}) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) return verified;

  const cleanQuery = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (cleanQuery.length < 2) {
    return { ok: true, results: [] };
  }
  // Permitem doar caractere sigure în căutarea ILIKE
  const safeTerm = cleanQuery.replace(/[%_\\]/g, '');
  if (safeTerm.length < 2) {
    return { ok: true, results: [] };
  }

  const client = createAuthedClient(accessToken);
  if (!client) return { ok: false, error: 'Baza de date nu este configurată.' };

  const myId = verified.user.id;

  const [{ data: profiles, error: profErr }, { data: relations }] = await Promise.all([
    client
      .from('profiles')
      .select('id, display_name, avatar_url')
      .neq('id', myId)
      .not('display_name', 'is', null)
      .ilike('display_name_lower', `%${safeTerm}%`)
      .limit(12),
    client
      .from('friendships')
      .select('id, requester_id, addressee_id, status')
      .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`),
  ]);

  if (profErr) {
    return { ok: false, error: 'Eroare la căutarea jucătorilor.' };
  }

  const relByUserId = new Map();
  for (const r of relations || []) {
    const otherId = r.requester_id === myId ? r.addressee_id : r.requester_id;
    let relStatus = 'friends';
    if (r.status === 'pending') {
      relStatus = r.addressee_id === myId ? 'incoming' : 'outgoing';
    }
    relByUserId.set(otherId, { friendshipId: r.id, relation: relStatus });
  }

  const results = (profiles || []).map((p) => {
    const rel = relByUserId.get(p.id) || { friendshipId: null, relation: 'none' };
    const pres = getUserPresence(p.id) || defaultPresence();
    return {
      userId: p.id,
      displayName: p.display_name,
      avatarUrl: p.avatar_url || null,
      online: Boolean(pres.online),
      activityLabel: pres.activityLabel || (pres.online ? 'Online' : 'Offline'),
      relation: rel.relation,
      friendshipId: rel.friendshipId,
    };
  });

  return { ok: true, results };
}

async function sendFriendRequest({ accessToken, targetUserId }) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) return verified;

  if (!isValidUuid(targetUserId)) {
    return { ok: false, error: 'Jucător invalid.' };
  }

  const myId = verified.user.id;
  if (targetUserId === myId) {
    return { ok: false, error: 'Nu te poți adăuga pe tine însuți.' };
  }

  const client = createAuthedClient(accessToken);
  if (!client) return { ok: false, error: 'Baza de date nu este configurată.' };

  const { data: targetProf } = await client
    .from('profiles')
    .select('id, display_name, avatar_url')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!targetProf || !targetProf.display_name) {
    return { ok: false, error: 'Jucătorul căutat nu a fost găsit.' };
  }

  const low = myId < targetUserId ? myId : targetUserId;
  const high = myId < targetUserId ? targetUserId : myId;

  const { data: existing } = await client
    .from('friendships')
    .select('id, requester_id, addressee_id, status')
    .eq('pair_low', low)
    .eq('pair_high', high)
    .maybeSingle();

  if (existing) {
    if (existing.status === 'accepted') {
      return { ok: false, error: `Ești deja prieten cu ${targetProf.display_name}!` };
    }
    if (existing.requester_id === myId) {
      return { ok: false, error: 'Ai trimis deja o cerere de prietenie acestui jucător.' };
    }
    // Celălalt ne trimisese deja o cerere -> o acceptăm automat!
    const { error: updErr } = await client
      .from('friendships')
      .update({ status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', existing.id);

    if (updErr) {
      return { ok: false, error: 'Nu s-a putut accepta cererea existentă.' };
    }
    return {
      ok: true,
      autoAccepted: true,
      targetUserId,
      targetName: targetProf.display_name,
      sender: {
        userId: myId,
        displayName: verified.user.displayName,
        avatarUrl: verified.user.avatarUrl || null,
      },
    };
  }

  const { data: inserted, error: insErr } = await client
    .from('friendships')
    .insert({
      requester_id: myId,
      addressee_id: targetUserId,
      status: 'pending',
    })
    .select('id')
    .single();

  if (insErr || !inserted) {
    return { ok: false, error: 'Nu s-a putut trimite cererea de prietenie.' };
  }

  return {
    ok: true,
    autoAccepted: false,
    friendshipId: inserted.id,
    targetUserId,
    targetName: targetProf.display_name,
    sender: {
      userId: myId,
      displayName: verified.user.displayName,
      avatarUrl: verified.user.avatarUrl || null,
    },
  };
}

async function respondToFriendRequest({ accessToken, friendshipId, accept }) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) return verified;

  const idNum = Number(friendshipId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return { ok: false, error: 'Cerere invalidă.' };
  }

  const client = createAuthedClient(accessToken);
  if (!client) return { ok: false, error: 'Baza de date nu este configurată.' };

  const myId = verified.user.id;
  const { data: row } = await client
    .from('friendships')
    .select('id, requester_id, addressee_id, status')
    .eq('id', idNum)
    .maybeSingle();

  if (!row || row.status !== 'pending' || row.addressee_id !== myId) {
    return { ok: false, error: 'Cererea de prietenie nu mai este disponibilă.' };
  }

  if (accept) {
    const { error: updErr } = await client
      .from('friendships')
      .update({ status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', idNum);
    if (updErr) {
      return { ok: false, error: 'Nu s-a putut accepta cererea.' };
    }
    return {
      ok: true,
      accepted: true,
      otherUserId: row.requester_id,
      responder: {
        userId: myId,
        displayName: verified.user.displayName,
        avatarUrl: verified.user.avatarUrl || null,
      },
    };
  }

  const { error: delErr } = await client.from('friendships').delete().eq('id', idNum);
  if (delErr) {
    return { ok: false, error: 'Nu s-a putut respinge cererea.' };
  }
  return {
    ok: true,
    accepted: false,
    otherUserId: row.requester_id,
  };
}

async function removeFriend({ accessToken, friendshipId }) {
  const verified = await verifyAccessToken(accessToken);
  if (!verified.ok) return verified;

  const idNum = Number(friendshipId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return { ok: false, error: 'ID prietenie invalid.' };
  }

  const client = createAuthedClient(accessToken);
  if (!client) return { ok: false, error: 'Baza de date nu este configurată.' };

  const myId = verified.user.id;
  const { data: row } = await client
    .from('friendships')
    .select('id, requester_id, addressee_id')
    .eq('id', idNum)
    .maybeSingle();

  if (!row || (row.requester_id !== myId && row.addressee_id !== myId)) {
    return { ok: false, error: 'Relația de prietenie nu a fost găsită.' };
  }

  const otherUserId = row.requester_id === myId ? row.addressee_id : row.requester_id;
  const { error: delErr } = await client.from('friendships').delete().eq('id', idNum);
  if (delErr) {
    return { ok: false, error: 'Nu s-a putut șterge.' };
  }

  return { ok: true, otherUserId };
}

async function areUsersFriends({ accessToken, userA, userB }) {
  if (!isValidUuid(userA) || !isValidUuid(userB) || userA === userB) return false;
  const client = createAuthedClient(accessToken);
  if (!client) return false;

  const low = userA < userB ? userA : userB;
  const high = userA < userB ? userB : userA;

  const { data } = await client
    .from('friendships')
    .select('id, status')
    .eq('pair_low', low)
    .eq('pair_high', high)
    .eq('status', 'accepted')
    .maybeSingle();

  return Boolean(data);
}

module.exports = {
  getFriendsOverview,
  searchUsersForFriendship,
  sendFriendRequest,
  respondToFriendRequest,
  removeFriend,
  areUsersFriends,
};
