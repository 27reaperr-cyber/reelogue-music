// ════════════════════════════════════════════════════════════
//  app.js — клиентская логика reelogue (vanilla ES module).
//  Хеш-роутинг, общение с /api, рендер экранов, аудио-превью.
// ════════════════════════════════════════════════════════════

const app = document.getElementById('app');
const audio = document.getElementById('preview');

// Глобальное состояние клиента.
const state = { me: null, config: { bot_username: '' }, playingId: null };

// ── Утилиты ──────────────────────────────────────────────────
const $ = (sel, root = document) => root.querySelector(sel);
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Обёртка над fetch к нашему API. Cookie сессии уходят автоматически.
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw Object.assign(new Error('api'), { status: res.status, data: await res.json().catch(() => ({})) });
  return res.json();
}

// ── Звёзды (только отображение) ──────────────────────────────
function starsRO(value) {
  let html = '<span class="stars stars--ro"><span class="stars__row">';
  for (let i = 1; i <= 5; i++) {
    const cls = value >= i ? 'full' : (value >= i - 0.5 ? 'half' : '');
    html += `<span class="star ${cls}">★</span>`;
  }
  return html + '</span></span>';
}

// ── Аудио-превью ─────────────────────────────────────────────
function togglePreview(url, id, btn) {
  if (!url) return;
  if (state.playingId === id && !audio.paused) {
    audio.pause();
    return;
  }
  audio.src = url;
  audio.play().catch(() => {});
  state.playingId = id;
  // снимаем подсветку со всех кнопок и подсвечиваем текущую
  document.querySelectorAll('.iconbtn.playing').forEach((b) => b.classList.remove('playing'));
  btn?.classList.add('playing');
}
audio.addEventListener('pause', () => document.querySelectorAll('.iconbtn.playing').forEach((b) => b.classList.remove('playing')));
audio.addEventListener('ended', () => { state.playingId = null; });

// ── Карточка трека/альбома ───────────────────────────────────
function card(item) {
  const node = el(`
    <article class="card">
      <div class="card__art">
        <img loading="lazy" src="${esc(item.cover)}" alt="${esc(item.title)}" onerror="this.style.opacity=.2" />
        <div class="card__overlay">
          ${item.preview ? `<button class="iconbtn" data-play title="Прослушать 30 сек">▶</button>` : ''}
          <button class="iconbtn" data-rate title="Оценить">★</button>
        </div>
      </div>
      <div class="card__title">${esc(item.title)}</div>
      <div class="card__artist">${esc(item.artist)}</div>
    </article>`);

  $('[data-play]', node)?.addEventListener('click', (e) => togglePreview(item.preview, item.item_id, e.currentTarget));
  $('[data-rate]', node)?.addEventListener('click', () => openRateModal(item));
  return node;
}

// ── Модалка оценки ───────────────────────────────────────────
function openRateModal(item, existing = null) {
  if (!state.me) { location.hash = '#/login'; return; }

  const modal = $('#modal');
  const cardBox = $('#modalCard');
  let value = existing?.stars || 0;

  cardBox.innerHTML = `
    <div class="modal__head">
      <img src="${esc(item.cover)}" alt="" onerror="this.style.opacity=.2" />
      <div>
        <div class="eyebrow">${item.item_type === 'album' ? 'Альбом' : 'Трек'}</div>
        <h3 style="margin:4px 0 2px">${esc(item.title)}</h3>
        <div class="entry__meta">${esc(item.artist)}</div>
      </div>
    </div>
    <div class="starpick" id="pick"></div>
    <textarea id="review" placeholder="Рецензия (необязательно)…">${esc(existing?.review || '')}</textarea>
    <div class="modal__actions">
      <button class="btn btn--ghost" data-close>Отмена</button>
      <button class="btn btn--accent" id="save">Сохранить</button>
    </div>`;

  // Интерактивный выбор полузвёзд.
  const pick = $('#pick', cardBox);
  function renderPick(v) {
    pick.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
      const cls = v >= i ? 'full' : (v >= i - 0.5 ? 'half' : '');
      const slot = el(`<span class="slot"><span class="star ${cls}">★</span>
        <span class="half-l" data-v="${i - 0.5}"></span><span class="half-r" data-v="${i}"></span></span>`);
      slot.querySelectorAll('[data-v]').forEach((h) => {
        h.addEventListener('mouseenter', () => renderPick(parseFloat(h.dataset.v)));
        h.addEventListener('click', () => { value = parseFloat(h.dataset.v); renderPick(value); });
      });
      pick.appendChild(slot);
    }
  }
  renderPick(value);
  pick.addEventListener('mouseleave', () => renderPick(value));

  $('#save', cardBox).addEventListener('click', async () => {
    if (!value) return alert('Поставь оценку звёздами');
    await api('/ratings', { method: 'POST', body: {
      item_type: item.item_type, item_id: item.item_id, title: item.title,
      artist: item.artist, cover: item.cover, stars: value, review: $('#review', cardBox).value,
    }});
    closeModal();
    if (location.hash.startsWith('#/profile')) router(); // обновим профиль
  });

  modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  modal.hidden = false;
}
function closeModal() { $('#modal').hidden = true; }

