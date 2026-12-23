import { afterEach, expect, it, vi } from 'vitest';
import { parseSidebarCommunities } from './community-inbox.js';
import { serializeSettings } from './settings-export.js';
afterEach(() => vi.unstubAllGlobals());

it('accepts more than five shortcuts and rejects duplicate IDs and unsafe image schemes', () => {
  const groups = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: 'Group ' + i }));
  expect(parseSidebarCommunities(JSON.stringify({ ownerId: '1', groups }))?.groups).toHaveLength(10);
  expect(parseSidebarCommunities(JSON.stringify({ ownerId: '1', groups: [groups[0], groups[0]] }))).toBeNull();
  expect(parseSidebarCommunities(JSON.stringify({ ownerId: '1', groups: [{ id: 1, name: 'One', photo: 'javascript:alert(1)' }] }))).toBeNull();
});

it('excludes community credentials and inbox previews from settings exports', () => {
  vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: 'test' }) } });
  const result = JSON.parse(serializeSettings({ community_inbox_accounts: { token: 'fixture' }, community_inbox_state: { notices: ['private'] }, community_inbox_enabled: true })).settings;
  expect(result).not.toHaveProperty('community_inbox_accounts');
  expect(result).not.toHaveProperty('community_inbox_state');
});
