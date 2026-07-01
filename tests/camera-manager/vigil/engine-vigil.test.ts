import { afterEach, describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { CameraManagerEngineFactory } from '../../../src/camera-manager/engine-factory';
import { VigilCameraManagerEngine } from '../../../src/camera-manager/vigil/engine-vigil';
import { VigilEventViewMedia } from '../../../src/camera-manager/vigil/media';
import { CameraManagerRequestCache, Engine, QueryType } from '../../../src/camera-manager/types';
import { StateWatcherSubscriptionInterface } from '../../../src/card-controller/hass/state-watcher';
import { DeviceRegistryManager } from '../../../src/ha/registry/device';
import { DeviceCache } from '../../../src/ha/registry/device/types';
import { homeAssistantSignPath } from '../../../src/ha/sign-path';
import { resolveMedia } from '../../../src/ha/resolved-media';
import { ViewMediaType } from '../../../src/view/item';
import {
  createCameraConfig,
  createHASS,
  createStore,
} from '../../test-utils';
import { EntityRegistryManagerMock } from '../../ha/registry/entity/mock';
import {
  cowShedRow,
  createVigilQuery,
  createVigilResults,
  noClipRow,
  serverOrderedRows,
} from './fixtures';

const createEngine = (): VigilCameraManagerEngine =>
  new VigilCameraManagerEngine(mock<StateWatcherSubscriptionInterface>());

const firstResult = <T>(results: Map<unknown, T> | null): T => {
  expect(results).not.toBeNull();
  return [...(results as Map<unknown, T>).values()][0];
};

const createFactory = (): CameraManagerEngineFactory =>
  new CameraManagerEngineFactory(
    new EntityRegistryManagerMock(),
    new DeviceRegistryManager(new DeviceCache()),
  );

describe('VigilCameraManagerEngine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('feed_reads_detections_through_ha_websocket_never_box_direct', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce(serverOrderedRows);

    const query = createVigilQuery(undefined, { limit: 10 });
    const results = await createEngine().getEvents(hass, createStore(), query, {
      useCache: false,
    });

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'vigil/events/list',
      limit: 10,
    });
    expect(firstResult(results).events).toEqual(serverOrderedRows);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('gallery_view_model_maps_each_field_and_preserves_server_order', () => {
    const query = createVigilQuery(undefined, { hasSnapshot: true });
    const media = createEngine().generateMediaFromEvents(
      createHASS(),
      createStore(),
      query,
      createVigilResults(serverOrderedRows),
    ) as VigilEventViewMedia[];

    expect(media.map((item) => item.getID())).toEqual([
      'obs-7f3a',
      'obs-forest',
      'obs-top-gate',
    ]);
    expect(media[0].getCameraID()).toBe('cow_shed');
    expect(media[0].getWhat()).toEqual(['person']);
    expect(media[0].getScore()).toBe(0.71);
    expect(media[0].getWhere()).toEqual(['drive']);
    expect(media[0].getThumbnail()).toBe('/api/vigil/media/snap-1.png');
  });

  it('feed_filters_to_one_camera_and_is_one_site_cross_camera', () => {
    const query = createVigilQuery(['cow_shed'], { hasSnapshot: true });
    const media = createEngine().generateMediaFromEvents(
      createHASS(),
      createStore(),
      query,
      createVigilResults(serverOrderedRows),
    ) as VigilEventViewMedia[];

    expect(media.map((item) => item.getCameraID())).toEqual(['cow_shed']);
    expect(media.every((item) => item.getRow().camera_name !== 'warehouse_gate')).toBe(
      true,
    );
  });

  it('feed_maps_server_camera_name_to_configured_card_camera_id_before_filtering', () => {
    const cowShedServerRow = {
      ...cowShedRow,
      camera_name: 'ha_vigil_cam_a17',
    };
    const topGateServerRow = {
      ...serverOrderedRows[2],
      camera_name: 'ha_vigil_cam_b42',
    };
    const store = createStore([
      {
        cameraID: 'camera.cow_shed',
        config: createCameraConfig({
          engine: 'vigil',
          camera_entity: 'camera.ha_vigil_cam_a17',
          title: 'Operator Cow Shed',
          vigil: { classes: ['cow', 'goat'] },
        }),
      },
      {
        cameraID: 'camera.top_gate',
        config: createCameraConfig({
          engine: 'vigil',
          camera_entity: 'camera.ha_vigil_cam_b42',
          title: 'Operator Top Gate',
          vigil: { classes: ['vehicle'] },
        }),
      },
    ]);
    for (const rows of [
      [topGateServerRow, cowShedServerRow],
      [cowShedServerRow, topGateServerRow],
    ]) {
      const results = createVigilResults(rows);
      const cowMedia = createEngine().generateMediaFromEvents(
        createHASS(),
        store,
        createVigilQuery(['camera.cow_shed'], { hasSnapshot: true }),
        results,
      ) as VigilEventViewMedia[];
      const topGateMedia = createEngine().generateMediaFromEvents(
        createHASS(),
        store,
        createVigilQuery(['camera.top_gate'], { hasSnapshot: true }),
        results,
      ) as VigilEventViewMedia[];

      expect(cowMedia).toHaveLength(1);
      expect(cowMedia[0].getCameraID()).toBe('camera.cow_shed');
      expect(cowMedia[0].getRow().camera_name).toBe('ha_vigil_cam_a17');
      expect(topGateMedia).toHaveLength(1);
      expect(topGateMedia[0].getCameraID()).toBe('camera.top_gate');
      expect(topGateMedia[0].getRow().camera_name).toBe('ha_vigil_cam_b42');
    }
  });

  it('detection_snapshot_resolves_through_api_vigil_proxy_url', async () => {
    const hass = createHASS();
    vi.mocked(hass.hassUrl).mockImplementation((path) => path);
    vi.mocked(hass.callWS).mockResolvedValueOnce({
      path: '/api/vigil/media/snap-1.png?authSig=signed',
    });

    const media = new VigilEventViewMedia(ViewMediaType.Snapshot, 'cow_shed', cowShedRow);
    const endpoint = await createEngine().getMediaDownloadPath(
      hass,
      createCameraConfig({ engine: 'vigil' }),
      media,
    );
    const signedSource =
      endpoint?.sign && endpoint.endpoint
        ? await homeAssistantSignPath(hass, endpoint.endpoint)
        : endpoint?.endpoint;

    expect(endpoint).toEqual({
      endpoint: '/api/vigil/media/snap-1.png',
      sign: true,
    });
    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'auth/sign_path',
      path: '/api/vigil/media/snap-1.png',
      expires: undefined,
    });
    expect(signedSource).toBe('/api/vigil/media/snap-1.png?authSig=signed');
  });

  it('clip_plays_inline_through_proxy_url', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce({
      url: '/api/vigil/media/clip-1.mp4?authSig=clip',
      mime_type: 'video/mp4',
    });

    const media = new VigilEventViewMedia(ViewMediaType.Clip, 'cow_shed', cowShedRow);
    const contentID = media.getContentID();
    const resolved = await resolveMedia(hass, contentID);

    expect(contentID).toBe('media-source://vigil/clip-1.mp4');
    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'media_source/resolve_media',
      media_content_id: 'media-source://vigil/clip-1.mp4',
    });
    expect(resolved?.url).toBe('/api/vigil/media/clip-1.mp4?authSig=clip');
    expect(hass.callWS).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'auth/sign_path' }),
    );
  });

  it('no_clip_shows_honest_state_never_broken_player', () => {
    const media = new VigilEventViewMedia(ViewMediaType.Clip, 'cow_shed', noClipRow);

    expect(media.hasClip()).toBe(false);
    expect(media.getContentID()).toBeNull();
  });

  it('engine_factory_resolves_vigil_engine_for_engine_vigil_config', async () => {
    const engineType = await createFactory().getEngineForCamera(
      createHASS(),
      createCameraConfig({ engine: 'vigil' }),
    );

    expect(engineType).toBe(Engine.Vigil);

    const engine = await createFactory().createEngine(Engine.Vigil, {
      stateWatcher: mock<StateWatcherSubscriptionInterface>(),
      resolvedMediaCache: mock(),
    });
    expect(engine.getEngineType()).toBe(Engine.Vigil);
  });
});
