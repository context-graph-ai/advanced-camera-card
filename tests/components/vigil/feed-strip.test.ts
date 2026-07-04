import { render as litRender } from 'lit';
import { describe, expect, it, vi } from 'vitest';
import '../../../src/components/vigil/feed-strip';
import {
  VigilFeedState,
  VigilFeedViewModel,
} from '../../../src/components-lib/vigil/feed-controller';
import { AdvancedCameraCardVigilFeedStrip } from '../../../src/components/vigil/feed-strip';
import { VigilDurableReviewState } from '../../../src/camera-manager/vigil/review-state';
import {
  cowShedRow,
  laterMatchedRoshanRow,
} from '../../camera-manager/vigil/fixtures';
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

  const renderStrip = (strip: AdvancedCameraCardVigilFeedStrip): HTMLElement => {
    const host = document.createElement('div');
    litRender(
      (
        strip as unknown as {
          render: () => unknown;
        }
      ).render(),
      host,
    );
    return host;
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

  it('feed_strip_prefers_entity_name_for_label_and_snapshot_alt_with_class_fallback', () => {
    const { strip } = createStrip();
    (
      strip as unknown as {
        _feed: VigilFeedViewModel;
      }
    )._feed = {
      state: VigilFeedState.Ready,
      stateLabel: '',
      selectedFilter: 'needs_review',
      needsReviewCount: 1,
      rows: [
        {
          row: laterMatchedRoshanRow,
          review: { state: VigilDurableReviewState.Unreviewed },
          liveState: 'live',
          liveLabel: 'Live',
          snapshotURL: '/api/vigil/media/roshan.png?authSig=signed',
        },
        {
          row: cowShedRow,
          review: { state: VigilDurableReviewState.Unreviewed },
          liveState: 'live',
          liveLabel: 'Live',
          snapshotURL: '/api/vigil/media/person.png?authSig=signed',
        },
      ],
    };

    const host = renderStrip(strip);
    const labels = [...host.querySelectorAll('.vigil-feed-strip__class')].map(
      (node) => node.textContent?.trim(),
    );
    const alts = [...host.querySelectorAll('img')].map((image) =>
      image.getAttribute('alt'),
    );

    expect(labels).toEqual(['Roshan', 'person']);
    expect(alts).toEqual(['Roshan', 'person']);
    expect(host.textContent).not.toContain('Roshanperson');
  });
});
