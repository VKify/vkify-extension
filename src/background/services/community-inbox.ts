import { COMMUNITY_ACCOUNTS, COMMUNITY_STATE, COMMUNITY_ALARM, COMMUNITY_KEYS, communityDialogUrl,
  type CommunityGroup, type CommunityInboxView, type CommunityNotice } from '@/shared/community-inbox.js';
import { object } from '@/shared/center-tools.js';
import { fetchVKMethod } from '@/shared/utils/vk-fetch.js';
import type { TelegramNotifier } from '@/shared/telegram-notifications/types.js';
import { messageSender } from '@/shared/telegram-notifications/messages.js';
import { isVkPhotoUrl, messagePhotos } from '@/shared/telegram-notifications/photos.js';
import { messageAttachments } from '@/shared/telegram-notifications/attachments.js';

function redacted({ details: _details, ...notice }: CommunityNotice): CommunityNotice {
  return { ...notice, text: '' };
}

function detailsFor(m: Record<string, unknown>, peer: number, sources: Record<string, unknown>[]) {
  const senderId = Number(m.from_id) || peer;
  const field = senderId < 0 ? 'groups' : 'profiles';
  const profiles = sources.flatMap(source => Array.isArray(source[field]) ? source[field] : []).map(object);
  const profile = profiles.find(row => Number(row.id) === Math.abs(senderId));
  return {
    senderId, sender: messageSender({ [field]: profiles }, senderId).slice(0, 150),
    avatar: [profile?.photo_100, profile?.photo_50].find(isVkPhotoUrl),
    photos: messagePhotos(m), attachments: messageAttachments(m),
    forwarded: Array.isArray(m.fwd_messages) ? m.fwd_messages.length : 0,
  };
}

