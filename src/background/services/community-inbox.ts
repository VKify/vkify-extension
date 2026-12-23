import { COMMUNITY_ACCOUNTS, COMMUNITY_STATE, COMMUNITY_ALARM, COMMUNITY_KEYS, communityDialogUrl,
  type CommunityGroup, type CommunityInboxView, type CommunityNotice } from '@/shared/community-inbox.js';
import { object } from '@/shared/center-tools.js';
import { fetchVKMethod } from '@/shared/utils/vk-fetch.js';
import type { TelegramNotifier } from '@/shared/telegram-notifications/types.js';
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
        if (state?.notices?.some(n => n.text)) await this.deps.write({ [COMMUNITY_STATE]: { ...state, notices: state.notices.map(n => ({ ...n, text: '' })) } });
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
      .map(n => ({ ...n, text: raw.community_inbox_preview === true ? n.text : '' })) };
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
          const params = { group_id: account.id, filter: 'unread', count: 100, extended: 1 };
          const response = object(account.token
            ? await this.groupApi('messages.getConversations', account.token, params)
            : await this.deps.api('messages.getConversations', params, owner));
          if (!Array.isArray(response.items)) throw fail('INVALID_RESPONSE');
          if (!await this.current(owner, version)) return;
          source.unread = Number(response.unread_count ?? response.count) || 0;
          for (const item of response.items) {
            const conversation = object(object(item).conversation), message = object(object(item).last_message);
            const peerId = Number(object(conversation.peer).id), cmid = Number(message.conversation_message_id ?? message.id);
            if (!Number.isSafeInteger(peerId) || !peerId || !Number.isSafeInteger(cmid) || cmid < 1 || message.out === 1) continue;
            const key = `${account.id}:${peerId}`, previous = state.checkpoints[key] ?? 0;
            if (cmid <= previous) continue;
            const notice: CommunityNotice = { key: `${key}:${cmid}`, groupId: account.id, peerId, messageId: cmid,
              date: Number(message.date) || 0, unread: Number(conversation.unread_count) || 1,
              text: raw.community_inbox_preview === true && typeof message.text === 'string' ? message.text.slice(0, 1000) : '', seen: false };
            const existing = state.notices.find(n => n.key === notice.key);
            if (!existing) state.notices.unshift(notice);
            // First poll shows existing unread conversations locally. Telegram
            // starts only with messages newer than the explicit connection time.
            if (raw.community_inbox_enabled === true && raw.community_inbox_telegram === true && notice.date >= account.since) {
              const latest = await this.deps.read(['community_inbox_enabled', 'community_inbox_telegram', 'community_inbox_preview', 'telegram_notifications_enabled', 'telegram_bot_token', 'telegram_chat_id']);
              if (!await this.current(owner, version) || latest.community_inbox_enabled !== true || latest.community_inbox_telegram !== true) return;
              if (latest.telegram_notifications_enabled !== true || !latest.telegram_bot_token || !latest.telegram_chat_id) {
                source.status = 'telegram_configuration'; continue;
              }
              const preview = latest.community_inbox_preview === true;
              const sent = await this.deps.notifier.send({
                type: 'community.message', title: account.name,
                body: preview && notice.text ? notice.text : `Непрочитанных сообщений в диалоге: ${notice.unread}`,
                dedupeKey: `community:${owner}:${notice.key}`,
                data: { url: communityDialogUrl(account.id, peerId), communityOwner: owner, communityGroupId: account.id, preview,
                  telegramRecipient: latest.telegram_chat_id, telegramBotId: String(latest.telegram_bot_token).split(':')[0] },
              });
              if (!sent.success || !['sent', 'queued'].includes(sent.status) && !(sent.status === 'skipped' && sent.reason === 'duplicate')) {
                source.status = 'telegram_error'; continue;
              }
            }
            state.checkpoints[key] = cmid;
          }
        } catch (error) {
          const code = String((error as { code?: string }).code || '');
          source.status = ['5', '7', '15', '27', '100', '203', 'TOKEN_EXPIRED'].includes(code) ? 'access_denied' : 'error';
        }
        state.groups = [...state.groups.filter(g => g.id !== account.id), source];
        state.notices.sort((a, b) => b.date - a.date);
        state.notices = state.notices.slice(0, 300);
        if (await this.current(owner, version)) await this.deps.write({ [COMMUNITY_STATE]: state });
      }
    });
  }
}
