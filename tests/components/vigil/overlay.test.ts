import { nothing, render as litRender } from 'lit';
import { describe, expect, it, vi } from 'vitest';
import '../../../src/components/vigil/overlay';
import { VigilDurableReviewState } from '../../../src/camera-manager/vigil/review-state';
import { AdvancedCameraCardVigilOverlay } from '../../../src/components/vigil/overlay';
import { QueryType } from '../../../src/camera-manager/types';
import { EventMediaQuery } from '../../../src/view/query';
import { ViewMediaType } from '../../../src/view/item';
import { QueryResults } from '../../../src/view/query-results';
import { View } from '../../../src/view/view';
import { VigilEventViewMedia } from '../../../src/camera-manager/vigil/media';
import {
  confirmedCowRow,
  correctedCowRow,
  cowShedRow,
  enrolledSourceRoshanRow,
  laterMatchedRoshanRow,
  forestRow,
} from '../../camera-manager/vigil/fixtures';
import { VigilCorrectionActionState } from '../../../src/components-lib/vigil/corrections-overlay-controller';
import { createHASS } from '../../test-utils';

// @vitest-environment jsdom
describe('AdvancedCameraCardVigilOverlay', () => {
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
    return [...strings, ...values.map((item) => templateText(item))].join('');
  };

  const renderOverlayTemplate = (
    overlay: AdvancedCameraCardVigilOverlay,
  ): HTMLElement => {
    const host = document.createElement('div');
    litRender(
      (
        overlay as unknown as {
          render: () => unknown;
        }
      ).render(),
      host,
    );
    return host;
  };

  const getButtonByText = (host: HTMLElement, label: string): HTMLButtonElement | null =>
    [...host.querySelectorAll('button')].find((button) =>
      (button.textContent ?? '').includes(label),
    ) ?? null;

  it('confirmed_review_renders_visible_saved_state', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = confirmedCowRow;

    const text = templateText(
      (
        overlay as unknown as {
          render: () => unknown;
        }
      ).render(),
    );

    expect(text).toContain('Confirmed');
    expect(text).toContain('saved locally');
  });

  it('row_change_clears_local_action_and_why_state', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.row = cowShedRow;
    const nextRow = { ...confirmedCowRow, observation_id: 'obs-confirmed-next' };
    (
      overlay as unknown as {
        _actionResult: unknown;
        _why: unknown;
        _pickerOpen: boolean;
        _otherLabel: string;
      }
    )._actionResult = {
      state: 'confirmed',
      pickerOpen: false,
      label: 'Confirmed',
      rowState: {
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      },
    };
    (
      overlay as unknown as {
        _actionResult: unknown;
        _why: unknown;
        _pickerOpen: boolean;
        _otherLabel: string;
      }
    )._why = { stateLabel: 'Why', renderedText: '{}' };
    (
      overlay as unknown as {
        _actionResult: unknown;
        _why: unknown;
        _pickerOpen: boolean;
        _otherLabel: string;
      }
    )._pickerOpen = true;
    (
      overlay as unknown as {
        _actionResult: unknown;
        _why: unknown;
        _pickerOpen: boolean;
        _otherLabel: string;
      }
    )._otherLabel = 'cow';

    const changed = new Map([['row', cowShedRow]]);
    overlay.row = nextRow;
    (
      overlay as unknown as {
        willUpdate: (changedProperties: Map<string, unknown>) => void;
      }
    ).willUpdate(changed);

    const internals = overlay as unknown as {
      _actionResult: unknown;
      _why: unknown;
      _pickerOpen: boolean;
      _otherLabel: string;
      _getRowState: () => { state: VigilDurableReviewState };
    };
    expect(internals._actionResult).toBeNull();
    expect(internals._why).toBeNull();
    expect(internals._pickerOpen).toBe(false);
    expect(internals._otherLabel).toBe('');
    expect(internals._getRowState().state).toBe(VigilDurableReviewState.Confirmed);
  });

  it('same_detection_server_authority_change_clears_local_action_state', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.row = cowShedRow;
    (
      overlay as unknown as {
        _actionResult: unknown;
        _actionResultRowSignature: string | null;
      }
    )._actionResult = {
      state: 'confirmed',
      pickerOpen: false,
      label: 'Confirmed',
      rowState: {
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      },
    };
    (
      overlay as unknown as {
        _actionResultRowSignature: string | null;
        _rowAuthoritySignature: (row?: unknown) => string;
      }
    )._actionResultRowSignature = (
      overlay as unknown as {
        _rowAuthoritySignature: (row?: unknown) => string;
      }
    )._rowAuthoritySignature(cowShedRow);

    const changed = new Map([['row', cowShedRow]]);
    overlay.row = correctedCowRow;
    (
      overlay as unknown as {
        willUpdate: (changedProperties: Map<string, unknown>) => void;
      }
    ).willUpdate(changed);

    const internals = overlay as unknown as {
      _actionResult: unknown;
      _getRowState: () => { state: VigilDurableReviewState; currentCorrection?: string | null };
    };
    expect(internals._actionResult).toBeNull();
    expect(internals._getRowState()).toMatchObject({
      state: VigilDurableReviewState.Corrected,
      currentCorrection: 'WrongClass',
    });
  });

  it('same_detection_entity_name_authority_change_clears_local_action_and_why_state', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    const unnamedRow = {
      ...laterMatchedRoshanRow,
      entity_name: null,
    };
    const namedRow = {
      ...laterMatchedRoshanRow,
      entity_name: 'Roshan',
    };
    overlay.row = unnamedRow;
    const internals = overlay as unknown as {
      _actionResult: unknown;
      _actionResultRowSignature: string | null;
      _why: unknown;
      _whyRowSignature: string | null;
      _pickerOpen: boolean;
      _otherLabel: string;
      _rowAuthoritySignature: (row?: unknown) => string;
      _getRowState: () => { toLabel?: string | null };
      willUpdate: (changedProperties: Map<string, unknown>) => void;
    };
    internals._actionResult = {
      state: 'done',
      pickerOpen: false,
      label: 'Confirmed',
      rowState: {
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      },
    };
    internals._actionResultRowSignature = internals._rowAuthoritySignature(unnamedRow);
    internals._why = {
      state: 'ready',
      stateLabel: 'Why',
      renderedText: '{"recognition":{"name":null}}',
    };
    internals._whyRowSignature = internals._rowAuthoritySignature(unnamedRow);
    internals._pickerOpen = true;
    internals._otherLabel = 'Max';

    overlay.row = namedRow;
    internals.willUpdate(new Map([['row', unnamedRow]]));

    expect(internals._rowAuthoritySignature(namedRow)).not.toBe(
      internals._rowAuthoritySignature(unnamedRow),
    );
    expect(internals._actionResult).toBeNull();
    expect(internals._why).toBeNull();
    expect(internals._pickerOpen).toBe(false);
    expect(internals._otherLabel).toBe('');
    expect(internals._getRowState()).toMatchObject({
      toLabel: 'Roshan',
    });
  });

  it('name_button_prompts_and_runs_server_enroll_from_the_visible_overlay', async () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    const hass = createHASS();
    overlay.hass = hass;
    overlay.row = cowShedRow;
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('  Roshan  ');
    const internals = overlay as unknown as {
      _actionResult: unknown;
      _correctionsController: {
        enrollAs: (
          hass: AdvancedCameraCardVigilOverlay['hass'],
          row: typeof cowShedRow,
          label: string,
        ) => Promise<unknown>;
      };
    };
    const enrollAs = vi
      .spyOn(internals._correctionsController, 'enrollAs')
      .mockResolvedValue({
        state: VigilCorrectionActionState.Done,
        label: 'Roshan',
        rowState: {
          state: 'enrolled',
          toLabel: 'Roshan',
          currentCorrection: 'Enroll',
        },
        rows: [enrolledSourceRoshanRow],
        pickerOpen: false,
      });

    try {
      const host = renderOverlayTemplate(overlay);
      const button = getButtonByText(host, 'Name...');
      expect(button).not.toBeNull();
      if (!button) {
        return;
      }

      button.click();
      await Promise.resolve();
      await Promise.resolve();
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      });

      expect(prompt).toHaveBeenCalledWith(
        expect.stringContaining('future sightings'),
      );
      expect(enrollAs).toHaveBeenCalledWith(hass, cowShedRow, 'Roshan');
      expect(internals._actionResult).toMatchObject({
        state: 'done',
        rowState: {
          state: 'enrolled',
          toLabel: 'Roshan',
          currentCorrection: 'Enroll',
        },
      });
    } finally {
      prompt.mockRestore();
    }
  });

  it('pending_correction_result_stays_bound_to_original_row', async () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = cowShedRow;

    let resolveAction:
      | ((value: {
          state: string;
          pickerOpen: boolean;
          label: string;
          rowState: { state: VigilDurableReviewState; currentCorrection: string };
        }) => void)
      | undefined;
    const action = vi.fn(
      () =>
        new Promise<{
          state: string;
          pickerOpen: boolean;
          label: string;
          rowState: { state: VigilDurableReviewState; currentCorrection: string };
        }>((resolve) => {
          resolveAction = resolve;
        }),
    );

    const run = (
      overlay as unknown as {
        _runCorrection: (
          action: (
            hass: unknown,
            row: unknown,
          ) => Promise<{
            state: string;
            pickerOpen: boolean;
            label: string;
            rowState: { state: VigilDurableReviewState; currentCorrection: string };
          }>,
        ) => Promise<void>;
      }
    )._runCorrection(action);
    overlay.row = correctedCowRow;
    resolveAction?.({
      state: 'confirmed',
      pickerOpen: false,
      label: 'Confirmed',
      rowState: {
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      },
    });
    await run;

    const internals = overlay as unknown as {
      _getRowState: () => { state: VigilDurableReviewState; currentCorrection?: string | null };
    };
    expect(action).toHaveBeenCalledWith(overlay.hass, cowShedRow);
    expect(internals._getRowState()).toEqual({
      state: VigilDurableReviewState.Corrected,
      currentCorrection: 'WrongClass',
      fromLabel: 'person',
      toLabel: 'cow',
    });
  });

  it('pending_why_result_stays_bound_to_original_row', async () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = cowShedRow;

    let resolveWhy:
      | ((value: {
          state: string;
          stateLabel: string;
          renderedText: string;
        }) => void)
      | undefined;
    const getWhy = vi.fn(
      () =>
        new Promise<{
          state: string;
          stateLabel: string;
          renderedText: string;
        }>((resolve) => {
          resolveWhy = resolve;
        }),
    );
    (
      overlay as unknown as {
        _whyController: { getWhy: typeof getWhy };
      }
    )._whyController = { getWhy };

    const run = (
      overlay as unknown as {
        _showWhy: () => Promise<void>;
      }
    )._showWhy();
    overlay.row = correctedCowRow;
    resolveWhy?.({
      state: 'ready',
      stateLabel: 'Why',
      renderedText: '{"camera":"cow_shed"}',
    });
    await run;

    const internals = overlay as unknown as {
      _renderWhy: () => unknown;
      _rowAuthoritySignature: (row?: unknown) => string;
      _whyRowSignature: string | null;
    };
    expect(getWhy).toHaveBeenCalledWith(overlay.hass, cowShedRow.observation_id);
    expect(internals._whyRowSignature).toBe(
      internals._rowAuthoritySignature(cowShedRow),
    );
    expect(internals._whyRowSignature).not.toBe(
      internals._rowAuthoritySignature(correctedCowRow),
    );
    expect(internals._renderWhy()).toBe(nothing);
  });

  it('false_alarm_renders_as_dismissed', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.row = forestRow;

    const state = (
      overlay as unknown as {
        _getRowState: () => { state: VigilDurableReviewState; currentCorrection?: string | null };
      }
    )._getRowState();

    expect(state).toEqual({
      state: VigilDurableReviewState.Dismissed,
      currentCorrection: 'FalseAlarm',
    });
  });

  it('live_action_returns_the_detection_review_to_the_same_camera_live_view', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    const setViewByParameters = vi.fn();
    (
      overlay as unknown as {
        cameraID: string;
        viewManagerEpoch: {
          manager: { setViewByParameters: typeof setViewByParameters };
        };
      }
    ).cameraID = 'camera.top_gate_cam';
    (
      overlay as unknown as {
        viewManagerEpoch: {
          manager: { setViewByParameters: typeof setViewByParameters };
        };
      }
    ).viewManagerEpoch = {
      manager: { setViewByParameters },
    };

    (
      overlay as unknown as {
        _showLive: () => void;
      }
    )._showLive();

    expect(setViewByParameters).toHaveBeenCalledWith({
      params: {
        view: 'live',
        camera: 'camera.top_gate_cam',
        query: null,
        queryResults: null,
      },
    });
  });

  const createEventReviewView = (
    mediaType: ViewMediaType,
    cameraID = 'camera.cow_shed',
  ): View =>
    new View({
      view: 'media',
      camera: cameraID,
      query: new EventMediaQuery([
        {
          type: QueryType.Event,
          cameraIDs: new Set([cameraID]),
          ...(mediaType === ViewMediaType.Clip
            ? { hasClip: true }
            : { hasSnapshot: true }),
        },
      ]),
    });

  it('clip_action_opens_the_selected_detection_clip_through_the_event_query', async () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.row = cowShedRow;
    const setViewByParameters = vi.fn();
    const setViewByParametersWithExistingQuery = vi.fn();
    (
      overlay as unknown as {
        cameraID: string;
        mediaType: ViewMediaType;
        viewManagerEpoch: {
          manager: {
            getView: () => View;
            setViewByParameters: typeof setViewByParameters;
            setViewByParametersWithExistingQuery: typeof setViewByParametersWithExistingQuery;
          };
        };
      }
    ).cameraID = 'camera.cow_shed';
    (
      overlay as unknown as {
        mediaType: ViewMediaType;
      }
    ).mediaType = ViewMediaType.Snapshot;
    (
      overlay as unknown as {
        viewManagerEpoch: {
          manager: {
            getView: () => View;
            setViewByParameters: typeof setViewByParameters;
            setViewByParametersWithExistingQuery: typeof setViewByParametersWithExistingQuery;
          };
        };
      }
    ).viewManagerEpoch = {
      manager: {
        getView: () => createEventReviewView(ViewMediaType.Snapshot),
        setViewByParameters,
        setViewByParametersWithExistingQuery,
      },
    };

    await (
      overlay as unknown as {
        _showClip: () => Promise<void>;
      }
    )._showClip();

    expect(setViewByParameters).not.toHaveBeenCalled();
    const call = setViewByParametersWithExistingQuery.mock.calls[0]?.[0];
    expect(call?.params?.view).toBe('media');
    expect(call?.params?.camera).toBe('camera.cow_shed');
    expect(call?.params?.query).toBeInstanceOf(EventMediaQuery);
    expect(call?.params?.query.getQuery()[0]).toMatchObject({
      hasClip: true,
      type: QueryType.Event,
    });
    expect(call?.params?.query.getQuery()[0]).not.toHaveProperty('hasSnapshot');
    expect(call?.queryExecutorOptions?.selectResult).toEqual({
      id: cowShedRow.observation_id,
    });
    expect(
      call?.queryExecutorOptions?.rejectResults(new QueryResults()),
    ).toBe(true);
    expect(
      call?.queryExecutorOptions?.rejectResults(
        new QueryResults({
          results: [
            new VigilEventViewMedia(
              ViewMediaType.Snapshot,
              'camera.cow_shed',
              cowShedRow,
            ),
          ],
        }),
      ),
    ).toBe(true);
    expect(
      call?.queryExecutorOptions?.rejectResults(
        new QueryResults({
          results: [
            new VigilEventViewMedia(
              ViewMediaType.Clip,
              'camera.cow_shed',
              { ...cowShedRow, observation_id: 'obs-other' },
            ),
          ],
        }),
      ),
    ).toBe(true);
    expect(
      call?.queryExecutorOptions?.rejectResults(
        new QueryResults({
          results: [
            new VigilEventViewMedia(
              ViewMediaType.Clip,
              'camera.cow_shed',
              cowShedRow,
            ),
          ],
        }),
      ),
    ).toBe(false);
  });

  it('snapshot_review_renders_open_clip_instead_of_back_to_snapshot', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = cowShedRow;
    (overlay as unknown as { mediaType: ViewMediaType }).mediaType =
      ViewMediaType.Snapshot;
    overlay.viewManagerEpoch = {
      manager: {
        getView: () => createEventReviewView(ViewMediaType.Snapshot),
        setViewByParameters: vi.fn(),
        setViewByParametersWithExistingQuery: vi.fn(),
      },
    } as unknown as AdvancedCameraCardVigilOverlay['viewManagerEpoch'];

    const text = templateText(
      (
        overlay as unknown as {
          render: () => unknown;
        }
      ).render(),
    );

    expect(text).toContain('Open clip');
    expect(text).not.toContain('Back to snapshot');
  });

  it('clip_review_renders_back_to_snapshot_instead_of_open_clip', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = cowShedRow;
    (overlay as unknown as { mediaType: ViewMediaType }).mediaType =
      ViewMediaType.Clip;
    overlay.viewManagerEpoch = {
      manager: {
        getView: () => createEventReviewView(ViewMediaType.Clip),
        setViewByParameters: vi.fn(),
        setViewByParametersWithExistingQuery: vi.fn(),
      },
    } as unknown as AdvancedCameraCardVigilOverlay['viewManagerEpoch'];

    const text = templateText(
      (
        overlay as unknown as {
          render: () => unknown;
        }
      ).render(),
    );

    expect(text).toContain('Back to snapshot');
    expect(text).not.toContain('Open clip');
  });

  it('back_to_snapshot_button_returns_the_selected_detection_to_the_query_backed_detector_image', async () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = cowShedRow;
    overlay.cameraID = 'camera.cow_shed';
    (overlay as unknown as { mediaType: ViewMediaType }).mediaType =
      ViewMediaType.Clip;
    const setViewByParametersWithExistingQuery = vi.fn();
    overlay.viewManagerEpoch = {
      manager: {
        getView: () => createEventReviewView(ViewMediaType.Clip),
        setViewByParameters: vi.fn(),
        setViewByParametersWithExistingQuery,
      },
    } as unknown as AdvancedCameraCardVigilOverlay['viewManagerEpoch'];

    const host = renderOverlayTemplate(overlay);
    const button = getButtonByText(host, 'Back to snapshot');
    expect(button).not.toBeNull();
    if (!button) {
      return;
    }
    button.click();
    await Promise.resolve();

    const call = setViewByParametersWithExistingQuery.mock.calls[0]?.[0];
    expect(call?.params?.view).toBe('media');
    expect(call?.params?.camera).toBe('camera.cow_shed');
    expect(call?.params?.query).toBeInstanceOf(EventMediaQuery);
    expect(call?.params?.query.getQuery()[0]).toMatchObject({
      hasSnapshot: true,
      type: QueryType.Event,
    });
    expect(call?.params?.query.getQuery()[0]).not.toHaveProperty('hasClip');
    expect(call?.queryExecutorOptions?.selectResult).toEqual({
      id: cowShedRow.observation_id,
    });
    expect(
      call?.queryExecutorOptions?.rejectResults(new QueryResults()),
    ).toBe(true);
    expect(
      call?.queryExecutorOptions?.rejectResults(
        new QueryResults({
          results: [
            new VigilEventViewMedia(
              ViewMediaType.Clip,
              'camera.cow_shed',
              cowShedRow,
            ),
          ],
        }),
      ),
    ).toBe(true);
    expect(
      call?.queryExecutorOptions?.rejectResults(
        new QueryResults({
          results: [
            new VigilEventViewMedia(
              ViewMediaType.Snapshot,
              'camera.cow_shed',
              { ...cowShedRow, observation_id: 'obs-other' },
            ),
          ],
        }),
      ),
    ).toBe(true);
    expect(
      call?.queryExecutorOptions?.rejectResults(
        new QueryResults({
          results: [
            new VigilEventViewMedia(
              ViewMediaType.Snapshot,
              'camera.cow_shed',
              cowShedRow,
            ),
          ],
        }),
      ),
    ).toBe(false);
  });

  it('why_action_toggles_detail_closed_on_second_click', async () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.hass = {} as AdvancedCameraCardVigilOverlay['hass'];
    overlay.row = cowShedRow;
    const getWhy = vi.fn().mockResolvedValue({
      state: 'ready',
      stateLabel: 'Why',
      renderedText: '{"camera":"cow_shed"}',
    });
    (
      overlay as unknown as {
        _whyController: { getWhy: typeof getWhy };
      }
    )._whyController = { getWhy };

    await (
      overlay as unknown as {
        _showWhy: () => Promise<void>;
      }
    )._showWhy();
    expect(
      (
        overlay as unknown as {
          _renderWhy: () => unknown;
        }
      )._renderWhy(),
    ).not.toBe(nothing);

    await (
      overlay as unknown as {
        _showWhy: () => Promise<void>;
      }
    )._showWhy();

    expect(getWhy).toHaveBeenCalledTimes(1);
    expect(
      (
        overlay as unknown as {
          _renderWhy: () => unknown;
        }
      )._renderWhy(),
    ).toBe(nothing);
  });
});
