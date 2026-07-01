import { describe, expect, it } from 'vitest';
import { getVigilSnapshotEndpoint } from '../../../src/camera-manager/vigil/url';

const countOccurrences = (value: string, needle: string): number =>
  value.split(needle).length - 1;

describe('Vigil media URL composition', () => {
  it('vigil_media_url_prepends_api_vigil_exactly_once', () => {
    expect(getVigilSnapshotEndpoint('/media/clip.mp4')).toBe(
      '/api/vigil/media/clip.mp4',
    );
    expect(getVigilSnapshotEndpoint('/media/snap.png')).toBe(
      '/api/vigil/media/snap.png',
    );
  });

  it('vigil_media_url_never_builds_a_box_direct_origin', () => {
    for (const endpoint of [
      getVigilSnapshotEndpoint('/media/snap.png'),
      getVigilSnapshotEndpoint('media/nested/snap.jpg'),
    ]) {
      expect(endpoint).not.toMatch(/^[a-z][a-z0-9+.-]*:\/\//i);
      expect(endpoint).not.toMatch(/^\/\//);
      expect(endpoint.startsWith('/api/vigil/media/')).toBe(true);
    }
  });

  it('vigil_media_url_does_not_double_prepend_media_or_api_vigil', () => {
    const composed = getVigilSnapshotEndpoint('/media/clip.mp4');
    expect(countOccurrences(composed, '/api/vigil')).toBe(1);
    expect(countOccurrences(composed, '/media/')).toBe(1);
    expect(composed).not.toContain('/media/media/');

    expect(getVigilSnapshotEndpoint('/api/vigil/media/clip.mp4')).toBe(
      '/api/vigil/media/clip.mp4',
    );
  });

  it('adversarial_media_ref_stays_within_api_vigil_proxy_prefix', () => {
    for (const endpoint of [
      getVigilSnapshotEndpoint('/media/../secret'),
      getVigilSnapshotEndpoint('/media/..%2Fsecret'),
      getVigilSnapshotEndpoint('https://camera-box.invalid/secret'),
    ]) {
      const decoded = decodeURIComponent(endpoint);
      expect(endpoint.startsWith('/api/vigil/media/')).toBe(true);
      expect(decoded).not.toContain('/../');
      expect(endpoint).not.toMatch(/^[a-z][a-z0-9+.-]*:\/\//i);
    }
  });
});
