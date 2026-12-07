require('dotenv').config();

const crypto = require('crypto');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { RoomManager } = require('./roomManager');
const { ALLOWED_EMOTES } = require('./rulesConfig');
const { saveCompletedMatch, getProfileStats, getPublicPlayerProfile } = require('./stats');
const { touchUserPresenceServer, getAdminOverview } = require('./admin');
const {
  getCurrentVersionInfo,
  syncVersionHistoryFromGitHubIfShallow,
} = require('./versionHistory');
const {
  getFriendsOverview,
  searchUsersForFriendship,
  sendFriendRequest,
  respondToFriendRequest,
  removeFriend,
  areUsersFriends,
} = require('./friends');
const { registerSeoRoutes } = require('./seo');
const {
  getClientIp,
  isOriginAllowed,
  securityHeadersMiddleware,
  createHttpRateLimiter,
  SocketSecurityGuard,
} = require('./security');
const {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  isAuthConfigured,
  isServiceRoleConfigured,
  registerAccount,
  loginAccount,
  setDisplayName,
  updateUserPreferences,
  updateUserAvatar,
  requestPasswordReset,
  verifyAccessToken,
} = require('./auth');

const PORT = process.env.PORT || 3000;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 16 * 1024, // Max 16 KB pe pachet Socket.IO (anti-DoS)
  allowRequest: (req, callback) => {
    const allowed = isOriginAllowed(req.headers.origin, req.headers.host);
    callback(allowed ? null : 'Origine neautorizată', allowed);
  },
});

const socketGuard = new SocketSecurityGuard();

const loginRateLimiter = createHttpRateLimiter({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Prea multe încercări de autentificare. Așteaptă un minut înainte să încerci din nou.',
});

const registerRateLimiter = createHttpRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Prea multe conturi create de pe această conexiune. Încearcă din nou mai târziu.',
});

const forgotPasswordLimiter = createHttpRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 4,
  message: 'Ai trimis deja mai multe cereri de resetare. Verifică emailul sau așteaptă 15 minute.',
});

const profileWriteLimiter = createHttpRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Prea multe modificări de profil într-un interval scurt.',
});

const statsReadLimiter = createHttpRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Prea multe interogări de statistici într-un minut.',
});

app.use(securityHeadersMiddleware);
app.use(express.json({ limit: '16kb' }));
registerSeoRoutes(app);
app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    index: false,
    maxAge: '1h',
  })
);
app.use(
  '/vendor/supabase',
  express.static(
    path.join(__dirname, '..', 'node_modules', '@supabase', 'supabase-js', distSubpath())
  )
);

function distSubpath() {
  return path.join('dist', 'umd');
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: getCurrentVersionInfo().version });
});

app.get('/api/version', (_req, res) => {
  const cur = getCurrentVersionInfo();
  res.json({ ok: true, version: cur.version, commitNumber: cur.commitNumber });
});

app.get('/api/auth/config', (_req, res) => {
  res.json({
    ok: true,
    appVersion: getCurrentVersionInfo().version,
    configured: isAuthConfigured(),
    serviceRoleConfigured: isServiceRoleConfigured(),
    supabaseUrl: isAuthConfigured() ? SUPABASE_URL : '',
    supabaseAnonKey: isAuthConfigured() ? SUPABASE_ANON_KEY : '',
  });
});

