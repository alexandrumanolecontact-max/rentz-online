import {
  createCardElement,
  createFaceDownCardElement,
  getRankLabel,
  getSuitSymbol,
  isRedSuit,
} from './cards.js';
import {
  playCardTapSound,
  playCountdownTick,
  playEmotePopSound,
  playYourTurnAlert,
  triggerTurnVibration,
} from './sound.js';
import {
  animatePlayedCardToTarget,
  clearAllCardAnimations,
  recordHandCardOrigin,
  scheduleTrickCollectSweep,
  spawnFloatingEmoteBubble,
} from './animations.js';

const LOCAL_PREFS_KEY = 'rentz_user_prefs';
const LOCAL_CACHED_USER_KEY = 'rentz_cached_user_v1';
const LOCAL_CACHED_AUTH_CFG_KEY = 'rentz_auth_cfg_v1';
const LOCAL_APP_VERSION_KEY = 'rentz_app_version_v1';

function saveCachedSessionUser(user) {
  try {
    if (!user || !user.id) {
      localStorage.removeItem(LOCAL_CACHED_USER_KEY);
      return;
    }
    localStorage.setItem(
      LOCAL_CACHED_USER_KEY,
      JSON.stringify({
        id: user.id,
        email: user.email || '',
        accountUsername: user.accountUsername || '',
        displayName: user.displayName || null,
        avatarUrl: user.avatarUrl || null,
        isAdmin: Boolean(user.isAdmin),
        cooldownDays: user.cooldownDays || 5,
        displayNameChangedAt: user.displayNameChangedAt || null,
        nextDisplayNameChangeAt: user.nextDisplayNameChangeAt || null,
      })
    );
  } catch {
    // Ignorăm dacă localStorage este plin sau restricționat
  }
}

function loadCachedSessionUser() {
  try {
    const raw = localStorage.getItem(LOCAL_CACHED_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id ? parsed : null;
  } catch {
    return null;
  }
}

function clearAuthBootState() {
  delete document.documentElement.dataset.authBoot;
}

function loadLocalPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || '{}');
    return {
      soundEnabled: parsed.soundEnabled !== false,
      soundVolume: typeof parsed.soundVolume === 'number' ? parsed.soundVolume : 70,
      turnAlert: parsed.turnAlert !== false,
      vibrateOnTurn: parsed.vibrateOnTurn !== false,
      confirmCardPlay: parsed.confirmCardPlay === 'double' ? 'double' : 'single',
      handSort: parsed.handSort === 'desc' ? 'desc' : 'asc',
      smoothAnimations: parsed.smoothAnimations !== false,
      emotesEnabled: parsed.emotesEnabled !== false,
      tableTheme: parsed.tableTheme || 'emerald',
    };
  } catch {
    return {
      soundEnabled: true,
      soundVolume: 70,
      turnAlert: true,
      vibrateOnTurn: true,
      confirmCardPlay: 'single',
      handSort: 'asc',
      smoothAnimations: true,
      emotesEnabled: true,
      tableTheme: 'emerald',
    };
  }
}

const state = {
  user: null, // { id, username, email, preferences }
  isGuestDemo: false,
  accessToken: '',
  room: null,
  publicRooms: [],
  menuMode: 'public',
  publicDraft: {
    isPublic: true,
    maxPlayers: 4,
    requireFullRoom: false,
    turnSeconds: 30,
    allowBlind: true,
    gamePreset: 'full',
    includeRentzMinus: false,
  },
  authConfigured: true,
  inPasswordRecovery: false,
  turnDeadlinePerf: null,
  turnTotalMs: 30000,
  turnIsAfkWarning: false,
  afkStopSecond: 20,
  prefs: loadLocalPrefs(),
  selectedCardId: null,
  lastNotifiedTurnKey: '',
  lastTickSecond: null,
  lastObservedTrickCount: 0,
  prevTrickGroupKey: '',
  prevTrickCardIds: new Set(),
  lastSweptTrickKey: '',
  prevRentzRound: 0,
  prevRentzBoard: null,
  prevRentzTurnPlayerId: null,
  lastDealtHandKey: '',
  lastAnnouncedSubgameKey: '',
};

document.body.dataset.tableTheme = state.prefs.tableTheme;

let turnTickerInterval = null;

let supabaseClient = null;
const socket = window.io({ autoConnect: false });

// Menține serverul cloud activ (ex. Render Free) cât timp jucătorul se află într-un lobby sau meci
setInterval(() => {
  if (state.room) {
    fetch('/api/health').catch(() => {});
  }
}, 4 * 60 * 1000);

// Referințe DOM Ecrane
const screens = {
  auth: document.getElementById('screen-auth'),
  setupName: document.getElementById('screen-setup-name'),
  menu: document.getElementById('screen-menu'),
  lobby: document.getElementById('screen-lobby'),
  game: document.getElementById('screen-game'),
};

const formSetupName = document.getElementById('form-setup-name');
const inputDisplayName = document.getElementById('input-display-name');
const btnSubmitDisplayName = document.getElementById('btn-submit-display-name');
const btnSetupLogout = document.getElementById('btn-setup-logout');

// Referințe DOM Autentificare
const authSetupBanner = document.getElementById('auth-setup-banner');
const authTabs = document.getElementById('auth-tabs');
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');

const formLogin = document.getElementById('form-login');
const loginIdentifier = document.getElementById('login-identifier');
const loginPassword = document.getElementById('login-password');
const btnSubmitLogin = document.getElementById('btn-submit-login');
const btnGotoForgot = document.getElementById('btn-goto-forgot');

const formRegister = document.getElementById('form-register');
const regUsername = document.getElementById('reg-username');
const regEmail = document.getElementById('reg-email');
const regPassword = document.getElementById('reg-password');
const regPasswordConfirm = document.getElementById('reg-password-confirm');
const btnSubmitRegister = document.getElementById('btn-submit-register');

const formForgot = document.getElementById('form-forgot');
const forgotIdentifier = document.getElementById('forgot-identifier');
const btnSubmitForgot = document.getElementById('btn-submit-forgot');
const btnBackToLogin = document.getElementById('btn-back-to-login');

const formResetPassword = document.getElementById('form-reset-password');
const resetNewPassword = document.getElementById('reset-new-password');
const resetConfirmPassword = document.getElementById('reset-confirm-password');
const btnSubmitReset = document.getElementById('btn-submit-reset');
const authGuestDemoBox = document.getElementById('auth-guest-demo-box');
const btnStartGuestDemo = document.getElementById('btn-start-guest-demo');
const gameLayoutEl = document.getElementById('game-layout');
const guestDemoBanner = document.getElementById('guest-demo-banner');
const btnGuestCreateAccount = document.getElementById('btn-guest-create-account');

// Referințe DOM Meniu, Lobby & Joc
const headerUserAvatar = document.getElementById('header-user-avatar');
const onlinePlayersText = document.getElementById('online-players-text');
const displayNickname = document.getElementById('display-nickname');
const btnLogout = document.getElementById('btn-logout');
const tabMenuPublic = document.getElementById('tab-menu-public');
const tabMenuPrivate = document.getElementById('tab-menu-private');
const publicRoomsCountPill = document.getElementById('public-rooms-count-pill');
const menuPublicView = document.getElementById('menu-public-view');
const menuPrivateView = document.getElementById('menu-private-view');
const publicRoomsListEl = document.getElementById('public-rooms-list');
const btnQuickJoinPublic = document.getElementById('btn-quick-join-public');
const btnOpenCreatePublic = document.getElementById('btn-open-create-public');
const modalCreatePublicRoom = document.getElementById('modal-create-public-room');
const formCreatePublicRoom = document.getElementById('form-create-public-room');
const inputPublicRoomName = document.getElementById('public-room-name');
const cfgRequireFullWrap = document.getElementById('cfg-require-full-wrap');
const btnSubmitCreatePublic = document.getElementById('btn-submit-create-public');

const btnCreateRoom = document.getElementById('btn-create-room');
const formJoinRoom = document.getElementById('form-join-room');
const inputRoomCode = document.getElementById('input-room-code');

const btnLeaveLobby = document.getElementById('btn-leave-lobby');
const lobbyVisibilityBadge = document.getElementById('lobby-visibility-badge');
const btnToggleRoomVisibility = document.getElementById('btn-toggle-room-visibility');
const lobbyCountBadge = document.getElementById('lobby-count-badge');
const lobbyRoomTitle = document.getElementById('lobby-room-title');
const lobbyRulesStrip = document.getElementById('lobby-rules-strip');
const lobbyRoomCode = document.getElementById('lobby-room-code');
const lobbyInviteHint = document.getElementById('lobby-invite-hint');
const btnCopyCode = document.getElementById('btn-copy-code');
const lobbyBotsToolbar = document.getElementById('lobby-bots-toolbar');
const btnAddLobbyBot = document.getElementById('btn-add-lobby-bot');
const lobbyPlayersGrid = document.getElementById('lobby-players-grid');
const lobbyStatusMsg = document.getElementById('lobby-status-msg');
const btnToggleReady = document.getElementById('btn-toggle-ready');

const hudRound = document.getElementById('hud-round');
const hudSubgame = document.getElementById('hud-subgame');
const hudBlind = document.getElementById('hud-blind');
const hudBanner = document.getElementById('hud-banner');
const opponentsRing = document.getElementById('opponents-ring');
const tableCenter = document.getElementById('table-center');
const subgameAnnounceOverlay = document.getElementById('subgame-announce-overlay');
const lastTrickBox = document.getElementById('last-trick-box');
const mySeatBar = document.getElementById('my-seat-bar');
const afkResumeBanner = document.getElementById('afk-resume-banner');
const btnResumeAfk = document.getElementById('btn-resume-afk');
const rentzPassRow = document.getElementById('rentz-pass-row');
const btnPassRentz = document.getElementById('btn-pass-rentz');
const doubleTapHint = document.getElementById('double-tap-hint');
const myHandContainer = document.getElementById('my-hand');

const modalScores = document.getElementById('modal-scores');
const scoresModalBody = document.getElementById('scores-modal-body');
const modalRules = document.getElementById('modal-rules');
const modalProfileStats = document.getElementById('modal-profile-stats');
const btnOpenProfileStats = document.getElementById('btn-open-profile-stats');
const statsPlayerTitle = document.getElementById('stats-player-title');
const profileStatsBody = document.getElementById('profile-stats-body');
const modalFriends = document.getElementById('modal-friends');
const btnOpenFriends = document.getElementById('btn-open-friends');
const btnLobbyInviteFriends = document.getElementById('btn-lobby-invite-friends');
const friendsBadgeCount = document.getElementById('friends-badge-count');
const tabFriendsOnlinePill = document.getElementById('tab-friends-online-pill');
const tabFriendsReqPill = document.getElementById('tab-friends-req-pill');
const friendsModalBody = document.getElementById('friends-modal-body');
const modalPublicProfile = document.getElementById('modal-public-profile');
const publicProfileTitle = document.getElementById('public-profile-title');
const publicProfileBody = document.getElementById('public-profile-body');
const btnOpenAdmin = document.getElementById('btn-open-admin');
const modalAdminDashboard = document.getElementById('modal-admin-dashboard');
const btnRefreshAdmin = document.getElementById('btn-refresh-admin');
const adminGeneratedAt = document.getElementById('admin-generated-at');
const adminTabLivePill = document.getElementById('admin-tab-live-pill');
const adminTabUsersPill = document.getElementById('admin-tab-users-pill');
const adminTabMatchesPill = document.getElementById('admin-tab-matches-pill');
const adminTabVersionsPill = document.getElementById('admin-tab-versions-pill');
const adminDashboardBody = document.getElementById('admin-dashboard-body');
const appVersionCorner = document.getElementById('app-version-corner');

function setDisplayedAppVersion(versionStr) {
  if (typeof versionStr !== 'string' || !versionStr.trim()) return;
  const clean = versionStr.trim();
  if (appVersionCorner) {
    appVersionCorner.textContent = clean;
  }
  try {
    localStorage.setItem(LOCAL_APP_VERSION_KEY, clean);
  } catch {
    // Ignorăm dacă localStorage este restricționat
  }
}

try {
  const cachedVer = localStorage.getItem(LOCAL_APP_VERSION_KEY);
  if (cachedVer && appVersionCorner) {
    appVersionCorner.textContent = cachedVer;
  }
} catch {
  // Ignorăm
}
const gameInvitePopup = document.getElementById('game-invite-popup');
const invitePopupAvatar = document.getElementById('invite-popup-avatar');
const invitePopupTitle = document.getElementById('invite-popup-title');
const invitePopupSub = document.getElementById('invite-popup-sub');
const btnAcceptGameInvite = document.getElementById('btn-accept-game-invite');
const btnDeclineGameInvite = document.getElementById('btn-decline-game-invite');
const modalAccountSettings = document.getElementById('modal-account-settings');
const btnOpenAccountSettings = document.getElementById('btn-open-account-settings');
const settingsAccountUsername = document.getElementById('settings-account-username');
const settingsAccountEmail = document.getElementById('settings-account-email');
const settingsCurrentNickname = document.getElementById('settings-current-nickname');
const settingsCooldownBadge = document.getElementById('settings-cooldown-badge');
const settingsCooldownHint = document.getElementById('settings-cooldown-hint');
const formChangeNickname = document.getElementById('form-change-nickname');
const inputSettingsNickname = document.getElementById('input-settings-nickname');
const btnSaveSettingsNickname = document.getElementById('btn-save-settings-nickname');

function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast${isError ? ' error' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4000);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

function renderAvatarHtml(nickname, avatarUrl, size = 'xs', isBot = false) {
  if (avatarUrl && /^https?:\/\//i.test(avatarUrl)) {
    return `<img src="${escapeHtml(
      avatarUrl
    )}" alt="" class="player-avatar player-avatar-${size}" />`;
  }
  if (isBot) {
    return `<span class="player-avatar player-avatar-${size} player-avatar-bot" aria-hidden="true">🤖</span>`;
  }
  const initial = (nickname || '?').trim().charAt(0).toUpperCase() || '?';
  return `<span class="player-avatar player-avatar-${size}">${escapeHtml(initial)}</span>`;
}

function showScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle('active', key === name);
  });
}

function switchAuthView(view) {
  // view: 'login' | 'register' | 'forgot' | 'reset'
  const showTabs = view === 'login' || view === 'register';
  authTabs.classList.toggle('hidden', !showTabs);
  tabLogin.classList.toggle('active', view === 'login');
  tabRegister.classList.toggle('active', view === 'register');

  formLogin.classList.toggle('hidden', view !== 'login');
  formRegister.classList.toggle('hidden', view !== 'register');
  formForgot.classList.toggle('hidden', view !== 'forgot');
  formResetPassword.classList.toggle('hidden', view !== 'reset');
  authGuestDemoBox?.classList.toggle('hidden', !showTabs);
}

function syncGuestDemoBanner() {
  const active = Boolean(state.isGuestDemo);
  guestDemoBanner?.classList.toggle('hidden', !active);
  gameLayoutEl?.classList.toggle('has-guest-banner', active);
}

function renderOnlineCount(count) {
  const n = Math.max(1, Number(count) || 1);
  if (onlinePlayersText) {
    onlinePlayersText.textContent = n === 1 ? '1 jucător online' : `${n} jucători online`;
  }
}

function syncMenuHeader() {
  const name = state.user?.displayName || 'Jucător';
  displayNickname.textContent = name;
  if (headerUserAvatar) {
    headerUserAvatar.innerHTML = renderAvatarHtml(name, state.user?.avatarUrl, 'sm');
  }
  btnOpenAdmin?.classList.toggle('hidden', !state.user?.isAdmin);
  if (state.user?.id) {
    saveCachedSessionUser(state.user);
  }
}

/* ==================== INIȚIALIZARE SUPABASE & SESIUNE ==================== */

function loadCachedAuthConfig() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_CACHED_AUTH_CFG_KEY) || 'null');
    if (parsed?.configured && parsed.supabaseUrl && parsed.supabaseAnonKey) {
      return parsed;
    }
  } catch {
    // Ignorăm cache invalid
  }
  return null;
}

async function fetchFreshAuthConfig() {
  const res = await fetch('/api/auth/config');
  const cfg = await res.json();
  if (cfg?.appVersion) {
    setDisplayedAppVersion(cfg.appVersion);
  }
  if (cfg?.configured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
    try {
      localStorage.setItem(
        LOCAL_CACHED_AUTH_CFG_KEY,
        JSON.stringify({
          configured: true,
          supabaseUrl: cfg.supabaseUrl,
          supabaseAnonKey: cfg.supabaseAnonKey,
        })
      );
    } catch {
      // Ignorăm erori localStorage
    }
  }
  return cfg;
}

async function initAuth() {
  const hashIndicatesRecovery = window.location.hash.includes('type=recovery');
  if (hashIndicatesRecovery) {
    state.inPasswordRecovery = true;
    clearAuthBootState();
  }

  // Dacă utilizatorul este deja logat pe acest telefon/browser, hidratăm instant contul și meniul la 0ms
  const bootMode = document.documentElement.dataset.authBoot || '';
  if (!state.inPasswordRecovery && bootMode === 'menu') {
    const cachedUser = loadCachedSessionUser();
    if (cachedUser?.displayName) {
      state.user = cachedUser;
      syncMenuHeader();
      showScreen('menu');
      clearAuthBootState();
    }
  }

  // Pornim conexiunea WebSocket în paralel ca reconectarea să fie aproape instantanee
  if (!state.inPasswordRecovery && (bootMode === 'menu' || bootMode === 'restoring')) {
    if (!socket.connected) {
      socket.connect();
    }
  }

  try {
    let cfg = loadCachedAuthConfig();
    if (cfg) {
      // Reîmprospătăm în fundal fără a bloca intrarea în cont
      fetchFreshAuthConfig().catch(() => {});
    } else {
      cfg = await fetchFreshAuthConfig();
    }

    state.authConfigured = Boolean(cfg.configured);

    if (!state.authConfigured) {
      saveCachedSessionUser(null);
      clearAuthBootState();
      authSetupBanner.classList.remove('hidden');
      showScreen('auth');
      switchAuthView('login');
      return;
    }

    authSetupBanner.classList.add('hidden');
    supabaseClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        state.inPasswordRecovery = true;
        clearAuthBootState();
        showScreen('auth');
        switchAuthView('reset');
        return;
      }

      if (session?.access_token) {
        state.accessToken = session.access_token;
        if (!state.inPasswordRecovery) {
          connectAuthenticatedSocket(session.access_token);
        }
      } else if (event === 'SIGNED_OUT') {
        saveCachedSessionUser(null);
        clearAuthBootState();
        state.user = null;
        state.accessToken = '';
        state.room = null;
        btnOpenAdmin?.classList.add('hidden');
        modalAdminDashboard?.classList.add('hidden');
        showScreen('auth');
        switchAuthView('login');
      }
    });

    const { data } = await supabaseClient.auth.getSession();
    if (state.inPasswordRecovery) {
      clearAuthBootState();
      showScreen('auth');
      switchAuthView('reset');
      return;
    }

    if (data?.session?.access_token) {
      state.accessToken = data.session.access_token;
      connectAuthenticatedSocket(data.session.access_token);
    } else {
      saveCachedSessionUser(null);
      clearAuthBootState();
      state.user = null;
      showScreen('auth');
      switchAuthView('login');
    }
  } catch {
    if (!state.user) {
      clearAuthBootState();
      showScreen('auth');
      switchAuthView('login');
    }
    showToast('Nu s-a putut încărca configurația serverului.', true);
  }
}

function connectAuthenticatedSocket(accessToken) {
  state.accessToken = accessToken;
  if (!socket.connected) {
    socket.connect();
  } else {
    emitSessionInit();
  }
}

function applyUserPreferences(serverPrefs) {
  if (!serverPrefs || typeof serverPrefs !== 'object') return;
  state.prefs = {
    ...state.prefs,
    ...serverPrefs,
  };
  localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(state.prefs));
  document.body.dataset.tableTheme = state.prefs.tableTheme || 'emerald';
  syncSettingsPreferencesControls();
}

let sessionInitInFlightKey = '';

function emitSessionInit() {
  if (!state.accessToken) return;
  const currentKey = `${socket.id || 'pending'}_${state.accessToken}`;
  if (sessionInitInFlightKey === currentKey) return;
  sessionInitInFlightKey = currentKey;

  socket.emit('session:init', { accessToken: state.accessToken }, (res) => {
    if (sessionInitInFlightKey === currentKey) {
      sessionInitInFlightKey = '';
    }
    clearAuthBootState();
    if (!res || !res.ok) {
      if (res?.authRequired) {
        saveCachedSessionUser(null);
        supabaseClient?.auth.signOut();
        state.user = null;
        showScreen('auth');
        switchAuthView('login');
      }
      return;
    }
    state.isGuestDemo = false;
    syncGuestDemoBanner();
    state.user = res.user;
    if (res.appVersion) {
      setDisplayedAppVersion(res.appVersion);
    }
    saveCachedSessionUser(res.user);
    if (res.user?.preferences) {
      applyUserPreferences(res.user.preferences);
    }

    // La primul login (când display_name nu a fost încă setat), cerem alegerea numelui de jucător
    if (res.needsDisplayName || res.user?.needsDisplayName) {
      inputDisplayName.value = '';
      showScreen('setupName');
      inputDisplayName.focus();
      return;
    }

    syncMenuHeader();
    refreshFriendsData({ silent: true });
    if (typeof res.onlineCount === 'number') {
      renderOnlineCount(res.onlineCount);
    }
    if (Array.isArray(res.publicRooms)) {
      renderPublicRoomsList(res.publicRooms);
    }

    if (res.reconnected && res.room) {
      handleRoomState(res.room);
    } else if (!state.room) {
      showScreen('menu');
      if (state.user?.isAdmin && window.location.hash === '#admin') {
        openAdminDashboardModal();
      }
    }
  });
}

let guestDemoStarting = false;
let guestDemoDisconnectedDuringMatch = false;

function waitForSocketConnection(timeoutMs = 12000) {
  if (socket.connected) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
      resolve(ok);
    };
    const onConnect = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.on('connect', onConnect);
    socket.on('connect_error', onError);
    socket.connect();
  });
}

