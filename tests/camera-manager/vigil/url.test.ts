import { describe, expect, it } from 'vitest';
import {
  getVigilMediaIdentifier,
  getVigilSnapshotEndpoint,
} from '../../../src/camera-manager/vigil/url';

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
    expect(getVigilSnapshotEndpoint('/media/cow_shed/obs.png')).toBe(
      '/api/vigil/media/cow_shed/obs.png',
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
    expect(getVigilSnapshotEndpoint('/api/vigil/media/cow_shed/obs.png')).toBe(
      '/api/vigil/media/cow_shed/obs.png',
    );
  });

  it('adversarial_media_ref_stays_within_api_vigil_proxy_prefix', () => {
    for (const endpoint of [
      getVigilSnapshotEndpoint('/media/../secret'),
      getVigilSnapshotEndpoint('/media/..%2Fsecret'),
      getVigilSnapshotEndpoint('https://camera-box.invalid/secret'),
      getVigilSnapshotEndpoint(
        '//user:pass@camera-box.invalid/media/cow_shed/obs.png?token=secret',
      ),
    ]) {
      const decoded = decodeURIComponent(endpoint);
      expect(endpoint.startsWith('/api/vigil/media/')).toBe(true);
      expect(decoded).not.toContain('/../');
      expect(endpoint).not.toMatch(/^[a-z][a-z0-9+.-]*:\/\//i);
      expect(decoded).not.toContain('user:pass');
      expect(decoded).not.toContain('camera-box.invalid');
    }
    expect(
      getVigilSnapshotEndpoint(
        '//user:pass@camera-box.invalid/media/cow_shed/obs.png?token=secret',
      ),
    ).toBe('/api/vigil/media/cow_shed/obs.png');
  });

  it('clip_media_identifier_uses_same_proxy_safe_path_policy', () => {
    for (const identifier of [
      getVigilMediaIdentifier('/media/../secret.mp4'),
      getVigilMediaIdentifier('/media/..%2Fsecret.mp4'),
      getVigilMediaIdentifier(
        'rtsp://user:pass@camera-box.invalid/archive/clip.mp4',
      ),
      getVigilMediaIdentifier(
        '//user:pass@camera-box.invalid/media/cow_shed/clip.mp4?token=secret',
      ),
    ]) {
      const decoded = decodeURIComponent(identifier);
      expect(decoded).not.toContain('/../');
      expect(decoded).not.toContain('rtsp://');
      expect(decoded).not.toContain('user:pass');
      expect(decoded).not.toContain('camera-box.invalid');
    }
    expect(getVigilMediaIdentifier('/media/clip-1.mp4')).toBe('clip-1.mp4');
    expect(getVigilMediaIdentifier('/media/cow_shed/clip-1.mp4')).toBe(
      'cow_shed/clip-1.mp4',
    );
    expect(
      getVigilMediaIdentifier(
        '//user:pass@camera-box.invalid/media/cow_shed/clip.mp4?token=secret',
      ),
    ).toBe('cow_shed/clip.mp4');
  });
});
