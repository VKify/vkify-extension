import { expect, it } from 'vitest';
import { isExtensionExcludedHost } from './host-scope.js';

it.each(['ads.vk.ru', 'ADS.VK.RU', 'static.ads.vk.ru'])('excludes the ads VK host: %s', host => {
  expect(isExtensionExcludedHost(host)).toBe(true);
});

it.each(['vk.ru', 'vkvideo.ru', 'ads.vk.com', 'notads.vk.ru'])('keeps other hosts active: %s', host => {
  expect(isExtensionExcludedHost(host)).toBe(false);
});
