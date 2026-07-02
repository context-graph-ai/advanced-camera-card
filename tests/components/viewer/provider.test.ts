import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { html } from 'lit';
import '../../../src/components/viewer/provider';
import { VigilEventViewMedia } from '../../../src/camera-manager/vigil/media';
import { viewerConfigSchema } from '../../../src/config/schema/viewer';
import { QueryType } from '../../../src/camera-manager/types';
import { ViewMediaType } from '../../../src/view/item';
import { EventMediaQuery } from '../../../src/view/query';
import { View } from '../../../src/view/view';
import { cowShedRow, noClipRow } from '../../camera-manager/vigil/fixtures';
import {
  createCameraConfig,
  createCameraManager,
  createHASS,
  createStore,
  IntersectionObserverMock,
  ResizeObserverMock,
} from '../../test-utils';
import { AdvancedCameraCardViewerProvider } from '../../../src/components/viewer/provider';

// @vitest-environment jsdom
describe('AdvancedCameraCardViewerProvider Vigil rendering', () => {
  beforeAll(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverMock);
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.clearAllMocks();
  });

  const createProvider = (
    media: VigilEventViewMedia,
    cameraID = media.getCameraID() ?? 'camera.cow_shed',
    hass = createHASS(),
  ): AdvancedCameraCardViewerProvider => {
    const provider = document.createElement(
      'advanced-camera-card-viewer-provider',
    ) as AdvancedCameraCardViewerProvider;
    provider.hass = hass;
    provider.viewerConfig = viewerConfigSchema.parse({
      lazy_load: false,
      zoomable: false,
    });
    provider.media = media;
    provider.cameraManager = createCameraManager(
      createStore([
        {
          cameraID,
          config: createCameraConfig({
            engine: 'vigil',
            vigil: { classes: ['cow', 'goat'] },
          }),
        },
      ]),
    );
    (
      provider as unknown as {
        _lazyLoadController: { setConfiguration: (lazyLoad: boolean) => void };
      }
    )._lazyLoadController.setConfiguration(false);
    return provider;
  };

  const createProviderWithPresetURL = (
    media: VigilEventViewMedia,
    url: string,
    cameraID = media.getCameraID() ?? 'camera.cow_shed',
  ): AdvancedCameraCardViewerProvider => {
    const provider = document.createElement(
      'advanced-camera-card-viewer-provider',
    ) as AdvancedCameraCardViewerProvider;
    (
      provider as unknown as {
        _setURL: () => Promise<void>;
      }
    )._setURL = vi.fn();
    provider.hass = createHASS();
    provider.viewerConfig = viewerConfigSchema.parse({
      lazy_load: false,
      zoomable: false,
    });
    provider.media = media;
    provider.cameraManager = createCameraManager(
      createStore([
        {
          cameraID,
          config: createCameraConfig({
            engine: 'vigil',
            vigil: { classes: ['cow', 'goat'] },
          }),
        },
      ]),
    );
    (
      provider as unknown as {
        _lazyLoadController: { setConfiguration: (lazyLoad: boolean) => void };
        _url: string;
      }
    )._lazyLoadController.setConfiguration(false);
    (
      provider as unknown as {
        _url: string;
      }
    )._url = url;
    return provider;
  };

  const templateText = (value: unknown): string => {
    if (value === null || value === undefined) {
      return '';
    }
    if (typeof value === 'string') {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => templateText(item)).join('');
    }
    if (typeof value !== 'object') {
      return String(value);
    }
    const template = value as {
      strings?: Iterable<string>;
      values?: readonly unknown[];
    };
    const strings =
      template.strings && typeof template.strings[Symbol.iterator] === 'function'
        ? [...template.strings]
        : [];
    const values =
      template.values && typeof template.values[Symbol.iterator] === 'function'
        ? [...template.values]
        : [];
    return [
      ...strings,
      ...values.map((item) => templateText(item)),
    ].join('');
  };

  const createEventViewManagerEpoch = () => {
    const setViewByParametersWithExistingQuery = vi.fn();
    return {
      epoch: {
        manager: {
          getView: vi.fn(
            () =>
              new View({
                view: 'snapshots',
                camera: 'camera.cow_shed',
                query: new EventMediaQuery([
                  {
                    type: QueryType.Event,
                    cameraIDs: new Set(['camera.cow_shed']),
                    hasSnapshot: true,
                  },
                ]),
              }),
          ),
          setViewByParametersWithExistingQuery,
        },
      },
      setViewByParametersWithExistingQuery,
    };
  };

  it('unmatched_server_camera_does_not_inherit_single_vigil_card_camera_config', () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'warehouse_gate',
      { ...cowShedRow, camera_name: 'warehouse_gate' },
      '/api/vigil/media/snap-1.png?authSig=signed',
    );

    const provider = createProvider(media, 'camera.cow_shed');
    const cameraConfig = (
      provider as unknown as {
        _getRelevantCameraConfig: () => { vigil: { classes: string[] } } | null;
      }
    )._getRelevantCameraConfig();

    expect(cameraConfig).toBeNull();
  });

  it('snapshot_signing_failure_keeps_review_overlay_visible_with_media_error', () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'camera.cow_shed',
      cowShedRow,
      null,
    );

    const provider = createProvider(media);
    const rendered = (
      provider as unknown as {
        render: () => unknown;
        _isVigilSnapshotSigningFailure: () => boolean;
      }
    ).render();
    const text = templateText(rendered);

    expect(
      (
        provider as unknown as {
          _isVigilSnapshotSigningFailure: () => boolean;
        }
      )._isVigilSnapshotSigningFailure(),
    ).toBe(true);
    expect(text).toContain('advanced-camera-card-message');
    expect(text).toContain('advanced-camera-card-vigil-overlay');
    expect(text).not.toContain('advanced-camera-card-progress-indicator');
  });

  it.each([
    ['box-direct', 'http://vigil-box.local/media/snap-1.png'],
    ['same-origin raw media', '/media/snap-1.png'],
    ['wrong HA proxy', '/api/other/media/snap-1.png'],
  ])(
    'vigil_snapshot_review_rejects_%s_source',
    (_name, unsafeURL) => {
      const media = new VigilEventViewMedia(
        ViewMediaType.Snapshot,
        'camera.cow_shed',
        cowShedRow,
        unsafeURL,
      );

      const provider = createProviderWithPresetURL(media, unsafeURL);
      const rendered = (
        provider as unknown as {
          render: () => unknown;
        }
      ).render();
      const text = templateText(rendered);

      expect(text).toContain('advanced-camera-card-message');
      expect(text).toContain('advanced-camera-card-vigil-overlay');
      expect(text).not.toContain(unsafeURL);
    },
  );

  it.each([
    ['box-direct', 'http://vigil-box.local/media/clip-1.mp4'],
    ['same-origin raw media', '/media/clip-1.mp4'],
    ['wrong HA proxy', '/api/other/media/clip-1.mp4'],
  ])('vigil_clip_review_rejects_%s_source', (_name, unsafeURL) => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Clip,
      'camera.cow_shed',
      cowShedRow,
      '/api/vigil/media/snap-1.png?authSig=signed',
    );

    const provider = createProviderWithPresetURL(media, unsafeURL);
    const rendered = (
      provider as unknown as {
        render: () => unknown;
      }
    ).render();
    const text = templateText(rendered);

    expect(text).toContain('advanced-camera-card-message');
    expect(text).toContain('advanced-camera-card-vigil-overlay');
    expect(text).not.toContain(unsafeURL);
  });

  it('missing_clip_keeps_review_overlay_visible_with_media_error', () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Clip,
      'camera.cow_shed',
      noClipRow,
      null,
    );

    const provider = createProvider(media);
    const rendered = (
      provider as unknown as {
        render: () => unknown;
        _isVigilMissingMedia: () => boolean;
      }
    ).render();
    const text = templateText(rendered);

    expect(
      (
        provider as unknown as {
          _isVigilMissingMedia: () => boolean;
        }
      )._isVigilMissingMedia(),
    ).toBe(true);
    expect(text).toContain('advanced-camera-card-message');
    expect(text).toContain('advanced-camera-card-vigil-overlay');
    expect(text).not.toContain('advanced-camera-card-progress-indicator');
  });

  it('vigil_review_controls_render_below_media_not_over_detector_evidence', () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'camera.cow_shed',
      cowShedRow,
      '/api/vigil/media/snap-1.png?authSig=signed',
    );
    const provider = createProvider(media);

    const rendered = (
      provider as unknown as {
        _renderContainer: (template: unknown) => unknown;
      }
    )._renderContainer(html`<span data-testid="detector-evidence"></span>`);
    const text = templateText(rendered).replace(/\s+/g, ' ');
    const mediaContainerClose = text.indexOf(
      '</advanced-camera-card-media-dimensions-container>',
    );
    const reviewPanel = text.indexOf('class="vigil-review-panel"');
    const overlay = text.indexOf('advanced-camera-card-vigil-overlay');

    expect(mediaContainerClose).toBeGreaterThan(-1);
    expect(reviewPanel).toBeGreaterThan(mediaContainerClose);
    expect(overlay).toBeGreaterThan(reviewPanel);
  });

  it('vigil_snapshot_review_uses_the_signed_ha_vigil_proxy_source', async () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'camera.cow_shed',
      cowShedRow,
      '/api/vigil/media/snap-1.png?authSig=signed',
    );
    const provider = createProvider(media);

    await (
      provider as unknown as {
        _setURL: () => Promise<void>;
      }
    )._setURL();

    expect(
      (
        provider as unknown as {
          _url: string | null;
        }
      )._url,
    ).toBe('/api/vigil/media/snap-1.png?authSig=signed');
  });

  it('vigil_clip_review_resolves_to_the_ha_vigil_proxy_source', async () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Clip,
      'camera.cow_shed',
      cowShedRow,
      '/api/vigil/media/snap-1.png?authSig=signed',
    );
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValue({
      url: '/api/vigil/media/clip-1.mp4?authSig=signed',
      mime_type: 'video/mp4',
    });
    const provider = createProvider(media, 'camera.cow_shed', hass);

    await (
      provider as unknown as {
        _setURL: () => Promise<void>;
      }
    )._setURL();

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'media_source/resolve_media',
      media_content_id: 'media-source://vigil/clip-1.mp4',
    });
    expect(
      (
        provider as unknown as {
          _url: string | null;
        }
      )._url,
    ).toBe('/api/vigil/media/clip-1.mp4?authSig=signed');
  });

  it('vigil_review_panel_receives_the_current_media_type', () => {
    for (const [mediaType, row] of [
      [ViewMediaType.Snapshot, cowShedRow],
      [ViewMediaType.Clip, noClipRow],
    ] as const) {
      const media = new VigilEventViewMedia(
        mediaType,
        'camera.cow_shed',
        row,
        '/api/vigil/media/snap-1.png?authSig=signed',
      );
      const provider = createProvider(media);

      const rendered = (
        provider as unknown as {
          _renderVigilReviewPanel: () => unknown;
        }
      )._renderVigilReviewPanel();
      const text = templateText(rendered);

      expect(text).toContain('advanced-camera-card-vigil-overlay');
      expect(text).toContain('.mediaType=');
      expect(text).toContain(mediaType);
    }
  });

  it('no_clip_vigil_snapshot_does_not_switch_to_unrelated_clip', async () => {
    const media = new VigilEventViewMedia(
      ViewMediaType.Snapshot,
      'camera.cow_shed',
      noClipRow,
      '/api/vigil/media/snap-1.png?authSig=signed',
    );
    const provider = createProvider(media);
    const { epoch, setViewByParametersWithExistingQuery } =
      createEventViewManagerEpoch();
    provider.viewManagerEpoch = epoch as typeof provider.viewManagerEpoch;

    await (
      provider as unknown as {
        _switchToRelatedClipView: () => Promise<void>;
      }
    )._switchToRelatedClipView();

    expect(setViewByParametersWithExistingQuery).not.toHaveBeenCalled();
  });
});
