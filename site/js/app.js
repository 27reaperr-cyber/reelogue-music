// ════════════════════════════════════════════════════════════
//  app.js — клиентская логика reelogue (vanilla ES module).
//  Хеш-роутинг, общение с /api, рендер экранов, аудио-плеер,
//  кастомные модалки и тосты (никаких нативных alert/confirm/prompt).
// ════════════════════════════════════════════════════════════

const app = document.getElementById('app');
const audio = document.getElementById('preview');

// Глобальное состояние клиента.
const state = {
  me: null,
  config: { bot_username: '' },
  player: { id: null, item: null },  // что сейчас играет
};

// ── Утилиты ──────────────────────────────────────────────────
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const icon = (name, cls = 'i') => `<svg class="${cls}"><use href="#i-${name}"/></svg>`;
const fmtTime = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
};
const fmtDate = (d) => {
  if (!d) return '';
  // Deezer присылает YYYY-MM-DD
  const parts = String(d).split('-');
  if (parts.length !== 3) return d;
  const months = ['янв','фев','мар','апр','мая','июн','июл','авг','сен','окт','ноя','дек'];
  return `${parseInt(parts[2])} ${months[parseInt(parts[1]) - 1] || ''} ${parts[0]}`;
};

// Обёртка над fetch к нашему API. Cookie сессии уходят автоматически.
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'api');
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

// ════════════════════════════════════════════════════════════
//  Тосты (замена alert)
// ════════════════════════════════════════════════════════════
function toast(message, kind = 'info', duration = 3200) {
  const box = $('#toasts');
  const t = el(`<div class="toast toast--${kind}">
    ${kind === 'ok' ? icon('check') : kind === 'err' ? icon('x') : icon('info')}
    <span>${esc(message)}</span>
  </div>`);
  box.appendChild(t);
  setTimeout(() => {
    t.classList.add('out');
    t.addEventListener('animationend', () => t.remove(), { once: true });
  }, duration);
}

// ════════════════════════════════════════════════════════════
//  Кастомные модалки (alert/confirm/prompt без браузерных)
// ════════════════════════════════════════════════════════════
const modalEl  = () => $('#modal');
const modalBox = () => $('#modalCard');

function openModalHTML(innerHTML, { large = false } = {}) {
  const m = modalEl();
  const card = modalBox();
  card.classList.toggle('modal__card--lg', large);
  card.innerHTML = `<button class="modal__close" data-close aria-label="Закрыть">${icon('x')}</button>` + innerHTML;
  m.hidden = false;
  // делегированное закрытие
  m.onclick = (e) => {
    if (e.target.closest('[data-close]') || e.target.classList.contains('modal__backdrop')) closeModal();
  };
  // ловушка фокуса — на первый input/button внутри
  setTimeout(() => {
    const focusable = card.querySelector('input,textarea,button:not(.modal__close)');
    focusable?.focus();
  }, 60);
  return card;
}
function closeModal() {
  const m = modalEl();
  if (m.hidden) return;
  m.hidden = true;
  m.onclick = null;
  modalBox().innerHTML = '';
}

// Кастомный alert: одна кнопка "OK".
function ui_alert(message, title = '') {
  return new Promise((resolve) => {
    const card = openModalHTML(`
      ${title ? `<div class="eyebrow">${esc(title)}</div>` : ''}
      <h3 style="margin:8px 0 6px">${esc(message)}</h3>
      <div class="modal__actions">
        <button class="btn btn--accent" id="ok">OK</button>
      </div>
    `);
    $('#ok', card).onclick = () => { closeModal(); resolve(true); };
  });
}

// Кастомный confirm.
function ui_confirm(message, { title = '', okText = 'Да', cancelText = 'Отмена', danger = false } = {}) {
  return new Promise((resolve) => {
    const card = openModalHTML(`
      ${title ? `<div class="eyebrow">${esc(title)}</div>` : ''}
      <h3 style="margin:8px 0 6px">${esc(message)}</h3>
      <div class="modal__actions">
        <button class="btn btn--ghost" id="cancel">${esc(cancelText)}</button>
        <button class="btn ${danger ? 'btn--danger' : 'btn--accent'}" id="ok">${esc(okText)}</button>
      </div>
    `);
    $('#ok', card).onclick     = () => { closeModal(); resolve(true); };
    $('#cancel', card).onclick = () => { closeModal(); resolve(false); };
  });
}

// Кастомный prompt.
function ui_prompt(message, { title = '', value = '', placeholder = '', multiline = false, max = 280, okText = 'Сохранить' } = {}) {
  return new Promise((resolve) => {
    const inputHTML = multiline
      ? `<textarea id="pv" maxlength="${max}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input type="text" id="pv" maxlength="${max}" placeholder="${esc(placeholder)}" value="${esc(value)}" />`;
    const card = openModalHTML(`
      ${title ? `<div class="eyebrow">${esc(title)}</div>` : ''}
      <h3 style="margin:8px 0 6px">${esc(message)}</h3>
      ${inputHTML}
      <div class="modal__actions">
        <button class="btn btn--ghost" id="cancel">Отмена</button>
        <button class="btn btn--accent" id="ok">${esc(okText)}</button>
      </div>
    `);
    const input = $('#pv', card);
    $('#ok', card).onclick     = () => { closeModal(); resolve(input.value); };
    $('#cancel', card).onclick = () => { closeModal(); resolve(null); };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !multiline) { e.preventDefault(); $('#ok', card).click(); }
    });
  });
}