// ════════════════════════════════════════════════════════════
//  Экраны
// ════════════════════════════════════════════════════════════

function viewHome() {
  const v = el(`<section class="view">
    <div class="hero">
      <div class="eyebrow">музыкальный дневник</div>
      <h1>Оценивай музыку.<br>Веди дневник. Следи за друзьями.</h1>
      <p>reelogue — это как Letterboxd, только для треков и альбомов. Ставь оценки от ½ до 5 звёзд, пиши рецензии и собирай профиль из любимого.</p>
      <div class="cta">
        <a class="btn btn--accent" href="#/search">Найти трек</a>
        ${state.me ? `<a class="btn" href="#/feed">Моя лента</a>` : `<a class="btn" href="#/login">Войти</a>`}
      </div>
    </div>

    <div class="section-title"><h2>Планы</h2></div>
    <div class="plans">
      <div class="plan">
        <h3>Listener</h3><div class="price">Бесплатно</div>
        <ul><li>Оценки и рецензии</li><li>До 4 любимых</li><li>Базовый профиль</li></ul>
      </div>
      <div class="plan plan--featured">
        <h3>Collector</h3><div class="price">PRO</div>
        <ul><li>До 8 любимых</li><li>Закреп рецензий</li><li>Расширенная статистика</li></ul>
      </div>
      <div class="plan">
        <h3>Curator</h3><div class="price">PATRON</div>
        <ul><li>До 12 любимых</li><li>Подборки и списки</li><li>Уникальный бейдж и приоритет</li></ul>
      </div>
    </div>
  </section>`);
  app.replaceChildren(v);
}

function viewSearch() {
  let type = 'track';
  const v = el(`<section class="view">
    <h1 style="font-size:32px;margin-bottom:6px">Поиск</h1>
    <div class="searchbar"><input id="q" placeholder="Название трека, альбома, исполнитель…" autocomplete="off" /></div>
    <div class="tabs">
      <button class="tab active" data-type="track">Треки</button>
      <button class="tab" data-type="album">Альбомы</button>
    </div>
    <div id="results" class="grid"></div>
  </section>`);
  app.replaceChildren(v);

  const input = $('#q', v);
  const results = $('#results', v);
  let timer;

  async function run() {
    const q = input.value.trim();
    if (!q) { results.innerHTML = ''; return; }
    results.innerHTML = '<div class="spinner"></div>';
    try {
      const { results: items } = await api(`/search?q=${encodeURIComponent(q)}&type=${type}`);
      results.replaceChildren(...(items.length ? items.map(card) : [el('<div class="empty">Ничего не нашлось</div>')]));
    } catch {
      results.innerHTML = '<div class="empty">Сервис поиска недоступен, попробуй позже</div>';
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 350); }); // дебаунс
  v.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    v.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
    t.classList.add('active'); type = t.dataset.type; run();
  }));
  input.focus();
}

