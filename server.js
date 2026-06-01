// ───────────────────────────────────────────────────────────
//  server.js — главный файл проекта reelogue (бот + сервер).
//  Запуск: node server.js
// ───────────────────────────────────────────────────────────

require('dotenv').config();
const path = require('path');
const express = require('express');

const db = require('./src/db');
const bot = require('./src/bot');
const { verifyTelegramAuth, signSession, sessionMiddleware } = require('./src/auth');
const { isAdmin } = require('./src/admin');
const apiRouter = require('./src/routes/api');

// ── Конфиг из .env ─────────────────────────────────────────
const {
  BOT_TOKEN,
  PUBLIC_URL = 'http://localhost:3000',
  PORT = 3000,
  SESSION_SECRET = 'dev-insecure-secret',
  DB_PATH = './reelogue.db',
} = process.env;

// ── Инициализация ──────────────────────────────────────────
db.init(DB_PATH);

const app = express();
app.use(express.json());
app.use(sessionMiddleware(SESSION_SECRET)); // кладёт req.userId

// Делаем имя бота доступным фронту (для Login Widget) — через конфиг-эндпоинт.
app.get('/api/config', (_req, res) => {
  res.json({ bot_username: process.env.BOT_USERNAME || '', public_url: PUBLIC_URL });
});

// ── Авторизация через Telegram Login Widget ────────────────
// Widget редиректит сюда (data-auth-url) с параметрами + hash.
app.get('/auth/telegram', (req, res) => {
  const user = verifyTelegramAuth(req.query, BOT_TOKEN);
  if (!user) return res.status(403).send('Ошибка проверки подписи Telegram.');

  const dbUser = db.upsertUser(user);

  // Заблокированным — даём войти, но фронт покажет соответствующий экран,
  // а API режет «пишущие» операции. Если хочется жёсткого блока — раскомментировать:
  // if (dbUser.is_blocked && !isAdmin(dbUser.id)) {
  //   return res.status(403).send('Аккаунт заблокирован.');
  // }

  // Ставим подписанную сессионную cookie на 30 дней.
  const token = signSession({ uid: user.id }, SESSION_SECRET);
  res.setHeader('Set-Cookie',
    `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}` +
    (PUBLIC_URL.startsWith('https') ? '; Secure' : ''));

  res.redirect('/#/profile/' + user.id);
});

app.post('/auth/logout', (_req, res) => {
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// ── API ────────────────────────────────────────────────────
app.use('/api', apiRouter);

// ── Статика сайта + SPA-фолбэк ─────────────────────────────
const siteDir = path.join(__dirname, 'site');
app.use(express.static(siteDir));
app.get('*', (_req, res) => res.sendFile(path.join(siteDir, 'index.html')));

// ── Старт ──────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[reelogue] сервер на http://localhost:${PORT}`);
  console.log(`[reelogue] публичный URL: ${PUBLIC_URL}`);
});

// Бот запускается параллельно в том же процессе.
bot.start({ botToken: BOT_TOKEN, url: PUBLIC_URL });

// Аккуратное завершение.
process.on('SIGINT', () => { bot.stop(); process.exit(0); });
