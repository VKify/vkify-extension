import { test, expect, chromium, firefox, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { installStyleRelations } from './style-relations-fixture.js';

// Current community album/all-photos DOM: pixel-sized cards, zero-height row
// breaks, virtual padding, and (on all-photos) two nested centered width caps.
const rows = [[287.667, 287.667, 287.667], [171.8, 229.067, 229.067, 229.067], [287.667]];
const heights = [215.75, 171.8, 215.75];
function photos(): string {
  let order = 0;
  return rows.map((row, r) => '<div aria-hidden="true" class="row-break" data-sortable-order="' + (order - .5) + '"></div>' +
    row.map((width, i) => {
      const id = ++order;
      return `<div class="vkui-inline-size photo" data-sortable-id="-123_${id}" data-row="${r}"
        style="--vkui_internal--inline-size:${width}px;margin-inline-end:${i === row.length - 1 ? 0 : 4}px;margin-bottom:4px">
        <a href="/photo-123_${id}"><div style="width:100%;height:${heights[r]}px">
          <img alt="" width="100%" height="${heights[r]}"
            src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3Crect width='400' height='300' fill='%23${['5486a1','9e6273','607e55'][r]}'/%3E%3Ccircle cx='200' cy='150' r='90' fill='%23ccddee'/%3E%3C/svg%3E">
        </div></a></div>`;
    }).join('')).join('');
}

async function assertRows(page: Page): Promise<void> {
  const bounds = await page.evaluate(() => {
    const b = (el: Element) => el.getBoundingClientRect().toJSON();
    return { area: b(document.querySelector('#photo-area')!), grid: b(document.querySelector('.grid')!),
      rows: [0, 1, 2].map(r => [...document.querySelectorAll('[data-row="' + r + '"]')].map(b)),
      styles: [...document.querySelectorAll('.photo img')].map(el => getComputedStyle(el).objectFit) };
  });
  expect(bounds.grid.width).toBeCloseTo(bounds.area.width, 0);
  for (let r = 0; r < bounds.rows.length; r++) {
    const row = bounds.rows[r];
    expect(row[0].left).toBeCloseTo(bounds.grid.left, 0);
    expect(row.at(-1)!.right).toBeCloseTo(bounds.grid.right, 0);
    for (let i = 0; i < row.length; i++) {
      expect(row[i].height).toBeCloseTo(heights[r], 1);
      expect(row[i].top).toBeCloseTo(row[0].top, 1);
      expect(row[i].width).toBeGreaterThan(30);
      if (i) expect(row[i].left - row[i - 1].right).toBeCloseTo(4, 1);
    }
    if (r) expect(row[0].top - bounds.rows[r - 1][0].bottom).toBeCloseTo(4, 1);
  }
  expect(bounds.rows[1][0].width / bounds.rows[1][1].width).toBeCloseTo(.75, 2);
  expect(bounds.styles.every(value => value === 'cover')).toBe(true);
}

// CI installs Chromium; opt in after `playwright install firefox` for Gecko.
const engines = process.env.PW_PHOTO_FIREFOX ? [chromium, firefox] : [chromium];
for (const engine of engines) for (const nested of [false, true]) {
  test(engine.name() + ': photo rows fill ' + (nested ? 'all-photos' : 'album') + ' at every content width', async ({}, info) => {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
      const css = await readFile('dist/' + (engine === firefox ? 'firefox' : 'chrome') + '/styles/features.css', 'utf8');
      await page.setContent(`<style>${css}
        *{box-sizing:border-box}body{margin:0;background:#141414;color:#ddd;font:14px Arial}
        #layout_wrapper_root{--spa-layout-header-height:48px}
        #page_layout{width:1108px;padding:0 16px;margin:auto}
        .LayoutWrapper__body--fixture{display:flex}
        #layout_sidebar{width:164px;flex-shrink:0}
        #page_body{width:912px;flex-shrink:0}
        section{margin:16px 8px;padding:20px 12px;background:#222;border-radius:12px}
        #photo-area{width:100%}
        .vkui-inline-size{width:var(--vkui_internal--inline-size)}
        .vkui-max-inline-size{max-width:var(--vkui_internal--max-inline-size)}
        .centered{margin-inline:auto}
        .virtual{padding-top:0px;padding-bottom:2324px}
        .grid{display:flex;flex-wrap:wrap}
        .row-break{flex-basis:100%;height:0}
        .photo{flex-shrink:0;position:relative}
        .photo a{display:block;color:inherit}
        .photo img{display:block;width:100%;object-fit:cover;border-radius:4px}
      </style><div id="layout_wrapper_root"><div id="page_layout"><div class="LayoutWrapper__body--fixture">
        <aside id="layout_sidebar"></aside><main id="page_body"><div id="spa_layout_content">
        <section><div id="photo-area">${nested ? '<div class="vkui-max-inline-size centered" style="--vkui_internal--max-inline-size:871px">' : ''}
          <h2>Wallpapers · Photos</h2><div class="vkui-inline-size vkui-max-inline-size"
            style="--vkui_internal--inline-size:100%;--vkui_internal--max-inline-size:871px">
            <div class="virtual"><div class="grid">${photos()}</div></div>
          </div>${nested ? '</div>' : ''}</div>
        </section><div id="other" class="vkui-max-inline-size" style="--vkui_internal--max-inline-size:500px">Other content</div>
        </div></main></div></div></div>`);
      await installStyleRelations(page);
      expect(await page.locator('.grid').evaluate(el => el.getBoundingClientRect().width)).toBe(871);
      for (const flags of [['edge_sidebar'], ['content_width'], ['edge_sidebar', 'content_width']]) {
        await page.evaluate(flags => {
          for (const flag of ['edge_sidebar', 'content_width']) document.documentElement.toggleAttribute('data-vkify-' + flag, flags.includes(flag));
          document.documentElement.style.setProperty('--vkify-cw', 'min(1500px,100vw)');
        }, flags);
        await expect(page.locator('section')).toHaveAttribute('data-vkify-photo-section', '');
        for (const width of [1800, 1200, 900, 700]) {
          await page.setViewportSize({ width, height: 1100 });
          await assertRows(page);
        }
      }
      // Virtualization swaps rows and changes padding while retaining scroll offsets.
      await page.locator('.virtual').evaluate(el => (el as HTMLElement).style.paddingTop = '1200px');
      await page.evaluate(() => window.scrollTo(0, 1200));
      const before = await page.evaluate(() => window.scrollY);
      await page.locator('.grid').evaluate((el, html) => { el.innerHTML = html; }, photos());
      await assertRows(page);
      expect(await page.evaluate(() => window.scrollY)).toBe(before);
      expect(await page.locator('.virtual').evaluate(el => getComputedStyle(el).paddingBottom)).toBe('2324px');
      expect(await page.locator('#other').evaluate(el => getComputedStyle(el).maxWidth)).toBe('500px');
      await page.setViewportSize({ width: 1800, height: 1100 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('.virtual').evaluate(el => (el as HTMLElement).style.paddingTop = '0px');
      await page.screenshot({ path: info.outputPath('responsive-photos.png') });
      await writeFile(info.outputPath('fixture.html'), await page.content());
      await page.evaluate(() => {
        document.documentElement.removeAttribute('data-vkify-content_width');
        document.documentElement.removeAttribute('data-vkify-edge_sidebar');
      });
      await expect(page.locator('section')).not.toHaveAttribute('data-vkify-photo-section', '');
      expect(await page.locator('.grid').evaluate(el => el.getBoundingClientRect().width)).toBe(871);
      expect(await page.locator('.photo').first().evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(287.667, 1);
    } finally { await browser.close(); }
  });
}