async function viewProfile(id) {
  app.innerHTML = '<div class="spinner"></div>';
  let data;
  try { data = await api(`/profile/${id}`); }
  catch { app.innerHTML = '<div class="empty">Пользователь не найден</div>'; return; }

  const { user, favorites, ratings, stats, is_following, is_self } = data;
  const badgeCls = user.tier === 'curator' ? 'badge--curator' : user.tier === 'collector' ? 'badge--collector' : '';

  const v = el(`<section class="view">
    <div class="profile__head">
      <img class="profile__ava" src="${esc(user.photo_url || '')}" alt="" onerror="this.style.opacity=.2" />
      <div style="flex:1;min-width:0">
        <div class="profile__name">
          <h1>${esc(user.first_name || user.username || 'Без имени')}</h1>
          <span class="badge ${badgeCls}">${esc(user.tier_label)}</span>
        </div>
        ${user.username ? `<div class="entry__meta">@${esc(user.username)}</div>` : ''}
        <p class="profile__bio" id="bioText">${esc(user.bio || (is_self ? 'Добавь пару слов о себе…' : ''))}</p>
        <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap">
          ${is_self
            ? `<button class="btn btn--sm" id="editBio">Изменить био</button>`
            : (state.me ? `<button class="btn btn--sm ${is_following ? '' : 'btn--accent'}" id="followBtn">${is_following ? 'Отписаться' : 'Подписаться'}</button>` : '')}
        </div>
      </div>
    </div>

    <div class="stats">
      <div class="stat"><b>${stats.ratings}</b><span>оценок</span></div>
      <div class="stat"><b>${stats.reviews}</b><span>рецензий</span></div>
      <div class="stat"><b>${stats.avg_stars || '—'}</b><span>средняя</span></div>
      <div class="stat"><b>${stats.followers}</b><span>подписчиков</span></div>
      <div class="stat"><b>${stats.following}</b><span>подписок</span></div>
    </div>

    <div class="section-title"><h2>Любимое</h2>
      ${is_self ? `<button class="btn btn--sm btn--ghost" id="editFav">Изменить</button>` : ''}</div>
    <div class="grid" id="favs"></div>

    <div class="section-title"><h2>Дневник</h2></div>
    <div id="diary"></div>
  </section>`);
  app.replaceChildren(v);

  // Любимое
  const favs = $('#favs', v);
  if (favorites.length) favorites.forEach((f) => favs.appendChild(card(f)));
  else favs.appendChild(el(`<div class="empty">${is_self ? 'Добавь любимые треки и альбомы из поиска' : 'Пока пусто'}</div>`));

  // Дневник (оценки/рецензии)
  const diary = $('#diary', v);
  if (ratings.length) ratings.forEach((r) => diary.appendChild(entry(r, { canManage: is_self, canPin: user.features.canPinReviews })));
  else diary.appendChild(el('<div class="empty">Ещё нет оценок</div>'));

  // Подписка
  $('#followBtn', v)?.addEventListener('click', async (e) => {
    const following = e.target.textContent === 'Отписаться';
    await api(`/follow/${id}`, { method: following ? 'DELETE' : 'POST' });
    router();
  });

  // Редактирование био
  $('#editBio', v)?.addEventListener('click', async () => {
    const cur = user.bio || '';
    const bio = prompt('Расскажи о себе (до 280 символов):', cur);
    if (bio === null) return;
    await api('/profile', { method: 'PUT', body: { bio } });
    router();
  });

  // Подсказка: добавление любимого делается из поиска (для простоты MVP)
  $('#editFav', v)?.addEventListener('click', () => openFavEditor(user, favorites));
}

