/** Identify rotating calls promos by sidebar context and the clickable banner component. */
export const CALLS_ASIDE_MENU_SELECTOR = '[data-testid="calls_aside_menu"], section.vkuiInternalGroup:has([role="tab"]#history):has([role="tab"]#scheduled):has([role="tab"]#records)';
export const CALLS_PROMO_SELECTOR = CALLS_ASIDE_MENU_SELECTOR.split(', ').map(menu =>
  `#spa_layout_content div:has(> ${menu}) > section:is(.vkuiInternalTappable, .vkuiBanner__host):has(img):has(a[href])`,
).join(', ');
