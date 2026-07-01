import { StateWatcherSubscriptionInterface } from '../../card-controller/hass/state-watcher';
import { CameraConfig } from '../../config/schema/cameras';
import { HomeAssistant } from '../../ha/types';
import { Endpoint } from '../../types';
import { ViewMedia, ViewMediaType } from '../../view/item';
import { Camera } from '../camera';
import { GenericCameraManagerEngine } from '../generic/engine-generic';
import { CameraManagerReadOnlyConfigStore } from '../store';
import { homeAssistantSignPath } from '../../ha/sign-path';
import { getPTZCapabilitiesFromCameraConfig } from '../utils/ptz';
import {
  CameraEventCallback,
  Engine,
  EngineOptions,
  EventQuery,
  EventQueryResultsMap,
  PartialEventQuery,
  QueryResultsType,
  QueryReturnType,
  QueryType,
} from '../types';
import { VigilEventViewMedia } from './media';
import { VigilEventQueryResults, VigilEventRow } from './types';
import { getVigilSnapshotEndpoint } from './url';

const isVigilEventQueryResults = (
  results: QueryReturnType<EventQuery>,
): results is VigilEventQueryResults => {
  return results.engine === Engine.Vigil && results.type === QueryResultsType.Event;
};

const VIGIL_SNAPSHOT_SIGN_EXPIRES_SECONDS = 3600;

const getHomeAssistantObjectID = (entityID?: string): string | null => {
  const parts = entityID?.split('.');
  return parts?.[parts.length - 1] ?? null;
};

const normalizeHomeAssistantObjectID = (value?: string | null): string | null => {
  const normalized = value
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_+/gu, '_');
  return normalized || null;
};

export class VigilCameraManagerEngine extends GenericCameraManagerEngine {
  constructor(
    stateWatcher: StateWatcherSubscriptionInterface,
    eventCallback?: CameraEventCallback,
  ) {
    super(stateWatcher, eventCallback);
  }

  public getEngineType(): Engine {
    return Engine.Vigil;
  }

  public async createCamera(
    hass: HomeAssistant,
    cameraConfig: CameraConfig,
  ): Promise<Camera> {
    return await new Camera(cameraConfig, this, {
      eventCallback: this._eventCallback,
    }).initialize({
      hass,
      stateWatcher: this._stateWatcher,
      capabilityOptions: {
        raw: {
          clips: true,
          snapshots: true,
          ptz: getPTZCapabilitiesFromCameraConfig(cameraConfig) ?? undefined,
        },
        disable: cameraConfig.capabilities?.disable,
        disableExcept: cameraConfig.capabilities?.disable_except,
      },
    });
  }

  public generateDefaultEventQuery(
    _store: CameraManagerReadOnlyConfigStore,
    cameraIDs: Set<string>,
    query: PartialEventQuery,
  ): EventQuery[] | null {
    void _store;
    return [
      {
        type: QueryType.Event,
        cameraIDs,
        ...query,
      },
    ];
  }

  public async getEvents(
    hass: HomeAssistant,
    _store: CameraManagerReadOnlyConfigStore,
    query: EventQuery,
    _engineOptions?: EngineOptions,
  ): Promise<EventQueryResultsMap | null> {
    void _store;
    void _engineOptions;
    const events = await hass.callWS<VigilEventRow[]>({
      type: 'vigil/events/list',
      limit: query.limit,
    });
    const signedSnapshotURLs = await this._signSnapshotURLs(hass, events ?? []);
    const results: VigilEventQueryResults = {
      type: QueryResultsType.Event,
      engine: Engine.Vigil,
      events: events ?? [],
      signedSnapshotURLs,
    };
    const output: EventQueryResultsMap = new Map();
    output.set(query, results);
    return output;
  }

  public generateMediaFromEvents(
    _hass: HomeAssistant,
    store: CameraManagerReadOnlyConfigStore,
    query: EventQuery,
    results: QueryReturnType<EventQuery>,
  ): ViewMedia[] | null {
    if (!isVigilEventQueryResults(results)) {
      return null;
    }

    return results.events
      .map((row): [VigilEventRow, { cameraID: string; matched: boolean }] => [
        row,
        this._resolveCardCameraID(store, row),
      ])
      .filter(
        ([, resolved]) =>
          !query.cameraIDs.size ||
          (resolved.matched && query.cameraIDs.has(resolved.cameraID)),
      )
      .map(
        ([row, resolved]): [VigilEventRow, { cameraID: string; matched: boolean }, ViewMediaType | null] => [
          row,
          resolved,
          this._getMediaTypeForRow(query, row),
        ],
      )
      .filter(([, , mediaType]) => !!mediaType)
      .map(
        ([row, resolved, mediaType]) =>
          new VigilEventViewMedia(
            mediaType as ViewMediaType,
            resolved.cameraID,
            row,
            results.signedSnapshotURLs?.get(row.observation_id),
          ),
      );
  }

  private _getMediaTypeForRow(
    query: EventQuery,
    row: VigilEventRow,
  ): ViewMediaType | null {
    if (query.hasSnapshot) {
      return ViewMediaType.Snapshot;
    }
    if (query.hasClip) {
      return row.clip_ref?.trim() ? ViewMediaType.Clip : null;
    }
    return row.clip_ref?.trim() ? ViewMediaType.Clip : ViewMediaType.Snapshot;
  }

  public async getMediaDownloadPath(
    _hass: HomeAssistant,
    _cameraConfig: CameraConfig,
    media: ViewMedia,
  ): Promise<Endpoint | null> {
    void _hass;
    void _cameraConfig;
    if (!(media instanceof VigilEventViewMedia)) {
      return null;
    }
    return {
      endpoint: media.getSnapshotEndpoint() ?? '',
      sign: true,
    };
  }

  private async _signSnapshotURLs(
    hass: HomeAssistant,
    rows: VigilEventRow[],
  ): Promise<Map<string, string | null>> {
    const signedEntries = await Promise.all(
      rows.map(async (row): Promise<[string, string | null]> => {
        try {
          return [
            row.observation_id,
            await homeAssistantSignPath(
              hass,
              getVigilSnapshotEndpoint(row.detector_image_ref),
              VIGIL_SNAPSHOT_SIGN_EXPIRES_SECONDS,
            ),
          ];
        } catch {
          return [row.observation_id, null];
        }
      }),
    );
    return new Map(signedEntries);
  }

  private _resolveCardCameraID(
    store: CameraManagerReadOnlyConfigStore,
    row: VigilEventRow,
  ): { cameraID: string; matched: boolean } {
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
  }
}
