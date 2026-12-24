import { test, expect, chromium } from '@playwright/test';
import { resolve } from 'node:path';

test('community inbox UI and extra shortcuts preserve account boundaries', async ({}, info) => {
  const extension = resolve('dist/chrome');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1200, height: 900 },
    args: ['--disable-features=DisableLoadExtensionCommandLineSwitch', '--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    await expect.poll(() => worker.evaluate(async () => (await chrome.storage.local.get('schema_version')).schema_version)).toBeTruthy();
    const groups = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: 'Community ' + (i + 1), isAdmin: true }));
    await worker.evaluate(groups => chrome.storage.local.set({
      language: 'en', onboarding_done: true, first_run: false, vk_user_id: '123',
      community_sidebar_groups: JSON.stringify({ ownerId: '123', groups }),
      community_inbox_enabled: false, community_inbox_telegram: false, community_inbox_preview: false,
    }), groups);
    const ui = await context.newPage();
    await ui.addInitScript(groups => {
      const original = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (async (message: any) => {
        if (message.type !== 'COMMUNITY_INBOX') return original(message);
        if (message.action === 'groups') return { success: true, data: { groups, total: groups.length } };
        return { success: true, data: { view: { ownerId: '123', groups: [{ ...groups[0], hasToken: false, status: 'access_denied', unread: 2 }],
          notices: [{ key: '1:7:8', groupId: 1, peerId: 7, messageId: 8, date: 1700000000, unread: 2, text: 'Hello there', details: { senderId: 7, sender: 'Alice Adams', avatar: 'https://sun9.userapi.com/a.jpg', photos: [], attachments: [], forwarded: 0 }, seen: false }] } } };
      }) as typeof chrome.runtime.sendMessage;
    }, groups);
    await ui.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
    await expect(ui.locator('#root.ready')).toBeVisible();
    await ui.getByRole('button', { name: 'Center', exact: true }).click();
    await ui.getByRole('button', { name: /^Communities/ }).click();
    await ui.getByRole('button', { name: /^Community inbox/ }).click();
    await expect(ui.getByText('Message details are hidden', { exact: true })).toBeVisible();
    await ui.getByRole('button', { name: 'Save details and include them in forwarding' }).click();
    await expect(ui.getByText('Hello there')).toBeVisible();
    await expect(ui.getByRole('link', { name: 'Alice Adams' })).toHaveAttribute('href', 'https://vk.ru/id7');
    await expect(ui.locator('.ci-avatar img')).toHaveAttribute('src', 'https://sun9.userapi.com/a.jpg');
    await expect(ui.locator('a[href="https://vk.ru/gim1/convo/7"]')).toBeVisible();
    await expect(ui.getByText('Access denied', { exact: false })).toBeVisible();
    await ui.getByRole('button', { name: 'Load my communities', exact: true }).click();
    await ui.getByRole('button', { name: 'Community', exact: true }).click();
    await ui.getByRole('option', { name: 'Community 1', exact: true }).click();
    await ui.locator('.ci-key summary').click();
    await expect(ui.getByLabel('Community access token (if needed)', { exact: true })).toHaveAttribute('type', 'password');
    await ui.locator('.community-inbox').screenshot({ path: info.outputPath('community-inbox-wide.png') });
    await ui.setViewportSize({ width: 400, height: 850 });
    expect(await ui.locator('.community-inbox').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await ui.locator('.community-inbox').screenshot({ path: info.outputPath('community-inbox-narrow.png') });
    const vk = await context.newPage();
    await vk.route('https://vk.ru/**', route => route.fulfill({ contentType: 'text/html', body: `
      <style>#layout_sidebar{width:164px}ol{list-style:none;padding:0}li>a{display:flex;gap:8px;align-items:center;height:32px}li>a>div{width:20px;height:20px}</style>
      <div id="layout_sidebar"><div class="LeftMenu__root"><nav><ol>
      <li id="l_mgid1"><a href="/club1"><div></div><span>Native community</span></a></li>
      <li id="l_faq"><a href="/support"><div><svg width="20" height="20"></svg></div><span>Help</span><span aria-hidden="true"></span></a></li>
      </ol></nav></div></div><main id="spa_layout_content">Content</main>` }));
    await vk.goto('https://vk.ru/feed');
    await expect(vk.locator('[data-vkify-extra-community]')).toHaveCount(9);
    await expect(vk.locator('#l_mgid1')).toHaveCount(1);
    await expect(vk.locator('#l_mgid10 a')).toHaveAttribute('href', 'https://vk.ru/club10');
    await vk.evaluate(() => {
      (window as any).nav = { go: (href: string) => { document.body.dataset.destination = href; } };
    });
    await vk.locator('#l_mgid10 a').click();
    await expect(vk.locator('body')).toHaveAttribute('data-destination', '/club10');
    expect(vk.url()).toBe('https://vk.ru/feed');
    await worker.evaluate(() => chrome.storage.local.set({ tile_sidebar: true }));
    await expect(vk.locator('#l_mgid10')).toHaveAttribute('data-vkify-menu-item', '');
    await vk.locator('nav>ol').evaluate(el => el.insertAdjacentHTML('beforeend', '<li id="l_mgid2"><a href="/club2">Native second</a></li>'));
    await expect(vk.locator('#l_mgid2')).toHaveCount(1);
    await worker.evaluate(() => chrome.storage.local.set({ vk_user_id: '999' }));
    await expect(vk.locator('[data-vkify-extra-community]')).toHaveCount(0);
    await expect(vk.locator('#l_mgid1')).toBeVisible();
  } finally { await context.close(); }
});
