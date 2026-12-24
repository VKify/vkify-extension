import { test, expect, chromium, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { buildBlockedFeedLog, blockedFeedDescription } from '../src/shared/utils/blocked-feed-log.js';

for(const target of ['chrome','firefox'] as const) test(`${target}: video frame thumbnails are opt-in and persist without enabling downloads`,async({},info)=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.PW_CHROME_PATH});
  try {
    const page=await browser.newPage({viewport:{width:680,height:1000}});await mountDashboard(page,target);
    await page.getByRole('button',{name:'Center',exact:true}).click();
    await page.getByRole('button',{name:/^Video Tools/}).click();
    const toggle=page.getByRole('switch',{name:'Video frames instead of thumbnails',exact:true});
    await expect(toggle).not.toBeChecked();await toggle.click();
    await page.getByRole('dialog', {name:'Reload the VK page?'}).getByRole('button', {name:'Later', exact:true}).click();
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('video_card_frames')).video_card_frames)).toBe(true);
    expect(await page.evaluate(async()=>(await chrome.storage.local.get('video_download')).video_download)).not.toBe(true);
    const positions=page.getByRole('group',{name:'Frame position',exact:true});
    await expect(positions.getByRole('button',{name:'Beginning',exact:true})).toHaveAttribute('aria-pressed','true');
    await positions.getByRole('button',{name:'Middle',exact:true}).click();
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('video_card_frame_position')).video_card_frame_position)).toBe('middle');
    await expect(positions.getByRole('button',{name:'Middle',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.screenshot({path:info.outputPath('video-frame-settings.png')});
    await toggle.click();
    await page.getByRole('dialog', {name:'Reload the VK page?'}).getByRole('button', {name:'Later', exact:true}).click();
    await expect(toggle).not.toBeChecked();await expect(positions).toHaveCount(0);
  } finally {await browser.close();}
});

for(const target of ['chrome','firefox'] as const) test(`${target}: project support links preserve destinations and fit light, dark and narrow layouts`,async({},info)=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.PW_CHROME_PATH});
  try {
    const page=await browser.newPage({viewport:{width:680,height:1000}});
    await mountDashboard(page,target);
    await page.getByRole('button',{name:'More',exact:true}).click();
    await page.evaluate(async()=>chrome.storage.local.set({language:'ru'}));
    const support=page.getByTestId('project-support'),tribute=support.getByRole('link',{name:/^Tribute/}),donut=support.getByRole('link',{name:/^VK Donut/});
    const tributeUrl='https://t.me/tribute/app?startapp=dE4k';
    const donutUrl='https://vk.ru/vkify?analytics_screen=profile&levelId=3650&source=donut_banner&w=donut_payment822543105';
    await expect(tribute).toHaveAttribute('href',tributeUrl);
    await expect(donut).toHaveAttribute('href',donutUrl);
    await expect(tribute).toHaveAttribute('rel','noopener noreferrer');
    await expect(donut.locator('svg')).toHaveCount(2);
    for(const dark of [false,true]) {
      await page.evaluate(async dark=>chrome.storage.local.set({custom_theme:dark?'#1b1b26':'#f5f5fa',custom_accent:'#718bff'}),dark);
      await expect(page.locator('html')).toHaveAttribute('data-theme',dark?'dark':'light');
      for(const width of [680,380]) {
        await page.setViewportSize({width,height:1000});
        await support.scrollIntoViewIfNeeded();
        await page.evaluate(async()=>Promise.all(document.getAnimations().filter(animation=>animation.effect?.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{}))));
        const first=(await tribute.boundingBox())!,second=(await donut.boundingBox())!;
        if(width===680) expect(first.y).toBe(second.y);
        else expect(second.y).toBeGreaterThanOrEqual(first.y+first.height);
        expect(await support.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
        await support.locator('..').screenshot({path:info.outputPath(`support-${width}-${dark?'dark':'light'}.png`)});
      }
    }
    await tribute.focus();await tribute.press('Enter');
    await donut.click();await support.getByRole('link',{name:'CloudTips',exact:true}).click();
    expect(await page.evaluate(()=>(window as any).fixture.opened)).toEqual([tributeUrl,donutUrl,'https://pay.cloudtips.ru/p/b59e1765']);
    await page.evaluate(async()=>chrome.storage.local.set({language:'en'}));
    await expect(page.getByRole('heading',{name:'Support the project',exact:true})).toBeVisible();
    await expect(tribute).toContainText('Via Telegram');
  } finally {await browser.close();}
});

for(const target of ['chrome','firefox'] as const) test(`${target}: API ad journal shows nested post details and explains legacy entries`,async({},info)=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.PW_CHROME_PATH});
  try {
    const page=await browser.newPage({viewport:{width:680,height:1000}});
    await mountDashboard(page,target);
    const snapshot=buildBlockedFeedLog({type:'ads',source_id:0,date:0,ads:[{post:{id:55,owner_id:-42,text:'Новый ролик про обновление игры',
      attachments:[{type:'video',video:{title:'Обзор игры'}}]}}]},'newsfeed.getFeed',{groups:[{id:42,name:'Игровое сообщество'}]});
    await page.evaluate(async({payload,description})=>chrome.storage.local.set({language:'ru',stats_ads_blocked:2,stats_block_log:[
      {kind:'ad',method:'api',domain:'VK API',time:Date.now(),trigger:'ads',detail:description,payload},
      {kind:'ad',method:'api',domain:'VK API',time:Date.now()-1000,trigger:'ads',detail:'ads',payload:'{"type":"ads","source_id":0,"date":0}'},
    ]}),{payload:JSON.stringify(snapshot),description:blockedFeedDescription(snapshot)});
    await page.getByRole('button',{name:'Реклама',exact:true}).click();
    await page.getByRole('button',{name:/^Статистика и журнал/}).click();
    await page.getByRole('button',{name:/Игровое сообщество/}).click();
    const details=page.getByTestId('api-block-details');
    await expect(details.getByText('Обзор игры',{exact:true})).toBeVisible();
    await expect(details.getByText('Автор / сообщество: Игровое сообщество')).toBeVisible();
    await expect(details.getByText('Новый ролик про обновление игры',{exact:true})).toBeVisible();
    await expect(details.getByText('newsfeed.getFeed',{exact:true})).toBeVisible();
    await expect(details.getByRole('link',{name:'Открыть пост'})).toHaveAttribute('href','https://vk.ru/wall-42_55');
    await details.getByText('Технические данные',{exact:true}).click();
    await expect(details.locator('pre')).toContainText('wall-42_55');
    await page.screenshot({path:info.outputPath('api-ad-journal.png'),fullPage:true});
    await page.evaluate(async()=>chrome.storage.local.set({custom_theme:'#1b1b26',custom_accent:'#718bff'}));
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await page.evaluate(async()=>Promise.all(document.getAnimations().filter(animation=>animation.effect?.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{}))));
    await expect(details.getByRole('link',{name:'Открыть пост'})).toBeVisible();
    await page.screenshot({path:info.outputPath('api-ad-journal-dark.png'),fullPage:true});
    const legacy=page.locator('.dashboard-list-item').filter({has:page.getByRole('button',{name:/VK API/})}).last();
    await legacy.getByRole('button').first().click();
    await expect(legacy.getByText(/Запись старого формата/)).toBeVisible();
    await expect(legacy.locator('pre')).toContainText('"source_id": 0');
  } finally {await browser.close();}
});

test('sidebar styles are exclusive, persist and reset without changing other layout controls', async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => { await chrome.storage.local.set({ language: 'ru', minimalistic_sidebar: true, fixed_sidebar: true }); });
    await page.getByRole('button', { name: 'Вид', exact: true }).click();
    await page.getByRole('button', { name: /^Вид меню /  }).click();
    const group = page.getByRole('group', { name: 'Вид меню' });
    await expect(group.getByRole('button', { name: 'Мини', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await group.getByRole('button', { name: 'Плитки', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['tile_sidebar', 'minimalistic_sidebar', 'fixed_sidebar'])))
      .toMatchObject({ tile_sidebar: true, minimalistic_sidebar: false, fixed_sidebar: true });
    await group.getByRole('button', { name: 'У края', exact: true }).click();
    const side=page.getByRole('group',{name:'Сторона меню',exact:true});
    await side.getByRole('button',{name:'Справа',exact:true}).click();
    await expect.poll(()=>page.evaluate(async()=> (await chrome.storage.local.get('sidebar_right')).sidebar_right)).toBe(true);
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['edge_sidebar', 'tile_sidebar', 'minimalistic_sidebar', 'sidebar_right', 'fixed_sidebar'])))
      .toMatchObject({ edge_sidebar: true, tile_sidebar: false, minimalistic_sidebar: false, fixed_sidebar: true });
    // This fixture persists only popup navigation by default. Carry the saved
    // menu preferences into its next mocked storage instance as well.
    await page.evaluate(async () => localStorage.setItem('sidebarPreferences', JSON.stringify({
      ...JSON.parse(localStorage.getItem('sidebarPreferences') ?? '{}'),
      ...await chrome.storage.local.get(['edge_sidebar', 'tile_sidebar', 'minimalistic_sidebar', 'sidebar_right', 'fixed_sidebar', 'language']),
    })));
    await page.reload();
    await page.getByRole('button', { name: 'Вид', exact: true }).click();
    await page.getByRole('button', { name: /^Вид меню /  }).click();
    await expect(group.getByRole('button', { name: 'У края', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(side.getByRole('button',{name:'Справа',exact:true})).toHaveAttribute('aria-pressed','true');
    await group.getByRole('button', { name: 'Мини', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['edge_sidebar', 'tile_sidebar', 'minimalistic_sidebar', 'sidebar_right'])))
      .toMatchObject({ edge_sidebar: false, tile_sidebar: false, minimalistic_sidebar: true });
    await group.getByRole('button', { name: 'Плитки', exact: true }).click();
    await page.getByRole('button', { name: 'Сбросить настройки меню', exact: true }).click();
    await expect(group.getByRole('button', { name: 'Обычное', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(side.getByRole('button',{name:'Слева',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['edge_sidebar', 'tile_sidebar', 'minimalistic_sidebar', 'sidebar_right'])))
      .toMatchObject({ edge_sidebar: false, tile_sidebar: false, minimalistic_sidebar: false });
  } finally { await browser.close(); }
});

test('header modes are exclusive, compact height is independent, and layout reset clears both', async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => { await chrome.storage.local.set({ language: 'ru', static_header: true }); });
    await page.getByRole('button', { name: 'Вид', exact: true }).click();
    await page.getByRole('button', { name: /^Макет / }).click();
    const group = page.getByRole('group', { name: 'Поведение шапки' });
    await expect(page.locator('[data-vkify-anchor="static_header"]')).toBeVisible();
    await expect(group.getByRole('button', { name: 'Статичная', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await group.getByRole('button', { name: 'По прокрутке', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['static_header', 'auto_hide_header'])))
      .toMatchObject({ static_header: false, auto_hide_header: true });
    await page.getByRole('switch', { name: 'Компактная шапка', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['auto_hide_header', 'compact_header'])))
      .toMatchObject({ auto_hide_header: true, compact_header: true });
    await group.getByRole('button', { name: 'Статичная', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => chrome.storage.local.get(['static_header', 'auto_hide_header', 'compact_header'])))
      .toMatchObject({ static_header: true, auto_hide_header: false, compact_header: true });
    await page.getByRole('button', { name: 'Сбросить настройки макета', exact: true }).click();
    await expect(group.getByRole('button', { name: 'Фиксированная', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('switch', { name: 'Компактная шапка', exact: true })).not.toBeChecked();
  } finally { await browser.close(); }
});

test('theme radius defaults to 12px, saves square corners and resets to native rounding', async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => { await chrome.storage.local.set({ language: 'ru' }); });
    await page.getByRole('button', { name: 'Вид', exact: true }).click();
    await page.getByRole('button', { name: /^Тема / }).click();
    const slider = page.locator('#theme_radius');
    await expect(slider).toHaveValue('12');
    await slider.focus();
    await slider.press('Home');
    await expect(slider).toHaveValue('0');
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('theme_radius')).theme_radius)).toBe(0);
    await page.getByRole('button', { name: 'Сбросить тему', exact: true }).click();
    await expect(slider).toHaveValue('12');
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('theme_radius')).theme_radius)).toBe(12);
    await expect(page.getByRole('button', { name: 'Сбросить тему', exact: true })).toHaveCount(0);
  } finally { await browser.close(); }
});

