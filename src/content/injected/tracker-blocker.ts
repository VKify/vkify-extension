import { applyInitialSettings } from './initial-settings.js';
import { isVideoAdApiRequest, emptyVideoAdResponse, filterVideoPremium, videoApiMethod } from './utils/video-ad-request.js';
import { interceptFeedPrefetch } from './feed-prefetch.js';
import { registerRequestHook, registerResponseHook } from '../../shared/utils/fetch-hooks.js';
import { isTrackerUrl } from '../../shared/tracker-url.js';
import { isMediaAdUrl, mediaAdContext } from './utils/media-ad-kind.js';
import { finishLoadedVideoAds } from './utils/video-ad-fallback.js';

(function () {
  'use strict';

  if ((window as Window & { __vkifyTrackerBlocker?: boolean }).__vkifyTrackerBlocker) return;
  (window as Window & { __vkifyTrackerBlocker?: boolean }).__vkifyTrackerBlocker = true;

  let blockTrackers = false;
  let blockMusicAds = false;
  let blockVideoAds = false;
  let blockDisplayAds = false;
  let stopPremiumPrefetch: (() => void) | undefined;
  let videoAdTimer: ReturnType<typeof setInterval> | undefined;
  type BlockKind = 'tracker' | 'ad' | 'video-ad' | 'display-ad';

  function getDomain(url: string): string {
    try {
      const href = url.startsWith('//') ? 'https:' + url : url;
      return new URL(href).hostname || url.slice(0, 50);
    } catch {
      const slash = url.indexOf('/');
      return (slash > 0 ? url.slice(0, slash) : url).slice(0, 50);
    }
  }

  function dispatchBlocked(url: string, kind: BlockKind): void {
    const domain = getDomain(url);
    window.dispatchEvent(new CustomEvent('vkify:blocked', {
      detail: kind !== 'tracker'
        ? { kind: 'ad', domain, url, detail: kind === 'display-ad' ? 'Баннерная реклама · сетевой запрос' : kind === 'video-ad' ? 'Видеореклама · сетевой запрос' : 'Аудиореклама · сетевой запрос', method: 'network', section: kind === 'display-ad' ? 'block_feed_ads_api' : kind === 'video-ad' ? 'block_recommendations_video' : 'block_music_ads' }
        : { kind, domain, url, method: 'network' },
    }));
  }

  function reportPremium(method: string): void {
    window.dispatchEvent(new CustomEvent('vkify:blocked', { detail: {
      kind: 'ad', domain: 'VK API · Premium', method: 'api', section: 'block_recommendations_video',
      detail: 'Предложение Premium', trigger: method,
    } }));
  }

  function getBlockKind(url: string): BlockKind | null {
    if (!url || typeof url !== 'string') return null;
    let parsed: URL;
    try { parsed = new URL(url, location.href); } catch { return null; }
    if (parsed.hostname === 'ad.mail.ru' && /^\/adq(?:\/|$)/.test(parsed.pathname)) {
      return blockDisplayAds ? 'display-ad' : null;
    }
    const isAudioAd = isMediaAdUrl(parsed);
    // Music ads are an independent setting: disabling it must not be silently
    // overridden just because these domains also appear in the tracker list.
    if (isAudioAd) {
      if (mediaAdContext() === 'video') {
        // Keep the SDK and its auth bridge available: an empty campaign response
        // lets VK end the ad break instead of failing while loading the SDK.
        const path = parsed.pathname;
        if (/\/(?:static|dist)\//.test(path)) return null;
        return blockVideoAds ? 'video-ad' : null;
      }
      return blockMusicAds ? 'ad' : null;
    }
    if (!blockTrackers) return null;
    return isTrackerUrl(parsed) ? 'tracker' : null;
  }

  function isBlocked(url: string): boolean {
    return getBlockKind(url) !== null;
  }

  function reportBlocked(url: string): void {
    const kind = getBlockKind(url);
    if (kind) dispatchBlocked(url, kind);
  }

  const originalSendBeacon = navigator.sendBeacon;
  const originalWebSocket = window.WebSocket;
  const originalMediaSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  const originalSourceSrc = Object.getOwnPropertyDescriptor(HTMLSourceElement.prototype, 'src');
  const originalScriptSrc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
  const originalImageSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  const originalFrameSrc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  const originalSetAttribute = Element.prototype.setAttribute;
  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSend = XMLHttpRequest.prototype.send;

  const unregisterFetchHook = registerRequestHook((url) => {
    if (blockVideoAds && isVideoAdApiRequest(url)) {
      dispatchBlocked(url, 'video-ad');
      return emptyVideoAdResponse();
    }
    const kind = getBlockKind(url);
    if (kind) {
      dispatchBlocked(url, kind);
      return kind !== 'tracker'
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: new Headers({ 'Content-Type': 'application/json' }),
          });
    }
    return null;
  });

  const batchBodies = new WeakMap<Request, string>();
  const unregisterPremiumRequest = registerRequestHook(async (url, input, init) => {
    if (videoApiMethod(url) === 'batch.call' && input instanceof Request && !init?.body)
      batchBodies.set(input, await input.clone().text());
    return undefined;
  });
  const unregisterPremiumResponse = registerResponseHook(async (url, response, input, init) => {
    const method = videoApiMethod(url);
    if (!blockVideoAds || !response.ok || !['video.getUserInfo', 'video.getSnackBarInfo', 'batch.call'].includes(method ?? '')) return response;
    const data = await response.clone().json();
    if (!blockVideoAds) return response;
    let changed = false;
    if (method === 'batch.call') {
      const body = init?.body ?? (input instanceof Request ? batchBodies.get(input) : undefined);
      if (typeof body !== 'string') return response;
      const requests = JSON.parse(body)?.requests;
      if (!Array.isArray(requests) || !Array.isArray(data?.responses)) return response;
      const methods = new Map(requests.map(item => [String(item?.id), item?.method]));
      for (const item of data.responses) changed = filterVideoPremium(methods.get(String(item?.id)), item?.body?.response) || changed;
    } else changed = filterVideoPremium(method!, data?.response);
    if (!changed) return response;
    reportPremium(method!);
    const headers = new Headers(response.headers);
    headers.delete('content-length'); headers.delete('content-encoding');
    return new Response(JSON.stringify(data), { status: response.status, statusText: response.statusText, headers });
  });

  const patchedSendBeacon = function (url: string, data?: BodyInit | null): boolean {
      const kind = getBlockKind(url);
      if (kind) { dispatchBlocked(url, kind); return true; }
      return originalSendBeacon.call(navigator, url, data);
  };
  if (navigator.sendBeacon) {
    navigator.sendBeacon = patchedSendBeacon;
  }

  const patchedWebSocket = function (url: string, protocols?: string | string[]) {
    const kind = getBlockKind(url);
    if (kind) {
      dispatchBlocked(url, kind);
      return {
        send: function () {},
        close: function () {},
        addEventListener: function () {},
        removeEventListener: function () {},
        dispatchEvent: function () { return true; },
        readyState: 3,
        url,
        bufferedAmount: 0,
        extensions: '',
        protocol: '',
        binaryType: 'blob' as BinaryType,
        onopen: null,
        onclose: null,
        onmessage: null,
        onerror: null,
        CONNECTING: 0,
        OPEN: 1,
        CLOSING: 2,
        CLOSED: 3,
      } as unknown as WebSocket;
    }
    return protocols ? new originalWebSocket(url, protocols) : new originalWebSocket(url);
  } as unknown as typeof WebSocket;
  window.WebSocket = patchedWebSocket;

  (window.WebSocket as unknown as Record<string, unknown>).prototype = originalWebSocket.prototype;
  (window.WebSocket as unknown as Record<string, unknown>).CONNECTING = originalWebSocket.CONNECTING;
  (window.WebSocket as unknown as Record<string, unknown>).OPEN      = originalWebSocket.OPEN;
  (window.WebSocket as unknown as Record<string, unknown>).CLOSING   = originalWebSocket.CLOSING;
  (window.WebSocket as unknown as Record<string, unknown>).CLOSED    = originalWebSocket.CLOSED;

  const guardDescriptor = (
    prototype: object,
    original: PropertyDescriptor | undefined,
  ): PropertyDescriptor | null => {
    if (!original) return null;
    const patched: PropertyDescriptor = {
      ...original,
      set: function (this: Element, value: string) {
        const kind = getBlockKind(value);
        if (kind) {
          dispatchBlocked(value, kind);
          // A local invalid media resource raises a real media error. Leaving src
          // empty can leave the advertising SDK waiting indefinitely for readiness.
          original.set?.call(this, kind === 'video-ad' && this instanceof HTMLMediaElement
            ? 'data:video/mp4;base64,' : '');
        } else original.set?.call(this, value);
      },
    };
    Object.defineProperty(prototype, 'src', patched);
    return patched;
  };
  const patchedMediaSrc = guardDescriptor(HTMLMediaElement.prototype, originalMediaSrc);
  const patchedSourceSrc = guardDescriptor(HTMLSourceElement.prototype, originalSourceSrc);
  const patchedScriptSrc = guardDescriptor(HTMLScriptElement.prototype, originalScriptSrc);
  const patchedImageSrc = guardDescriptor(HTMLImageElement.prototype, originalImageSrc);
  const patchedFrameSrc = guardDescriptor(HTMLIFrameElement.prototype, originalFrameSrc);

  const resourceTags = new Set(['SCRIPT', 'AUDIO', 'VIDEO', 'SOURCE', 'IFRAME', 'IMG']);
  const patchedSetAttribute = function (this: Element, qualifiedName: string, value: string): void {
    if (qualifiedName.toLowerCase() === 'src' && resourceTags.has(this.tagName) && isBlocked(value)) {
      reportBlocked(value);
      originalSetAttribute.call(this, qualifiedName, getBlockKind(value) === 'video-ad' && this instanceof HTMLMediaElement
        ? 'data:video/mp4;base64,' : '');
      return;
    }
    originalSetAttribute.call(this, qualifiedName, value);
  };
  Element.prototype.setAttribute = patchedSetAttribute;

  const patchedXHROpen = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: [boolean?, string?, string?]
  ): void {
    (this as XMLHttpRequest & { _vkifyTrackerUrl?: string })._vkifyTrackerUrl = url.toString();
    originalXHROpen.apply(this, [method, url, ...rest] as Parameters<typeof originalXHROpen>);
  };
  const patchedXHRSend = function (
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const self = this as XMLHttpRequest & { _vkifyTrackerUrl?: string };
    const url = self._vkifyTrackerUrl ?? '';
    const kind = getBlockKind(url);
    if (kind) {
      dispatchBlocked(url, kind);
      queueMicrotask(() => self.abort());
      return;
    }
    originalXHRSend.call(this, body);
  };
  XMLHttpRequest.prototype.open = patchedXHROpen;
  XMLHttpRequest.prototype.send = patchedXHRSend;

  function neutralizeResourceNode(node: Node): void {
    if (!(node instanceof Element)) return;
    // Parser-created images may already have loaded. Only src setters can prevent
    // their request here; don't misreport removing a loaded pixel as a network block.
    if (node.tagName === 'IMG') return;
    const elements = resourceTags.has(node.tagName)
      ? [node]
      : Array.from(node.querySelectorAll(
          'script[src], audio[src], video[src], source[src], iframe[src]',
        ));
    for (const element of elements) {
      const src = element.getAttribute('src') ?? '';
      if (!isBlocked(src)) continue;
      reportBlocked(src);
      originalSetAttribute.call(element, 'src', getBlockKind(src) === 'video-ad' && element instanceof HTMLMediaElement
        ? 'data:video/mp4;base64,' : '');
      if (element instanceof HTMLMediaElement) {
        try { element.pause(); } catch { /* ignore */ }
      }
    }
  }

  function neutralizeGlobals(): void {
    if (!blockTrackers) return;

    const analyticsFunctions = [
      'sendStats', 'trackEvent', 'logEvent', 'reportStats',
      'collectStats', 'gatherStats', 'reportError',
      'trackPageView', 'trackClick', 'trackScroll', 'trackHover',
    ];

    analyticsFunctions.forEach(funcName => {
      try {
        if ((window as unknown as Record<string, unknown>)[funcName]) {
          (window as unknown as Record<string, unknown>)[funcName] = function () { return null; };
        }
      } catch { /* ignore */ }
    });

    const analyticsObjects = [
      'vkStats', 'vkAnalytics', 'statsMeta', 'performance_observers',
      'sentry', 'error_monitoring', 'akashi', 'metrika',
      'VKAnalytics', 'VKStats', 'VKMetrics', 'VKTracker',
    ];

    analyticsObjects.forEach(obj => {
      try {
        if ((window as unknown as Record<string, unknown>)[obj])
          delete (window as unknown as Record<string, unknown>)[obj];
      } catch { /* ignore */ }
    });

    try {
      const w = window as unknown as Record<string, unknown>;
      if (w['_tmr'] && (typeof w['_tmr'] === 'object' || typeof w['_tmr'] === 'function')) {
        // VK's runtime keeps calling these methods even after tracker requests
        // are blocked. Preserve the object contract instead of replacing it
        // with an incomplete stub (which broke activity()/beat()).
        const tmr = w['_tmr'] as Record<string, unknown>;
        tmr.push = function () {};
        tmr.activity = function () {};
        tmr.beat = function () {};
        tmr.getCounters = function () { return []; };
      }
      if (w['ym'])   w['ym']   = function () {};
      if (w['gtag']) w['gtag'] = function () {};
      if (w['ga'])   w['ga']   = function () {};
      if (w['fbq'])  w['fbq']  = function () {};
    } catch { /* ignore */ }

    try {
      const w = window as unknown as Record<string, { Retargeting?: Record<string, unknown> }>;
      if (w.VK?.Retargeting) {
        w.VK.Retargeting = { Init: function () {}, Hit: function () {}, Event: function () {}, Add: function () {} };
      }
    } catch { /* ignore */ }
  }

  // Watch for dynamically injected scripts and re-neutralize globals.
  // The observer is started/stopped together with blockTrackers so it doesn't
  // run pointlessly when the feature is disabled.
  const _globalsObserver = new MutationObserver((mutations) => {
    let sawScript = false;
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        neutralizeResourceNode(node);
        if ((node as Element).tagName === 'SCRIPT') sawScript = true;
      }
    }
    if (sawScript) setTimeout(neutralizeGlobals, 50);
  });

  const handleSettingsUpdate = (event: Event): void => {
    const detail = (event as CustomEvent).detail;
    if (!detail) return;
    if (typeof detail.block_trackers === 'boolean') {
      blockTrackers = detail.block_trackers;
      if (blockTrackers) {
        neutralizeGlobals();
      }
    }
    if (typeof detail.block_music_ads === 'boolean') blockMusicAds = detail.block_music_ads;
    if (typeof detail.block_feed_ads_api === 'boolean') blockDisplayAds = detail.block_feed_ads_api;
    if (typeof detail.block_recommendations_video === 'boolean') {
      blockVideoAds = detail.block_recommendations_video;
      stopPremiumPrefetch?.(); stopPremiumPrefetch = undefined;
      if (blockVideoAds) stopPremiumPrefetch = interceptFeedPrefetch(window, entry => {
        if (filterVideoPremium(entry.method, entry.response)) reportPremium(entry.method);
      });
      if (videoAdTimer) clearInterval(videoAdTimer);
      videoAdTimer = undefined;
      if (blockVideoAds) {
        const finish = () => mediaAdContext() === 'video' && finishLoadedVideoAds(url => window.dispatchEvent(new CustomEvent('vkify:blocked', {
          detail: { kind: 'ad', domain: getDomain(url), url, detail: 'Видеореклама · завершена загруженная вставка', method: 'dom', section: 'block_recommendations_video' },
        })));
        finish();
        videoAdTimer = setInterval(finish, 1000);
      }
    }
    if (blockTrackers || blockMusicAds || blockVideoAds || blockDisplayAds) {
      _globalsObserver.observe(document.documentElement, { childList: true, subtree: true });
    } else {
      _globalsObserver.disconnect();
    }
  };
  window.addEventListener('vkify-update-settings', handleSettingsUpdate);

  const handleDestroy = (event: MessageEvent): void => {
    if (event.source !== window || event.data?.type !== 'VKIFY_DESTROY') return;
    unregisterFetchHook();
    unregisterPremiumRequest(); unregisterPremiumResponse(); stopPremiumPrefetch?.();
    if (videoAdTimer) clearInterval(videoAdTimer);
    _globalsObserver.disconnect();
    window.removeEventListener('vkify-update-settings', handleSettingsUpdate);
    window.removeEventListener('message', handleDestroy);
    if (navigator.sendBeacon === patchedSendBeacon) navigator.sendBeacon = originalSendBeacon;
    if (window.WebSocket === patchedWebSocket) window.WebSocket = originalWebSocket;
    if (Element.prototype.setAttribute === patchedSetAttribute) {
      Element.prototype.setAttribute = originalSetAttribute;
    }
    if (XMLHttpRequest.prototype.open === patchedXHROpen) XMLHttpRequest.prototype.open = originalXHROpen;
    if (XMLHttpRequest.prototype.send === patchedXHRSend) XMLHttpRequest.prototype.send = originalXHRSend;
    const restoreDescriptor = (
      prototype: object,
      original: PropertyDescriptor | undefined,
      patched: PropertyDescriptor | null,
    ): void => {
      const current = Object.getOwnPropertyDescriptor(prototype, 'src');
      if (original && patched && current?.get === patched.get && current?.set === patched.set) {
        Object.defineProperty(prototype, 'src', original);
      }
    };
    restoreDescriptor(HTMLMediaElement.prototype, originalMediaSrc, patchedMediaSrc);
    restoreDescriptor(HTMLSourceElement.prototype, originalSourceSrc, patchedSourceSrc);
    restoreDescriptor(HTMLScriptElement.prototype, originalScriptSrc, patchedScriptSrc);
    restoreDescriptor(HTMLImageElement.prototype, originalImageSrc, patchedImageSrc);
    restoreDescriptor(HTMLIFrameElement.prototype, originalFrameSrc, patchedFrameSrc);
    blockTrackers = false;
    blockMusicAds = false;
    blockVideoAds = false;
    blockDisplayAds = false;
    delete (window as Window & { __vkifyTrackerBlocker?: boolean }).__vkifyTrackerBlocker;
  };
  window.addEventListener('message', handleDestroy);

  applyInitialSettings();
  window.dispatchEvent(new CustomEvent('vkify-script-ready', {
    detail: { name: 'tracker-blocker' },
  }));
})();
