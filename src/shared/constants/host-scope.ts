/** Hosts where VKify must stay completely inactive. */
export function isExtensionExcludedHost(hostname: string = location.hostname): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host === 'ads.vk.ru' || host.endsWith('.ads.vk.ru');
}