test('music appearance pages preserve output, controls and header resets across layouts', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => { await chrome.storage.local.set({ music_visualizer: true, music_lyrics: true }); });
    await page.getByRole('button', { name: 'Center', exact: true }).click();
    await page.getByRole('button', { name: /^Music\b/ }).click();
    for (const feature of [
      { id: 'music_visualizer', title: /Music visualizer/, reset: 'Reset visualizer settings', enabled: 'Enable visualizer', edit: 'Position on the VK page' },
      { id: 'music_lyrics', title: /Lyrics on background/, reset: 'Reset lyrics settings', enabled: 'Lyrics on background', edit: 'Move on the VK page' },
    ]) {
      await page.getByRole('button', { name: feature.title }).click();
      const section = page.locator('.music-appearance');
      await expect(section.getByText('Demo preview', { exact: true })).toBeVisible();
      await expect(section.getByRole('switch', { name: feature.enabled, exact: true })).toBeChecked();
      await section.getByRole('button', { name: 'Stop', exact: true }).click();
      await expect(section.getByRole('button', { name: 'Animate', exact: true })).toHaveAttribute('aria-pressed', 'false');
      await section.locator('.music-appearance__preset').nth(1).click();
      await expect(section.locator('.music-appearance__preset').nth(1)).toHaveAttribute('aria-pressed', 'true');
      const output = section.getByRole('group', { name: 'Output', exact: true });
      await output.getByRole('button', { name: 'Mini widget', exact: true }).click();
      await expect.poll(() => page.evaluate(async id => JSON.parse((await chrome.storage.local.get(`${id}_settings`))[`${id}_settings`]).output, feature.id)).toBe('widget');
      await expect(section.getByRole('button', { name: feature.edit, exact: true })).toBeDisabled();
      await output.getByRole('button', { name: 'Page overlay', exact: true }).click();
      for (const width of [680, 380]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const theme of ['light', 'dark']) {
          await page.evaluate(async value => { await chrome.storage.local.set({ vk_scheme: value }); }, theme);
          expect(await section.evaluate(element => Array.from(element.querySelectorAll('button, input')).every(control => {
            const rect = control.getBoundingClientRect();
            return rect.width === 0 || (rect.left >= 0 && rect.right <= innerWidth);
          }))).toBe(true);
          await section.getByText('Demo preview', { exact: true }).scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath(`${feature.id}-${width}-${theme}.png`), animations: 'disabled' });
        }
      }
      const reset = page.locator('.detail-page__header').getByRole('button', { name: feature.reset, exact: true });
      await reset.click();
      await expect(reset).toHaveCount(0);
      await expect(section.getByRole('switch', { name: feature.enabled, exact: true })).toBeChecked();
      await page.getByRole('button', { name: 'Back', exact: true }).click();
    }
  } finally { await browser.close(); }
});

test('clock controls save settings and fit light, dark and narrow layouts', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => { await chrome.storage.local.set({ language: 'ru', clock_enabled: true }); });
    await page.getByRole('button', { name: 'Вид', exact: true }).click();
    await page.getByRole('button', { name: /^Часы / }).click();
    const section = page.locator('.clock-settings');
    await expect(section.getByText('Предпросмотр', { exact: true })).toBeVisible();
    await section.getByRole('switch', { name: 'Секунды', exact: true }).check();
    await expect(section.locator('.clock-settings__preview-stage')).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
    await section.getByRole('button', { name: /Стекло/ }).click();
    await expect(section.getByRole('switch', { name: 'Стекло', exact: true })).toBeChecked();
    await section.getByRole('button', { name: 'Справа вверху', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => JSON.parse((await chrome.storage.local.get('clock_settings')).clock_settings).position)).toBe('top-right');
    await section.getByRole('button', { name: 'Мини-виджет', exact: true }).click();
    await expect(section.getByRole('heading', { name: 'Расположение', exact: true })).toHaveCount(0);
    await section.getByRole('button', { name: 'На странице', exact: true }).click();
    await expect(section.getByRole('button', { name: 'Справа вверху', exact: true })).toHaveAttribute('aria-pressed', 'true');
    for (const width of [680, 380]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(async value => { await chrome.storage.local.set({ vk_scheme: value }); }, theme);
        expect(await section.evaluate(element => Array.from(element.querySelectorAll('button, input, select')).every(control => {
          const box = control.getBoundingClientRect();
          return box.width === 0 || (box.left >= 0 && box.right <= innerWidth);
        }))).toBe(true);
        await section.getByText('Предпросмотр', { exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`clock-${width}-${theme}.png`), animations: 'disabled' });
      }
    }
    await expect(section.locator('details')).toHaveCount(0);
    const clockReset = page.locator('.detail-page__header').getByRole('button', { name: 'Сбросить настройки часов', exact: true });
    await clockReset.click();
    await expect(section.getByRole('button', { name: 'Слева внизу', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(section.getByRole('switch', { name: 'Секунды', exact: true })).not.toBeChecked();
    await expect(section.getByRole('switch', { name: 'Часы', exact: true })).toBeChecked();
    await expect(clockReset).toHaveCount(0);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await page.evaluate(async () => { await chrome.storage.local.set({
      minimalistic_sidebar: true, fixed_sidebar: true, sidebar_with_background: true,
      collapse_search: true, content_width_enabled: true, content_width: 1500,
      page_offset_enabled: true, page_offset_value: 80, avatar_radius_shape: 'drop', border_radius: 25,
    }); });
    await page.getByRole('button', { name: /^Макет / }).click();
    const layoutReset = page.locator('.detail-page__header').getByRole('button', { name: 'Сбросить настройки макета', exact: true });
    await layoutReset.click();
    await expect(layoutReset).toHaveCount(0);
    expect(await page.evaluate(async () => chrome.storage.local.get([
      'minimalistic_sidebar', 'fixed_sidebar', 'sidebar_with_background', 'collapse_search',
      'content_width_enabled', 'content_width', 'page_offset_enabled', 'page_offset_value', 'avatar_radius_shape', 'border_radius', 'clock_enabled',
    ]))).toMatchObject({
      minimalistic_sidebar: true, fixed_sidebar: true, sidebar_with_background: true,
      collapse_search: false, content_width_enabled: false, content_width: 1100,
      page_offset_enabled: false, page_offset_value: 50, avatar_radius_shape: '', border_radius: 50, clock_enabled: true,
    });
  } finally { await browser.close(); }
});

test('video wallpaper previews render playable frames and embedded players', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1050 } });
  try {
    await mountDashboard(page, 'chrome');
    const videoUrl = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160; canvas.height = 80;
      const context = canvas.getContext('2d')!;
      document.body.appendChild(canvas);
      const stream = canvas.captureStream(0);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      const finished = new Promise<string>(resolve => {
        recorder.onstop = () => {
          stream.getTracks().forEach(track => track.stop());
          canvas.remove();
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(new Blob(chunks, { type: 'video/webm' }));
        };
      });
      recorder.start();
      const draw = () => { context.fillStyle = '#1677ff'; context.fillRect(0, 0, 160, 80); context.fillStyle = '#fff'; context.fillRect(45, 20, 70, 40); (stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack).requestFrame(); };
      draw();
      const timer = setInterval(draw, 50);
      setTimeout(() => { clearInterval(timer); recorder.stop(); }, 1500);
      return finished;
    });
    expect(videoUrl.length).toBeGreaterThan(100);
    const metadata = await page.evaluate(url => new Promise(resolve => {
      const video = document.createElement('video');
      video.onloadedmetadata = () => resolve({ width: video.videoWidth });
      video.onerror = () => resolve({ error: video.error?.message });
      video.src = url;
    }), videoUrl);
    expect(metadata).toEqual({ width: 160 });
    await page.evaluate(url => (window as any).chrome.storage.local.set({ language: 'ru', custom_background: url, background_type: 'video',
      wallpaper_schedule: JSON.stringify({ dayStart: '07:00', nightStart: '22:00', day: { url, type: 'video', presetId: '' }, night: null }) }), videoUrl);
    await page.getByRole('button', { name: /Фон Обои, видео, эффекты/ }).click();
    await page.getByRole('button', { name: 'Расписание', exact: true }).click();
    const video = page.locator('[data-vkify-anchor="wallpaper_schedule_enabled"] video');
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).videoWidth)).toBe(160);
    expect(await video.evaluate(element => ({ muted: (element as HTMLVideoElement).muted, paused: (element as HTMLVideoElement).paused }))).toEqual({ muted: true, paused: true });
    await video.evaluate(element => (element as HTMLVideoElement).play());
    await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).paused)).toBe(false);
    await page.screenshot({ path: info.outputPath('video-wallpaper-preview.png'), fullPage: true });
    await page.getByRole('button', { name: 'Свой', exact: true }).click();
    await expect(page.locator('video')).toBeVisible();
    await page.route('https://vkvideo.ru/video_ext.php**', route => route.fulfill({ contentType: 'text/html', body: '<div style="background:#1677ff;color:white;height:100%">VK video preview</div>' }));
    await page.evaluate(() => (window as any).chrome.storage.local.set({ wallpaper_schedule: JSON.stringify({ dayStart: '07:00', nightStart: '22:00',
      day: { url: 'https://vkvideo.ru/video-42_7', type: 'embed', presetId: '' }, night: null }) }));
    await page.getByRole('button', { name: 'Расписание', exact: true }).click();
    const player = page.locator('[data-vkify-anchor="wallpaper_schedule_enabled"] iframe');
    await expect(player).toBeVisible();
    await expect(player).toHaveAttribute('src', /video_ext\.php.*autoplay=0.*controls=1/);
  } finally { await browser.close(); }
});

