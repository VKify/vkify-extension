import { handlerFeature } from '@/content/core/features/index.js';
import type { FeatureContext } from '@/content/core/feature-context.js';
import { parseSidebarCommunities, type SidebarCommunities } from '@/shared/community-inbox.js';
import { InjectedScript } from '@/content/core/injected-scripts.js';

/** Append missing groups without moving VK's React nodes or duplicating its five shortcuts. */
export function createCommunitySidebarFeature(ctx: FeatureContext) {
  let config: SidebarCommunities | null = null, owner = '';
  let off: (() => void) | undefined, revision = 0;
  const clean = () => document.querySelectorAll('[data-vkify-extra-community]').forEach(node => node.remove());
  const sync = () => {
    if (!config || config.ownerId !== owner) { clean(); return; }
    for (const menu of document.querySelectorAll('#layout_sidebar nav > ol')) {
      const desired = new Set(config.groups.map(g => 'l_mgid' + g.id));
      for (const row of menu.querySelectorAll(':scope > [data-vkify-extra-community]')) {
        if (!desired.has(row.id) || [...menu.children].some(el => el !== row && el.id === row.id)) row.remove();
      }
      const template = menu.querySelector(':scope > #l_faq') ?? menu.querySelector(':scope > li[id^="l_"]:not([data-vkify-extra-community])');
      if (!template) continue;
      for (const g of config.groups) {
        const id = 'l_mgid' + g.id;
        if (menu.querySelector(':scope > #' + id)) continue;
        const row = template.cloneNode(true) as HTMLElement;
        row.id = id; row.setAttribute('data-vkify-extra-community', '');
        row.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
        row.querySelectorAll(':scope > :is(button,[role="button"]), object, .vkuiInternalCounter, [data-vkify-menu-counter]').forEach(el => el.remove());
        const a = row.querySelector('a');
        const label = a?.querySelector(':scope > span:not([aria-hidden])');
        if (!a || !label) continue;
        a.href = 'https://vk.ru/club' + g.id;
        for (const attr of ['data-active', 'aria-current', 'aria-label', 'target']) a.removeAttribute(attr);
        label.replaceChildren();
        const text = document.createElement('span'); text.textContent = g.name; label.append(text);
        a.title = g.name;
        const icon = a.firstElementChild;
        if (icon?.tagName === 'DIV' && g.photo) {
          icon.replaceChildren();
          const img = document.createElement('img'); img.src = g.photo; img.alt = ''; img.width = 20; img.height = 20;
          img.style.cssText = 'display:block;border-radius:50%;object-fit:cover';
          icon.append(img);
        }
        menu.insertBefore(row, menu.querySelector(':scope > #l_vkify_settings'));
      }
    }
  };
  const accountChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local' || !changes.vk_user_id) return;
    owner = String(changes.vk_user_id.newValue ?? ''); sync();
  };
  return handlerFeature({
    id: 'community_sidebar_groups', name: 'Дополнительные сообщества в меню', category: 'misc',
    requiresDomLayer: true, reapplyOnUpdate: true,
    handler: {
      enable: async (value: unknown) => {
        ctx.injectScript(InjectedScript.MY_GROUPS_NAVIGATION);
        const current = ++revision;
        clean(); config = parseSidebarCommunities(value);
        owner = String((await chrome.storage.local.get('vk_user_id')).vk_user_id ?? '');
        if (current !== revision) return;
        if (!off) { off = ctx.observeChanges('community_sidebar_groups', sync); chrome.storage.onChanged.addListener(accountChanged); }
        sync();
      },
      disable: () => { revision++; off?.(); off = undefined; chrome.storage.onChanged.removeListener(accountChanged); config = null; clean(); },
    },
  });
}
