import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { installStyleRelations } from './style-relations-fixture.js';

test('community album grid uses available width and restores its native cap', async ({ page }) => {
  const css = await readFile('dist/chrome/styles/features.css', 'utf8');
  await page.setViewportSize({ width: 1800, height: 900 });
  // Current community-album structure: a measured cap outside virtual padding.
  await page.setContent('<style>' + css + `
    *{box-sizing:border-box}body{margin:0}
    #layout_wrapper_root{--spa-layout-header-height:48px}
    #page_layout{width:1108px;padding:0 16px;margin:auto}
    .LayoutWrapper__body--fixture{display:flex}
    #layout_sidebar{width:164px;flex-shrink:0}
    #page_body{width:912px;flex-shrink:0}
    section{margin:0 8px;padding:8px 12px}
    .vkui-inline-size{width:var(--vkui_internal--inline-size)}
    .vkui-max-inline-size{max-width:var(--vkui_internal--max-inline-size)}
    .virtual{padding-bottom:2324px}
    .grid{display:flex;flex-wrap:wrap}
    [data-sortable-id]{width:var(--vkui_internal--inline-size);flex-shrink:0}
  </style><div id="layout_wrapper_root"><div id="page_layout">
    <div class="LayoutWrapper__body--fixture"><aside id="layout_sidebar"></aside>
    <main id="page_body"><div id="spa_layout_content"><section>
      <div id="measured" class="vkui-inline-size vkui-max-inline-size"
        style="--vkui_internal--inline-size:100%;--vkui_internal--max-inline-size:871px">
        <div class="virtual"><div class="grid">
          <div data-sortable-id="-123_1" style="--vkui_internal--inline-size:287.667px">
            <a href="/photo-123_1"><img alt="" height="215.75"></a>
          </div>
        </div></div>
      </div>
      <div id="unrelated" class="vkui-max-inline-size" style="--vkui_internal--max-inline-size:500px">Other content</div>
    </section></div></main></div>
  </div></div>`);
  await installStyleRelations(page);
  const measured = page.locator('#measured');
  const available = () => measured.evaluate(el => el.parentElement!.clientWidth
    - parseFloat(getComputedStyle(el.parentElement!).paddingLeft)
    - parseFloat(getComputedStyle(el.parentElement!).paddingRight));
  const width = () => measured.evaluate(el => el.getBoundingClientRect().width);
  expect(await width()).toBe(871);

  for (const flags of [['edge_sidebar'], ['content_width'], ['edge_sidebar', 'content_width']]) {
    await page.evaluate(flags => {
      for (const flag of ['edge_sidebar', 'content_width']) document.documentElement.toggleAttribute('data-vkify-' + flag, flags.includes(flag));
    }, flags);
    for (const viewport of [1800, 1000, 750]) {
      await page.setViewportSize({ width: viewport, height: 900 });
      await page.evaluate(() => document.documentElement.style.setProperty('--vkify-cw', 'min(1500px, 100vw)'));
      await expect(page.locator('section')).toHaveAttribute('data-vkify-photo-section', '');
      await expect.poll(async () => Math.abs(await width() - await available())).toBeLessThan(1);
      expect(await page.locator('#unrelated').evaluate(el => getComputedStyle(el).maxWidth)).toBe('500px');
      expect(await page.locator('.virtual').evaluate(el => getComputedStyle(el).paddingBottom)).toBe('2324px');
      expect(await page.locator('[data-sortable-id]').getAttribute('style')).toBe('--vkui_internal--inline-size:287.667px');
    }
  }
  // Native rerenders may write their old measurement again.
  await measured.evaluate(el => (el as HTMLElement).style.setProperty('--vkui_internal--max-inline-size', '700px'));
  await expect.poll(async () => Math.abs(await width() - await available())).toBeLessThan(1);
  await page.locator('.grid').evaluate(el => el.insertAdjacentHTML('beforeend',
    '<div data-sortable-id="-123_2"><a href="/photo-123_2">Loaded photo</a></div>'));
  await expect(page.locator('section')).toHaveAttribute('data-vkify-photo-section', '');
  await page.evaluate(() => {
    document.documentElement.removeAttribute('data-vkify-content_width');
    document.documentElement.removeAttribute('data-vkify-edge_sidebar');
  });
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect(page.locator('section')).not.toHaveAttribute('data-vkify-photo-section', '');
  expect(await width()).toBe(700);
});
