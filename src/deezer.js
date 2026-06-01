// ───────────────────────────────────────────────────────────
//  src/deezer.js — обёртка над публичным Deezer API (без ключа)
//  Поиск, чарты (популярные треки), детали трека/альбома,
//  жанры. Плюс лёгкая интеграция с YouTube (поиск ID видео по
//  публичной HTML-странице результатов).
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

// Достаёт всех артистов трека (главный + contributors), убирая дубли.
function collectArtists(t) {
  const list = [];
  if (t.artist?.name) list.push(t.artist.name);
  if (Array.isArray(t.contributors)) {
    for (const c of t.contributors) {
      if (c?.name && !list.includes(c.name)) list.push(c.name);
    }
  }
  return list;
}

// Нормализация трека под фронт. На входе — объект из Deezer.
function normalizeTrack(t) {
  const artists = collectArtists(t);
  return {
    item_type: 'track',
    item_id: String(t.id),
    title: t.title,
    artist: artists.join(', ') || t.artist?.name || '',
    artists,                                 // массив для красивого рендера
    cover: t.album?.cover_medium || t.album?.cover || '',
    cover_big: t.album?.cover_big || t.album?.cover_xl || t.album?.cover_medium || '',
    preview: t.preview || '',                // 30-сек MP3
    duration: t.duration || 0,
    album_id: t.album?.id ? String(t.album.id) : '',
    album_title: t.album?.title || '',
  };
}

function normalizeAlbum(a) {
  return {
    item_type: 'album',
    item_id: String(a.id),
    title: a.title,
    artist: a.artist?.name || '',
    artists: a.artist?.name ? [a.artist.name] : [],
    cover: a.cover_medium || a.cover || '',
    cover_big: a.cover_big || a.cover_xl || a.cover_medium || '',
    preview: '',
    nb_tracks: a.nb_tracks || 0,
  };
}

// ── Поиск (расширенный) ────────────────────────────────────
// Deezer поддерживает «strict=on» и расширенные операторы (artist:"..."),
// но для пользовательского поля проще делать «умный» fallback:
// сначала пробуем точный запрос, если мало результатов — повторяем без
// strict; и параллельно делаем второй запрос с order=RANKING (популярность).
async function searchTracks(q, limit = 40) {
  const enc = encodeURIComponent(q);
  const url1 = `${API}/search/track?q=${enc}&limit=${limit}&order=RANKING`;
  let data = await fetchJson(url1);
  let items = data.data || [];
  // Если совсем пусто — пробуем без явного order.
  if (!items.length) {
    const url2 = `${API}/search/track?q=${enc}&limit=${limit}`;
    data = await fetchJson(url2);
    items = data.data || [];
  }
  return items.map(normalizeTrack);
}

async function searchAlbums(q, limit = 40) {
  const url = `${API}/search/album?q=${encodeURIComponent(q)}&limit=${limit}&order=RANKING`;
  const data = await fetchJson(url);
  return (data.data || []).map(normalizeAlbum);
}

// ── Чарты (для главной) ────────────────────────────────────
// «Топ треков» по Deezer-чарту. У публичного API нет фильтра «за месяц»,
// но /chart/0/tracks возвращает актуальный глобальный чарт, который и
// есть «то, что слушают сейчас» — это самое близкое к «популярному
// за последний период».
async function chartTracks(limit = 40) {
  const url = `${API}/chart/0/tracks?limit=${limit}`;
  const data = await fetchJson(url);
  return (data.data || []).map(normalizeTrack);
}

// ── Детали трека/альбома ───────────────────────────────────
async function trackDetails(id) {
  const data = await fetchJson(`${API}/track/${encodeURIComponent(id)}`);
  if (data?.error) throw new Error('not_found');
  const base = normalizeTrack(data);
  // Дополнительные поля для страницы детали
  return {
    ...base,
    release_date: data.release_date || data.album?.release_date || '',
    explicit: !!data.explicit_lyrics,
    bpm: data.bpm || 0,
    rank: data.rank || 0,
    link: data.link || '',
  };
}

async function albumDetails(id) {
  const data = await fetchJson(`${API}/album/${encodeURIComponent(id)}`);
  if (data?.error) throw new Error('not_found');
  const base = normalizeAlbum(data);
  // Жанры идут как { data: [{id, name, picture}, ...] }
  const genres = Array.isArray(data.genres?.data)
    ? data.genres.data.map((g) => g.name).filter(Boolean)
    : [];
  // Треки альбома — нормализуем компактно, без дублирования cover'а.
  const tracks = Array.isArray(data.tracks?.data)
    ? data.tracks.data.map((t) => ({
        item_type: 'track',
        item_id: String(t.id),
        title: t.title,
        artist: t.artist?.name || base.artist,
        artists: t.artist?.name ? [t.artist.name] : base.artists,
        preview: t.preview || '',
        duration: t.duration || 0,
        cover: base.cover,
      }))
    : [];
  return {
    ...base,
    release_date: data.release_date || '',
    explicit: !!data.explicit_lyrics,
    label: data.label || '',
    nb_tracks: data.nb_tracks || tracks.length,
    duration: data.duration || 0,
    fans: data.fans || 0,
    genres,
    tracks,
    link: data.link || '',
  };
}

// ── YouTube: поиск ID видео (без API-ключа) ────────────────
// Парсим HTML-страницу результатов и достаём первый videoId.
// Это не самый стабильный путь, но он не требует ключа.
async function youtubeSearchId(q) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        // YouTube для гостей возвращает «consent» страницу — заголовок снимает её.
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return m ? m[1] : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

module.exports = {
  searchTracks, searchAlbums,
  chartTracks,
  trackDetails, albumDetails,
  youtubeSearchId,
};
