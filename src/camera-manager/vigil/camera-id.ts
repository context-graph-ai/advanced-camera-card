import { CameraManagerReadOnlyConfigStore } from '../store';
import { VigilEventRow } from './types';

export const getHomeAssistantObjectID = (entityID?: string): string | null => {
  const parts = entityID?.split('.');
  return parts?.[parts.length - 1] ?? null;
};

export const normalizeHomeAssistantObjectID = (value?: string | null): string | null => {
  const normalized = value
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_+/gu, '_');
  return normalized || null;
};

export const resolveVigilCardCameraID = (
  store: CameraManagerReadOnlyConfigStore,
  row: VigilEventRow,
): { cameraID: string; matched: boolean } => {
  const vigilEntries = [...store.getCameraConfigEntries()].filter(
    ([, config]) => config.engine === 'vigil',
  );
  const matchingEntries = vigilEntries.filter(([, config]) => {
    const cameraEntityObjectID = normalizeHomeAssistantObjectID(
      getHomeAssistantObjectID(config.camera_entity),
    );
    return cameraEntityObjectID === normalizeHomeAssistantObjectID(row.camera_name);
  });

  if (matchingEntries.length === 1) {
    return { cameraID: matchingEntries[0][0], matched: true };
  }

  return {
    cameraID: vigilEntries.length ? `vigil-unmatched:${row.camera_name}` : row.camera_name,
    matched: !vigilEntries.length,
  };
};
