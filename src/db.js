// ───────────────────────────────────────────────────────────
//  src/db.js — SQLite через better-sqlite3 (синхронный, быстрый)
//  Здесь живёт схема и все запросы к базе.
// ───────────────────────────────────────────────────────────

const Database = require('better-sqlite3');
const { DEFAULT_TIER } = require('./tiers');

let db; // singleton-инстанс

// Инициализация: открываем файл, включаем WAL и создаём таблицы.
function init(dbPath) {
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');   // быстрее на конкурентных чтениях
  db.pragma('foreign_keys = ON');

  db.exec(`
    -- Пользователи (id = Telegram user id)
    CREATE TABLE IF NOT EXISTS users (
      id          INTEGER PRIMARY KEY,
      username    TEXT,
      first_name  TEXT,
      photo_url   TEXT,
      bio         TEXT DEFAULT '',
      tier        TEXT DEFAULT '${DEFAULT_TIER}',
      is_blocked  INTEGER DEFAULT 0,
      created_at  INTEGER NOT NULL
    );

    -- Оценки и рецензии. stars: 0.5..5.0 с шагом 0.5.
    -- На одну (пользователь + объект) одна оценка → UNIQUE.
    CREATE TABLE IF NOT EXISTS ratings (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL,
      item_type   TEXT NOT NULL,           -- 'track' | 'album'
      item_id     TEXT NOT NULL,           -- id объекта в Deezer
      title       TEXT NOT NULL,
      artist      TEXT NOT NULL,
      cover       TEXT,
      stars       REAL NOT NULL,
      review      TEXT DEFAULT '',
      pinned      INTEGER DEFAULT 0,
      created_at  INTEGER NOT NULL,
      UNIQUE(user_id, item_type, item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Любимые объекты профиля (до maxFavorites по тарифу), position 1..N
    CREATE TABLE IF NOT EXISTS favorites (
      user_id     INTEGER NOT NULL,
      position    INTEGER NOT NULL,
      item_type   TEXT NOT NULL,
      item_id     TEXT NOT NULL,
      title       TEXT NOT NULL,
      artist      TEXT NOT NULL,
      cover       TEXT,
      PRIMARY KEY (user_id, position),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Подписки: follower → following
    CREATE TABLE IF NOT EXISTS follows (
      follower_id  INTEGER NOT NULL,
      following_id INTEGER NOT NULL,
      created_at   INTEGER NOT NULL,
      PRIMARY KEY (follower_id, following_id),
      FOREIGN KEY (follower_id)  REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_ratings_user    ON ratings(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ratings_item    ON ratings(item_type, item_id);
    CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
  `);

  // Миграция: добавим is_blocked, если запускаемся на старой БД.
  try {
    const cols = db.prepare("PRAGMA table_info(users)").all();
    if (!cols.find((c) => c.name === 'is_blocked')) {
      db.exec("ALTER TABLE users ADD COLUMN is_blocked INTEGER DEFAULT 0");
    }
  } catch (e) { /* ignore */ }

  return db;
}

// ── Пользователи ───────────────────────────────────────────

// Создаёт или обновляет пользователя по данным из Telegram-логина.
// Не трогает bio/tier, если запись уже есть (это редактируемые поля).
function upsertUser(u) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO users (id, username, first_name, photo_url, created_at)
    VALUES (@id, @username, @first_name, @photo_url, @now)
    ON CONFLICT(id) DO UPDATE SET
      username   = excluded.username,
      first_name = excluded.first_name,
      photo_url  = COALESCE(excluded.photo_url, users.photo_url)
  `).run({
    id: u.id,
    username: u.username || null,
    first_name: u.first_name || null,
    photo_url: u.photo_url || null,
    now,
  });
  return getUser(u.id);
}

function getUser(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function updateProfile(id, { bio }) {
  db.prepare('UPDATE users SET bio = ? WHERE id = ?').run(bio ?? '', id);
  return getUser(id);
}

function setTier(id, tier) {
  db.prepare('UPDATE users SET tier = ? WHERE id = ?').run(tier, id);
  return getUser(id);
}

function setBlocked(id, blocked) {
  db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(blocked ? 1 : 0, id);
  return getUser(id);
}

// Поиск пользователей по username / имени.
function searchUsers(q, limit = 30) {
  const like = `%${q}%`;
  return db.prepare(`
    SELECT id, username, first_name, photo_url, tier, is_blocked
    FROM users
    WHERE username LIKE ? OR first_name LIKE ?
    ORDER BY first_name
    LIMIT ?
  `).all(like, like, limit);
}

// Все пользователи (для админ-панели).
function listAllUsers(limit = 200) {
  return db.prepare(`
    SELECT id, username, first_name, photo_url, tier, is_blocked, created_at
    FROM users
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit);
}

// ── Оценки / рецензии ──────────────────────────────────────

