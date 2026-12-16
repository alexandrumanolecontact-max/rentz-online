const crypto = require('crypto');
const {
  MIN_PLAYERS,
  MAX_PLAYERS,
  TIMERS,
  ALLOWED_TURN_SECONDS,
  ALLOWED_GAME_PRESETS,
  SUBGAMES,
} = require('./rulesConfig');
const { RentzGame } = require('./gameEngine');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const MAX_ACTIVE_ROOMS = 250;
const MAX_GUEST_DEMO_ROOMS = 120;
const STALE_LOBBY_TTL_MS = 45 * 60 * 1000; // 45 minute inactivitate în lobby
const BOT_ROSTER_NAMES = [
  'Bot Tudor',
  'Bot Victor',
  'Bot Radu',
  'Bot Mircea',
  'Bot Elena',
];

class RoomManager {
  /**
   * @param {(roomCode: string) => void} onRoomUpdated Callback apelat când o cameră se modifică (inclusiv din timere asincrone)
   */
  constructor(onRoomUpdated, onMatchCompleted, onPublicRoomsChanged) {
    this.rooms = new Map(); // code -> room
    this.playerRoomMap = new Map(); // playerId -> roomCode
    this.disconnectTimers = new Map(); // playerId -> Timeout
    this.onRoomUpdated = onRoomUpdated || (() => {});
    this.onMatchCompleted = onMatchCompleted || (() => {});
    this.onPublicRoomsChanged = onPublicRoomsChanged || (() => {});
  }