test('wallpaper day/night schedule captures wallpapers and fits narrow windows', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1050 } });
  try {
    await mountDashboard(page, 'chrome');
    // Exercise wider font metrics too: the header must fit independently of the host's UI font.
    await page.addStyleTag({ content: 'body { font-family: Arial, sans-serif; }' });
    await page.route('https://vkify.ru/wallpapers/images/**', async route => route.fulfill({ body: await readFile('public/icons/icon300.png'), contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }));
    await page.evaluate(() => (window as any).chrome.storage.local.set({ language: 'ru',
      custom_background: 'http://vkify.test/icons/icon300.png', background_type: 'image' }));
    await page.evaluate(() => {
      const runtime = (window as any).chrome.runtime;
      const original = runtime.sendMessage;
      runtime.sendMessage = async (message: Record<string, unknown>) => message.type === 'VK_API_CALL' && message.method === 'photos.get'
        ? { success: true, data: { count: 1, items: [{ owner_id: -235511300, id: 1, text: 'Горы', sizes: [{ width: 300, height: 300, url: 'http://vkify.test/icons/icon300.png' }] }] } }
        : original(message);
    });
    await page.getByRole('button', { name: /Фон Обои, видео, эффекты/ }).click();
    await page.getByRole('button', { name: 'Расписание', exact: true }).click();
    const panel = page.locator('[data-vkify-anchor="wallpaper_schedule_enabled"]');
    const toggle = panel.getByRole('switch', { name: 'День / ночь', exact: true });
    await expect(toggle).toBeDisabled();
    await panel.getByRole('button', { name: 'Выбрать обои: День', exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Обои для периода «День»' });
    await expect(chooser).toBeVisible();
    await chooser.evaluate(async element => {
      await Promise.all(element.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: info.outputPath('wallpaper-source-modal.png') });
    await chooser.getByRole('button', { name: /Фотообои/ }).click();
    await expect(chooser).not.toBeVisible();
    await expect(page.getByText('Обои для периода «День»', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Горы', exact: true }).click();
    await expect(page.getByText('Обои сохранены: День', { exact: true })).toBeVisible();
    await expect(panel).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.custom_background)).toBe('http://vkify.test/icons/icon300.png');
    await page.evaluate(() => (window as any).chrome.storage.local.set({ custom_background: 'http://vkify.test/icons/icon128.png' }));
    await panel.getByRole('button', { name: 'Использовать текущий фон: Ночь', exact: true }).click();
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await panel.locator('input[type="time"]').first().fill('08:30');
    await expect.poll(() => page.evaluate(() => JSON.parse((window as any).fixture.data.wallpaper_schedule).dayStart)).toBe('08:30');
    for (const width of [680, 400]) {
      await page.setViewportSize({ width, height: 1050 });
      await panel.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`wallpaper-schedule-${width}.png`), fullPage: true });
    }
    await panel.getByRole('button', { name: 'Выбрать обои: Ночь', exact: true }).click();
    const nightChooser = page.getByRole('dialog', { name: 'Обои для периода «Ночь»' });
    await expect(nightChooser.getByRole('button', { name: /Свой фон/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(nightChooser).not.toBeVisible();
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Выбрать обои: Ночь', exact: true }).click();
    await nightChooser.getByRole('button', { name: /Свой фон/ }).click();
    await page.locator('input[type="file"]').setInputFiles('public/icons/icon48.png');
    await expect(panel).toBeVisible();
    await expect(toggle).toBeChecked();
    await expect(page.getByText('Обои сохранены: Ночь', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Удалить обои: День', exact: true }).click();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeDisabled();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.wallpaper_schedule_enabled)).toBe(false);
    await expect.poll(() => page.evaluate(() => JSON.parse((window as any).fixture.data.wallpaper_schedule).day)).toBe(null);
    await expect(panel.getByRole('button', { name: 'Удалить обои: Ночь', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Использовать текущий фон: День', exact: true }).click();
    await toggle.click();
    await page.getByRole('button', { name: 'Фотообои', exact: true }).click();
    await page.getByRole('button', { name: 'Горы', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.wallpaper_schedule_enabled)).toBe(false);
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.background_preset_id)).toBe('vk-photo--235511300_1');
  } finally { await browser.close(); }
});

test('widget site visibility fits in additional settings at desktop and narrow widths', async ({}, testInfo) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 840, height: 1400 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(() => (window as any).chrome.storage.local.set({ language: 'ru' }));
    await page.getByRole('button', { name: 'Виджеты', exact: true }).click();
    const panel = page.locator('.widgets-additional');
    const toggle = panel.getByRole('switch', { name: 'Показывать виджеты на vkvideo.ru', exact: true });
    await expect(toggle).toBeChecked();
    for (const width of [840, 440]) {
      await page.setViewportSize({ width, height: 1400 });
      await panel.scrollIntoViewIfNeeded();
      await expect(panel.getByText('Дополнительные настройки', { exact: true })).toBeVisible();
      const fits = await panel.evaluate(element => {
        const panelRect = element.getBoundingClientRect();
        return [...element.querySelectorAll('.dashboard-setting-card strong, .dashboard-setting-card__content > span, [role="switch"]')].every(child => {
          const rect = child.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.top >= panelRect.top && rect.bottom <= panelRect.bottom && rect.left >= panelRect.left && rect.right <= panelRect.right;
        });
      });
      expect(fits).toBe(true);
      await page.locator('.widgets-page').screenshot({ path: testInfo.outputPath(`widgets-${width}.png`) });
    }
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.widgetStack.showOnVkVideo)).toBe(false);
  } finally { await browser.close(); }
});

test('compact page header combines navigation, description and reset', async ({ page }, info) => {
  await mountDashboard(page, 'chrome');
  await page.evaluate(async () => chrome.storage.local.set({ custom_theme: '#242832' }));
  await page.getByRole('button', { name: /^Theme Presets, color, opacity/ }).click();
  const header = page.locator('.detail-page__header');
  await expect(header.getByRole('heading', { name: 'Theme', exact: true })).toHaveCount(1);
  await expect(header.getByText('Presets, color, opacity', { exact: true })).toBeVisible();
  const reset = header.getByRole('button', { name: 'Reset theme', exact: true });
  for (const width of [1046, 680, 380]) {
    await page.setViewportSize({ width, height: 750 });
    await header.scrollIntoViewIfNeeded();
    await expect(reset).toBeVisible();
    expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`compact-header-${width}.png`) });
  }
  await reset.click();
  await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('custom_theme')).custom_theme)).toBe('');
});

test('breadcrumbs navigate nested settings and adapt to language and narrow layouts', async ({ page }, info) => {
  await page.setViewportSize({ width: 680, height: 750 });
  await mountDashboard(page, 'chrome');
  await page.getByRole('button', { name: 'Center', exact: true }).click();
  await page.getByRole('button', { name: /^Messenger / }).click();
  const appearance = page.getByRole('button', { name: /^Message appearance / });
  await appearance.click();
  const nav = page.getByRole('navigation', { name: 'Breadcrumbs', exact: true });
  await expect(nav.locator('li')).toHaveText(['Center', 'Messenger', 'Message appearance']);
  await expect(nav.locator('[aria-current="page"]')).toHaveText('Message appearance');
  await expect(page.locator('.detail-page__header:visible')).toHaveCount(1);
  await nav.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('breadcrumbs-light.png') });
  await nav.getByRole('button', { name: 'Messenger', exact: true }).click();
  await expect(nav.locator('li')).toHaveText(['Center', 'Messenger']);
  await expect(appearance).toBeFocused();
  await appearance.click();
  await page.evaluate(async () => chrome.storage.local.set({ language: 'ru', custom_theme: '#1b1b26' }));
  const russianNav = page.getByRole('navigation', { name: 'Путь навигации', exact: true });
  await expect(russianNav.locator('li')).toHaveCount(3);
  await expect(russianNav).not.toContainText('Message appearance');
  await page.setViewportSize({ width: 380, height: 750 });
  await expect(russianNav).toBeVisible();
  expect(await russianNav.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await russianNav.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('breadcrumbs-narrow-dark.png') });
  await russianNav.getByRole('button').first().click();
  await expect(russianNav).toHaveCount(0);
  await expect(page.locator('.detail-page:visible')).toHaveCount(0);
});

