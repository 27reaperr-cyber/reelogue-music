// ───────────────────────────────────────────────────────────
//  src/deezer.js — обёртка над публичным Deezer API (без ключа)
//  Эндпоинты: /search/track и /search/album.
//  Проксируем через сервер, т.к. прямые запросы из браузера
//  упираются в CORS.
// ───────────────────────────────────────────────────────────

const API = process.env.DEEZER_API || 'https://api.deezer.com';

// Универсальный GET с таймаутом (на случай зависшего ответа).
async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Deezer ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// Поиск треков → нормализованные объекты под фронт.
async function searchTracks(q, limit = 24) {
  const url = `${API}/search/track?q=${encodeURIComponent(q)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.data || []).map((t) => ({
    item_type: 'track',
    item_id: String(t.id),
    title: t.title,
    artist: t.artist?.name || '',
    cover: t.album?.cover_medium || t.album?.cover || '',
    preview: t.preview || '',           // 30-сек MP3
    duration: t.duration || 0,
  }));
}

// Поиск альбомов.
async function searchAlbums(q, limit = 24) {
  const url = `${API}/search/album?q=${encodeURIComponent(q)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.data || []).map((a) => ({
    item_type: 'album',
    item_id: String(a.id),
    title: a.title,
    artist: a.artist?.name || '',
    cover: a.cover_medium || a.cover || '',
    preview: '',                        // у альбома превью берём из первого трека по запросу деталей
    nb_tracks: a.nb_tracks || 0,
  }));
}

module.exports = { searchTracks, searchAlbums };