app.post('/api/auth/register', registerRateLimiter, async (req, res) => {
  try {
    const safeOrigin = `${req.protocol}://${req.get('host')}/`;
    const result = await registerAccount({
      username: req.body?.username,
      email: req.body?.email,
      password: req.body?.password,
      redirectTo: safeOrigin,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la înregistrare.' });
  }
});

app.post('/api/auth/login', loginRateLimiter, async (req, res) => {
  try {
    const result = await loginAccount({
      identifier: req.body?.identifier,
      password: req.body?.password,
    });
    if (result.ok && result.user?.id) {
      touchUserPresenceServer(result.user.id);
    }
    res.status(result.ok ? 200 : 401).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la autentificare.' });
  }
});

app.post('/api/auth/display-name', profileWriteLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await setDisplayName({
      accessToken: token,
      displayName: req.body?.displayName,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la salvarea numelui de joc.' });
  }
});

app.put('/api/auth/preferences', profileWriteLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await updateUserPreferences({
      accessToken: token,
      preferences: req.body?.preferences,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la salvarea preferințelor.' });
  }
});

app.put('/api/auth/avatar', profileWriteLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await updateUserAvatar({
      accessToken: token,
      avatarUrl: req.body?.avatarUrl ?? null,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la salvarea imaginii de profil.' });
  }
});

app.post('/api/auth/forgot-password', forgotPasswordLimiter, async (req, res) => {
  try {
    const safeOrigin = `${req.protocol}://${req.get('host')}/`;
    const result = await requestPasswordReset({
      identifier: req.body?.identifier,
      redirectTo: safeOrigin,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la resetarea parolei.' });
  }
});

app.get('/api/stats/me', statsReadLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await getProfileStats({ accessToken: token });
    res.status(result.ok ? 200 : 401).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la încărcarea statisticilor.' });
  }
});

app.get('/api/stats/player/:userId', statsReadLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await getPublicPlayerProfile({
      accessToken: token,
      targetUserId: req.params.userId,
      getUserPresence,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la încărcarea profilului.' });
  }
});

app.get('/api/friends', statsReadLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await getFriendsOverview({ accessToken: token, getUserPresence });
    res.status(result.ok ? 200 : 401).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la încărcarea prietenilor.' });
  }
});

app.get('/api/friends/search', statsReadLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await searchUsersForFriendship({
      accessToken: token,
      query: req.query.q || '',
      getUserPresence,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la căutarea jucătorilor.' });
  }
});

app.post('/api/friends/request', profileWriteLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await sendFriendRequest({
      accessToken: token,
      targetUserId: req.body?.targetUserId,
    });
    if (result.ok) {
      if (result.autoAccepted) {
        emitToUser(result.targetUserId, 'friends:accepted', {
          byNickname: result.sender.displayName,
        });
      } else {
        emitToUser(result.targetUserId, 'friends:request_received', {
          fromUserId: result.sender.userId,
          fromNickname: result.sender.displayName,
          fromAvatarUrl: result.sender.avatarUrl,
        });
      }
      emitToUser(result.sender.userId, 'friends:updated', {});
    }
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la trimiterea cererii.' });
  }
});

app.post('/api/friends/respond', profileWriteLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await respondToFriendRequest({
      accessToken: token,
      friendshipId: req.body?.friendshipId,
      accept: Boolean(req.body?.accept),
    });
    if (result.ok) {
      if (result.accepted && result.otherUserId) {
        emitToUser(result.otherUserId, 'friends:accepted', {
          byNickname: result.responder?.displayName || 'Un jucător',
        });
      } else if (result.otherUserId) {
        emitToUser(result.otherUserId, 'friends:updated', {});
      }
    }
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la procesarea cererii.' });
  }
});

app.delete('/api/friends/:id', profileWriteLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await removeFriend({
      accessToken: token,
      friendshipId: req.params.id,
    });
    if (result.ok && result.otherUserId) {
      emitToUser(result.otherUserId, 'friends:updated', {});
    }
    res.status(result.ok ? 200 : 400).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la ștergerea prieteniei.' });
  }
});

app.get('/api/admin/overview', statsReadLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const result = await getAdminOverview({
      accessToken: token,
      getLiveServerStats,
    });
    res.status(result.ok ? 200 : result.status || 403).json(result);
  } catch (_err) {
    res.status(500).json({ ok: false, error: 'Eroare internă la încărcarea panoului de admin.' });
  }
});