async function mountDashboard(page: Page, browser: 'chrome' | 'firefox'): Promise<void> {
  await page.route('http://vkify.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const relative = path === '/' ? 'index.html' : path.slice(1);
    try {
      const body = await readFile(resolve('dist', browser, relative));
      const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
      await route.fulfill({ body, contentType: types[extname(relative)] ?? 'application/octet-stream' });
    } catch { await route.fulfill({ status: 404, body: '' }); }
  });
  await page.addInitScript(() => {
    const events = new Set<(changes: Record<string, unknown>, area: string) => void>();
    const noopEvent = { addListener() {}, removeListener() {} };
    const photo = 'http://vkify.test/icons/icon48.png';
    const data: Record<string, any> = { language: 'en', onboarding_done: true, first_run: false, dashboard_hero_enabled: true, vkify_notes: [
      { id: 'saved', text: 'Saved author photo', author: 'Alice', authorPhoto: photo, peerId: 42, peerTitle: 'Notes fixture', cmid: 1, addedAt: Date.now() },
      { id: 'old', text: 'Recover older avatar', author: 'Alice', peerId: 42, peerTitle: 'Notes fixture', cmid: 2, addedAt: Date.now() - 1000 },
      { id: 'broken', text: 'Broken photo fallback', author: 'Offline', authorPhoto: 'http://vkify.test/missing.png', peerTitle: 'Offline fixture', addedAt: Date.now() - 2000 },
    ], ...JSON.parse(localStorage.getItem('sidebarPreferences') ?? '{}') };
    const write = async (items: Record<string, unknown>) => {
      const changes = Object.fromEntries(Object.entries(items).map(([key, value]) => [key, { oldValue: data[key], newValue: value }]));
      Object.assign(data, items);
      if ('popup_sidebar_enabled' in items || 'popup_sidebar_compact' in items) {
        localStorage.setItem('sidebarPreferences', JSON.stringify({
          popup_sidebar_enabled: data.popup_sidebar_enabled, popup_sidebar_compact: data.popup_sidebar_compact,
        }));
      }
      for (const callback of events) callback(changes, 'local');
    };
    (window as any).fixture = { data, opened: [], failMutation: false, failUpdate: false, restoreCalls: [], restoreMode: 'ok' };
    (window as any).chrome = {
      storage: {
        local: { get: async () => ({ ...data }), set: write, remove: async () => {}, clear: async () => {} },
        sync: { set: async () => {} },
        onChanged: { addListener: (fn: any) => events.add(fn), removeListener: (fn: any) => events.delete(fn) },
      },
      permissions: { contains: async () => true, onAdded: noopEvent, onRemoved: noopEvent },
      runtime: {
        id: 'fixture', getURL: (path: string) => 'http://vkify.test/' + path.replace(/^\//, ''),
        getManifest: () => ({ version: '2.0.0' }), onMessage: noopEvent,
        sendMessage: async (message: Record<string, any>) => {
          if (message.type === 'PING') return { pong: true, hasVKHostPermission: true };
          if (message.type === 'WAIT_WALLPAPER_RENDER') return { ready: true };
          if (message.type === 'SAVE_SETTINGS_TELEGRAM') {
            (window as any).fixture.telegramBackupRequests = ((window as any).fixture.telegramBackupRequests ?? 0) + 1;
            return { success: true, status: 'queued', queueId: 'backup' };
          }
          if (message.type === 'GET_VK_TOKEN') return { token: 'fixture', userId: '123', status: 'valid' };
          if (message.type === 'QUERY_VK_TABS') return { count: 1 };
          if (message.type === 'GET_API_METHOD') return { hasVKTab: true, nativeApiAvailable: true };
          if (message.type === 'LIST_SETTINGS_DOCUMENTS') return {
            success: true, userId: '123', documents: (window as any).fixture.restoreMode === 'empty' ? [] : [
              { id: 20, ownerId: '123', title: 'vkify-settings-new.json', savedAt: Date.UTC(2026, 9, 3, 12), size: 100 },
              { id: 10, ownerId: '123', title: 'vkify-settings-old.json', savedAt: Date.UTC(2026, 9, 2, 12), size: 100 },
            ],
          };
          if (message.type === 'READ_SETTINGS_DOCUMENT') {
            (window as any).fixture.restoreCalls.push(message);
            if ((window as any).fixture.restoreMode === 'error') return { success: false, code: 'VK_DOCUMENT_DOWNLOAD', error: 'HTTP 403' };
            if ((window as any).fixture.restoreMode === 'account') return { success: false, code: 'ACCOUNT_CHANGED' };
            return { success: true, json: JSON.stringify({ version: '2.0.0', settings: { hide_stories: message.documentId === 20 } }) };
          }
          if (message.type === 'CHECK_EXTENSION_UPDATE') return (window as any).fixture.failUpdate ? { success: false } : {
            success: true, update: { currentVersion: '2.0.0', latestVersion: '2.0.1', available: true, checkedAt: Date.now() },
          };
          if (message.type === 'OPEN_TAB') { (window as any).fixture.opened.push(message.url); return { success: true }; }
          if (message.type === 'VK_API_CALL') return { success: true, data: message.method === 'messages.getByConversationMessageId'
            ? { items: [{ conversation_message_id: 2, from_id: 42 }] }
            : [{ id: 42, first_name: 'Alice', photo_50: photo, photo_100: photo }] };
          if (message.type === 'MUTATE_NOTES') {
            if ((window as any).fixture.failMutation) return { success: false, error: 'Storage failed' };
            await write({ vkify_notes: message.action === 'clear' ? [] : data.vkify_notes.filter((note: any) => note.id !== message.id) });
            return { success: true, notes: data.vkify_notes };
          }
          return { success: true };
        },
      },
    };
  });
  await page.goto('http://vkify.test/?embed=1');
  await expect(page.locator('#root.ready')).toBeVisible();
}

test('Telegram delivery remains visible with compact settings on wide and narrow screens', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 840, height: 1000 } });
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => {
      const now = Date.now();
      await chrome.storage.local.set({ telegram_notifications_enabled: true,
        telegram_bot_token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789', telegram_chat_id: '123',
        telegram_delivery_queue: { version: 1, items: [{ id: 'deleted', context: JSON.stringify(['123456', '123']),
          payload: { type: 'spy.delete', title: 'Deleted message', body: 'Original text', timestamp: now },
          createdAt: now, attempts: 1, nextAttemptAt: now + 60000, status: 'retry', error: 'HTTP 429' }],
          receipts: [], delivered: 12, recent: [], updatedAt: now, batchTotal: 3, batchDelivered: 2 } });
    });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const section = page.locator('.telegram-section');
    await expect(section.getByRole('progressbar')).toBeVisible();
    await expect(section.locator('.telegram-settings-group[open]')).toHaveCount(0);
    expect(await section.locator('.telegram-settings-group').last().locator('summary').first().evaluate(el => {
      const status = el.querySelector('small')!.getBoundingClientRect();
      const chevron = el.querySelector('.telegram-chevron')!.getBoundingClientRect();
      return chevron.left - status.right;
    })).toBeLessThan(15);
    await expect(section.getByLabel('Bot Token', { exact: true })).toBeHidden();
    await expect(section.locator('.telegram-queue-items')).toBeHidden();
    await section.screenshot({ path: info.outputPath('telegram-compact-wide.png') });
    await section.locator('summary').filter({ hasText: 'Communities' }).click();
    const forwarding = section.getByRole('switch', { name: 'Forward to Telegram', exact: true });
    await expect(forwarding).toBeDisabled();
    await section.getByRole('switch', { name: 'Background checks', exact: true }).click();
    await forwarding.click();
    await expect(forwarding).toBeChecked();
    await expect.poll(() => page.evaluate(async () =>
      (await chrome.storage.local.get('community_inbox_telegram')).community_inbox_telegram)).toBe(true);
    await section.locator('.telegram-queue-details > summary').click();
    await expect(section.locator('.telegram-queue-items')).toContainText('Deleted message');
    await section.locator('.telegram-settings-group').last().locator('summary').first().click();
    await expect(section.getByLabel('Bot Token', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 380, height: 1000 });
    await section.screenshot({ path: info.outputPath('telegram-expanded-narrow.png') });
    expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  } finally { await browser.close(); }
});

test('Telegram backup button follows activation and sidebar resizes with the visible page', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
    await mountDashboard(page, 'chrome');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const backup = page.locator('[data-vkify-anchor="save_settings_telegram"]');
    await expect(backup).toHaveCount(0);
    await page.evaluate(async () => chrome.storage.local.set({ telegram_notifications_enabled: true,
      telegram_bot_token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789', telegram_chat_id: '123', popup_sidebar_enabled: true }));
    await expect(backup).toBeVisible();
    await backup.getByRole('button').click();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.telegramBackupRequests)).toBe(1);
    const sidebar = page.locator('.popup-sidebar');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(async () => (await sidebar.boundingBox())?.height ?? 0).toBeGreaterThan(660);
    await page.setViewportSize({ width: 1000, height: 700 });
    await expect.poll(async () => (await sidebar.boundingBox())?.height ?? 0).toBeLessThan(700);
    await page.setViewportSize({ width: 480, height: 900 });
    await expect(sidebar.locator('.popup-sidebar__label').first()).toBeHidden();
    await expect(sidebar).toHaveCSS('width', '60px');
    await page.setViewportSize({ width: 1000, height: 1200 });
    await expect(sidebar.locator('.popup-sidebar__label').first()).toBeVisible();
    await expect.poll(async () => (await sidebar.boundingBox())?.height ?? 0).toBeGreaterThan(660);
    // A short page must still fill the external VK viewport, without using
    // scrolled coordinates as the minimum content height.
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
      source: window.parent, origin: 'https://vk.ru', data: { type: 'VKIFY_EMBED_VIEWPORT', top: 0, height: 1200, minHeight: 1200 },
    })));
    await page.getByRole('button', { name: 'Style', exact: true }).click();
    await expect.poll(async () => { const b = await sidebar.boundingBox(); return Math.round((b?.y ?? 0) + (b?.height ?? 0)); }).toBe(1200);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.locator('.more-data-clouds').screenshot({ path: info.outputPath('telegram-backup-dark.png') });
    await page.evaluate(async () => chrome.storage.local.set({ telegram_notifications_enabled: false }));
    await expect(backup).toHaveCount(0);
  } finally { await browser.close(); }
});

