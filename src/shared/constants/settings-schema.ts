import { isBackgroundSource } from '../background-source.js';
import { POST_SUMMARY_PROVIDERS, POST_SUMMARY_PROMPT_MAX } from '../post-summary.js';
/**
 * SINGLE SOURCE OF TRUTH for every user-facing setting that can cross a trust
 * boundary. Before this file, the same security allowlist was hand-maintained
 * in FOUR places that had already drifted apart:
 *
 *   - message-handler.ts   THEME_KEY_SCHEMA + SHORT_KEY_EXPAND + isValidThemeValue
 *   - SettingsContext.tsx  IMPORTABLE_KEYS + CSS_STRING_KEYS + sanitizeImportedSettings
 *   - site-bridge.ts       WRITABLE_KEYS
 *   - site-bridge.ts       EXPOSED_KEYS
 *
 * Each key is declared exactly once, with its value `type` and the set of
 * trust boundaries (`scopes`) it may legitimately cross. Every allowlist and
 * BOTH validators are now derived from this table, so adding/changing a
 * feature is one edit and cannot desync.
 *
 * Scopes:
 *   theme      — accepted from a shared-theme URL (background → handleApplySharedTheme)
 *   import     — accepted from a user-imported settings JSON file (popup)
 *   siteWrite  — accepted from vkify.ru via the site-bridge (site → extension)
 *   siteExpose — read-only: announced back to vkify.ru by the site-bridge
 *
 * `short` is the compact alias used in v2 shared-theme URLs.
 *
 * NOTE: classic scripts (site-bridge) import this directly — that is only
 * possible because each classic entry is now built as a self-contained IIFE
 * (see vite.config.ts). Do not reintroduce hand-copied allowlists.
 */

import { isMessageAppearanceJson } from '../message-appearance.js';
import { isMessengerBackgroundJson, MAX_CHAT_BACKGROUND_LENGTH } from '../messenger-background.js';
import { isClockSettingsJson } from '../clock/settings.js';
import { isVisualizerSettingsJson } from '../music-visualizer.js';
import { MENU_ITEM_IDS } from './menu-items.js';
import { isWallpaperScheduleJson } from '../wallpaper-schedule.js';
import { DEFAULT_VIDEO_HOTKEYS, isHotkeyCombo } from '../video-hotkeys.js';
import { isVideoMenuSelection } from './video-menu-items.js';
import { parseSidebarCommunities } from '../community-inbox.js';
import { isSafeBackgroundResource } from '../background-resource.js';
import { isSafeLogoResource, MAX_LOGO_RESOURCE_LENGTH, LOGO_COLOR_MODES, isLogoColor } from '../custom-logo.js';
import { EDGE_SIDEBAR_BACKGROUNDS, isEdgeSidebarColor } from '../edge-sidebar.js';
export { isSafeBackgroundResource } from '../background-resource.js';

export type SettingScope = 'theme' | 'import' | 'siteWrite' | 'siteExpose';

/** A primitive type tag, or a readonly array = the exact set of allowed string values. */
export type SettingValueSpec = 'string' | 'number' | 'boolean' | 'string[]' | 'hotkey' | readonly string[];

export interface SettingSpec {
  readonly type: SettingValueSpec;
  readonly scopes: readonly SettingScope[];
  readonly short?: string;
  readonly validate?: (value: unknown) => boolean;
  readonly maxLength?: number;
}

/** Default string cap; explicitly declared local wallpaper snapshots may be larger. */
export const MAX_SETTING_STRING_LENGTH = 65536;

/**
 * Values interpolated into generated CSS need stricter validation than a
 * generic string. These helpers are exported so the final DOM sinks can also
 * defend old/directly-written storage values, not only boundary traffic.
 */
export function isSafeFontFamily(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 512) return false;
  return !/[\u0000-\u001f\u007f;{}@]|\/\*|\*\/|url\s*\(/i.test(value);
}

export function isSafeCssColor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 128) return false;
  if (!value) return true;
  return !/[\u0000-\u001f\u007f;{}@]|\/\*|\*\/|(?:url|image|image-set|var)\s*\(/i.test(value);
}

