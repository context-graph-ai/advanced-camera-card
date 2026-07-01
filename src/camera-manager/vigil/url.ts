export const VIGIL_MEDIA_PROXY_PREFIX = '/api/vigil/media/';

export const getVigilMediaIdentifier = (mediaRef: string): string => {
  const raw = mediaRef.trim();
  let path = raw;
  try {
    path = raw.startsWith('//')
      ? new URL(raw, 'http://vigil.invalid').pathname
      : new URL(raw).pathname;
  } catch {
    path = raw.split(/[?#]/u)[0];
  }

  const withoutProxy = path.replace(/^\/?api\/vigil\/media\//u, '');
  const withoutMediaPrefix = withoutProxy.replace(/^\/?media\//u, '');

  let decoded = withoutMediaPrefix;
  try {
    decoded = decodeURIComponent(withoutMediaPrefix);
  } catch {
    decoded = withoutMediaPrefix;
  }

  const safeSegments = decoded
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*\/?/iu, '')
    .split(/[\\/]/u)
    .filter((part) => part && part !== '.' && part !== '..');

  return safeSegments.length
    ? safeSegments.map((segment) => encodeURIComponent(segment)).join('/')
    : 'media';
};

export const getVigilSnapshotEndpoint = (mediaRef: string): string => {
  return `${VIGIL_MEDIA_PROXY_PREFIX}${getVigilMediaIdentifier(mediaRef)}`;
};
