import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VigilFeedController,
  VigilFeedState,
} from '../../../src/components-lib/vigil/feed-controller';
import { createHASS, createStateEntity } from '../../test-utils';
import { cowShedRow } from '../../camera-manager/vigil/fixtures';
import { clearVigilSignedSnapshotURLCache } from '../../../src/camera-manager/vigil/signed-snapshot-url';
import { createVigilControllerHost } from './host';

const createController = (): VigilFeedController =>
  new VigilFeedController(createVigilControllerHost());

describe('VigilFeedController', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearVigilSignedSnapshotURLCache();
  });

  it('live_tile_per_camera_or_honest_offline_state_never_ambiguous_black', () => {
    const controller = createController();

    expect(
      controller.getLiveTile(
        createHASS({
          'camera.cow_shed': createStateEntity({ state: 'streaming' }),
        }),
        'cow_shed',
      ),
    ).toEqual({
      state: 'live',
      label: 'Live',
    });

    expect(
      controller.getLiveTile(
        createHASS({
          'camera.cow_shed': createStateEntity({ state: 'unavailable' }),
        }),
        'cow_shed',
      ),
    ).toEqual({
      state: 'offline',
      label: 'Camera offline',
    });
  });

  it('live_tile_maps_server_display_name_to_home_assistant_camera_entity', () => {
    const controller = createController();

    expect(
      controller.getLiveTile(
        createHASS({
          'camera.lower_gate': createStateEntity({ state: 'streaming' }),
        }),
        'lower gate',
      ),
    ).toEqual({
      state: 'live',
      label: 'Live',
    });
  });

  it('feed_upstream_failure_shows_honest_error_not_blank_feed', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockRejectedValueOnce(new Error('upstream_unavailable'));

    const viewModel = await createController().getFeed(hass);

    expect(viewModel).toEqual({
      state: VigilFeedState.Error,
      stateLabel: 'Could not load detections',
      rows: [],
      selectedFilter: 'needs_review',
      needsReviewCount: 0,
    });
  });

  it('feed_requests_a_bounded_default_page_for_the_live_review_strip', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce([]);

    await createController().getFeed(hass);

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'vigil/events/list',
      limit: 20,
    });
  });

  it('feed_shares_one_in_flight_request_for_repeated_strip_renders', async () => {
    const hass = createHASS();
    let resolveRows: (rows: []) => void = () => undefined;
    const rowsPromise = new Promise<[]>((resolve) => {
      resolveRows = resolve;
    });
    vi.mocked(hass.callWS).mockReturnValue(rowsPromise);

    const controller = createController();
    const first = controller.getFeed(hass);
    const second = controller.getFeed(hass);
    resolveRows([]);
    await Promise.all([first, second]);

    expect(hass.callWS).toHaveBeenCalledTimes(1);
  });

  it('feed_reuses_a_fresh_view_model_until_the_controlled_refresh_window_expires', async () => {
    vi.useFakeTimers();
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValue([]);

    const controller = createController();
    await controller.getFeed(hass);
    await controller.getFeed(hass);

    expect(hass.callWS).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(45001);
    await controller.getFeed(hass);

    expect(hass.callWS).toHaveBeenCalledTimes(2);
  });

  it('feed_backs_off_failed_upstream_reads_instead_of_hammering_home_assistant', async () => {
    vi.useFakeTimers();
    const hass = createHASS();
    vi.mocked(hass.callWS).mockRejectedValue(new Error('upstream_unavailable'));

    const controller = createController();
    await controller.getFeed(hass);
    await controller.getFeed(hass);

    expect(hass.callWS).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5001);
    await controller.getFeed(hass);

    expect(hass.callWS).toHaveBeenCalledTimes(2);
  });

  it('feed_signs_snapshot_urls_for_the_live_review_strip', async () => {
    const hass = createHASS();
    vi.mocked(hass.hassUrl).mockImplementation((path) => path);
    vi.mocked(hass.callWS)
      .mockResolvedValueOnce([cowShedRow])
      .mockResolvedValueOnce({
        path: '/api/vigil/media/snap-1.png?authSig=signed',
      });

    const viewModel = await createController().getFeed(hass);

    expect(hass.callWS).toHaveBeenNthCalledWith(1, {
      type: 'vigil/events/list',
      limit: 20,
    });
    expect(hass.callWS).toHaveBeenNthCalledWith(2, {
      type: 'auth/sign_path',
      path: '/api/vigil/media/snap-1.png',
      expires: 3600,
    });
    expect(viewModel.rows[0]).toMatchObject({
      snapshotURL: '/api/vigil/media/snap-1.png?authSig=signed',
    });
  });

  it('empty_events_list_shows_all_caught_up_honest_empty', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce([]);

    const viewModel = await createController().getFeed(hass);

    expect(viewModel).toEqual({
      state: VigilFeedState.Empty,
      stateLabel: 'All caught up',
      rows: [],
      selectedFilter: 'needs_review',
      needsReviewCount: 0,
    });
  });

});
