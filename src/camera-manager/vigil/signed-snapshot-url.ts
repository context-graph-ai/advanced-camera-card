import { HomeAssistant } from '../../ha/types';
import { homeAssistantSignPath } from '../../ha/sign-path';
import { VigilEventRow } from './types';
import { getVigilSnapshotEndpoint } from './url';

export const VIGIL_SNAPSHOT_SIGN_EXPIRES_SECONDS = 3600;

const VIGIL_SNAPSHOT_SIGN_REFRESH_SKEW_MS = 60 * 1000;
const VIGIL_SNAPSHOT_SIGN_FAILURE_RETRY_MS = 30 * 1000;

interface VigilSignedSnapshotCacheEntry {
  url: string | null;
  expiresAt: number;
  inFlight?: Promise<string | null>;
}

const signedSnapshotURLCache = new Map<string, VigilSignedSnapshotCacheEntry>();

export const clearVigilSignedSnapshotURLCache = (): void => {
  signedSnapshotURLCache.clear();
};

export const signVigilSnapshotURL = async (
  hass: HomeAssistant,
  detectorImageRef: string,
): Promise<string | null> => {
  const endpoint = getVigilSnapshotEndpoint(detectorImageRef);
  const cached = signedSnapshotURLCache.get(endpoint);
  const now = Date.now();
  if (cached && cached.expiresAt - VIGIL_SNAPSHOT_SIGN_REFRESH_SKEW_MS > now) {
    return cached.url;
  }
  if (cached?.inFlight) {
    return cached.inFlight;
  }

  const inFlight = homeAssistantSignPath(
    hass,
    endpoint,
    VIGIL_SNAPSHOT_SIGN_EXPIRES_SECONDS,
  )
    .catch(() => null)
    .then((url) => {
      signedSnapshotURLCache.set(endpoint, {
        url,
        expiresAt:
          Date.now() +
          (url
            ? VIGIL_SNAPSHOT_SIGN_EXPIRES_SECONDS * 1000
            : VIGIL_SNAPSHOT_SIGN_FAILURE_RETRY_MS),
      });
      return url;
    });

  signedSnapshotURLCache.set(endpoint, {
    url: cached?.url ?? null,
    expiresAt: cached?.expiresAt ?? 0,
    inFlight,
  });
  return inFlight;
};

export const signVigilSnapshotURLs = async (
  hass: HomeAssistant,
  rows: VigilEventRow[],
): Promise<Map<string, string | null>> => {
  const signedURLs = new Map<string, string | null>();
  for (const row of rows) {
    signedURLs.set(
      row.observation_id,
      await signVigilSnapshotURL(hass, row.detector_image_ref),
    );
  }
  return signedURLs;
};
