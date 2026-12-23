import type { SupportedLanguage } from '../locales/index.js';
import type { NotificationPayload } from '../shared/telegram-notifications/types.js';

export interface VKUserRaw {
  id: number;
  first_name: string;
  last_name: string;
  photo_50?: string;
  photo_100?: string;
  photo_200?: string;
  photo_id?: string;
  has_photo?: 0 | 1;
  online?: 0 | 1;
  online_mobile?: number;
  online_app?: number;
  last_seen?: { time: number; platform: number };
  city?: { id: number; title: string };
  status?: string;
  followers_count?: number;
  bdate?: string;
  // Возвращается при users.get(fields=counters). Может отсутствовать, если
  // приватность профиля не разрешает показ счётчиков.
  counters?: {
    friends?: number;
    followers?: number;
    photos?: number;
    [key: string]: number | undefined;
  };
}

export interface VKUser {
  id: number;
  firstName: string;
  lastName: string;
  name: string;
  photo50: string | null;
  photo100: string | null;
  photo200: string | null;
  online: boolean;
  lastSeen: { time: number; platform: number } | null;
  city: string | null;
  status: string | null;
  followersCount: number | null;
  bdate: string | null;
}

export interface VKFriendsResponse {
  count: number;
  items: VKUserRaw[];
}

export interface VKConversationsResponse {
  count: number;
  items: unknown[];
}


export const TokenStatus = {
  VALID:     'valid',
  EXPIRED:   'expired',
  NO_TOKEN:  'no_token',
  NO_VK_TAB: 'no_vk_tab',
} as const;

export type TokenStatusValue = typeof TokenStatus[keyof typeof TokenStatus];

export interface TokenData {
  token: string | null;
  userId: string | null;
  expiresAt: number | null;
  status: TokenStatusValue;
}