const roomManager = new RoomManager(
  (roomCode) => {
    broadcastRoomState(roomCode);
  },
  (room, matchSummary) => {
    if (room?.isGuestDemo) return;
    saveCompletedMatch(room, matchSummary).catch((err) => {
      console.error('Eroare la salvarea meciului in istoric:', err?.message || err);
    });
  },
  () => {
    broadcastPublicRooms();
  }
);

function broadcastPublicRooms() {
  io.emit('rooms:public_list', roomManager.getPublicRoomsList());
}

const serverStartedAt = Date.now();
let peakOnlineSinceBoot = 0;
let totalGuestDemosStarted = 0;
const onlineSocketsByUser = new Map(); // userId -> Set<socketId>
const onlineUserMeta = new Map(); // userId -> { userId, username, displayName, avatarUrl, connectedSince }

function addOnlineSocket(userId, socketId, userInfo = null) {
  if (!userId || !socketId) return;
  let set = onlineSocketsByUser.get(userId);
  const wasOffline = !set;
  if (!set) {
    set = new Set();
    onlineSocketsByUser.set(userId, set);
  }
  set.add(socketId);

  const prevMeta = onlineUserMeta.get(userId);
  onlineUserMeta.set(userId, {
    userId,
    username: userInfo?.accountUsername || prevMeta?.username || 'cont',
    displayName: userInfo?.displayName || prevMeta?.displayName || 'Jucător',
    avatarUrl: userInfo?.avatarUrl ?? prevMeta?.avatarUrl ?? null,
    connectedSince: wasOffline ? Date.now() : prevMeta?.connectedSince || Date.now(),
  });

  if (onlineSocketsByUser.size > peakOnlineSinceBoot) {
    peakOnlineSinceBoot = onlineSocketsByUser.size;
  }
}

function removeOnlineSocket(userId, socketId) {
  if (!userId || !socketId) return;
  const set = onlineSocketsByUser.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) {
    onlineSocketsByUser.delete(userId);
    onlineUserMeta.delete(userId);
  }
}

function getOnlinePlayersCount() {
  return onlineSocketsByUser.size;
}

function getLiveServerStats() {
  const onlinePlayers = [];
  for (const [uid, sockets] of onlineSocketsByUser.entries()) {
    const meta = onlineUserMeta.get(uid) || {};
    const room = roomManager.getRoomByPlayer(uid);
    let activity = 'online';
    let activityLabel = 'În meniu';
    if (room?.status === 'in_game') {
      activity = 'in_game';
      activityLabel = `În meci (#${room.code})`;
    } else if (room?.status === 'lobby') {
      activity = 'in_lobby';
      activityLabel = `În lobby (#${room.code})`;
    }
    onlinePlayers.push({
      userId: uid,
      username: meta.username || 'cont',
      displayName: meta.displayName || 'Jucător',
      avatarUrl: meta.avatarUrl || null,
      socketsCount: sockets.size,
      connectedSince: meta.connectedSince || serverStartedAt,
      activity,
      activityLabel,
      roomCode: room?.code || null,
    });
  }

  onlinePlayers.sort((a, b) => b.connectedSince - a.connectedSince);

  const roomSnapshot = roomManager.getAdminLiveSnapshot();

  return {
    onlineNow: onlineSocketsByUser.size,
    peakOnlineSinceBoot,
    activeGuestDemos: roomSnapshot.guestDemosActive || 0,
    totalGuestDemosStarted,
    serverStartedAt,
    uptimeSeconds: Math.floor((Date.now() - serverStartedAt) / 1000),
    onlinePlayers,
    roomSnapshot,
  };
}

function emitToUser(userId, eventName, payload) {
  if (!userId) return false;
  const sockets = onlineSocketsByUser.get(userId);
  if (!sockets || sockets.size === 0) return false;
  for (const sid of sockets) {
    io.to(sid).emit(eventName, payload);
  }
  return true;
}

