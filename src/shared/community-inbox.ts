import type { TelegramAttachment } from './telegram-notifications/attachments.js';
export const COMMUNITY_ACCOUNTS = 'community_inbox_accounts';
export const COMMUNITY_STATE = 'community_inbox_state';
export const COMMUNITY_ALARM = 'communityInbox';
export const COMMUNITY_KEYS = ['community_inbox_enabled', 'community_inbox_telegram', 'community_inbox_preview', 'vk_user_id', COMMUNITY_ACCOUNTS] as const;
export interface CommunityGroup { id: number; name: string; screenName?: string; photo?: string; isAdmin?: boolean }
export interface CommunitySource extends CommunityGroup { hasToken: boolean; status?: string; unread?: number; checkedAt?: number }
export interface CommunityNotice { key: string; groupId: number; peerId: number; messageId: number; date: number; unread: number; text: string; seen: boolean;
  details?: { senderId: number; sender: string; avatar?: string; photos: string[]; attachments: TelegramAttachment[]; forwarded: number };
}
export interface CommunityInboxView { ownerId: string; groups: CommunitySource[]; notices: CommunityNotice[] }
export interface SidebarCommunities { ownerId: string; groups: CommunityGroup[] }
export function parseSidebarCommunities(value: unknown): SidebarCommunities | null {
  if (typeof value !== 'string' || value.length > 50000) return null;
  try {
    const data = JSON.parse(value) as SidebarCommunities;
    if (!data || !/^[1-9]\d{0,11}$/.test(data.ownerId) || !Array.isArray(data.groups) || data.groups.length > 50) return null;
    if (new Set(data.groups.map(g => g.id)).size !== data.groups.length) return null;
    for (const g of data.groups) {
      if (!Number.isSafeInteger(g?.id) || g.id <= 0 || typeof g.name !== 'string' || !g.name.trim() || g.name.length > 200) return null;
      if (g.photo) { const u = new URL(g.photo); if (u.protocol !== 'https:' || u.username || u.password) return null; }
    }
    return data;
  } catch { return null; }
}
export const communityDialogUrl = (groupId: number, peerId: number) => `https://vk.ru/gim${groupId}/convo/${peerId}`;

export function communitySenderUrl(id: number): string | undefined {
  if (!Number.isSafeInteger(id) || !id || id >= 2000000000) return undefined;
  return 'https://vk.ru/' + (id < 0 ? 'club' + -id : 'id' + id);
}
