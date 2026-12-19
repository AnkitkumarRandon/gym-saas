'use strict';
// Rate limits and request logging. Limits are kept in memory (one server process).

/**
 * Sliding-window limiter. hit(key) returns true while the key is under `max` hits in `windowMs`.
 */
function createLimiter({ max, windowMs }) {
  const hits = new Map();
  function hit(key) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    list.push(now);
    hits.set(key, list);
    return list.length <= max;
  }
  function reset(key) { hits.delete(key); }
  // Forget old keys now and then so memory stays small.
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, list] of hits) if (!list.some((t) => now - t < windowMs)) hits.delete(k);
  }, Math.min(windowMs, 10 * 60 * 1000));
  timer.unref();
  return { hit, reset };
}

/** Express middleware: limit requests per IP (and optional extra key) for one route. */
function limit(limiter, onLimit, keyFn = (req) => req.ip) {
  return (req, res, next) => (limiter.hit(keyFn(req)) ? next() : onLimit(req, res));
}

function requestLogger({ logger = console } = {}) {
  return (req, res, next) => {
    if (req.path.startsWith('/static/') || req.path === '/healthz') return next();
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const who = req.gym ? ` gym=${req.gym.id}` : '';
      logger.log(`${new Date().toISOString()} ${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(0)}ms${who}`);
    });
    return next();
  };
}

function securityHeaders(req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  res.set('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  res.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self'", "script-src 'self'",
    "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'",
  ].join('; '));
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
}

module.exports = { createLimiter, limit, requestLogger, securityHeaders };