export interface ExtensionSettings {
  // Локализация — язык интерфейса расширения. Не задан => детект языка браузера
  // на первом запуске (см. src/popup/i18n.ts). Union расширяется под будущие языки.
  language?: SupportedLanguage;
  popup_sidebar_enabled?: boolean;
  popup_sidebar_compact?: boolean;
  // Appearance
  custom_theme?: string;
  custom_accent?: string;
  block_opacity?: number;
  glass_blur?: number;
  theme_radius?: number;
  block_depth?: boolean;
  custom_font_id?: string;
  custom_font_value?: string;
  custom_font_size?: number;
  custom_line_height?: number;
  custom_letter_spacing?: number;
  custom_font_weight?: number;
  custom_font_style?: string;
  custom_text_decoration?: string;
  custom_text_transform?: string;
  border_radius?: number;
  avatar_radius_shape?: 'drop' | 'leaf' | 'petal' | 'blob' | 'arch' | 'shield' | 'egg' | 'pebble' | 'pillow' | '';
  content_width?: number;
  content_width_enabled?: boolean;
  edge_sidebar_width?: number;
  edge_sidebar_background?: 'theme' | 'custom' | 'transparent';
  edge_sidebar_color?: string;
  edge_sidebar_opacity?: number;
  edge_sidebar_blur?: number;
  edge_sidebar_item_radius?: number;
  edge_sidebar_item_height?: number;
  custom_logo_enabled?: boolean;
  custom_logo?: string;
  custom_logo_color_mode?: 'original' | 'theme' | 'custom';
  custom_logo_color?: string;
  page_offset_enabled?: boolean;
  page_offset_value?: number;   // 0–100: 0=max-left, 50=center, 100=max-right
  // Background
  custom_background?: string;
  background_source_url?: string;
  music_lyrics?: boolean;
  music_lyrics_settings?: string;
  clock_enabled?: boolean;
  clock_settings?: string;
  music_visualizer?: boolean;
  music_visualizer_settings?: string;
  // '' — служебное «фон сброшен» (как у avatar_radius_shape); sanitize отбросит
  // его на границе доверия, в рантайме внутри popup'а это валидное «пусто».
  background_type?: 'image' | 'video' | 'embed' | 'web' | '';
  background_blur?: number;
  background_dim?: number;
  background_opacity?: number;
  background_brightness?: number;
  background_contrast?: number;
  background_saturation?: number;
  background_scale?: number;
  background_hue_rotate?: number;
  background_sepia?: number;
  background_grayscale?: number;
  background_position?: string;
  background_size?: string;
  background_overlay_color?: string;
  background_overlay_opacity?: number;
  background_vignette?: number;
  background_video_speed?: number;
  background_video_volume?: number;
  // Filters
  filter_grayscale?: boolean;
  filter_sepia?: boolean;
  filter_invert?: boolean;
  filter_dim_images?: boolean;
  filter_high_contrast?: boolean;
  filter_low_brightness?: boolean;
  // Layout
  hide_sidebar?: boolean;
  hide_header?: boolean;
  hide_stories?: boolean;
  hide_post_box?: boolean;
  hide_video_comments?: boolean;
  hide_video_recommendations?: boolean;
  collapse_video_playlist?: boolean;
  hide_video_playlist?: boolean;
  hide_video_categories?: boolean;
  hide_video_login_prompt?: boolean;
  hidden_video_menu_items?: string[];
  video_menu_items_order?: string[];
  hide_feed_right_column?: boolean;
  hide_friends_suggestions?: boolean;
  hide_open_profile_block?: boolean;
  hide_profile_right_column?: boolean;
  hide_menu_settings?: boolean;
  hide_menu_counters?: boolean;
  hide_menu_footer?: boolean;
  hide_recent_groups?: boolean;
  hide_recommended_channels?: boolean;
  hide_channels_tab?: boolean;
  hide_business_notifications?: boolean;
  hide_messenger_filters?: boolean;
  hide_messenger_actions?: boolean;
  hide_music?: boolean;
  hide_games?: boolean;
  // Список id пунктов левого меню (l_pr, l_msg, …), скрытых пользователем.
  // Пусто = показаны все. См. фичу hiding/menu/hide-menu-items.ts.
  hidden_menu_items?: string[];
  menu_items_order?: string[];
  // Ads
  block_recommendations_feed?: boolean;
  block_recommendations_games?: boolean;
  block_recommendations_market?: boolean;
  block_recommendations_calls?: boolean;
  block_recommendations_video?: boolean;
  block_recommendations_profile?: boolean;
  block_recommendations_messenger?: boolean;
  block_recommendations_communities?: boolean;
  block_yandex_browser_promo?: boolean;
  block_music_ads?: boolean;
  block_left_ads?: boolean;
  block_feed_ads_api?: boolean;
  block_feed_ads_dom?: boolean;
  block_trackers?: boolean;
  // Privacy
  prevent_typing?: boolean;
  prevent_read?: boolean;
  prevent_story_views?: boolean;
  prevent_notification_read?: boolean;
  hide_dialogs_hotkey?: boolean;
  blur_on_unfocus?: boolean;
  hidden_dialogs?: HiddenDialog[];
  // Message encryption
  message_crypto?: boolean;
  message_crypto_format?: 'COFFEE' | 'VKify';
  message_crypto_key?: string;
  message_crypto_coffee_marker?: 'PP' | 'VK COFFEE' | 'II' | 'AP IDOG';
  // Automation
  auto_add_friends?: boolean;
  bypass_away_links?: boolean;
  keyboard_layout_switch?: boolean;
  keyboard_layout_hotkey?: HotkeyCombo;
  // Hide dialogs hotkey combo (separate from the enable toggle hide_dialogs_hotkey)
  hide_dialogs_hotkey_combo?: HotkeyCombo;
  // Media
  media_player_hotkeys?: boolean;
  video_player_hotkeys?: boolean;
  video_download?: boolean;
  video_card_frames?: boolean;
  video_card_frame_position?: 'start' | 'middle' | 'end';
  video_wallpaper?: boolean;
  story_download?: boolean;
  clip_download?: boolean;
  photo_search_providers?: string[];
  photo_search_default?: string;
  photo_search_buttons?: string[];
  photo_search?: boolean;
  photo_download?: boolean;
  audio_download?: boolean;
  audio_autoplay?: boolean;
  audio_multi_upload?: boolean;
  audio_upload_delay_between?: number;
  audio_upload_delay_save?: number;
  audio_download_bitrate?: '128' | '192' | '320';
  audio_download_format?: 'mp3' | 'original';
  audio_download_filename?: 'artist_title' | 'title_artist' | 'title' | 'artist_title_album' | 'album_artist_title';
  audio_download_id3?: boolean;
  community_inbox_enabled?: boolean;
  community_inbox_telegram?: boolean;
  community_inbox_preview?: boolean;
  community_sidebar_groups?: string;
  audio_download_lyrics?: boolean;
  media_hotkey_play_pause?: HotkeyCombo;
  media_hotkey_next?: HotkeyCombo;
  media_hotkey_prev?: HotkeyCombo;
  media_hotkey_seek_forward?: HotkeyCombo;
  media_hotkey_seek_backward?: HotkeyCombo;
  media_hotkey_rate_up?: HotkeyCombo;
  media_hotkey_rate_down?: HotkeyCombo;
  media_hotkey_rate_reset?: HotkeyCombo;
  // Equalizer (10-band Web Audio EQ over the VK player). audio_equalizer — master
  // toggle (= feature id, auto enable/disable via FeatureManager).
  audio_equalizer?: boolean;
  audio_equalizer_preamp?: number;          // dB, -12..+12
  audio_equalizer_bands?: number[];         // 10 band gains, dB each
  audio_equalizer_preset?: string;          // built-in/custom preset id, or 'custom'
  audio_equalizer_custom_presets?: EqualizerPreset[];
  // Spy (online) — independent tracked-users list, owned by the background
  // online-monitor (spy-tracker.ts). Separate from the activity list below.
  spy_online?: boolean;
  spy_online_interval?: number;
  spy_browser_notify?: boolean;
  spy_save_log?: boolean;
  online_tracked_users?: TrackedUser[];
  // Spy (activity) — independent tracked-users list, owned by the injected
  // message-activity spy (content spy/index.ts), used only in 'selected' mode.
  spy_tracked_users?: TrackedUser[];
  spy_enabled?: boolean;

