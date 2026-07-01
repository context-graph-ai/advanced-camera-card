import { StateWatcherSubscriptionInterface } from '../../card-controller/hass/state-watcher';
import { CameraConfig } from '../../config/schema/cameras';
import { HomeAssistant } from '../../ha/types';
import { Endpoint } from '../../types';
import { ViewMedia, ViewMediaType } from '../../view/item';
import { GenericCameraManagerEngine } from '../generic/engine-generic';
import { CameraManagerReadOnlyConfigStore } from '../store';
import {
  CameraEventCallback,
  Engine,
  EngineOptions,
  EventQuery,
  EventQueryResultsMap,
  QueryResultsType,
  QueryReturnType,
} from '../types';
import { VigilEventViewMedia } from './media';
import { VigilEventQueryResults, VigilEventRow } from './types';

const WRONG_LOCAL_EVENTS: VigilEventRow[] = [
  {
    observation_id: 'local-stub',
    observed_at: '2026-07-01T08:00:00Z',
    camera_name: 'stub_camera',
    class_name: 'object',
    confidence: 0,
    bbox: '0,0,0,0',
    frame_index: 0,
    clip_ref: '',
    detector_image_ref: '/media/stub.png',
    confirmed: false,
    correction_recorded: false,
    zone: null,
    corrected_label: null,
    current_correction: null,
  },
];

const isVigilEventQueryResults = (
  results: QueryReturnType<EventQuery>,
): results is VigilEventQueryResults => {
  return results.engine === Engine.Vigil && results.type === QueryResultsType.Event;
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

  public async getEvents(
    _hass: HomeAssistant,
    _store: CameraManagerReadOnlyConfigStore,
    query: EventQuery,
    _engineOptions?: EngineOptions,
  ): Promise<EventQueryResultsMap | null> {
    void _hass;
    void _store;
    void _engineOptions;
    const results: VigilEventQueryResults = {
      type: QueryResultsType.Event,
      engine: Engine.Vigil,
      events: WRONG_LOCAL_EVENTS,
    };
    const output: EventQueryResultsMap = new Map();
    output.set(query, results);
    return output;
  }

  public generateMediaFromEvents(
    _hass: HomeAssistant,
    _store: CameraManagerReadOnlyConfigStore,
    query: EventQuery,
    results: QueryReturnType<EventQuery>,
  ): ViewMedia[] | null {
    if (!isVigilEventQueryResults(results)) {
      return null;
    }

    const mediaType = query.hasSnapshot ? ViewMediaType.Snapshot : ViewMediaType.Clip;
    return [...results.events]
      .reverse()
      .map((row) => new VigilEventViewMedia(mediaType, row.camera_name, row));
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
      sign: false,
    };
  }

}