const numberBetween = (min: number, max: number) =>
  (value: unknown): boolean => typeof value === 'number' && value >= min && value <= max;

// Enum value sets MUST match what the popup UI actually emits.
// background_position / background_size mirror BACKGROUND_POSITIONS /
// BACKGROUND_SIZES in src/popup/constants/appearance.ts — the old hand-copied
// CSS_STRING_KEYS was wrong here (rejected real values like 'top center').
const BG_POSITION = ['center', 'top center', 'bottom center', 'center left', 'center right'] as const;
const BG_SIZE = ['cover', 'contain', 'auto', '100% 100%'] as const;
const BG_TYPE = ['image', 'video', 'embed', 'web'] as const;
const FONT_STYLE = ['normal', 'italic', 'oblique'] as const;
const TEXT_DECORATION = ['none', 'underline', 'overline', 'line-through'] as const;
const TEXT_TRANSFORM = ['none', 'capitalize', 'uppercase', 'lowercase'] as const;
const EXT_THEME = ['light', 'dark', 'auto'] as const;
const AVATAR_SHAPE = ['', 'drop', 'leaf', 'petal', 'blob', 'arch', 'shield', 'egg', 'pebble', 'pillow'] as const;

// Scope presets to keep the table readable and consistent.
const TH = ['theme', 'import', 'siteWrite'] as const;                 // theme key (not exposed back)
const THX = ['theme', 'import', 'siteWrite', 'siteExpose'] as const;  // theme key, exposed back
const ADX = ['import', 'siteWrite', 'siteExpose'] as const;           // ads/privacy toggle, exposed
const DLX = ['import', 'siteWrite', 'siteExpose'] as const;           // download toggle, exposed
const IMP = ['import'] as const;                                      // import-only