async function startGuestDemoMatch(triggerBtn = null) {
  if (guestDemoStarting) return;
  guestDemoStarting = true;
  const btn = triggerBtn || btnStartGuestDemo;
  const prevText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Se pregătește masa...';
  }
  if (btnStartGuestDemo && btnStartGuestDemo !== btn) {
    btnStartGuestDemo.disabled = true;
  }

  try {
    const connected = await waitForSocketConnection(12000);
    if (!connected) {
      showToast('Nu s-a putut contacta serverul. Verifică conexiunea și încearcă din nou.', true);
      return;
    }

    await new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        showToast('Serverul răspunde greu. Încearcă din nou în câteva secunde.', true);
        resolve();
      }, 12000);

      socket.emit('session:start_guest_demo', {}, (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!res || !res.ok || !res.room || !res.guestUser) {
          showToast(res?.error || 'Nu s-a putut porni meciul Demo.', true);
          resolve();
          return;
        }
        clearAuthBootState();
        guestDemoDisconnectedDuringMatch = false;
        state.isGuestDemo = true;
        state.accessToken = '';
        state.user = res.guestUser;
        state.lastAnnouncedSubgameKey = '';
        hideSubgameAnnouncement({ immediate: true });
        if (res.appVersion) {
          setDisplayedAppVersion(res.appVersion);
        }
        syncGuestDemoBanner();
        handleRoomState(res.room);
        showToast('Mod Demo pornit! Joci cu 2 Boți inteligenți — tu alegi primul joc.', false);
        resolve();
      });
    });
  } finally {
    guestDemoStarting = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevText;
    }
    if (btnStartGuestDemo && btnStartGuestDemo !== btn) {
      btnStartGuestDemo.disabled = false;
    }
  }
}

function exitGuestDemo({ targetAuthView = 'login', focusRegister = false, emitLeave = true } = {}) {
  if (emitLeave && socket.connected) {
    socket.emit('room:leave', {});
  }
  modalScores?.classList.add('hidden');
  modalRules?.classList.add('hidden');
  modalAccountSettings?.classList.add('hidden');
  guestDemoDisconnectedDuringMatch = false;
  state.isGuestDemo = false;
  state.user = null;
  state.room = null;
  state.lastAnnouncedSubgameKey = '';
  syncGuestDemoBanner();
  hideSubgameAnnouncement({ immediate: true });
  stopTurnTicker();
  clearAllCardAnimations();
  showScreen('auth');
  switchAuthView(targetAuthView);
  if (focusRegister) {
    setTimeout(() => regUsername?.focus(), 60);
  }
}

btnStartGuestDemo?.addEventListener('click', () => {
  startGuestDemoMatch(btnStartGuestDemo);
});

btnGuestCreateAccount?.addEventListener('click', () => {
  exitGuestDemo({ targetAuthView: 'register', focusRegister: true });
});

socket.on('connect', () => {
  sessionInitInFlightKey = '';
  if (state.accessToken && !state.inPasswordRecovery) {
    emitSessionInit();
  } else if (state.isGuestDemo && guestDemoDisconnectedDuringMatch) {
    exitGuestDemo({ targetAuthView: 'login', emitLeave: false });
    showToast('Conexiunea s-a întrerupt și meciul Demo s-a închis. Poți porni unul nou oricând!', false);
  }
});

socket.on('disconnect', () => {
  sessionInitInFlightKey = '';
  if (state.isGuestDemo && state.room) {
    guestDemoDisconnectedDuringMatch = true;
  }
});

socket.on('room:state', (roomPayload) => {
  handleRoomState(roomPayload);
});

socket.on('rooms:public_list', (rooms) => {
  renderPublicRoomsList(rooms);
});

socket.on('presence:online_count', (data) => {
  if (typeof data?.count === 'number') {
    renderOnlineCount(data.count);
  }
});

socket.on('room:emote', (payload) => {
  if (!payload?.playerId || !payload?.emoji) return;
  if (state.prefs.emotesEnabled === false) return;
  const inLobby = state.room?.status === 'lobby';
  spawnFloatingEmoteBubble({
    playerId: payload.playerId,
    myUserId: state.user?.id,
    emoji: payload.emoji,
    inLobby,
  });
  if (state.prefs.soundEnabled) {
    playEmotePopSound((state.prefs.soundVolume ?? 70) / 100);
  }
});

socket.on('room:kicked', (payload) => {
  state.room = null;
  state.lastAnnouncedSubgameKey = '';
  hideSubgameAnnouncement({ immediate: true });
  stopTurnTicker();
  syncMenuHeader();
  showScreen('menu');
  showToast(payload?.message || 'Ai fost scos din lobby.', true);
});

function handleRoomState(room) {
  state.room = room;
  if (room?.isGuestDemo) {
    state.isGuestDemo = true;
  }
  syncGuestDemoBanner();
  if (room.notice) {
    showToast(room.notice, false);
  }
  if (room.status === 'lobby') {
    state.lastAnnouncedSubgameKey = '';
    hideSubgameAnnouncement({ immediate: true });
    stopTurnTicker();
    clearAllCardAnimations();
    renderLobby(room);
    showScreen('lobby');
  } else if (room.status === 'in_game' && room.game) {
    syncTurnTimerFromGame(room.game);
    renderGame(room);
    showScreen('game');
    if (!modalScores.classList.contains('hidden')) {
      renderScoresModal(room.game);
    }
  }
}

function stopTurnTicker() {
  state.turnDeadlinePerf = null;
  if (turnTickerInterval) {
    clearInterval(turnTickerInterval);
    turnTickerInterval = null;
  }
}

function syncTurnTimerFromGame(g) {
  if (typeof g.turnRemainingMs === 'number' && g.turnTotalMs) {
    state.turnDeadlinePerf = performance.now() + g.turnRemainingMs;
    state.turnTotalMs = g.turnTotalMs;
    state.turnIsAfkWarning = Boolean(g.turnIsAfkWarning);
    state.afkStopSecond = typeof g.afkStopSecond === 'number' ? g.afkStopSecond : 20;
    if (!turnTickerInterval) {
      turnTickerInterval = setInterval(updateLiveTurnTimerDOM, 200);
    }
  } else {
    stopTurnTicker();
  }
}

function getTurnTimerSnapshot() {
  if (state.turnDeadlinePerf === null) return null;
  const remMs = Math.max(0, state.turnDeadlinePerf - performance.now());
  const secs = Math.ceil(remMs / 1000);
  const displaySecs = remMs <= 50 ? 0 : secs;
  const pct = Math.max(0, Math.min(100, (remMs / (state.turnTotalMs || 30000)) * 100));
  const stopSec = state.afkStopSecond ?? 20;
  let tone = '';
  if (state.turnIsAfkWarning) {
    tone = displaySecs <= stopSec + 3 ? 'urgent' : 'warn';
  } else {
    tone = displaySecs <= 5 ? 'urgent' : displaySecs <= 10 ? 'warn' : '';
  }
  const label = state.turnIsAfkWarning
    ? `⏱ ${displaySecs}s (AFK la ${stopSec}s)`
    : `⏱ ${displaySecs}s`;
  return { displaySecs, pct, tone, label };
}

function updateLiveTurnTimerDOM() {
  const snap = getTurnTimerSnapshot();
  if (!snap) return;

  document.querySelectorAll('.js-turn-timer-pill').forEach((pill) => {
    pill.textContent = snap.label;
    pill.className = `turn-timer-pill js-turn-timer-pill${snap.tone ? ` ${snap.tone}` : ''}`;
  });

  const fill = document.getElementById('active-turn-progress-fill');
  if (fill) {
    fill.style.width = `${snap.pct}%`;
    fill.className = `turn-progress-fill${snap.tone ? ` ${snap.tone}` : ''}`;
  }

  // Bip discret în ultimele 5 secunde dacă este rândul meu
  const g = state.room?.game;
  if (
    g &&
    g.currentTurnPlayerId === state.user?.id &&
    state.prefs.soundEnabled &&
    state.prefs.turnAlert &&
    snap.displaySecs >= 1 &&
    snap.displaySecs <= 5 &&
    state.lastTickSecond !== snap.displaySecs
  ) {
    state.lastTickSecond = snap.displaySecs;
    playCountdownTick((state.prefs.soundVolume ?? 70) / 100);
  }
}

/* ==================== EVENIMENTE AUTENTIFICARE ==================== */

tabLogin.addEventListener('click', () => switchAuthView('login'));
tabRegister.addEventListener('click', () => switchAuthView('register'));
btnGotoForgot.addEventListener('click', () => switchAuthView('forgot'));
btnBackToLogin.addEventListener('click', () => switchAuthView('login'));

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  btnSubmitLogin.disabled = true;
  try {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: loginIdentifier.value.trim(),
        password: loginPassword.value,
      }),
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Autentificare eșuată.', true);
      return;
    }

    state.user = data.user;
    saveCachedSessionUser(data.user);
    loginPassword.value = '';
    if (supabaseClient && data.session) {
      await supabaseClient.auth.setSession(data.session);
    }
    connectAuthenticatedSocket(data.session.access_token);
  } catch {
    showToast('Eroare de conexiune la autentificare.', true);
  } finally {
    btnSubmitLogin.disabled = false;
  }
});

formRegister.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (regPassword.value !== regPasswordConfirm.value) {
    showToast('Parolele introduse nu coincid!', true);
    return;
  }

  btnSubmitRegister.disabled = true;
  try {
    const resp = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: regUsername.value.trim(),
        email: regEmail.value.trim(),
        password: regPassword.value,
        redirectTo: `${window.location.origin}/`,
      }),
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Înregistrare eșuată.', true);
      return;
    }

    const createdUsername = regUsername.value.trim();
    regUsername.value = '';
    regEmail.value = '';
    regPassword.value = '';
    regPasswordConfirm.value = '';

    if (data.needsEmailConfirmation) {
      showToast(
        'Cont creat! Verifică adresa de email pentru confirmare, apoi autentifică-te.',
        false
      );
    } else {
      showToast(
        'Contul a fost creat cu succes! Autentifică-te acum pentru a-ți alege numele de jucător.',
        false
      );
    }

    loginIdentifier.value = createdUsername;
    switchAuthView('login');
    loginPassword.focus();
  } catch {
    showToast('Eroare de conexiune la înregistrare.', true);
  } finally {
    btnSubmitRegister.disabled = false;
  }
});

formSetupName.addEventListener('submit', async (e) => {
  e.preventDefault();
  const chosen = inputDisplayName.value.trim().replace(/\s+/g, ' ');
  if (chosen.length < 2) {
    showToast('Numele de jucător trebuie să aibă cel puțin 2 caractere.', true);
    return;
  }

  btnSubmitDisplayName.disabled = true;
  try {
    const resp = await fetch('/api/auth/display-name', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.accessToken}`,
      },
      body: JSON.stringify({ displayName: chosen }),
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Nu s-a putut salva numele de jucător.', true);
      return;
    }

    state.user = data.user;
    showToast(`Numele tău de jucător (${data.user.displayName}) a fost salvat!`, false);
    emitSessionInit();
  } catch {
    showToast('Eroare de conexiune la salvarea numelui.', true);
  } finally {
    btnSubmitDisplayName.disabled = false;
  }
});

async function performLogout() {
  saveCachedSessionUser(null);
  clearAuthBootState();
  if (socket.connected) {
    socket.emit('session:logout', {});
  }
  if (supabaseClient) {
    try {
      await supabaseClient.auth.signOut();
    } catch {
      // Ignorăm erorile de rețea la deconectare
    }
  }
  state.isGuestDemo = false;
  syncGuestDemoBanner();
  state.user = null;
  state.accessToken = '';
  state.room = null;
  state.lastAnnouncedSubgameKey = '';
  hideSubgameAnnouncement({ immediate: true });
  btnOpenAdmin?.classList.add('hidden');
  modalAdminDashboard?.classList.add('hidden');
  showScreen('auth');
  switchAuthView('login');
}

btnSetupLogout.addEventListener('click', performLogout);

formForgot.addEventListener('submit', async (e) => {
  e.preventDefault();
  btnSubmitForgot.disabled = true;
  try {
    const resp = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: forgotIdentifier.value.trim(),
        redirectTo: `${window.location.origin}/`,
      }),
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Nu s-a putut trimite emailul de resetare.', true);
      return;
    }
    showToast(data.message, false);
    forgotIdentifier.value = '';
    switchAuthView('login');
  } catch {
    showToast('Eroare de conexiune.', true);
  } finally {
    btnSubmitForgot.disabled = false;
  }
});

formResetPassword.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (resetNewPassword.value.length < 6) {
    showToast('Parola nouă trebuie să aibă cel puțin 6 caractere.', true);
    return;
  }
  if (resetNewPassword.value !== resetConfirmPassword.value) {
    showToast('Parolele nu coincid!', true);
    return;
  }
  if (!supabaseClient) return;

  btnSubmitReset.disabled = true;
  try {
    const { error } = await supabaseClient.auth.updateUser({
      password: resetNewPassword.value,
    });
    if (error) {
      showToast(error.message || 'Nu s-a putut actualiza parola.', true);
      return;
    }

    state.inPasswordRecovery = false;
    resetNewPassword.value = '';
    resetConfirmPassword.value = '';
    window.history.replaceState({}, document.title, window.location.pathname);
    showToast('Parola a fost schimbată cu succes!', false);

    const { data } = await supabaseClient.auth.getSession();
    if (data?.session?.access_token) {
      connectAuthenticatedSocket(data.session.access_token);
    } else {
      switchAuthView('login');
    }
  } catch {
    showToast('Eroare la salvarea noii parole.', true);
  } finally {
    btnSubmitReset.disabled = false;
  }
});

btnLogout.addEventListener('click', performLogout);

/* ==================== ECRAN 2: MENIU CAMERE (PUBLIC & PRIVAT) ==================== */

function switchMenuMode(mode) {
  state.menuMode = mode === 'private' ? 'private' : 'public';
  const isPub = state.menuMode === 'public';
  tabMenuPublic?.classList.toggle('active', isPub);
  tabMenuPrivate?.classList.toggle('active', !isPub);
  menuPublicView?.classList.toggle('hidden', !isPub);
  menuPrivateView?.classList.toggle('hidden', isPub);

  if (isPub && socket.connected) {
    socket.emit('rooms:list_public', {}, (res) => {
      if (res?.ok && Array.isArray(res.rooms)) {
        renderPublicRoomsList(res.rooms);
      }
    });
  }
}

tabMenuPublic?.addEventListener('click', () => switchMenuMode('public'));
tabMenuPrivate?.addEventListener('click', () => switchMenuMode('private'));

function buildRoomRulesChipsHtml(settings = {}, minPlayers = 3, maxPlayers = 6) {
  const playersLabel =
    minPlayers === maxPlayers
      ? `👥 Fix ${maxPlayers} jucători`
      : `👥 ${minPlayers}–${maxPlayers} jucători`;
  const turnSec = settings.turnSeconds || 30;
  const turnIcon = turnSec <= 15 ? '⚡' : turnSec <= 20 ? '🏃' : turnSec >= 45 ? '☕' : '⏱️';

  if (settings.gamePreset === 'totals_blind') {
    return `
      <span class="room-rule-chip accent">${escapeHtml(playersLabel)}</span>
      <span class="room-rule-chip">${turnIcon} ${turnSec}s / mutare</span>
      <span class="room-rule-chip accent">🔥 Doar Totale ± (2 jocuri / jucător)</span>
      <span class="room-rule-chip">🔥 Ambele pe 2× (Nevăzute)</span>
    `;
  }

  if (settings.gamePreset === 'rentz_only') {
    return `
      <span class="room-rule-chip accent">${escapeHtml(playersLabel)}</span>
      <span class="room-rule-chip">${turnIcon} ${turnSec}s / mutare</span>
      <span class="room-rule-chip accent">★ Doar Rentz (2× Plus + 2× Minus)</span>
      <span class="room-rule-chip">🏆 Clasic ±400 / ±200 / ±100</span>
    `;
  }

  const blindLabel =
    settings.allowBlind !== false ? '🔥 Nevăzute ×2 Permis' : '👁️ Doar Pe Văzute (×1)';
  const hasRentzMinus = settings.gamePreset !== 'short' && Boolean(settings.includeRentzMinus);
  const presetLabel =
    settings.gamePreset === 'short'
      ? '⚡ Scurt (5 jocuri)'
      : hasRentzMinus
      ? '🃏 Complet (10 jocuri)'
      : '🃏 Complet (9 jocuri)';
  const extraChipHtml = hasRentzMinus
    ? '<span class="room-rule-chip accent">★− +Rentz Minus</span>'
    : '';

  return `
    <span class="room-rule-chip accent">${escapeHtml(playersLabel)}</span>
    <span class="room-rule-chip">${turnIcon} ${turnSec}s / mutare</span>
    <span class="room-rule-chip">${escapeHtml(blindLabel)}</span>
    <span class="room-rule-chip">${escapeHtml(presetLabel)}</span>
    ${extraChipHtml}
  `;
}

function joinRoomByCode(code) {
  socket.emit('room:join', { code }, (res) => {
    if (!res || !res.ok) {
      showToast(res?.error || 'Nu s-a putut intra în cameră.', true);
      return;
    }
    inputRoomCode.value = '';
    handleRoomState(res.room);
  });
}

function renderPublicRoomsList(rooms) {
  state.publicRooms = Array.isArray(rooms) ? rooms : [];
  if (publicRoomsCountPill) {
    publicRoomsCountPill.textContent = String(state.publicRooms.length);
  }
  if (!publicRoomsListEl) return;

  if (state.publicRooms.length === 0) {
    publicRoomsListEl.innerHTML = `
      <div class="public-empty-state">
        <div class="public-empty-icon">🃏</div>
        <strong>Nicio cameră publică deschisă momentan</strong>
        <p>Fii primul care deschide o masă publică — ceilalți jucători online o vor vedea instant aici!</p>
      </div>
    `;
    return;
  }

  publicRoomsListEl.innerHTML = state.publicRooms
    .map((r) => {
      const avatarsHtml = (r.players || [])
        .map((p) => renderAvatarHtml(p.nickname, p.avatarUrl, 'xs', Boolean(p.isBot)))
        .join('');
      const joinBtnHtml = r.isFull
        ? `<button type="button" class="btn btn-ghost btn-sm" disabled>Masă plină</button>`
        : `<button type="button" class="btn btn-primary btn-sm js-join-public-btn" data-code="${escapeHtml(
            r.code
          )}">Intră în Lobby →</button>`;

      return `
        <article class="public-room-card">
          <div class="public-room-main">
            <div class="public-room-top">
              <span class="public-room-title">${escapeHtml(r.roomName)}</span>
              <span class="public-room-host">
                Gazdă: ${renderAvatarHtml(r.hostNickname, r.hostAvatarUrl, 'xxs')}
                <strong>${escapeHtml(r.hostNickname)}</strong>
              </span>
            </div>
            <div class="public-room-tags">
              ${buildRoomRulesChipsHtml(r.settings, r.minPlayers, r.maxPlayers)}
            </div>
          </div>
          <div class="public-room-right">
            <div class="public-room-seats">
              <div class="public-avatars-stack">${avatarsHtml}</div>
              <span class="public-seats-count">${r.playerCount} / ${r.maxPlayers} jucători</span>
            </div>
            ${joinBtnHtml}
          </div>
        </article>
      `;
    })
    .join('');

  publicRoomsListEl.querySelectorAll('.js-join-public-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.getAttribute('data-code');
      if (code) joinRoomByCode(code);
    });
  });
}

function syncPublicDraftModalUI() {
  const d = state.publicDraft;
  const bindGroup = (id, curVal) => {
    document.querySelectorAll(`#${id} .cfg-pill-btn`).forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-val') === String(curVal));
    });
  };
  bindGroup('cfg-max-players', d.maxPlayers);
  bindGroup('cfg-require-full', d.requireFullRoom);
  bindGroup('cfg-turn-seconds', d.turnSeconds);
  bindGroup('cfg-allow-blind', d.allowBlind);
  bindGroup('cfg-game-preset', d.gamePreset);
  bindGroup('cfg-include-rentz-minus', d.includeRentzMinus);

  if (cfgRequireFullWrap) {
    cfgRequireFullWrap.classList.toggle('hidden', d.maxPlayers <= 3);
  }
  const allowBlindWrap = document.getElementById('cfg-allow-blind-wrap');
  if (allowBlindWrap) {
    allowBlindWrap.classList.toggle(
      'hidden',
      d.gamePreset === 'totals_blind' || d.gamePreset === 'rentz_only'
    );
  }
  const includeRentzMinusWrap = document.getElementById('cfg-include-rentz-minus-wrap');
  if (includeRentzMinusWrap) {
    includeRentzMinusWrap.classList.toggle('hidden', d.gamePreset !== 'full');
  }
}

function initPublicConfiguratorPills() {
  document.querySelectorAll('#cfg-max-players .cfg-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.publicDraft.maxPlayers = Number(btn.getAttribute('data-val')) || 4;
      if (state.publicDraft.maxPlayers <= 3) {
        state.publicDraft.requireFullRoom = false;
      }
      syncPublicDraftModalUI();
    });
  });

  document.querySelectorAll('#cfg-require-full .cfg-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.publicDraft.requireFullRoom = btn.getAttribute('data-val') === 'true';
      syncPublicDraftModalUI();
    });
  });

  document.querySelectorAll('#cfg-turn-seconds .cfg-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.publicDraft.turnSeconds = Number(btn.getAttribute('data-val')) || 30;
      syncPublicDraftModalUI();
    });
  });

  document.querySelectorAll('#cfg-allow-blind .cfg-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.publicDraft.allowBlind = btn.getAttribute('data-val') !== 'false';
      syncPublicDraftModalUI();
    });
  });

  document.querySelectorAll('#cfg-game-preset .cfg-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-val');
      state.publicDraft.gamePreset =
        val === 'rentz_only'
          ? 'rentz_only'
          : val === 'totals_blind'
          ? 'totals_blind'
          : val === 'short'
          ? 'short'
          : 'full';
      syncPublicDraftModalUI();
    });
  });

  document.querySelectorAll('#cfg-include-rentz-minus .cfg-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.publicDraft.includeRentzMinus = btn.getAttribute('data-val') === 'true';
      syncPublicDraftModalUI();
    });
  });
}

initPublicConfiguratorPills();

function openRoomConfiguratorModal(isPublicMode) {
  state.publicDraft.isPublic = Boolean(isPublicMode);
  const modalTitleEl = document.getElementById('create-room-modal-title');
  if (modalTitleEl) {
    modalTitleEl.textContent = isPublicMode
      ? '🌐 Creează Lobby Public'
      : '🔒 Creează Cameră Privată';
  }
  if (btnSubmitCreatePublic) {
    btnSubmitCreatePublic.textContent = isPublicMode
      ? '🌐 Deschide Lobby-ul Public'
      : '🔒 Creează Camera Privată';
  }
  if (inputPublicRoomName) {
    inputPublicRoomName.value = '';
    inputPublicRoomName.placeholder = `Masa lui ${state.user?.displayName || 'Jucător'}`;
  }
  syncPublicDraftModalUI();
  modalCreatePublicRoom?.classList.remove('hidden');
}

btnOpenCreatePublic?.addEventListener('click', () => {
  openRoomConfiguratorModal(true);
});

