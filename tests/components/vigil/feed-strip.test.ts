import { describe, expect, it, vi } from 'vitest';
import '../../../src/components/vigil/feed-strip';
import {
  VigilFeedState,
  VigilFeedViewModel,
} from '../../../src/components-lib/vigil/feed-controller';
import { AdvancedCameraCardVigilFeedStrip } from '../../../src/components/vigil/feed-strip';
import { createHASS } from '../../test-utils';

// @vitest-environment jsdom
describe('AdvancedCameraCardVigilFeedStrip', () => {
  const emptyFeed: VigilFeedViewModel = {
    state: VigilFeedState.Empty,
    stateLabel: 'All caught up',
    rows: [],
    selectedFilter: 'needs_review',
    needsReviewCount: 0,
  };

  const createStrip = (): {
    strip: AdvancedCameraCardVigilFeedStrip;
    getFeed: ReturnType<typeof vi.fn>;
  } => {
    const strip = document.createElement(
      'advanced-camera-card-vigil-feed-strip',
    ) as AdvancedCameraCardVigilFeedStrip;
    const getFeed = vi.fn().mockResolvedValue(emptyFeed);
    (
      strip as unknown as {
        _controller: { getFeed: typeof getFeed };
      }
    )._controller = { getFeed };
    return { strip, getFeed };
  };

  const callUpdated = async (
    strip: AdvancedCameraCardVigilFeedStrip,
    changed: Map<string, unknown>,
  ): Promise<void> => {
    (
      strip as unknown as {
        updated: (changedProps: Map<string, unknown>) => void;
      }
    ).updated(changed);
    await Promise.resolve();
    await Promise.resolve();
  };

  it('does_not_reload_the_feed_on_routine_home_assistant_state_ticks', async () => {
    const { strip, getFeed } = createStrip();
    strip.hass = createHASS();
    strip.cameraIDs = new Set(['camera.top_gate_cam']);
    await callUpdated(
      strip,
      new Map([
        ['hass', undefined],
        ['cameraIDs', undefined],
      ]),
    );

    const firstHass = strip.hass;
    strip.hass = createHASS();
    await callUpdated(strip, new Map([['hass', firstHass]]));

    expect(getFeed).toHaveBeenCalledTimes(1);
  });
});