for (const target of ['chrome', 'firefox'] as const) {
  for (const embedded of [true, false]) {
    test(`layout controls use the page editor only in embed mode (${target}, embedded: ${embedded})`, async ({}, info) => {
      const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
      try {
        const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
        await mountDashboard(page, target);
        if (!embedded) {
          await page.goto('http://vkify.test/');
          await expect(page.locator('#root.ready')).toBeVisible();
        }
        await page.evaluate(async () => {
          (window as any).layoutRequests = [];
          window.parent.postMessage = (message: unknown) => { (window as any).layoutRequests.push(message); };
          await chrome.storage.local.set({ content_width_enabled: true, content_width: 1100,
            page_offset_enabled: true, page_offset_value: 50 });
        });
        await page.getByRole('button', { name: /Layout Header, logo, width and offset/ }).click();
        if (embedded) {
          await expect(page.locator('#content_width, #page_offset_value')).toHaveCount(0);
          await page.getByRole('button', { name: 'Adjust width on the VK page', exact: true }).click();
          await page.getByRole('button', { name: 'Move on the VK page', exact: true }).click();
          expect(await page.evaluate(() => (window as any).layoutRequests.filter((message: any) => message.type === 'VKIFY_LAYOUT_EDIT'))).toEqual([
            { type: 'VKIFY_LAYOUT_EDIT', target: 'content_width' },
            { type: 'VKIFY_LAYOUT_EDIT', target: 'page_offset_value' },
          ]);
          await page.evaluate(() => {
            (document.activeElement as HTMLElement)?.blur();
            window.dispatchEvent(new MessageEvent('message', {
              source: window.parent, origin: 'https://vk.ru', data: { type: 'VKIFY_LAYOUT_EDIT_STATE', active: false },
            }));
          });
          await expect(page.getByRole('button', { name: 'Move on the VK page', exact: true })).toBeFocused();
          await page.screenshot({ path: info.outputPath('embedded-layout-buttons.png'), fullPage: true });
        } else {
          await expect(page.locator('#content_width')).toBeVisible();
          await expect(page.locator('#page_offset_value')).toBeVisible();
          await expect(page.getByRole('button', { name: 'Move on the VK page', exact: true })).toHaveCount(0);
          await page.locator('#content_width').focus();
          await page.keyboard.press('ArrowRight');
          await expect.poll(() => page.evaluate(() => (window as any).fixture.data.content_width)).toBe(1150);
        }
      } finally { await browser.close(); }
    });
  }
}

test('sidebar navigation adapts, supports keyboard and search, and restores top tabs', async ({}, testInfo) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 680, height: 600 } });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await mountDashboard(page, 'chrome');
    await page.goto('http://vkify.test/');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('switch', { name: 'Alternative navigation', exact: true }).check();
    const nav = page.getByRole('navigation', { name: 'Extension sections' });
    await expect(nav).toBeVisible();
    await expect(page.locator('.popup-tabs')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.popup_sidebar_enabled)).toBe(true);
    await nav.getByRole('button', { name: 'Style', exact: true }).focus();
    await page.keyboard.press('End');
    await expect(nav.getByRole('button', { name: 'More', exact: true })).toBeFocused();
    await page.locator('.popup-sidebar__search').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').locator('input').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('sidebar-light.png') });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.screenshot({ path: testInfo.outputPath('sidebar-dark.png') });
    // Toolbar popup always uses an icon rail. Collapsing is an embedded-page
    // preference, so exercise that flow in the embedded settings surface.
    await expect(page.locator('.popup-sidebar')).toHaveCSS('width', '56px');
    await expect(page.locator('.popup-sidebar__collapse')).toHaveCount(0);
    await page.goto('http://vkify.test/?embed=1');
    await expect(nav).toBeVisible();
    await page.getByRole('button', { name: 'Collapse menu', exact: true }).click();
    await expect(page.locator('.popup-sidebar')).toHaveCSS('width', '64px');
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.popup_sidebar_compact)).toBe(true);
    const selected = nav.locator('[aria-current="page"]');
    await expect(selected.locator('.popup-sidebar__active-dot')).toBeHidden();
    const iconOffset = await selected.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const icon = button.querySelector('.popup-sidebar__icon')!.getBoundingClientRect();
      return Math.abs((rect.left + rect.width / 2) - (icon.left + icon.width / 2));
    });
    expect(iconOffset).toBeLessThan(1);
    await page.reload();
    await expect(page.locator('.popup-sidebar')).toHaveCSS('width', '64px');
    await expect(page.getByRole('button', { name: 'Expand menu', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(nav.locator('[aria-current="page"] .popup-sidebar__active-dot')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('sidebar-collapsed-restored.png') });
    await nav.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Expand menu', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.popup_sidebar_compact)).toBe(false);
    await page.evaluate(() => { document.body.style.width = '520px'; });
    await expect(page.locator('.popup-sidebar')).toHaveCSS('width', '60px');
    await expect(nav.getByRole('button', { name: 'More', exact: true }).locator('.popup-sidebar__label')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('sidebar-compact.png') });
    await page.getByRole('switch', { name: 'Alternative navigation', exact: true }).uncheck();
    await expect(nav).toHaveCount(0);
    await expect(page.locator('.popup-tabs')).toBeVisible();
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.goto('http://vkify.test/?embed=1');
    await page.evaluate(() => (window as any).chrome.storage.local.set({ popup_sidebar_enabled: true, language: 'ru' }));
    const embeddedNav = page.getByRole('navigation', { name: 'Разделы расширения' });
    await expect(embeddedNav).toBeVisible();
    await expect(page.locator('.popup-sidebar')).toHaveCSS('width', '208px');
    await embeddedNav.getByRole('button', { name: 'Ещё', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Альтернативная навигация', exact: true })).toBeChecked();
    await expect(embeddedNav.getByRole('button', { name: 'Ещё', exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)');
    await page.screenshot({ path: testInfo.outputPath('sidebar-wide-ru.png') });
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
      source: window.parent, origin: 'https://vk.ru', data: { type: 'VKIFY_EMBED_VIEWPORT', top: 400, height: 500 },
    })));
    const naturalHeight = await page.evaluate(() => document.body.scrollHeight);
    await expect(page.locator('.popup-sidebar')).toHaveCSS('height', '500px');
    await expect.poll(async () => (await page.locator('.popup-sidebar').boundingBox())?.y).toBe(400);
    for (const top of [800, 1200, 400]) {
      await page.evaluate(top => window.dispatchEvent(new MessageEvent('message', {
        source: window.parent, origin: 'https://vk.ru', data: { type: 'VKIFY_EMBED_VIEWPORT', top, height: 500 },
      })), top);
      await page.waitForTimeout(50);
      expect(await page.evaluate(() => document.body.scrollHeight)).toBe(naturalHeight);
    }
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
      source: window.parent, origin: 'https://vk.ru', data: { type: 'VKIFY_EMBED_VIEWPORT', top: 0, height: 800 },
    })));
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(page.locator('.popup-sidebar')).toHaveCSS('width', '60px');
    await expect.poll(async () => {
      const box = await embeddedNav.getByRole('button', { name: 'Ещё', exact: true }).boundingBox();
      return box ? box.y + box.height <= 800 : false;
    }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('sidebar-mobile-ru.png') });
    const overflow = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('*')]
      .filter(element => element.getBoundingClientRect().right > window.innerWidth + 1)
      .map(element => ({ tag: element.tagName, class: element.className, right: element.getBoundingClientRect().right })).slice(0, 12));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), JSON.stringify(overflow)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
});

for (const target of ['chrome', 'firefox'] as const) {
  test(`${target} renders outline controls and SVG icons in all legacy spy histories`, async ({}, testInfo) => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH || undefined });
    const page = await browser.newPage({ viewport: { width: 680, height: 900 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.route('https://sun9.userapi.com/saved.jpg', async route => route.fulfill({ contentType: 'image/png', body: await readFile(resolve('dist', target, 'icons/icon48.png')) }));
      await mountDashboard(page, target);
      await page.evaluate(async () => {
        const entry = (icon: string, index: number) => ({ icon, userId: '42', userName: 'Alice',
          action: 'Fixture event', timestamp: Date.now() + index });
        await (window as any).chrome.storage.local.set({
          custom_background: 'http://vkify.test/icons/icon48.png', background_type: 'image',
          spy_enabled: true, spy_online: true, profile_spy: true, spy_save_log: true, profile_spy_save_log: true,
          online_tracked_users: [{ id: '42', name: 'Alice' }], profile_tracked_users: [{ id: '42', name: 'Alice' }],
          activity_spy_log: ['⌨️', '🎤', '📷', '🎥', '📎', '📞', '🗑️', '✏️', '👁️', '👻', '💬'].map((icon, index) => ({
            ...entry(icon, index), extra: { text: 'User message with 😂 stays intact https://example.org/message',
              ...(index === 10 ? { photos: ['https://sun9.userapi.com/saved.jpg'], attachments: [
                { kind: 'voice', title: 'Saved voice', url: 'https://psv4.vkuseraudio.net/saved.ogg' },
                { kind: 'document', title: 'Saved document', url: 'https://vk.com/doc/saved.pdf' },
                { kind: 'link', title: 'Saved link', url: 'https://example.org/attachment' },
              ] } : {}) },
          })),
          online_spy_log: ['🟢', '⚫'].map(entry),
          profile_spy_log: ['avatar', 'status', 'friends_added', 'friends_removed'].map((changeType, index) => ({
            ...entry(['🖼️', '💬', '👥', '👤'][index]!, index), changeType, description: 'Profile changed',
          })),
        });
      });
      const moreIcon = page.getByRole('button', { name: 'More', exact: true }).locator('svg');
      await expect(moreIcon).toBeVisible();
      await expect(moreIcon).toHaveAttribute('viewBox', '0 0 28 28');
      await page.getByRole('button', { name: /Background Wallpaper, video, effects/ }).click();
      await expect(page.getByRole('button', { name: 'Adjust', exact: true }).locator('svg')).toHaveAttribute('viewBox', '0 0 28 28');
      await page.getByRole('button', { name: 'Adjust', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Adjust', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await page.screenshot({ path: testInfo.outputPath('background-outline-icons.png') });
      await page.getByRole('button', { name: 'Spy', exact: true }).click();
      const modes = [
        { title: 'Message activity', ids: ['message', 'hidden', 'read', 'edit', 'delete', 'call', 'attach', 'video', 'photo', 'voice', 'typing'] },
        { title: 'Online monitoring', ids: ['offline', 'online'] },
        { title: 'Profile tracking', ids: ['friends_removed', 'friends_added', 'status', 'avatar'] },
      ];
      for (const mode of modes) {
        await page.getByRole('button', { name: new RegExp(mode.title) }).click();
        await expect(page.locator('.spy-log-actions__history')).toHaveText(`History (${mode.ids.length})`);
        await page.locator('.spy-log-actions__history').click();
        const dialog = page.getByRole('dialog');
        const icons = dialog.locator('[data-spy-event-icon]');
        await expect(icons.locator('svg')).toHaveCount(mode.ids.length);
        expect(await icons.evaluateAll(elements => elements.map(element => element.getAttribute('data-spy-event-icon')))).toEqual(mode.ids);
        expect(await icons.allTextContents()).toEqual(mode.ids.map(() => ''));
        if (mode.title === 'Message activity') {
          await expect(dialog.getByText(/User message with 😂 stays intact/).first()).toBeVisible();
          await expect(dialog.locator('audio')).toHaveAttribute('preload', 'none');
          await expect(dialog.getByRole('link', { name: 'Saved document', exact: true })).toHaveAttribute('href', 'https://vk.com/doc/saved.pdf');
          await expect(dialog.getByRole('link', { name: 'Saved link', exact: true })).toHaveAttribute('href', 'https://example.org/attachment');
          await expect(dialog.locator('img[alt="Photo 1"]')).toHaveCount(1);
          await expect(dialog.getByRole('link', { name: 'https://example.org/message', exact: true })).toHaveCount(11);
        }
        await dialog.evaluate(async element => {
          const animations = element.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity);
          await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
        });
        await page.screenshot({ path: testInfo.outputPath(`${mode.title.replaceAll(' ', '-')}-history.png`) });
        await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
        await page.getByRole('button', { name: 'Back', exact: true }).click();
      }
      expect(errors).toEqual([]);
    } finally { await browser.close(); }
  });
}