formCreatePublicRoom?.addEventListener('submit', (e) => {
  e.preventDefault();
  btnSubmitCreatePublic.disabled = true;
  const isPub = Boolean(state.publicDraft.isPublic);
  const options = {
    isPublic: isPub,
    roomName: inputPublicRoomName?.value.trim() || '',
    maxPlayers: state.publicDraft.maxPlayers,
    requireFullRoom: state.publicDraft.maxPlayers > 3 ? state.publicDraft.requireFullRoom : false,
    turnSeconds: state.publicDraft.turnSeconds,
    allowBlind:
      state.publicDraft.gamePreset === 'rentz_only'
        ? false
        : state.publicDraft.gamePreset === 'totals_blind'
        ? true
        : state.publicDraft.allowBlind,
    gamePreset: state.publicDraft.gamePreset,
    includeRentzMinus:
      state.publicDraft.gamePreset === 'full' && Boolean(state.publicDraft.includeRentzMinus),
  };
  socket.emit('room:create', { options }, (res) => {
    btnSubmitCreatePublic.disabled = false;
    if (!res || !res.ok) {
      showToast(
        res?.error ||
          (isPub ? 'Nu s-a putut crea lobby-ul public.' : 'Nu s-a putut crea camera privată.'),
        true
      );
      return;
    }
    modalCreatePublicRoom?.classList.add('hidden');
    handleRoomState(res.room);
  });
});

btnQuickJoinPublic?.addEventListener('click', () => {
  btnQuickJoinPublic.disabled = true;
  socket.emit('room:quick_join', {}, (res) => {
    btnQuickJoinPublic.disabled = false;
    if (!res || !res.ok) {
      showToast(res?.error || 'Nu există momentan camere publice deschise.', true);
      return;
    }
    handleRoomState(res.room);
  });
});

btnCreateRoom.addEventListener('click', () => {
  openRoomConfiguratorModal(false);
});

inputRoomCode.addEventListener('input', () => {
  inputRoomCode.value = inputRoomCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

formJoinRoom.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = inputRoomCode.value.trim().toUpperCase();
  if (!code) {
    showToast('Introdu codul de invitație!', true);
    return;
  }
  joinRoomByCode(code);
});

/* ==================== ECRAN 3: LOBBY ==================== */

btnToggleRoomVisibility?.addEventListener('click', () => {
  if (!state.room) return;
  const nextPublic = !state.room.isPublic;
  socket.emit('room:update_settings', { updates: { isPublic: nextPublic } }, (res) => {
    if (!res || !res.ok) {
      showToast(res?.error || 'Nu s-a putut schimba vizibilitatea camerei.', true);
      return;
    }
    showToast(
      nextPublic
        ? 'Camera este acum PUBLICĂ și apare în lista tuturor jucătorilor!'
        : 'Camera este acum PRIVATĂ (acces doar cu cod de invitație).'
    );
  });
});

btnCopyCode.addEventListener('click', async () => {
  if (!state.room) return;
  try {
    await navigator.clipboard.writeText(state.room.code);
    btnCopyCode.textContent = 'Copiat! ✓';
    setTimeout(() => {
      btnCopyCode.textContent = 'Copiază codul';
    }, 1800);
  } catch {
    showToast(`Codul camerei este: ${state.room.code}`);
  }
});

btnLeaveLobby.addEventListener('click', () => {
  socket.emit('room:leave', {}, () => {
    state.room = null;
    syncMenuHeader();
    showScreen('menu');
  });
});

btnAddLobbyBot?.addEventListener('click', () => {
  btnAddLobbyBot.disabled = true;
  socket.emit('room:add_bot', {}, (res) => {
    btnAddLobbyBot.disabled = false;
    if (!res || !res.ok) {
      showToast(res?.error || 'Nu s-a putut adăuga botul.', true);
    }
  });
});

btnToggleReady.addEventListener('click', () => {
  socket.emit('room:ready', {}, (res) => {
    if (res && !res.ok) {
      showToast(res.error || 'Nu s-a putut schimba starea Ready.', true);
    }
  });
});

function renderLobby(room) {
  const myId = state.user?.id;
  const amIHost = room.hostId === myId;

  lobbyRoomCode.textContent = room.code;
  if (lobbyRoomTitle) {
    lobbyRoomTitle.textContent = room.roomName || 'Masa de Joc';
  }
  if (lobbyRulesStrip) {
    lobbyRulesStrip.innerHTML = buildRoomRulesChipsHtml(
      room.settings || {},
      room.minPlayers,
      room.maxPlayers
    );
  }
  if (lobbyVisibilityBadge) {
    lobbyVisibilityBadge.textContent = room.isPublic ? '🌐 Cameră Publică' : '🔒 Cameră Privată';
    lobbyVisibilityBadge.classList.toggle('is-public', Boolean(room.isPublic));
  }
  if (btnToggleRoomVisibility) {
    btnToggleRoomVisibility.classList.toggle('hidden', !amIHost);
    btnToggleRoomVisibility.textContent = room.isPublic ? '🔒 Fă Privată' : '🌐 Fă Publică';
  }
  if (lobbyInviteHint) {
    lobbyInviteHint.textContent = room.isPublic
      ? 'Această masă apare live în lista de Camere Publice — poți trimite și codul direct prietenilor.'
      : 'Cameră privată — trimite acest cod doar prietenilor ca să intre în lobby.';
  }

  const countSuffix =
    room.minPlayers === room.maxPlayers
      ? `(fix ${room.maxPlayers})`
      : `(minim ${room.minPlayers})`;
  lobbyCountBadge.textContent = `Jucători: ${room.players.length} / ${room.maxPlayers} ${countSuffix}`;

  if (lobbyBotsToolbar) {
    lobbyBotsToolbar.classList.toggle('hidden', !amIHost);
  }
  if (btnAddLobbyBot) {
    const isFull = room.players.length >= room.maxPlayers;
    btnAddLobbyBot.disabled = isFull;
    btnAddLobbyBot.textContent = isFull ? 'Masă completă' : '🤖 + Adaugă Bot';
  }

  lobbyPlayersGrid.innerHTML = '';
  for (let i = 0; i < room.maxPlayers; i++) {
    const p = room.players[i];
    const seat = document.createElement('div');

    if (p) {
      seat.className = `lobby-seat${p.ready ? ' ready' : ''}`;
      seat.dataset.lobbySeatId = p.id;
      const isMe = p.id === myId;
      const kickTitle = p.isBot ? 'Elimină Botul' : 'Elimină din lobby';
      const kickBtnHtml =
        amIHost && !isMe
          ? `<button type="button" class="btn-kick-seat js-kick-player" data-player-id="${escapeHtml(
              p.id
            )}" title="${kickTitle}">✕</button>`
          : '';
      seat.innerHTML = `
        <div class="seat-user">
          ${renderAvatarHtml(p.nickname, p.avatarUrl, 'md', Boolean(p.isBot))}
          ${
            !isMe && !p.isBot
              ? `<button type="button" class="seat-name btn-profile-link js-view-player-profile" data-user-id="${escapeHtml(
                  p.id
                )}" title="Vezi profilul jucătorului">${escapeHtml(p.nickname)}</button>`
              : `<span class="seat-name">${escapeHtml(p.nickname)}${isMe ? ' (Tu)' : ''}</span>`
          }
          ${p.isHost ? '<span class="tag-badge">Host</span>' : ''}
          ${p.isBot ? '<span class="mini-chip bot-chip">Smart AI</span>' : ''}
        </div>
        <div class="lobby-seat-actions">
          <span class="ready-pill ${p.ready ? 'is-ready' : 'not-ready'}">
            ${p.ready ? '✓ Ready' : 'În așteptare'}
          </span>
          ${kickBtnHtml}
        </div>
      `;
    } else {
      seat.className = 'lobby-seat empty';
      const slotHint =
        i < room.minPlayers ? 'Se așteaptă jucător...' : 'Loc disponibil (opțional)';
      seat.innerHTML = `<span>Locul ${i + 1} — ${slotHint}</span>`;
    }

    lobbyPlayersGrid.appendChild(seat);
  }

  lobbyPlayersGrid.querySelectorAll('.js-view-player-profile').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-user-id');
      if (uid) openPublicPlayerProfileModal(uid);
    });
  });

  lobbyPlayersGrid.querySelectorAll('.js-kick-player').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetPlayerId = btn.getAttribute('data-player-id');
      if (!targetPlayerId) return;
      socket.emit('room:kick', { targetPlayerId }, (res) => {
        if (res && !res.ok) {
          showToast(res.error || 'Nu s-a putut elimina jucătorul.', true);
        }
      });
    });
  });

  const me = room.players.find((p) => p.id === myId);
  const readyCount = room.players.filter((p) => p.ready).length;

  if (!room.canReady) {
    const needed = room.minPlayers - room.players.length;
    const minMaxHint =
      room.minPlayers === room.maxPlayers
        ? `masă de fix ${room.maxPlayers} jucători`
        : `minim ${room.minPlayers}, maxim ${room.maxPlayers}`;
    lobbyStatusMsg.textContent = `Mai trebuie cel puțin ${needed} ${
      needed === 1 ? 'jucător' : 'jucători'
    } în lobby pentru a activa butonul Ready (${minMaxHint}).`;
    btnToggleReady.disabled = true;
    btnToggleReady.classList.remove('is-ready');
    btnToggleReady.textContent = 'Sunt Gata (Ready)';
  } else {
    lobbyStatusMsg.textContent = `Ready: ${readyCount} / ${room.players.length} jucători — când toți sunt Ready, jocul începe automat!`;
    btnToggleReady.disabled = false;
    if (me && me.ready) {
      btnToggleReady.classList.add('is-ready');
      btnToggleReady.textContent = 'Ești Ready ✓ (Anulează)';
    } else {
      btnToggleReady.classList.remove('is-ready');
      btnToggleReady.textContent = 'Sunt Gata (Ready)';
    }
  }
}

/* ==================== ECRAN 4: JOCUL RENTZ ==================== */

function getRotatedPlayers(players, myId) {
  const myIndex = players.findIndex((p) => p.id === myId);
  if (myIndex === -1) return players;
  return [...players.slice(myIndex), ...players.slice(0, myIndex)];
}

function formatSigned(val) {
  if (val > 0) return `+${val}`;
  return `${val}`;
}

function renderCapturedBadges(p, subgame) {
  if (!subgame || subgame.mode !== 'tricks') {
    if (p.rentzPlace) {
      const placeClass =
        subgame?.type === 'negative'
          ? p.rentzPlace <= 3
            ? 'danger-chip'
            : ''
          : 'good-chip';
      return `<span class="mini-chip${placeClass ? ` ${placeClass}` : ''}">Locul ${p.rentzPlace}</span>`;
    }
    return '';
  }

  const id = subgame.id;
  const badges = [];

  if (id === 'whist' || id === 'totals_plus') {
    badges.push(
      `<span class="mini-chip${p.tricksWon > 0 ? ' good-chip' : ''}">Mâini: ${p.tricksWon}</span>`
    );
  } else if (id === 'no_tricks' || id === 'totals_minus') {
    badges.push(
      `<span class="mini-chip${p.tricksWon > 0 ? ' danger-chip' : ''}">Mâini: ${p.tricksWon}</span>`
    );
  } else {
    badges.push(`<span class="mini-chip">Mâini: ${p.tricksWon}</span>`);
  }

  if ((id === 'king_of_hearts' || id === 'totals_minus') && p.captured.hasKingOfHearts) {
    badges.push('<span class="mini-chip danger-chip">K♥</span>');
  }
  if ((id === 'ten_of_clubs' || id === 'totals_plus') && p.captured.hasTenOfClubs) {
    badges.push('<span class="mini-chip good-chip">10♣</span>');
  }
  if (p.captured.queensCount > 0) {
    if (id === 'queens' || id === 'totals_minus') {
      badges.push(`<span class="mini-chip danger-chip">Q×${p.captured.queensCount}</span>`);
    } else if (id === 'totals_plus') {
      badges.push(`<span class="mini-chip good-chip">Q×${p.captured.queensCount}</span>`);
    }
  }
  if (p.captured.diamondsCount > 0) {
    if (id === 'diamonds' || id === 'totals_minus') {
      badges.push(`<span class="mini-chip danger-chip">♦×${p.captured.diamondsCount}</span>`);
    } else if (id === 'totals_plus') {
      badges.push(`<span class="mini-chip good-chip">♦×${p.captured.diamondsCount}</span>`);
    }
  }

  return badges.join('');
}

function renderGame(room) {
  const g = room.game;
  const myId = state.user?.id;

  // Efect sonor la cărțile puse pe masă + alertă când devine rândul tău
  const trickLen = g.currentTrick?.length || 0;
  if (state.prefs.soundEnabled && trickLen > state.lastObservedTrickCount) {
    playCardTapSound((state.prefs.soundVolume ?? 70) / 100);
  }
  state.lastObservedTrickCount = trickLen;

  const meObj = g.players.find((p) => p.id === myId);
  const turnKey = `${g.roundNumber}_${g.trickNumber}_${g.phase}_${g.currentTurnPlayerId}`;
  if (
    g.currentTurnPlayerId === myId &&
    !meObj?.isAfk &&
    (g.phase === 'deciding_blind' ||
      g.phase === 'choosing_subgame' ||
      g.phase === 'checking_rentz_refusal' ||
      g.phase === 'playing_tricks' ||
      g.phase === 'playing_rentz') &&
    state.lastNotifiedTurnKey !== turnKey
  ) {
    state.lastNotifiedTurnKey = turnKey;
    state.lastTickSecond = null;
    if (state.prefs.soundEnabled && state.prefs.turnAlert) {
      playYourTurnAlert((state.prefs.soundVolume ?? 70) / 100);
    }
    if (state.prefs.vibrateOnTurn) {
      triggerTurnVibration();
    }
  }

  hudRound.textContent = `Runda ${g.roundNumber} / ${g.totalRounds}`;
  if (g.currentSubgame) {
    hudSubgame.textContent = `${g.currentSubgame.badge} ${g.currentSubgame.name}`;
    hudSubgame.className = `hud-pill hud-subgame ${
      g.currentSubgame.type === 'negative' ? 'neg' : 'pos'
    }`;
  } else if (g.phase === 'deciding_blind') {
    hudSubgame.textContent = 'Pe Văzute / Pe Nevăzute...';
    hudSubgame.className = 'hud-pill hud-subgame';
  } else {
    hudSubgame.textContent = 'Alegere sub-joc...';
    hudSubgame.className = 'hud-pill hud-subgame';
  }
  hudBlind.classList.toggle('hidden', !g.isBlind);
  hudBanner.textContent = g.statusBanner || '';

  const rotated = getRotatedPlayers(g.players, myId);
  const me = rotated[0];
  const opponents = rotated.slice(1);

  const timerSnap = getTurnTimerSnapshot();

  opponentsRing.innerHTML = '';
  opponentsRing.dataset.oppCount = String(opponents.length);
  for (const opp of opponents) {
    const isTurn = g.currentTurnPlayerId === opp.id;
    const isChooser = g.chooserId === opp.id;
    const scoreClass = opp.score > 0 ? 'pos' : opp.score < 0 ? 'neg' : '';
    const seatEl = document.createElement('div');
    seatEl.className = `opponent-seat${isTurn ? ' active-turn' : ''}`;
    seatEl.dataset.playerSeatId = opp.id;
    const timerBadgeHtml =
      isTurn && timerSnap
        ? `<span class="turn-timer-pill js-turn-timer-pill${
            timerSnap.tone ? ` ${timerSnap.tone}` : ''
          }">${escapeHtml(timerSnap.label)}</span>`
        : '';
    const timerBarHtml =
      isTurn && timerSnap
        ? `<div class="turn-progress-track"><div id="active-turn-progress-fill" class="turn-progress-fill${
            timerSnap.tone ? ` ${timerSnap.tone}` : ''
          }" style="width:${timerSnap.pct}%"></div></div>`
        : '';
    const seatStateChip = opp.isBot
      ? '<span class="mini-chip bot-chip mobile-hide-chip">🤖 Bot</span>'
      : opp.isAfk
      ? '<span class="mini-chip afk-chip">💤 AFK<span class="mobile-hide-chip"> (Bot)</span></span>'
      : !opp.connected
      ? '<span class="mini-chip danger-chip"><span class="mobile-hide-chip">Deconectat</span><span class="mobile-only-inline">Offline</span></span>'
      : '';

    seatEl.innerHTML = `
      <div class="seat-top-line">
        <span class="inline-user-cell seat-user-truncate">
          ${renderAvatarHtml(opp.nickname, opp.avatarUrl, 'xs', Boolean(opp.isBot))}
          <span class="opp-seat-name">${escapeHtml(opp.nickname)}</span>
        </span>
        <span class="seat-score ${scoreClass}">${opp.score}p</span>
      </div>
      <div class="seat-meta-line">
        <span class="mini-chip">🂠 ${opp.cardCount}</span>
        ${seatStateChip}
        ${isChooser ? '<span class="mini-chip mobile-hide-chip">Alege</span>' : ''}
        ${isTurn ? '<span class="mini-chip turn-chip mobile-hide-chip">La rând</span>' : ''}
        ${timerBadgeHtml}
        ${renderCapturedBadges(opp, g.currentSubgame)}
      </div>
      ${timerBarHtml}
    `;
    opponentsRing.appendChild(seatEl);
  }

  if (me) {
    afkResumeBanner.classList.toggle('hidden', !me.isAfk);
    const myTurn = g.currentTurnPlayerId === me.id && !me.isAfk;
    const myScoreClass = me.score > 0 ? 'pos' : me.score < 0 ? 'neg' : '';
    const myTimerHtml =
      myTurn && timerSnap
        ? `<span class="turn-timer-pill js-turn-timer-pill${
            timerSnap.tone ? ` ${timerSnap.tone}` : ''
          }">${escapeHtml(timerSnap.label)}</span>`
        : '';
    mySeatBar.className = `my-seat-bar${myTurn ? ' my-turn' : ''}`;
    mySeatBar.innerHTML = `
      <span class="inline-user-cell seat-user-truncate">
        ${renderAvatarHtml(me.nickname, me.avatarUrl, 'xs')}
        <strong class="my-seat-name">${escapeHtml(me.nickname)}<span class="mobile-hide-chip"> (Tu)</span></strong>
      </span>
      <span class="seat-score ${myScoreClass}"><span class="mobile-hide-chip">Scor: </span>${me.score}p</span>
      ${me.isAfk ? '<span class="mini-chip afk-chip">💤 <span class="mobile-hide-chip">Mod </span>AFK</span>' : ''}
      ${g.chooserId === me.id ? '<span class="mini-chip mobile-hide-chip">Alegătorul rundei</span>' : ''}
      ${myTurn ? '<span class="mini-chip turn-chip mobile-hide-chip">Este rândul tău!</span>' : ''}
      ${myTimerHtml}
      ${renderCapturedBadges(me, g.currentSubgame)}
    `;
  }

  if (g.lastTrick && (g.phase === 'playing_tricks' || g.phase === 'trick_complete')) {
    lastTrickBox.classList.remove('hidden');
    const cardsHtml = g.lastTrick.cards
      .map((entry) => {
        const col = isRedSuit(entry.card.suit) ? 'suit-red' : 'suit-black';
        return `<span class="${col}">${entry.card.label}${entry.card.symbol}</span>`;
      })
      .join(' ');
    const breakdownHint = g.lastTrick.breakdown ? ` (${escapeHtml(g.lastTrick.breakdown)})` : '';
    const lastPts = g.lastTrick.points
      ? ` · <strong>${formatSigned(g.lastTrick.points)}p</strong>${breakdownHint}`
      : '';
    lastTrickBox.innerHTML = `
      <div>Ultima mână (${escapeHtml(g.lastTrick.winnerName)}${lastPts}):</div>
      <div class="last-trick-cards">${cardsHtml}</div>
    `;
  } else {
    lastTrickBox.classList.add('hidden');
  }

  renderTableCenter(g, me);
  syncSubgameAnnouncement(room, g);
  rentzPassRow.classList.toggle('hidden', Boolean(!g.canPassRentz || me?.isAfk));
  renderMyHand(g, me);
}

let subgameAnnounceTimer = null;
let subgameAnnounceFadeTimer = null;
let activeSubgameAnnounceKey = '';
let activeSubgameAnnounceShownAt = 0;
let activeSubgameAnnounceByAutomated = false;

function hideSubgameAnnouncement({ immediate = false } = {}) {
  clearTimeout(subgameAnnounceTimer);
  subgameAnnounceTimer = null;
  clearTimeout(subgameAnnounceFadeTimer);
  subgameAnnounceFadeTimer = null;
  activeSubgameAnnounceKey = '';
  activeSubgameAnnounceShownAt = 0;
  activeSubgameAnnounceByAutomated = false;

  if (!subgameAnnounceOverlay) return;
  if (immediate || subgameAnnounceOverlay.classList.contains('hidden')) {
    subgameAnnounceOverlay.classList.add('hidden');
    subgameAnnounceOverlay.classList.remove('is-leaving', 'has-card-below');
    subgameAnnounceOverlay.innerHTML = '';
    return;
  }

  subgameAnnounceOverlay.classList.add('is-leaving');
  subgameAnnounceFadeTimer = setTimeout(() => {
    subgameAnnounceFadeTimer = null;
    subgameAnnounceOverlay.classList.add('hidden');
    subgameAnnounceOverlay.classList.remove('is-leaving', 'has-card-below');
    subgameAnnounceOverlay.innerHTML = '';
  }, 240);
}

function getPlacedCardsCountInRound(g) {
  if (!g) return 0;
  if (g.phase === 'playing_tricks' || g.phase === 'trick_complete') {
    const priorTricks = Math.max(0, (g.trickNumber || 1) - 1) * (g.players?.length || 0);
    return priorTricks + (g.currentTrick?.length || 0);
  }
  if (g.phase === 'playing_rentz' && g.rentzBoard) {
    let total = 0;
    for (const suit of Object.keys(g.rentzBoard)) {
      const track = g.rentzBoard[suit];
      if (track && typeof track.low === 'number' && typeof track.high === 'number') {
        total += Math.max(0, track.high - track.low + 1);
      }
    }
    return total;
  }
  return 0;
}

