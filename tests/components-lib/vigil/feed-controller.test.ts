import { describe, expect, it, vi } from 'vitest';
import {
  VigilFeedController,
  VigilFeedState,
} from '../../../src/components-lib/vigil/feed-controller';
import { createHASS, createStateEntity } from '../../test-utils';
import { createVigilControllerHost } from './host';

const createController = (): VigilFeedController =>
  new VigilFeedController(createVigilControllerHost());

describe('VigilFeedController', () => {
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