  // Message templates — быстрые ответы в IM VK с переменными (%first_name% и т.п.).
  // Список редактируется во вкладке «Шаблоны» попапа.
  message_templates_enabled?: boolean;
  message_templates_trigger_slash?: boolean;       // открывать пикер при наборе «/» в начале строки
  message_templates_trigger_hotkey?: boolean;      // открывать пикер по горячей клавише
  message_templates_hotkey?: HotkeyCombo;          // сама клавиша для триггера
  message_templates_trigger_autocomplete?: boolean;// автоподсказка по мере набора (префиксный матч)
  message_templates_auto_send?: boolean;           // отправлять сообщение сразу после выбора шаблона
  message_templates?: MessageTemplate[];
  // Разворачивание текста постов целиком (убирает «показать ещё»).
  expand_post_text?: boolean;
  feed_post_dividers?: boolean;
  post_views?: boolean;
  post_summary?: boolean;
  post_summary_providers?: string[];
  post_summary_order?: string[];
  post_summary_prompt_ru?: string;
  post_summary_prompt_en?: string;
  // Перестановка колонок на странице профиля (узкая колонка слева).
  profile_swap_columns?: boolean;
  // Перестановка колонок на странице сообщества (узкая колонка слева).
  communities_swap_columns?: boolean;
  // Редирект пункта «Сообщества» в меню сразу на «Мои сообщества» (минуя рекомендации).
  communities_my_groups_redirect?: boolean;
  // Зеркальная раскладка панелей мессенджера (список бесед справа).
  messenger_swap_panels?: boolean;
  messenger_background?: boolean;
  messenger_message_background?: boolean;
  messenger_modern_messages?: boolean;
  messenger_message_settings?: string;
  messenger_background_settings?: string;
  // Быстрое копирование текста сообщения по кнопке рядом с действиями ВК.
  messages_global_scroll?: boolean;
  messages_disable_hover?: boolean;
  message_quick_copy?: boolean;
  video_message_download?: boolean;
  video_message_viewer?: boolean;
  // Экспорт диалога в файл (JSON/TXT/HTML) — кнопка в шапке чата.
  dialog_export_enabled?: boolean;
  // Закрепление сообщения как локальной заметки (см. PinnedNote).
  message_pin_notes?: boolean;

