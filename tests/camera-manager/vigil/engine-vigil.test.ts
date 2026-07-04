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
import { clearVigilSignedSnapshotURLCache } from '../../../src/camera-manager/vigil/signed-snapshot-url';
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
  laterMatchedRoshanRow,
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
    clearVigilSignedSnapshotURLCache();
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

  it('event_query_uses_a_defensive_default_limit_when_acc_does_not_supply_one', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValue([]);

    await createEngine().getEvents(hass, createStore(), createVigilQuery());

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'vigil/events/list',
      limit: 50,
    });
  });

  it('event_query_clamps_large_acc_limits_before_calling_home_assistant', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValue([]);

    await createEngine().getEvents(
      hass,
      createStore(),
      createVigilQuery(undefined, { limit: 999999 }),
    );

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'vigil/events/list',
      limit: 500,
    });
  });

  it('event_feed_reuses_signed_snapshot_urls_for_repeat_refreshes', async () => {
    const hass = createHASS();
    vi.mocked(hass.hassUrl).mockImplementation((path) => path);
    vi.mocked(hass.callWS).mockImplementation((message) => {
      if (message.type === 'vigil/events/list') {
        return Promise.resolve([cowShedRow]);
      }
      if (message.type === 'auth/sign_path') {
        return Promise.resolve({
          path: '/api/vigil/media/snap-1.png?authSig=signed',
        });
      }
      return Promise.resolve(null);
    });

    const engine = createEngine();
    await engine.getEvents(
      hass,
      createStore(),
      createVigilQuery(undefined, { limit: 1 }),
    );
    await engine.getEvents(
      hass,
      createStore(),
      createVigilQuery(undefined, { limit: 1 }),
    );

    expect(
      vi
        .mocked(hass.callWS)
        .mock.calls.filter(([message]) => message.type === 'auth/sign_path'),
    ).toHaveLength(1);
  });

  it('default_event_query_returns_vigil_query_for_acc_initial_feed', () => {
    const cameraIDs = new Set(['camera.cow_shed']);

    expect(
      createEngine().generateDefaultEventQuery(createStore(), cameraIDs, {
        limit: 50,
        hasSnapshot: true,
      }),
    ).toEqual([
      {
        type: QueryType.Event,
        cameraIDs,
        limit: 50,
        hasSnapshot: true,
      },
    ]);
  });

  it('created_vigil_camera_advertises_event_media_capabilities', async () => {
    const camera = await createEngine().createCamera(
      createHASS(),
      createCameraConfig({
        id: 'camera.cow_shed',
        engine: 'vigil',
        camera_entity: 'camera.ha_vigil_cam_a17',
      }),
    );

    expect(camera.getCapabilities()?.has('clips')).toBe(true);
    expect(camera.getCapabilities()?.has('snapshots')).toBe(true);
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

  it('event_media_prefers_server_entity_name_for_owner_visible_labels', () => {
    const named = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'cow_shed',
      laterMatchedRoshanRow,
    );
    const unknown = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'cow_shed',
      cowShedRow,
    );

    expect(named.getTitle()).toBe('Roshan 71');
    expect(named.getWhat()).toEqual(['Roshan']);
    expect(named.getTitle()).not.toContain('person');
    expect(named.getWhat()).not.toEqual(['person']);
    expect(unknown.getTitle()).toBe('person 71');
    expect(unknown.getWhat()).toEqual(['person']);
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

  it('feed_maps_server_display_camera_name_to_camera_entity_object_id', () => {
    const store = createStore([
      {
        cameraID: 'camera.lower_gate',
        config: createCameraConfig({
          engine: 'vigil',
          camera_entity: 'camera.lower_gate',
          title: 'Lower Gate',
          vigil: { classes: ['person', 'vehicle'] },
        }),
      },
    ]);

    const media = createEngine().generateMediaFromEvents(
      createHASS(),
      store,
      createVigilQuery(['camera.lower_gate'], { hasSnapshot: true }),
      createVigilResults([{ ...cowShedRow, camera_name: 'lower gate' }]),
    ) as VigilEventViewMedia[];

    expect(media).toHaveLength(1);
    expect(media[0].getCameraID()).toBe('camera.lower_gate');
    expect(media[0].getRow().camera_name).toBe('lower gate');
  });

  it('feed_does_not_attribute_unmatched_server_camera_to_single_configured_vigil_camera', () => {
    const media = createEngine().generateMediaFromEvents(
      createHASS(),
      createStore([
        {
          cameraID: 'camera.cow_shed',
          config: createCameraConfig({
            engine: 'vigil',
            camera_entity: 'camera.ha_vigil_cam_a17',
            title: 'Operator Cow Shed',
          }),
        },
      ]),
      createVigilQuery(['camera.cow_shed'], { hasSnapshot: true }),
      createVigilResults([{ ...cowShedRow, camera_name: 'warehouse_gate' }]),
    ) as VigilEventViewMedia[];

    expect(media).toEqual([]);
  });

  it('feed_does_not_match_server_camera_name_against_title_config_id_or_full_entity_id', () => {
    for (const { cameraID, configID } of [
      { cameraID: 'operator_config_id', configID: 'operator_config_id' },
      { cameraID: 'camera.ha_vigil_cam_a17', configID: undefined },
    ]) {
      const store = createStore([
        {
          cameraID,
          config: createCameraConfig({
            engine: 'vigil',
            ...(configID && { id: configID }),
            camera_entity: 'camera.ha_vigil_cam_a17',
            title: 'Operator Cow Shed',
            vigil: { classes: ['cow', 'goat'] },
          }),
        },
      ]);

      for (const cameraName of [
        'Operator Cow Shed',
        'operator_config_id',
        'camera.ha_vigil_cam_a17',
      ]) {
        const media = createEngine().generateMediaFromEvents(
          createHASS(),
          store,
          createVigilQuery([cameraID], { hasSnapshot: true }),
          createVigilResults([{ ...cowShedRow, camera_name: cameraName }]),
        ) as VigilEventViewMedia[];

        expect(media).toEqual([]);

        const allCameraMedia = createEngine().generateMediaFromEvents(
          createHASS(),
          store,
          createVigilQuery([], { hasSnapshot: true }),
          createVigilResults([{ ...cowShedRow, camera_name: cameraName }]),
        ) as VigilEventViewMedia[];

        expect(allCameraMedia).toHaveLength(1);
        expect(allCameraMedia[0].getCameraID()).not.toBe(cameraID);
      }

      const matchedByCameraEntityObjectID = createEngine().generateMediaFromEvents(
        createHASS(),
        store,
        createVigilQuery([cameraID], { hasSnapshot: true }),
        createVigilResults([{ ...cowShedRow, camera_name: 'ha_vigil_cam_a17' }]),
      ) as VigilEventViewMedia[];

      expect(matchedByCameraEntityObjectID).toHaveLength(1);
      expect(matchedByCameraEntityObjectID[0].getCameraID()).toBe(cameraID);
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

  it('event_feed_snapshot_signing_uses_explicit_longer_expiry', async () => {
    const hass = createHASS();
    const nestedSnapshotRow = {
      ...cowShedRow,
      detector_image_ref: '/media/cow_shed/snap-1.png',
    };
    vi.mocked(hass.hassUrl).mockImplementation((path) => path);
    vi.mocked(hass.callWS)
      .mockResolvedValueOnce([nestedSnapshotRow])
      .mockResolvedValueOnce({
        path: '/api/vigil/media/cow_shed/snap-1.png?authSig=signed',
      });

    await createEngine().getEvents(
      hass,
      createStore(),
      createVigilQuery(undefined, { limit: 1 }),
    );

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'auth/sign_path',
      path: '/api/vigil/media/cow_shed/snap-1.png',
      expires: 3600,
    });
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

  it('clip_content_id_sanitizes_adversarial_ref_before_media_source_resolution', () => {
    const media = new VigilEventViewMedia(ViewMediaType.Clip, 'cow_shed', {
      ...cowShedRow,
      clip_ref: 'rtsp://user:pass@camera-box.invalid/archive/clip-1.mp4?token=secret',
    });

    expect(media.getContentID()).toBe('media-source://vigil/archive/clip-1.mp4');
    expect(media.getContentID()).not.toContain('rtsp://');
    expect(media.getContentID()).not.toContain('user:pass');
  });

  it('no_clip_shows_honest_state_never_broken_player', () => {
    const media = new VigilEventViewMedia(ViewMediaType.Clip, 'cow_shed', noClipRow);

    expect(media.hasClip()).toBe(false);
    expect(media.getContentID()).toBeNull();
  });

  it('clip_query_drops_rows_without_clip_ref', () => {
    const media = createEngine().generateMediaFromEvents(
      createHASS(),
      createStore(),
      createVigilQuery(undefined, { hasClip: true }),
      createVigilResults([cowShedRow, noClipRow]),
    ) as VigilEventViewMedia[];

    expect(media.map((item) => item.getID())).toEqual([cowShedRow.observation_id]);
    expect(media[0].getMediaType()).toBe(ViewMediaType.Clip);
    expect(media[0].getContentID()).toBe('media-source://vigil/clip-1.mp4');
  });

  it('default_event_query_uses_snapshot_for_rows_without_clip_ref', () => {
    const media = createEngine().generateMediaFromEvents(
      createHASS(),
      createStore(),
      createVigilQuery(undefined),
      createVigilResults([cowShedRow, noClipRow]),
    ) as VigilEventViewMedia[];

    expect(media.map((item) => [item.getID(), item.getMediaType()])).toEqual([
      [cowShedRow.observation_id, ViewMediaType.Clip],
      [noClipRow.observation_id, ViewMediaType.Snapshot],
    ]);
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
