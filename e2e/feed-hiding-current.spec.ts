import { test, expect, chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { installStyleRelations } from './style-relations-fixture.js';

test('feed hides both composer spacers and the column with hashed classes', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const css = (await Promise.all(['hide-post-box', 'hide-right-column'].map(name =>
      readFile('src/content/features/hiding/feed/' + name + '.css', 'utf8')))).join('\n');
    await page.setContent(`<style>${css}</style><div id="spa_layout_content">
      <h1 id="feed-page-title">Лента</h1><div style="display:flex">
      <div id="right" class="vkit-IgjTHc"><div><section role="navigation">
      <a id="photos">Фото</a><a id="friends">Друзья</a><a id="search">Поиск</a><a id="likes">Реакции</a>
      </section><section>Другой блок колонки</section></div></div>
      <div role="main"><div><section id="create"><div role="group"><button aria-expanded="false">
      <svg class="vkuiIcon--add_20"></svg>Создать</button></div></section>
      <div id="empty"></div><div id="gap" style="height:16px"></div>
      <article>Пост и комментарии</article><div id="tail" style="height:16px"></div>
      </div></div></div></div>`);
    await installStyleRelations(page);
    await page.locator('html').evaluate(el => {
      el.setAttribute('data-vkify-hide_post_box', '');
      el.setAttribute('data-vkify-hide_feed_right_column', '');
    });
    for (const id of ['create', 'empty', 'gap', 'right']) await expect(page.locator('#' + id)).toBeHidden();
    await expect(page.locator('article')).toBeVisible();
    await expect(page.locator('#tail')).toBeVisible();
    await page.locator('#gap').evaluate(el => el.textContent = 'New content');
    await expect(page.locator('#gap')).toBeVisible();
    await page.locator('html').evaluate(el => {
      el.removeAttribute('data-vkify-hide_post_box');
      el.removeAttribute('data-vkify-hide_feed_right_column');
    });
    await expect(page.locator('#create')).toBeVisible();
    await expect(page.locator('#right')).toBeVisible();
  } finally { await browser.close(); }
});