// Глобальный hotkey: Esc закрывает модалку.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

// ════════════════════════════════════════════════════════════
//  Плеер (фикс. снизу) — единая точка управления превью
// ════════════════════════════════════════════════════════════
const player = {
  root:     () => $('#player'),
  icon:     () => $('#playerIcon use'),
  art:      () => $('#playerArt'),
  title:    () => $('#playerTitle'),
  artist:   () => $('#playerArtist'),
  fill:     () => $('#playerFill'),
  knob:     () => $('#playerKnob'),
  cur:      () => $('#playerCur'),
  dur:      () => $('#playerDur'),
  progress: () => $('#playerProgress'),

  show(item) {
    this.root().hidden = false;
    this.art().src = item.cover || '';
    this.title().textContent = item.title || '—';
    this.artist().textContent = item.artist || '';
  },
  hide() {
    this.root().hidden = true;
    audio.pause(); audio.src = '';
    state.player = { id: null, item: null };
    $$('.iconbtn.playing').forEach((b) => b.classList.remove('playing'));
  },
  setIcon(name) { this.icon().setAttribute('href', '#i-' + name); },

  // Запустить превью трека (или поставить на паузу, если он уже играет).
  toggle(item) {
    if (!item?.preview) {
      toast('У этого трека нет превью', 'info');
      return;
    }
    const same = state.player.id === item.item_id;
    if (same) {
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
      return;
    }
    audio.src = item.preview;
    audio.play().catch(() => toast('Не получилось включить превью', 'err'));
    state.player = { id: item.item_id, item };
    this.show(item);
  },

  seek(ratio) {
    const dur = audio.duration || 30;
    audio.currentTime = Math.max(0, Math.min(dur, ratio * dur));
  },
};

// Состояние audio → UI
audio.addEventListener('play',  () => {
  player.setIcon('pause');
  $$('.iconbtn').forEach((b) => b.classList.toggle('playing', b.dataset.playid === state.player.id));
});
audio.addEventListener('pause', () => {
  player.setIcon('play');
  $$('.iconbtn').forEach((b) => b.classList.remove('playing'));
});
audio.addEventListener('ended', () => {
  player.setIcon('play');
  $$('.iconbtn').forEach((b) => b.classList.remove('playing'));
});
audio.addEventListener('timeupdate', () => {
  const dur = audio.duration || 30;
  const r = (audio.currentTime / dur) || 0;
  player.fill().style.width = (r * 100) + '%';
  player.knob().style.left  = (r * 100) + '%';
  player.cur().textContent  = fmtTime(audio.currentTime);
  player.dur().textContent  = fmtTime(dur);
});

// Управление с панели плеера
$('#playerToggle').addEventListener('click', () => {
  if (!state.player.item) return;
  if (audio.paused) audio.play(); else audio.pause();
});
$('#playerClose').addEventListener('click', () => player.hide());
$('#playerProgress').addEventListener('click', (e) => {
  const rect = e.currentTarget.getBoundingClientRect();
  player.seek((e.clientX - rect.left) / rect.width);
});

// ════════════════════════════════════════════════════════════
//  Звёзды только для отображения
// ════════════════════════════════════════════════════════════
function starsRO(value) {
  const v = Number(value) || 0;
  let html = `<span class="stars-ro" aria-label="${v} из 5">`;
  for (let i = 1; i <= 5; i++) {
    const fill = v >= i ? 100 : (v >= i - 0.5 ? 50 : 0);
    html += `<span class="rstar"><span class="rstar__bg">★</span>` +
            `<span class="rstar__fill" style="width:${fill}%">★</span></span>`;
  }
  return html + '</span>';
}

// ════════════════════════════════════════════════════════════
//  Карточка трека/альбома (для сеток поиска и чарта)
// ════════════════════════════════════════════════════════════
function card(item, { rank } = {}) {
  const subtitle = (item.item_type === 'track' && Array.isArray(item.artists) && item.artists.length > 1)
    ? item.artists.join(', ')
    : item.artist;

  const node = el(`
    <article class="card">
      <div class="card__art">
        ${rank ? `<div class="card__rank">#${rank}</div>` : ''}
        <img loading="lazy" src="${esc(item.cover)}" alt="${esc(item.title)}" onerror="this.style.opacity=.2" />
        <div class="card__overlay">
          ${item.preview ? `<button class="iconbtn" data-play data-playid="${esc(item.item_id)}" title="Прослушать 30 сек">${icon('play')}</button>` : ''}
          <button class="iconbtn" data-rate title="Оценить">${icon('star')}</button>
        </div>
      </div>
      <div class="card__title">${esc(item.title)}</div>
      <div class="card__artist">${esc(subtitle)}</div>
    </article>`);

  // Клик по карточке/обложке/тексту — детальная страница.
  const goto = (e) => {
    if (e.target.closest('[data-play],[data-rate]')) return;
    location.hash = `#/${item.item_type}/${item.item_id}`;
  };
  node.addEventListener('click', goto);

  $('[data-play]', node)?.addEventListener('click', (e) => { e.stopPropagation(); player.toggle(item); });
  $('[data-rate]', node)?.addEventListener('click', (e) => { e.stopPropagation(); openRateModal(item); });
  return node;
}

