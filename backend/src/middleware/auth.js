const jwt = require('jsonwebtoken');

/**
 * Verify JWT Bearer token and attach user context to req.user.
 */
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const token = authHeader.slice(7).trim();
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ error: 'JWT_SECRET is not configured on the server.' });
  }

  try {
    const payload = jwt.verify(token, secret);
    req.user = payload;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

/**
 * Enforce read-write scope; rejects read-only mobile PWA tokens on mutation routes.
 */
function requireReadWrite(req, res, next) {
  if (!req.user || req.user.scope !== 'readwrite') {
    return res.status(403).json({
      error: 'Forbidden: This session has strictly read-only permissions.'
    });
  }
  return next();
}

module.exports = {
  authenticate,
  requireReadWrite
};