function syncSubgameAnnouncement(room, g) {
  if (!subgameAnnounceOverlay) return;
  const isPlayPhase = g?.phase === 'playing_tricks' || g?.phase === 'playing_rentz';
  if (!isPlayPhase || !g.currentSubgame) {
    hideSubgameAnnouncement({ immediate: true });
    return;
  }

  const placedCount = getPlacedCardsCountInRound(g);
  const key = `${room.code}_${g.roundNumber}_${g.currentSubgame.id}_${g.isBlind ? 2 : 1}`;

  if (placedCount > 0) {
    if (activeSubgameAnnounceKey === key) {
      // Dacă un bot/AFK a ales jocul și a pus instant prima carte (280ms), păstrăm scurt anunțul
      // ridicat deasupra cărții (~1.9s) ca ceilalți să apuce să citească jocul ales; la jucători umani dispare imediat.
      const elapsed = performance.now() - activeSubgameAnnounceShownAt;
      if (activeSubgameAnnounceByAutomated && placedCount === 1 && elapsed < 1850) {
        subgameAnnounceOverlay.classList.add('has-card-below');
        clearTimeout(subgameAnnounceTimer);
        subgameAnnounceTimer = setTimeout(() => {
          hideSubgameAnnouncement({ immediate: false });
        }, Math.max(250, 1850 - elapsed));
      } else {
        hideSubgameAnnouncement({ immediate: false });
      }
    } else if (activeSubgameAnnounceKey) {
      hideSubgameAnnouncement({ immediate: true });
    }
    state.lastAnnouncedSubgameKey = key;
    return;
  }

  if (state.lastAnnouncedSubgameKey === key) {
    return;
  }

  state.lastAnnouncedSubgameKey = key;
  clearTimeout(subgameAnnounceTimer);
  clearTimeout(subgameAnnounceFadeTimer);

  const sub = g.currentSubgame;
  const chooser = g.players.find((p) => p.id === g.chooserId);
  const isRentzOnly = g.gamePreset === 'rentz_only';
  const isLastOfPlayer = chooser && (chooser.availableSubgames?.length || 0) === 0;
  const kickerText = isLastOfPlayer
    ? `Runda ${g.roundNumber} · Ultimul joc — ${chooser.nickname}`
    : isRentzOnly
    ? `Runda ${g.roundNumber} / ${g.totalRounds} · ${chooser?.nickname || 'Jucător'} a ales`
    : `Runda ${g.roundNumber} · ${chooser?.nickname || 'Jucător'} a ales`;
  const scaledDesc = scaleSubgameDesc(sub.shortDesc || '', g.scoreMultiplier || 1);
  const toneClass = sub.type === 'negative' ? 'is-neg' : 'is-pos';
  const blindClass = g.isBlind ? ' is-blind' : '';
  const modePillHtml = isRentzOnly
    ? '<span class="subgame-announce-pill">Mod Clasic ×1</span>'
    : g.isBlind
    ? '<span class="subgame-announce-pill blind">🔥 Pe Nevăzute ×2</span>'
    : '<span class="subgame-announce-pill">Pe Văzute ×1</span>';

  subgameAnnounceOverlay.innerHTML = `
    <div class="subgame-announce-card ${toneClass}${blindClass}">
      <div class="subgame-announce-kicker">${escapeHtml(kickerText)}</div>
      <div class="subgame-announce-title">${escapeHtml(sub.name)}</div>
      <div class="subgame-announce-meta">
        <span class="subgame-announce-badge">${escapeHtml(sub.badge || '🃏')}</span>
        <span class="subgame-announce-desc">${escapeHtml(scaledDesc)}</span>
        ${modePillHtml}
      </div>
    </div>
  `;
  subgameAnnounceOverlay.classList.remove('hidden', 'is-leaving', 'has-card-below');

  activeSubgameAnnounceKey = key;
  activeSubgameAnnounceShownAt = performance.now();
  activeSubgameAnnounceByAutomated = Boolean(chooser && (chooser.isBot || chooser.isAfk));

  subgameAnnounceTimer = setTimeout(() => {
    hideSubgameAnnouncement({ immediate: false });
  }, 3600);
}

function scaleSubgameDesc(shortDesc, multiplier) {
  if (multiplier <= 1) return shortDesc;
  return shortDesc.replace(/([+-]?\d+)/g, (match, numStr, offset, full) => {
    // Nu dublăm cifrele care fac parte din numele cărții/locului (ex. "10♣", "Loc 1", "Loc 2", "Loc 3")
    const after = full.slice(offset + match.length);
    const before = full.slice(Math.max(0, offset - 4), offset);
    if (after.startsWith('♣') || before.endsWith('Loc ')) {
      return match;
    }
    const n = parseInt(numStr, 10);
    const doubled = n * multiplier;
    return match.startsWith('+') ? `+${doubled}` : String(doubled);
  });
}

function renderTableCenter(g, me) {
  const myId = state.user?.id;
  const timerSnap = getTurnTimerSnapshot();
  const centerTimerHtml = timerSnap
    ? ` <span class="turn-timer-pill js-turn-timer-pill${
        timerSnap.tone ? ` ${timerSnap.tone}` : ''
      }">${escapeHtml(timerSnap.label)}</span>`
    : '';
  tableCenter.innerHTML = '';

  if (g.phase === 'deciding_blind') {
    if (g.chooserId === myId && me) {
      const box = document.createElement('div');
      box.className = 'blind-mode-picker';
      const remainingChips = g.subgamesCatalog
        .filter((s) => me.availableSubgames.includes(s.id))
        .map((s) => `<span class="mini-chip">${escapeHtml(s.badge)} ${escapeHtml(s.name)}</span>`)
        .join('');

      box.innerHTML = `
        <div class="picker-title">Este rândul tău să alegi modul și jocul!${centerTimerHtml}</div>
        <p class="subgame-desc">Jocurile tale rămase disponibile:</p>
        <div class="avail-chips" style="margin-bottom: 12px">${remainingChips}</div>
        <div class="blind-mode-grid">
          <button type="button" id="btn-choose-seen" class="blind-choice-btn">
            <span class="blind-choice-title">👁️ Pe Văzute (×1)</span>
            <span class="blind-choice-desc">Îți vezi mai întâi cele 8 cărți, apoi alegi jocul la punctaj normal.</span>
          </button>
          <button type="button" id="btn-choose-blind" class="blind-choice-btn blind-double">
            <span class="blind-choice-title">🔥 Pe Nevăzute (×2)</span>
            <span class="blind-choice-desc">Alegi mai întâi jocul fără să îți vezi cărțile — punctajul se dublează!</span>
          </button>
        </div>
      `;
      tableCenter.appendChild(box);

      document.getElementById('btn-choose-seen')?.addEventListener('click', () => {
        socket.emit('game:choose_blind_mode', { blind: false }, (res) => {
          if (res && !res.ok) showToast(res.error, true);
        });
      });
      document.getElementById('btn-choose-blind')?.addEventListener('click', () => {
        socket.emit('game:choose_blind_mode', { blind: true }, (res) => {
          if (res && !res.ok) showToast(res.error, true);
        });
      });
    } else {
      const chooser = g.players.find((p) => p.id === g.chooserId);
      const box = document.createElement('div');
      box.className = 'waiting-chooser-box';
      const remainingNames = g.subgamesCatalog
        .filter((s) => chooser?.availableSubgames.includes(s.id))
        .map((s) => `<span class="mini-chip">${escapeHtml(s.badge)} ${escapeHtml(s.name)}</span>`)
        .join('');
      box.innerHTML = `
        <h3>${escapeHtml(chooser?.nickname || 'Jucătorul')} decide modul rundei...</h3>
        <p class="subgame-desc">Alege între <strong>Pe Văzute (×1)</strong> și <strong>Pe Nevăzute (×2)</strong>.</p>
        <div class="avail-chips">${remainingNames}</div>
      `;
      tableCenter.appendChild(box);
    }
    return;
  }

  if (g.phase === 'choosing_subgame') {
    if (g.chooserId === myId && me) {
      const box = document.createElement('div');
      box.className = 'subgame-picker';
      const isRentzOnly = g.gamePreset === 'rentz_only';
      const pickerHeading = g.isBlind
        ? `🔥 PE NEVĂZUTE (Punctaj Dublu ×2) — Alege sub-jocul:${centerTimerHtml}`
        : isRentzOnly
        ? `★ Doar Rentz (×1) — Alege între Rentz (+) și Rentz Minus (−):${centerTimerHtml}`
        : `Privește-ți cărțile de jos și alege sub-jocul rundei (×1):${centerTimerHtml}`;
      box.innerHTML = `<div class="picker-title">${pickerHeading}</div>`;
      const grid = document.createElement('div');
      grid.className = `subgame-grid${g.subgamesCatalog.length === 2 ? ' cols-2' : ''}`;

      for (const sub of g.subgamesCatalog) {
        const remainingCount = me.availableSubgames.filter((id) => id === sub.id).length;
        const available = remainingCount > 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `subgame-btn ${sub.type}`;
        btn.disabled = !available;
        const descText = available
          ? scaleSubgameDesc(sub.shortDesc, g.scoreMultiplier || 1)
          : isRentzOnly
          ? 'Jucat deja de 2×'
          : 'Deja ales de tine';
        const badgeText = available
          ? isRentzOnly
            ? `${sub.badge} ×${remainingCount}`
            : sub.badge
          : '✓';
        btn.innerHTML = `
          <div class="subgame-btn-top">
            <span>${escapeHtml(sub.name)}</span>
            <span class="subgame-badge">${escapeHtml(badgeText)}</span>
          </div>
          <div class="subgame-desc">${escapeHtml(descText)}</div>
        `;
        if (available) {
          btn.addEventListener('click', () => {
            socket.emit('game:choose_subgame', { subgameId: sub.id }, (res) => {
              if (res && !res.ok) showToast(res.error, true);
            });
          });
        }
        grid.appendChild(btn);
      }

      box.appendChild(grid);
      tableCenter.appendChild(box);
    } else {
      const chooser = g.players.find((p) => p.id === g.chooserId);
      const isRentzOnly = g.gamePreset === 'rentz_only';
      const box = document.createElement('div');
      box.className = 'waiting-chooser-box';
      const remainingNames = g.subgamesCatalog
        .map((s) => {
          const cnt = (chooser?.availableSubgames || []).filter((id) => id === s.id).length;
          if (cnt === 0) return '';
          const suffix = isRentzOnly ? ` ×${cnt}` : '';
          return `<span class="mini-chip">${escapeHtml(s.badge)} ${escapeHtml(s.name)}${suffix}</span>`;
        })
        .filter(Boolean)
        .join('');
      const modeTag = g.isBlind
        ? '🔥 PE NEVĂZUTE (×2)'
        : isRentzOnly
        ? 'Mod Clasic ×1'
        : 'Pe Văzute (×1)';
      box.innerHTML = `
        <h3>${escapeHtml(chooser?.nickname || 'Jucătorul')} alege sub-jocul (${modeTag})...</h3>
        <p class="subgame-desc">Sub-jocuri disponibile pentru ${escapeHtml(
          chooser?.nickname || ''
        )}:</p>
        <div class="avail-chips">${remainingNames}</div>
      `;
      tableCenter.appendChild(box);
    }
    return;
  }

  if (g.phase === 'checking_rentz_refusal') {
    if (g.currentTurnPlayerId === myId && me) {
      const box = document.createElement('div');
      box.className = 'blind-mode-picker';
      const chooser = g.players.find((p) => p.id === g.chooserId);
      const isRentzOnly = g.gamePreset === 'rentz_only';
      const rentzName = g.currentSubgame?.name || 'Rentz';
      const rentzOnlyCanSwitch =
        isRentzOnly &&
        new Set([...(chooser?.availableSubgames || []), g.currentSubgame?.id].filter(Boolean))
          .size > 1;
      const explainHtml = isRentzOnly
        ? rentzOnlyCanSwitch
          ? `Se joacă <strong>${escapeHtml(
              rentzName
            )} (punctaj clasic ×1)</strong>. Dacă alegi să refuzi, se dă <strong>reshuffle la cărți</strong> și ${escapeHtml(
              chooser?.nickname || 'alegătorul'
            )} va putea alege din nou între Rentz (+) și Rentz Minus (−).`
          : `Se joacă <strong>${escapeHtml(
              rentzName
            )} (punctaj clasic ×1)</strong>. Dacă alegi să refuzi, se va da <strong>reshuffle la cărți</strong> și se joacă tot ${escapeHtml(
              rentzName
            )}.`
        : g.isBlind
        ? `Se joacă <strong>${escapeHtml(
            rentzName
          )} PE NEVĂZUTE (×2)</strong>. Dacă alegi să refuzi, se va da <strong>reshuffle la cărți</strong> și se va juca tot ${escapeHtml(
            rentzName
          )} (×2).`
        : `Se joacă <strong>${escapeHtml(
            rentzName
          )} Pe Văzute (×1)</strong>. Dacă alegi să refuzi, se dă <strong>reshuffle la cărți</strong> și ${escapeHtml(
            chooser?.nickname || 'alegătorul'
          )} va putea alege din nou jocul (tot Pe Văzute).`;

      const refuseTitle = isRentzOnly
        ? rentzOnlyCanSwitch
          ? '🔄 Nu juca (Reshuffle & Realegere)'
          : `🔄 Nu continua (Reshuffle ${escapeHtml(rentzName)})`
        : g.isBlind
        ? `🔄 Nu continua (Reshuffle ${escapeHtml(rentzName)} ×2)`
        : '🔄 Nu juca (Reshuffle & Schimbare Joc)';
      const refuseDesc = isRentzOnly
        ? rentzOnlyCanSwitch
          ? 'Se reîmpart cărțile, iar alegătorul alege din nou între Rentz (+) și Rentz Minus (−).'
          : `Se reîmpart cărțile pentru toți și se joacă din nou ${escapeHtml(rentzName)} (±400 / ±200 / ±100).`
        : g.isBlind
        ? `Se reîmpart cărțile pentru toți și rămâne tot ${escapeHtml(rentzName)} la dublu.`
        : 'Se reîmpart cărțile, iar alegătorul poate păstra sau schimba jocul.';

      box.innerHTML = `
        <div class="picker-title">Ai ${g.myCapeteCount} capete în mână (Ași / ${escapeHtml(
        g.minRankLabel
      )})!${centerTimerHtml}</div>
        <p class="subgame-desc" style="margin-bottom: 12px">${explainHtml}</p>
        <div class="blind-mode-grid">
          <button type="button" id="btn-rentz-refuse" class="blind-choice-btn blind-double">
            <span class="blind-choice-title">${refuseTitle}</span>
            <span class="blind-choice-desc">${refuseDesc}</span>
          </button>
          <button type="button" id="btn-rentz-continue" class="blind-choice-btn">
            <span class="blind-choice-title">▶ Continuă Jocul</span>
            <span class="blind-choice-desc">Păstrează cărțile actuale din mână și începe runda de ${escapeHtml(
              rentzName
            )}.</span>
          </button>
        </div>
      `;
      tableCenter.appendChild(box);

      document.getElementById('btn-rentz-refuse')?.addEventListener('click', () => {
        socket.emit('game:decide_rentz_refusal', { refuse: true }, (res) => {
          if (res && !res.ok) showToast(res.error, true);
        });
      });
      document.getElementById('btn-rentz-continue')?.addEventListener('click', () => {
        socket.emit('game:decide_rentz_refusal', { refuse: false }, (res) => {
          if (res && !res.ok) showToast(res.error, true);
        });
      });
    } else {
      const decidingPlayer = g.players.find((p) => p.id === g.currentTurnPlayerId);
      const box = document.createElement('div');
      box.className = 'waiting-chooser-box';
      box.innerHTML = `
        <h3>${escapeHtml(decidingPlayer?.nickname || 'Un jucător')} are ${
        g.minCapeteForRefusal || 4
      }+ capete!${centerTimerHtml}</h3>
        <p class="subgame-desc">Decide dacă joacă cu cărțile din mână sau cere reîmpărțirea cărților...</p>
      `;
      tableCenter.appendChild(box);
    }
    return;
  }

  if (g.phase === 'playing_tricks' || g.phase === 'trick_complete') {
    const arena = document.createElement('div');
    arena.className = 'trick-arena';

    const trickGroupKey = `${g.roundNumber}_${g.trickNumber}`;
    if (state.prevTrickGroupKey !== trickGroupKey) {
      state.prevTrickGroupKey = trickGroupKey;
      state.prevTrickCardIds = new Set();
    }

    if (g.currentTrick.length === 0) {
      state.prevTrickCardIds = new Set();
      const lead = g.players.find((p) => p.id === g.leadPlayerId);
      arena.innerHTML = `<div class="empty-trick-hint">Levata ${g.trickNumber} / 8 — ${escapeHtml(
        lead?.nickname || ''
      )} deschide mâna</div>`;
      tableCenter.appendChild(arena);
      return;
    }

    const leadCard = g.currentTrick[0].card;
    const leadHint = document.createElement('div');
    leadHint.className = 'hud-pill';
    leadHint.textContent = `Culoarea cerută: ${leadCard.symbol}`;
    arena.appendChild(leadHint);

    const row = document.createElement('div');
    row.className = 'trick-cards-row';
    const newlyPlayed = [];

    for (const entry of g.currentTrick) {
      const isWinner = g.trickWinnerId === entry.playerId;
      const slot = document.createElement('div');
      slot.className = `played-card-slot${isWinner ? ' winner' : ''}`;
      slot.dataset.cardId = entry.card.id;
      if (isWinner && g.lastTrickPoints) {
        const pop = document.createElement('div');
        pop.className = `trick-pts-pop ${g.lastTrickPoints > 0 ? 'pos' : 'neg'}`;
        pop.textContent = g.lastTrickBreakdown
          ? `${formatSigned(g.lastTrickPoints)}p (${g.lastTrickBreakdown})`
          : `${formatSigned(g.lastTrickPoints)} pct`;
        slot.appendChild(pop);
      }
      const cardEl = createCardElement(entry.card);
      slot.appendChild(cardEl);
      const by = document.createElement('div');
      by.className = 'played-by inline-user-cell';
      by.innerHTML = `${renderAvatarHtml(
        entry.nickname,
        entry.avatarUrl,
        'xxs'
      )}<span>${escapeHtml(entry.nickname)}</span>`;
      slot.appendChild(by);
      row.appendChild(slot);

      if (!state.prevTrickCardIds.has(entry.card.id)) {
        newlyPlayed.push({ entry, cardEl });
      }
    }

    state.prevTrickCardIds = new Set(g.currentTrick.map((e) => e.card.id));
    arena.appendChild(row);
    tableCenter.appendChild(arena);

    const animEnabled = state.prefs.smoothAnimations !== false;
    for (const { entry, cardEl } of newlyPlayed) {
      animatePlayedCardToTarget({
        card: entry.card,
        playerId: entry.playerId,
        myUserId: myId,
        targetCardEl: cardEl,
        durationMs: 260,
        enabled: animEnabled,
      });
    }

    if (g.phase === 'trick_complete' && g.trickWinnerId) {
      const sweepKey = `${g.roundNumber}_${g.trickNumber}_${g.trickWinnerId}`;
      if (state.lastSweptTrickKey !== sweepKey) {
        state.lastSweptTrickKey = sweepKey;
        scheduleTrickCollectSweep({
          winnerId: g.trickWinnerId,
          myUserId: myId,
          delayBeforeSweepMs: 960,
          sweepDurationMs: 520,
          enabled: animEnabled,
        });
      }
    }
    return;
  }

  if (g.phase === 'playing_rentz') {
    const boardEl = document.createElement('div');
    boardEl.className = 'rentz-board';
    const hadPrevSameRound = state.prevRentzRound === g.roundNumber && state.prevRentzBoard;
    const newlyPlacedRentz = [];

    for (const suit of g.suitsOrder) {
      const track = g.rentzBoard ? g.rentzBoard[suit] : null;
      const prevTrack = hadPrevSameRound ? state.prevRentzBoard[suit] : null;
      const row = document.createElement('div');
      row.className = 'rentz-suit-row';

      const suitHead = document.createElement('div');
      suitHead.className = `rentz-suit-header ${isRedSuit(suit) ? 'suit-red' : 'suit-black'}`;
      suitHead.textContent = getSuitSymbol(suit);
      row.appendChild(suitHead);

      const slots = document.createElement('div');
      slots.className = 'rentz-slots';

      for (let val = g.minRank; val <= 14; val++) {
        const slot = document.createElement('div');
        const label = getRankLabel(val);
        const isPlaced = Boolean(track && val >= track.low && val <= track.high);
        const wasPlaced = Boolean(prevTrack && val >= prevTrack.low && val <= prevTrack.high);
        const isNextOpen =
          (!track && val === g.centerRank) ||
          (track && (val === track.low - 1 || val === track.high + 1));

        slot.className = 'rentz-slot';
        slot.dataset.suit = suit;
        slot.dataset.val = String(val);

        if (isPlaced) {
          slot.classList.add('placed', isRedSuit(suit) ? 'red' : 'black');
          slot.innerHTML = `<span>${label}${getSuitSymbol(suit)}</span>`;
          if (hadPrevSameRound && !wasPlaced) {
            newlyPlacedRentz.push({
              slot,
              card: {
                id: `${suit}_${val}`,
                suit,
                value: val,
                label,
                symbol: getSuitSymbol(suit),
              },
            });
          }
        } else {
          if (val === g.centerRank) slot.classList.add('center-slot');
          if (isNextOpen) slot.classList.add('next-open');
          let extraTag = '';
          if (val === 14) extraTag = '<span class="slot-tag">+1</span>';
          else if (val === g.minRank) extraTag = '<span class="slot-tag">stop</span>';
          slot.innerHTML = `<span>${label}</span>${extraTag}`;
        }

        slots.appendChild(slot);
      }

      row.appendChild(slots);
      boardEl.appendChild(row);
    }

    tableCenter.appendChild(boardEl);

    if (newlyPlacedRentz.length > 0) {
      if (state.prefs.soundEnabled) {
        playCardTapSound((state.prefs.soundVolume ?? 70) / 100);
      }
      const actorId = state.prevRentzTurnPlayerId || myId;
      for (const item of newlyPlacedRentz) {
        item.slot.classList.add('rentz-just-placed');
        animatePlayedCardToTarget({
          card: item.card,
          playerId: actorId,
          myUserId: myId,
          targetCardEl: item.slot,
          durationMs: 240,
          enabled: state.prefs.smoothAnimations !== false,
        });
      }
    }

    state.prevRentzRound = g.roundNumber;
    state.prevRentzBoard = g.rentzBoard
      ? JSON.parse(JSON.stringify(g.rentzBoard))
      : { spades: null, hearts: null, clubs: null, diamonds: null };
    state.prevRentzTurnPlayerId = g.currentTurnPlayerId;
    return;
  }

  if (g.phase === 'round_summary' && g.lastRoundSummary) {
    const s = g.lastRoundSummary;
    const panel = document.createElement('div');
    panel.className = 'summary-panel';

    const rowsHtml = g.players
      .map((p) => {
        const d = s.deltas[p.id] || 0;
        const dColor = d > 0 ? 'suit-black' : d < 0 ? 'suit-red' : '';
        return `
          <tr>
            <td><span class="inline-user-cell">${renderAvatarHtml(
              p.nickname,
              p.avatarUrl,
              'xs'
            )}<span>${escapeHtml(p.nickname)}</span></span></td>
            <td class="${dColor}">${formatSigned(d)}</td>
            <td><strong>${s.totalsAfter[p.id]}</strong></td>
          </tr>
        `;
      })
      .join('');

    const blindBadge = s.isBlind ? ' 🔥 (Pe Nevăzute ×2)' : '';
    panel.innerHTML = `
      <h3>Runda ${s.roundNumber} încheiată — ${escapeHtml(s.subgameName)}${blindBadge}</h3>
      <p class="summary-reason">${escapeHtml(s.reason)}</p>
      <table class="summary-table">
        <thead>
          <tr>
            <th>Jucător</th>
            <th>Puncte rundă</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <p class="subgame-desc">Trecere automată la alegerea următorului joc...</p>
    `;

    tableCenter.appendChild(panel);
    return;
  }

  if (g.phase === 'game_over') {
    const panel = document.createElement('div');
    panel.className = 'summary-panel';
    const medals = ['🥇', '🥈', '🥉'];
    const rowsHtml = g.standings
      .map((st, idx) => {
        const medal = medals[idx] || `${idx + 1}.`;
        const zeroBadge = st.isZeroWinner
          ? ' <span class="mini-chip turn-chip">🎯 0 Exact!</span>'
          : '';
        return `
          <tr>
            <td><span class="inline-user-cell">${medal} ${renderAvatarHtml(
          st.nickname,
          st.avatarUrl,
          'xs'
        )}<strong>${escapeHtml(st.nickname)}</strong>${zeroBadge}</span></td>
            <td></td>
            <td><strong>${st.score} pct</strong></td>
          </tr>
        `;
      })
      .join('');

    const topEntry = g.standings[0];
    const winners = g.standings.filter((st) =>
      topEntry?.isZeroWinner ? st.isZeroWinner : st.score === topEntry?.score
    );
    const winnersNames = winners.map((w) => escapeHtml(w.nickname)).join(', ');
    const zeroNote = topEntry?.isZeroWinner ? ' — Victorie specială cu 0 puncte exact!' : '';

    const isDemoGame = Boolean(state.isGuestDemo || state.room?.isGuestDemo);
    const footerHtml = isDemoGame
      ? `
      <p class="guest-gameover-note">
        Ți-a plăcut meciul? <strong>Creează un cont gratuit</strong> ca să joci cu prietenii, să intri în camere publice și să îți salvezi scorurile &amp; statisticile!
      </p>
      <div class="guest-gameover-actions">
        <button id="btn-guest-gameover-register" type="button" class="btn btn-primary">
          ✨ Creează Cont Gratis
        </button>
        <button id="btn-guest-gameover-replay" type="button" class="btn btn-outline">
          🔄 Mai joacă un meci Demo
        </button>
        <button id="btn-guest-gameover-login" type="button" class="btn btn-ghost">
          Am deja cont
        </button>
      </div>`
      : `
      <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap">
        <button id="btn-gameover-stats" type="button" class="btn btn-outline">
          📊 Vezi Statistici
        </button>
        <button id="btn-back-lobby" type="button" class="btn btn-primary">
          Înapoi în Lobby (Joc Nou)
        </button>
      </div>`;

    panel.innerHTML = `
      <h3>🏆 ${isDemoGame ? 'Meci Demo Încheiat!' : 'Partidă Încheiată!'}</h3>
      <p class="summary-reason">Câștigător: <strong>${winnersNames}</strong>${zeroNote}</p>
      <table class="summary-table">
        <thead>
          <tr>
            <th>Clasament</th>
            <th></th>
            <th>Scor Final</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      ${footerHtml}
    `;

    tableCenter.appendChild(panel);
    if (isDemoGame) {
      document.getElementById('btn-guest-gameover-register')?.addEventListener('click', () => {
        exitGuestDemo({ targetAuthView: 'register', focusRegister: true });
      });
      document.getElementById('btn-guest-gameover-replay')?.addEventListener('click', (e) => {
        startGuestDemoMatch(e.currentTarget);
      });
      document.getElementById('btn-guest-gameover-login')?.addEventListener('click', () => {
        exitGuestDemo({ targetAuthView: 'login' });
      });
    } else {
      document.getElementById('btn-gameover-stats')?.addEventListener('click', () => {
        openProfileStatsModal();
      });
      document.getElementById('btn-back-lobby')?.addEventListener('click', () => {
        socket.emit('room:return_to_lobby', {}, (res) => {
          if (res && !res.ok) showToast(res.error, true);
        });
      });
    }
  }
}

