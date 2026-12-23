import React from 'react';
import ProfilePage from './profile/ProfilePage.js';
import CommunitiesPage from './communities/CommunitiesPage.js';
import MessagesPage from './messages/MessagesPage.js';
import FriendsPage from './friends/FriendsPage.js';
import FeedPage from './feed/FeedPage.js';
import VideoPage from './video/VideoPage.js';
import ClipPage from './clip/ClipPage.js';
import PhotoPage from './photo/PhotoPage.js';
import MusicPage from './music/MusicPage.js';
import BackupPage from './backup/BackupPage.js';
import DocumentsPage from './documents/DocumentsPage.js';
import {
  MessengerIcon, FeedIcon, FriendsIcon,
  VideoIcon, ClipIcon, PhotoAlbumIcon, MusicSectionIcon, ProfileIcon, CommunitiesIcon, DatabaseIcon, FileTextIcon,
} from '../../icons/Icons.js';

/**
 * Реестр страниц хаба «Центр». Шелл (CenterTab) рендерит навигацию и активную
 * страницу отсюда — добавление будущего раздела это одна новая запись + одна
 * подпапка с компонентами страницы, без изменений самого хаба.
 *
 * `anchors` — id якорей поиска (data-vkify-anchor), живущих на странице:
 * по ним Ctrl+K открывает нужный раздел хаба (см. utils/pendingAnchor.ts).
 */
export interface CenterPage {
  /** id страницы (для состояния навигации). */
  id: string;
  /** Короткая подпись в рейле. */
  label: string;
  /** Иконка раздела. */
  icon: React.ComponentType<{ className?: string }>;
  /** Контент страницы. */
  component: React.ComponentType;
  /** Якоря поиска, расположенные на этой странице. */
  anchors: readonly string[];
}

// Порядок страниц повторяет реальное левое меню ВК (Профиль → Лента →
// Мессенджер → Друзья → Сообщества → Фото → Музыка → Видео → Клипы).
export const CENTER_PAGES: CenterPage[] = [
  {
    id: 'profile',
    label: 'Profile',
    icon: ProfileIcon,
    component: ProfilePage,
    anchors: ['profile_swap_columns'],
  },
  {
    id: 'feed',
    label: 'Feed',
    icon: FeedIcon,
    component: FeedPage,
    anchors: ['post_summary', 'post_summary_providers', 'post_summary_order', 'post_summary_prompt_ru', 'post_summary_prompt_en', 'post_views', 'feed_post_dividers', 'expand_post_text', 'story_download'],
  },
  {
    id: 'messages',
    label: 'Messenger',
    icon: MessengerIcon,
    component: MessagesPage,
    anchors: [
      'message_quick_copy',
      'voice_download',
      'video_message_download',
      'video_message_viewer',
      'dialog_export_enabled',
      'messages-stats',
      'telegram_messages_enabled',
      'message_pin_notes',
      'messenger_swap_panels',
      'messenger_background',
      'messenger_message_background',
      'messenger_modern_messages',
      'message_templates_enabled',
      'message_templates_trigger_slash',
      'message_templates_trigger_hotkey',
      'message_templates_trigger_autocomplete',
      'message_templates_auto_send',
    ],
  },
  {
    id: 'friends',
    label: 'Friends',
    icon: FriendsIcon,
    component: FriendsPage,
    anchors: ['friends_audit', 'auto_add_friends'],
  },
  {
    id: 'communities',
    label: 'Communities',
    icon: CommunitiesIcon,
    component: CommunitiesPage,
    anchors: ['community-inbox', 'community_inbox_enabled', 'community_inbox_telegram', 'community_inbox_preview', 'community_sidebar_groups', 'communities_swap_columns', 'subscriptions-overview', 'group-members-parser', 'discussion-page', 'messages_global_scroll', 'messages_disable_hover'],
  },
  {
    id: 'photo',
    label: 'Photos',
    icon: PhotoAlbumIcon,
    component: PhotoPage,
    anchors: ['photo_download', 'photo_search', 'photo-catalog'],
  },
  {
    id: 'music',
    label: 'Music',
    icon: MusicSectionIcon,
    component: MusicPage,
    anchors: [
      'audio_download', 'audio_download_id3', 'audio_download_lyrics',
      'audio_download_bitrate', 'audio_download_filename',
      'audio_multi_upload', 'audio_upload_delay_between', 'audio_upload_delay_save',
      'music_visualizer', 'music_visualizer_enable', 'music_visualizer_settings', 'music_lyrics', 'music_lyrics_enable', 'music_lyrics_settings',
      'music_mini_player', 'mini_player_collapsed', 'mini_player_download', 'mini_player_visualizer', 'mini_player_cover_background', 'mini_player_auto_show', 'mini_player_hotkey', 'mini_player_open', 'media_player_hotkeys', 'audio_autoplay', 'audio_equalizer',
      'audio_equalizer_preamp', 'audio_equalizer_bands', 'audio_equalizer_preset',
    ],
  },
  {
    id: 'video',
    label: 'Video',
    icon: VideoIcon,
    component: VideoPage,
    anchors: ['video_download', 'video-catalog', 'video_player_hotkeys', 'video_card_frames', 'video_card_frame_position'],
  },
  {
    id: 'clip',
    label: 'Clips',
    icon: ClipIcon,
    component: ClipPage,
    anchors: ['clip_download'],
  },
  {
    id: 'documents',
    label: 'Documents',
    icon: FileTextIcon,
    component: DocumentsPage,
    anchors: ['document-catalog'],
  },
  {
    id: 'backup',
    label: 'Backup',
    icon: DatabaseIcon,
    component: BackupPage,
    anchors: [
      'account_backup', 'account_backup_wall', 'account_backup_photos',
      'account_backup_videos', 'account_backup_docs', 'account_backup_notes',
      'account_backup_gifts', 'account_backup_subscriptions',
      'account_backup_friends', 'account_backup_profile',
      'account_backup_media',
    ],
  },
];

/** Страница хаба, на которой расположен якорь (или undefined для чужих). */
export function pageForAnchor(anchor: string): CenterPage | undefined {
  return CENTER_PAGES.find(p => p.anchors.includes(anchor));
}
