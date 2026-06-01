// ───────────────────────────────────────────────────────────
//  src/admin.js — единая точка определения «кто админ».
//  ВАЖНО: ID админа НЕ хранится в .env и НЕ меняется через UI —
//  он зашит здесь намеренно, чтобы исключить случайную подмену.
// ───────────────────────────────────────────────────────────

const ADMIN_ID = 7029771876;

function isAdmin(userId) {
  return Number(userId) === ADMIN_ID;
}

// Express-middleware: пропускает только админа.
function requireAdmin(req, res, next) {
  if (!req.userId) return res.status(401).json({ error: 'unauthorized' });
  if (!isAdmin(req.userId)) return res.status(403).json({ error: 'forbidden' });
  next();
}

module.exports = { ADMIN_ID, isAdmin, requireAdmin };
