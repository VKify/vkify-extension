// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { apiAlbum } from './album.js';
import { buildFilename } from './settings.js';
import { buildId3Tag } from './id3.js';

it('uses only matching audio release metadata and handles unavailable albums', () => {
  expect(apiAlbum([{ id: 2, owner_id: 1, album: { title: 'Release &amp; More' } }], '1_2')).toBe('Release & More');
  expect(apiAlbum({ response: [{ id: 2, owner_id: 1, album: { title: 'Wrong' } }] }, '1_3')).toBe('');
  expect(apiAlbum([{ id: 2, owner_id: 1, date: 1700000 }], '1_2')).toBe('');
  expect(buildFilename('Artist', 'Track', 'artist_title_album', 'Release')).toBe('Artist - Track - Release');
  expect(buildFilename('Artist', 'Track', 'artist_title_album')).toBe('Artist - Track');
  expect(buildFilename('Artist', 'Track', 'album_artist_title', 'Release')).toBe('Release - Artist - Track');
  expect(new TextDecoder('latin1').decode(buildId3Tag({ artist: 'Artist', title: 'Track', album: 'Release' }))).toContain('TALB');
});