// ════════════════════════════════════════════════════════════
//  Модалка оценки
// ════════════════════════════════════════════════════════════
function openRateModal(item, existing = null) {
  if (!state.me) { location.hash = '#/login'; return; }

  let value = existing?.stars || 0;

  const card = openModalHTML(`
    <div class="modal__head">
      <img src="${esc(item.cover)}" alt="" onerror="this.style.opacity=.2" />
      <div>
        <div class="eyebrow">${item.item_type === 'album' ? 'Альбом' : 'Трек'}</div>
        <h3>${esc(item.title)}</h3>
        <div class="entry__meta">${esc(item.artist)}</div>
      </div>
    </div>
    <div class="rate rate--lg" id="pick">
      <div class="rate__stars"></div>
      <span class="rate__val"></span>
    </div>
    <textarea id="review" placeholder="Рецензия (необязательно)…" maxlength="2000">${esc(existing?.review || '')}</textarea>
    <div class="modal__actions">
      <button class="btn btn--ghost" data-close>Отмена</button>
      <button class="btn btn--accent" id="save">${icon('check')}<span>Сохранить</span></button>
    </div>
  `);

  const pick      = $('#pick', card);
  const starsBox  = $('.rate__stars', pick);
  const valLabel  = $('.rate__val', pick);

  function paint(v) {
    starsBox.querySelectorAll('.rstar').forEach((s, i) => {
      const fill = v >= i + 1 ? 100 : (v >= i + 0.5 ? 50 : 0);
      s.querySelector('.rstar__fill').style.width = fill + '%';
    });
    valLabel.textContent = v ? v.toFixed(1) : '—';
  }

  for (let i = 1; i <= 5; i++) {
    const star = el(`<span class="rstar">
      <span class="rstar__bg">★</span><span class="rstar__fill">★</span>
      <span class="rstar__hit rstar__hit--l" data-v="${i - 0.5}"></span>
      <span class="rstar__hit rstar__hit--r" data-v="${i}"></span>
    </span>`);
    star.querySelectorAll('.rstar__hit').forEach((h) => {
      const hv = parseFloat(h.dataset.v);
      h.addEventListener('mousemove', () => paint(hv));
      h.addEventListener('click', () => { value = hv; paint(value); });
      // touch — фиксируем сразу
      h.addEventListener('touchstart', (e) => { e.preventDefault(); value = hv; paint(value); }, { passive: false });
    });
    starsBox.appendChild(star);
  }
  starsBox.addEventListener('mouseleave', () => paint(value));
  paint(value);

  $('#save', card).addEventListener('click', async () => {
    if (!value) return toast('Сначала поставь оценку звёздами', 'err');
    try {
      await api('/ratings', { method: 'POST', body: {
        item_type: item.item_type, item_id: item.item_id, title: item.title,
        artist: item.artist, cover: item.cover, stars: value, review: $('#review', card).value,
      }});
      closeModal();
      toast('Оценка сохранена', 'ok');
      // обновим текущий экран, если он связан с этим объектом
      if (location.hash.startsWith('#/profile') ||
          location.hash.startsWith('#/track')   ||
          location.hash.startsWith('#/album'))  router();
    } catch (e) {
      if (e.status === 403 && e.data?.error === 'blocked') toast('Ваш аккаунт заблокирован', 'err');
      else toast('Не получилось сохранить', 'err');
    }
  });
}

// ════════════════════════════════════════════════════════════
//  Экраны
// ════════════════════════════════════════════════════════════

// Главная: хедер + чарт «Популярное за месяц»
async function viewHome() {
  const v = el(`<section class="view">
    <div class="hero">
      <div class="eyebrow">музыкальный дневник</div>
      <h1>Оценивай музыку.<br>Веди дневник. Следи за друзьями.</h1>
      <p>reelogue — это как Letterboxd, только для треков и альбомов. Ставь оценки от ½ до 5 звёзд, пиши рецензии и собирай профиль из любимого.</p>
      <div class="cta">
        <a class="btn btn--accent" href="#/search">${icon('search')}<span>Найти трек</span></a>
        ${state.me ? `<a class="btn" href="#/feed">${icon('rss')}<span>Моя лента</span></a>` : `<a class="btn" href="#/login">Войти</a>`}
      </div>
    </div>

    <div class="section-title"><h2>Популярное за месяц</h2>
      <span class="entry__meta">по данным Deezer</span>
    </div>
    <div id="chart" class="grid"></div>
  </section>`);
  app.replaceChildren(v);

  const chart = $('#chart', v);
  chart.innerHTML = '<div class="spinner"></div>';
  try {
    const { tracks } = await api('/chart?limit=40');
    if (!tracks.length) { chart.innerHTML = '<div class="empty">Чарт временно недоступен</div>'; return; }
    chart.replaceChildren(...tracks.map((t, i) => card(t, { rank: i + 1 })));
  } catch {
    chart.innerHTML = '<div class="empty">Чарт временно недоступен</div>';
  }
}

