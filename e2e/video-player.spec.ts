import { test, expect, chromium } from '@playwright/test';
import { resolve, extname } from 'node:path';
import { readFile } from 'node:fs/promises';
import { build } from './esbuild-fixture.js';
import { VIDEO_MENU_IDS } from '../src/shared/constants/video-menu-items.js';

function tone(): Buffer {
  const wav = Buffer.alloc(44 + 8000 * 30 * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

// Real Chromium media and Shadow DOM; all requests are intercepted by fixtures.
// No live VK account, ad delivery, or installed browser profile is involved.
for (const target of ['chrome', 'firefox'] as const) {
  test(`video controls and compiled ${target} blocker preserve main playback`, async () => {
    const hotkeys = await build({ bundle: true, write: false, format: 'iife', tsconfig: 'tsconfig.app.json',
      stdin: { resolveDir: process.cwd(), contents: `
        import { createVideoHotkeysFeature } from './src/content/features/center/video/hotkeys';
        createVideoHotkeysFeature({ getSetting: async () => undefined, onStorageChange: () => () => {} })
          .enable().then(() => document.querySelector('#status').dataset.ready = 'true');
      ` },
    });
    const blocker = await readFile(resolve('dist', target, 'injected/tracker-blocker.js'), 'utf8');
    const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH || undefined,
      args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await browser.newPage();
      let campaignRequests = 0;
      await page.route('https://ad.mail.ru/**', async route => {
        campaignRequests++;
        await route.fulfill({ contentType: 'application/json', body: '{}' });
      });
      await page.route(/^https:\/\/(?:media\.fixture|r\.mradx\.net)\//, route => {
        const wav = tone();
        const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
        const start = range ? Number(range[1]) : 0;
        const end = range?.[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
        return route.fulfill({ status: range ? 206 : 200, contentType: 'audio/wav', body: wav.subarray(start, end + 1),
          headers: { 'Accept-Ranges': 'bytes', ...(range ? { 'Content-Range': `bytes ${start}-${end}/${wav.length}` } : {}) } });
      });
      await page.route('https://vkvideo.ru/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/hotkeys.js' || path === '/blocker.js') {
          await route.fulfill({ contentType: 'text/javascript', body: path === '/hotkeys.js' ? hotkeys.outputFiles[0].text : blocker });
          return;
        }
        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
          <meta charset="utf-8">
          <style>#host{display:block;width:600px;height:350px}</style>
          <div id="host" class="shadow-root-container"></div><input id="search"><button id="campaign">Campaign</button>
          <button id="disable">Disable ads</button><button id="media-ad">Media ad</button>
          <button id="loaded-ad">Loaded ad</button><button id="enable">Enable ads</button><output id="status"></output>
          <script>
            const root = document.querySelector('#host').attachShadow({mode:'open'});
            root.innerHTML = '<div role="region" aria-label="Видеоплеер" style="width:600px;height:350px">' +
              '<div data-testid="video-container"><video class="player-media" muted></video></div>' +
              '<button data-testid="play-btn">Play</button><button data-testid="btn-next">Next</button>' +
              '<button data-testid="btn-prev">Prev</button><button data-testid="fullscreen-btn">Fullscreen</button></div>';
            const media = root.querySelector('video');
            media.src = 'https://media.fixture/main.wav';
            root.querySelector('[data-testid="play-btn"]').onclick = () => media.paused ? media.play() : media.pause();
            root.querySelector('[data-testid="btn-next"]').onclick = () => document.querySelector('#status').dataset.next = 'true';
            window.addEventListener('vkify-script-ready', () => {
              window.dispatchEvent(new CustomEvent('vkify-update-settings', {detail:{block_recommendations_video:true,block_music_ads:true}}));
            });
            document.querySelector('#disable').onclick = () => window.dispatchEvent(new CustomEvent('vkify-update-settings', {detail:{block_recommendations_video:false}}));
            document.querySelector('#enable').onclick = () => window.dispatchEvent(new CustomEvent('vkify-update-settings', {detail:{block_recommendations_video:true}}));
            document.querySelector('#loaded-ad').onclick = () => {
              const container = document.createElement('div');
              container.dataset.testid = 'ad-container';
              const ad = document.createElement('video'); ad.muted = true;
              ad.addEventListener('playing', () => document.querySelector('#status').dataset.loadedAd = 'true');
              ad.addEventListener('ended', () => document.querySelector('#status').dataset.adEnded = 'true');
              container.append(ad); root.append(container);
              ad.src = 'https://r.mradx.net/vrs/ad.wav'; ad.play();
            };
            document.querySelector('#media-ad').onclick = () => {
              const ad = document.createElement('video');
              ad.addEventListener('error', () => document.querySelector('#status').dataset.mediaError = 'true');
              ad.src = 'https://r.mradx.net/vrs/ad.mp4';
              root.append(ad); ad.load();
            };
            document.querySelector('#campaign').onclick = async () => {
              const response = await fetch('https://ad.mail.ru/vp/123/');
              document.querySelector('#status').dataset.campaign = String(response.status);
              if (response.status === 204) media.play();
            };
            setInterval(() => {
              const s = document.querySelector('#status');
              s.dataset.time = String(Math.floor(media.currentTime));
              s.dataset.rate = String(media.playbackRate); s.dataset.paused = String(media.paused);
            }, 50);
          </script><script src="/blocker.js"></script><script src="/hotkeys.js"></script>` });
      });
      await page.goto('https://vkvideo.ru/video-1_1');
      const status = page.locator('#status');
      await expect(status).toHaveAttribute('data-ready', 'true');
      await expect(page.locator('video.player-media')).toHaveJSProperty('readyState', 4);
      await page.keyboard.press('Control+Alt+ArrowRight');
      await expect(status).toHaveAttribute('data-time', '10');
      await page.keyboard.press('Control+Alt+Equal');
      await expect(status).toHaveAttribute('data-rate', '1.25');
      await page.keyboard.press('Control+Alt+Shift+ArrowRight');
      await expect(status).toHaveAttribute('data-next', 'true');
      await page.locator('#search').focus();
      await page.keyboard.press('Control+Alt+ArrowRight');
      await expect(status).toHaveAttribute('data-time', '10');
      await page.locator('#media-ad').click();
      await expect(status).toHaveAttribute('data-media-error', 'true');
      await page.locator('#campaign').click();
      await expect(status).toHaveAttribute('data-campaign', '204');
      await expect(status).toHaveAttribute('data-paused', 'false');
      expect(campaignRequests).toBe(0);
      await page.locator('#disable').click();
      await page.locator('#campaign').click();
      await expect(status).toHaveAttribute('data-campaign', '200');
      expect(campaignRequests).toBe(1);
      await page.locator('#loaded-ad').click();
      await expect(status).toHaveAttribute('data-loaded-ad', 'true');
      await page.locator('#enable').click();
      await expect(status).toHaveAttribute('data-ad-ended', 'true');
      await expect(status).toHaveAttribute('data-paused', 'false');
    } finally { await browser.close(); }
  });

  test(`video shortcuts are editable in Center → Video in the ${target} UI`, async ({}, info) => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH || undefined });
    try {
      const page = await browser.newPage({ viewport: { width: 680, height: 900 } });
      await page.route('http://vkify.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        try {
          const body = await readFile(resolve('dist', target, path === '/' ? 'index.html' : path.slice(1)));
          const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
          await route.fulfill({ body, contentType: types[extname(path)] ?? (path === '/' ? 'text/html' : 'application/octet-stream') });
        } catch { await route.fulfill({ status: 404, body: '' }); }
      });
      await page.addInitScript(() => {
        const event = { addListener() {}, removeListener() {} };
        const data: Record<string, unknown> = { language: 'en', onboarding_done: true, first_run: false, video_player_hotkeys: true,
          ...JSON.parse(localStorage.getItem('fixture-settings') ?? '{}') };
        (window as any).chrome = {
          storage: { local: { get: async () => ({ ...data }), set: async (values: object) => {
            Object.assign(data, values); localStorage.setItem('fixture-settings', JSON.stringify(data));
          }, remove: async () => {} }, sync: { set: async () => {} }, onChanged: event },
          permissions: { contains: async () => true, onAdded: event, onRemoved: event },
          runtime: { id: 'fixture', onMessage: event, getURL: (path: string) => 'http://vkify.test/' + path.replace(/^\//, ''), getManifest: () => ({ version: '2.0.0' }),
            sendMessage: async (m: any) => m.type === 'PING' ? { pong: true, hasVKHostPermission: true } : m.type === 'GET_VK_TOKEN' ? { status: 'missing' } : { success: true, count: 1 } },
        };
      });
      await page.goto('http://vkify.test/?embed=1');
      await expect(page.locator('#root.ready')).toBeVisible();
      await page.getByRole('button', { name: 'Center', exact: true }).click();
      await page.getByRole('button', { name: /^Video Tools/ }).click();
      await page.getByRole('button', { name: /Video keyboard shortcuts/ }).click();
      await expect(page.getByRole('heading', { name: 'Video keyboard shortcuts', exact: true })).toBeVisible();
      const changes = page.getByRole('button', { name: 'Change', exact: true });
      await expect(changes).toHaveCount(12);
      await changes.first().click();
      await page.keyboard.press('Control+Alt+KeyP');
      await expect(page.getByRole('button', { name: 'Change', exact: true })).toHaveCount(12);
      await page.screenshot({ path: info.outputPath('video-hotkeys.png'), fullPage: true });
      await page.getByRole('button', { name: 'Hide', exact: true }).click();
      await page.getByRole('button', { name: /^Video\b/ }).click();
      await expect(page.getByRole('heading', { name: 'VK Video sidebar' })).toHaveCount(0);
      const rows = page.locator('[data-vkify-anchor^="hide_video_"], [data-vkify-anchor="collapse_video_playlist"]');
      await expect(rows).toHaveCount(6);
      const icons = await rows.locator('.dashboard-icon svg').evaluateAll(nodes => nodes.map(node => node.innerHTML));
      expect(new Set(icons).size).toBe(5);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.getByRole('button', { name: /^Menu\b/ }).click();
      await page.getByRole('button', { name: /^VK.RU/ }).click();
      await expect(page.locator('[data-vkify-anchor="hide_menu_settings"]')).toBeVisible();
      const section = page.locator('.menu-items-group');
      const resetOrder = section.getByRole('button', { name: 'Reset order', exact: true });
      expect(await resetOrder.evaluate(element => element.closest('.dashboard-panel__header') !== null)).toBe(true);
      await expect(page.getByText('What to show', { exact: true })).toHaveCount(0);
      await expect(page.locator('[data-vkify-anchor="menu_item_l_pr"]')).toHaveCSS('padding-top', '8px');
      await expect(page.locator('[data-vkify-anchor="menu_item_l_pr"]')).toHaveCSS('padding-bottom', '8px');
      await expect(page.locator('[data-vkify-anchor="menu_item_l_pr"]')).toHaveCSS('min-height', '52px');
      await page.screenshot({ path: info.outputPath('vk-menu-compact.png'), fullPage: true });
      for (const viewport of [440, 360]) {
        await page.setViewportSize({ width: viewport, height: 900 });
        const dimensions = await section.locator('.dashboard-panel__header').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
        expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
        const profile = page.locator('[data-vkify-anchor="menu_item_l_pr"]');
        await expect(profile.getByRole('switch')).toBeVisible();
        await page.screenshot({ path: info.outputPath(`vk-menu-${viewport}.png`), fullPage: true });
      }
      await page.setViewportSize({ width: 680, height: 900 });
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.getByRole('button', { name: /^VKVIDEO/ }).click();
      const menuRows = page.locator('[data-vkify-anchor^="video_menu_item_"]');
      await expect(menuRows).toHaveCount(VIDEO_MENU_IDS.length);
      const menuIcons = await menuRows.locator('.dashboard-icon').evaluateAll(nodes => nodes.map(node => node.innerHTML));
      expect(new Set(menuIcons).size).toBe(26);
      for (const row of await menuRows.all()) {
        const toggle = row.getByRole('switch');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-checked', 'false');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-checked', 'true');
      }
      await expect(page.getByRole('button', { name: 'Move up: Home', exact: true })).toBeDisabled();
      const moveHome = page.getByRole('button', { name: 'Move down: Home', exact: true });
      const nextItem = 'video_menu_item_' + VIDEO_MENU_IDS[1];
      await moveHome.click();
      await expect(menuRows.first()).toHaveAttribute('data-vkify-anchor', nextItem);
      await expect(menuRows.nth(1)).toHaveAttribute('data-vkify-anchor', 'video_menu_item_main_menu_trends');
      const clips = page.getByRole('switch', { name: 'Clips', exact: true });
      await clips.click();
      await expect(clips).toHaveAttribute('aria-checked', 'false');
      await expect(page.locator('[data-vkify-anchor="hidden_video_menu_items"] svg')).not.toHaveCount(0);
      await page.reload();
      await expect(page.locator('#root.ready')).toBeVisible();
      await page.getByRole('button', { name: 'Hide', exact: true }).click();
      await page.getByRole('button', { name: /^Menu\b/ }).click();
      await page.getByRole('button', { name: /^VKVIDEO/ }).click();
      await expect(page.getByRole('switch', { name: 'Clips', exact: true })).toHaveAttribute('aria-checked', 'false');
      await expect(menuRows.first()).toHaveAttribute('data-vkify-anchor', nextItem);
      await expect(menuRows.nth(1)).toHaveAttribute('data-vkify-anchor', 'video_menu_item_main_menu_trends');
      await page.getByRole('button', { name: 'Reset order', exact: true }).click();
      await expect(page.locator('[data-vkify-anchor^="video_menu_item_"]').first()).toHaveAttribute('data-vkify-anchor', 'video_menu_item_main_menu_trends');
      await page.screenshot({ path: info.outputPath('video-hiding-settings.png'), fullPage: true });
      await page.getByRole('button', { name: 'Show all items', exact: true }).click();
      await expect(page.getByRole('switch', { name: 'Clips', exact: true })).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('button', { name: 'Show all items', exact: true })).toHaveCount(0);
    } finally { await browser.close(); }
  });
}
