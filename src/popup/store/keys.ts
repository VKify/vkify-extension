import { isWidgetKey } from '@/shared/widget-stack.js';
import { StorageKey } from '@/shared/constants/storage-keys.js';
import { isMigrationMetaKey, SCHEMA_VERSION_KEY } from '@/shared/constants/storage.js';

/**
 * Ключи storage, которые НЕ являются частью settings-state попапа.
 *
 * Перенесено как есть из бывшего `SettingsContext.tsx`: store и юнит-тесты
 * импортируют отсюда единый источник правды о том, что не должно жить в React-
 * state и что переживает reset/import. Логика классификации не менялась.
 */

// Auth + bulk spy data. Needed at runtime but never part of the settings UI:
// kept out of React state so we don't deserialize / re-render large per-user
// activity time-series on every popup open and on every storage change a spy
// interval makes. Also the exact key set preserved across reset/import.
export const PRESERVED_KEYS: readonly string[] = [
  StorageKey.VK_ACCESS_TOKEN,
  StorageKey.VK_USER_ID,
  StorageKey.VK_TOKEN_EXPIRES_AT,
  StorageKey.VK_SCHEME,
  StorageKey.ONLINE_SPY_STATS,
  StorageKey.USER_ONLINE_STATUS,
  StorageKey.ONLINE_STATUS_HIDDEN,
  StorageKey.ONLINE_SPY_LOG,
  StorageKey.ACTIVITY_SPY_LOG,
  StorageKey.PROFILE_SPY_STATS,
  StorageKey.USER_PROFILE_SNAPSHOT,
  StorageKey.PROFILE_SPY_LOG,
  StorageKey.FIRST_RUN,
  StorageKey.ONBOARDING_DONE,
  'auto_add_stats',
  'auto_add_ledger',
  'group_parser_state',
  'group_parser_ledger',
  'telegram_delivery_queue',
  'spy_message_cache',
  'community_inbox_accounts',
  'community_inbox_state',
  // Локальные профили оформления — пользовательские пресеты, не должны
  // теряться при «Сбросить настройки» и не относятся к settings-state.
  StorageKey.APPEARANCE_PROFILES,
  // Версия схемы переживает reset/import: после сброса storage остаётся на
  // актуальной версии, иначе Migrator принял бы RESET_SETTINGS за «легаси без
  // версии» и прогнал бы миграции заново на каждом старте.
  SCHEMA_VERSION_KEY,
];
const PRESERVED_SET = new Set<string>(PRESERVED_KEYS);

// Runtime counters that content scripts rewrite on a timer (ads-blocking
// flushes every ~1.5s while the feed is open, auto-add — on every tick).
// They are consumed locally by their tabs via useStorageReload, so keeping
// them out of React state avoids re-rendering the whole popup on every flush.
const RUNTIME_COUNTER_KEYS = new Set([
  StorageKey.EXTENSION_UPDATE_CACHE,
  'stats_trackers_blocked',
  'stats_ads_blocked',
  'stats_block_log',
  'auto_add_stats',
  // PerfWidget пишет позицию в storage на каждый drop, а флаг открытия дашборда —
  // транзиентный; держим их вне React-state, чтобы не ре-рендерить весь попап.
  'open_perf_dashboard',
  // Плавающая панель эквалайзера: позиция (на каждый drop) + открыта/свёрнута —
  // device-local UI-state, не настройки; держим вне React-state и вне экспорта.
  'equalizerPanelOpen',
  'equalizerPanelCollapsed',
  'dialog_stats_state',
  'telegram_message_relay_state',
  'telegram_message_relay_status',
  'telegram_resolved_recipient',
  'telegram_delivery_queue',
]);

export function isNonUiStateKey(key: string): boolean {
  return (
    // widget:* affects master-toggle truth across multiple popup pages and
    // therefore the unified runtime record belongs in the UI store.
    // Definitions and stack geometry remain outside it.
    (isWidgetKey(key) && !key.startsWith('widget:')) || key.startsWith('widgetPositionMigration:') ||
    PRESERVED_SET.has(key) ||
    RUNTIME_COUNTER_KEYS.has(key) ||
    key.startsWith('activity_') ||
    /^friends_audit_v\d+_/.test(key) ||
    // schema_version + settings_backup_v* — служебные ключи миграций, не настройки.
    isMigrationMetaKey(key)
  );
}

// Keys excluded only from export/import, but still readable in React state
// (stats are device-local runtime counters — meaningless on another machine).
export const EXPORT_EXCLUDED_KEYS = new Set([
  'telegram_bot_token',
  'music_page_offset_restore',
  'stats_trackers_blocked',
  'stats_ads_blocked',
  'stats_block_log',
]);