// Поиск
function viewSearch() {
  let type = 'track';
  const v = el(`<section class="view">
    <h1 style="font-size:32px;margin-bottom:6px">Поиск</h1>
    <div class="searchbar">
      ${icon('search')}
      <input id="q" placeholder="Название трека, альбома, исполнитель…" autocomplete="off" autocapitalize="off" />
    </div>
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
      const { results: items } = await api(`/search?q=${encodeURIComponent(q)}&type=${type}&limit=60`);
      results.replaceChildren(...(items.length ? items.map((it) => card(it)) : [el('<div class="empty">Ничего не нашлось</div>')]));
    } catch {
      results.innerHTML = '<div class="empty">Сервис поиска недоступен, попробуй позже</div>';
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 320); });
  v.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    v.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
    t.classList.add('active'); type = t.dataset.type; run();
  }));
  input.focus();
}

// ── Детальная страница трека/альбома ────────────────────────
async function viewItem(type, id) {
  app.innerHTML = '<div class="spinner"></div>';

  let data;
  try { data = await api(`/${type}/${encodeURIComponent(id)}`); }
  catch { app.innerHTML = '<div class="empty">Не удалось загрузить</div>'; return; }

  const { item, stats, reviews } = data;
  const isTrack = type === 'track';

  // Подзаголовок — все артисты для треков, либо одного для альбомов
  const artistsText = Array.isArray(item.artists) && item.artists.length
    ? item.artists.join(', ')
    : item.artist;

  const chips = [];
  if (Array.isArray(item.genres)) item.genres.forEach((g) => chips.push(g));
  if (item.label) chips.push(item.label);
  if (item.explicit) chips.push('Explicit');

  const meta = [];
  if (item.release_date) meta.push(`<span>Релиз<b>${esc(fmtDate(item.release_date))}</b></span>`);
  if (isTrack && item.duration) meta.push(`<span>Длительность<b>${fmtTime(item.duration)}</b></span>`);
  if (!isTrack && item.nb_tracks) meta.push(`<span>Треков<b>${item.nb_tracks}</b></span>`);
  if (!isTrack && item.duration) meta.push(`<span>Общая длительность<b>${fmtTime(item.duration)}</b></span>`);
  if (item.bpm)  meta.push(`<span>BPM<b>${Math.round(item.bpm)}</b></span>`);
  if (item.fans) meta.push(`<span>Фанатов<b>${item.fans.toLocaleString('ru-RU')}</b></span>`);

  const v = el(`<section class="view">
    <div style="margin-bottom:14px">
      <button class="btn btn--ghost btn--sm" id="backBtn">${icon('back')}<span>Назад</span></button>
    </div>

    <div class="detail">
      <div>
        <div class="detail__cover">
          <img src="${esc(item.cover_big || item.cover)}" alt="${esc(item.title)}" onerror="this.style.opacity=.2" />
          ${isTrack && item.preview ? `<button class="iconbtn" id="playBig" data-playid="${esc(item.item_id)}" title="Прослушать 30 сек">${icon('play')}</button>` : ''}
        </div>
      </div>

      <div class="detail__head">
        <div class="eyebrow">${isTrack ? 'Трек' : 'Альбом'}</div>
        <h1>${esc(item.title)}</h1>
        <div class="detail__artists">${esc(artistsText)}</div>

        ${meta.length ? `<div class="detail__meta">${meta.join('')}</div>` : ''}
        ${chips.length ? `<div class="detail__chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>` : ''}

        <div class="detail__avg">
          <b>${stats.avg_stars ? stats.avg_stars.toFixed(1) : '—'}</b>
          <div>
            ${starsRO(stats.avg_stars)}
            <div><span>${stats.count} ${stats.count === 1 ? 'оценка' : (stats.count >= 2 && stats.count <= 4 ? 'оценки' : 'оценок')} в reelogue</span></div>
          </div>
        </div>

        <div class="detail__actions">
          <button class="btn btn--accent" id="rateBtn">${icon('star')}<span>Оценить</span></button>
          ${item.link ? `<a class="btn" href="${esc(item.link)}" target="_blank" rel="noopener">${icon('info')}<span>Deezer</span></a>` : ''}
          <button class="btn" id="ytBtn">${icon('yt')}<span>Смотреть на YouTube</span></button>
        </div>

        <div id="ytSlot"></div>
      </div>
    </div>

    ${!isTrack && Array.isArray(item.tracks) && item.tracks.length ? `
      <div class="section-title"><h2>Треки</h2></div>
      <div class="tracklist" id="tracklist"></div>
    ` : ''}

    <div class="section-title"><h2>Отзывы пользователей</h2>
      <span class="entry__meta">${reviews.length} ${reviews.length === 1 ? 'запись' : 'записей'}</span>
    </div>
    <div id="reviews"></div>
  </section>`);
  app.replaceChildren(v);

  // Назад
  $('#backBtn', v).addEventListener('click', () => history.length > 1 ? history.back() : (location.hash = '#/'));

  // Превью с большой кнопки
  $('#playBig', v)?.addEventListener('click', () => player.toggle(item));

  // Оценить
  $('#rateBtn', v).addEventListener('click', () => openRateModal(item));

  // YouTube
  $('#ytBtn', v).addEventListener('click', async () => {
    const slot = $('#ytSlot', v);
    if (slot.innerHTML) { slot.innerHTML = ''; return; } // повторный клик — закрыть
    slot.innerHTML = '<div class="yt-embed"><div class="yt-placeholder"><div class="spinner" style="margin:0"></div></div></div>';
    try {
      const q = `${artistsText} ${item.title}`.trim();
      const { id: ytId } = await api(`/youtube?q=${encodeURIComponent(q)}`);
      if (!ytId) {
        slot.innerHTML = `<div class="notice">${icon('info')} Видео не нашлось. Можно <a style="color:var(--accent)" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}">открыть поиск на YouTube</a>.</div>`;
        return;
      }
      slot.innerHTML = `
        <div class="yt-embed" id="ytEmbed">
          <div class="yt-placeholder" id="ytPh">${icon('yt')}</div>
        </div>`;
      $('#ytPh', slot).addEventListener('click', () => {
        $('#ytEmbed', slot).innerHTML =
          `<iframe src="https://www.youtube.com/embed/${ytId}?autoplay=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
        // если играет превью — остановим, чтобы не звучали два источника
        if (!audio.paused) audio.pause();
      });
    } catch {
      slot.innerHTML = '<div class="notice">Не получилось найти видео</div>';
    }
  });

  // Треклист альбома
  if (!isTrack && Array.isArray(item.tracks)) {
    const list = $('#tracklist', v);
    item.tracks.forEach((tr, i) => {
      const row = el(`<div class="tracklist__row" tabindex="0">
        <div class="tracklist__num">${i + 1}</div>
        <div style="min-width:0">
          <div class="tracklist__title">${esc(tr.title)}</div>
          <div class="tracklist__artist">${esc(tr.artist)}</div>
        </div>
        <div class="tracklist__dur">${fmtTime(tr.duration)}</div>
        ${tr.preview ? `<button class="iconbtn" data-playid="${esc(tr.item_id)}" title="Превью">${icon('play')}</button>` : '<span></span>'}
      </div>`);
      row.addEventListener('click', (e) => {
        if (e.target.closest('.iconbtn')) {
          player.toggle({ ...tr, cover: tr.cover || item.cover });
        } else {
          location.hash = `#/track/${tr.item_id}`;
        }
      });
      list.appendChild(row);
    });
  }

  // Отзывы
  const rev = $('#reviews', v);
  if (!reviews.length) rev.appendChild(el('<div class="empty">Пока никто не оценивал — будь первым!</div>'));
  reviews.forEach((r) => rev.appendChild(entry(r, {
    author: { id: r.user_id, first_name: r.first_name, username: r.username },
    canManage: state.me && state.me.id === r.user_id,
  })));
}

