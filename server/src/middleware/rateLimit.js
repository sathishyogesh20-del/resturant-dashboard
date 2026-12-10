const MAX_ATTEMPTS = 5;
const LOCK_DURATION_MS = 5 * 60 * 1000; // 5 minutes

// Map of client key -> { count, lockedUntil }
const attemptsStore = new Map();

function getClientKey(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/**
 * Middleware to block login attempts while client is locked out.
 */
export function checkLoginRateLimit(req, res, next) {
  const key = getClientKey(req);
  const entry = attemptsStore.get(key);
  if (entry && entry.lockedUntil && Date.now() < entry.lockedUntil) {
    const remainingSeconds = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    return res.status(429).json({
      error: `Too many failed attempts. Try again in ${Math.ceil(remainingSeconds / 60)} minute(s).`,
      lockedUntil: entry.lockedUntil,
      remainingSeconds,
    });
  }
  if (entry && entry.lockedUntil && Date.now() >= entry.lockedUntil) {
    attemptsStore.delete(key);
  }
  return next();
}

/**
 * Record a failed passcode login attempt; lock after 5 consecutive failures.
 */
export function recordFailedLogin(req) {
  const key = getClientKey(req);
  const current = attemptsStore.get(key) || { count: 0, lockedUntil: null };
  const nextCount = current.count + 1;
  if (nextCount >= MAX_ATTEMPTS) {
    const lockedUntil = Date.now() + LOCK_DURATION_MS;
    attemptsStore.set(key, { count: nextCount, lockedUntil });
    return { locked: true, remainingAttempts: 0, lockedUntil };
  }
  attemptsStore.set(key, { count: nextCount, lockedUntil: null });
  return { locked: false, remainingAttempts: MAX_ATTEMPTS - nextCount, lockedUntil: null };
}

/**
 * Clear failure counter upon successful login.
 */
export function resetLoginAttempts(req) {
  attemptsStore.delete(getClientKey(req));
}