test('appearance profiles save new settings, restore them and report failed writes', async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 900 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => {
      await (window as any).chrome.storage.local.set({ clock_enabled: true, clock_settings: '{}',
        music_visualizer: true, music_lyrics: true,
        hide_feed_right_column: true,
        hidden_menu_items: ['l_aud'], custom_css: '.page { color:red; }', custom_css_enabled: true,
        telegram_bot_token: 'secret', prevent_read: true });
    });
    await page.getByRole('button', { name: 'Style', exact: true }).click();
    await page.getByRole('button', { name: /My profiles Saved appearances/ }).click();
    await expect(page.getByPlaceholder('Profile name')).toBeVisible();
    await page.getByPlaceholder('Profile name').fill('Complete profile');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Complete profile', { exact: true })).toBeVisible();
    const snapshot = await page.evaluate(() => (window as any).fixture.data.appearance_profiles[0].settings);
    expect(snapshot).toMatchObject({ clock_enabled: true, music_visualizer: true, music_lyrics: true,
      hide_feed_right_column: true, hidden_menu_items: ['l_aud'], custom_css_enabled: true });
    expect(snapshot).not.toHaveProperty('telegram_bot_token');
    expect(snapshot).not.toHaveProperty('prevent_read');
    await page.evaluate(async () => (window as any).chrome.storage.local.set({ clock_enabled: false, music_visualizer: false, hidden_menu_items: [], custom_css: '' }));
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.clock_enabled)).toBe(true);
    await expect(page.getByRole('dialog', { name: 'Reload the VK page?', exact: true })).toHaveCount(0);
    await page.evaluate(() => {
      const storage = (window as any).chrome.storage.local;
      const original = storage.set;
      storage.set = async (items: Record<string, unknown>) => {
        if ('appearance_profiles' in items) throw new Error('Storage failed');
        return original(items);
      };
    });
    await page.getByPlaceholder('Profile name').fill('Failed profile');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Could not save profile. Try again.', { exact: true })).toBeVisible();
    await expect(page.getByText('Failed profile', { exact: true })).toHaveCount(0);
  } finally { await browser.close(); }
});

test('built Notes dashboard renders avatars, recovers old photos, searches and handles storage errors', async ({}, testInfo) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await mountDashboard(page, 'chrome');
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    await page.getByRole('button', { name: /Notes fixture/ }).click();
    const cards = page.locator('[data-vkify-anchor="notes_view"] article');
    await expect(cards.locator('img')).toHaveCount(2);
    await expect.poll(() => cards.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('notes.png'), fullPage: true });
    await page.evaluate(() => { (window as any).fixture.failMutation = true; });
    await cards.first().getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(cards).toHaveCount(2);
    await expect(page.getByText('Could not save. Try again.', { exact: true })).toBeVisible();
    await page.evaluate(() => { (window as any).fixture.failMutation = false; });
    await page.getByRole('searchbox').fill('Recover older');
    await expect(cards).toHaveCount(1);
    await cards.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(cards).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    await expect(cards).toHaveCount(1);
    await page.getByRole('searchbox').fill('Broken photo');
    await expect(cards.getByRole('img', { name: 'Offline' })).toBeVisible();
    await expect(cards.locator('img')).toHaveCount(0);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({ path: testInfo.outputPath('notes-narrow.png'), fullPage: true });
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
});

test('VK settings restore applies the selected file, preserves credentials and handles failed reads', async ({}, testInfo) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(() => {
      const fixture = (window as any).fixture;
      fixture.data.vk_access_token = 'local-secret';
      fixture.data.hide_stories = true;
      const local = (window as any).chrome.storage.local;
      local.get = async (keys: string[] | string | null) => keys == null ? { ...fixture.data }
        : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter(key => key in fixture.data).map(key => [key, fixture.data[key]]));
      local.clear = async () => { for (const key of Object.keys(fixture.data)) delete fixture.data[key]; };
    });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const restore = page.locator('.more-data-restore');
    await restore.getByRole('button', { name: 'Restore from VK', exact: true }).click();
    await expect(restore.getByRole('radio')).toHaveCount(2);
    await expect(restore.getByRole('radio').first()).toBeChecked();
    await restore.getByRole('radio').last().check();
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await restore.screenshot({ path: testInfo.outputPath('settings-restore-wide.png') });
    await page.setViewportSize({ width: 380, height: 1000 });
    await restore.screenshot({ path: testInfo.outputPath('settings-restore-narrow.png') });
    await restore.getByRole('button', { name: 'Apply selected file', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).fixture.data.hide_stories)).toBe(false);
    expect(await page.evaluate(() => (window as any).fixture.data.vk_access_token)).toBe('local-secret');
    expect(await page.evaluate(() => (window as any).fixture.restoreCalls[0])).toMatchObject({ userId: '123', documentId: 10 });
    await page.evaluate(() => { (window as any).fixture.restoreMode = 'error'; });
    await restore.getByRole('button', { name: 'Apply selected file', exact: true }).click();
    await expect(restore.getByRole('alert')).toBeVisible();
    await expect(restore.getByRole('alert')).toContainText('HTTP 403');
    expect(await page.evaluate(() => (window as any).fixture.data.hide_stories)).toBe(false);
    await page.evaluate(() => { (window as any).fixture.restoreMode = 'account'; });
    await restore.getByRole('button', { name: 'Apply selected file', exact: true }).click();
    await expect(restore.getByRole('radio')).toHaveCount(0);
    await expect(restore.getByRole('alert')).toContainText('account changed');
    await page.evaluate(() => { (window as any).fixture.restoreMode = 'empty'; });
    await restore.getByRole('button', { name: 'Restore from VK', exact: true }).click();
    await expect(restore.getByRole('status')).toContainText('no settings files');
  } finally { await browser.close(); }
});

test('built Firefox More dashboard offers an update through the official installation page', async ({}, testInfo) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 900 } });
  try {
    await mountDashboard(page, 'firefox');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible();
    await expect(page.getByText('Version 2.0.1 is available')).toBeVisible();
    await page.getByRole('button', { name: 'Install update', exact: true }).click();
    expect(await page.evaluate(() => (window as any).fixture.opened)).toEqual(['https://vkify.ru/firefox']);
    await page.screenshot({ path: testInfo.outputPath('more-firefox.png'), fullPage: true });
    await page.evaluate(() => { (window as any).fixture.failUpdate = true; });
    await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await expect(page.getByText('Could not check for updates. Please try again later.')).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({ path: testInfo.outputPath('more-narrow.png'), fullPage: true });
    await page.locator('.dashboard-nav-item').getByRole('button', { name: /Language/ }).click();
    await expect(page.getByRole('heading', { name: /Language/ }).first()).toBeVisible();
  } finally { await browser.close(); }
});

test('background setting cards keep controls inset and support keyboard disclosure', async ({}, info) => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(async () => { await chrome.storage.local.set({ custom_background: 'http://vkify.test/icons/icon48.png', background_type: 'image' }); });
    await page.getByRole('button', { name: /Background Wallpaper, video, effects/ }).click();
    await page.getByRole('button', { name: 'Adjust', exact: true }).click();
    const trigger = page.getByRole('button', { name: /^Color filters/ });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const card = page.locator('.settings-disclosure').filter({ has: trigger });
    await expect(card.getByRole('slider')).toHaveCount(6);
    await page.waitForTimeout(200);
    for (const width of [680, 380]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
        const bounds = await card.evaluate(element => {
          const panel = element.getBoundingClientRect();
          return Array.from(element.querySelectorAll('input')).every(input => {
            const rect = input.getBoundingClientRect();
            return rect.left - panel.left >= 14 && panel.right - rect.right >= 14;
          });
        });
        expect(bounds).toBe(true);
        expect(await card.evaluate(element => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath(`filters-${width}-${theme}.png`), fullPage: true });
      }
    }
    await card.getByRole('slider').first().focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('background_brightness')).background_brightness)).toBe(105);
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(card.getByRole('slider')).toHaveCount(0);
  } finally { await browser.close(); }
});