  // Spy (profile) — independent tracked-users list, owned by the background
  // ProfileTracker. Polls users.get and detects avatar/status/friends changes.
  profile_spy?: boolean;
  profile_spy_interval?: number;
  profile_spy_avatar?: boolean;
  profile_spy_status?: boolean;
  profile_spy_friends?: boolean;
  profile_spy_browser_notify?: boolean;
  profile_spy_save_log?: boolean;
  profile_tracked_users?: TrackedUser[];
  spy_typing?: boolean;
  spy_voice?: boolean;
  spy_uploads?: boolean;        // LongPoll 65/66/67 — загрузка фото/видео/файла
  spy_read?: boolean;
  spy_delete?: boolean;
  spy_friends?: boolean;
  spy_chat_events?: boolean;    // LongPoll 52 — события беседы (вход/выход/исключение)
  spy_invisibility?: boolean;   // LongPoll 81 — изменение состояния невидимки
  spy_messages?: boolean;       // LongPoll 10004 — новое сообщение
  spy_edit?: boolean;           // LongPoll 10005 — редактирование сообщения
  spy_calls?: boolean;          // LongPoll 115 — входящий звонок
  spy_mode?: 'all' | 'selected';
  // Universal Telegram notifications (token is local-only and never exported).
  telegram_notifications_enabled?: boolean;
  telegram_bot_token?: string;
  telegram_chat_id?: string;
  telegram_dedupe_ttl_seconds?: number;
  telegram_messages_enabled?: boolean;
  telegram_messages_preview?: boolean;
  telegram_messages_chats?: boolean;
  telegram_messages_respect_muted?: boolean;
  telegram_spy_activity_enabled?: boolean;
  telegram_spy_online_enabled?: boolean;
  telegram_spy_profile_enabled?: boolean;
  // Performance mini-widget (плавающий монитор поверх vk.ru)
  perf_widget?: boolean;
  ad_stats_widget?: boolean;
  // Плавающая панель эквалайзера — device-local UI-state:
  // не часть settings-UI/экспорта (см. isNonUiStateKey).
  equalizerPanelOpen?: boolean;
  equalizerPanelCollapsed?: boolean;
  // CSS
  custom_css?: string;
  custom_css_enabled?: boolean;
  // Extension
  extension_theme?: 'light' | 'dark' | 'auto';
  first_run?: boolean;
  // Token
  vk_access_token?: string;
  vk_user_id?: string;
  vk_token_expires_at?: number;
  // Stats
  stats_trackers_blocked?: number;
  stats_ads_blocked?: number;
  stats_block_log?: StatsLogEntry[];
  // Custom keywords
  custom_block_words?: string[];
  custom_allow_words?: string[];
  // Internal
  onboarding_done?: boolean;
  pending_update_version?: string;
  online_spy_stats?: SpyStats;
  user_online_status?: Record<string, UserOnlineStatus>;
  online_spy_log?: SpyLogEntry[];
  activity_spy_log?: ActivityLogEntry[];
  [key: string]: unknown;
}


/** Сохранённый пресет эквалайзера (встроенный read-only или пользовательский). */
export interface EqualizerPreset {
  id:     string;       // 'flat', 'bass_boost', … или uuid для пользовательских
  name:   string;       // отображаемое имя
  preamp: number;       // dB
  bands:  number[];     // усиления полос (dB), длина = числу полос
}

export interface HotkeyCombo {
  ctrlKey:  boolean;
  shiftKey: boolean;
  altKey:   boolean;
  code:     string;   // KeyboardEvent.code, e.g. 'KeyQ', 'F5'
  label:    string;   // Human-readable, e.g. 'Ctrl+Q', precomputed for display
}


export interface HiddenDialog {
  id: string;
  name: string;
  photo?: string;
}


