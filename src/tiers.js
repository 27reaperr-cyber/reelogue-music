// ───────────────────────────────────────────────────────────
//  src/tiers.js — тарифные планы и проверка доступа к фичам
//  Free (Listener) → Collector (PRO) → Curator (PATRON)
// ───────────────────────────────────────────────────────────

// Описание планов. Всё, что касается лимитов и фич — здесь,
// чтобы гейтинг был в одном месте и легко правился.
const TIERS = {
  listener: {
    id: 'listener',
    name: 'Listener',
    label: 'Слушатель',
    maxFavorites: 4,        // сколько любимых треков/альбомов можно закрепить
    canPinReviews: false,   // закреплять рецензии в профиле
    advancedStats: false,   // расширенная статистика
    canCreateLists: false,  // подборки/списки
    accentBadge: false,     // уникальный бейдж в профиле
    priority: 0,            // приоритет в выдаче пользователей
  },
  collector: {
    id: 'collector',
    name: 'Collector',
    label: 'Коллекционер',
    maxFavorites: 8,
    canPinReviews: true,
    advancedStats: true,
    canCreateLists: false,
    accentBadge: false,
    priority: 1,
  },
  curator: {
    id: 'curator',
    name: 'Curator',
    label: 'Куратор',
    maxFavorites: 12,
    canPinReviews: true,
    advancedStats: true,
    canCreateLists: true,
    accentBadge: true,
    priority: 2,
  },
};

const DEFAULT_TIER = 'listener';

// Возвращает объект тарифа по id (с фолбэком на Listener).
function getTier(tierId) {
  return TIERS[tierId] || TIERS[DEFAULT_TIER];
}

// Узнать значение конкретной фичи для пользователя.
function feature(tierId, key) {
  return getTier(tierId)[key];
}

module.exports = { TIERS, DEFAULT_TIER, getTier, feature };
