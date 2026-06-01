// ───────────────────────────────────────────────────────────
//  src/bot.js — Telegram-бот на «голом» Bot API (fetch, long-polling).
//  Без telegraf/node-telegram-bot-api, чтобы держать зависимости минимальными.
//
//  Премиум-эмодзи (tg-emoji в тексте и icon_custom_emoji_id на кнопках)
//  — это Bot API 9.4+. Работают ТОЛЬКО если у владельца бота есть
//  Telegram Premium (или у бота куплен username на Fragment).
//  Поэтому при USE_PREMIUM_EMOJI=false шлём обычные эмодзи как фолбэк.
// ───────────────────────────────────────────────────────────

const PREMIUM = String(process.env.USE_PREMIUM_EMOJI).toLowerCase() === 'true';

// ID премиум-эмодзи (из набора проекта).
const E = {
  bot: '6030400221232501136',     // 🤖
  link: '5769289093221454192',    // 🔗
  megaphone: '6039422865189638057', // 📣
  check: '5870633910337015697',   // ✅
};

// Премиум-эмодзи в тексте → <tg-emoji>, иначе просто символ.
const tg = (emoji, id) => (PREMIUM ? `<tg-emoji emoji-id="${id}">${emoji}</tg-emoji>` : emoji);

let token;
let apiBase;
let publicUrl;
let offset = 0;
let polling = false;

// Низкоуровневый вызов метода Bot API.
async function call(method, body) {
  const res = await fetch(`${apiBase}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

// Собирает inline-кнопку «Открыть reelogue». На премиуме добавляет
// icon_custom_emoji_id + style (Bot API 9.4), иначе обычный текст.
function openSiteKeyboard() {
  const btn = { text: 'Открыть reelogue', url: publicUrl };
  if (PREMIUM) {
    btn.icon_custom_emoji_id = E.link;
    btn.style = 'primary';
  }
  return { inline_keyboard: [[btn]] };
}

// Обработка одного апдейта.
async function handleUpdate(update) {
  const msg = update.message;
  if (!msg || !msg.text) return;

  const chatId = msg.chat.id;
  const text = msg.text.trim();

  if (text.startsWith('/start')) {
    await call('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `<b>${tg('🤖', E.bot)} Добро пожаловать в reelogue!</b>\n\n` +
        `Это как Letterboxd, но для музыки: ставь оценки трекам и альбомам, ` +
        `пиши рецензии, веди профиль и следи за тем, что слушают друзья.\n\n` +
        `Нажми кнопку ниже, чтобы войти через Telegram и открыть сайт.`,
      reply_markup: openSiteKeyboard(),
    });
    return;
  }

  if (text.startsWith('/help')) {
    await call('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `<b>${tg('📣', E.megaphone)} Команды</b>\n` +
        `/start — открыть reelogue\n` +
        `/help — эта справка`,
      reply_markup: openSiteKeyboard(),
    });
    return;
  }
}

// Цикл long-polling. Не валит процесс при сетевых ошибках.
async function loop() {
  while (polling) {
    try {
      const res = await call('getUpdates', { offset, timeout: 25 });
      if (res.ok) {
        for (const upd of res.result) {
          offset = upd.update_id + 1;
          handleUpdate(upd).catch((e) => console.error('[bot] handle error:', e.message));
        }
      }
    } catch (e) {
      console.error('[bot] polling error:', e.message);
      await new Promise((r) => setTimeout(r, 3000)); // пауза перед повтором
    }
  }
}

// Запуск бота. Если токена нет — тихо пропускаем (сайт всё равно работает).
function start({ botToken, url }) {
  if (!botToken) {
    console.warn('[bot] BOT_TOKEN не задан — бот не запущен (сайт работает отдельно).');
    return;
  }
  token = botToken;
  apiBase = `https://api.telegram.org/bot${token}`;
  publicUrl = url;
  polling = true;
  loop();
  console.log(`[bot] запущен (премиум-эмодзи: ${PREMIUM ? 'вкл' : 'выкл'})`);
}

function stop() { polling = false; }

module.exports = { start, stop };
