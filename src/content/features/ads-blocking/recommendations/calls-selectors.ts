/** Identify rotating calls promos by sidebar context and the clickable banner component. */
export const CALLS_ASIDE_MENU_SELECTOR = '[data-testid="calls_aside_menu"], section.vkuiInternalGroup:has([role="tab"]#history):has([role="tab"]#scheduled):has([role="tab"]#records)';
// Native CSS forbids nesting :has(). Keep the menu's tab checks on the aside.
const CALLS_ASIDE_SELECTORS = [
  'div:has(> [data-testid="calls_aside_menu"])',
  'div' + ['history', 'scheduled', 'records'].map(id => `:has(> section.vkuiInternalGroup [role="tab"]#${id})`).join(''),
];
export const CALLS_PROMO_SELECTOR = CALLS_ASIDE_SELECTORS.map(aside =>
  `#spa_layout_content ${aside} > section:is(.vkuiInternalTappable, .vkuiBanner__host):has(img):has(a[href])`,
).join(', ');