// Простейший редактор «любимого»: поиск + выбор до лимита тарифа.
async function openFavEditor(user, current) {
  const modal = $('#modal');
  const box = $('#modalCard');
  const max = user.features.maxFavorites;
  let chosen = current.map((c) => ({ ...c }));

  box.innerHTML = `
    <div class="eyebrow">Любимое</div>
    <h3 style="margin:6px 0 4px">Выбери до ${max}</h3>
    <div class="searchbar" style="margin:14px 0"><input id="fq" placeholder="Поиск трека/альбома…" /></div>
    <div id="fchosen" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"></div>
    <div id="fres" class="grid" style="grid-template-columns:repeat(auto-fill,minmax(110px,1fr));max-height:300px;overflow:auto"></div>
    <div class="modal__actions">
      <button class="btn btn--ghost" data-close>Отмена</button>
      <button class="btn btn--accent" id="fsave">Сохранить</button>
    </div>`;

  const renderChosen = () => {
    $('#fchosen', box).innerHTML = chosen.map((c, i) =>
      `<button class="btn btn--sm" data-i="${i}">${esc(c.title)} ✕</button>`).join('') || '<span class="entry__meta">Ничего не выбрано</span>';
    $('#fchosen', box).querySelectorAll('[data-i]').forEach((b) =>
      b.addEventListener('click', () => { chosen.splice(+b.dataset.i, 1); renderChosen(); }));
  };
  renderChosen();

  let timer;
  $('#fq', box).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = e.target.value.trim(); if (!q) return;
      const { results } = await api(`/search?q=${encodeURIComponent(q)}&type=track`);
      const res = $('#fres', box); res.innerHTML = '';
      results.slice(0, 12).forEach((it) => {
        const c = card(it);
        c.querySelector('.card__overlay').innerHTML = '<button class="iconbtn" title="Добавить">+</button>';
        c.querySelector('.iconbtn').addEventListener('click', () => {
          if (chosen.length >= max) return alert(`Лимит ${max} для твоего тарифа`);
          if (!chosen.find((x) => x.item_id === it.item_id)) { chosen.push(it); renderChosen(); }
        });
        res.appendChild(c);
      });
    }, 350);
  });

  $('#fsave', box).addEventListener('click', async () => {
    await api('/favorites', { method: 'PUT', body: { items: chosen } });
    closeModal(); router();
  });
  modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  modal.hidden = false;
}

// Строка дневника/ленты.
function entry(r, { canManage = false, canPin = false, author = null } = {}) {
  const node = el(`<div class="entry">
    <img class="entry__art" src="${esc(r.cover || '')}" alt="" onerror="this.style.opacity=.2" />
    <div class="entry__body">
      <div class="entry__top">
        ${author ? `<a href="#/profile/${author.id}" class="entry__meta">${esc(author.first_name || author.username)}</a>` : ''}
        <span class="entry__title">${esc(r.title)}</span>
        <span class="entry__meta">· ${esc(r.artist)}</span>
        ${starsRO(r.stars)}
        ${r.pinned ? '<span class="pin">📌 закреплено</span>' : ''}
      </div>
      ${r.review ? `<p class="entry__review">${esc(r.review)}</p>` : ''}
      <div style="margin-top:8px;display:flex;gap:8px">
        ${canManage ? `<button class="btn btn--sm btn--ghost" data-edit>Изменить</button>` : ''}
        ${canManage && canPin ? `<button class="btn btn--sm btn--ghost" data-pin>${r.pinned ? 'Открепить' : 'Закрепить'}</button>` : ''}
        ${canManage ? `<button class="btn btn--sm btn--ghost" data-del>Удалить</button>` : ''}
      </div>
    </div>
  </div>`);

  $('[data-edit]', node)?.addEventListener('click', () => openRateModal(
    { item_type: r.item_type, item_id: r.item_id, title: r.title, artist: r.artist, cover: r.cover }, r));
  $('[data-pin]', node)?.addEventListener('click', async () => {
    await api(`/ratings/${r.id}/pin`, { method: 'POST', body: { pinned: !r.pinned } }).catch(() => alert('Доступно с тарифа Collector'));
    router();
  });
  $('[data-del]', node)?.addEventListener('click', async () => {
    if (confirm('Удалить оценку?')) { await api(`/ratings/${r.id}`, { method: 'DELETE' }); router(); }
  });
  return node;
}

async function viewFeed() {
  if (!state.me) { location.hash = '#/login'; return; }
  app.innerHTML = '<div class="spinner"></div>';
  const { feed } = await api('/feed');
  const v = el(`<section class="view"><h1 style="font-size:32px;margin-bottom:6px">Лента</h1>
    <p class="entry__meta" style="margin-bottom:18px">Что оценивают те, на кого ты подписан</p>
    <div id="list"></div></section>`);
  app.replaceChildren(v);
  const list = $('#list', v);
  if (!feed.length) list.appendChild(el('<div class="empty">Подпишись на кого-нибудь во вкладке «Люди»</div>'));
  feed.forEach((r) => list.appendChild(entry(r, {
    author: { id: r.user_id, first_name: r.first_name, username: r.username },
  })));
}

