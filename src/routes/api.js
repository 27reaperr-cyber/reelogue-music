// ───────────────────────────────────────────────────────────
//  src/routes/api.js — REST API сайта (всё под /api/*)
// ───────────────────────────────────────────────────────────

const express = require('express');
const db = require('../db');
const deezer = require('../deezer');
const { requireAuth } = require('../auth');
const { getTier } = require('../tiers');

const router = express.Router();

// Приводит пользователя к публичному виду + добавляет инфо о тарифе.
function publicUser(u) {
  if (!u) return null;
  const tier = getTier(u.tier);
  return {
    id: u.id,
    username: u.username,
    first_name: u.first_name,
    photo_url: u.photo_url,
    bio: u.bio,
    tier: tier.id,
    tier_label: tier.label,
    features: tier,
  };
}

// ── Текущий пользователь ───────────────────────────────────
router.get('/me', (req, res) => {
  if (!req.userId) return res.json({ user: null });
  res.json({ user: publicUser(db.getUser(req.userId)) });
});

router.put('/profile', requireAuth, (req, res) => {
  const bio = String(req.body.bio || '').slice(0, 280); // ограничим длину био
  res.json({ user: publicUser(db.updateProfile(req.userId, { bio })) });
});

// ── Поиск в Deezer ─────────────────────────────────────────
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = req.query.type === 'album' ? 'album' : 'track';
  if (!q) return res.json({ results: [] });
  try {
    const results = type === 'album'
      ? await deezer.searchAlbums(q)
      : await deezer.searchTracks(q);
    res.json({ results });
  } catch (e) {
    console.error('[search]', e.message);
    res.status(502).json({ error: 'deezer_unavailable' });
  }
});

// ── Поиск пользователей ────────────────────────────────────
router.get('/users/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  res.json({ results: db.searchUsers(q).map(publicUser) });
});

// ── Оценки / рецензии ──────────────────────────────────────
router.post('/ratings', requireAuth, (req, res) => {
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

router.delete('/ratings/:id', requireAuth, (req, res) => {
  db.deleteRating(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

// Закрепление рецензии — фича тарифов Collector/Curator.
router.post('/ratings/:id/pin', requireAuth, (req, res) => {
  const user = db.getUser(req.userId);
  if (!getTier(user.tier).canPinReviews) {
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

router.put('/favorites', requireAuth, (req, res) => {
  const user = db.getUser(req.userId);
  const max = getTier(user.tier).maxFavorites;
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
router.post('/follow/:id', requireAuth, (req, res) => {
  const target = Number(req.params.id);
  if (!db.getUser(target)) return res.status(404).json({ error: 'no_user' });
  db.follow(req.userId, target);
  res.json({ ok: true, following: true });
});

router.delete('/follow/:id', requireAuth, (req, res) => {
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

module.exports = router;