// ── Профиль ─────────────────────────────────────────────────
async function viewProfile(id) {
  app.innerHTML = '<div class="spinner"></div>';
  let data;
  try { data = await api(`/profile/${id}`); }
  catch { app.innerHTML = '<div class="empty">Пользователь не найден</div>'; return; }

  const { user, favorites, ratings, stats, is_following, is_self } = data;
  const badges = [];
  if (user.is_admin) badges.push(`<span class="badge badge--admin">${icon('shield')}<span>${esc(user.tier_label)}</span></span>`);
  else if (user.tier === 'curator') badges.push(`<span class="badge badge--curator">${esc(user.tier_label)}</span>`);
  else if (user.tier === 'collector') badges.push(`<span class="badge badge--collector">${esc(user.tier_label)}</span>`);
  else badges.push(`<span class="badge">${esc(user.tier_label)}</span>`);
  if (user.is_blocked) badges.push(`<span class="badge badge--blocked">${icon('lock')}<span>Заблокирован</span></span>`);

  const v = el(`<section class="view">
    <div class="profile__head">
      <img class="profile__ava" src="${esc(user.photo_url || '')}" alt="" onerror="this.style.opacity=.2" />
      <div style="flex:1;min-width:0">
        <div class="profile__name">
          <h1>${esc(user.first_name || user.username || 'Без имени')}</h1>
          ${badges.join('')}
        </div>
        ${user.username ? `<div class="entry__meta">@${esc(user.username)}</div>` : ''}
        <p class="profile__bio" id="bioText">${esc(user.bio || (is_self ? 'Добавь пару слов о себе…' : ''))}</p>
        <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap">
          ${is_self
            ? `<button class="btn btn--sm" id="editBio">${icon('edit')}<span>Изменить био</span></button>`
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
      ${is_self ? `<button class="btn btn--sm btn--ghost" id="editFav">${icon('edit')}<span>Изменить</span></button>` : ''}</div>
    <div class="grid" id="favs"></div>

    <div class="section-title"><h2>Дневник</h2></div>
    <div id="diary"></div>
  </section>`);
  app.replaceChildren(v);

  const favs = $('#favs', v);
  if (favorites.length) favorites.forEach((f) => favs.appendChild(card(f)));
  else favs.appendChild(el(`<div class="empty">${is_self ? 'Добавь любимые треки и альбомы из поиска' : 'Пока пусто'}</div>`));

  const diary = $('#diary', v);
  if (ratings.length) ratings.forEach((r) => diary.appendChild(entry(r, { canManage: is_self, canPin: user.features.canPinReviews })));
  else diary.appendChild(el('<div class="empty">Ещё нет оценок</div>'));

  $('#followBtn', v)?.addEventListener('click', async (e) => {
    const following = e.currentTarget.textContent.trim() === 'Отписаться';
    try {
      await api(`/follow/${id}`, { method: following ? 'DELETE' : 'POST' });
      router();
    } catch (err) {
      if (err.status === 403 && err.data?.error === 'blocked') toast('Аккаунт заблокирован', 'err');
    }
  });

  $('#editBio', v)?.addEventListener('click', async () => {
    const bio = await ui_prompt('Расскажи о себе', {
      title: 'Био', value: user.bio || '', multiline: true, max: 280, placeholder: 'До 280 символов…',
    });
    if (bio === null) return;
    try { await api('/profile', { method: 'PUT', body: { bio } }); router(); toast('Био обновлено', 'ok'); }
    catch (e) { toast(e.data?.error === 'blocked' ? 'Аккаунт заблокирован' : 'Не получилось', 'err'); }
  });

  $('#editFav', v)?.addEventListener('click', () => openFavEditor(user, favorites));
}