function viewPeople() {
  const v = el(`<section class="view"><h1 style="font-size:32px;margin-bottom:6px">Люди</h1>
    <div class="searchbar"><input id="uq" placeholder="Имя или @username…" /></div>
    <div id="ppl" class="people"></div></section>`);
  app.replaceChildren(v);
  const out = $('#ppl', v);
  let timer;
  $('#uq', v).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = e.target.value.trim(); if (!q) { out.innerHTML = ''; return; }
      const { results } = await api(`/users/search?q=${encodeURIComponent(q)}`);
      out.replaceChildren(...(results.length ? results.map((u) => el(`
        <a class="person" href="#/profile/${u.id}">
          <img class="avatar" src="${esc(u.photo_url || '')}" onerror="this.style.opacity=.2" />
          <div><div style="font-family:var(--font-display)">${esc(u.first_name || u.username)}</div>
          <div class="entry__meta">${u.username ? '@' + esc(u.username) : ''} · ${esc(u.tier_label)}</div></div>
        </a>`)) : [el('<div class="empty">Никого не нашли</div>')]));
    }, 300);
  });
}

// Экран входа: вставляем официальный Telegram Login Widget.
function viewLogin() {
  if (state.me) { location.hash = '#/profile/' + state.me.id; return; }
  const v = el(`<section class="view" style="max-width:460px;margin:40px auto;text-align:center">
    <div class="eyebrow">вход</div>
    <h1 style="font-size:36px;margin:10px 0 14px">Войти в reelogue</h1>
    <p style="color:var(--ink-soft)">Авторизация через Telegram — без паролей. Нажми кнопку ниже.</p>
    <div id="tgwidget" style="margin-top:24px;display:flex;justify-content:center"></div>
    ${!state.config.bot_username ? '<div class="notice">Не задан BOT_USERNAME в .env — виджет не появится. Укажи имя бота и домен через /setdomain у @BotFather.</div>' : ''}
  </section>`);
  app.replaceChildren(v);

  if (state.config.bot_username) {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', state.config.bot_username);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '20');
    s.setAttribute('data-auth-url', '/auth/telegram'); // сервер проверит подпись и поставит сессию
    s.setAttribute('data-request-access', 'write');
    $('#tgwidget', v).appendChild(s);
  }
}

// ── Роутер ───────────────────────────────────────────────────
function router() {
  const hash = location.hash || '#/';
  const [, route, param] = hash.split('/');
  // активная вкладка в навигации
  document.querySelectorAll('.nav__links a').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
  $('#navLinks').classList.remove('open');

  switch (route) {
    case 'search': return viewSearch();
    case 'feed': return viewFeed();
    case 'people': return viewPeople();
    case 'login': return viewLogin();
    case 'profile': return viewProfile(Number(param));
    default: return viewHome();
  }
}

// ── Шапка: блок авторизации ──────────────────────────────────
function renderAuth() {
  const box = $('#navAuth');
  if (state.me) {
    box.innerHTML = `
      <a href="#/profile/${state.me.id}" title="Профиль"><img class="avatar" src="${esc(state.me.photo_url || '')}" onerror="this.style.opacity=.2" /></a>
      <button class="btn btn--sm btn--ghost" id="logout">Выйти</button>`;
    $('#logout').addEventListener('click', async () => {
      await fetch('/auth/logout', { method: 'POST' });
      state.me = null; renderAuth(); location.hash = '#/';
    });
  } else {
    box.innerHTML = `<a class="btn btn--sm btn--accent" href="#/login">Войти</a>`;
  }
}

// ── Инициализация ────────────────────────────────────────────
async function boot() {
  // бургер-меню (моб.)
  $('#burger').addEventListener('click', () => $('#navLinks').classList.toggle('open'));
  // закрытие модалки по Esc
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  try { state.config = await api('/config'); } catch {}
  try { const { user } = await api('/me'); state.me = user; } catch {}

  renderAuth();
  window.addEventListener('hashchange', router);
  router();
}

boot();