function getUserPresence(userId) {
  if (!userId || !onlineSocketsByUser.has(userId)) {
    return { online: false, activity: 'offline', activityLabel: 'Offline' };
  }
  const room = roomManager.getRoomByPlayer(userId);
  if (room?.status === 'in_game') {
    return { online: true, activity: 'in_game', activityLabel: 'În meci' };
  }
  if (room?.status === 'lobby') {
    return { online: true, activity: 'in_lobby', activityLabel: 'În lobby' };
  }
  return { online: true, activity: 'online', activityLabel: 'Online' };
}

function broadcastOnlineCount() {
  io.emit('presence:online_count', { count: getOnlinePlayersCount() });
  io.emit('friends:presence_changed', {});
}

function broadcastRoomState(roomCode, notice = null) {
  const room = roomManager.rooms.get(roomCode);
  if (!room) return;

  for (const player of room.players) {
    if (!player.connected || !player.socketId) continue;
    const payload = roomManager.serializeRoomForPlayer(room, player.id);
    if (notice) {
      payload.notice = notice;
    }
    io.to(player.socketId).emit('room:state', payload);
  }
}

io.use((socket, next) => {
  const clientIp = getClientIp(socket.handshake);
  if (!socketGuard.tryRegisterConnection(clientIp)) {
    return next(new Error('Prea multe conexiuni simultane de pe aceeași adresă IP.'));
  }
  socket.data.clientIp = clientIp;
  return next();
});

