import { PROFILE_HIDING_FLAGS, profileHidingTargets } from './profile-hiding.js';
import { createCandidateIndex, type CandidateRelation } from '../core/dom/candidate-index.js';
import { perfCollector } from '../core/perf/collector.js';
import { startAdjacentStyleRelations } from './adjacent-style-relations.js';
import { CALLS_ASIDE_MENU_SELECTOR } from '../features/ads-blocking/recommendations/calls-selectors.js';

interface Rule { attribute: string; select(root: Element): Iterable<Element>; }
interface Group {
  flags: string[];
  roots: string;
  parent?: boolean;
  resolveRoot?(anchor: Element): Element | null;
  childrenOnly?: boolean;
  rules: Rule[];
}

function hasChild(element: Element, selector: string): boolean {
  return [...element.children].some(child => child.matches(selector));
}
function skeletonItem(element: Element): boolean {
  return element.matches('nav > ol > li:not([id])') && !element.querySelector('a') && !!element.querySelector(':scope > div > div');
}
function relation(attribute: string, selector: string, matches: (element: Element) => boolean): Rule {
  return { attribute, select: root => [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)].filter(matches) };
}

// VK uses the same typography classes for the title and unread count.
// The first span holds the label, followed by a badge or a separate link.
const MENU_LINK = 'nav > ol > li[id^="l_"] > a';
const MENU_LABEL = `${MENU_LINK} > span:first-of-type:not([aria-hidden]):not(.vkuiInternalCounter)`;

// Structural facts are resolved locally. Both non-subject :has() and substring
// class selectors on ancestors can invalidate a long discussion on unrelated
// mutations, even when their feature flag is absent from html.
const GROUPS: Group[] = [
  { flags: PROFILE_HIDING_FLAGS, roots: '#profile_redesigned', rules: PROFILE_HIDING_FLAGS.map(flag => ({
    attribute: 'data-vkify-profile-' + flag.replace(/^hide_/, '').replace(/_/g, '-'), select: root => profileHidingTargets(root, flag),
  })) },
  {
    flags: ['edge_sidebar', 'sidebar_right'], roots: '#page_layout', childrenOnly: true, rules: [
      { attribute: 'data-vkify-layout-body', select: root => [...root.children].filter(element => element.matches('[class*="LayoutWrapper__body"]')) },
    ],
  },
  {
    flags: ['minimalistic_sidebar'], roots: '#page_header_cont', rules: [
      relation('data-vkify-navigation-logo', '[class*="TopNavigation__logo"]', () => true),
    ],
  },
  {
    flags: ['minimalistic_sidebar', 'tile_sidebar', 'edge_sidebar', 'sidebar_with_background', 'sidebar_right', 'fixed_sidebar', 'menu_items_order', 'hide_menu_settings', 'hide_menu_counters'], roots: '#layout_sidebar', rules: [
      relation('data-vkify-menu-nav', 'nav', () => true),
      relation('data-vkify-menu-item', 'nav > ol > li[id^="l_"]', element => !!element.querySelector(':scope > a[href]')),
      relation('data-vkify-menu-label', MENU_LABEL, () => true),
      { attribute: 'data-vkify-menu-text', select: root => [...root.querySelectorAll(MENU_LABEL)].map(label => label.querySelector('div') ?? label.lastElementChild ?? label) },
      relation('data-vkify-menu-counter',
        `${MENU_LINK} .vkuiInternalCounter, ${MENU_LABEL} + span:not([aria-hidden]), ${MENU_LINK} > object[type="internal/link"] > a > span:not([aria-hidden])`,
        element => element.matches('.vkuiInternalCounter') || /^\d[\d\s]*\+?$/.test(element.textContent?.trim() ?? '')),
      relation('data-vkify-menu-settings', 'nav > ol > li[id^="l_"] > :is(button, [role="button"])', () => true),
      relation('data-vkify-menu-loaded-list', 'nav > ol', element => hasChild(element, 'li[id^="l_"]')),
      relation('data-vkify-menu-skeleton-list', 'nav > ol', element => [...element.children].some(skeletonItem)),
      relation('data-vkify-menu-skeleton-item', 'nav > ol > li:not([id])', skeletonItem),
      relation('data-vkify-menu-divider', 'div', element => hasChild(element, 'hr')),
    ],
  },
  {
    flags: ['edge_sidebar'], roots: '#profile_redesigned', rules: [
      relation('data-vkify-edge-profile-row', 'div', element => hasChild(element, '.Profile__column') && hasChild(element, '.ScrollStickyWrapper')),
    ],
  },
  {
    flags: ['block_recommendations_calls'], roots: '[data-testid="calls_aside_menu"], [role="tab"]#history',
    resolveRoot: anchor => anchor.matches('[data-testid="calls_aside_menu"]') ? anchor.parentElement : anchor.closest('section')?.parentElement ?? null,
    rules: [
      relation('data-vkify-calls-aside', 'div', element => !!element.closest('#spa_layout_content') && hasChild(element, CALLS_ASIDE_MENU_SELECTOR)),
      relation('data-vkify-calls-promo', 'section:is(.vkuiInternalTappable, .vkuiBanner__host)', element => !!element.querySelector('img') && !!element.querySelector('a[href]')),
    ],
  },
];