// Создаёт или обновляет оценку (одна на пользователя+объект).
function upsertRating(userId, item) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO ratings (user_id, item_type, item_id, title, artist, cover, stars, review, created_at)
    VALUES (@user_id, @item_type, @item_id, @title, @artist, @cover, @stars, @review, @now)
    ON CONFLICT(user_id, item_type, item_id) DO UPDATE SET
      stars      = excluded.stars,
      review     = excluded.review,
      created_at = @now
  `).run({
    user_id: userId,
    item_type: item.item_type,
    item_id: String(item.item_id),
    title: item.title,
    artist: item.artist,
    cover: item.cover || null,
    stars: item.stars,
    review: item.review || '',
    now,
  });
  return getRating(userId, item.item_type, item.item_id);
}

function getRating(userId, type, itemId) {
  return db.prepare(
    'SELECT * FROM ratings WHERE user_id = ? AND item_type = ? AND item_id = ?'
  ).get(userId, type, String(itemId));
}

function getRatingById(id) {
  return db.prepare('SELECT * FROM ratings WHERE id = ?').get(id);
}

function listRatings(userId, limit = 50) {
  return db.prepare(`
    SELECT * FROM ratings
    WHERE user_id = ?
    ORDER BY pinned DESC, created_at DESC
    LIMIT ?
  `).all(userId, limit);
}

function deleteRating(id, userId) {
  return db.prepare('DELETE FROM ratings WHERE id = ? AND user_id = ?').run(id, userId);
}

// Снимает закрепление со всех рецензий пользователя, затем закрепляет одну.
function setPinned(id, userId, pinned) {
  if (pinned) db.prepare('UPDATE ratings SET pinned = 0 WHERE user_id = ?').run(userId);
  return db.prepare('UPDATE ratings SET pinned = ? WHERE id = ? AND user_id = ?')
    .run(pinned ? 1 : 0, id, userId);
}

// Все рецензии по конкретному треку/альбому + автор (для детальной страницы).
function listRatingsForItem(type, itemId, limit = 50) {
  return db.prepare(`
    SELECT r.*, u.username, u.first_name, u.photo_url
    FROM ratings r
    JOIN users u ON u.id = r.user_id
    WHERE r.item_type = ? AND r.item_id = ?
    ORDER BY r.created_at DESC
    LIMIT ?
  `).all(type, String(itemId), limit);
}

// Сводка по треку/альбому: средняя, кол-во.
function itemStats(type, itemId) {
  const row = db.prepare(`
    SELECT COUNT(*) n, COALESCE(AVG(stars), 0) avg_stars
    FROM ratings WHERE item_type = ? AND item_id = ?
  `).get(type, String(itemId));
  return {
    count: row.n,
    avg_stars: Math.round(row.avg_stars * 100) / 100,
  };
}

// ── Любимое ────────────────────────────────────────────────

function getFavorites(userId) {
  return db.prepare('SELECT * FROM favorites WHERE user_id = ? ORDER BY position').all(userId);
}

// Полностью переписывает список любимого одной транзакцией.
const setFavorites = (userId, items) => db.transaction(() => {
  db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId);
  const stmt = db.prepare(`
    INSERT INTO favorites (user_id, position, item_type, item_id, title, artist, cover)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  items.forEach((it, i) => {
    stmt.run(userId, i + 1, it.item_type, String(it.item_id), it.title, it.artist, it.cover || null);
  });
})();

// ── Подписки ───────────────────────────────────────────────

function follow(followerId, followingId) {
  if (followerId === followingId) return;
  db.prepare(`
    INSERT OR IGNORE INTO follows (follower_id, following_id, created_at)
    VALUES (?, ?, ?)
  `).run(followerId, followingId, Date.now());
}

function unfollow(followerId, followingId) {
  db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?')
    .run(followerId, followingId);
}

function isFollowing(followerId, followingId) {
  return !!db.prepare(
    'SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?'
  ).get(followerId, followingId);
}

function countFollowers(userId) {
  return db.prepare('SELECT COUNT(*) n FROM follows WHERE following_id = ?').get(userId).n;
}

function countFollowing(userId) {
  return db.prepare('SELECT COUNT(*) n FROM follows WHERE follower_id = ?').get(userId).n;
}

// ── Лента активности ───────────────────────────────────────

// Оценки/рецензии тех, на кого подписан пользователь.
function feed(userId, limit = 40) {
  return db.prepare(`
    SELECT r.*, u.username, u.first_name, u.photo_url
    FROM ratings r
    JOIN follows f ON f.following_id = r.user_id
    JOIN users   u ON u.id = r.user_id
    WHERE f.follower_id = ?
    ORDER BY r.created_at DESC
    LIMIT ?
  `).all(userId, limit);
}

// ── Статистика профиля ─────────────────────────────────────

function stats(userId) {
  const row = db.prepare(`
    SELECT
      COUNT(*)                                   AS ratings,
      COALESCE(SUM(CASE WHEN review <> '' THEN 1 ELSE 0 END), 0) AS reviews,
      COALESCE(AVG(stars), 0)                    AS avg_stars,
      COALESCE(SUM(CASE WHEN item_type = 'track' THEN 1 ELSE 0 END), 0) AS tracks,
      COALESCE(SUM(CASE WHEN item_type = 'album' THEN 1 ELSE 0 END), 0) AS albums
    FROM ratings WHERE user_id = ?
  `).get(userId);

  // Распределение оценок по звёздам — для расширенной статистики.
  const histogram = db.prepare(`
    SELECT stars, COUNT(*) n FROM ratings WHERE user_id = ? GROUP BY stars ORDER BY stars
  `).all(userId);

  return {
    ...row,
    avg_stars: Math.round(row.avg_stars * 100) / 100,
    followers: countFollowers(userId),
    following: countFollowing(userId),
    histogram,
  };
}

module.exports = {
  init, get db() { return db; },
  upsertUser, getUser, updateProfile, setTier, setBlocked, searchUsers, listAllUsers,
  upsertRating, getRating, getRatingById, listRatings, deleteRating, setPinned,
  listRatingsForItem, itemStats,
  getFavorites, setFavorites,
  follow, unfollow, isFollowing, countFollowers, countFollowing,
  feed, stats,
};
