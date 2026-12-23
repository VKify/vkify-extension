import { sendMessage } from '@/shared/messaging.js';
import { decodeHtmlEntities } from '@/content/utils/decode-html-entities.js';

const cache = new Map<string, Promise<string>>();

/** Album is release metadata, never a user's playlist or the audio's add date. */
export function apiAlbum(value: unknown, trackId: string): string {
  const raw = value as { response?: unknown; items?: unknown } | null;
  const data = raw?.response ?? value;
  const items = Array.isArray(data) ? data : (data as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return '';
  const track = items.find(item => item && `${item.owner_id}_${item.id}` === trackId);
  return typeof track?.album?.title === 'string' ? decodeHtmlEntities(track.album.title).trim().slice(0, 300) : '';
}

export async function resolveAlbum(trackId: string): Promise<string> {
  if (!/^-?\d+_\d+$/.test(trackId)) return '';
  let pending = cache.get(trackId);
  if (!pending) {
    pending = sendMessage({ type: 'VK_API_CALL', method: 'audio.getById', params: { audios: trackId } })
      .then(result => result?.success ? apiAlbum(result.data, trackId) : '').catch(() => '');
    if (cache.size >= 300) cache.delete(cache.keys().next().value!);
    cache.set(trackId, pending);
    // Permission and transient errors must be retryable on a later download.
    void pending.then(album => { if (!album && cache.get(trackId) === pending) cache.delete(trackId); });
  }
  return pending;
}