export interface TrackedUser {
  id: string;
  name: string;
  photo?: string;
  addedAt?: number;
}

export interface SpyStats {
  checks: number;
  isRunning: boolean;
}

export interface UserOnlineStatus {
  online: boolean;
  lastSeen: number | null;
  platform: number | null;
  lastChecked: number;
}

export interface SpyLogEntry {
  userId: string;
  userName: string;
  action: string;
  icon: string;
  timestamp: number;
  userInfo?: { photo50?: string };
}

/**
 * Вложение шаблона сообщения. Файл хранится целиком (base64 data URL) в
 * chrome.storage.local — квота 10 МБ без unlimitedStorage, поэтому размеры
 * жёстко ограничены на стороне UI (см. TemplatesBlock).
 */
export interface TemplateAttachment {
  id: string;
  /** Имя файла (для подписи и восстановления File при вставке). */
  name: string;
  /** MIME-тип исходного файла. */
  type: string;
  /** Размер исходного файла в байтах (до base64). */
  size: number;
  /** Содержимое файла как data URL. */
  dataUrl: string;
}

// Шаблон сообщения. text может содержать переменные %first_name% / %last_name% /
// %my_first_name% / %my_last_name% / %title% / %peer_id% / %time% / %date% / %br%.
export interface MessageTemplate {
  id: string;
  name: string;
  text: string;
  addedAt?: number;
  /** Прикреплённые файлы — вставляются в композер VK вместе с текстом. */
  attachments?: TemplateAttachment[];
}

/**
 * Закреплённая заметка: пользователь нажал «pin» рядом с сообщением, и
 * расширение сохранило его в локальном архиве. Авторитативного backend'а
 * нет — это чисто локальное хранилище для своих заметок поверх VK.
 */
export interface NoteAttachment {
  type: 'image' | 'voice' | 'audio' | 'video' | 'file' | 'link';
  /** Remote HTTP(S) resource; file contents are not stored in the archive. */
  url: string;
  title?: string;
}

export interface PinnedNote {
  id: string;
  text: string;
  attachments?: NoteAttachment[];
  /** Имя автора сообщения (из DOM, может быть пустым). */
  author?: string;
  /** Saved sender identity and photo; optional for older notes. */
  authorId?: number;
  authorPhoto?: string;
  /** Время отправки оригинала из DOM (HH:MM или строка из data-title). */
  origTime?: string;
  /** peer_id чата на момент закрепления (для навигации к чату). */
  peerId?: number;
  /** Заголовок чата на момент закрепления. */
  peerTitle?: string;
  /**
   * conversation_message_id — id сообщения внутри чата (из DOM Messenger
   * Engine). Вместе с peerId даёт прямую ссылку vk.ru/im/convo/<peer>?cmid=…
   */
  cmid?: number;
  /** Unix-ms — когда пользователь закрепил эту заметку. */
  addedAt: number;
}

// ProfileTracker — снимок отслеживаемых полей профиля и журнал изменений.
export interface UserProfileSnapshot {
  photoUrl: string | null;     // Только отображение: CDN-ссылка не идентифицирует аватар.
  photoId?: string | null;    // undefined = старый снимок/поле недоступно; null = нет аватара.
  status: string | null;       // текст статуса (поле `status` из users.get)
  friendsCount: number | null; // counters.friends — может быть скрыт настройками
  lastChecked: number;
}

export interface ProfileSpyLogEntry {
  userId: string;
  userName: string;
  // Что изменилось: avatar | status | friends_added | friends_removed.
  changeType: 'avatar' | 'status' | 'friends_added' | 'friends_removed';
  // Человекочитаемое описание ("сменил статус на …", "+3 друга", …)
  description: string;
  icon: string;
  timestamp: number;
  userInfo?: { photo50?: string };
  // Опциональные сырые данные изменения для UI (старое/новое значение, delta).
  before?: string | number | null;
  after?: string | number | null;
}

export interface ActivityLogEntry {
  userId: string;
  timestamp: number;
  online: boolean;
  platform: number | null;
}

export interface ActivityDataEntry {
  timestamp: number;
  online: boolean;
  platform: number | null;
}