test('edge menu appearance controls persist, switch modes and reset', async ({}, info) => {
  const browser = await chromium.launch({ headless:true, executablePath:process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport:{width:680,height:1100} });
  try {
    await mountDashboard(page, 'chrome');
    await page.evaluate(() => chrome.storage.local.set({
      onboarding_done: true, first_run: false, language: 'en', popup_sidebar_enabled: false,
      edge_sidebar: false, tile_sidebar: false, minimalistic_sidebar: false,
    }));
    await expect(page.locator('#root.ready')).toBeVisible();
    await page.getByRole('button', { name: 'Style', exact: true }).click();
    await page.getByRole('button', { name: /^Menu style / }).click();
    const menu = page.getByRole('group', { name: 'Menu style', exact: true });
    await expect(page.getByTestId('edge-sidebar-settings')).toHaveCount(0);
    await menu.getByRole('button', { name: 'Edge', exact: true }).click();
    const controls = page.getByTestId('edge-sidebar-settings');
    await expect(controls).toBeVisible();
    await controls.getByRole('button', { name: 'Custom width', exact: true }).click();
    await controls.getByRole('slider', { name: 'Panel width', exact: true }).fill('260');
    await controls.getByRole('button', { name: 'Custom color', exact: true }).click();
    await expect(controls.getByRole('button', { name: 'Panel background color', exact: true })).toBeVisible();
    await controls.getByRole('slider', { name: 'Background opacity', exact: true }).fill('70');
    await controls.getByRole('slider', { name: 'Panel backdrop blur', exact: true }).fill('16');
    await controls.getByRole('slider', { name: 'Item height', exact: true }).fill('48');
    await controls.getByRole('slider', { name: 'Item corner radius', exact: true }).fill('20');
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('edge_sidebar_width')).edge_sidebar_width)).toBe(260);
    await menu.getByRole('button', { name: 'Tiles', exact: true }).click();
    await expect(controls).toHaveCount(0);
    await menu.getByRole('button', { name: 'Edge', exact: true }).click();
    await expect(controls.getByRole('slider', { name: 'Panel width', exact: true })).toHaveValue('260');
    await controls.getByRole('button', { name: 'No background', exact: true }).click();
    await expect(controls.getByRole('slider', { name: 'Background opacity', exact: true })).toHaveCount(0);
    await controls.getByRole('button', { name: 'Custom color', exact: true }).click();
    await expect(controls.getByRole('slider', { name: 'Background opacity', exact: true })).toHaveValue('70');
    await page.evaluate(async () => localStorage.setItem('sidebarPreferences', JSON.stringify(await chrome.storage.local.get(null))));
    await page.reload();
    await page.getByRole('button', { name: 'Style', exact: true }).click();
    await page.getByRole('button', { name: /^Menu style / }).click();
    await expect(controls.getByRole('slider', { name: 'Panel width', exact: true })).toHaveValue('260');
    await expect(controls.getByRole('slider', { name: 'Panel backdrop blur', exact: true })).toHaveValue('16');
    await expect(controls.getByRole('slider', { name: 'Item height', exact: true })).toHaveValue('48');
    for (const width of [680, 440]) {
      await page.setViewportSize({ width, height:1100 });
      const box = (await controls.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await controls.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await controls.screenshot({ path:info.outputPath(`edge-settings-${width}.png`) });
    }
    await controls.getByRole('button', { name: 'Reset appearance', exact: true }).click();
    await expect(controls.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(controls.getByRole('button', { name: 'Theme', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(controls.getByRole('slider', { name: 'Item height', exact: true })).toHaveValue('38');
    await expect(controls.getByRole('button', { name: 'Reset appearance', exact: true })).toBeDisabled();
  } finally { await browser.close(); }
});


for (const target of ['chrome', 'firefox'] as const) test(`${target}: post dividers are opt-in and persist from Center`, async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
    await mountDashboard(page, target);
    await page.getByRole('button', { name: 'Center', exact: true }).click();
    await page.getByRole('button', { name: /^Feed Posts, stories/ }).click();
    const toggle = page.getByRole('switch', { name: 'Post dividers', exact: true });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('feed_post_dividers')).feed_post_dividers)).toBe(true);
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('feed_post_dividers')).feed_post_dividers)).toBe(false);
  } finally { await browser.close(); }
});

test('schedule templates apply both photos atomically and preserve switch times', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 680, height: 1050 } });
    await mountDashboard(page, 'chrome');
    let failNight = true;
    await page.route('http://vkify.test/preset-*.png', async route => {
      if (failNight && route.request().url().includes('457239135')) return route.fulfill({ status: 503 });
      return route.fulfill({ body: await readFile('public/icons/icon300.png'), contentType: 'image/png' });
    });
    // VK CDN photos display normally but need not allow anonymous canvas reads.
    await page.route('https://sun9-1.userapi.com/preset-*.png', async route => route.fulfill({
      body: await readFile('public/icons/icon300.png'), contentType: 'image/png',
    }));
    await page.evaluate(() => {
      const runtime = (window as any).chrome.runtime;
      const original = runtime.sendMessage;
      runtime.sendMessage = async (message: any) => message.method === 'photos.getById'
        ? { success: true, data: message.params.photos.split(',').map((ref: string) => ({
          owner_id: -235511300, id: Number(ref.split('_')[1]), sizes: [{ width: 300, height: 300,
            url: (['457239149', '457239146'].includes(ref.split('_')[1])
              ? 'https://sun9-1.userapi.com/preset-' : 'http://vkify.test/preset-') + ref.split('_')[1] + '.png' }],
        })) } : original(message);
    });
    await page.evaluate(async () => chrome.storage.local.set({ language: 'ru', wallpaper_schedule: JSON.stringify({ dayStart: '09:15', nightStart: '21:30', day: null, night: null }) }));
    await page.getByRole('button', { name: /Фон Обои, видео, эффекты/ }).click();
    await page.getByRole('button', { name: 'Расписание', exact: true }).click();
    const panel = page.locator('[data-vkify-anchor="wallpaper_schedule_enabled"]');
    const templates = panel.getByRole('button', { name: 'Готовые шаблоны 2', exact: true });
    await expect(templates).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('button', { name: 'Выбрать обои: День', exact: true })).toBeVisible();
    await templates.click();
    await expect(templates).toHaveAttribute('aria-expanded', 'true');
    const apply = panel.getByRole('button', { name: 'Выбрать шаблон', exact: true }).first();
    await apply.click();
    await expect(panel.getByRole('alert')).toHaveText('Не удалось загрузить пару. Попробуйте ещё раз.');
    const read = () => page.evaluate(async () => JSON.parse((await chrome.storage.local.get('wallpaper_schedule')).wallpaper_schedule));
    expect(await read()).toMatchObject({ day: null, night: null });
    failNight = false;
    await apply.click();
    await expect(panel.getByRole('button', { name: 'Выбран', exact: true })).toBeVisible();
    const schedule = await read();
    expect(schedule).toMatchObject({ dayStart: '09:15', nightStart: '21:30', day: { presetId: 'vk-photo--235511300_457239136', type: 'image' }, night: { presetId: 'vk-photo--235511300_457239135', type: 'image' } });
    expect(schedule.day.url).toMatch(/^data:image/);
    expect(schedule.night.url).toMatch(/^data:image/);
    await expect(panel.getByRole('switch')).not.toBeChecked();
    for (const width of [680, 380]) {
      await page.setViewportSize({ width, height: 1050 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await panel.screenshot({ path: info.outputPath('templates-' + width + '.png') });
    }
    await panel.getByRole('button', { name: 'Выбрать шаблон', exact: true }).click();
    await expect.poll(async () => (await read()).day?.presetId).toBe('vk-photo--235511300_457239149');
    const cdnSchedule = await read();
    expect(cdnSchedule.day.url).toBe('https://sun9-1.userapi.com/preset-457239149.png');
    expect(cdnSchedule.night.url).toBe('https://sun9-1.userapi.com/preset-457239146.png');
    expect(cdnSchedule).toMatchObject({ dayStart: '09:15', nightStart: '21:30' });
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(panel.getByRole('switch')).not.toBeChecked();
    await page.evaluate(async () => chrome.storage.local.set({ custom_theme: '#1b1b26', custom_accent: '#718bff' }));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panel.screenshot({ path: info.outputPath('templates-dark-380.png') });
    await templates.click();
    await expect(panel.getByRole('button', { name: 'Выбрать шаблон', exact: true })).not.toBeVisible();
    await expect(panel.getByRole('button', { name: 'Выбрать обои: День', exact: true })).toBeVisible();
  } finally { await browser.close(); }
});