// ── Редактор «Любимое» ─────────────────────────────────────
function openFavEditor(user, current) {
  const max = user.features.maxFavorites;
  let chosen = current.map((c) => ({ ...c }));

  const card = openModalHTML(`
    <div class="eyebrow">Любимое</div>
    <h3 style="margin:6px 0 4px">Выбери до ${max}</h3>
    <div class="searchbar" style="margin:14px 0">
      ${icon('search')}
      <input type="text" id="fq" placeholder="Поиск трека/альбома…" autocomplete="off" />
    </div>
    <div id="fchosen" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"></div>
    <div id="fres" class="grid grid--sm" style="max-height:340px;overflow:auto"></div>
    <div class="modal__actions">
      <button class="btn btn--ghost" data-close>Отмена</button>
      <button class="btn btn--accent" id="fsave">${icon('check')}<span>Сохранить</span></button>
    </div>
  `, { large: true });

  const renderChosen = () => {
    $('#fchosen', card).innerHTML = chosen.length
      ? chosen.map((c, i) =>
          `<button class="btn btn--sm" data-i="${i}">${esc(c.title)} ${icon('x')}</button>`).join('')
      : '<span class="entry__meta">Ничего не выбрано</span>';
    $('#fchosen', card).querySelectorAll('[data-i]').forEach((b) =>
      b.addEventListener('click', () => { chosen.splice(+b.dataset.i, 1); renderChosen(); }));
  };
  renderChosen();

  let timer;
  $('#fq', card).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = e.target.value.trim(); if (!q) { $('#fres', card).innerHTML = ''; return; }
      try {
        const { results } = await api(`/search?q=${encodeURIComponent(q)}&type=track&limit=24`);
        const res = $('#fres', card); res.innerHTML = '';
        results.forEach((it) => {
          const c = el(`<article class="card">
            <div class="card__art">
              <img loading="lazy" src="${esc(it.cover)}" onerror="this.style.opacity=.2" />
              <div class="card__overlay"><button class="iconbtn" title="Добавить">${icon('plus')}</button></div>
            </div>
            <div class="card__title">${esc(it.title)}</div>
            <div class="card__artist">${esc(it.artist)}</div>
          </article>`);
          c.querySelector('.iconbtn').addEventListener('click', () => {
            if (chosen.length >= max) return toast(`Лимит ${max} для тарифа «${user.tier_label}»`, 'err');
            if (!chosen.find((x) => x.item_id === it.item_id)) { chosen.push(it); renderChosen(); }
          });
          res.appendChild(c);
        });
      } catch { /* ignore */ }
    }, 320);
  });

  $('#fsave', card).addEventListener('click', async () => {
    try {
      await api('/favorites', { method: 'PUT', body: { items: chosen } });
      closeModal(); router(); toast('Любимое обновлено', 'ok');
    } catch (e) { toast(e.data?.error === 'blocked' ? 'Аккаунт заблокирован' : 'Не получилось', 'err'); }
  });
}

// ── Строка дневника/ленты ──────────────────────────────────
function entry(r, { canManage = false, canPin = false, author = null } = {}) {
  const goItem = `#/${r.item_type}/${r.item_id}`;
  const node = el(`<div class="entry">
    <img class="entry__art" src="${esc(r.cover || '')}" alt="" onerror="this.style.opacity=.2" data-goto />
    <div class="entry__body">
      <div class="entry__top">
        ${author ? `<a href="#/profile/${author.id}" class="entry__meta">${esc(author.first_name || author.username)}</a>` : ''}
        <span class="entry__title" data-goto>${esc(r.title)}</span>
        <span class="entry__meta">· ${esc(r.artist)}</span>
        ${starsRO(r.stars)}
        ${r.pinned ? `<span class="pin">${icon('pin')}закреплено</span>` : ''}
      </div>
      ${r.review ? `<p class="entry__review">${esc(r.review)}</p>` : ''}
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
        ${canManage ? `<button class="btn btn--sm btn--ghost" data-edit>${icon('edit')}<span>Изменить</span></button>` : ''}
        ${canManage && canPin ? `<button class="btn btn--sm btn--ghost" data-pin>${icon('pin')}<span>${r.pinned ? 'Открепить' : 'Закрепить'}</span></button>` : ''}
        ${canManage ? `<button class="btn btn--sm btn--danger" data-del>${icon('trash')}<span>Удалить</span></button>` : ''}
      </div>
    </div>
  </div>`);

  node.querySelectorAll('[data-goto]').forEach((x) => x.addEventListener('click', () => { location.hash = goItem; }));

  $('[data-edit]', node)?.addEventListener('click', () => openRateModal(
    { item_type: r.item_type, item_id: r.item_id, title: r.title, artist: r.artist, cover: r.cover }, r));

  $('[data-pin]', node)?.addEventListener('click', async () => {
    try {
      await api(`/ratings/${r.id}/pin`, { method: 'POST', body: { pinned: !r.pinned } });
      router();
    } catch (e) {
      if (e.data?.error === 'tier_required') toast('Доступно с тарифа Collector', 'info');
      else toast('Не получилось', 'err');
    }
  });

  $('[data-del]', node)?.addEventListener('click', async () => {
    const ok = await ui_confirm('Удалить оценку?', { okText: 'Удалить', danger: true });
    if (!ok) return;
    try { await api(`/ratings/${r.id}`, { method: 'DELETE' }); toast('Удалено', 'ok'); router(); }
    catch { toast('Не получилось', 'err'); }
  });
  return node;
}