function sortCardsByUserPref(cards) {
  if (state.prefs.handSort !== 'desc') return cards;
  const suitOrder = { spades: 0, hearts: 1, clubs: 2, diamonds: 3 };
  return cards.slice().sort((a, b) => {
    if (suitOrder[a.suit] !== suitOrder[b.suit]) {
      return suitOrder[a.suit] - suitOrder[b.suit];
    }
    return b.value - a.value;
  });
}

function renderMyHand(g, me) {
  myHandContainer.innerHTML = '';

  // Dacă suntem înainte de dezvăluirea cărților (alegere Pe Văzute / Pe Nevăzute), afișăm cărțile cu fața în jos
  if (!g.cardsRevealed && g.hiddenHandCount > 0) {
    myHandContainer.dataset.handCount = String(g.hiddenHandCount);
    doubleTapHint?.classList.add('hidden');
    const hiddenDealKey = `hidden_${g.roundNumber}_${g.hiddenHandCount}`;
    const animateDeal =
      state.prefs.smoothAnimations !== false && state.lastDealtHandKey !== hiddenDealKey;
    state.lastDealtHandKey = hiddenDealKey;
    for (let i = 0; i < g.hiddenHandCount; i++) {
      const backEl = createFaceDownCardElement();
      if (animateDeal) {
        backEl.classList.add('card-deal-enter');
        backEl.style.setProperty('--deal-idx', String(i));
      }
      myHandContainer.appendChild(backEl);
    }
    return;
  }

  const isAfk = Boolean(me?.isAfk);
  const isActionPhase = g.phase === 'playing_tricks' || g.phase === 'playing_rentz';
  const isMyTurn = !isAfk && g.currentTurnPlayerId === state.user?.id;
  const playableSet = new Set(g.playableCardIds || []);
  const highlightCapete =
    g.phase === 'checking_rentz_refusal' && g.currentTurnPlayerId === state.user?.id;

  if (!isMyTurn || !playableSet.has(state.selectedCardId)) {
    state.selectedCardId = null;
  }

  const requireDoubleTap = state.prefs.confirmCardPlay === 'double';
  doubleTapHint?.classList.toggle(
    'hidden',
    !(requireDoubleTap && isMyTurn && state.selectedCardId)
  );

  const sortedHand = sortCardsByUserPref(g.myHand || []);
  myHandContainer.dataset.handCount = String(sortedHand.length);
  const fullHandSignature =
    sortedHand.length === 8
      ? `open_${g.roundNumber}_${sortedHand.map((c) => c.id).join(',')}`
      : state.lastDealtHandKey;
  const shouldAnimateNewHand =
    state.prefs.smoothAnimations !== false &&
    sortedHand.length === 8 &&
    state.lastDealtHandKey !== fullHandSignature;
  if (sortedHand.length === 8) {
    state.lastDealtHandKey = fullHandSignature;
  }

  sortedHand.forEach((card, idx) => {
    const playable = isActionPhase && isMyTurn && playableSet.has(card.id);
    const disabled = isAfk || (isActionPhase && isMyTurn && !playableSet.has(card.id));

    const cardEl = createCardElement(card, {
      playable,
      disabled,
      onClick: (clicked) => {
        if (requireDoubleTap && state.selectedCardId !== clicked.id) {
          state.selectedCardId = clicked.id;
          renderMyHand(g, me);
          return;
        }
        recordHandCardOrigin(clicked.id, cardEl);
        state.selectedCardId = null;
        doubleTapHint?.classList.add('hidden');
        socket.emit('game:play_card', { cardId: clicked.id }, (res) => {
          if (res && !res.ok) {
            showToast(res.error, true);
          }
        });
      },
    });
    if (shouldAnimateNewHand) {
      cardEl.classList.add('card-deal-enter');
      cardEl.style.setProperty('--deal-idx', String(idx));
    }
    if (requireDoubleTap && state.selectedCardId === card.id) {
      cardEl.classList.add('selected-confirm');
    }
    if (highlightCapete && (card.value === 14 || card.value === g.minRank)) {
      cardEl.classList.add('capat-highlight');
    }
    myHandContainer.appendChild(cardEl);
  });
}

btnResumeAfk.addEventListener('click', () => {
  socket.emit('game:resume_from_afk', {}, (res) => {
    if (res && !res.ok) {
      showToast(res.error || 'Nu s-a putut relua jocul.', true);
    } else {
      showToast('Ai revenit în joc!', false);
    }
  });
});

btnPassRentz.addEventListener('click', () => {
  socket.emit('game:pass_rentz', {}, (res) => {
    if (res && !res.ok) showToast(res.error, true);
  });
});

/* ==================== MODALE & ACȚIUNI HUD ==================== */

function renderScoresModal(g) {
  const standingsRows = g.standings
    .map((s, idx) => {
      const p = g.players.find((pl) => pl.id === s.id);
      const remChips =
        g.gamePreset === 'rentz_only'
          ? (() => {
              const av = p?.availableSubgames || [];
              const plusLeft = av.filter((id) => id === 'rentz').length;
              const minusLeft = av.filter((id) => id === 'rentz_minus').length;
              const chips = [];
              if (plusLeft > 0) chips.push(`<span class="mini-chip good-chip">★ ×${plusLeft}</span>`);
              if (minusLeft > 0)
                chips.push(`<span class="mini-chip danger-chip">★− ×${minusLeft}</span>`);
              return chips.join(' ');
            })()
          : g.subgamesCatalog
              .filter((sub) => p?.availableSubgames.includes(sub.id))
              .map((sub) => `<span class="mini-chip">${escapeHtml(sub.badge)}</span>`)
              .join(' ');
      return `
        <tr>
          <td><span class="inline-user-cell">${idx + 1}. ${renderAvatarHtml(
        s.nickname,
        p?.avatarUrl,
        'xs'
      )}<strong>${escapeHtml(s.nickname)}</strong></span></td>
          <td style="text-align:left">${remChips || '<em>Toate jucate</em>'}</td>
          <td><strong>${s.score}</strong></td>
        </tr>
      `;
    })
    .join('');

  const historyRows = g.roundHistory
    .slice()
    .reverse()
    .map((h) => {
      const perPlayer = g.players
        .map((p) => `${escapeHtml(p.nickname)}: ${formatSigned(h.deltas[p.id] || 0)}`)
        .join(' · ');
      const blindLabel = h.isBlind ? ' <span class="mini-chip turn-chip">×2</span>' : '';
      return `
        <tr>
          <td>#${h.roundNumber} — <strong>${escapeHtml(h.subgameName)}</strong>${blindLabel} (${escapeHtml(
        h.chooserName
      )})</td>
          <td colspan="2" style="text-align:right; font-size:0.82rem">${perPlayer}</td>
        </tr>
      `;
    })
    .join('');

  scoresModalBody.innerHTML = `
    <table class="summary-table">
      <thead>
        <tr>
          <th>Jucător</th>
          <th style="text-align:left">Sub-jocuri rămase</th>
          <th>Scor Total</th>
        </tr>
      </thead>
      <tbody>${standingsRows}</tbody>
    </table>
    <h4 style="color:var(--gold-bright)">Istoric Runde (${g.roundHistory.length})</h4>
    ${
      historyRows
        ? `<table class="summary-table"><tbody>${historyRows}</tbody></table>`
        : '<p style="color:var(--text-muted); font-size:0.9rem">Nicio rundă finalizată încă.</p>'
    }
  `;
}

document.getElementById('btn-open-scores').addEventListener('click', () => {
  if (state.room?.game) {
    renderScoresModal(state.room.game);
  }
  modalScores.classList.remove('hidden');
});

document.getElementById('btn-open-rules').addEventListener('click', () => {
  modalRules.classList.remove('hidden');
});

document.getElementById('btn-leave-game').addEventListener('click', () => {
  if (state.isGuestDemo || state.room?.isGuestDemo) {
    exitGuestDemo({ targetAuthView: 'login' });
    return;
  }
  if (
    !window.confirm(
      'Sigur vrei să părăsești meciul? Jocul va continua pentru ceilalți jucători, iar locul și scorul tău vor fi preluate de un Bot.'
    )
  ) {
    return;
  }
  socket.emit('room:leave', {}, () => {
    state.room = null;
    state.lastAnnouncedSubgameKey = '';
    hideSubgameAnnouncement({ immediate: true });
    stopTurnTicker();
    clearAllCardAnimations();
    syncMenuHeader();
    showScreen('menu');
  });
});

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-close-modal');
    document.getElementById(id)?.classList.add('hidden');
  });
});

[
  modalScores,
  modalRules,
  modalAccountSettings,
  modalProfileStats,
  modalCreatePublicRoom,
  modalFriends,
  modalPublicProfile,
].forEach((backdrop) => {
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
});

let cachedProfileStats = null;
let activeStatsTab = 'overview';

function buildEvolutionSvg(evolution) {
  if (!evolution || evolution.length === 0) {
    return `<p class="settings-hint">Joacă primul tău meci complet pentru a vedea graficul de evoluție a punctajului!</p>`;
  }

  const width = 760;
  const height = 165;
  const padX = 42;
  const padY = 24;

  const scores = evolution.map((e) => e.score);
  const minVal = Math.min(0, ...scores);
  const maxVal = Math.max(100, ...scores);
  const span = Math.max(100, maxVal - minVal);

  const toX = (idx) =>
    evolution.length === 1
      ? width / 2
      : padX + (idx / (evolution.length - 1)) * (width - padX * 2);
  const toY = (val) =>
    height - padY - ((val - minVal) / span) * (height - padY * 2);

  const zeroY = toY(0);
  const pointsAttr = evolution.map((e, i) => `${toX(i).toFixed(1)},${toY(e.score).toFixed(1)}`).join(' ');

  const circlesHtml = evolution
    .map((e, i) => {
      const cx = toX(i).toFixed(1);
      const cy = toY(e.score).toFixed(1);
      const fill = e.isWinner ? '#f7d683' : e.score >= 0 ? '#26b877' : '#e04856';
      const dateShort = new Date(e.createdAt).toLocaleDateString('ro-RO', {
        day: '2-digit',
        month: '2-digit',
      });
      const tip = `Meci #${e.index} (${dateShort}) — Locul ${e.place} · ${formatSigned(e.score)} pct`;
      return `
        <g>
          <title>${escapeHtml(tip)}</title>
          <circle cx="${cx}" cy="${cy}" r="5" fill="${fill}" stroke="#091712" stroke-width="2" />
          <text x="${cx}" y="${Math.max(13, cy - 9)}" text-anchor="middle" fill="#dce8e2" font-size="10" font-family="JetBrains Mono, monospace">${formatSigned(
        e.score
      )}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="evolution-svg" role="img" aria-label="Evoluție scoruri">
      <line x1="${padX}" y1="${zeroY.toFixed(1)}" x2="${width - padX}" y2="${zeroY.toFixed(
    1
  )}" stroke="rgba(255,255,255,0.22)" stroke-dasharray="4 4" />
      <text x="8" y="${(zeroY + 4).toFixed(
        1
      )}" fill="rgba(255,255,255,0.45)" font-size="10" font-family="JetBrains Mono, monospace">0p</text>
      ${
        evolution.length > 1
          ? `<polyline fill="none" stroke="#eabf60" stroke-width="2.5" points="${pointsAttr}" />`
          : ''
      }
      ${circlesHtml}
    </svg>
  `;
}

function renderProfileStatsTab() {
  if (!cachedProfileStats) return;
  const { overview: o, evolution, recentMatches, headToHead, leaderboard } = cachedProfileStats;

  document.querySelectorAll('.stats-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-stats-tab') === activeStatsTab);
  });

  if (activeStatsTab === 'overview') {
    const rivalsHtml =
      headToHead && headToHead.length > 0
        ? `<table class="summary-table" style="margin-bottom:0">
            <thead>
              <tr>
                <th>Adversar frecvent</th>
                <th>Meciuri comune</th>
                <th>Palmares direct (Tu vs El)</th>
              </tr>
            </thead>
            <tbody>
              ${headToHead
                .map(
                  (r) => `
                <tr>
                  <td><strong>${escapeHtml(r.displayName)}</strong></td>
                  <td>${r.sharedMatches}</td>
                  <td><span class="suit-black">${r.finishedAhead}W</span> – <span class="suit-red">${r.finishedBehind}L</span></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>`
        : `<p class="settings-hint">Palmaresul direct cu prietenii va apărea după primele meciuri finalizate împreună.</p>`;

    profileStatsBody.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Meciuri Jucate</span>
          <span class="kpi-value">${o.totalMatches}</span>
          <span class="kpi-sub">Podium (Top 3): ${o.podiums}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Locul 1 (Victorii)</span>
          <span class="kpi-value gold">🏆 ${o.wins}</span>
          <span class="kpi-sub">Rată de câștig: ${o.winRate}%</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Cel Mai Mare Scor</span>
          <span class="kpi-value pos">${o.totalMatches ? formatSigned(o.bestScore) : '0'}p</span>
          <span class="kpi-sub">Minim: ${o.totalMatches ? formatSigned(o.worstScore) : '0'}p</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Scor Mediu / Meci</span>
          <span class="kpi-value ${o.avgScore >= 0 ? 'pos' : 'neg'}">${formatSigned(o.avgScore)}p</span>
          <span class="kpi-sub">Total acumulat: ${formatSigned(o.totalScore)}p</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Serie Victorii</span>
          <span class="kpi-value gold">🔥 ${o.currentWinStreak}</span>
          <span class="kpi-sub">Record serie: ${o.bestWinStreak} la rând</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Victorii cu „0 Exact!”</span>
          <span class="kpi-value gold">🎯 ${o.zeroWins}</span>
          <span class="kpi-sub">Regula specială de 0 puncte</span>
        </div>
      </div>

      <div class="evolution-card">
        <div class="settings-title-row">
          <h4 class="settings-section-title">📈 Evoluția Scorului (Ultimele ${evolution.length} meciuri)</h4>
          <span class="kpi-sub">Treci cu mouse-ul peste puncte pentru detalii</span>
        </div>
        ${buildEvolutionSvg(evolution)}
      </div>

      <div class="fun-stats-grid">
        <div class="settings-section">
          <h4 class="settings-section-title">🎲 Curaj „Pe Nevăzute (×2)”</h4>
          <p class="settings-hint">
            Ai ales <strong>${o.blindRoundsChosen} (${o.blindRate ?? 0}%)</strong> runde Pe Nevăzute${
      o.blindEligibleRounds ? ` din ${o.blindEligibleRounds} la alegere` : ''
    }, cu un bilanț net în acele runde de
            <strong>${formatSigned(o.blindNetPoints)} pct</strong>.
          </p>
        </div>
        <div class="settings-section">
          <h4 class="settings-section-title">🃏 Cărți Speciale (K♥ vs 10♣)</h4>
          <p class="settings-hint">
            🍀 <strong>10♣</strong> câștigați: <strong>${o.tenOfClubsTaken}</strong> &nbsp;·&nbsp;
            👑 <strong>K♥</strong> încasați: <strong>${o.kingOfHeartsTaken}</strong>
          </p>
        </div>
      </div>

      <div class="settings-section">
        <h4 class="settings-section-title">⚔️ Palmares Direct cu Prietenii</h4>
        ${rivalsHtml}
      </div>
    `;
    return;
  }

  if (activeStatsTab === 'history') {
    if (!recentMatches || recentMatches.length === 0) {
      profileStatsBody.innerHTML = `<p class="settings-hint">Nu ai încă niciun meci finalizat în istoric. Ultimele 20 de partide vor apărea automat aici!</p>`;
      return;
    }

    const medals = ['🥇', '🥈', '🥉'];
    const cardsHtml = recentMatches
      .map((m) => {
        const dt = new Date(m.createdAt).toLocaleString('ro-RO', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
        const myMedal = m.myPlace ? medals[m.myPlace - 1] || `#${m.myPlace}` : '-';
        const zeroTag = m.myIsZeroWinner
          ? ' <span class="mini-chip turn-chip">🎯 0 Exact!</span>'
          : '';
        const myScoreClass = m.myScore >= 0 ? 'pos' : 'neg';

        const pillsHtml = m.players
          .map((pl) => {
            const pm = medals[pl.place - 1] || `${pl.place}.`;
            const z = pl.isZeroWinner ? ' 🎯' : '';
            const b = pl.wasBot ? ' 🤖' : '';
            return `<span class="match-player-pill inline-user-cell${
              pl.isMe ? ' me' : ''
            }">${pm} ${renderAvatarHtml(
              pl.displayName,
              pl.avatarUrl,
              'xxs'
            )}<strong>${escapeHtml(pl.displayName)}</strong>: ${formatSigned(
              pl.finalScore
            )}p${z}${b}</span>`;
          })
          .join('');

        return `
          <div class="match-history-card${m.myIsWinner ? ' won' : ''}">
            <div class="match-history-top">
              <div>
                <strong>${myMedal} Locul ${m.myPlace || '-'}</strong>${zeroTag}
                &nbsp;·&nbsp;
                <span class="seat-score ${myScoreClass}">${formatSigned(m.myScore)} pct</span>
              </div>
              <span class="match-history-meta">${dt} · ${m.numPlayers} jucători (${m.totalRounds} runde)</span>
            </div>
            <div class="match-players-pills">${pillsHtml}</div>
          </div>
        `;
      })
      .join('');

    profileStatsBody.innerHTML = `<div class="match-history-list">${cardsHtml}</div>`;
    return;
  }

  if (activeStatsTab === 'leaderboard') {
    if (!leaderboard || leaderboard.length === 0) {
      profileStatsBody.innerHTML = `<p class="settings-hint">Clasamentul general se va popula automat după primul meci încheiat!</p>`;
      return;
    }

    const medals = ['🥇', '🥈', '🥉'];
    const rowsHtml = leaderboard
      .map((item, idx) => {
        const medal = medals[idx] || `${idx + 1}.`;
        const nameHtml =
          !item.isMe && item.userId
            ? `<button type="button" class="btn-profile-link js-view-player-profile" data-user-id="${escapeHtml(
                item.userId
              )}">${escapeHtml(item.displayName)}</button>`
            : `<strong>${escapeHtml(item.displayName)}</strong>`;
        return `
          <tr>
            <td><span class="inline-user-cell">${medal} ${renderAvatarHtml(
          item.displayName,
          item.avatarUrl,
          'xs'
        )}${nameHtml}${
          item.isMe ? ' <span class="tag-badge">Tu</span>' : ''
        }</span></td>
            <td style="text-align:right"><strong>${item.wins}</strong> (${item.winRate}%) &nbsp;·&nbsp; ${
          item.matches
        } meciuri</td>
            <td><strong>${formatSigned(item.totalScore)}p</strong> <span class="kpi-sub">(max ${formatSigned(
          item.bestScore
        )}p)</span></td>
          </tr>
        `;
      })
      .join('');

    profileStatsBody.innerHTML = `
      <table class="summary-table">
        <thead>
          <tr>
            <th>Jucător</th>
            <th>Victorii / Meciuri</th>
            <th>Puncte Totale (Record)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;

    profileStatsBody.querySelectorAll('.js-view-player-profile').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.getAttribute('data-user-id');
        if (uid) openPublicPlayerProfileModal(uid);
      });
    });
  }
}

async function openProfileStatsModal(defaultTab = 'overview') {
  activeStatsTab = defaultTab;
  statsPlayerTitle.textContent = state.user?.displayName || 'Jucător';
  profileStatsBody.innerHTML = `<p class="settings-hint">Se încarcă statisticile profilului...</p>`;
  modalProfileStats.classList.remove('hidden');

  try {
    const resp = await fetch('/api/stats/me', {
      headers: {
        Authorization: `Bearer ${state.accessToken}`,
      },
    });
    const data = await resp.json();
    if (!data.ok) {
      profileStatsBody.innerHTML = `<p class="settings-hint">${escapeHtml(
        data.error || 'Nu s-au putut încărca statisticile.'
      )}</p>`;
      return;
    }
    cachedProfileStats = data;
    renderProfileStatsTab();
  } catch {
    profileStatsBody.innerHTML = `<p class="settings-hint">Eroare de conexiune la încărcarea statisticilor.</p>`;
  }
}

btnOpenProfileStats.addEventListener('click', () => {
  openProfileStatsModal('overview');
});

document.querySelectorAll('.stats-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeStatsTab = btn.getAttribute('data-stats-tab') || 'overview';
    renderProfileStatsTab();
  });
});

function formatRemainingTimeRo(nextIso) {
  const diffMs = Math.max(0, new Date(nextIso).getTime() - Date.now());
  const totalHours = Math.ceil(diffMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0 && hours > 0) {
    return `${days} ${days === 1 ? 'zi' : 'zile'} și ${hours} ${hours === 1 ? 'oră' : 'ore'}`;
  }
  if (days > 0) {
    return `${days} ${days === 1 ? 'zi' : 'zile'}`;
  }
  return `${Math.max(1, hours)} ${hours === 1 ? 'oră' : 'ore'}`;
}

function renderAccountSettingsModal() {
  const accountTabBtn = document.querySelector('.settings-tab[data-settings-tab="account"]');
  const isDemo = Boolean(state.isGuestDemo);
  accountTabBtn?.classList.toggle('hidden', isDemo);

  if (isDemo) {
    if (activeSettingsTab === 'account') {
      switchSettingsTab('gameplay');
    }
    syncSettingsPreferencesControls();
    return;
  }

  const u = state.user;
  if (!u) return;

  settingsAccountUsername.textContent = u.accountUsername || '-';
  settingsAccountEmail.textContent = u.email || '-';
  settingsCurrentNickname.textContent = u.displayName || '-';
  inputSettingsNickname.value = '';

  const avatarPrev = document.getElementById('settings-avatar-preview');
  const btnRemoveAvatar = document.getElementById('btn-remove-avatar');
  if (avatarPrev) {
    avatarPrev.innerHTML = renderAvatarHtml(u.displayName, u.avatarUrl, 'lg');
  }
  btnRemoveAvatar?.classList.toggle('hidden', !u.avatarUrl);

  const nextIso = u.nextDisplayNameChangeAt;
  const isLocked = Boolean(nextIso && new Date(nextIso).getTime() > Date.now());

  if (isLocked) {
    const remaining = formatRemainingTimeRo(nextIso);
    const formattedDate = new Date(nextIso).toLocaleString('ro-RO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    settingsCooldownBadge.textContent = `Blocat (${remaining})`;
    settingsCooldownBadge.className = 'cooldown-badge locked';
    settingsCooldownHint.textContent = `Ai schimbat recent nickname-ul. Îl vei putea modifica din nou peste ${remaining} (pe ${formattedDate}).`;
    inputSettingsNickname.disabled = true;
    btnSaveSettingsNickname.disabled = true;
  } else {
    const days = u.cooldownDays || 5;
    settingsCooldownBadge.textContent = 'Disponibil acum';
    settingsCooldownBadge.className = 'cooldown-badge available';
    settingsCooldownHint.textContent = `Poți schimba nickname-ul acum. După salvare, următoarea modificare va fi disponibilă peste ${days} zile.`;
    inputSettingsNickname.disabled = false;
    btnSaveSettingsNickname.disabled = false;
  }

  const pwaSec = document.getElementById('settings-pwa-section');
  if (pwaSec) {
    pwaSec.classList.toggle('hidden', !deferredInstallPrompt || isStandaloneApp());
  }

  syncSettingsPreferencesControls();
}

let activeSettingsTab = 'account';
function switchSettingsTab(tabName) {
  activeSettingsTab = tabName;
  document.querySelectorAll('.settings-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-settings-tab') === tabName);
  });
  document
    .getElementById('settings-pane-account')
    ?.classList.toggle('hidden', tabName !== 'account');
  document
    .getElementById('settings-pane-gameplay')
    ?.classList.toggle('hidden', tabName !== 'gameplay');
  document
    .getElementById('settings-pane-audio')
    ?.classList.toggle('hidden', tabName !== 'audio');
}

document.querySelectorAll('.settings-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchSettingsTab(btn.getAttribute('data-settings-tab') || 'account');
  });
});

function syncSettingsPreferencesControls() {
  const p = state.prefs;
  document.querySelectorAll('[data-pref-confirm]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-pref-confirm') === p.confirmCardPlay);
  });
  document.querySelectorAll('[data-pref-sort]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-pref-sort') === p.handSort);
  });
  document.querySelectorAll('[data-pref-theme]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-pref-theme') === p.tableTheme);
  });

  const chkSound = document.getElementById('chk-pref-sound');
  const rngVol = document.getElementById('rng-pref-volume');
  const lblVol = document.getElementById('lbl-pref-volume');
  const chkAlert = document.getElementById('chk-pref-turn-alert');
  const chkVib = document.getElementById('chk-pref-vibrate');
  const chkAnim = document.getElementById('chk-pref-animations');
  const chkEmotes = document.getElementById('chk-pref-emotes');

  if (chkSound) chkSound.checked = Boolean(p.soundEnabled);
  if (rngVol) rngVol.value = String(p.soundVolume ?? 70);
  if (lblVol) lblVol.textContent = `${p.soundVolume ?? 70}%`;
  if (chkAlert) chkAlert.checked = Boolean(p.turnAlert);
  if (chkVib) chkVib.checked = Boolean(p.vibrateOnTurn);
  if (chkAnim) chkAnim.checked = p.smoothAnimations !== false;
  if (chkEmotes) chkEmotes.checked = p.emotesEnabled !== false;

  const hideEmoteControls = p.emotesEnabled === false;
  document.getElementById('game-emote-wrap')?.classList.toggle('hidden', hideEmoteControls);
  document.getElementById('lobby-emote-wrap')?.classList.toggle('hidden', hideEmoteControls);
}

let savePrefsTimeout = null;
function updatePreference(patch) {
  state.prefs = {
    ...state.prefs,
    ...patch,
  };
  localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(state.prefs));
  document.body.dataset.tableTheme = state.prefs.tableTheme || 'emerald';
  syncSettingsPreferencesControls();

  // Re-randăm mâna dacă suntem în joc (ex. s-a schimbat sortarea sau modul 2-click)
  if (state.room?.status === 'in_game' && state.room.game) {
    const me = state.room.game.players.find((pl) => pl.id === state.user?.id);
    renderMyHand(state.room.game, me);
  }

  // Sincronizare asincronă în contul Supabase (cu debounce scurt)
  if (state.accessToken) {
    clearTimeout(savePrefsTimeout);
    savePrefsTimeout = setTimeout(() => {
      fetch('/api/auth/preferences', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.accessToken}`,
        },
        body: JSON.stringify({ preferences: state.prefs }),
      }).catch(() => {});
    }, 350);
  }
}

