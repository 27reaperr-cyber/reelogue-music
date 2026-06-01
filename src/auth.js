// ───────────────────────────────────────────────────────────
//  src/auth.js — проверка Telegram Login Widget и сессии
//
//  Верификация (по докам core.telegram.org/widgets/login):
//    data_check_string = отсортированные по ключу "k=v", через '\n'
//    secret_key = SHA256(bot_token)
//    valid = HMAC_SHA256(data_check_string, secret_key) === hash
// ───────────────────────────────────────────────────────────

const crypto = require('crypto');

// Проверяет подпись данных, пришедших от Login Widget.
// Возвращает объект пользователя { id, first_name, username, photo_url, auth_date } либо null.
function verifyTelegramAuth(query, botToken, maxAgeSec = 86400) {
  const { hash, ...data } = query;
  if (!hash || !botToken) return null; // нет подписи или не настроен токен — не валидно

  // Строка для проверки: все поля кроме hash, отсортированные по ключу.
  const checkString = Object.keys(data)
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');

  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const hmac = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');

  // timing-safe сравнение, чтобы не было утечки по времени.
  const a = Buffer.from(hmac);
  const b = Buffer.from(String(hash));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  // Защита от устаревших данных (replay).
  const authDate = Number(data.auth_date) || 0;
  if (Date.now() / 1000 - authDate > maxAgeSec) return null;

  return {
    id: Number(data.id),
    first_name: data.first_name,
    username: data.username,
    photo_url: data.photo_url,
    auth_date: authDate,
  };
}

// ── Сессии: подписанный cookie без внешних зависимостей ──────
// Формат cookie: base64url(payloadJSON).hmacHex

function signSession(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return `${body}.${sig}`;
}

function readSession(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

// Express-middleware: кладёт req.userId, если есть валидная сессия.
function sessionMiddleware(secret) {
  return (req, _res, next) => {
    const cookie = parseCookies(req.headers.cookie || '');
    const session = readSession(cookie.sid, secret);
    req.userId = session?.uid || null;
    next();
  };
}

// Защита роутов, требующих логина.
function requireAuth(req, res, next) {
  if (!req.userId) return res.status(401).json({ error: 'unauthorized' });
  next();
}

// Простой парсер cookie-заголовка.
function parseCookies(header) {
  return header.split(';').reduce((acc, part) => {
    const i = part.indexOf('=');
    if (i > -1) acc[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    return acc;
  }, {});
}

module.exports = {
  verifyTelegramAuth, signSession, sessionMiddleware, requireAuth,
};