// ── Лента ───────────────────────────────────────────────────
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

// ── Люди ───────────────────────────────────────────────────
function viewPeople() {
  const v = el(`<section class="view"><h1 style="font-size:32px;margin-bottom:6px">Люди</h1>
    <div class="searchbar">${icon('search')}<input id="uq" placeholder="Имя или @username…" /></div>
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
          <div><div class="person__name">${esc(u.first_name || u.username)}</div>
          <div class="entry__meta">${u.username ? '@' + esc(u.username) : ''} · ${esc(u.tier_label)}${u.is_blocked ? ' · 🚫' : ''}</div></div>
        </a>`)) : [el('<div class="empty">Никого не нашли</div>')]));
    }, 300);
  });
}

// ── Вход ───────────────────────────────────────────────────
function viewLogin() {
  if (state.me) { location.hash = '#/profile/' + state.me.id; return; }
  const v = el(`<section class="view" style="max-width:480px;margin:40px auto;text-align:center">
    <div class="eyebrow">вход</div>
    <h1 style="font-size:36px;margin:10px 0 14px">Войти в reelogue</h1>
    <p style="color:var(--ink-soft)">Авторизация через Telegram — без паролей. Нажми кнопку ниже.</p>
    <div id="tgwidget" style="margin-top:24px;display:flex;justify-content:center"></div>
    ${!state.config.bot_username ? '<div class="notice">' + icon('info') + ' Не задан BOT_USERNAME в .env — виджет не появится. Укажи имя бота и домен через /setdomain у @BotFather.</div>' : ''}
  </section>`);
  app.replaceChildren(v);

  if (state.config.bot_username) {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', state.config.bot_username);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '20');
    s.setAttribute('data-auth-url', '/auth/telegram');
    s.setAttribute('data-request-access', 'write');
    $('#tgwidget', v).appendChild(s);
  }
}

