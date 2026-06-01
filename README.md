# reelogue

**Letterboxd для музыки.** Ставь оценки трекам и альбомам (½–5 звёзд), пиши рецензии, веди профиль и следи за тем, что слушают друзья. Авторизация — через Telegram. Бэкенд и сайт работают в одном Node.js-процессе.

## Стек

- **Node.js 18+** (используется встроенный `fetch`)
- **Express** — веб-сервер и API
- **better-sqlite3** — БД (синхронная, быстрая)
- **Deezer API** — публичный, бесплатный, без ключа (поиск + 30-сек превью)
- Фронтенд — ванильный HTML/CSS/JS, без фреймворков и сборки

Всего 3 зависимости. Бот написан на «голом» Bot API (long-polling через `fetch`), без telegraf.

## Структура

```
reelogue/
├── server.js          # ГЛАВНЫЙ файл: Express + бот + роутинг авторизации/статики
├── src/
│   ├── db.js          # SQLite: схема и все запросы
│   ├── auth.js        # проверка Telegram Login Widget + сессии (подписанный cookie)
│   ├── deezer.js      # прокси к публичному Deezer API
│   ├── tiers.js       # тарифы Listener / Collector / Curator + гейтинг фич
│   ├── bot.js         # Telegram-бот (long-polling)
│   └── routes/api.js  # REST API сайта
├── site/              # фронтенд (index.html, css, js)
├── .env.example
└── package.json
```

## Запуск

```bash
cp .env.example .env      # и заполни BOT_TOKEN, BOT_USERNAME, PUBLIC_URL, SESSION_SECRET
npm install
npm start                 # → http://localhost:3000
```

### Настройка Telegram-входа

1. Создай бота у **@BotFather**, скопируй токен в `BOT_TOKEN`, имя — в `BOT_USERNAME`.
2. У @BotFather выполни **`/setdomain`** и укажи домен из `PUBLIC_URL`. Без этого Login Widget работать не будет.
3. Локально для теста домена удобно поднять туннель (например, через любой https-туннель) и положить его URL в `PUBLIC_URL`.

## Тарифы

| Фича | Listener | Collector | Curator |
|------|:--------:|:---------:|:-------:|
| Любимых треков/альбомов | 4 | 8 | 12 |
| Закреп рецензий | — | ✓ | ✓ |
| Расширенная статистика | — | ✓ | ✓ |
| Подборки/списки | — | — | ✓ |
| Бейдж + приоритет | — | — | ✓ |

Тариф хранится в `users.tier`. Сейчас по умолчанию `listener`; смену тарифа (после интеграции оплаты) делает `db.setTier(id, tier)`.

## Важные нюансы

- **Шрифты** (Proxima Nova, Freight Sans, Abril Text, Atletico, Forza) — коммерческие и в репозиторий не вшиты. Подключи свой Adobe Fonts kit в `<head>` либо положи лицензированные `.woff2` и раскомментируй `@font-face` в `styles.css`. Пока работают аккуратные системные фолбэки.
- **Премиум-эмодзи бота** (`tg-emoji` / `icon_custom_emoji_id`, Bot API 9.4) работают только если у владельца бота есть Telegram Premium или куплен username на Fragment. Флаг `USE_PREMIUM_EMOJI` в `.env`; при `false` бот шлёт обычные эмодзи.
- **Deezer**: превью — это 30-сек MP3 из поля `preview`. У некоторых треков превью может отсутствовать. Поиск проксируется через сервер (`/api/search`) из-за CORS.
- Это **MVP-скелет**: оплата тарифов, уведомления и модерация не реализованы — заложены точки расширения.