io.on('connection', (socket) => {
  let playerId = null;
  let verifiedDisplayName = null;
  let verifiedAvatarUrl = null;
  let latestAccessToken = '';
  let isGuestDemo = false;
  const checkEventRate = socketGuard.createSocketEventLimiter();

  const rejectGuestMultiplayer = (ack) => {
    if (typeof ack === 'function') {
      ack({
        ok: false,
        error: 'Creează un cont gratuit pentru a juca multiplayer sau cu prietenii!',
      });
    }
  };

  // Protecție anti-flood pe pachetele Socket.IO
  socket.use((packet, next) => {
    const rate = checkEventRate();
    if (rate.shouldDisconnect) {
      socket.disconnect(true);
      return;
    }
    if (!rate.allowed) {
      const maybeAck = packet[packet.length - 1];
      if (typeof maybeAck === 'function') {
        maybeAck({
          ok: false,
          error: 'Prea multe acțiuni într-un interval scurt. Încetinește puțin ritmul!',
        });
      }
      return;
    }
    next();
  });

  socket.on('session:init', async (data = {}, ack) => {
    if (!isAuthConfigured()) {
      if (typeof ack === 'function') {
        ack({ ok: false, authNotConfigured: true });
      }
      return;
    }

    const verified = await verifyAccessToken(data.accessToken);
    if (!verified.ok) {
      playerId = null;
      verifiedDisplayName = null;
      verifiedAvatarUrl = null;
      latestAccessToken = '';
      if (typeof ack === 'function') {
        ack({ ok: false, authRequired: true, error: verified.error });
      }
      return;
    }

    if (isGuestDemo && playerId) {
      roomManager.leaveRoom(playerId);
      isGuestDemo = false;
    } else if (playerId && playerId !== verified.user.id) {
      removeOnlineSocket(playerId, socket.id);
    }
    playerId = verified.user.id;
    verifiedDisplayName = verified.user.displayName;
    verifiedAvatarUrl = verified.user.avatarUrl || null;
    latestAccessToken = data.accessToken;
    isGuestDemo = false;

    touchUserPresenceServer(playerId);

    // Dacă utilizatorul este la primul login și nu și-a ales încă numele din joc
    if (verified.user.needsDisplayName || !verifiedDisplayName) {
      if (typeof ack === 'function') {
        ack({
          ok: true,
          user: verified.user,
          needsDisplayName: true,
          reconnected: false,
        });
      }
      return;
    }

    addOnlineSocket(playerId, socket.id, verified.user);
    broadcastOnlineCount();

    const recon = roomManager.reconnectSession(
      playerId,
      socket.id,
      verifiedDisplayName,
      latestAccessToken,
      verifiedAvatarUrl
    );
    if (recon.ok && recon.room) {
      broadcastRoomState(recon.room.code);
      if (recon.room.isPublic && recon.room.status === 'lobby') {
        broadcastPublicRooms();
      }
      if (typeof ack === 'function') {
        ack({
          ok: true,
          appVersion: getCurrentVersionInfo().version,
          user: verified.user,
          reconnected: true,
          room: roomManager.serializeRoomForPlayer(recon.room, playerId),
          publicRooms: roomManager.getPublicRoomsList(),
          onlineCount: getOnlinePlayersCount(),
        });
      }
      return;
    }

    if (typeof ack === 'function') {
      ack({
        ok: true,
        appVersion: getCurrentVersionInfo().version,
        user: verified.user,
        reconnected: false,
        publicRooms: roomManager.getPublicRoomsList(),
        onlineCount: getOnlinePlayersCount(),
      });
    }
  });

  socket.on('session:start_guest_demo', (_data = {}, ack) => {
    if (playerId && !isGuestDemo) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          error: 'Ești deja conectat în contul tău — poți adăuga boți direct într-o cameră privată!',
        });
      }
      return;
    }

    const demoRateKey = `guest_demo_${socket.data?.clientIp || socket.id}`;
    if (!socketGuard.canCreateRoom(demoRateKey)) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          error: 'Ai pornit prea multe meciuri demo într-un minut. Așteaptă câteva secunde!',
        });
      }
      return;
    }

    if (isGuestDemo && playerId) {
      roomManager.leaveRoom(playerId);
    }

    const guestId = `guest_${crypto.randomBytes(6).toString('hex')}`;
    const res = roomManager.createGuestDemoMatch(guestId, socket.id);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }

    playerId = guestId;
    verifiedDisplayName = 'Vizitator';
    verifiedAvatarUrl = null;
    latestAccessToken = '';
    isGuestDemo = true;
    totalGuestDemosStarted += 1;

    if (typeof ack === 'function') {
      ack({
        ok: true,
        appVersion: getCurrentVersionInfo().version,
        guestUser: {
          id: guestId,
          displayName: 'Vizitator',
          avatarUrl: null,
          isGuest: true,
          isAdmin: false,
        },
        room: roomManager.serializeRoomForPlayer(res.room, guestId),
      });
    }
  });

  socket.on('rooms:list_public', (_data = {}, ack) => {
    if (typeof ack === 'function') {
      ack({
        ok: true,
        rooms: roomManager.getPublicRoomsList(),
        onlineCount: getOnlinePlayersCount(),
      });
    }
  });

  socket.on('session:logout', (_data = {}, ack) => {
    if (playerId) {
      if (isGuestDemo) {
        roomManager.leaveRoom(playerId);
      } else {
        removeOnlineSocket(playerId, socket.id);
        const res = roomManager.leaveRoom(playerId);
        if (res && !res.deleted && res.room) {
          broadcastRoomState(res.code, res.abortedNotice || null);
        }
        broadcastPublicRooms();
        broadcastOnlineCount();
      }
    }
    playerId = null;
    verifiedDisplayName = null;
    verifiedAvatarUrl = null;
    latestAccessToken = '';
    isGuestDemo = false;
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('room:create', (data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId || !verifiedDisplayName) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Alege mai întâi numele tău de jucător.' });
      }
      return;
    }
    if (!socketGuard.canCreateRoom(playerId)) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          error: 'Ai creat prea multe camere într-un minut. Așteaptă câteva secunde!',
        });
      }
      return;
    }
    const res = roomManager.createRoom(
      playerId,
      verifiedDisplayName,
      socket.id,
      latestAccessToken,
      verifiedAvatarUrl,
      data.options || {}
    );
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(res.room.code);
    broadcastPublicRooms();
    if (typeof ack === 'function') {
      ack({
        ok: true,
        room: roomManager.serializeRoomForPlayer(res.room, playerId),
      });
    }
  });

  socket.on('room:join', (data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId || !verifiedDisplayName) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Alege mai întâi numele tău de jucător.' });
      }
      return;
    }
    const res = roomManager.joinRoom(
      playerId,
      verifiedDisplayName,
      data.code,
      socket.id,
      latestAccessToken,
      verifiedAvatarUrl
    );
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(res.room.code);
    broadcastPublicRooms();
    if (typeof ack === 'function') {
      ack({
        ok: true,
        room: roomManager.serializeRoomForPlayer(res.room, playerId),
      });
    }
  });

  socket.on('room:quick_join', (_data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId || !verifiedDisplayName) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Alege mai întâi numele tău de jucător.' });
      }
      return;
    }
    const targetRoom = roomManager.findQuickJoinPublicRoom();
    if (!targetRoom) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          error: 'Nu există momentan nicio cameră publică cu locuri libere. Creează tu una!',
        });
      }
      return;
    }
    const res = roomManager.joinRoom(
      playerId,
      verifiedDisplayName,
      targetRoom.code,
      socket.id,
      latestAccessToken,
      verifiedAvatarUrl
    );
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(res.room.code);
    broadcastPublicRooms();
    if (typeof ack === 'function') {
      ack({
        ok: true,
        room: roomManager.serializeRoomForPlayer(res.room, playerId),
      });
    }
  });

  socket.on('room:update_settings', (data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune neautentificată.' });
      return;
    }
    const res = roomManager.updateRoomSettings(playerId, data.updates || {});
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(res.room.code);
    broadcastPublicRooms();
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('room:emote', (data = {}, ack) => {
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune neautentificată.' });
      return;
    }
    const emoji = typeof data.emoji === 'string' ? data.emoji.trim() : '';
    if (!ALLOWED_EMOTES.includes(emoji)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Reacție invalidă.' });
      return;
    }
    const room = roomManager.getRoomByPlayer(playerId);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Nu te afli într-o cameră.' });
      return;
    }
    if (!socketGuard.canSendEmote(playerId)) {
      if (typeof ack === 'function') {
        ack({ ok: false, cooldown: true, error: 'Așteaptă o secundă între reacții.' });
      }
      return;
    }
    const sender = room.players.find((p) => p.id === playerId);
    const payload = {
      playerId,
      nickname: sender?.nickname || 'Jucător',
      emoji,
    };
    for (const p of room.players) {
      if (p.connected && p.socketId) {
        io.to(p.socketId).emit('room:emote', payload);
      }
    }
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('room:invite_friend', async (data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId || !verifiedDisplayName) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune neautentificată.' });
      return;
    }
    const targetUserId = typeof data.targetUserId === 'string' ? data.targetUserId.trim() : '';
    const room = roomManager.getRoomByPlayer(playerId);
    if (!room || room.status !== 'lobby') {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Intră mai întâi într-un lobby pentru a invita prieteni la masă.' });
      }
      return;
    }
    if (room.players.length >= room.maxPlayers) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Lobby-ul este deja plin!' });
      }
      return;
    }
    if (room.players.some((p) => p.id === targetUserId)) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Acest prieten se află deja în lobby-ul tău!' });
      }
      return;
    }
    if (!onlineSocketsByUser.has(targetUserId)) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Prietenul nu mai este online în acest moment.' });
      }
      return;
    }
    const targetRoom = roomManager.getRoomByPlayer(targetUserId);
    if (targetRoom?.status === 'in_game') {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Prietenul tău se află deja într-un meci în desfășurare.' });
      }
      return;
    }
    if (!socketGuard.canInviteFriend(playerId, targetUserId)) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Ai trimis deja o invitație acum câteva secunde. Așteaptă puțin!' });
      }
      return;
    }

    const friendsOk = await areUsersFriends({
      accessToken: latestAccessToken,
      userA: playerId,
      userB: targetUserId,
    });
    if (!friendsOk) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Poți trimite invitații directe doar jucătorilor din lista ta de prieteni.' });
      }
      return;
    }

    emitToUser(targetUserId, 'room:invite_received', {
      roomCode: room.code,
      roomName: room.roomName || `Masa lui ${verifiedDisplayName}`,
      isPublic: Boolean(room.isPublic),
      playerCount: room.players.length,
      maxPlayers: room.maxPlayers,
      fromUserId: playerId,
      fromNickname: verifiedDisplayName,
      fromAvatarUrl: verifiedAvatarUrl || null,
    });

    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('room:add_bot', (_data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune neautentificată.' });
      return;
    }
    const res = roomManager.addBotToLobby(playerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(res.room.code);
    broadcastPublicRooms();
    if (typeof ack === 'function') ack({ ok: true, botName: res.botName });
  });

  socket.on('room:kick', (data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune neautentificată.' });
      return;
    }
    const res = roomManager.kickPlayer(playerId, data.targetPlayerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    if (res.kickedSocketId) {
      io.to(res.kickedSocketId).emit('room:kicked', {
        message: 'Ai fost eliminat din lobby de către Host.',
      });
    }
    const noticeMsg = res.wasBot ? null : `${res.kickedNickname} a fost scos din lobby.`;
    broadcastRoomState(res.room.code, noticeMsg);
    broadcastPublicRooms();
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('room:ready', (_data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune neautentificată.' });
      return;
    }
    const res = roomManager.toggleReady(playerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(res.room.code);
    broadcastPublicRooms();
    if (typeof ack === 'function') ack({ ok: true, started: res.started });
  });

  socket.on('room:leave', (_data = {}, ack) => {
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }
    const wasGuest = isGuestDemo;
    const res = roomManager.leaveRoom(playerId);
    if (wasGuest) {
      playerId = null;
      verifiedDisplayName = null;
      verifiedAvatarUrl = null;
      latestAccessToken = '';
      isGuestDemo = false;
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }
    if (res && !res.deleted && res.room) {
      broadcastRoomState(res.code, res.abortedNotice || null);
    }
    broadcastPublicRooms();
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('room:return_to_lobby', (_data = {}, ack) => {
    if (isGuestDemo) return rejectGuestMultiplayer(ack);
    if (!playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Sesiune invalidă.' });
      return;
    }
    const res = roomManager.returnToLobby(playerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    if (!res.deleted && res.room) {
      broadcastRoomState(res.room.code);
    }
    broadcastPublicRooms();
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:choose_blind_mode', (data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.chooseBlindMode(playerId, Boolean(data.blind));
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:choose_subgame', (data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.chooseSubgame(playerId, data.subgameId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:play_card', (data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.playCard(playerId, data.cardId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:decide_rentz_refusal', (data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.decideRentzRefusal(playerId, Boolean(data.refuse));
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:pass_rentz', (_data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.passRentzTurn(playerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:resume_from_afk', (_data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.resumeFromAfk(playerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:continue_summary', (_data = {}, ack) => {
    const room = playerId ? roomManager.getRoomByPlayer(playerId) : null;
    if (!room || !room.game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Jocul nu este activ.' });
      return;
    }
    const res = room.game.acknowledgeRoundSummary(playerId);
    if (!res.ok) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    broadcastRoomState(room.code);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('disconnect', () => {
    if (socket.data?.clientIp) {
      socketGuard.releaseConnection(socket.data.clientIp);
    }
    if (playerId && !isGuestDemo) {
      removeOnlineSocket(playerId, socket.id);
      broadcastOnlineCount();
    }
    const res = roomManager.handleSocketDisconnect(socket.id);
    if (res && res.room && !res.deleted) {
      broadcastRoomState(res.code);
    }
  });
});

if (require.main === module) {
  syncVersionHistoryFromGitHubIfShallow().catch(() => {});
  server.listen(PORT, () => {
    console.log(
      `Serverul Rentz (${getCurrentVersionInfo().version}) ruleaza la adresa: http://localhost:${PORT}`
    );
  });
}

module.exports = { app, server, io, roomManager };