interface Bound { stop(): void; }

function ancestorsOf(anchor: Element): Element[] {
  const result: Element[] = [];
  for (let element = anchor.parentElement; element && document.body.contains(element); element = element.parentElement) result.push(element);
  return result;
}

interface IndexedRule extends CandidateRelation { flags: string[]; attribute: string; }
function photoSection(anchor: Element): Element | null {
  if (!/^\/photo-?\d+_\d+(?:[?#]|$)/.test(anchor.getAttribute('href') ?? '')
    || !anchor.parentElement?.hasAttribute('data-sortable-id')) return null;
  const section = anchor.closest('section');
  return section?.closest('#spa_layout_content') ? section : null;
}
function photoLayoutWidths(section: Element): Element[] {
  return [...section.querySelectorAll('.vkui-max-inline-size')].filter(element => {
    const maxInlineSize = (element as HTMLElement).style.getPropertyValue('--vkui_internal--max-inline-size');
    return maxInlineSize === '871px'
      || !!element.querySelector('h1, h2, [data-testid="community-album-comments-link"], [data-sortable-id]');
  });
}
const INDEXED_RULES: IndexedRule[] = [
  {
    flags: ['content_width', 'edge_sidebar'], attribute: 'data-vkify-photo-section',
    selector: 'a[href^="/photo"]',
    select: anchor => {
      const section = photoSection(anchor);
      return section ? [section] : [];
    },
  },
  {
    flags: ['content_width', 'edge_sidebar'], attribute: 'data-vkify-photo-grid-width',
    selector: 'a[href^="/photo"]',
    select: anchor => photoSection(anchor)
      ? ancestorsOf(anchor).filter(el => el.matches('.vkui-max-inline-size') && !!el.closest('#spa_layout_content'))
      : [],
  },
  {
    flags: ['content_width', 'edge_sidebar'], attribute: 'data-vkify-photo-layout-width',
    selector: 'a[href^="/photo"]',
    select: anchor => {
      const section = photoSection(anchor);
      return section ? photoLayoutWidths(section) : [];
    },
  },
  { flags: ['communities_swap_columns'], attribute: 'data-vkify-has-group-tabs', selector: '#group_tabs', select: ancestorsOf },
  { flags: ['communities_swap_columns'], attribute: 'data-vkify-has-community-cover', selector: '[data-testid="communityheader_cover"]', select: ancestorsOf },
  {
    flags: ['hide_feed_right_column'], attribute: 'data-vkify-feed-menu-column', selector: 'section[role="navigation"]',
    context: anchor => anchor.closest('#spa_layout_content') ?? ancestorsOf(anchor).reverse().find(element => element.matches('[class*="vkuiInternalSplitCol--"]')) ?? anchor,
    select: anchor => {
      if (!['photos', 'friends', 'search', 'likes'].every(id => !!anchor.querySelector(`#${id}`))) return [];
      const ancestors = ancestorsOf(anchor);
      const column = ancestors.find(element => element.parentElement?.closest('#spa_layout_content')
        && [...element.parentElement.children].some(child => child !== element && child.matches('[role="main"]')));
      return column ? [column] : ancestors.filter(element => element.matches('[class*="vkuiInternalSplitCol--"]'));
    },
  },
];

function bind(root: Element, rules: Rule[], childrenOnly = false): Bound {
  const marked = rules.map(() => new Set<Element>());
  const update = (): void => {
    if (import.meta.env?.DEV) perfCollector.countDebug('styleRelations.updates');
    // Query all relations before writing their markers. These are selector
    // queries, not layout/style reads; own markers aren't observed below.
    const next = rules.map(rule => new Set(rule.select(root)));
    rules.forEach((rule, i) => {
      for (const element of marked[i]) if (!next[i].has(element)) {
        element.removeAttribute(rule.attribute);
        if (import.meta.env?.DEV) perfCollector.countDebug('styleRelations.writes');
      }
      for (const element of next[i]) if (!element.hasAttribute(rule.attribute)) {
        element.setAttribute(rule.attribute, '');
        if (import.meta.env?.DEV) perfCollector.countDebug('styleRelations.writes');
      }
      marked[i] = next[i];
    });
  };
  // MutationObserver already batches a DOM commit. Resolve structural facts
  // in its microtask, before paint, without waiting for an extra frame.
  const observer = new MutationObserver(records => {
    if (!childrenOnly || records.some(record => record.type === 'childList'
      ? record.target === root : record.target.parentNode === root)) update();
  });
  observer.observe(root, {
    childList: true, subtree: true, attributes: true, characterData: true,
    attributeFilter: ['class', 'id', 'data-testid', 'href', 'role', 'aria-hidden', 'aria-label', 'src'],
  });
  update();
  return { stop: () => {
    observer.disconnect();
    rules.forEach((rule, i) => { for (const element of marked[i]) element.removeAttribute(rule.attribute); });
  } };
}

/** Owns local structural markers for the enabled CSS features; no polling. */
export function startStyleRelations(): () => void {
  const stopAdjacent = startAdjacentStyleRelations();
  const html = document.documentElement;
  const index = createCandidateIndex();
  const active = new Map<Group | IndexedRule, () => void>();
  const reconcile = (): void => {
    for (const group of [...GROUPS, ...INDEXED_RULES]) {
      const enabled = group.flags.some(flag => html.hasAttribute(`data-vkify-${flag}`));
      if (enabled && !active.has(group)) {
        if ('roots' in group) {
          const bound = new Map<Element, Bound>();
          active.set(group, index.add({
            selector: group.roots,
            context: anchor => group.resolveRoot?.(anchor) ?? anchor,
            select: anchor => {
              const root = group.resolveRoot ? group.resolveRoot(anchor) : group.parent ? anchor.parentElement : anchor;
              return root ? [root] : [];
            },
          }, roots => {
            for (const [root, state] of bound) if (!roots.has(root)) { state.stop(); bound.delete(root); }
            for (const root of roots) if (!bound.has(root)) bound.set(root, bind(root, group.rules, group.childrenOnly));
          }));
        } else {
          let marked = new Set<Element>();
          active.set(group, index.add(group, elements => {
            for (const element of marked) if (!elements.has(element)) element.removeAttribute(group.attribute);
            for (const element of elements) if (!marked.has(element)) element.setAttribute(group.attribute, '');
            marked = new Set(elements);
          }));
        }
      }
      if (!enabled && active.has(group)) { active.get(group)!(); active.delete(group); }
    }
  };
  const flags = new MutationObserver(reconcile);
  flags.observe(html, { attributes: true, attributeFilter: [...new Set([...GROUPS, ...INDEXED_RULES].flatMap(group => group.flags))].map(flag => `data-vkify-${flag}`) });
  reconcile();
  return () => {
    stopAdjacent();
    flags.disconnect();
    for (const stop of active.values()) stop();
    active.clear();
  };
}
