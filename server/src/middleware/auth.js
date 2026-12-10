import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const ADMIN_COOKIE_NAME = 'bistro_admin_token';

/**
 * Issue a signed JWT for the authenticated admin.
 */
export function signAdminToken() {
  return jwt.sign({ role: 'admin' }, env.jwtSecret, { expiresIn: '12h' });
}

/**
 * Set the admin JWT as an httpOnly cookie on the response.
 */
export function setAdminCookie(res, token) {
  res.cookie(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
}

/**
 * Clear the admin auth cookie.
 */
export function clearAdminCookie(res) {
  res.clearCookie(ADMIN_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    path: '/',
  });
}

/**
 * Express middleware that requires a valid admin JWT cookie.
 */
export function requireAdmin(req, res, next) {
  const token = req.cookies?.[ADMIN_COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    req.admin = payload;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}
