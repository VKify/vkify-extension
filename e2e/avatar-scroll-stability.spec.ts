import { test, expect } from '@playwright/test';
import { build } from './esbuild-fixture.js';
import { AVATAR_ROUNDING_CSS } from '../src/content/features/appearance/theme/avatar-rounding-styles.js';

test('avatar shapes stay applied through scroll updates, lazy loading and recycled nodes', async ({ page }) => {
  await page.setContent(`<style>
    :root{--vkify-avatar-radius:30% 70% 70% 30% / 30% 30% 70% 70%}
    body{margin:0}.row{height:400px}.avatar{display:block;width:48px;height:48px;border-radius:50%}
    img{display:block;width:100%;height:100%;border-radius:inherit}
  </style><main><div class="row"><a class="avatar"><img id="avatar"></a></div>
  <div class="row"><a class="avatar"><img id="lazy" loading="lazy"></a></div>
  <img id="cover" style="width:80px;height:80px;border-radius:8px">
  <span role="img" style="border-radius:50%;width:18px;height:18px">2</span></main>`);
  await page.addStyleTag({ content: AVATAR_ROUNDING_CSS });
  const bundle = await build({ stdin: { resolveDir: process.cwd(), contents:
    "import {observeAvatarSurfaces} from './src/content/features/appearance/theme/avatar-surfaces.ts'; window.stopAvatars=observeAvatarSurfaces();" },
    bundle: true, write: false, format: 'iife' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect(page.locator('#avatar')).toHaveAttribute('data-vkify-avatar-surface', '');
  const samples = await page.evaluate(async () => {
    const img = document.getElementById('avatar')!;
    const results: boolean[] = [];
    for (let i = 0; i < 12; i++) {
      // Register before the update, just as a renderer can paint before the
      // observer's newly scheduled animation frame.
      const sample = new Promise<void>(resolve => requestAnimationFrame(() => {
        results.push(img.hasAttribute('data-vkify-avatar-surface'));
        resolve();
      }));
      document.querySelector('main')!.style.transform = `translateY(${i % 2}px)`;
      img.parentElement!.classList.toggle('hover', i % 2 === 0);
      window.scrollTo(0, i * 20);
      await sample;
    }
    return results;
  });
  expect(samples).toEqual(Array(12).fill(true));
  await expect(page.locator('#lazy')).toHaveAttribute('data-vkify-avatar-surface', '');
  await expect(page.locator('#cover')).not.toHaveAttribute('data-vkify-avatar-surface');
  await expect(page.locator('[role="img"]')).not.toHaveAttribute('data-vkify-avatar-surface');
  await page.locator('#avatar').evaluate(el => {
    el.setAttribute('src', 'https://example.test/cover?type=audio');
    el.setAttribute('style', 'width:48px;height:48px;border-radius:8px');
  });
  await expect(page.locator('#avatar')).not.toHaveAttribute('data-vkify-avatar-surface');
  await page.evaluate(() => (window as any).stopAvatars());
  await expect(page.locator('[data-vkify-avatar-surface]')).toHaveCount(0);
});
