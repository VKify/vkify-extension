import { formatTelegramMessage, formatTelegramRichMessage } from '@/shared/telegram-notifications/format.js';
import { describe, expect, it, vi } from 'vitest';
import { CommunityInbox, type CommunityInboxDependencies } from './community-inbox.js';
import type { TelegramNotifier } from '@/shared/telegram-notifications/types.js';
import { COMMUNITY_ACCOUNTS, COMMUNITY_STATE } from '@/shared/community-inbox.js';

function fixture() {
  const storage: Record<string, unknown> = {
    vk_user_id: '1', community_inbox_enabled: true, community_inbox_telegram: true, community_inbox_preview: false,
    telegram_notifications_enabled: true, telegram_bot_token: '123:fixture', telegram_chat_id: '42',
  };
  let message = { id: 5, conversation_message_id: 5, date: 900, text: 'Private text', out: 0 };
  const api = vi.fn<CommunityInboxDependencies['api']>(async (method: string) => {
    if (method === 'groups.getById') return [{ id: 10, name: 'Team', is_admin: 1 }];
    return { count: 1, items: [{ conversation: { peer: { id: 7 }, unread_count: 3 }, last_message: message }] };
  });
  const send = vi.fn<TelegramNotifier['send']>(async () => ({ success: true as const, status: 'sent' as const }));
  const read = async (keys: string[]) => Object.fromEntries(keys.map(key => [key, storage[key]]));
  const deps = { read, write: async (data: Record<string, unknown>) => { Object.assign(storage, structuredClone(data)); },
    api, notifier: { send, isConfigured: () => true }, now: () => 1000_000, pause: async () => {} };
  return { storage, api, send, deps, service: new CommunityInbox(deps), setMessage: (next: typeof message) => { message = next; } };
}
describe('community inbox', () => {
  it('shows old unread conversations locally, forwards only new summaries and deduplicates', async () => {
    const f = fixture();
    await f.service.connect(10, '', '1');
    await f.service.check();
    expect(f.send).not.toHaveBeenCalled();
    expect((await f.service.view()).notices[0]).toMatchObject({ text: '', unread: 3 });
    expect(JSON.stringify(f.storage[COMMUNITY_STATE])).not.toContain('Private text');
    f.setMessage({ id: 6, conversation_message_id: 6, date: 1002, text: 'New text', out: 0 });
    await f.service.check(); await f.service.check();
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send.mock.calls[0][0]).toMatchObject({ type: 'community.message', data: { communityOwner: '1', communityGroupId: 10, preview: false } });
    expect(JSON.stringify(f.send.mock.calls)).not.toContain('New text');
    expect(f.api.mock.calls.every(([method]) => method !== 'messages.markAsRead')).toBe(true);
    await f.service.seen('1');
    expect((await f.service.view()).notices.every(n => n.seen)).toBe(true);
  });
  it('keeps inbox usable without Telegram and isolates account switches', async () => {
    const f = fixture();
    f.storage.community_inbox_telegram = false;
    await f.service.connect(10, '', '1');
    await f.service.check();
    expect((await f.service.view()).notices).toHaveLength(1);
    expect(f.send).not.toHaveBeenCalled();
    f.storage.vk_user_id = '2';
    expect(await f.service.view()).toEqual({ ownerId: '2', groups: [], notices: [] });
    await expect(f.service.disconnect(10, '1')).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
  });
  it('discards an in-flight response after the account changes', async () => {
    const f = fixture();
    await f.service.connect(10, '', '1');
    const saved = structuredClone(f.storage[COMMUNITY_STATE]);
    f.api.mockImplementationOnce(async () => {
      f.storage.vk_user_id = '2';
      return { items: [{ conversation: { peer: { id: 7 } }, last_message: { conversation_message_id: 8, date: 1002, text: 'Secret' } }] };
    });
    await f.service.check();
    expect(f.send).not.toHaveBeenCalled();
    expect(f.storage[COMMUNITY_STATE]).toEqual(saved);
  });
  it('checks community-token identity and never exposes a saved key in a view', async () => {
    const f = fixture();
    const token = 'fixture_community_key_0123456789';
    const groupApi = vi.fn(async (method: string) => method === 'groups.getById'
      ? { groups: [{ id: 10, name: 'Team' }] } : { items: [], count: 0 });
    const service = new CommunityInbox({ ...f.deps, groupApi });
    await service.connect(10, token, '1');
    expect(groupApi.mock.calls[0]).toEqual(['groups.getById', token, { fields: 'photo_50,screen_name' }]);
    expect(JSON.stringify(await service.view())).not.toContain(token);
    await expect(service.connect(20, token, '1')).rejects.toMatchObject({ code: 'INVALID_GROUP' });
    await service.disconnect(10, '1');
    expect(JSON.stringify(f.storage[COMMUNITY_ACCOUNTS])).not.toContain(token);
  });
  it('retries failed Telegram delivery without duplicating local summaries', async () => {
    const f = fixture();
    await f.service.connect(10, '', '1');
    f.setMessage({ id: 9, conversation_message_id: 9, date: 1002, text: 'New', out: 0 });
    f.send.mockResolvedValueOnce({ success: false, status: 'error' } as never);
    await f.service.check();
    await f.service.check();
    expect(f.send).toHaveBeenCalledTimes(2);
    expect((await f.service.view()).notices).toHaveLength(1);
  });
});

it('hydrates old cards without forwarding them and delivers new incoming messages in order', async () => {
  const f = fixture();
  await f.service.connect(10, '', '1');
  await f.service.check();
  f.storage.community_inbox_preview = true;
  const avatar = 'https://sun9.userapi.com/user.jpg';
  const messages = [4, 5, 6, 7, 8].map(id => ({
    conversation_message_id: id, date: id + 995, from_id: 7, peer_id: 7, text: 'Text ' + id, out: id === 7 ? 1 : 0,
    attachments: [{ type: 'doc', doc: { title: 'Details.pdf', url: 'https://vk.ru/doc1_2' } }],
  }));
  let end = 2;
  f.api.mockImplementation(async method => method === 'messages.getHistory'
    ? { items: messages.slice(0, end).reverse() }
    : { profiles: [{ id: 7, first_name: 'A&B', photo_100: avatar }],
        items: [{ conversation: { peer: { id: 7 }, unread_count: end }, last_message: messages[end - 1] }] });
  await f.service.check();
  expect((await f.service.view()).notices.map(n => n.text)).toEqual(['Text 5', 'Text 4']);
  expect(f.send).not.toHaveBeenCalled();
  end = 5;
  f.send.mockRejectedValueOnce(new Error('Offline'));
  await f.service.check();
  expect((await f.service.view()).notices.map(n => n.text)).toEqual(['Text 8', 'Text 6', 'Text 5', 'Text 4']);
  expect(f.send).toHaveBeenCalledOnce();
  f.send.mockClear();
  await f.service.check();
  await f.service.check(true);
  expect(f.send.mock.calls.map(([n]) => n.body.split('\n')[0])).toEqual(['Text 6', 'Text 8']);
  const payload = f.send.mock.calls[0][0];
  for (const html of [formatTelegramRichMessage(payload).html, formatTelegramMessage(payload)]) {
    for (const part of ['A&amp;B', 'https://vk.ru/id7', avatar, 'Details.pdf', 'Text 6']) expect(html).toContain(part);
  }
  expect((await f.service.view()).notices).toHaveLength(4);
  f.storage.community_inbox_preview = false;
  expect((await f.service.view()).notices.every(n => !n.details && !n.text)).toBe(true);
});