export interface StatsLogEntry {
  kind: 'tracker' | 'ad';
  domain: string;
  time: number;
  detail?: string;
  method?: 'dom' | 'api' | 'network';
  /** Settings id of the section-specific blocker that produced this entry. */
  section?: string;
  /** Short human-readable reason for the block (shown highlighted in the popup log). */
  trigger?: string;
  /**
   * Compact JSON snapshot of the API-blocked feed item.
   * Only set when method === 'api'. Contains allowlisted nested post/creative
   * details for the readable preview and technical JSON. Legacy entries may
   * contain only the former top-level item snapshot.
   */
  payload?: string;
}


export type ExtensionMessage =
  | { type: 'RECORD_BLOCK_STATS'; entries: StatsLogEntry[] }
  | { type: 'RESET_BLOCK_STATS' }
  | { type: 'START_GROUP_PARSER'; reference: string; limit: number; expectedUserId?: string }
  | { type: 'STOP_GROUP_PARSER' }
  | { type: 'LIST_PARSER_GROUPS'; offset: number }
  | { type: 'COMMUNITY_INBOX'; action: 'state' | 'groups' | 'refresh' | 'seen' | 'connect' | 'disconnect'; groupId?: number; token?: string; offset?: number; expectedUserId?: string }
  | { type: 'START_AUTO_ADD_FRIENDS'; options: import('../shared/auto-add-friends.js').AutoAddOptions; acknowledged: boolean; source?: import('../shared/auto-add-friends.js').AutoAddSource }
  | { type: 'STOP_AUTO_ADD_FRIENDS' }
  | { type: 'GET_SETTINGS' }
  | { type: 'VK_TOKEN_UPDATE'; token?: string; userId?: string | number; expiresAt?: number | null }
  | { type: 'GET_VK_TOKEN' }
  | { type: 'SAVE_SETTINGS_DOCUMENT'; settings: Record<string, unknown> }
  | { type: 'SAVE_SETTINGS_TELEGRAM' }
  | { type: 'LIST_SETTINGS_DOCUMENTS' }
  | { type: 'READ_SETTINGS_DOCUMENT'; userId: string; documentId: number }
  | { type: 'CHECK_EXTENSION_UPDATE'; force?: boolean }
  | ({ type: 'MUTATE_NOTES' } & import('@/shared/notes.js').NotesMutation)
  | { type: 'CHECK_VK_TABS' }
  // Popup/embed → background resolves the active VK tab's API method (the embed
  // iframe has no chrome.tabs of its own — see useApiMethod).
  | { type: 'GET_API_METHOD' }
  // Tab operations routed through background so they work in the Firefox embed
  // iframe too (a web-content-framed extension page has no chrome.tabs).
  | { type: 'OPEN_TAB'; url: string }
  | { type: 'RELOAD_VK_TABS' }
  | { type: 'RELOAD_ACTIVE_VK_TAB' }
  | { type: 'WAIT_WALLPAPER_RENDER'; url: string }
  | { type: 'CLOCK_EDIT' }
  | { type: 'MUSIC_LYRICS_CONTROL'; target?: 'music_visualizer' | 'music_lyrics'; action: 'snapshot' | 'edit'; hint?: string; doneLabel?: string }
  | { type: 'QUERY_VK_TABS'; urlPattern?: string }
  // Diagnostics: liveness ping + Firefox optional host-permission status.
  | { type: 'PING' }
  | { type: 'VK_API_CALL'; method: string; params: Record<string, unknown>; expectedUserId?: string }
  | { type: 'START_DIALOG_STATS'; refresh?: boolean; peerIds?: number[] }
  | { type: 'GET_DIALOG_STATS' }
  | { type: 'CANCEL_DIALOG_STATS' }
  | { type: 'START_ACCOUNT_BACKUP'; options: import('../shared/account-backup.js').AccountBackupOptions }
  | { type: 'GET_ACCOUNT_BACKUP_STATE' }
  | { type: 'CANCEL_ACCOUNT_BACKUP' }
  | { type: 'DOWNLOAD_ACCOUNT_BACKUP' }
  | { type: 'STORAGE_CHANGED'; key: string; value: unknown }
  | { type: 'ENABLE_FEATURE'; featureId: string; value?: unknown }
  | { type: 'DISABLE_FEATURE'; featureId: string }
  | { type: 'RELOAD_FEATURES' }
  | { type: 'GET_ONLINE_STATS' }
  | { type: 'START_ONLINE_SPY' }
  | { type: 'STOP_ONLINE_SPY' }
  | { type: 'GET_USER_ACTIVITY'; userId: string }
  | { type: 'GET_SPY_LOG' }
  | { type: 'CLEAR_SPY_LOG' }
  | { type: 'START_PROFILE_SPY' }
  | { type: 'STOP_PROFILE_SPY' }
  | { type: 'GET_PROFILE_SPY_LOG' }
  | { type: 'CLEAR_PROFILE_SPY_LOG' }
  | { type: 'GET_PROFILE_SPY_STATS' }
  | { type: 'FETCH_BACKGROUND_IMAGE'; url: string }
  | { type: 'APPLY_SHARED_THEME'; encoded: string }
  // Performance Dashboard: popup → background → активная VK-вкладка собирают
  // снимок телеметрии (см. shared/constants/perf.ts).
  | { type: 'GET_PERF_TELEMETRY' }
  // Performance Dashboard: сводка метадаты реестра фич активной VK-вкладки
  // (background → активная вкладка → content FeatureRegistry). Однократно при открытии.
  | { type: 'GET_FEATURE_REGISTRY_SUMMARY' }
  // PerfWidget (content) → background просит открыть popup на дашборде.
  | { type: 'OPEN_PERF_DASHBOARD' }
  // Mini player (content) → background opens popup on the requested music setting.
  | { type: 'OPEN_MUSIC_SETTING'; anchor: 'music_lyrics_enable' | 'music_visualizer_enable' }
  | { type: 'CLEAN_URL'; url: string }
  | { type: 'REQUEST_FRESH_TOKEN' }
  | { type: 'GET_API_METHOD_INFO' }
  // Activity spy → background shows a system notification via chrome.notifications.
  | { type: 'SHOW_NOTIFICATION'; title: string; message: string; notifId?: string }
  | { type: 'TELEGRAM_SEND'; payload: NotificationPayload }
  | { type: 'TELEGRAM_TEST' }
  | { type: 'TELEGRAM_QUEUE_RETRY' }
  | { type: 'SPY_CACHE_MESSAGES'; owner: string; messages: unknown[] }
  // Global Chrome-commands hotkey → background → all VK tabs → injected player.
  | { type: 'PLAYER_ACTION'; action: string }
  // Video download — content script requests background to start chrome.downloads.download().
  | { type: 'DOWNLOAD_VIDEO'; url: string; filename: string }
  | { type: 'DOWNLOAD_ATTACHMENT'; url: string; filename: string }
  // Audio download — обложку и текст песни тянем через background (нет CORS
  // для host_permissions, в отличие от content-скрипта в MV3).
  | { type: 'AUDIO_FETCH_COVER'; url: string }
  | { type: 'AUDIO_FETCH_LYRICS'; artist: string; title: string; duration?: number }
  // Firefox: HLS m3u8/сегменты/ключи аудио-CDN тянем через background —
  // content-скрипт там режется page CSP/CORS (custom hls.js loader).
  // decryptKeyUrl/decryptIvHex — AES-128-CBC сегмент расшифровываем в background
  // (WebCrypto в content-скрипте Firefox падает на кросс-realm буфере).
  | { type: 'AUDIO_FETCH_SEGMENT'; url: string; rangeStart?: number; rangeEnd?: number;
      decryptKeyUrl?: string; decryptIvHex?: string }
  // On-demand: инжектит audio-encoder.js (hls.js + lamejs) в ISOLATED-мир
  // вкладки-отправителя. Держит энкодер вне content.js (document_start) — грузим
  // тяжёлые библиотеки только когда пользователь реально запускает скачивание.
  | { type: 'SHOW_WELCOME_MODAL' }
  | { type: 'INJECT_THEME_MENU' }
  | { type: 'INJECT_POST_SUMMARY' }
  | { type: 'INJECT_AUDIO_ENCODER' }
  | { type: 'INJECT_VIDEO_CARD_FRAMES' }