export const SETTINGS_SCHEMA: Readonly<Record<string, SettingSpec>> = {
  hide_video_comments: { type: 'boolean', scopes: TH },
  hide_video_recommendations: { type: 'boolean', scopes: TH },
  hide_video_playlist: { type: 'boolean', scopes: TH },
  collapse_video_playlist: { type: 'boolean', scopes: TH },
  hide_video_categories: { type: 'boolean', scopes: TH },
  hide_video_login_prompt: { type: 'boolean', scopes: TH },
  hidden_video_menu_items: { type: 'string[]', scopes: TH, validate: isVideoMenuSelection },
  video_menu_items_order: { type: 'string[]', scopes: TH, validate: isVideoMenuSelection },
  video_player_hotkeys: { type: 'boolean', scopes: IMP },
  ...Object.fromEntries(Object.keys(DEFAULT_VIDEO_HOTKEYS).map(action =>
    [`video_hotkey_${action}`, { type: 'hotkey' as const, scopes: IMP }])),
  // ── Theme ───────────────────────────────────────────────────────────────
  custom_theme:             { type: 'string', scopes: THX, short: 'ct' },
  custom_accent:            { type: 'string', scopes: THX, short: 'ca' },
  custom_theme_id:          { type: 'string', scopes: THX, short: 'ti' },
  block_opacity:            { type: 'number', scopes: TH,  short: 'bo', validate: numberBetween(0, 1) },
  glass_blur:               { type: 'number', scopes: TH,  short: 'gb', validate: numberBetween(0, 100) },
  theme_radius:             { type: 'number', scopes: TH,  short: 'tr', validate: numberBetween(0, 100) },
  block_depth:              { type: 'boolean', scopes: TH, short: 'bd' },

  // ── Font ────────────────────────────────────────────────────────────────
  custom_font_id:           { type: 'string',         scopes: THX, short: 'fi' },
  custom_font_value:        { type: 'string',         scopes: TH,  short: 'fv', validate: isSafeFontFamily },
  custom_font_size:         { type: 'number',         scopes: TH,  short: 'fs', validate: numberBetween(0, 100) },
  custom_line_height:       { type: 'number',         scopes: TH,  short: 'lh', validate: numberBetween(-20, 50) },
  custom_letter_spacing:    { type: 'number',         scopes: TH,  short: 'ls', validate: numberBetween(-2, 5) },
  custom_font_weight:       { type: 'number',         scopes: TH,  short: 'fw', validate: numberBetween(0, 1000) },
  custom_font_style:        { type: FONT_STYLE,       scopes: TH,  short: 'fy' },
  custom_text_decoration:   { type: TEXT_DECORATION,  scopes: TH,  short: 'td' },
  custom_text_transform:    { type: TEXT_TRANSFORM,   scopes: TH,  short: 'tm' },

  // ── Layout ──────────────────────────────────────────────────────────────
  custom_logo_enabled:      { type: 'boolean', scopes: TH, short: 'cle' },
  custom_logo_color_mode:   { type: LOGO_COLOR_MODES, scopes: TH, short: 'clm' },
  custom_logo_color:        { type: 'string', scopes: TH, short: 'clc', validate: isLogoColor },
  custom_logo:              { type: 'string', scopes: TH, short: 'cl', maxLength: MAX_LOGO_RESOURCE_LENGTH, validate: isSafeLogoResource },
  border_radius:            { type: 'number',  scopes: THX, short: 'br', validate: numberBetween(0, 100) },
  avatar_radius_shape:      { type: AVATAR_SHAPE, scopes: TH, short: 'av' },
  content_width:            { type: 'number',  scopes: TH,  short: 'cw', validate: numberBetween(0, 5000) },
  content_width_enabled:    { type: 'boolean', scopes: TH,  short: 'cwe' },
  page_offset_enabled:      { type: 'boolean', scopes: TH,  short: 'pe' },
  page_offset_value:        { type: 'number',  scopes: TH,  short: 'pv', validate: numberBetween(-500, 500) },

  // ── Display mode ────────────────────────────────────────────────────────
  minimalistic_sidebar:     { type: 'boolean', scopes: TH, short: 'ms' },
  tile_sidebar:             { type: 'boolean', scopes: TH, short: 'tls' },
  edge_sidebar:             { type: 'boolean', scopes: TH, short: 'eds' },
  sidebar_right:            { type: 'boolean', scopes: TH, short: 'sbr' },
  edge_sidebar_width:       { type: 'number', scopes: TH, short: 'edw', validate: value => value === 0 || (typeof value === 'number' && value >= 156 && value <= 300 && Number.isFinite(value)) },
  edge_sidebar_background:  { type: EDGE_SIDEBAR_BACKGROUNDS, scopes: TH, short: 'edbg' },
  edge_sidebar_color:       { type: 'string', scopes: TH, short: 'edc', validate: isEdgeSidebarColor },
  edge_sidebar_opacity:     { type: 'number', scopes: TH, short: 'edo', validate: numberBetween(0, 100) },
  edge_sidebar_blur:        { type: 'number', scopes: TH, short: 'edb', validate: numberBetween(0, 40) },
  edge_sidebar_item_radius: { type: 'number', scopes: TH, short: 'edr', validate: numberBetween(0, 24) },
  edge_sidebar_item_height: { type: 'number', scopes: TH, short: 'edh', validate: numberBetween(32, 56) },
  fixed_sidebar:            { type: 'boolean', scopes: TH, short: 'fx' },
  static_header:            { type: 'boolean', scopes: TH, short: 'sth' },
  auto_hide_header:          { type: 'boolean', scopes: TH, short: 'ahh' },
  compact_header:            { type: 'boolean', scopes: TH, short: 'chh' },
  sidebar_with_background:  { type: 'boolean', scopes: TH, short: 'sw' },
  collapse_search:          { type: 'boolean', scopes: TH, short: 'cs' },

  // ── Background ──────────────────────────────────────────────────────────
  // Uploaded images (up to 5 MiB) are stored as base64, which adds ~33% to their size.
  background_source_url: { type: 'string', scopes: THX, short: 'bsu', validate: value => value === '' || isBackgroundSource(value) },
  custom_background:        { type: 'string',  scopes: THX, short: 'cb', maxLength: 8 * 1024 * 1024, validate: isSafeBackgroundResource },
  wallpaper_schedule_enabled: { type: 'boolean', scopes: IMP },
  wallpaper_schedule: { type: 'string', scopes: IMP, maxLength: 16 * 1024 * 1024, validate: isWallpaperScheduleJson },
  music_lyrics: { type: 'boolean', scopes: TH },
  music_lyrics_settings: { type: 'string', scopes: TH, validate: isVisualizerSettingsJson },
  clock_enabled: { type: 'boolean', scopes: TH },
  clock_settings: { type: 'string', scopes: TH, validate: isClockSettingsJson },
  music_visualizer:         { type: 'boolean', scopes: TH },
  music_visualizer_settings:{ type: 'string', scopes: TH, validate: isVisualizerSettingsJson },
  background_type:          { type: BG_TYPE,   scopes: THX, short: 'bt' },
  background_blur:          { type: 'number',  scopes: TH,  short: 'bl', validate: numberBetween(0, 100) },
  background_dim:           { type: 'number',  scopes: TH,  short: 'dm', validate: numberBetween(0, 100) },
  background_opacity:       { type: 'number',  scopes: TH,  short: 'op', validate: numberBetween(0, 100) },
  background_brightness:    { type: 'number',  scopes: TH,  short: 'bb', validate: numberBetween(0, 300) },
  background_contrast:      { type: 'number',  scopes: TH,  short: 'bc', validate: numberBetween(0, 300) },
  background_saturation:    { type: 'number',  scopes: TH,  short: 'bs', validate: numberBetween(0, 300) },
  background_scale:         { type: 'number',  scopes: TH,  short: 'bk', validate: numberBetween(10, 300) },
  background_hue_rotate:    { type: 'number',  scopes: TH,  short: 'bh', validate: numberBetween(-360, 360) },
  background_sepia:         { type: 'number',  scopes: TH,  short: 'bp', validate: numberBetween(0, 100) },
  background_grayscale:     { type: 'number',  scopes: TH,  short: 'bg', validate: numberBetween(0, 100) },
  background_position:      { type: BG_POSITION, scopes: TH, short: 'bx' },
  background_size:          { type: BG_SIZE,   scopes: TH,  short: 'bz' },
  background_overlay_color: { type: 'string',  scopes: TH,  short: 'oc', validate: isSafeCssColor },
  background_overlay_opacity: { type: 'number', scopes: TH, short: 'oo', validate: numberBetween(0, 100) },
  background_vignette:      { type: 'number',  scopes: TH,  short: 'bv', validate: numberBetween(0, 100) },
  background_video_speed:   { type: 'number',  scopes: TH,  short: 'vs', validate: numberBetween(10, 400) },
  background_video_volume:  { type: 'number',  scopes: TH,  short: 'vv', validate: numberBetween(0, 100) },

  // ── Visual filters ──────────────────────────────────────────────────────
  filter_grayscale:         { type: 'boolean', scopes: TH, short: 'fg' },
  filter_sepia:             { type: 'boolean', scopes: TH, short: 'fp' },
  filter_invert:            { type: 'boolean', scopes: TH, short: 'fn' },
  filter_dim_images:        { type: 'boolean', scopes: TH, short: 'di' },
  filter_high_contrast:     { type: 'boolean', scopes: TH, short: 'hc' },
  filter_low_brightness:    { type: 'boolean', scopes: TH, short: 'lb' },

  // ── Hidden elements ─────────────────────────────────────────────────────
  hide_stories:             { type: 'boolean', scopes: TH, short: 'hs' },
  hide_post_box:            { type: 'boolean', scopes: TH, short: 'hpb' },
  hide_feed_right_column:   { type: 'boolean', scopes: TH, short: 'hfrc' },
  hide_friends_suggestions: { type: 'boolean', scopes: TH, short: 'hf' },
  hide_emoji_status:        { type: 'boolean', scopes: TH, short: 'he' },
  hide_open_profile_block:  { type: 'boolean', scopes: TH, short: 'hopb' },
  hide_profile_right_column: { type: 'boolean', scopes: TH, short: 'hplc' },
  hide_mini_chat:           { type: 'boolean', scopes: TH, short: 'hm' },
  hide_scroll_top:          { type: 'boolean', scopes: TH, short: 'ht' },
  hide_menu_settings:       { type: 'boolean', scopes: TH, short: 'hg' },
  hide_menu_counters:       { type: 'boolean', scopes: TH, short: 'hmc' },
  hide_menu_footer:         { type: 'boolean', scopes: TH, short: 'hmft' },
  hide_recent_groups:       { type: 'boolean', scopes: TH, short: 'hrg' },
  hide_recommended_channels:{ type: 'boolean', scopes: TH, short: 'hrc' },
  hide_channels_tab:         { type: 'boolean', scopes: TH, short: 'hct' },
  hide_business_notifications: { type: 'boolean', scopes: TH, short: 'hbn' },
  hide_messenger_filters:   { type: 'boolean', scopes: TH, short: 'hmf' },
  hide_messenger_actions:   { type: 'boolean', scopes: TH, short: 'hma' },
  hidden_menu_items: { type: 'string[]', scopes: TH, validate: (value) => Array.isArray(value) && value.length <= MENU_ITEM_IDS.length && value.every(id => MENU_ITEM_IDS.includes(id)) },
  menu_items_order: { type: 'string[]', scopes: TH, validate: (value) => Array.isArray(value) && value.length <= MENU_ITEM_IDS.length && new Set(value).size === value.length && value.every(id => MENU_ITEM_IDS.includes(id)) },
  profile_swap_columns: { type: 'boolean', scopes: TH },
  communities_swap_columns: { type: 'boolean', scopes: TH },

  // ── Ads / privacy (not part of shared themes) ───────────────────────────
  extension_theme:          { type: EXT_THEME, scopes: ADX },
  dashboard_hero_enabled:   { type: 'boolean', scopes: IMP },
  popup_sidebar_enabled:   { type: 'boolean', scopes: IMP },
  popup_sidebar_compact:   { type: 'boolean', scopes: IMP },
  block_recommendations_feed: { type: 'boolean', scopes: ADX },
  block_recommendations_games: { type: 'boolean', scopes: ADX },
  block_recommendations_market: { type: 'boolean', scopes: ADX },
  block_recommendations_calls: { type: 'boolean', scopes: ADX },
  block_recommendations_profile: { type: 'boolean', scopes: ADX },
  block_recommendations_messenger: { type: 'boolean', scopes: ADX },
  block_recommendations_communities: { type: 'boolean', scopes: ADX },
  block_yandex_browser_promo: { type: 'boolean', scopes: ADX },
  block_music_ads: { type: 'boolean', scopes: ADX },
  block_recommendations_video: { type: 'boolean', scopes: ADX },
  block_left_ads:           { type: 'boolean', scopes: ADX },
  block_feed_ads_api:       { type: 'boolean', scopes: ADX },
  block_feed_ads_dom:       { type: 'boolean', scopes: ADX },
  block_trackers:           { type: 'boolean', scopes: ADX },

  // ── Center / downloads ────────────────────────────────────────────────
  feed_post_dividers:            { type: 'boolean', scopes: TH },
  post_views:               { type: 'boolean', scopes: IMP },
  post_summary:             { type: 'boolean', scopes: IMP },
  post_summary_providers:   { type: 'string[]', scopes: IMP, validate: value => Array.isArray(value) && value.length <= POST_SUMMARY_PROVIDERS.length && new Set(value).size === value.length && value.every(id => POST_SUMMARY_PROVIDERS.includes(id)) },
  post_summary_order:       { type: 'string[]', scopes: IMP, validate: value => Array.isArray(value) && value.length <= POST_SUMMARY_PROVIDERS.length && new Set(value).size === value.length && value.every(id => POST_SUMMARY_PROVIDERS.includes(id)) },
  post_summary_prompt_ru:   { type: 'string', scopes: IMP, validate: value => typeof value === 'string' && value.length <= POST_SUMMARY_PROMPT_MAX },
  post_summary_prompt_en:   { type: 'string', scopes: IMP, validate: value => typeof value === 'string' && value.length <= POST_SUMMARY_PROMPT_MAX },
  video_download:           { type: 'boolean', scopes: DLX },
  video_card_frames:        { type: 'boolean', scopes: DLX },
  video_card_frame_position: { type: ['start', 'middle', 'end'], scopes: DLX },
  video_wallpaper:          { type: 'boolean', scopes: IMP },
  story_download:           { type: 'boolean', scopes: DLX },
  clip_download:            { type: 'boolean', scopes: DLX },
  photo_download:           { type: 'boolean', scopes: DLX },
  photo_search_providers: { type: 'string[]', scopes: IMP, validate: value => Array.isArray(value) && value.length <= 8 && new Set(value).size === value.length && value.every(id => ['yandex', 'ozon', 'wildberries', 'google', 'bing', 'tineye', 'saucenao', 'iqdb'].includes(id)) },
  photo_search_order: { type: 'string[]', scopes: IMP, validate: value => Array.isArray(value) && value.length <= 8 && new Set(value).size === value.length && value.every(id => ['yandex', 'ozon', 'wildberries', 'google', 'bing', 'tineye', 'saucenao', 'iqdb'].includes(id)) },
  photo_search_buttons: { type: 'string[]', scopes: IMP, validate: value => Array.isArray(value) && value.length <= 8 && new Set(value).size === value.length && value.every(id => ['yandex', 'ozon', 'wildberries', 'google', 'bing', 'tineye', 'saucenao', 'iqdb'].includes(id)) },
  photo_search_default: { type: ['yandex', 'ozon', 'wildberries', 'google', 'bing', 'tineye', 'saucenao', 'iqdb'], scopes: IMP },
  photo_search: { type: 'boolean', scopes: IMP },
  photo_wallpaper:          { type: 'boolean', scopes: IMP },
  voice_download:           { type: 'boolean', scopes: DLX },
  video_message_download:   { type: 'boolean', scopes: DLX },
  audio_download:           { type: 'boolean', scopes: DLX },

  // Telegram notifications. The token deliberately crosses no untrusted
  // boundary: it is editable in the popup but never importable/exportable.
  telegram_notifications_enabled: { type: 'boolean', scopes: IMP },
  telegram_bot_token:       { type: 'string', scopes: [] },
  telegram_chat_id:         { type: 'string', scopes: IMP, validate: (v) => typeof v === 'string' && v.length <= 64 },
  telegram_dedupe_ttl_seconds: { type: 'number', scopes: IMP, validate: numberBetween(1, 86400) },
  telegram_messages_enabled: { type: 'boolean', scopes: IMP },
  telegram_messages_preview: { type: 'boolean', scopes: IMP },
  telegram_messages_chats: { type: 'boolean', scopes: IMP },
  telegram_messages_respect_muted: { type: 'boolean', scopes: IMP },
  telegram_spy_activity_enabled: { type: 'boolean', scopes: IMP },
  telegram_spy_online_enabled: { type: 'boolean', scopes: IMP },
  telegram_spy_profile_enabled: { type: 'boolean', scopes: IMP },

  // ── Import-only (machine/feature state, never site-writable) ────────────
  video_message_viewer: { type: 'boolean', scopes: IMP },
  messenger_message_background: { type: 'boolean', scopes: IMP },
  messenger_modern_messages: { type: 'boolean', scopes: IMP },
  messenger_message_settings: { type: 'string', scopes: IMP, maxLength: 2048, validate: isMessageAppearanceJson },
  messenger_background: { type: 'boolean', scopes: IMP },
  messenger_background_settings: { type: 'string', scopes: IMP, maxLength: MAX_CHAT_BACKGROUND_LENGTH + 4096, validate: isMessengerBackgroundJson },
  messages_global_scroll: { type: 'boolean', scopes: IMP },
  messages_disable_hover: { type: 'boolean', scopes: IMP },
  custom_css:               { type: 'string',  scopes: IMP },
  custom_css_enabled:       { type: 'boolean', scopes: IMP },
  blur_on_unfocus:          { type: 'boolean', scopes: IMP },
  widescreen:               { type: 'boolean', scopes: IMP },
  music_mini_player: { type: 'boolean', scopes: IMP },
  mini_player_collapsed: { type: 'boolean', scopes: IMP },
  mini_player_open: { type: 'boolean', scopes: IMP },
  mini_player_download: { type: 'boolean', scopes: IMP },
  mini_player_visualizer: { type: 'boolean', scopes: IMP },
  mini_player_cover_background: { type: 'boolean', scopes: IMP },
  mini_player_auto_show: { type: 'boolean', scopes: IMP },
  mini_player_pinned: { type: 'boolean', scopes: IMP },
  mini_player_width: { type: 'number', scopes: IMP, validate: numberBetween(280, 1200) },
  mini_player_height: { type: 'number', scopes: IMP, validate: numberBetween(280, 1200) },
  mini_player_mode: { type: ['compact', 'pill'], scopes: IMP },
  mini_player_hotkey: { type: 'string', scopes: IMP },
  mini_player_history: { type: 'string', scopes: IMP },
  audio_autoplay:           { type: 'boolean', scopes: IMP },
  audio_download_bitrate:   { type: ['128', '192', '320'] as const, scopes: IMP },
  audio_download_format:    { type: ['mp3', 'original'] as const, scopes: IMP },
  audio_download_filename:  { type: ['artist_title', 'title_artist', 'title', 'artist_title_album', 'album_artist_title'] as const, scopes: IMP },
  audio_download_id3:        { type: 'boolean', scopes: IMP },
  community_inbox_enabled: { type: 'boolean', scopes: IMP },
  community_inbox_telegram: { type: 'boolean', scopes: IMP },
  community_inbox_preview: { type: 'boolean', scopes: IMP },
  community_sidebar_groups: { type: 'string', scopes: IMP, validate: value => value === '' || parseSidebarCommunities(value) !== null },
  audio_download_lyrics:     { type: 'boolean', scopes: IMP },
};