document.querySelectorAll('[data-pref-confirm]').forEach((btn) => {
  btn.addEventListener('click', () => {
    updatePreference({ confirmCardPlay: btn.getAttribute('data-pref-confirm') });
  });
});

document.querySelectorAll('[data-pref-sort]').forEach((btn) => {
  btn.addEventListener('click', () => {
    updatePreference({ handSort: btn.getAttribute('data-pref-sort') });
  });
});

document.querySelectorAll('[data-pref-theme]').forEach((btn) => {
  btn.addEventListener('click', () => {
    updatePreference({ tableTheme: btn.getAttribute('data-pref-theme') });
  });
});

document.getElementById('chk-pref-animations')?.addEventListener('change', (e) => {
  updatePreference({ smoothAnimations: e.target.checked });
});

document.getElementById('chk-pref-emotes')?.addEventListener('change', (e) => {
  updatePreference({ emotesEnabled: e.target.checked });
});

function setupEmoteControl(triggerId, trayId) {
  const triggerBtn = document.getElementById(triggerId);
  const trayEl = document.getElementById(trayId);
  if (!triggerBtn || !trayEl) return;

  triggerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = trayEl.classList.contains('hidden');
    document.querySelectorAll('.emote-picker-tray').forEach((t) => t.classList.add('hidden'));
    if (willOpen) {
      trayEl.classList.remove('hidden');
    }
  });

  trayEl.querySelectorAll('.emote-opt-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const emoji = btn.getAttribute('data-emote');
      trayEl.classList.add('hidden');
      if (!emoji) return;
      triggerBtn.disabled = true;
      setTimeout(() => {
        triggerBtn.disabled = false;
      }, 1800);
      socket.emit('room:emote', { emoji }, (res) => {
        if (res && !res.ok && !res.cooldown) {
          showToast(res.error || 'Nu s-a putut trimite reacția.', true);
        }
      });
    });
  });
}

setupEmoteControl('btn-game-emote', 'game-emote-tray');
setupEmoteControl('btn-lobby-emote', 'lobby-emote-tray');

document.addEventListener('click', () => {
  document.querySelectorAll('.emote-picker-tray').forEach((t) => t.classList.add('hidden'));
});

document.getElementById('chk-pref-sound')?.addEventListener('change', (e) => {
  updatePreference({ soundEnabled: e.target.checked });
});

document.getElementById('rng-pref-volume')?.addEventListener('input', (e) => {
  const val = Number(e.target.value);
  const lbl = document.getElementById('lbl-pref-volume');
  if (lbl) lbl.textContent = `${val}%`;
  updatePreference({ soundVolume: val });
});

document.getElementById('btn-test-sound')?.addEventListener('click', () => {
  playYourTurnAlert((state.prefs.soundVolume ?? 70) / 100);
});

document.getElementById('chk-pref-turn-alert')?.addEventListener('change', (e) => {
  updatePreference({ turnAlert: e.target.checked });
});

document.getElementById('chk-pref-vibrate')?.addEventListener('change', (e) => {
  updatePreference({ vibrateOnTurn: e.target.checked });
  if (e.target.checked) triggerTurnVibration();
});

document.getElementById('btn-game-settings')?.addEventListener('click', () => {
  switchSettingsTab('gameplay');
  renderAccountSettingsModal();
  modalAccountSettings.classList.remove('hidden');
});

document.getElementById('form-settings-password')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const newPassInput = document.getElementById('input-settings-new-pass');
  const confPassInput = document.getElementById('input-settings-confirm-pass');
  const saveBtn = document.getElementById('btn-save-settings-pass');
  if (!newPassInput || !confPassInput || !supabaseClient) return;

  if (newPassInput.value.length < 6) {
    showToast('Parola nouă trebuie să aibă cel puțin 6 caractere.', true);
    return;
  }
  if (newPassInput.value !== confPassInput.value) {
    showToast('Parolele introduse nu coincid!', true);
    return;
  }

  saveBtn.disabled = true;
  try {
    const { error } = await supabaseClient.auth.updateUser({
      password: newPassInput.value,
    });
    if (error) {
      showToast(error.message || 'Nu s-a putut actualiza parola.', true);
      return;
    }
    newPassInput.value = '';
    confPassInput.value = '';
    showToast('Parola contului a fost schimbată cu succes!', false);
  } catch {
    showToast('Eroare la actualizarea parolei.', true);
  } finally {
    saveBtn.disabled = false;
  }
});

function cropAndCompressAvatar(file, targetSize = 192) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Selectează un fișier imagine valid (JPG, PNG, WEBP).'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement('canvas');
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Decupare pătrată pe centru (ca imaginea să nu fie deformată)
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = Math.floor((img.naturalWidth - side) / 2);
      const sy = Math.floor((img.naturalHeight - side) / 2);

      ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob && webpBlob.type === 'image/webp') {
            resolve({ blob: webpBlob, ext: 'webp' });
            return;
          }
          canvas.toBlob(
            (jpegBlob) => {
              if (!jpegBlob) {
                reject(new Error('Nu s-a putut procesa imaginea.'));
                return;
              }
              resolve({ blob: jpegBlob, ext: 'jpg' });
            },
            'image/jpeg',
            0.86
          );
        },
        'image/webp',
        0.86
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Imaginea selectată nu a putut fi citită.'));
    };

    img.src = objectUrl;
  });
}

const inputAvatarFile = document.getElementById('input-avatar-file');
const btnChooseAvatar = document.getElementById('btn-choose-avatar');
const btnRemoveAvatar = document.getElementById('btn-remove-avatar');

btnChooseAvatar?.addEventListener('click', () => {
  inputAvatarFile?.click();
});

inputAvatarFile?.addEventListener('change', async () => {
  const file = inputAvatarFile.files?.[0];
  inputAvatarFile.value = '';
  if (!file || !supabaseClient || !state.user) return;

  btnChooseAvatar.disabled = true;
  const origText = btnChooseAvatar.textContent;
  btnChooseAvatar.textContent = 'Se încarcă...';

  try {
    const { blob, ext } = await cropAndCompressAvatar(file, 192);
    const storagePath = `${state.user.id}/avatar.${ext}`;

    const { error: uploadErr } = await supabaseClient.storage
      .from('avatars')
      .upload(storagePath, blob, {
        upsert: true,
        contentType: blob.type,
        cacheControl: '3600',
      });

    if (uploadErr) {
      showToast(uploadErr.message || 'Nu s-a putut încărca imaginea.', true);
      return;
    }

    const { data: pubData } = supabaseClient.storage.from('avatars').getPublicUrl(storagePath);
    const freshAvatarUrl = `${pubData.publicUrl}?v=${Date.now()}`;

    const resp = await fetch('/api/auth/avatar', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.accessToken}`,
      },
      body: JSON.stringify({ avatarUrl: freshAvatarUrl }),
    });
    const saved = await resp.json();
    if (!saved.ok) {
      showToast(saved.error || 'Eroare la salvarea imaginii de profil.', true);
      return;
    }

    state.user = saved.user;
    syncMenuHeader();
    renderAccountSettingsModal();
    emitSessionInit();
    showToast('Imaginea de profil a fost actualizată!', false);
  } catch (err) {
    showToast(err?.message || 'Eroare la încărcarea imaginii.', true);
  } finally {
    btnChooseAvatar.disabled = false;
    btnChooseAvatar.textContent = origText;
  }
});

btnRemoveAvatar?.addEventListener('click', async () => {
  if (!state.accessToken) return;
  btnRemoveAvatar.disabled = true;
  try {
    const resp = await fetch('/api/auth/avatar', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.accessToken}`,
      },
      body: JSON.stringify({ avatarUrl: null }),
    });
    const saved = await resp.json();
    if (!saved.ok) {
      showToast(saved.error || 'Nu s-a putut șterge imaginea.', true);
      return;
    }
    state.user = saved.user;
    syncMenuHeader();
    renderAccountSettingsModal();
    emitSessionInit();
    showToast('Imaginea de profil a fost ștearsă.', false);
  } catch {
    showToast('Eroare la ștergerea imaginii.', true);
  } finally {
    btnRemoveAvatar.disabled = false;
  }
});

btnOpenAccountSettings.addEventListener('click', () => {
  switchSettingsTab('account');
  renderAccountSettingsModal();
  modalAccountSettings.classList.remove('hidden');
});

formChangeNickname.addEventListener('submit', async (e) => {
  e.preventDefault();
  const chosen = inputSettingsNickname.value.trim().replace(/\s+/g, ' ');
  if (chosen.length < 2) {
    showToast('Noul nickname trebuie să aibă cel puțin 2 caractere.', true);
    return;
  }

  btnSaveSettingsNickname.disabled = true;
  try {
    const resp = await fetch('/api/auth/display-name', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.accessToken}`,
      },
      body: JSON.stringify({ displayName: chosen }),
    });
    const data = await resp.json();
    if (!data.ok) {
      if (data.nextDisplayNameChangeAt && state.user) {
        state.user.nextDisplayNameChangeAt = data.nextDisplayNameChangeAt;
      }
      renderAccountSettingsModal();
      showToast(data.error || 'Nu s-a putut actualiza nickname-ul.', true);
      return;
    }

    state.user = data.user;
    syncMenuHeader();
    renderAccountSettingsModal();
    emitSessionInit();
    showToast(`Nickname-ul a fost schimbat în „${data.user.displayName}”!`, false);
  } catch {
    showToast('Eroare de conexiune la salvarea nickname-ului.', true);
    renderAccountSettingsModal();
  }
});

/* ==================== PWA (INSTALARE APLICAȚIE PE TELEFON / ANDROID) ==================== */

let deferredInstallPrompt = null;
const pwaInstallBanner = document.getElementById('pwa-install-banner');
const btnPwaInstall = document.getElementById('btn-pwa-install');
const btnPwaDismiss = document.getElementById('btn-pwa-dismiss');
const btnSettingsPwaInstall = document.getElementById('btn-settings-pwa-install');

function isStandaloneApp() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (!isStandaloneApp() && sessionStorage.getItem('pwa_banner_dismissed') !== '1') {
    pwaInstallBanner?.classList.remove('hidden');
  }
});

async function triggerPwaInstall() {
  if (!deferredInstallPrompt) return;
  pwaInstallBanner?.classList.add('hidden');
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  if (choice?.outcome === 'accepted') {
    deferredInstallPrompt = null;
  }
  document.getElementById('settings-pwa-section')?.classList.toggle(
    'hidden',
    !deferredInstallPrompt || isStandaloneApp()
  );
}

btnPwaInstall?.addEventListener('click', triggerPwaInstall);
btnSettingsPwaInstall?.addEventListener('click', triggerPwaInstall);

btnPwaDismiss?.addEventListener('click', () => {
  sessionStorage.setItem('pwa_banner_dismissed', '1');
  pwaInstallBanner?.classList.add('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  pwaInstallBanner?.classList.add('hidden');
  document.getElementById('settings-pwa-section')?.classList.add('hidden');
  showToast('Aplicația Rentz a fost instalată pe telefon!', false);
});

/* ==================== SISTEM PRIETENI, INVITAȚII POP-UP & PROFIL PUBLIC ==================== */

let cachedFriendsData = { friends: [], incomingRequests: [], outgoingRequests: [] };
let activeFriendsTab = 'list';
let friendSearchQuery = '';
let friendSearchResults = [];
let friendSearchDebounce = null;
let pendingInviteRoomCode = null;
let inviteAutoHideTimer = null;

function updateFriendsBadges() {
  const incomingCount = cachedFriendsData.incomingRequests?.length || 0;
  const onlineFriendsCount = (cachedFriendsData.friends || []).filter((f) => f.online).length;

  if (friendsBadgeCount) {
    friendsBadgeCount.textContent = String(incomingCount);
    friendsBadgeCount.classList.toggle('hidden', incomingCount === 0);
  }
  if (tabFriendsReqPill) {
    tabFriendsReqPill.textContent = String(incomingCount);
    tabFriendsReqPill.classList.toggle('hidden', incomingCount === 0);
  }
  if (tabFriendsOnlinePill) {
    tabFriendsOnlinePill.textContent = `${onlineFriendsCount} online`;
  }
}

async function refreshFriendsData({ silent = false } = {}) {
  if (!state.accessToken) return;
  try {
    const resp = await fetch('/api/friends', {
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const data = await resp.json();
    if (!data.ok) {
      if (!silent) showToast(data.error || 'Nu s-au putut încărca prietenii.', true);
      return;
    }
    cachedFriendsData = {
      friends: data.friends || [],
      incomingRequests: data.incomingRequests || [],
      outgoingRequests: data.outgoingRequests || [],
    };
    updateFriendsBadges();
    if (modalFriends && !modalFriends.classList.contains('hidden') && activeFriendsTab !== 'add') {
      renderFriendsModalContent();
    }
  } catch {
    if (!silent) showToast('Eroare la încărcarea listei de prieteni.', true);
  }
}

function switchFriendsTab(tab) {
  activeFriendsTab = tab || 'list';
  document.querySelectorAll('.friends-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-friends-tab') === activeFriendsTab);
  });
  renderFriendsModalContent();
}

document.querySelectorAll('.friends-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchFriendsTab(btn.getAttribute('data-friends-tab') || 'list');
  });
});

function openFriendsModal(initialTab = 'list') {
  activeFriendsTab = initialTab;
  document.querySelectorAll('.friends-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-friends-tab') === activeFriendsTab);
  });
  modalFriends?.classList.remove('hidden');
  renderFriendsModalContent();
  refreshFriendsData({ silent: true });
}

btnOpenFriends?.addEventListener('click', () => openFriendsModal('list'));
btnLobbyInviteFriends?.addEventListener('click', () => openFriendsModal('list'));

function renderPresenceBadgeHtml(online, activity, activityLabel) {
  const cls = online ? activity || 'online' : 'offline';
  return `<span class="presence-badge ${escapeHtml(cls)}"><span class="presence-dot"></span>${escapeHtml(
    activityLabel || (online ? 'Online' : 'Offline')
  )}</span>`;
}

function sendGameInviteToFriend(targetUserId, targetName, btnEl = null) {
  if (!state.room || state.room.status !== 'lobby') {
    showToast('Creează sau intră mai întâi într-un lobby ca să inviți prieteni la masă!', true);
    return;
  }
  if (btnEl) btnEl.disabled = true;
  socket.emit('room:invite_friend', { targetUserId }, (res) => {
    if (!res || !res.ok) {
      if (btnEl) btnEl.disabled = false;
      showToast(res?.error || 'Nu s-a putut trimite invitația.', true);
      return;
    }
    showToast(`Invitația a fost trimisă lui ${targetName}!`, false);
    if (btnEl) {
      btnEl.textContent = '✓ Trimisă';
      setTimeout(() => {
        btnEl.disabled = false;
        btnEl.textContent = '📨 Invită în Joc';
      }, 4000);
    }
  });
}

async function triggerFriendRequestAction(targetUserId, onDone) {
  try {
    const resp = await fetch('/api/friends/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.accessToken}`,
      },
      body: JSON.stringify({ targetUserId }),
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Nu s-a putut trimite cererea.', true);
      return;
    }
    showToast(
      data.autoAccepted
        ? `Tu și ${data.targetName} sunteți acum prieteni!`
        : `Cerere de prietenie trimisă lui ${data.targetName}!`,
      false
    );
    await refreshFriendsData({ silent: true });
    if (typeof onDone === 'function') onDone(data);
  } catch {
    showToast('Eroare la trimiterea cererii de prietenie.', true);
  }
}

