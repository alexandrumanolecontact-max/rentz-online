/**
 * Modul centralizat de securitate pentru Rentz Online:
 * - Headere HTTP de protecție (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy)
 * - Verificare strictă Origin (protecție CSRF și Cross-Site WebSocket Hijacking)
 * - Rate Limiting în memorie pe IP pentru rutele API sensibile
 * - Protecție anti-flood și limită de conexiuni simultane pentru Socket.IO
 */

const RAW_ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

function getClientIp(reqOrHandshake) {
  if (!reqOrHandshake) return 'unknown';

  // Express req (cu app.set('trust proxy', 1))
  if (typeof reqOrHandshake.ip === 'string' && reqOrHandshake.ip) {
    return reqOrHandshake.ip;
  }

  const headers = reqOrHandshake.headers || {};
  const xff = headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }

  return (
    reqOrHandshake.address ||
    reqOrHandshake.socket?.remoteAddress ||
    'unknown'
  );
}

function isOriginAllowed(originHeader, hostHeader) {
  // Cererile same-origin GET sau clienții interni fără Origin sunt permise
  if (!originHeader) return true;

  let parsed;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }

  const normalizedOrigin = parsed.origin.toLowerCase();
  if (RAW_ALLOWED_ORIGINS.length > 0 && RAW_ALLOWED_ORIGINS.includes(normalizedOrigin)) {
    return true;
  }

  // Permite automat cererile venite de pe exact același host (funcționează pe localhost, Render și domeniu custom)
  if (typeof hostHeader === 'string' && hostHeader.trim()) {
    return parsed.host.toLowerCase() === hostHeader.trim().toLowerCase();
  }

  return false;
}

function securityHeadersMiddleware(req, res, next) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.supabase.co",
    "connect-src 'self' ws: wss: https://*.supabase.co",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  );
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

  const isHttps =
    req.secure ||
    (typeof req.headers['x-forwarded-proto'] === 'string' &&
      req.headers['x-forwarded-proto'].includes('https'));
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Protecție suplimentară anti-CSRF pe cererile de modificare a stării (POST / PUT / DELETE)
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, req.headers.host)) {
      return res.status(403).json({ ok: false, error: 'Origine neautorizată.' });
    }
  }

  return next();
}

function createHttpRateLimiter({
  windowMs = 60 * 1000,
  max = 20,
  message = 'Prea multe cereri într-un interval scurt. Încearcă din nou în câteva momente.',
}) {
  const buckets = new Map(); // ip -> { count, resetAt }

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(key);
      }
    }
  }, Math.max(30 * 1000, windowMs));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimiterMiddleware(req, res, next) {
    const ip = getClientIp(req);
    const now = Date.now();
    let entry = buckets.get(ip);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(ip, entry);
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ ok: false, error: message });
    }

    return next();
  };
}

class SocketSecurityGuard {
  constructor({
    maxSocketsPerIp = 12,
    eventWindowMs = 5000,
    maxEventsPerWindow = 28,
    disconnectThreshold = 65,
    roomCreateWindowMs = 60 * 1000,
    maxRoomCreatesPerWindow = 4,
    emoteCooldownMs = 1800,
    inviteCooldownMs = 8000,
  } = {}) {
    this.maxSocketsPerIp = maxSocketsPerIp;
    this.eventWindowMs = eventWindowMs;
    this.maxEventsPerWindow = maxEventsPerWindow;
    this.disconnectThreshold = disconnectThreshold;
    this.roomCreateWindowMs = roomCreateWindowMs;
    this.maxRoomCreatesPerWindow = maxRoomCreatesPerWindow;
    this.emoteCooldownMs = emoteCooldownMs;
    this.inviteCooldownMs = inviteCooldownMs;

    this.ipCounts = new Map(); // ip -> count
    this.roomCreateBuckets = new Map(); // userId -> { count, resetAt }
    this.emoteNextAllowedAt = new Map(); // userId -> timestamp
    this.inviteNextAllowedAt = new Map(); // `${senderId}:${targetId}` -> timestamp

    const cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [uid, entry] of this.roomCreateBuckets.entries()) {
        if (now >= entry.resetAt) {
          this.roomCreateBuckets.delete(uid);
        }
      }
      for (const [uid, allowedAt] of this.emoteNextAllowedAt.entries()) {
        if (now >= allowedAt) {
          this.emoteNextAllowedAt.delete(uid);
        }
      }
      for (const [pairKey, allowedAt] of this.inviteNextAllowedAt.entries()) {
        if (now >= allowedAt) {
          this.inviteNextAllowedAt.delete(pairKey);
        }
      }
    }, 60 * 1000);

    if (typeof cleanupTimer.unref === 'function') {
      cleanupTimer.unref();
    }
  }

  tryRegisterConnection(ip) {
    const current = this.ipCounts.get(ip) || 0;
    if (current >= this.maxSocketsPerIp) {
      return false;
    }
    this.ipCounts.set(ip, current + 1);
    return true;
  }

  releaseConnection(ip) {
    const current = this.ipCounts.get(ip) || 0;
    if (current <= 1) {
      this.ipCounts.delete(ip);
    } else {
      this.ipCounts.set(ip, current - 1);
    }
  }

  createSocketEventLimiter() {
    let count = 0;
    let resetAt = Date.now() + this.eventWindowMs;

    return () => {
      const now = Date.now();
      if (now >= resetAt) {
        count = 1;
        resetAt = now + this.eventWindowMs;
        return { allowed: true, shouldDisconnect: false };
      }
      count += 1;
      if (count > this.disconnectThreshold) {
        return { allowed: false, shouldDisconnect: true };
      }
      if (count > this.maxEventsPerWindow) {
        return { allowed: false, shouldDisconnect: false };
      }
      return { allowed: true, shouldDisconnect: false };
    };
  }

  canCreateRoom(userId) {
    if (!userId) return false;
    const now = Date.now();
    const entry = this.roomCreateBuckets.get(userId);
    if (!entry || now >= entry.resetAt) {
      this.roomCreateBuckets.set(userId, {
        count: 1,
        resetAt: now + this.roomCreateWindowMs,
      });
      return true;
    }
    if (entry.count >= this.maxRoomCreatesPerWindow) {
      return false;
    }
    entry.count += 1;
    return true;
  }

  canSendEmote(userId) {
    if (!userId) return false;
    const now = Date.now();
    const nextAllowed = this.emoteNextAllowedAt.get(userId) || 0;
    if (now < nextAllowed) {
      return false;
    }
    this.emoteNextAllowedAt.set(userId, now + this.emoteCooldownMs);
    return true;
  }

  canInviteFriend(senderId, targetId) {
    if (!senderId || !targetId) return false;
    const key = `${senderId}:${targetId}`;
    const now = Date.now();
    const nextAllowed = this.inviteNextAllowedAt.get(key) || 0;
    if (now < nextAllowed) {
      return false;
    }
    this.inviteNextAllowedAt.set(key, now + this.inviteCooldownMs);
    return true;
  }
}

module.exports = {
  getClientIp,
  isOriginAllowed,
  securityHeadersMiddleware,
  createHttpRateLimiter,
  SocketSecurityGuard,
};