  generateInviteCode() {
    let code = '';
    do {
      code = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
      }
    } while (this.rooms.has(code));
    return code;
  }

  sanitizeNickname(raw) {
    if (typeof raw !== 'string') return '';
    return raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  }

  sanitizeRoomName(raw, hostNickname = 'Jucător') {
    if (typeof raw === 'string') {
      const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 28);
      if (cleaned.length >= 2) return cleaned;
    }
    return `Masa lui ${hostNickname}`;
  }

  normalizeRoomOptions(rawOptions = {}, hostNickname = 'Jucător') {
    const opts = rawOptions && typeof rawOptions === 'object' ? rawOptions : {};
    const isPublic = Boolean(opts.isPublic);

    let maxPlayers = Number(opts.maxPlayers);
    if (!Number.isInteger(maxPlayers) || maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS) {
      maxPlayers = isPublic ? 4 : MAX_PLAYERS;
    }

    const requireFullRoom = Boolean(opts.requireFullRoom) && maxPlayers > MIN_PLAYERS;
    const minPlayers = requireFullRoom ? maxPlayers : MIN_PLAYERS;

    const rawTurn = Number(opts.turnSeconds);
    const turnSeconds = ALLOWED_TURN_SECONDS.includes(rawTurn) ? rawTurn : 30;
    const gamePreset = ALLOWED_GAME_PRESETS.includes(opts.gamePreset) ? opts.gamePreset : 'full';
    const includeRentzMinus = gamePreset === 'full' && Boolean(opts.includeRentzMinus);
    const allowBlind =
      gamePreset === 'rentz_only'
        ? false
        : gamePreset === 'totals_blind'
        ? true
        : opts.allowBlind !== false;
    const roomName = this.sanitizeRoomName(opts.roomName, hostNickname);

    return {
      isPublic,
      roomName,
      minPlayers,
      maxPlayers,
      settings: {
        turnSeconds,
        allowBlind,
        gamePreset,
        includeRentzMinus,
        requireFullRoom,
      },
    };
  }

  clearDisconnectTimer(playerId) {
    const timer = this.disconnectTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(playerId);
    }
  }

  getRoomByPlayer(playerId) {
    const code = this.playerRoomMap.get(playerId);
    if (!code) return null;
    return this.rooms.get(code) || null;
  }

  pruneStaleLobbies() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      if (
        room.status === 'lobby' &&
        now - (room.lastActivityAt || room.createdAt) > STALE_LOBBY_TTL_MS
      ) {
        for (const p of room.players) {
          this.clearDisconnectTimer(p.id);
          this.playerRoomMap.delete(p.id);
        }
        this.rooms.delete(code);
      }
    }
  }

  createRoom(
    playerId,
    rawNickname,
    socketId,
    accessToken = '',
    avatarUrl = null,
    rawOptions = {}
  ) {
    const nickname = this.sanitizeNickname(rawNickname);
    if (nickname.length < 2) {
      return { ok: false, error: 'Nickname-ul trebuie să aibă cel puțin 2 caractere.' };
    }

    // Dacă jucătorul era într-o cameră anterioară, îl scoatem mai întâi
    this.leaveRoom(playerId);

    this.pruneStaleLobbies();
    let regularRoomsCount = 0;
    for (const r of this.rooms.values()) {
      if (!r.isGuestDemo) regularRoomsCount += 1;
    }
    if (regularRoomsCount >= MAX_ACTIVE_ROOMS) {
      return {
        ok: false,
        error: 'Sunt prea multe camere active pe server în acest moment. Încearcă o cameră publică existentă.',
      };
    }

    const normalized = this.normalizeRoomOptions(rawOptions, nickname);
    const code = this.generateInviteCode();
    const now = Date.now();
    const room = {
      code,
      hostId: playerId,
      isPublic: normalized.isPublic,
      roomName: normalized.roomName,
      status: 'lobby', // 'lobby' | 'in_game'
      minPlayers: normalized.minPlayers,
      maxPlayers: normalized.maxPlayers,
      settings: normalized.settings,
      players: [
        {
          id: playerId,
          nickname,
          avatarUrl: avatarUrl || null,
          socketId,
          accessToken,
          ready: false,
          connected: true,
        },
      ],
      game: null,
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(code, room);
    this.playerRoomMap.set(playerId, code);
    return { ok: true, room };
  }

  /**
   * Creează și pornește instant un meci rapid de demonstrație (1 vizitator fără cont + 2 Boți tactici,
   * mod Scurt de 5 sub-jocuri reprezentative: K♥, 10♣, Totale −, Totale +, Rentz).
   * Camera este complet privată, neaccesibilă prin cod, nu se salvează în DB și se șterge imediat la ieșire/disconnect.
   */
  createGuestDemoMatch(guestId, socketId) {
    if (!guestId || !socketId) {
      return { ok: false, error: 'Conexiune invalidă pentru modul Demo.' };
    }

    this.leaveRoom(guestId);
    this.pruneStaleLobbies();

    let activeDemos = 0;
    for (const r of this.rooms.values()) {
      if (r.isGuestDemo) activeDemos += 1;
    }
    if (activeDemos >= MAX_GUEST_DEMO_ROOMS) {
      return {
        ok: false,
        error:
          'Sunt foarte multe meciuri demo active în acest moment. Încearcă din nou în câteva secunde sau creează un cont gratuit!',
      };
    }

    const code = this.generateInviteCode();
    const now = Date.now();
    const bot1Id = `bot_${crypto.randomBytes(4).toString('hex')}`;
    const bot2Id = `bot_${crypto.randomBytes(4).toString('hex')}`;

    const room = {
      code,
      hostId: guestId,
      isPublic: false,
      isGuestDemo: true,
      roomName: 'Meci Demo (cu Boți)',
      status: 'lobby',
      minPlayers: 3,
      maxPlayers: 3,
      settings: {
        turnSeconds: 30,
        allowBlind: true,
        gamePreset: 'short',
        requireFullRoom: false,
      },
      players: [
        {
          id: guestId,
          nickname: 'Vizitator',
          avatarUrl: null,
          socketId,
          accessToken: '',
          isBot: false,
          isGuest: true,
          ready: true,
          connected: true,
        },
        {
          id: bot1Id,
          nickname: 'Bot Tudor',
          avatarUrl: null,
          socketId: null,
          accessToken: '',
          isBot: true,
          isLobbyBot: true,
          ready: true,
          connected: true,
        },
        {
          id: bot2Id,
          nickname: 'Bot Elena',
          avatarUrl: null,
          socketId: null,
          accessToken: '',
          isBot: true,
          isLobbyBot: true,
          ready: true,
          connected: true,
        },
      ],
      game: null,
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(code, room);
    this.playerRoomMap.set(guestId, code);
    this.startGame(room);
    return { ok: true, room };
  }

  joinRoom(playerId, rawNickname, rawCode, socketId, accessToken = '', avatarUrl = null) {
    const nickname = this.sanitizeNickname(rawNickname);
    if (nickname.length < 2) {
      return { ok: false, error: 'Nickname-ul trebuie să aibă cel puțin 2 caractere.' };
    }

    const code = (rawCode || '').trim().toUpperCase();
    if (!code) {
      return { ok: false, error: 'Introdu codul de invitație al camerei.' };
    }

    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Nu există nicio cameră activă cu acest cod.' };
    }
    if (room.isGuestDemo) {
      return { ok: false, error: 'Această cameră este un meci demo individual.' };
    }

    // Dacă același jucător reconectează în aceeași cameră
    const existing = room.players.find((p) => p.id === playerId);
    if (existing) {
      this.clearDisconnectTimer(playerId);
      existing.socketId = socketId;
      existing.connected = true;
      existing.nickname = nickname;
      existing.avatarUrl = avatarUrl || null;
      if (accessToken) existing.accessToken = accessToken;
      return { ok: true, room };
    }

    if (room.status !== 'lobby') {
      return { ok: false, error: 'Jocul din această cameră a început deja.' };
    }

    if (room.players.length >= room.maxPlayers) {
      return { ok: false, error: `Camera este plină (maxim ${room.maxPlayers} jucători).` };
    }

    const duplicateNick = room.players.some(
      (p) => p.nickname.toLowerCase() === nickname.toLowerCase()
    );
    if (duplicateNick) {
      return { ok: false, error: 'Există deja un jucător cu acest nickname în cameră.' };
    }

    this.leaveRoom(playerId);

    room.players.push({
      id: playerId,
      nickname,
      avatarUrl: avatarUrl || null,
      socketId,
      accessToken,
      ready: false,
      connected: true,
    });
    this.playerRoomMap.set(playerId, code);

    return { ok: true, room };
  }

  reconnectSession(playerId, socketId, rawNickname, accessToken = '', avatarUrl = undefined) {
    this.clearDisconnectTimer(playerId);
    const room = this.getRoomByPlayer(playerId);
    if (!room) {
      return { ok: false };
    }
    this.clearDisconnectTimer(`room_${room.code}`);
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      this.playerRoomMap.delete(playerId);
      return { ok: false };
    }

    player.socketId = socketId;
    player.connected = true;
    if (accessToken) {
      player.accessToken = accessToken;
    }
    if (avatarUrl !== undefined) {
      player.avatarUrl = avatarUrl || null;
      if (room.game) {
        room.game.updatePlayerAvatar(playerId, player.avatarUrl);
      }
    }
    const cleanNick = this.sanitizeNickname(rawNickname);
    if (cleanNick.length >= 2 && room.status === 'lobby') {
      const collision = room.players.some(
        (p) => p.id !== playerId && p.nickname.toLowerCase() === cleanNick.toLowerCase()
      );
      if (!collision) {
        player.nickname = cleanNick;
      }
    }

    return { ok: true, room };
  }

  toggleReady(playerId) {
    const room = this.getRoomByPlayer(playerId);
    if (!room) {
      return { ok: false, error: 'Nu te afli în nicio cameră.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Jocul este deja în desfășurare.' };
    }
    if (room.players.length < room.minPlayers) {
      return {
        ok: false,
        error: `Sunt necesari minim ${room.minPlayers} jucători pentru a fi gata.`,
      };
    }

    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      return { ok: false, error: 'Jucător negăsit în cameră.' };
    }

    player.ready = !player.ready;

    // Dacă sunt între minim și maxim jucători și TOȚI sunt Ready, jocul începe automat!
    const canAutoStart =
      room.players.length >= room.minPlayers &&
      room.players.length <= room.maxPlayers &&
      room.players.every((p) => p.ready && (p.connected || p.isBot));

    if (canAutoStart) {
      this.startGame(room);
    }

    return { ok: true, room, started: room.status === 'in_game' };
  }

  addBotToLobby(hostId) {
    const room = this.getRoomByPlayer(hostId);
    if (!room) {
      return { ok: false, error: 'Nu te afli în nicio cameră.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Boții pot fi adăugați doar în lobby, înainte de începerea partidei.' };
    }
    if (room.hostId !== hostId) {
      return { ok: false, error: 'Doar Host-ul camerei poate adăuga Boți.' };
    }
    if (room.players.length >= room.maxPlayers) {
      return { ok: false, error: `Camera este deja plină (${room.maxPlayers} / ${room.maxPlayers}).` };
    }

    const existingLower = new Set(room.players.map((p) => p.nickname.toLowerCase()));
    let botName = BOT_ROSTER_NAMES.find((n) => !existingLower.has(n.toLowerCase()));
    if (!botName) {
      botName = `Bot AI ${room.players.length}`;
    }

    const botId = `bot_${crypto.randomBytes(4).toString('hex')}`;
    room.players.push({
      id: botId,
      nickname: botName,
      avatarUrl: null,
      socketId: null,
      accessToken: '',
      isBot: true,
      isLobbyBot: true,
      ready: true,
      connected: true,
    });
    room.lastActivityAt = Date.now();

    // Resetăm starea Ready doar pentru jucătorii umani ca meciul să pornească doar când apasă ei Ready
    for (const p of room.players) {
      if (!p.isBot) p.ready = false;
    }

    return { ok: true, room, botId, botName };
  }

  updateRoomSettings(hostId, updates = {}) {
    const room = this.getRoomByPlayer(hostId);
    if (!room) {
      return { ok: false, error: 'Nu te afli în nicio cameră.' };
    }
    if (room.isGuestDemo) {
      return { ok: false, error: 'Setările nu pot fi modificate în modul Demo.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Setările camerei pot fi modificate doar în lobby.' };
    }
    if (room.hostId !== hostId) {
      return { ok: false, error: 'Doar Host-ul poate modifica setările camerei.' };
    }

    const host = room.players.find((p) => p.id === hostId);
    let rulesChanged = false;

    if (updates.isPublic !== undefined) {
      room.isPublic = Boolean(updates.isPublic);
    }
    if (typeof updates.roomName === 'string') {
      room.roomName = this.sanitizeRoomName(updates.roomName, host?.nickname || 'Jucător');
    }
    if (updates.maxPlayers !== undefined) {
      const nextMax = Number(updates.maxPlayers);
      if (Number.isInteger(nextMax) && nextMax >= MIN_PLAYERS && nextMax <= MAX_PLAYERS) {
        if (nextMax < room.players.length) {
          return {
            ok: false,
            error: `Sunt deja ${room.players.length} jucători în lobby — nu poți seta limita sub ${room.players.length}.`,
          };
        }
        if (room.maxPlayers !== nextMax) {
          room.maxPlayers = nextMax;
          rulesChanged = true;
        }
      }
    }
    if (updates.requireFullRoom !== undefined) {
      const nextReq = Boolean(updates.requireFullRoom) && room.maxPlayers > MIN_PLAYERS;
      if (room.settings.requireFullRoom !== nextReq) {
        room.settings.requireFullRoom = nextReq;
        rulesChanged = true;
      }
    }
    room.minPlayers = room.settings.requireFullRoom ? room.maxPlayers : MIN_PLAYERS;

    if (updates.turnSeconds !== undefined) {
      const nextTurn = Number(updates.turnSeconds);
      if (ALLOWED_TURN_SECONDS.includes(nextTurn) && room.settings.turnSeconds !== nextTurn) {
        room.settings.turnSeconds = nextTurn;
        rulesChanged = true;
      }
    }
    if (updates.allowBlind !== undefined) {
      const nextBlind = Boolean(updates.allowBlind);
      if (room.settings.allowBlind !== nextBlind) {
        room.settings.allowBlind = nextBlind;
        rulesChanged = true;
      }
    }
    if (updates.gamePreset !== undefined) {
      const nextPreset = ALLOWED_GAME_PRESETS.includes(updates.gamePreset)
        ? updates.gamePreset
        : 'full';
      if (room.settings.gamePreset !== nextPreset) {
        room.settings.gamePreset = nextPreset;
        if (nextPreset === 'totals_blind') {
          room.settings.allowBlind = true;
        } else if (nextPreset === 'rentz_only') {
          room.settings.allowBlind = false;
        }
        if (nextPreset !== 'full') {
          room.settings.includeRentzMinus = false;
        }
        rulesChanged = true;
      }
    }
    if (updates.includeRentzMinus !== undefined) {
      const nextInclude =
        room.settings.gamePreset === 'full' && Boolean(updates.includeRentzMinus);
      if (Boolean(room.settings.includeRentzMinus) !== nextInclude) {
        room.settings.includeRentzMinus = nextInclude;
        rulesChanged = true;
      }
    }
    if (room.settings.gamePreset === 'totals_blind') {
      room.settings.allowBlind = true;
      room.settings.includeRentzMinus = false;
    } else if (room.settings.gamePreset === 'rentz_only') {
      room.settings.allowBlind = false;
      room.settings.includeRentzMinus = false;
    } else if (room.settings.gamePreset !== 'full') {
      room.settings.includeRentzMinus = false;
    }

    if (rulesChanged) {
      for (const p of room.players) {
        if (!p.isBot) p.ready = false;
      }
    }

    return { ok: true, room };
  }

  kickPlayer(hostId, targetPlayerId) {
    const room = this.getRoomByPlayer(hostId);
    if (!room) {
      return { ok: false, error: 'Camera nu a fost găsită.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Jucătorii pot fi scoși doar cât timp camera este în lobby.' };
    }
    if (room.hostId !== hostId) {
      return { ok: false, error: 'Doar Host-ul poate scoate jucători din lobby.' };
    }
    if (!targetPlayerId || targetPlayerId === hostId) {
      return { ok: false, error: 'Acțiune invalidă.' };
    }

    const target = room.players.find((p) => p.id === targetPlayerId);
    if (!target) {
      return { ok: false, error: 'Jucătorul nu mai este în lobby.' };
    }

    this.clearDisconnectTimer(targetPlayerId);
    this.playerRoomMap.delete(targetPlayerId);
    room.players = room.players.filter((p) => p.id !== targetPlayerId);
    room.lastActivityAt = Date.now();

    for (const p of room.players) {
      if (!p.isBot) p.ready = false;
    }

    return {
      ok: true,
      room,
      wasBot: Boolean(target.isBot),
      kickedSocketId: target.socketId,
      kickedNickname: target.nickname,
    };
  }

  startGame(room) {
    room.status = 'in_game';
    if (room.game) {
      room.game.destroy();
    }
    room.game = new RentzGame(
      room.players,
      () => {
        this.onRoomUpdated(room.code);
      },
      (matchSummary) => {
        this.onMatchCompleted(room, matchSummary);
      },
      room.settings || {}
    );
  }

  returnToLobby(playerId) {
    const room = this.getRoomByPlayer(playerId);
    if (!room) {
      return { ok: false, error: 'Camera nu a fost găsită.' };
    }
    if (room.status !== 'in_game' || !room.game || room.game.phase !== 'game_over') {
      return { ok: false, error: 'Partida încă nu s-a încheiat.' };
    }

    room.game.destroy();
    room.game = null;
    room.status = 'lobby';
    room.lastActivityAt = Date.now();

    // Păstrăm boții adăugați intenționat în lobby (gata pentru revanșă) și eliminăm boții rezultați din abandon + deconectații
    room.players = room.players.filter((p) => {
      if (p.isLobbyBot) {
        p.ready = true;
        p.connected = true;
        return true;
      }
      if (p.isBot || !p.connected) {
        this.playerRoomMap.delete(p.id);
        return false;
      }
      p.ready = false;
      return true;
    });

    if (!room.players.some((p) => !p.isBot)) {
      this.rooms.delete(room.code);
      return { ok: true, deleted: true };
    }

    if (!room.players.some((p) => p.id === room.hostId && !p.isBot)) {
      const nextHuman = room.players.find((p) => !p.isBot);
      if (nextHuman) room.hostId = nextHuman.id;
    }

    return { ok: true, room };
  }

  leaveRoom(playerId) {
    this.clearDisconnectTimer(playerId);
    const code = this.playerRoomMap.get(playerId);
    if (!code) return null;

    const room = this.rooms.get(code);
    this.playerRoomMap.delete(playerId);
    if (!room) return null;

    if (room.status === 'lobby') {
      room.players = room.players.filter((p) => p.id !== playerId);
      // Dacă nu a mai rămas niciun jucător uman în lobby, ștergem camera (inclusiv boții din ea)
      if (!room.players.some((p) => !p.isBot)) {
        this.rooms.delete(code);
        return { code, deleted: true };
      }
      // Resetăm starea ready doar la jucătorii umani când se schimbă componența camerei
      for (const p of room.players) {
        if (!p.isBot) p.ready = false;
      }
      if (room.hostId === playerId) {
        const nextHuman = room.players.find((p) => !p.isBot);
        if (nextHuman) room.hostId = nextHuman.id;
      }
      return { code, room };
    }

    // Dacă părăsește voluntar în timpul jocului, locul și tot progresul lui sunt preluate de un Bot!
    const leavingPlayer = room.players.find((p) => p.id === playerId);
    if (leavingPlayer) {
      leavingPlayer.isBot = true;
      leavingPlayer.connected = false;
      leavingPlayer.socketId = null;
    }

    // Dacă toți jucătorii umani au ieșit definitiv, închidem și curățăm camera
    const anyHumanRemaining = room.players.some((p) => !p.isBot);
    if (!anyHumanRemaining) {
      if (room.game) {
        room.game.destroy();
        room.game = null;
      }
      for (const p of room.players) {
        this.playerRoomMap.delete(p.id);
      }
      this.rooms.delete(code);
      return { code, deleted: true };
    }

    if (room.hostId === playerId) {
      const nextHost = room.players.find((p) => !p.isBot);
      if (nextHost) room.hostId = nextHost.id;
    }

    if (room.game) {
      room.game.convertPlayerToBot(playerId);
    }

    return {
      code,
      room,
      abortedNotice: `${
        leavingPlayer?.nickname || 'Un jucător'
      } a părăsit meciul — Botul a preluat locul și continuă jocul.`,
    };
  }

  handleSocketDisconnect(socketId) {
    for (const [code, room] of this.rooms.entries()) {
      const player = room.players.find((p) => p.socketId === socketId);
      if (!player) continue;

      player.connected = false;

      // Camerele Guest Demo (fără cont) se curăță imediat la închiderea tab-ului pentru zero consum de memorie
      if (room.isGuestDemo) {
        this.leaveRoom(player.id);
        return { code, deleted: true, wasGuestDemo: true };
      }

      if (room.status === 'lobby') {
        // Perioadă de grație scurtă pentru refresh (F5) în lobby
        this.clearDisconnectTimer(player.id);
        const timer = setTimeout(() => {
          this.disconnectTimers.delete(player.id);
          const currentRoom = this.getRoomByPlayer(player.id);
          const currentPlayer = currentRoom?.players.find((p) => p.id === player.id);
          if (currentRoom && currentRoom.status === 'lobby' && currentPlayer && !currentPlayer.connected) {
            const wasPublic = Boolean(currentRoom.isPublic);
            const res = this.leaveRoom(player.id);
            if (res && !res.deleted) {
              this.onRoomUpdated(code);
            }
            if (wasPublic) {
              this.onPublicRoomsChanged();
            }
          }
        }, TIMERS.LOBBY_DISCONNECT_GRACE_MS);
        this.disconnectTimers.set(player.id, timer);
      } else {
        // În timpul jocului, păstrăm locul jucătorului ca să se poată reconecta automat când intră în cont;
        // doar dacă toți jucătorii umani s-au deconectat timp de 15 minute curățăm camera.
        const everyoneOffline = room.players.every((p) => p.isBot || !p.connected);
        if (everyoneOffline) {
          this.clearDisconnectTimer(`room_${code}`);
          const roomTimer = setTimeout(() => {
            this.disconnectTimers.delete(`room_${code}`);
            const r = this.rooms.get(code);
            if (r && r.players.every((p) => p.isBot || !p.connected)) {
              if (r.game) r.game.destroy();
              for (const p of r.players) this.playerRoomMap.delete(p.id);
              this.rooms.delete(code);
            }
          }, 15 * 60 * 1000);
          this.disconnectTimers.set(`room_${code}`, roomTimer);
        }
      }

      return { code, room };
    }
    return null;
  }

  getPublicRoomsList() {
    const list = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic || room.status !== 'lobby') continue;
      const host = room.players.find((p) => p.id === room.hostId) || room.players[0];
      list.push({
        code: room.code,
        roomName: room.roomName || `Masa lui ${host?.nickname || 'Host'}`,
        hostId: room.hostId,
        hostNickname: host?.nickname || 'Host',
        hostAvatarUrl: host?.avatarUrl || null,
        playerCount: room.players.length,
        minPlayers: room.minPlayers,
        maxPlayers: room.maxPlayers,
        isFull: room.players.length >= room.maxPlayers,
        players: room.players.map((p) => ({
          nickname: p.nickname,
          avatarUrl: p.avatarUrl || null,
          isBot: Boolean(p.isBot),
          ready: p.ready,
        })),
        settings: { ...(room.settings || {}) },
        createdAt: room.createdAt,
      });
    }

    list.sort((a, b) => {
      if (a.isFull !== b.isFull) return a.isFull ? 1 : -1;
      return b.createdAt - a.createdAt;
    });

    return list;
  }

  findQuickJoinPublicRoom() {
    const candidates = [];
    for (const room of this.rooms.values()) {
      if (room.isPublic && room.status === 'lobby' && room.players.length < room.maxPlayers) {
        candidates.push(room);
      }
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (b.players.length !== a.players.length) {
        return b.players.length - a.players.length;
      }
      return b.createdAt - a.createdAt;
    });
    return candidates[0];
  }

  getAdminLiveSnapshot() {
    let lobbiesCount = 0;
    let inGameCount = 0;
    let publicRoomsCount = 0;
    let privateRoomsCount = 0;
    let humansInRooms = 0;
    let humansInGame = 0;
    let botsActive = 0;
    let guestDemosActive = 0;
    const rooms = [];

    for (const room of this.rooms.values()) {
      if (room.isGuestDemo) guestDemosActive += 1;
      const isInGame = room.status === 'in_game';
      if (isInGame) inGameCount += 1;
      else lobbiesCount += 1;

      if (room.isPublic) publicRoomsCount += 1;
      else privateRoomsCount += 1;

      const game = room.game;
      const subObj =
        typeof game?.currentSubgame === 'string'
          ? SUBGAMES.find((s) => s.id === game.currentSubgame)
          : game?.currentSubgame || null;

      const players = room.players.map((p) => {
        const isBot = Boolean(p.isBot);
        if (isBot) {
          botsActive += 1;
        } else {
          humansInRooms += 1;
          if (isInGame) humansInGame += 1;
        }
        const seatMeta = game?.seatMeta?.[p.id] || null;
        return {
          id: p.id,
          nickname: p.nickname,
          avatarUrl: p.avatarUrl || null,
          isBot,
          isHost: p.id === room.hostId,
          connected: Boolean(p.connected),
          ready: Boolean(p.ready),
          isAfk: Boolean(seatMeta?.isAfk),
          score: game?.scores?.[p.id] ?? 0,
        };
      });

      rooms.push({
        code: room.code,
        roomName: room.roomName || 'Cameră Rentz',
        status: room.status,
        isPublic: Boolean(room.isPublic),
        isGuestDemo: Boolean(room.isGuestDemo),
        minPlayers: room.minPlayers,
        maxPlayers: room.maxPlayers,
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt || room.createdAt,
        settings: {
          turnSeconds: 30,
          allowBlind: true,
          gamePreset: 'full',
          includeRentzMinus: false,
          requireFullRoom: false,
          ...(room.settings || {}),
        },
        roundNumber: game?.roundNumber || null,
        totalRounds: game?.totalRounds || null,
        phase: game?.phase || null,
        subgameName: subObj?.name || null,
        isBlindRound: Boolean(game?.isBlind),
        players,
      });
    }

    rooms.sort((a, b) => {
      if ((a.status === 'in_game') !== (b.status === 'in_game')) {
        return a.status === 'in_game' ? -1 : 1;
      }
      return b.createdAt - a.createdAt;
    });

    return {
      totalRooms: rooms.length,
      lobbiesCount,
      inGameCount,
      publicRoomsCount,
      privateRoomsCount,
      humansInRooms,
      humansInGame,
      botsActive,
      guestDemosActive,
      rooms,
    };
  }

  serializeRoomForPlayer(room, viewerId) {
    const connectionMap = {};
    for (const p of room.players) {
      connectionMap[p.id] = p.connected;
    }

    return {
      code: room.code,
      hostId: room.hostId,
      isPublic: Boolean(room.isPublic),
      isGuestDemo: Boolean(room.isGuestDemo),
      roomName: room.roomName || 'Cameră Rentz',
      status: room.status,
      minPlayers: room.minPlayers,
      maxPlayers: room.maxPlayers,
      settings: {
        turnSeconds: 30,
        allowBlind: true,
        gamePreset: 'full',
        includeRentzMinus: false,
        requireFullRoom: false,
        ...(room.settings || {}),
      },
      canReady:
        room.status === 'lobby' &&
        room.players.length >= room.minPlayers &&
        room.players.length <= room.maxPlayers,
      players: room.players.map((p, index) => ({
        id: p.id,
        nickname: p.nickname,
        avatarUrl: p.avatarUrl || null,
        isBot: Boolean(p.isBot),
        ready: p.ready,
        connected: p.connected,
        isHost: p.id === room.hostId,
        seatIndex: index,
      })),
      game: room.game ? room.game.getStateForPlayer(viewerId, connectionMap) : null,
    };
  }
}

module.exports = { RoomManager };
