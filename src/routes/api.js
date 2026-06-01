// ───────────────────────────────────────────────────────────
//  src/routes/api.js — REST API сайта (всё под /api/*)
// ───────────────────────────────────────────────────────────

const express = require('express');
const db = require('../db');
const deezer = require('../deezer');
const { requireAuth } = require('../auth');
const { getTier, ASSIGNABLE_TIERS } = require('../tiers');
const { ADMIN_ID, isAdmin, requireAdmin } = require('../admin');

const router = express.Router();

// Приводит пользователя к публичному виду + добавляет инфо о тарифе.
// Для админа подменяем tier на 'admin', чтобы фронт видел бейдж и фичи.
function publicUser(u) {
  if (!u) return null;
  const tierId = isAdmin(u.id) ? 'admin' : u.tier;
  const tier = getTier(tierId);
  return {
    id: u.id,
    username: u.username,
    first_name: u.first_name,
    photo_url: u.photo_url,
    bio: u.bio,
    tier: tier.id,
    tier_label: tier.label,
    is_blocked: !!u.is_blocked,
    is_admin: isAdmin(u.id),
    features: tier,
  };
}

// Гейт: если пользователь заблокирован — режем все «пишущие» действия.
function blockGate(req, res, next) {
  if (!req.userId) return next();
  const u = db.getUser(req.userId);
  if (u && u.is_blocked && !isAdmin(req.userId)) {
    return res.status(403).json({ error: 'blocked' });
  }
  next();
}

// ── Текущий пользователь ───────────────────────────────────
router.get('/me', (req, res) => {
  if (!req.userId) return res.json({ user: null });
  res.json({ user: publicUser(db.getUser(req.userId)) });
});

router.put('/profile', requireAuth, blockGate, (req, res) => {
  const bio = String(req.body.bio || '').slice(0, 280); // ограничим длину био
  res.json({ user: publicUser(db.updateProfile(req.userId, { bio })) });
});

// ── Поиск в Deezer ─────────────────────────────────────────
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = req.query.type === 'album' ? 'album' : 'track';
  const limit = Math.min(Number(req.query.limit) || 40, 80);
  if (!q) return res.json({ results: [] });
  try {
    const results = type === 'album'
      ? await deezer.searchAlbums(q, limit)
      : await deezer.searchTracks(q, limit);
    res.json({ results });
  } catch (e) {
    console.error('[search]', e.message);
    res.status(502).json({ error: 'deezer_unavailable' });
  }
});

// ── Чарт (главная страница: популярные треки) ──────────────
router.get('/chart', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 40, 100);
  try {
    const tracks = await deezer.chartTracks(limit);
    res.json({ tracks });
  } catch (e) {
    console.error('[chart]', e.message);
    res.status(502).json({ error: 'deezer_unavailable' });
  }
});

// ── Детали трека / альбома (с отзывами и сводкой по reelogue) ──
router.get('/track/:id', async (req, res) => {
  try {
    const item = await deezer.trackDetails(req.params.id);
    const stats = db.itemStats('track', req.params.id);
    const reviews = db.listRatingsForItem('track', req.params.id, 30);
    res.json({ item, stats, reviews });
  } catch (e) {
    res.status(404).json({ error: 'not_found' });
  }
});

router.get('/album/:id', async (req, res) => {
  try {
    const item = await deezer.albumDetails(req.params.id);
    const stats = db.itemStats('album', req.params.id);
    const reviews = db.listRatingsForItem('album', req.params.id, 30);
    res.json({ item, stats, reviews });
  } catch (e) {
    res.status(404).json({ error: 'not_found' });
  }
});

// ── YouTube: ищем videoId для пары "артист — название" ─────
router.get('/youtube', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ id: null });
  try {
    const id = await deezer.youtubeSearchId(q);
    res.json({ id });
  } catch {
    res.json({ id: null });
  }
});

// ── Поиск пользователей ────────────────────────────────────
router.get('/users/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  res.json({ results: db.searchUsers(q).map((u) => publicUser(u)) });
});

// ── Оценки / рецензии ──────────────────────────────────────
router.post('/ratings', requireAuth, blockGate, (req, res) => {
  const b = req.body || {};
  const stars = Number(b.stars);
  // Валидация: 0.5..5.0 с шагом 0.5
  if (!(stars >= 0.5 && stars <= 5 && stars * 2 === Math.round(stars * 2))) {
    return res.status(400).json({ error: 'invalid_stars' });
  }
  if (!b.item_id || !b.title || !['track', 'album'].includes(b.item_type)) {
    return res.status(400).json({ error: 'invalid_item' });
  }
  const rating = db.upsertRating(req.userId, {
    item_type: b.item_type,
    item_id: b.item_id,
    title: String(b.title).slice(0, 200),
    artist: String(b.artist || '').slice(0, 200),
    cover: b.cover || '',
    stars,
    review: String(b.review || '').slice(0, 2000),
  });
  res.json({ rating });
});