for (const target of ['chrome', 'firefox'] as const) test(`${target}: AI summary sources can be enabled and disabled independently`, async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
    await mountDashboard(page, target);
    await page.getByRole('button', { name: 'Center', exact: true }).click();
    await page.getByRole('button', { name: /^Feed Posts, stories/ }).click();
    const toggle = page.getByRole('switch', { name: 'AI post summary', exact: true });
    await expect(toggle).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('feed-menu.png'), animations: 'disabled' });
    await page.getByRole('button', { name: /^AI post summary/ }).click();
    await expect(toggle).not.toBeChecked(); await toggle.click();
    await expect(page.getByRole('checkbox', { name: 'Perplexity', exact: true })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'ChatGPT', exact: true })).not.toBeChecked();
    for (const name of ['Qwen Chat']) {
      const source = page.getByRole('checkbox', { name, exact: true });
      await expect(source).not.toBeChecked(); await source.check(); await expect(source).toBeChecked(); await source.uncheck();
    }
    await page.getByRole('checkbox', { name: 'ChatGPT', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Google AI', exact: true }).uncheck();
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_providers')).post_summary_providers)).toEqual(['yandex','perplexity','chatgpt']);
    const panel = page.locator('.photo-search-settings');
    const names = panel.locator('.photo-search-settings__provider label');
    await panel.getByRole('button', { name: 'Drag to reorder: Perplexity', exact: true }).dragTo(panel.locator('[data-sortable-id=google]'), { targetPosition: { x: 80, y: 2 } });
    await expect(names).toHaveText(['Perplexity','Google AI','Alice AI','ChatGPT','Claude','Qwen Chat']);
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_providers')).post_summary_providers)).toEqual(['perplexity','yandex','chatgpt']);
    await panel.getByRole('button', { name: 'Move up: Claude', exact: true }).click();
    const ordered = ['Perplexity','Google AI','Alice AI','Claude','ChatGPT','Qwen Chat'];
    await expect(names).toHaveText(ordered);
    await expect(panel.getByRole('checkbox', { name: 'Claude', exact: true })).not.toBeChecked();
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_order')).post_summary_order)).toEqual(['perplexity','google','yandex','claude','chatgpt','qwen']);
    await page.getByRole('checkbox', { name: 'Perplexity', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: 'Perplexity', exact: true }).check();
    await expect(names).toHaveText(ordered);
    await toggle.click(); await toggle.click(); await expect(names).toHaveText(ordered);
    await page.screenshot({ path: info.outputPath('summary-sources.png') });
    for (const name of ['Alice AI','Perplexity','ChatGPT']) await page.getByRole('checkbox', { name, exact: true }).uncheck();
    await expect(page.getByText('Enable at least one service to show the button on posts.', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_providers')).post_summary_providers)).toEqual([]);
    await toggle.click(); await expect(page.getByRole('checkbox', { name: 'Perplexity', exact: true })).toHaveCount(0);
    await toggle.click(); await expect(page.getByRole('checkbox', { name: 'Perplexity', exact: true })).not.toBeChecked();
    await expect(page.getByRole('group', { name: 'Instruction language', exact: true })).toHaveCount(0);
    const instruction = page.getByRole('textbox', { name: /^(Instruction text|Текст инструкции)$/ });
    const savePrompt = page.getByRole('button', { name: /^(Save instruction|Сохранить инструкцию)$/ });
    await expect(instruction).toHaveValue(/Summarize the post below/);
    await instruction.fill('Give a one-sentence summary.'); await savePrompt.click();
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_prompt_en')).post_summary_prompt_en)).toBe('Give a one-sentence summary.');
    await page.evaluate(async () => chrome.storage.local.set({ language: 'ru' }));
    await expect(instruction).toHaveValue(/Кратко перескажи пост ниже/);
    await instruction.fill('Выдели три главных факта.'); await instruction.press('Control+Enter');
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_prompt_ru')).post_summary_prompt_ru)).toBe('Выдели три главных факта.');
    await page.evaluate(async () => chrome.storage.local.set({ language: 'en' }));
    await expect(instruction).toHaveValue('Give a one-sentence summary.');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(toggle).toHaveCount(0); await page.getByRole('button', { name: /^AI post summary/ }).click();
    await expect(instruction).toHaveValue('Give a one-sentence summary.');
    await page.getByRole('button', { name: 'Restore default', exact: true }).click();
    await expect(instruction).toHaveValue(/Summarize the post below/);
    await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('post_summary_prompt_ru')).post_summary_prompt_ru)).toBe('Выдели три главных факта.');
    await instruction.fill(''); await expect(savePrompt).toBeDisabled();
    await page.evaluate(async () => chrome.storage.local.set({ language: 'ru' }));
    await expect(instruction).toHaveValue('Выдели три главных факта.');
    const notification = page.getByRole('button', { name: /^(Close notification|Закрыть уведомление)$/ });
    if (await notification.isVisible()) await notification.click();
    await page.screenshot({ path: info.outputPath('summary-instructions.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 380, height: 1100 });
    await page.screenshot({ path: info.outputPath('summary-instructions-narrow.png'), fullPage: true, animations: 'disabled' });
  } finally { await browser.close(); }
});

for (const target of ['chrome','firefox'] as const) test(`${target}: VK and VK Video menu items share drag ordering without changing visibility`, async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 1500 } }); await mountDashboard(page,target);
    await page.evaluate(async()=>chrome.storage.local.set({hidden_menu_items:['l_aud'],hidden_video_menu_items:['main_menu_popular_trends']}));
    await page.getByRole('button',{name:'Hide',exact:true}).click();
    await page.getByRole('button',{name:/^Menu Menu service elements/}).click();
    await page.getByRole('button',{name:/^VK\.RU(?:\s|$)/}).click();
    const list = page.locator('.menu-items-page [role=list]');
    const music = list.locator('[data-sortable-id=l_aud]'), profile = list.locator('[data-sortable-id=l_pr]');
    await expect(music.getByRole('switch')).not.toBeChecked();
    await music.locator('.vkify-reorder-handle').dragTo(profile,{targetPosition:{x:80,y:2}});
    await expect(list.locator('[role=listitem]').first()).toHaveAttribute('data-sortable-id','l_aud');
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('menu_items_order')).menu_items_order[0])).toBe('l_aud');
    await expect(music.getByRole('switch')).not.toBeChecked();
    await list.locator('[data-sortable-id=sep_main] .vkify-reorder-handle').dragTo(profile,{targetPosition:{x:80,y:2}});
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('menu_items_order')).menu_items_order.slice(0,3))).toEqual(['l_aud','sep_main','l_pr']);
    await page.locator('.menu-items-page').screenshot({path:info.outputPath('vk-menu-order.png')});
    await page.getByRole('button',{name:'Reset order',exact:true}).click();
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('menu_items_order')).menu_items_order)).toEqual([]);
    await expect(music.getByRole('switch')).not.toBeChecked();
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.getByRole('button',{name:/^VKVIDEO(?:\s|$)/}).click();
    const video = page.locator('.menu-items-page [role=list]');
    await expect(video.locator('[role=listitem]').first()).toHaveAttribute('data-sortable-id','main_menu_trends');
    await video.locator('[data-sortable-id=main_menu_vk_live] .vkify-reorder-handle').dragTo(video.locator('[data-sortable-id=main_menu_trends]'),{targetPosition:{x:80,y:2}});
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('video_menu_items_order')).video_menu_items_order[0])).toBe('main_menu_vk_live');
    await expect(video.locator('[data-sortable-id=main_menu_popular_trends]').getByRole('switch')).not.toBeChecked();
    await video.locator('[data-sortable-id=main_menu_vk_live] .vkify-reorder-button').last().click();
    await expect(video.locator('[role=listitem]').first()).toHaveAttribute('data-sortable-id','main_menu_trends');
    await page.locator('.menu-items-page').screenshot({path:info.outputPath('video-menu-order.png')});
  } finally {await browser.close();}
});

for (const target of ['chrome','firefox'] as const) test(`${target}: templates and widgets use the same drag handles and preserve stored state`, async ({},info) => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.PW_CHROME_PATH});
  try {
    const page = await browser.newPage({viewport:{width:800,height:1200}});await mountDashboard(page,target);
    await page.evaluate(async()=>chrome.storage.local.set({message_templates_enabled:true,message_templates:['Alpha','Beta','Gamma','Delta','Epsilon','Zeta'].map((name,index)=>({id:name,name,text:'Body '+name,addedAt:index,attachments:[]})),
      'widget:clock':{mode:'stacked',order:0,position:{left:90,top:150},hideHeader:true},
      'widget:music-mini-player':{mode:'stacked',order:1,visible:false,autoHide:true},
      'widgetDefinition:custom-widget':{title:'Custom widget'},'widget:custom-widget':{mode:'stacked',order:2,visible:false}}));
    await page.getByRole('button',{name:'Center',exact:true}).click();await page.getByRole('button',{name:/^Messenger Messages/}).click();
    await page.getByRole('button',{name:/^Message templates/}).click();
    const templates=page.locator('[role=list]').filter({has:page.locator('[data-sortable-id=Alpha]')});
    await templates.locator('[data-sortable-id=Gamma] .vkify-reorder-handle').dragTo(templates.locator('[data-sortable-id=Alpha]'),{targetPosition:{x:80,y:2}});
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('message_templates')).message_templates.map((item:any)=>item.id))).toEqual(['Gamma','Alpha','Beta','Delta','Epsilon','Zeta']);
    const search=page.getByPlaceholder('Search by name or text');await search.fill('Beta');
    await expect(page.locator('.vkify-reorder-handle')).toHaveCount(0);
    await expect(page.locator('[data-sortable-id=Beta]')).toBeVisible();
    await search.fill('');
    await templates.locator('[data-sortable-id=Gamma] .vkify-reorder-button').last().click();
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('message_templates')).message_templates.map((item:any)=>item.id))).toEqual(['Alpha','Gamma','Beta','Delta','Epsilon','Zeta']);
    await templates.locator('[data-sortable-id=Alpha]').getByRole('button',{name:'Edit',exact:true}).click();
    await expect(page.locator('.vkify-reorder-handle')).toHaveCount(0);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(templates.locator('.vkify-reorder-handle')).toHaveCount(6);
    await templates.screenshot({path:info.outputPath('template-order.png')});
    await page.getByRole('button',{name:'Widgets',exact:true}).click();
    const widgets=page.locator('.widgets-order');await widgets.scrollIntoViewIfNeeded();
    await widgets.locator('[data-sortable-id=custom-widget] .vkify-reorder-handle').dragTo(widgets.locator('[data-sortable-id=clock]'),{targetPosition:{x:80,y:2}});
    await expect(widgets.locator('[role=listitem]').first()).toHaveAttribute('data-sortable-id','custom-widget');
    await expect.poll(()=>page.evaluate(async()=>(await chrome.storage.local.get('widget:custom-widget'))['widget:custom-widget'].order)).toBe(0);
    const state=await page.evaluate(async()=>chrome.storage.local.get(['widget:clock','widget:music-mini-player','widget:custom-widget']));
    expect(state['widget:clock']).toMatchObject({order:1,position:{left:90,top:150},hideHeader:true});
    expect(state['widget:music-mini-player']).toMatchObject({order:2,visible:false,autoHide:true});
    expect(state['widget:custom-widget']).toMatchObject({order:0,visible:false});
    await page.locator('.widgets-stack').screenshot({path:info.outputPath('widget-order.png')});
    await page.setViewportSize({width:380,height:1100});
    await page.locator('.widgets-stack').screenshot({path:info.outputPath('widget-order-narrow.png')});
  }finally{await browser.close();}
});

for (const target of ['chrome', 'firefox'] as const) test(target + ': wallpaper card stays busy until the full VK photo loads', async ({}, info) => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 680, height: 1000 } });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let finishRender!: () => void, renderRequested = false;
  const rendered = new Promise<void>(resolve => { finishRender = resolve; });
  try {
    await mountDashboard(page, target);
    await page.exposeFunction('waitForWallpaperRender', async () => { renderRequested = true; await rendered; return { ready: true }; });
    await page.evaluate(() => { const runtime = (window as any).chrome.runtime, original = runtime.sendMessage;
      runtime.sendMessage = (message: any) => message.type === 'WAIT_WALLPAPER_RENDER' ? (window as any).waitForWallpaperRender() : original(message);
    });
    await page.route('https://sun9.userapi.com/full.jpg', async route => { await pending; await route.fulfill({ body: await readFile('public/icons/icon300.png'), contentType: 'image/png' }); });
    await page.evaluate(async () => chrome.storage.local.set({ language: 'ru' }));
    await page.evaluate(() => {
      const runtime = (window as any).chrome.runtime, original = runtime.sendMessage;
      runtime.sendMessage = async (message: any) => message.method === 'photos.get'
        ? { success: true, data: { count: 1, items: [{ owner_id: -235511300, id: 1, text: 'Проверка загрузки', sizes: [
          { width: 480, height: 270, url: 'http://vkify.test/icons/icon300.png' },
          { width: 1920, height: 1080, url: 'https://sun9.userapi.com/full.jpg' },
        ] }] } } : original(message);
    });
    await page.getByRole('button', { name: /Фон Обои, видео, эффекты/ }).click();
    const card = page.getByRole('button', { name: 'Проверка загрузки', exact: true });
    await expect(card).toHaveAttribute('aria-busy', 'false');
    await card.click();
    await expect(card).toHaveAttribute('aria-busy', 'true');
    await expect(card.getByRole('status')).toBeVisible();
    await expect(card).toBeDisabled();
    await page.screenshot({ path: info.outputPath('applying-wallpaper-card.png') });
    release();
    await expect.poll(() => renderRequested).toBe(true);
    await expect(card).toHaveAttribute('aria-busy', 'true');
    await expect(card.getByRole('status')).toBeVisible();
    finishRender();
    await expect(card).toHaveAttribute('aria-busy', 'false');
    await expect(card.getByRole('status')).toHaveCount(0);
    await expect(card).toHaveAttribute('aria-pressed', 'true');
  } finally { release(); finishRender(); await browser.close(); }
});