export type MessageType = ExtensionMessage['type'];

// Named aliases for convenience where a single variant is needed
export type TokenUpdateMessage  = Extract<ExtensionMessage, { type: 'VK_TOKEN_UPDATE' }>;
export type ApiCallMessage      = Extract<ExtensionMessage, { type: 'VK_API_CALL' }>;
export type EnableFeatureMessage  = Extract<ExtensionMessage, { type: 'ENABLE_FEATURE' }>;
export type DisableFeatureMessage = Extract<ExtensionMessage, { type: 'DISABLE_FEATURE' }>;


export interface FeatureHandler {
  enable: (value?: unknown) => void | Promise<void>;
  disable: () => void | Promise<void>;
  reapplyOnNavigate?: boolean;
  /**
   * Идемпотентный enable: при смене значения уже активной фичи FeatureManager
   * пропускает жёсткий disable→enable (он даёт кадр-сброс/мерцание). enable
   * перезаписывает состояние на месте, поэтому откат через disable не нужен.
   */
  reapplyOnUpdate?: boolean;
  /**
   * Пересобрать фичу при смене языка контента (см.
   * FeatureManager.reapplyActiveForLanguage). Только для фич с переводимым
   * инжектированным UI.
   */
  reapplyOnLanguageChange?: boolean;
  /**
   * Если задан — NavigationService активирует фичу только на совпадающих pathname.
   * Позволяет не хардкодить URL-проверки в NavigationService.
   */
  matchPath?: (pathname: string) => boolean;
}