async function triggerRespondFriendRequest(friendshipId, accept) {
  try {
    const resp = await fetch('/api/friends/respond', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.accessToken}`,
      },
      body: JSON.stringify({ friendshipId, accept }),
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Nu s-a putut procesa cererea.', true);
      return;
    }
    showToast(accept ? 'Cerere de prietenie acceptată!' : 'Cerere respinsă.', false);
    await refreshFriendsData({ silent: true });
  } catch {
    showToast('Eroare la procesarea cererii.', true);
  }
}

async function triggerRemoveFriend(friendshipId, confirmMsg = null) {
  if (confirmMsg && !window.confirm(confirmMsg)) return;
  try {
    const resp = await fetch(`/api/friends/${encodeURIComponent(friendshipId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const data = await resp.json();
    if (!data.ok) {
      showToast(data.error || 'Acțiunea a eșuat.', true);
      return;
    }
    await refreshFriendsData({ silent: true });
  } catch {
    showToast('Eroare de rețea.', true);
  }
}

function renderFriendsModalContent() {
  if (!friendsModalBody) return;
  const amInLobby = state.room?.status === 'lobby';
  const roomIds = new Set((state.room?.players || []).map((p) => p.id));

  if (activeFriendsTab === 'list') {
    const list = cachedFriendsData.friends || [];
    if (list.length === 0) {
      friendsModalBody.innerHTML = `
        <div class="public-empty-state">
          <div class="public-empty-icon">👥</div>
          <strong>Lista ta de prieteni este goală momentan</strong>
          <p>Caută prietenii după numele lor din joc și adaugă-i ca să vezi când sunt online și să îi inviți rapid la masă!</p>
          <button type="button" id="btn-goto-add-friend" class="btn btn-primary btn-sm">
            ➕ Caută și Adaugă Prieteni
          </button>
        </div>
      `;
      document.getElementById('btn-goto-add-friend')?.addEventListener('click', () => {
        switchFriendsTab('add');
      });
      return;
    }

    const lobbyHint = amInLobby
      ? `<p class="settings-hint">Ești în lobby-ul <strong>${escapeHtml(
          state.room.roomName || state.room.code
        )}</strong> — apasă <strong>📨 Invită în Joc</strong> în dreptul prietenilor online ca să primească pop-up pe ecran!</p>`
      : '';

    const cardsHtml = list
      .map((f) => {
        const alreadyHere = amInLobby && roomIds.has(f.userId);
        const canInvite =
          amInLobby &&
          f.online &&
          f.activity !== 'in_game' &&
          !alreadyHere &&
          state.room.players.length < state.room.maxPlayers;

        let inviteBtnHtml = '';
        if (alreadyHere) {
          inviteBtnHtml = `<span class="mini-chip good-chip">În lobby-ul tău</span>`;
        } else if (canInvite) {
          inviteBtnHtml = `<button type="button" class="btn btn-primary btn-sm js-invite-friend" data-uid="${escapeHtml(
            f.userId
          )}" data-name="${escapeHtml(f.displayName)}">📨 Invită în Joc</button>`;
        }

        return `
          <div class="friend-row-card${f.online ? ' is-online' : ''}">
            <div class="friend-row-left">
              ${renderAvatarHtml(f.displayName, f.avatarUrl, 'md')}
              <div class="friend-name-col">
                <div class="friend-name-line">
                  <span>${escapeHtml(f.displayName)}</span>
                </div>
                ${renderPresenceBadgeHtml(f.online, f.activity, f.activityLabel)}
              </div>
            </div>
            <div class="friend-row-actions">
              ${inviteBtnHtml}
              <button type="button" class="btn btn-outline btn-sm js-friend-profile" data-uid="${escapeHtml(
                f.userId
              )}">👤 Profil</button>
              <button type="button" class="btn btn-danger-ghost btn-sm js-remove-friend" data-fid="${
                f.friendshipId
              }" data-name="${escapeHtml(f.displayName)}" title="Elimină din prieteni">✕</button>
            </div>
          </div>
        `;
      })
      .join('');

    friendsModalBody.innerHTML = `${lobbyHint}<div class="friends-list-stack">${cardsHtml}</div>`;

    friendsModalBody.querySelectorAll('.js-invite-friend').forEach((btn) => {
      btn.addEventListener('click', () => {
        sendGameInviteToFriend(btn.getAttribute('data-uid'), btn.getAttribute('data-name'), btn);
      });
    });
    friendsModalBody.querySelectorAll('.js-friend-profile').forEach((btn) => {
      btn.addEventListener('click', () => {
        openPublicPlayerProfileModal(btn.getAttribute('data-uid'));
      });
    });
    friendsModalBody.querySelectorAll('.js-remove-friend').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.getAttribute('data-fid');
        const nm = btn.getAttribute('data-name');
        triggerRemoveFriend(fid, `Elimini pe ${nm} din lista de prieteni?`);
      });
    });
    return;
  }

  if (activeFriendsTab === 'requests') {
    const incoming = cachedFriendsData.incomingRequests || [];
    const outgoing = cachedFriendsData.outgoingRequests || [];

    if (incoming.length === 0 && outgoing.length === 0) {
      friendsModalBody.innerHTML = `<p class="settings-hint">Nu ai nicio cerere de prietenie în așteptare.</p>`;
      return;
    }

    const incHtml = incoming
      .map(
        (r) => `
          <div class="friend-row-card is-online">
            <div class="friend-row-left">
              ${renderAvatarHtml(r.displayName, r.avatarUrl, 'md')}
              <div class="friend-name-col">
                <div class="friend-name-line">${escapeHtml(r.displayName)}</div>
                <span class="kpi-sub">Vrea să te adauge la prieteni</span>
              </div>
            </div>
            <div class="friend-row-actions">
              <button type="button" class="btn btn-primary btn-sm js-accept-req" data-fid="${
                r.friendshipId
              }">✓ Acceptă</button>
              <button type="button" class="btn btn-ghost btn-sm js-decline-req" data-fid="${
                r.friendshipId
              }">✕ Respinge</button>
              <button type="button" class="btn btn-outline btn-sm js-friend-profile" data-uid="${escapeHtml(
                r.userId
              )}">👤 Profil</button>
            </div>
          </div>
        `
      )
      .join('');

    const outHtml = outgoing
      .map(
        (r) => `
          <div class="friend-row-card">
            <div class="friend-row-left">
              ${renderAvatarHtml(r.displayName, r.avatarUrl, 'md')}
              <div class="friend-name-col">
                <div class="friend-name-line">${escapeHtml(r.displayName)}</div>
                <span class="kpi-sub">Cerere trimisă — în așteptare</span>
              </div>
            </div>
            <div class="friend-row-actions">
              <button type="button" class="btn btn-ghost btn-sm js-cancel-req" data-fid="${
                r.friendshipId
              }">Anulează</button>
            </div>
          </div>
        `
      )
      .join('');

    friendsModalBody.innerHTML = `
      ${
        incoming.length > 0
          ? `<h4 class="settings-section-title">Cereri Primite (${incoming.length})</h4><div class="friends-list-stack">${incHtml}</div>`
          : ''
      }
      ${
        outgoing.length > 0
          ? `<h4 class="settings-section-title">Cereri Trimise (${outgoing.length})</h4><div class="friends-list-stack">${outHtml}</div>`
          : ''
      }
    `;

    friendsModalBody.querySelectorAll('.js-accept-req').forEach((btn) => {
      btn.addEventListener('click', () =>
        triggerRespondFriendRequest(Number(btn.getAttribute('data-fid')), true)
      );
    });
    friendsModalBody.querySelectorAll('.js-decline-req').forEach((btn) => {
      btn.addEventListener('click', () =>
        triggerRespondFriendRequest(Number(btn.getAttribute('data-fid')), false)
      );
    });
    friendsModalBody.querySelectorAll('.js-cancel-req').forEach((btn) => {
      btn.addEventListener('click', () => triggerRemoveFriend(btn.getAttribute('data-fid')));
    });
    friendsModalBody.querySelectorAll('.js-friend-profile').forEach((btn) => {
      btn.addEventListener('click', () =>
        openPublicPlayerProfileModal(btn.getAttribute('data-uid'))
      );
    });
    return;
  }

  // Tab: 'add' (Căutare jucători după nickname)
  friendsModalBody.innerHTML = `
    <div class="friend-search-bar">
      <input
        id="input-friend-search"
        type="text"
        class="text-input"
        placeholder="Scrie numele de jucător (minim 2 litere)..."
        value="${escapeHtml(friendSearchQuery)}"
        autocomplete="off"
      />
    </div>
    <div id="friend-search-results" class="friends-list-stack"></div>
  `;

  const searchInput = document.getElementById('input-friend-search');
  searchInput?.focus();
  renderFriendSearchResultsList();

  searchInput?.addEventListener('input', () => {
    friendSearchQuery = searchInput.value;
    clearTimeout(friendSearchDebounce);
    if (friendSearchQuery.trim().length < 2) {
      friendSearchResults = [];
      renderFriendSearchResultsList();
      return;
    }
    friendSearchDebounce = setTimeout(runFriendSearchNow, 260);
  });
}

async function runFriendSearchNow() {
  const q = friendSearchQuery.trim();
  if (q.length < 2 || !state.accessToken) return;
  try {
    const resp = await fetch(`/api/friends/search?q=${encodeURIComponent(q)}`, {
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const data = await resp.json();
    if (data.ok) {
      friendSearchResults = data.results || [];
      renderFriendSearchResultsList();
    }
  } catch {
    // ignore
  }
}

function renderFriendSearchResultsList() {
  const container = document.getElementById('friend-search-results');
  if (!container) return;

  if (friendSearchQuery.trim().length < 2) {
    container.innerHTML = `<p class="settings-hint">Introdu cel puțin 2 caractere din numele afișat în joc al prietenului tău.</p>`;
    return;
  }
  if (friendSearchResults.length === 0) {
    container.innerHTML = `<p class="settings-hint">Niciun jucător găsit cu numele „${escapeHtml(
      friendSearchQuery.trim()
    )}”.</p>`;
    return;
  }

  container.innerHTML = friendSearchResults
    .map((u) => {
      let actionHtml = '';
      if (u.relation === 'friends') {
        actionHtml = `<span class="mini-chip good-chip">✓ Prieteni</span>`;
      } else if (u.relation === 'outgoing') {
        actionHtml = `<span class="mini-chip">Cerere trimisă</span>`;
      } else if (u.relation === 'incoming') {
        actionHtml = `<button type="button" class="btn btn-primary btn-sm js-search-accept" data-fid="${u.friendshipId}">✓ Acceptă Cererea</button>`;
      } else {
        actionHtml = `<button type="button" class="btn btn-primary btn-sm js-search-add" data-uid="${escapeHtml(
          u.userId
        )}">➕ Adaugă Prieten</button>`;
      }

      return `
        <div class="friend-row-card${u.online ? ' is-online' : ''}">
          <div class="friend-row-left">
            ${renderAvatarHtml(u.displayName, u.avatarUrl, 'md')}
            <div class="friend-name-col">
              <div class="friend-name-line">${escapeHtml(u.displayName)}</div>
              ${renderPresenceBadgeHtml(u.online, u.online ? 'online' : 'offline', u.activityLabel)}
            </div>
          </div>
          <div class="friend-row-actions">
            ${actionHtml}
            <button type="button" class="btn btn-outline btn-sm js-friend-profile" data-uid="${escapeHtml(
              u.userId
            )}">👤 Profil</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.js-search-add').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-uid');
      btn.disabled = true;
      triggerFriendRequestAction(uid, () => runFriendSearchNow());
    });
  });
  container.querySelectorAll('.js-search-accept').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fid = Number(btn.getAttribute('data-fid'));
      await triggerRespondFriendRequest(fid, true);
      runFriendSearchNow();
    });
  });
  container.querySelectorAll('.js-friend-profile').forEach((btn) => {
    btn.addEventListener('click', () => openPublicPlayerProfileModal(btn.getAttribute('data-uid')));
  });
}

async function openPublicPlayerProfileModal(targetUserId) {
  if (!targetUserId || !state.accessToken) return;
  if (targetUserId === state.user?.id) {
    openProfileStatsModal('overview');
    return;
  }

  publicProfileTitle.textContent = 'Se încarcă...';
  publicProfileBody.innerHTML = `<p class="settings-hint">Se încarcă profilul jucătorului...</p>`;
  modalPublicProfile?.classList.remove('hidden');

  try {
    const resp = await fetch(`/api/stats/player/${encodeURIComponent(targetUserId)}`, {
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const data = await resp.json();
    if (!data.ok) {
      publicProfileBody.innerHTML = `<p class="settings-hint">${escapeHtml(
        data.error || 'Nu s-a putut încărca profilul.'
      )}</p>`;
      return;
    }

    const pl = data.player;
    const o = data.overview;
    publicProfileTitle.textContent = pl.displayName;

    const memberSince = pl.createdAt
      ? new Date(pl.createdAt).toLocaleDateString('ro-RO', {
          month: 'long',
          year: 'numeric',
        })
      : '';

    const amInLobby = state.room?.status === 'lobby';
    const alreadyInMyLobby = (state.room?.players || []).some((x) => x.id === pl.userId);

    let heroActionsHtml = '';
    if (pl.relation === 'friends') {
      heroActionsHtml = `<span class="mini-chip good-chip">✓ Prietenul tău</span>`;
      if (amInLobby && pl.online && pl.activity !== 'in_game' && !alreadyInMyLobby) {
        heroActionsHtml += ` <button type="button" id="btn-pubprof-invite" class="btn btn-primary btn-sm">📨 Invită în Joc</button>`;
      }
    } else if (pl.relation === 'none') {
      heroActionsHtml = `<button type="button" id="btn-pubprof-add" class="btn btn-primary btn-sm">➕ Adaugă Prieten</button>`;
    } else if (pl.relation === 'outgoing') {
      heroActionsHtml = `<span class="mini-chip">Cerere de prietenie trimisă</span>`;
    } else if (pl.relation === 'incoming') {
      heroActionsHtml = `<button type="button" id="btn-pubprof-accept" class="btn btn-primary btn-sm">✓ Acceptă Cererea</button>`;
    }

    const vsHtml =
      data.vsMe && data.vsMe.sharedMatches > 0
        ? `
          <div class="settings-section">
            <h4 class="settings-section-title">⚔️ Palmares Direct: Tu vs. ${escapeHtml(
              pl.displayName
            )}</h4>
            <p class="settings-hint">
              Meciuri comune: <strong>${data.vsMe.sharedMatches}</strong> &nbsp;·&nbsp;
              <span class="seat-score pos">Tu înaintea lui: ${data.vsMe.myWinsVsTarget}×</span> &nbsp;·&nbsp;
              <span class="seat-score neg">El înaintea ta: ${data.vsMe.targetWinsVsMe}×</span>
            </p>
          </div>
        `
        : '';

    const medals = ['🥇', '🥈', '🥉'];
    const recentHtml =
      data.recentMatches && data.recentMatches.length > 0
        ? data.recentMatches
            .slice(0, 6)
            .map((m) => {
              const dt = new Date(m.createdAt).toLocaleDateString('ro-RO', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              });
              const med = m.targetPlace ? medals[m.targetPlace - 1] || `#${m.targetPlace}` : '-';
              const scCls = m.targetScore >= 0 ? 'pos' : 'neg';
              return `
                <div class="rival-row">
                  <span><strong>${med} Locul ${m.targetPlace || '-'}</strong> · <span class="seat-score ${scCls}">${formatSigned(
                m.targetScore
              )}p</span></span>
                  <span class="kpi-sub">${dt} · ${m.numPlayers} jucători</span>
                </div>
              `;
            })
            .join('')
        : `<p class="settings-hint">Niciun meci finalizat înregistrat încă.</p>`;

    publicProfileBody.innerHTML = `
      <div class="public-profile-hero">
        <div class="public-profile-hero-left">
          ${renderAvatarHtml(pl.displayName, pl.avatarUrl, 'lg')}
          <div class="public-profile-meta">
            <h4>${escapeHtml(pl.displayName)}</h4>
            ${renderPresenceBadgeHtml(pl.online, pl.activity, pl.activityLabel)}
            ${memberSince ? `<span class="kpi-sub">Membru din ${escapeHtml(memberSince)}</span>` : ''}
          </div>
        </div>
        <div class="friend-row-actions">${heroActionsHtml}</div>
      </div>

      ${vsHtml}

      <div class="stats-kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Meciuri Jucate</span>
          <span class="kpi-value">${o.totalMatches}</span>
          <span class="kpi-sub">Podiumuri (Top 3): ${o.podiums}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Locul 1 (Victorii)</span>
          <span class="kpi-value gold">🏆 ${o.wins}</span>
          <span class="kpi-sub">Rată câștig: ${o.winRate}%</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Record Puncte / Meci</span>
          <span class="kpi-value pos">${formatSigned(o.bestScore)}</span>
          <span class="kpi-sub">Medie: ${formatSigned(o.avgScore)}p</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Serie Maximă Victorii</span>
          <span class="kpi-value gold">🔥 ${o.bestWinStreak}</span>
          <span class="kpi-sub">Victorii 0 Exact: 🎯 ${o.zeroWins}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Runde Pe Nevăzute</span>
          <span class="kpi-value">${o.blindRoundsChosen} (${o.blindRate ?? 0}%)</span>
          <span class="kpi-sub">Din ${o.blindEligibleRounds ?? 0} runde la alegere</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">10♣ vs K♥</span>
          <span class="kpi-value">${o.tenOfClubsTaken} / ${o.kingOfHeartsTaken}</span>
          <span class="kpi-sub">🍀 10♣ luate / 👑 K♥ încasate</span>
        </div>
      </div>

      <div class="evolution-card">
        <h4 class="settings-section-title">📈 Evoluție Scor (Ultimele ${data.evolution.length} meciuri)</h4>
        ${buildEvolutionSvg(data.evolution)}
      </div>

      <div class="settings-section">
        <h4 class="settings-section-title">📜 Ultimele Partide</h4>
        <div class="rivals-list">${recentHtml}</div>
      </div>
    `;

    document.getElementById('btn-pubprof-add')?.addEventListener('click', (e) => {
      e.currentTarget.disabled = true;
      triggerFriendRequestAction(pl.userId, () => openPublicPlayerProfileModal(pl.userId));
    });
    document.getElementById('btn-pubprof-accept')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      await triggerRespondFriendRequest(pl.friendshipId, true);
      openPublicPlayerProfileModal(pl.userId);
    });
    document.getElementById('btn-pubprof-invite')?.addEventListener('click', (e) => {
      sendGameInviteToFriend(pl.userId, pl.displayName, e.currentTarget);
    });
  } catch {
    publicProfileBody.innerHTML = `<p class="settings-hint">Eroare la încărcarea profilului.</p>`;
  }
}

// Evenimente Socket.IO în timp real pentru Prieteni & Pop-up Invitații în Joc
socket.on('friends:request_received', (payload) => {
  showToast(`👥 ${payload?.fromNickname || 'Un jucător'} ți-a trimis o cerere de prietenie!`, false);
  if (state.prefs.soundEnabled) {
    playEmotePopSound((state.prefs.soundVolume ?? 70) / 100);
  }
  refreshFriendsData({ silent: true });
});

socket.on('friends:accepted', (payload) => {
  showToast(`🎉 ${payload?.byNickname || 'Un jucător'} a acceptat cererea ta de prietenie!`, false);
  refreshFriendsData({ silent: true });
});

socket.on('friends:updated', () => {
  refreshFriendsData({ silent: true });
});

socket.on('friends:presence_changed', () => {
  if (modalFriends && !modalFriends.classList.contains('hidden')) {
    refreshFriendsData({ silent: true });
  }
});

function hideGameInvitePopup() {
  pendingInviteRoomCode = null;
  clearTimeout(inviteAutoHideTimer);
  gameInvitePopup?.classList.add('hidden');
}

socket.on('room:invite_received', (inv) => {
  if (!inv?.roomCode) return;
  // Nu afișăm pop-up peste un meci activ în desfășurare
  if (state.room?.status === 'in_game') return;

  pendingInviteRoomCode = inv.roomCode;
  if (invitePopupAvatar) {
    invitePopupAvatar.innerHTML = renderAvatarHtml(inv.fromNickname, inv.fromAvatarUrl, 'md');
  }
  if (invitePopupTitle) {
    invitePopupTitle.textContent = `${inv.fromNickname} te invită în joc!`;
  }
  if (invitePopupSub) {
    const vis = inv.isPublic ? 'Publică' : 'Privată';
    invitePopupSub.textContent = `${inv.roomName} · ${inv.playerCount}/${inv.maxPlayers} jucători (${vis})`;
  }
  gameInvitePopup?.classList.remove('hidden');

  if (state.prefs.soundEnabled && state.prefs.turnAlert) {
    playYourTurnAlert((state.prefs.soundVolume ?? 70) / 100);
  }

  clearTimeout(inviteAutoHideTimer);
  inviteAutoHideTimer = setTimeout(hideGameInvitePopup, 25000);
});

btnAcceptGameInvite?.addEventListener('click', () => {
  const code = pendingInviteRoomCode;
  hideGameInvitePopup();
  if (!code) return;
  modalFriends?.classList.add('hidden');
  modalPublicProfile?.classList.add('hidden');
  joinRoomByCode(code);
});

btnDeclineGameInvite?.addEventListener('click', () => {
  hideGameInvitePopup();
});

/* ==================== PANOU ADMINISTRATOR ==================== */

const adminState = {
  activeTab: 'overview',
  data: null,
  loading: false,
  userSearch: '',
  userSort: 'recent_seen', // 'recent_seen' | 'newest' | 'most_matches'
  versionSearch: '',
  versionOrder: 'desc', // 'desc' (cele mai noi) | 'asc' (de la V1.0)
};

function formatUptimeRo(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}z ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)} min`;
}

function formatDateTimeRo(isoStr) {
  if (!isoStr) return 'Niciodată';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ro-RO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRelativeAgoRo(isoStr) {
  if (!isoStr) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
  if (diffSec < 90) return 'acum câteva secunde';
  if (diffSec < 3600) return `acum ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `acum ${Math.floor(diffSec / 3600)}h`;
  const days = Math.floor(diffSec / 86400);
  return days === 1 ? 'acum o zi' : `acum ${days} zile`;
}