// ── Админ-панель ───────────────────────────────────────────
async function viewAdmin() {
  if (!state.me || !state.me.is_admin) { location.hash = '#/'; return; }
  app.innerHTML = '<div class="spinner"></div>';

  const v = el(`<section class="view">
    <div class="eyebrow">панель администратора</div>
    <h1 style="font-size:30px;margin:8px 0 4px">Пользователи</h1>
    <p class="entry__meta" style="margin-bottom:14px">Выдача тарифов и блокировки. ADMIN_ID защищён и недоступен для смены.</p>
    <div class="searchbar">${icon('search')}<input id="aq" placeholder="Найти по имени или @username…" /></div>
    <div id="tableWrap"></div>
  </section>`);
  app.replaceChildren(v);

  const renderTable = async (q = '') => {
    const wrap = $('#tableWrap', v);
    wrap.innerHTML = '<div class="spinner"></div>';
    let data;
    try { data = await api(`/admin/users${q ? '?q=' + encodeURIComponent(q) : ''}`); }
    catch { wrap.innerHTML = '<div class="empty">Не удалось загрузить</div>'; return; }
    const { users, admin_id } = data;

    const table = el(`<table class="admin-table"><thead>
      <tr><th>Пользователь</th><th>ID</th><th>Тариф</th><th>Статус</th><th></th></tr>
    </thead><tbody></tbody></table>`);
    const tbody = $('tbody', table);

    users.forEach((u) => {
      const isAdminRow = u.id === admin_id;
      const tr = el(`<tr>
        <td data-label="Пользователь">
          <div class="row__user">
            <img class="avatar" src="${esc(u.photo_url || '')}" onerror="this.style.opacity=.2" />
            <div>
              <div class="row__name"><a href="#/profile/${u.id}">${esc(u.first_name || u.username || '—')}</a></div>
              <div class="entry__meta">${u.username ? '@' + esc(u.username) : ''}</div>
            </div>
          </div>
        </td>
        <td data-label="ID"><code style="font-family:var(--font-nav);color:var(--ink-dim)">${u.id}</code></td>
        <td data-label="Тариф">
          ${isAdminRow
            ? `<span class="badge badge--admin">${icon('shield')}<span>Админ</span></span>`
            : `<select data-tier ${u.is_blocked ? 'disabled' : ''}>
                <option value="listener" ${u.tier === 'listener' ? 'selected' : ''}>Listener</option>
                <option value="collector" ${u.tier === 'collector' ? 'selected' : ''}>Collector</option>
                <option value="curator" ${u.tier === 'curator' ? 'selected' : ''}>Curator</option>
              </select>`
          }
        </td>
        <td data-label="Статус">
          ${u.is_blocked ? `<span class="badge badge--blocked">${icon('lock')}<span>Заблокирован</span></span>` : `<span class="entry__meta">Активен</span>`}
        </td>
        <td data-label="Действия" style="text-align:right">
          ${isAdminRow ? '<span class="entry__meta">защищён</span>' :
            `<button class="btn btn--sm ${u.is_blocked ? '' : 'btn--danger'}" data-block>${u.is_blocked ? icon('check') + '<span>Разблокировать</span>' : icon('lock') + '<span>Заблокировать</span>'}</button>`
          }
        </td>
      </tr>`);

      $('[data-tier]', tr)?.addEventListener('change', async (e) => {
        const tier = e.target.value;
        try {
          await api(`/admin/users/${u.id}/tier`, { method: 'POST', body: { tier } });
          toast(`Тариф «${tier}» выдан`, 'ok');
        } catch { toast('Не получилось сменить тариф', 'err'); }
      });

      $('[data-block]', tr)?.addEventListener('click', async () => {
        const next = !u.is_blocked;
        const ok = await ui_confirm(
          next ? `Заблокировать ${u.first_name || u.username || u.id}?` : `Разблокировать ${u.first_name || u.username || u.id}?`,
          { okText: next ? 'Заблокировать' : 'Разблокировать', danger: next }
        );
        if (!ok) return;
        try {
          await api(`/admin/users/${u.id}/block`, { method: 'POST', body: { blocked: next } });
          toast(next ? 'Пользователь заблокирован' : 'Пользователь разблокирован', 'ok');
          renderTable($('#aq', v).value.trim());
        } catch { toast('Не получилось', 'err'); }
      });

      tbody.appendChild(tr);
    });

    wrap.replaceChildren(table);
  };

  let timer;
  $('#aq', v).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => renderTable(e.target.value.trim()), 300);
  });

  renderTable();
}

// ════════════════════════════════════════════════════════════
//  Роутер
// ════════════════════════════════════════════════════════════
function router() {
  const hash = location.hash || '#/';
  const parts = hash.split('/').slice(1); // ["", "route", "param"] → ["route","param"]
  const route = parts[0] || 'home';
  const param = parts[1];

  // активная вкладка в навигации
  $$('.nav__links a').forEach((a) => a.classList.toggle('active', a.dataset.route === (route || 'home')));
  $('#navLinks').classList.remove('open');
  $('#burger').classList.remove('open');

  switch (route) {
    case '':
    case 'home':    return viewHome();
    case 'search':  return viewSearch();
    case 'feed':    return viewFeed();
    case 'people':  return viewPeople();
    case 'login':   return viewLogin();
    case 'admin':   return viewAdmin();
    case 'profile': return viewProfile(Number(param));
    case 'track':   return viewItem('track', param);
    case 'album':   return viewItem('album', param);
    default:        return viewHome();
  }
}

// ── Шапка: блок авторизации ─────────────────────────────────
function renderAuth() {
  const box = $('#navAuth');
  const adminLink = $('#navAdmin');
  if (state.me) {
    adminLink.hidden = !state.me.is_admin;
    box.innerHTML = `
      <a href="#/profile/${state.me.id}" title="Профиль"><img class="avatar" src="${esc(state.me.photo_url || '')}" onerror="this.style.opacity=.2" /></a>
      <button class="btn btn--sm btn--ghost" id="logout"><span>Выйти</span></button>`;
    $('#logout').addEventListener('click', async () => {
      await fetch('/auth/logout', { method: 'POST' });
      state.me = null; renderAuth(); location.hash = '#/'; toast('Вы вышли', 'ok');
    });
  } else {
    adminLink.hidden = true;
    box.innerHTML = `<a class="btn btn--sm btn--accent" href="#/login">Войти</a>`;
  }
}

// ════════════════════════════════════════════════════════════
//  Инициализация
// ════════════════════════════════════════════════════════════
async function boot() {
  // бургер-меню (моб.)
  $('#burger').addEventListener('click', () => {
    $('#navLinks').classList.toggle('open');
    $('#burger').classList.toggle('open');
  });
  // закрытие меню при клике на ссылку (моб.)
  $$('.nav__links a').forEach((a) => a.addEventListener('click', () => {
    $('#navLinks').classList.remove('open');
    $('#burger').classList.remove('open');
  }));

  try { state.config = await api('/config'); } catch {}
  try { const { user } = await api('/me'); state.me = user; } catch {}

  renderAuth();
  window.addEventListener('hashchange', router);
  router();

  // Если пользователь заблокирован — мягкое уведомление при загрузке.
  if (state.me?.is_blocked) {
    toast('Ваш аккаунт заблокирован администратором', 'err', 5000);
  }
}

boot();
