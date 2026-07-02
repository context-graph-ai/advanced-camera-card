import { nothing } from 'lit';
import { describe, expect, it, vi } from 'vitest';
import '../../../src/components/vigil/overlay';
import { VigilDurableReviewState } from '../../../src/camera-manager/vigil/review-state';
import { AdvancedCameraCardVigilOverlay } from '../../../src/components/vigil/overlay';
import { QueryType } from '../../../src/camera-manager/types';
import { EventMediaQuery } from '../../../src/view/query';
import { ViewMediaType } from '../../../src/view/item';
import {
  confirmedCowRow,
  correctedCowRow,
  cowShedRow,
  forestRow,
} from '../../camera-manager/vigil/fixtures';

// @vitest-environment jsdom
describe('AdvancedCameraCardVigilOverlay', () => {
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

  it('clip_action_opens_the_selected_detection_clip_from_review', () => {
    const overlay = document.createElement(
      'advanced-camera-card-vigil-overlay',
    ) as AdvancedCameraCardVigilOverlay;
    overlay.row = cowShedRow;
    const setViewByParameters = vi.fn();
    (
      overlay as unknown as {
        cameraID: string;
        viewManagerEpoch: {
          manager: { setViewByParameters: typeof setViewByParameters };
        };
      }
    ).cameraID = 'camera.cow_shed';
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
        _showClip: () => void;
      }
    )._showClip();

    const call = setViewByParameters.mock.calls[0]?.[0];
    expect(call?.params?.view).toBe('media');
    expect(call?.params?.camera).toBe('camera.cow_shed');
    expect(call?.params?.query).toBeInstanceOf(EventMediaQuery);
    expect(call?.params?.query.getQuery()[0]).toMatchObject({
      hasClip: true,
      type: QueryType.Event,
    });
    const selected = call?.params?.queryResults.getSelectedResult();
    expect(selected?.getMediaType()).toBe(ViewMediaType.Clip);
    expect(selected?.getID()).toBe(cowShedRow.observation_id);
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