async function fetchAdminOverview({ showErrors = true } = {}) {
  if (!state.accessToken || !state.user?.isAdmin) return;
  adminState.loading = true;
  if (!adminState.data && adminDashboardBody) {
    adminDashboardBody.innerHTML = `<p class="settings-hint">Se încarcă datele de administrare...</p>`;
  }
  if (btnRefreshAdmin) btnRefreshAdmin.disabled = true;

  try {
    const resp = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const data = await resp.json();
    if (!data.ok) {
      if (showErrors) showToast(data.error || 'Acces refuzat.', true);
      if (resp.status === 403 || resp.status === 401) {
        modalAdminDashboard?.classList.add('hidden');
      }
      return;
    }

    adminState.data = data;
    if (adminGeneratedAt) {
      adminGeneratedAt.textContent = `Actualizat: ${new Date(
        data.generatedAt || Date.now()
      ).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    }
    if (adminTabLivePill) {
      adminTabLivePill.textContent = String(data.live?.onlineNow ?? 0);
    }
    if (adminTabUsersPill) {
      adminTabUsersPill.textContent = String(data.kpis?.totalAccounts ?? 0);
    }
    if (adminTabMatchesPill) {
      adminTabMatchesPill.textContent = String(data.kpis?.totalMatches ?? 0);
    }
    if (data.currentVersion?.version) {
      setDisplayedAppVersion(data.currentVersion.version);
      if (adminTabVersionsPill) {
        adminTabVersionsPill.textContent = data.currentVersion.version;
      }
    }
    renderAdminDashboardBody();
  } catch {
    if (showErrors) {
      showToast('Eroare de conexiune la încărcarea panoului de administrator.', true);
    }
  } finally {
    adminState.loading = false;
    if (btnRefreshAdmin) btnRefreshAdmin.disabled = false;
  }
}

function openAdminDashboardModal() {
  if (!state.user?.isAdmin) return;
  modalAdminDashboard?.classList.remove('hidden');
  fetchAdminOverview({ showErrors: true });
}

btnOpenAdmin?.addEventListener('click', openAdminDashboardModal);
btnRefreshAdmin?.addEventListener('click', () => fetchAdminOverview({ showErrors: true }));

document.querySelectorAll('.admin-tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    adminState.activeTab = tabBtn.dataset.adminTab || 'overview';
    document.querySelectorAll('.admin-tab').forEach((b) => {
      b.classList.toggle('active', b === tabBtn);
    });
    renderAdminDashboardBody();
  });
});

function renderAdminDailyChartHtml(dailySeries) {
  if (!Array.isArray(dailySeries) || dailySeries.length === 0) {
    return `<p class="settings-hint">Seria zilnică nu este disponibilă încă.</p>`;
  }

  let maxVal = 1;
  for (const d of dailySeries) {
    maxVal = Math.max(maxVal, d.activeUsers || 0, d.newAccounts || 0, d.matchesPlayed || 0);
  }

  const lastIdx = dailySeries.length - 1;
  const colsHtml = dailySeries
    .map((d, idx) => {
      const parts = String(d.date || '').split('-');
      const shortDate = parts.length === 3 ? `${parts[2]}.${parts[1]}` : d.date;
      const hAct = Math.max(3, Math.round(((d.activeUsers || 0) / maxVal) * 86));
      const hReg = Math.max(3, Math.round(((d.newAccounts || 0) / maxVal) * 86));
      const hMat = Math.max(3, Math.round(((d.matchesPlayed || 0) / maxVal) * 86));
      const isToday = idx === lastIdx;
      const tip = `${shortDate}: ${d.activeUsers} intrați online · ${d.newAccounts} conturi noi · ${d.matchesPlayed} meciuri`;
      return `
        <div class="admin-day-col${isToday ? ' is-today' : ''}" title="${escapeHtml(tip)}">
          <div class="admin-day-nums">${d.activeUsers}/${d.newAccounts}/${d.matchesPlayed}</div>
          <div class="admin-day-bars">
            <div class="admin-bar active" style="height:${hAct}px"></div>
            <div class="admin-bar reg" style="height:${hReg}px"></div>
            <div class="admin-bar matches" style="height:${hMat}px"></div>
          </div>
          <div class="admin-day-label">${escapeHtml(isToday ? 'Azi' : shortDate)}</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="admin-chart-legend">
      <span><i class="legend-dot active"></i>Intrați online (unici/zi)</span>
      <span><i class="legend-dot reg"></i>Conturi noi create</span>
      <span><i class="legend-dot matches"></i>Meciuri finalizate</span>
      <span class="kpi-sub">(cifrele de sus: Online / Conturi / Meciuri)</span>
    </div>
    <div class="admin-daily-chart-wrap">
      <div class="admin-daily-grid">${colsHtml}</div>
    </div>
  `;
}

function renderAdminOverviewTab(data) {
  const k = data.kpis || {};
  const live = data.live || {};
  const rs = live.roomSnapshot || {};
  const totalAcc = k.totalAccounts || 0;
  const activationPct =
    totalAcc > 0 ? Math.round(((k.playersWithMatches || 0) / totalAcc) * 100) : 0;

  const totalMatches = k.totalMatches || 0;
  const sizeRowsHtml = [3, 4, 5, 6]
    .map((sz) => {
      const cnt = Number(data.matchesBySize?.[String(sz)] || 0);
      const pct = totalMatches > 0 ? Math.round((cnt / totalMatches) * 100) : 0;
      return `
        <div class="admin-size-row">
          <span><strong>${sz} jucători</strong></span>
          <div class="admin-size-track">
            <div class="admin-size-fill" style="width:${pct}%"></div>
          </div>
          <span class="kpi-sub" style="text-align:right">${cnt} (${pct}%)</span>
        </div>
      `;
    })
    .join('');

  return `
    <div class="admin-live-strip">
      <div class="admin-live-pill-box">
        <span class="kpi-label">🟢 Conectați chiar acum</span>
        <strong>${live.onlineNow || 0} jucători online</strong>
        <span class="kpi-sub">Vârf simultan (de la pornire): ${live.peakOnlineSinceBoot || 0}</span>
      </div>
      <div class="admin-live-pill-box">
        <span class="kpi-label">🃏 Activitate mese în timp real</span>
        <strong>${rs.inGameCount || 0} în meci · ${rs.lobbiesCount || 0} în lobby</strong>
        <span class="kpi-sub">${rs.humansInRooms || 0} oameni și ${rs.botsActive || 0} boți la mese · 🎮 ${live.activeGuestDemos || 0} demo (${live.totalGuestDemosStarted || 0} pornite)</span>
      </div>
      <div class="admin-live-pill-box">
        <span class="kpi-label">⏱ Stare server &amp; Uptime</span>
        <strong>Activ (${formatUptimeRo(live.uptimeSeconds)})</strong>
        <span class="kpi-sub">${rs.publicRoomsCount || 0} camere publice · ${rs.privateRoomsCount || 0} private</span>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Conturi Create (Total)</span>
        <span class="kpi-value gold">${totalAcc}</span>
        <span class="kpi-sub">+${k.newAccountsToday || 0} azi · +${k.newAccounts7d || 0} în ultimele 7 zile (${k.completedProfiles || 0} cu nickname)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Intrați Online (Unici)</span>
        <span class="kpi-value pos">${k.activeToday || 0} azi</span>
        <span class="kpi-sub">7 zile (WAU): ${k.active7d || 0} · 30 zile (MAU): ${k.active30d || 0}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Meciuri Jucate (Salvate)</span>
        <span class="kpi-value gold">${totalMatches}</span>
        <span class="kpi-sub">+${k.matchesToday || 0} azi · +${k.matches7d || 0} în 7 zile · ${k.totalRoundsPlayed || 0} runde</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Activare Jucători</span>
        <span class="kpi-value">${activationPct}%</span>
        <span class="kpi-sub">${k.playersWithMatches || 0} din ${totalAcc} conturi au jucat minim 1 meci</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Comunitate &amp; Prietenii</span>
        <span class="kpi-value pos">👥 ${k.acceptedFriendships || 0}</span>
        <span class="kpi-sub">${k.pendingFriendships || 0} cereri de prietenie în așteptare</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Dinamică Partide</span>
        <span class="kpi-value">🤖 ${k.matchesWithBots || 0} / 🔥 ${k.totalBlindRounds || 0}</span>
        <span class="kpi-sub">Meciuri cu boți / Runde Pe Nevăzute (🎯 ${k.zeroExactWins || 0} cu 0 exact)</span>
      </div>
    </div>

    <div class="evolution-card" style="margin-top:14px">
      <h4 class="settings-section-title">📊 Trafic &amp; Activitate pe Ultimele 14 Zile (Fus orar România)</h4>
      ${renderAdminDailyChartHtml(data.dailySeries)}
    </div>

    <div class="settings-section" style="margin-top:14px">
      <h4 class="settings-section-title">🪑 Distribuția Meciurilor după Numărul de Jucători</h4>
      <div class="admin-size-bars">${sizeRowsHtml}</div>
    </div>
  `;
}

function renderAdminLiveTab(data) {
  const live = data.live || {};
  const onlinePlayers = live.onlinePlayers || [];
  const rooms = live.roomSnapshot?.rooms || [];

  const playersHtml =
    onlinePlayers.length > 0
      ? onlinePlayers
          .map(
            (op) => `
          <div class="admin-user-card is-online">
            <div class="friend-row-left">
              ${renderAvatarHtml(op.displayName, op.avatarUrl, 'sm')}
              <div class="friend-name-col">
                <div class="friend-name-line">
                  <button type="button" class="btn-profile-link js-admin-open-profile" data-uid="${escapeHtml(
                    op.userId
                  )}">${escapeHtml(op.displayName)}</button>
                  <span class="kpi-sub">@${escapeHtml(op.username)}</span>
                </div>
                <div class="admin-user-meta-line">
                  ${renderPresenceBadgeHtml(true, op.activity, op.activityLabel)}
                  <span>· Conectat ${escapeHtml(formatRelativeAgoRo(op.connectedSince))}</span>
                  ${op.socketsCount > 1 ? `<span>· ${op.socketsCount} taburi</span>` : ''}
                </div>
              </div>
            </div>
          </div>
        `
          )
          .join('')
      : `<p class="settings-hint">Niciun alt jucător conectat în acest moment.</p>`;

  const roomsHtml =
    rooms.length > 0
      ? rooms
          .map((rm) => {
            const visChip = rm.isGuestDemo
              ? '<span class="mini-chip good-chip">🎮 Demo (fără cont)</span>'
              : rm.isPublic
              ? '<span class="mini-chip good-chip">🌐 Publică</span>'
              : '<span class="mini-chip">🔒 Privată</span>';
            const stateChip =
              rm.status === 'in_game'
                ? `<span class="mini-chip turn-chip">🃏 În meci · Runda ${rm.roundNumber || '?'}/${
                    rm.totalRounds || '?'
                  }${rm.subgameName ? ` · ${escapeHtml(rm.subgameName)}` : ''}${
                    rm.isBlindRound ? ' 🔥×2' : ''
                  }</span>`
                : `<span class="mini-chip">⏳ În lobby (${rm.players.length}/${rm.maxPlayers})</span>`;

            const pList = rm.players
              .map((p) => {
                const tags = [
                  p.isHost ? '👑' : '',
                  p.isBot ? '🤖' : '',
                  p.isAfk ? '💤 AFK' : '',
                  !p.isBot && !p.connected ? '⚠️ Offline' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const scoreTxt = rm.status === 'in_game' ? ` (${formatSigned(p.score)}p)` : '';
                return `<span class="match-player-pill">${tags ? `${tags} ` : ''}${escapeHtml(
                  p.nickname
                )}${scoreTxt}</span>`;
              })
              .join('');

            return `
              <div class="admin-room-card${rm.status === 'in_game' ? ' in-game' : ''}">
                <div class="match-history-top">
                  <div>
                    <strong class="gold-text">#${escapeHtml(rm.code)}</strong> — <strong>${escapeHtml(
              rm.roomName
            )}</strong>
                  </div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap">
                    ${visChip}
                    ${stateChip}
                  </div>
                </div>
                <div class="match-players-pills">${pList}</div>
              </div>
            `;
          })
          .join('')
      : `<p class="settings-hint">Nu există nicio cameră activă (lobby sau meci) în acest moment pe server.</p>`;

  return `
    <div class="settings-section">
      <h4 class="settings-section-title">🟢 Jucători Online Acum (${onlinePlayers.length})</h4>
      <div class="friends-list-stack">${playersHtml}</div>
    </div>

    <div class="settings-section" style="margin-top:14px">
      <h4 class="settings-section-title">🃏 Camere &amp; Meciuri Deschise pe Server (${rooms.length})</h4>
      <div class="friends-list-stack">${roomsHtml}</div>
    </div>
  `;
}

function renderAdminUsersTab(data) {
  const q = adminState.userSearch.trim().toLowerCase();
  let list = (data.users || []).slice();

  if (q) {
    list = list.filter(
      (u) =>
        String(u.username || '')
          .toLowerCase()
          .includes(q) ||
        String(u.displayName || '')
          .toLowerCase()
          .includes(q) ||
        String(u.email || '')
          .toLowerCase()
          .includes(q)
    );
  }

  if (adminState.userSort === 'newest') {
    list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  } else if (adminState.userSort === 'most_matches') {
    list.sort((a, b) => (b.matchesPlayed || 0) - (a.matchesPlayed || 0));
  } else {
    list.sort((a, b) => {
      if (Boolean(a.online) !== Boolean(b.online)) return a.online ? -1 : 1;
      return new Date(b.lastSeenAt || 0) - new Date(a.lastSeenAt || 0);
    });
  }

  const rowsHtml =
    list.length > 0
      ? list
          .map((u) => {
            const shownName = u.displayName || u.username || 'Cont nou';
            const nameNode = u.displayName
              ? `<button type="button" class="btn-profile-link js-admin-open-profile" data-uid="${escapeHtml(
                  u.id
                )}">${escapeHtml(u.displayName)}</button>`
              : `<span>${escapeHtml(u.username)}</span> <span class="mini-chip danger-chip">Fără nickname încă</span>`;
            const adminChip = u.isAdmin
              ? '<span class="mini-chip turn-chip">🛡️ Admin</span>'
              : '';
            const statusNode = u.online
              ? renderPresenceBadgeHtml(true, u.activity, u.activityLabel)
              : `<span class="kpi-sub">Ultima intrare: <strong>${escapeHtml(
                  formatDateTimeRo(u.lastSeenAt)
                )}</strong> (${escapeHtml(formatRelativeAgoRo(u.lastSeenAt))})</span>`;

            return `
              <div class="admin-user-card${u.online ? ' is-online' : ''}">
                <div class="friend-row-left">
                  ${renderAvatarHtml(shownName, u.avatarUrl, 'sm')}
                  <div class="friend-name-col">
                    <div class="friend-name-line">
                      ${nameNode}
                      ${adminChip}
                      <span class="kpi-sub">@${escapeHtml(u.username)}</span>
                    </div>
                    <div class="admin-user-meta-line">
                      <span>✉️ ${escapeHtml(u.email || '—')}</span>
                      <span>· Creat: ${escapeHtml(formatDateTimeRo(u.createdAt))}</span>
                    </div>
                    <div class="admin-user-meta-line">${statusNode}</div>
                  </div>
                </div>
                <div class="admin-user-stats-right">
                  <span class="mini-chip">📅 ${u.activeDays || 1} zile online</span>
                  <span class="mini-chip">🃏 ${u.matchesPlayed || 0} meciuri</span>
                  <span class="mini-chip good-chip">🏆 ${u.wins || 0} victorii</span>
                </div>
              </div>
            `;
          })
          .join('')
      : `<p class="settings-hint">Niciun cont nu corespunde filtrului căutat.</p>`;

  return `
    <div class="admin-toolbar">
      <input
        type="search"
        id="input-admin-user-search"
        class="text-input"
        placeholder="Caută după nickname, @username sau adresă de email..."
        value="${escapeHtml(adminState.userSearch)}"
      />
      <div class="admin-sort-pills">
        <button type="button" class="pref-pill js-admin-sort${
          adminState.userSort === 'recent_seen' ? ' active' : ''
        }" data-sort="recent_seen">Ultima intrare</button>
        <button type="button" class="pref-pill js-admin-sort${
          adminState.userSort === 'newest' ? ' active' : ''
        }" data-sort="newest">Cele mai noi</button>
        <button type="button" class="pref-pill js-admin-sort${
          adminState.userSort === 'most_matches' ? ' active' : ''
        }" data-sort="most_matches">Meciuri jucate</button>
      </div>
    </div>
    <div class="friends-list-stack" id="admin-users-list-container">${rowsHtml}</div>
  `;
}

function renderAdminMatchesTab(data) {
  const list = data.recentMatches || [];
  if (list.length === 0) {
    return `<p class="settings-hint">Nu există meciuri finalizate înregistrate încă.</p>`;
  }

  const medals = ['🥇', '🥈', '🥉'];
  const cardsHtml = list
    .map((m) => {
      const zeroBadge = m.wonByZero
        ? ' <span class="mini-chip turn-chip">🎯 0 Exact</span>'
        : '';
      const pills = (m.players || [])
        .map((pl) => {
          const med = medals[pl.place - 1] || `${pl.place}.`;
          const botTag = pl.wasBot ? '🤖 ' : '';
          const nameHtml =
            pl.userId && !pl.wasBot
              ? `<button type="button" class="btn-profile-link js-admin-open-profile" data-uid="${escapeHtml(
                  pl.userId
                )}">${escapeHtml(pl.displayName)}</button>`
              : escapeHtml(pl.displayName);
          return `<span class="match-player-pill${pl.isWinner ? ' me' : ''}">${med} ${botTag}${nameHtml}: <strong>${formatSigned(
            pl.finalScore
          )}p</strong></span>`;
        })
        .join('');

      return `
        <div class="match-history-card won">
          <div class="match-history-top">
            <div>
              <strong>🏆 Câștigător: ${escapeHtml(m.winnerName)}</strong>${zeroBadge}
              <span class="match-history-meta"> · #${escapeHtml(m.roomCode)} · ${
        m.numPlayers
      } jucători · ${m.totalRounds} runde</span>
            </div>
            <span class="match-history-meta">${escapeHtml(formatDateTimeRo(m.createdAt))}</span>
          </div>
          <div class="match-players-pills">${pills}</div>
        </div>
      `;
    })
    .join('');

  return `<div class="match-history-list">${cardsHtml}</div>`;
}

function renderAdminVersionsTab(data) {
  const rawList = Array.isArray(data.versionHistory) ? data.versionHistory : [];
  const cur = data.currentVersion || rawList[rawList.length - 1] || { version: 'V1.0' };
  const q = adminState.versionSearch.trim().toLowerCase();

  let list = rawList.slice();
  if (adminState.versionOrder === 'desc') {
    list.reverse();
  }
  if (q) {
    list = list.filter(
      (v) =>
        String(v.version || '')
          .toLowerCase()
          .includes(q) ||
        String(v.subject || '')
          .toLowerCase()
          .includes(q) ||
        String(v.shortHash || '')
          .toLowerCase()
          .includes(q)
    );
  }

  const rowsHtml =
    list.length > 0
      ? list
          .map((v) => {
            const extraChip = v.isLatest
              ? ' <span class="mini-chip good-chip">🟢 Activă acum</span>'
              : v.isInitial
              ? ' <span class="mini-chip">🏁 Primul commit</span>'
              : '';
            return `
              <div class="admin-version-row${v.isLatest ? ' is-latest' : ''}">
                <div class="admin-version-main">
                  <span class="admin-version-badge">${escapeHtml(v.version)}</span>
                  <span class="admin-version-subject">${escapeHtml(v.subject)}${extraChip}</span>
                </div>
                <div class="admin-version-meta">
                  <span>#${escapeHtml(v.shortHash || '')}</span>
                  ${v.date ? `<span>· ${escapeHtml(formatDateTimeRo(v.date))}</span>` : ''}
                </div>
              </div>
            `;
          })
          .join('')
      : `<p class="settings-hint">Nicio versiune nu corespunde căutării.</p>`;

  return `
    <div class="admin-live-strip" style="grid-template-columns: repeat(2, minmax(0, 1fr))">
      <div class="admin-live-pill-box">
        <span class="kpi-label">🏷️ Versiune activă în producție</span>
        <strong>${escapeHtml(cur.version)} — Commit #${cur.commitNumber || rawList.length}</strong>
        <span class="kpi-sub">${escapeHtml(cur.subject || '')}</span>
      </div>
      <div class="admin-live-pill-box">
        <span class="kpi-label">📜 Regula de numerotare</span>
        <strong>${rawList.length} versiuni înregistrate</strong>
        <span class="kpi-sub">V1.0 = primul commit · +0.1 automat la fiecare commit nou</span>
      </div>
    </div>

    <div class="admin-toolbar">
      <input
        type="search"
        id="input-admin-version-search"
        class="text-input"
        placeholder="Caută după versiune (ex: V3.2), cuvânt din commit sau hash..."
        value="${escapeHtml(adminState.versionSearch)}"
      />
      <div class="admin-sort-pills">
        <button type="button" class="pref-pill js-admin-ver-order${
          adminState.versionOrder === 'desc' ? ' active' : ''
        }" data-order="desc">Cele mai noi (${escapeHtml(cur.version)} → V1.0)</button>
        <button type="button" class="pref-pill js-admin-ver-order${
          adminState.versionOrder === 'asc' ? ' active' : ''
        }" data-order="asc">De la început (V1.0 → ${escapeHtml(cur.version)})</button>
      </div>
    </div>

    <div class="admin-version-list">${rowsHtml}</div>
  `;
}

function attachAdminBodyListeners() {
  adminDashboardBody?.querySelectorAll('.js-admin-open-profile').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.uid;
      if (uid) openPublicPlayerProfileModal(uid);
    });
  });

  const searchInput = document.getElementById('input-admin-user-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      adminState.userSearch = e.target.value;
      renderAdminDashboardBody();
      const nextInput = document.getElementById('input-admin-user-search');
      if (nextInput) {
        nextInput.focus();
        if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
      }
    });
  }

  adminDashboardBody?.querySelectorAll('.js-admin-sort').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminState.userSort = btn.dataset.sort || 'recent_seen';
      renderAdminDashboardBody();
    });
  });

  const verSearchInput = document.getElementById('input-admin-version-search');
  if (verSearchInput) {
    verSearchInput.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      adminState.versionSearch = e.target.value;
      renderAdminDashboardBody();
      const nextInput = document.getElementById('input-admin-version-search');
      if (nextInput) {
        nextInput.focus();
        if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
      }
    });
  }

  adminDashboardBody?.querySelectorAll('.js-admin-ver-order').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminState.versionOrder = btn.dataset.order || 'desc';
      renderAdminDashboardBody();
    });
  });
}

function renderAdminDashboardBody() {
  if (!adminDashboardBody || !adminState.data) return;
  if (adminState.activeTab === 'live') {
    adminDashboardBody.innerHTML = renderAdminLiveTab(adminState.data);
  } else if (adminState.activeTab === 'users') {
    adminDashboardBody.innerHTML = renderAdminUsersTab(adminState.data);
  } else if (adminState.activeTab === 'matches') {
    adminDashboardBody.innerHTML = renderAdminMatchesTab(adminState.data);
  } else if (adminState.activeTab === 'versions') {
    adminDashboardBody.innerHTML = renderAdminVersionsTab(adminState.data);
  } else {
    adminDashboardBody.innerHTML = renderAdminOverviewTab(adminState.data);
  }
  attachAdminBodyListeners();
}

initAuth();