/** All keys whose declared scopes include `scope`. */
export function keysForScope(scope: SettingScope): string[] {
  return Object.keys(SETTINGS_SCHEMA).filter(k => SETTINGS_SCHEMA[k].scopes.includes(scope));
}

/** Short-alias → full-key map for decoding v2 shared-theme URLs. */
export const THEME_SHORT_EXPAND: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries(SETTINGS_SCHEMA)
      .filter(([, s]) => s.short)
      .map(([key, s]) => [s.short as string, key]),
  ),
);

/** True iff `value` is a legitimate value for `key` crossing `scope`. */
export function isValidSettingValue(key: string, value: unknown, scope: SettingScope): boolean {
  // Own-property check: a bare `SETTINGS_SCHEMA[key]` would resolve inherited
  // members like "constructor"/"toString" to truthy Object.prototype values.
  if (!Object.prototype.hasOwnProperty.call(SETTINGS_SCHEMA, key)) return false;
  const spec = SETTINGS_SCHEMA[key];
  if (!spec.scopes.includes(scope)) return false;

  const { type } = spec;
  let valid = false;
  if (Array.isArray(type)) {
    valid = typeof value === 'string' && (type as readonly string[]).includes(value);
  } else if (type === 'string') {
    valid = typeof value === 'string' && value.length <= (spec.maxLength ?? MAX_SETTING_STRING_LENGTH);
  } else if (type === 'number') {
    valid = typeof value === 'number' && Number.isFinite(value);
  } else if (type === 'boolean') {
    valid = typeof value === 'boolean';
  } else if (type === 'string[]') {
    valid = Array.isArray(value) && value.every(item => typeof item === 'string');
  } else if (type === 'hotkey') {
    valid = isHotkeyCombo(value);
  }
  return valid && (!spec.validate || spec.validate(value));
}

/**
 * Filters an untrusted object down to the entries that are valid for `scope`.
 * The single sanitizer used by the shared-theme, file-import, and site-bridge
 * paths. Built on a null-prototype object so a literal "__proto__" key in the
 * input cannot pollute Object.prototype.
 */
export function sanitizeSettings(
  raw: Record<string, unknown>,
  scope: SettingScope,
): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    if (isValidSettingValue(key, value, scope)) out[key] = value;
  }
  // Return a plain object so consumers (chrome.storage, JSON) behave normally.
  return { ...out };
}
