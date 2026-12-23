import { getAdsBlockingContext } from './features/ads-blocking/shared.js';
import { startCatalogVisibilityEarly } from './features/hiding/catalog-api-feature.js';
import { installExtApi } from '../shared/ext-api.js';
import { startFeedApiEarly } from './features/ads-blocking/feed-api-early.js';
import { startCommunityCatalogEarly } from './features/ads-blocking/community-catalog-early.js';
import { startFriendsSuggestionsEarly } from './features/hiding/friends/suggestions-early.js';
import { startMediaAdsEarly } from './features/ads-blocking/media-ads-early.js';
import { startVideoCardFramesEarly } from './features/center/video/card-frames-loader.js';
import { initI18n } from './i18n/index.js';
import { VKifyApp } from './core/app.js';
import { startThemeSync, stopThemeSync } from './services/theme-sync.js';
import { applyCssMarkersFromMirror } from './core/css-marker-mirror.js';
import { applyInjectedCssFromMirror } from './core/injected-css-mirror.js';
import { applyThemeFromMirror, reconcileThemeEarlyFromStorage } from './features/appearance/theme/mirror.js';
import { applyFontLinkFromMirror } from './features/appearance/font/index.js';
import { applyCustomLogoFromMirror, reconcileCustomLogoEarlyFromStorage } from './features/appearance/layout/custom-logo-early.js';
import { isExtensionExcludedHost } from '../shared/constants/host-scope.js';

declare global {
  interface Window {
    __VKify_debug?: VKifyApp;
  }
}

if (isExtensionExcludedHost()) {
  // Static CSS is still declared by the manifest on matching VK hosts.
  // Remove mirrored extension state before it can affect the page.
  for (const attribute of [...document.documentElement.attributes]) {
    if (attribute.name.startsWith('data-vkify-')) document.documentElement.removeAttribute(attribute.name);
  }
  document.querySelectorAll('style[id^="vkify-"]').forEach(style => style.remove());
} else {
// Apply everything CSS-related synchronously, before first paint, from the
// localStorage mirrors — so feature CSS, dynamically-injected CSS (width, offset,
// avatar radius, fonts, image background) and the custom theme all take effect
// instantly with no flash. The authoritative reconcile against chrome.storage
// happens later inside app.init(). Must run first, at document_start. See
// core/css-marker-mirror.ts, core/injected-css-mirror.ts,
// features/appearance/theme/mirror.ts.
applyCssMarkersFromMirror();
applyInjectedCssFromMirror();
applyThemeFromMirror();
applyCustomLogoFromMirror();
applyFontLinkFromMirror();

installExtApi(); // cross-browser chrome/browser normalisation — before any chrome.* call

// Язык контента = настройка `language` из chrome.storage (та же, что в попапе).
// Читает и подписывается на изменения; синхронно доступен из localStorage-зеркала
// `vkify_lang` уже при загрузке модуля i18n. См. content/i18n/index.ts.
initI18n();

// Ранний авторитетный reconcile темы из chrome.storage (асинхронный, но на
// миллисекунды, не до DOMContentLoaded). Закрывает per-origin-дыру зеркала:
// на vkvideo.ru (вкладка обычно закрыта → localStorage-зеркало устаревшее)
// тема раньше приезжала только после полного init(). См. theme/mirror.ts.
reconcileThemeEarlyFromStorage();
reconcileCustomLogoEarlyFromStorage();

const app = new VKifyApp();
const adsContext = getAdsBlockingContext();
startFeedApiEarly();
startCommunityCatalogEarly();
startFriendsSuggestionsEarly();
startMediaAdsEarly();
startCatalogVisibilityEarly();
startVideoCardFramesEarly();

// Синхронизация схемы VK → chrome.storage (для темы попапа «Как в ВК»).
// Не зависит от инициализации фич; сам дожидается готовности DOM.
startThemeSync();

// After the extension is reloaded/updated/disabled, any content script already
// injected into an open VK tab becomes orphaned: every chrome.* call from a
// still-registered listener / MutationObserver / timer throws
// "Extension context invalidated". Chrome offers no way to un-inject the dead
// script, so the only correct behaviour is to go silent and stop working.
//
// content/index.ts previously only guarded app.init(); any post-init callback
// that threw produced an uncaught console error on every extension reload
// (e.g. content.js:… "Extension context invalidated"). This mirrors the
// background SW's global handler. Hunting the single throwing callsite is
// futile — dozens of async callbacks may be first to fire after invalidation;
// a top-level suppressor that also tears the instance down covers them all.
const BENIGN_LIFECYCLE_ERRORS = [
  'Extension context invalidated',
  'Receiving end does not exist',
  'message port closed',
];

function isBenignLifecycleError(value: unknown): boolean {
  const msg = typeof value === 'string'
    ? value
    : (value as { message?: string } | null | undefined)?.message;
  return !!msg && BENIGN_LIFECYCLE_ERRORS.some(s => msg.includes(s));
}

function handleOrphaned(): void {
  // Disconnects observers, removes listeners, clears timers so the dead
  // instance cannot keep throwing on the next tick. Idempotent.
  adsContext.stop();
  try { app.cleanup(); } catch { /* already torn down */ }
  try { stopThemeSync(); } catch { /* already torn down */ }
}

// Only suppress OUR lifecycle errors — vk.ru page code cannot produce the
// "Extension context invalidated" string, so real page errors still surface.
window.addEventListener('error', (event) => {
  if (isBenignLifecycleError(event.error) || isBenignLifecycleError(event.message)) {
    event.preventDefault();
    handleOrphaned();
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (isBenignLifecycleError(event.reason)) {
    event.preventDefault();
    handleOrphaned();
  }
});

const safeInit = (): void => {
  app.init().catch((err: unknown) => {
    if (!isBenignLifecycleError(err)) {
      console.error('[VKify] Init error:', err);
    }
  });
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', safeInit);
} else {
  safeInit();
}

if (import.meta.env.DEV) {
  window.__VKify_debug = app;
}
}