router.get('/ratings', (req, res) => {
  const userId = Number(req.query.user);
  if (!userId) return res.status(400).json({ error: 'user_required' });
  res.json({ ratings: db.listRatings(userId) });
});

router.delete('/ratings/:id', requireAuth, blockGate, (req, res) => {
  db.deleteRating(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

// Закрепление рецензии — фича тарифов Collector/Curator (и админу).
router.post('/ratings/:id/pin', requireAuth, blockGate, (req, res) => {
  const user = db.getUser(req.userId);
  const tierId = isAdmin(user.id) ? 'admin' : user.tier;
  if (!getTier(tierId).canPinReviews) {
    return res.status(403).json({ error: 'tier_required', need: 'collector' });
  }
  const pinned = req.body.pinned !== false;
  db.setPinned(Number(req.params.id), req.userId, pinned);
  res.json({ ok: true });
});

// ── Любимое (профиль) ──────────────────────────────────────
router.get('/favorites', (req, res) => {
  const userId = Number(req.query.user);
  if (!userId) return res.status(400).json({ error: 'user_required' });
  res.json({ favorites: db.getFavorites(userId) });
});

router.put('/favorites', requireAuth, blockGate, (req, res) => {
  const user = db.getUser(req.userId);
  const tierId = isAdmin(user.id) ? 'admin' : user.tier;
  const max = getTier(tierId).maxFavorites;
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, max) : [];
  // Минимальная валидация каждого элемента.
  const clean = items
    .filter((it) => it && it.item_id && it.title && ['track', 'album'].includes(it.item_type))
    .map((it) => ({
      item_type: it.item_type,
      item_id: String(it.item_id),
      title: String(it.title).slice(0, 200),
      artist: String(it.artist || '').slice(0, 200),
      cover: it.cover || '',
    }));
  db.setFavorites(req.userId, clean);
  res.json({ favorites: db.getFavorites(req.userId), max });
});

// ── Подписки ───────────────────────────────────────────────
router.post('/follow/:id', requireAuth, blockGate, (req, res) => {
  const target = Number(req.params.id);
  if (!db.getUser(target)) return res.status(404).json({ error: 'no_user' });
  db.follow(req.userId, target);
  res.json({ ok: true, following: true });
});

router.delete('/follow/:id', requireAuth, blockGate, (req, res) => {
  db.unfollow(req.userId, Number(req.params.id));
  res.json({ ok: true, following: false });
});

// ── Профиль (агрегат) ──────────────────────────────────────
router.get('/profile/:id', (req, res) => {
  const id = Number(req.params.id);
  const u = db.getUser(id);
  if (!u) return res.status(404).json({ error: 'no_user' });
  res.json({
    user: publicUser(u),
    favorites: db.getFavorites(id),
    ratings: db.listRatings(id, 30),
    stats: db.stats(id),
    is_following: req.userId ? db.isFollowing(req.userId, id) : false,
    is_self: req.userId === id,
  });
});

// ── Лента активности (требует логина) ──────────────────────
router.get('/feed', requireAuth, (req, res) => {
  res.json({ feed: db.feed(req.userId) });
});

// ════════════════════════════════════════════════════════════
//  Админ-панель — выдача тарифов и блокировка пользователей
// ════════════════════════════════════════════════════════════

// Список всех пользователей.
router.get('/admin/users', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim();
  const users = q ? db.searchUsers(q, 100) : db.listAllUsers(300);
  res.json({ users: users.map(publicUser), admin_id: ADMIN_ID });
});

// Сменить тариф.
router.post('/admin/users/:id/tier', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const tier = String(req.body.tier || '');
  if (id === ADMIN_ID) return res.status(400).json({ error: 'cant_modify_admin' });
  if (!ASSIGNABLE_TIERS.includes(tier)) return res.status(400).json({ error: 'invalid_tier' });
  if (!db.getUser(id)) return res.status(404).json({ error: 'no_user' });
  res.json({ user: publicUser(db.setTier(id, tier)) });
});

// Заблокировать / разблокировать.
router.post('/admin/users/:id/block', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const blocked = !!req.body.blocked;
  if (id === ADMIN_ID) return res.status(400).json({ error: 'cant_modify_admin' });
  if (!db.getUser(id)) return res.status(404).json({ error: 'no_user' });
  res.json({ user: publicUser(db.setBlocked(id, blocked)) });
});

module.exports = router;
