/**
 * Express 4 does not catch rejected promises from async handlers.
 * Wrap every async route so errors reach the global error handler
 * instead of crashing the process.
 */
export const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