interface Account extends CommunityGroup { token?: string; since: number }
interface Accounts { ownerId: string; groups: Account[] }
interface State extends CommunityInboxView { checkpoints: Record<string, number> }
export interface CommunityInboxDependencies {
  read(keys: string[]): Promise<Record<string, unknown>>;
  write(data: Record<string, unknown>): Promise<void>;
  api(method: string, params: Record<string, unknown>, owner: string): Promise<unknown>;
  groupApi?(method: string, token: string, params: Record<string, unknown>): Promise<unknown>;
  notifier: TelegramNotifier;
  now?: () => number;
  pause?: () => Promise<void>;
}
const fail = (code: string) => Object.assign(new Error(code), { code });
const group = (raw: unknown): CommunityGroup => {
  const g = object(raw);
  if (!Number.isSafeInteger(g.id) || Number(g.id) <= 0 || typeof g.name !== 'string') throw fail('INVALID_GROUP');
  return { id: Number(g.id), name: g.name.slice(0, 200), screenName: String(g.screen_name || ''),
    photo: typeof g.photo_50 === 'string' && g.photo_50.startsWith('https://') ? g.photo_50 : '',
    isAdmin: g.is_admin === 1 };
};
/** One local inbox per VK account. No markAsRead calls, no backlog forwarding. */
export class CommunityInbox {
  private queue: Promise<unknown> = Promise.resolve();
  private version = 0;
  private now: () => number;
  constructor(private deps: CommunityInboxDependencies) { this.now = deps.now ?? Date.now; }
  invalidate(): void { this.version++; }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.queue.then(fn); this.queue = job.catch(() => undefined); return job;
  }
  private async context(): Promise<{ raw: Record<string, unknown>; accounts: Accounts; state: State; owner: string }> {
    const raw = await this.deps.read([...COMMUNITY_KEYS, COMMUNITY_STATE, 'telegram_notifications_enabled', 'telegram_bot_token', 'telegram_chat_id']);
    const owner = String(raw.vk_user_id ?? '');
    if (!/^[1-9]\d{0,11}$/.test(owner)) throw fail('NO_ACCOUNT');
    const saved = object(raw[COMMUNITY_ACCOUNTS]) as unknown as Accounts;
    const accounts: Accounts = saved.ownerId === owner && Array.isArray(saved.groups) ? saved : { ownerId: owner, groups: [] };
    const stored = object(raw[COMMUNITY_STATE]) as unknown as State;
    const state: State = stored.ownerId === owner && Array.isArray(stored.notices) && stored.checkpoints
      ? stored : { ownerId: owner, groups: [], notices: [], checkpoints: {} };
    return { raw, accounts, state, owner };
  }
  private async current(owner: string, version: number): Promise<boolean> {
    return version === this.version && String((await this.deps.read(['vk_user_id'])).vk_user_id) === owner;
  }
  async syncAlarm(): Promise<void> {
    return this.serial(async () => {
      const raw = await this.deps.read(['community_inbox_enabled', 'community_inbox_preview', COMMUNITY_STATE]);
      if (raw.community_inbox_preview !== true) {
        const state = raw[COMMUNITY_STATE] as State | undefined;
        if (state?.notices?.some(n => n.text || n.details)) await this.deps.write({ [COMMUNITY_STATE]: { ...state, notices: state.notices.map(redacted) } });
      }
      if (raw.community_inbox_enabled === true) {
        if (!await chrome.alarms.get(COMMUNITY_ALARM)) await chrome.alarms.create(COMMUNITY_ALARM, { periodInMinutes: 1 });
      } else await chrome.alarms.clear(COMMUNITY_ALARM);
    });
  }
  async view(): Promise<CommunityInboxView> {
    const { raw, accounts, state, owner } = await this.context();
    return { ownerId: owner, groups: accounts.groups.map(({ token, since: _since, ...g }) => ({
      ...g, hasToken: !!token, ...state.groups.find(source => source.id === g.id),
    })), notices: state.notices.filter(n => accounts.groups.some(g => g.id === n.groupId))
      .map(n => raw.community_inbox_preview === true ? n : redacted(n)) };
  }
  async listGroups(offset = 0): Promise<{ groups: CommunityGroup[]; total: number }> {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 50000) throw fail('INVALID_OPTIONS');
    const { owner } = await this.context();
    const result = object(await this.deps.api('groups.get', { extended: 1, count: 1000, offset, fields: 'photo_50,screen_name,is_admin' }, owner));
    return { groups: (Array.isArray(result.items) ? result.items : []).filter(g => !object(g).deactivated).map(group), total: Number(result.count) || 0 };
  }
  async connect(id: number, token: unknown, expectedOwner: string): Promise<void> {
    this.invalidate();
    return this.serial(async () => {
      const { accounts, state, owner } = await this.context(), version = this.version;
      if (owner !== expectedOwner) throw fail('ACCOUNT_CHANGED');
      if (!Number.isSafeInteger(id) || id <= 0) throw fail('INVALID_GROUP');
      const key = typeof token === 'string' ? token.trim() : '';
      if (key && (!/^[A-Za-z0-9._-]{20,500}$/.test(key))) throw fail('INVALID_TOKEN');
      if (!accounts.groups.some(g => g.id === id) && accounts.groups.length >= 20) throw fail('GROUP_LIMIT');
      const params = { group_ids: id, fields: 'photo_50,screen_name,is_admin' };
      const response = key ? await this.groupApi('groups.getById', key, { fields: 'photo_50,screen_name' }) : await this.deps.api('groups.getById', params, owner);
      const result = Array.isArray(response) ? response : object(response).groups;
      const entry = Array.isArray(result) && result.length === 1 ? group(result[0]) : null;
      if (!entry || entry.id !== id) throw fail('INVALID_GROUP');
      if (!key && !entry.isAdmin) throw fail('ACCESS_DENIED');
      // Check messages permission before retaining a supplied key.
      if (key) await this.groupApi('messages.getConversations', key, { group_id: id, count: 1, filter: 'unread' });
      if (!await this.current(owner, version)) throw fail('ACCOUNT_CHANGED');
      accounts.groups = [...accounts.groups.filter(g => g.id !== id), { ...entry, ...(key ? { token: key } : {}), since: Math.floor(this.now() / 1000) + 1 }];
      state.groups = state.groups.filter(g => g.id !== id);
      for (const key of Object.keys(state.checkpoints)) if (key.startsWith(id + ':')) delete state.checkpoints[key];
      await this.deps.write({ [COMMUNITY_ACCOUNTS]: accounts, [COMMUNITY_STATE]: state });
    });
  }
  private groupApi(method: string, token: string, params: Record<string, unknown>): Promise<unknown> {
    return this.deps.groupApi ? this.deps.groupApi(method, token, params)
      : fetchVKMethod(method, token, params, { signal: AbortSignal.timeout(15000), strict: true });
  }
  async disconnect(id: number, expectedOwner: string): Promise<void> {
    this.invalidate();
    return this.serial(async () => {
      const { accounts, state, owner } = await this.context();
      if (owner !== expectedOwner) throw fail('ACCOUNT_CHANGED');
      accounts.groups = accounts.groups.filter(g => g.id !== id);
      state.groups = state.groups.filter(g => g.id !== id);
      state.notices = state.notices.filter(n => n.groupId !== id);
      for (const key of Object.keys(state.checkpoints)) if (key.startsWith(id + ':')) delete state.checkpoints[key];
      await this.deps.write({ [COMMUNITY_ACCOUNTS]: accounts, [COMMUNITY_STATE]: state });
    });
  }
  async seen(expectedOwner: string): Promise<void> {
    return this.serial(async () => {
      const { state, owner } = await this.context();
      if (owner !== expectedOwner) throw fail('ACCOUNT_CHANGED');
      state.notices = state.notices.map(n => ({ ...n, seen: true }));
      await this.deps.write({ [COMMUNITY_STATE]: state });
    });
  }
  check(force = false): Promise<void> {
    return this.serial(async () => {
      const { raw, accounts, state, owner } = await this.context(), version = this.version;
      if (!force && raw.community_inbox_enabled !== true) return;
      for (const account of accounts.groups) {
        if (account !== accounts.groups[0]) await (this.deps.pause?.() ?? new Promise(resolve => setTimeout(resolve, 750)));
        if (!await this.current(owner, version)) return;
        const source = { ...account, hasToken: !!account.token, token: undefined, since: undefined, status: 'ready', unread: 0, checkedAt: this.now() };
        try {
          const params = { group_id: account.id, filter: 'unread', count: 100, extended: 1, fields: 'photo_100,photo_50' };
          const response = object(account.token
            ? await this.groupApi('messages.getConversations', account.token, params)
            : await this.deps.api('messages.getConversations', params, owner));
          if (!Array.isArray(response.items)) throw fail('INVALID_RESPONSE');
          if (!await this.current(owner, version)) return;
          source.unread = Number(response.unread_count ?? response.count) || 0;
          for (const item of response.items) {
            const conversation = object(object(item).conversation), last = object(object(item).last_message);
            const peerId = Number(object(conversation.peer).id), latestId = Number(last.conversation_message_id ?? last.id);
            if (!Number.isSafeInteger(peerId) || !peerId || !Number.isSafeInteger(latestId) || latestId < 1) continue;
            const key = account.id + ':' + peerId, previous = state.checkpoints[key] ?? 0;
            const previewEnabled = raw.community_inbox_preview === true;
            const unread = Number(conversation.unread_count) || 1;
            const cached = state.notices.find(n => n.key === key + ':' + latestId);
            if (latestId <= previous && !(previewEnabled && (force || (cached && !cached.details)))) continue;

            let history: Record<string, unknown> = {};
            const messages = new Map<number, Record<string, unknown>>([[latestId, last]]);
            if (previewEnabled && (unread > 1 || last.out)) {
              await (this.deps.pause?.() ?? new Promise(resolve => setTimeout(resolve, 400)));
              if (!await this.current(owner, version)) return;
              const options = { group_id: account.id, peer_id: peerId, count: Math.min(200, unread + 10), extended: 1, fields: params.fields };
              history = object(account.token
                ? await this.groupApi('messages.getHistory', account.token, options)
                : await this.deps.api('messages.getHistory', options, owner));
              if (!await this.current(owner, version)) return;
              if (Array.isArray(history.items)) for (const m of history.items.map(object)) {
                const id = Number(m.conversation_message_id ?? m.id);
                if (Number.isSafeInteger(id) && id > 0 && id <= latestId && (!m.peer_id || Number(m.peer_id) === peerId)) messages.set(id, m);
              }
            }
            const incoming = [...messages].filter(([, m]) => !m.out && !m.action && Number(m.from_id) !== -account.id)
              .sort(([a], [b]) => a - b).slice(-unread);
            // A failed delivery holds the checkpoint, but not the local inbox.
            let deliveryBlocked = false;
            for (const [cmid, message] of incoming) {
              const notice: CommunityNotice = { key: key + ':' + cmid, groupId: account.id, peerId, messageId: cmid,
                date: Number(message.date) || 0, unread, seen: false,
                text: previewEnabled && typeof message.text === 'string' ? message.text.slice(0, 3000) : '',
                details: previewEnabled ? detailsFor(message, peerId, [history, response]) : undefined };
              const existing = state.notices.find(n => n.key === notice.key);
              if (existing) Object.assign(existing, notice, { seen: existing.seen });
              else state.notices.unshift(notice);
              if (cmid <= previous || deliveryBlocked) continue;
              // First poll shows existing unread conversations locally. Telegram
              // starts only with messages newer than the explicit connection time.
              if (raw.community_inbox_enabled === true && raw.community_inbox_telegram === true && notice.date >= account.since) {
                const latest = await this.deps.read(['community_inbox_enabled', 'community_inbox_telegram', 'community_inbox_preview', 'telegram_notifications_enabled', 'telegram_bot_token', 'telegram_chat_id']);
                if (!await this.current(owner, version) || latest.community_inbox_enabled !== true || latest.community_inbox_telegram !== true) return;
                if (latest.telegram_notifications_enabled !== true || !latest.telegram_bot_token || !latest.telegram_chat_id) {
                  source.status = 'telegram_configuration'; deliveryBlocked = true; continue;
                }
                const preview = latest.community_inbox_preview === true;
                const details = preview ? notice.details : undefined;
                const body = details ? [
                  notice.text, details.photos.length + details.attachments.length ? 'Вложений: ' + (details.photos.length + details.attachments.length) : '',
                  details.forwarded ? 'Переслано: ' + details.forwarded : '',
                  new Date(notice.date * 1000).toLocaleString('ru-RU') + ' · Непрочитанных: ' + notice.unread,
                ].filter(Boolean).join('\n') : 'Непрочитанных сообщений в диалоге: ' + notice.unread;
                const sent = await this.deps.notifier.send({
                  type: 'community.message', title: account.name,
                  body,
                  dedupeKey: `community:${owner}:${notice.key}`,
                  data: { ...details, url: communityDialogUrl(account.id, peerId), communityOwner: owner, communityGroupId: account.id, preview,
                    telegramRecipient: latest.telegram_chat_id, telegramBotId: String(latest.telegram_bot_token).split(':')[0] },
                }).catch(() => ({ success: false as const }));
                if (!sent.success || !['sent', 'queued'].includes(sent.status) && !(sent.status === 'skipped' && sent.reason === 'duplicate')) {
                  source.status = 'telegram_error'; deliveryBlocked = true; continue;
                }
              }
              state.checkpoints[key] = cmid;
            }
          }
        } catch (error) {
          const code = String((error as { code?: string }).code || '');
          source.status = ['5', '7', '15', '27', '100', '203', 'TOKEN_EXPIRED'].includes(code) ? 'access_denied' : 'error';
        }
        state.groups = [...state.groups.filter(g => g.id !== account.id), source];
        state.notices.sort((a, b) => b.date - a.date || b.messageId - a.messageId);
        state.notices = state.notices.slice(0, 300);
        if (await this.current(owner, version)) await this.deps.write({ [COMMUNITY_STATE]: state });
      }
    });
  }
}