export type FeatureMap = Record<string, FeatureHandler>;


export interface EmbedData {
  platform: 'youtube' | 'vk' | 'vimeo' | 'rutube' | 'coub';
  embedUrl: string;
  type: string;
  attributes?: Record<string, string | boolean>;
}

export interface RutubeController {
  play: () => void;
  pause: () => void;
  mute: () => void;
  unmute: () => void;
  setVolume: (vol: number) => void;
  seekTo: (time: number) => void;
  destroy: () => void;
}


export interface ThemePalette {
  n00: string; n00Solid: string;
  n15: string; n15Solid: string;
  n22: string; n22Solid: string; n22Alpha: string;
  n29: string; n29Solid: string; n29Alpha: string;
  n33: string; n33Alpha: string;
  n44: string; n77: string; n99: string;
  ccc: string; eee: string;
  black: string; white: string;
  blackAlpha8: string; blackAlpha12: string; blackAlpha24: string;
  blackAlpha36: string; blackAlpha48: string; blackAlpha56: string; blackAlpha72: string;
  whiteAlpha72: string;
  iconSecondaryAlpha: string; iconMediumAlpha: string;
  contrast: string;
  accent: string; accentHover: string; accentRgb: string;
  g1: string; g2: string; g3: string; g4: string;
  accentAlpha12: string; accentAlpha16: string; accentAlpha20: string;
  accentAlpha24: string; accentAlpha30: string;
  k2: string; k2t: string;
  red: string; redAlpha12: string; redAlpha16: string; redAlpha20: string; redAlpha30: string;
  likeColor: string;
  green: string; greenAlpha20: string; greenAlpha30: string; greenLight: string;
  yellowLight: string; warningAlpha20: string;
  gold200: string; gold250: string; gold400: string; gold500: string;
  lavender100: string; lavender200: string; lavender300: string;
  orange: string; purple: string; violet: string; raspberryPink: string; neonPink: string;
  pinkLight: string;
  blockOpacity: number;
}

export interface AccentPalette {
  accent: string; accentHover: string; accentRgb: string;
  accentAlpha12: string; accentAlpha24: string; accentAlpha30: string;
}


export interface PopupNotification {
  id: string;
  type: 'warning' | 'info' | 'success';
  icon: string;
  title: string;
  message: string;
  action?: { label: string; url: string };
}
