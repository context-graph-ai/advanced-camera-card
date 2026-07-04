import { describe, expect, it, vi } from 'vitest';
import { localize } from '../../../src/localize/localize';
import {
  VigilCorrectionActionState,
  VigilCorrectionsOverlayController,
} from '../../../src/components-lib/vigil/corrections-overlay-controller';
import { VigilDurableReviewState } from '../../../src/camera-manager/vigil/review-state';
import {
  bothFlagsIdentityRow,
  bothFlagsWrongClassRow,
  confirmedCowRow,
  correctedCowRow,
  cowShedRow,
  enrolledSourceMaxRow,
  enrolledSourceRoshanRow,
  serverOrderedRows,
} from '../../camera-manager/vigil/fixtures';
import { createHASS } from '../../test-utils';
import { createVigilControllerHost } from './host';

const createController = (): VigilCorrectionsOverlayController =>
  new VigilCorrectionsOverlayController(createVigilControllerHost());

const publishedPayload = (hass: ReturnType<typeof createHASS>): Record<string, unknown> => {
  const serviceData = vi.mocked(hass.callService).mock.calls[0][2] as {
    payload: string;
  };
  return JSON.parse(serviceData.payload);
};

describe('VigilCorrectionsOverlayController', () => {
  it('looks_right_publishes_exact_identity_confirmed_message', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([confirmedCowRow]);
      const action = createController().looksRight(hass, cowShedRow);

      expect(hass.callService).toHaveBeenCalledWith('mqtt', 'publish', {
        topic: 'vigil/commands/correct',
        payload: expect.any(String),
      });
      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'identity',
        label: 'confirmed',
      });
      await vi.advanceTimersByTimeAsync(5000);
      await action;
    } finally {
      vi.useRealTimers();
    }
  });

  it('wrong_class_known_chip_publishes_exact_wrong_class_message', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([correctedCowRow]);
      const action = createController().correctToKnownClass(hass, cowShedRow, 'cow');

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'wrong_class',
        label: 'cow',
      });
      await vi.advanceTimersByTimeAsync(5000);
      await action;
    } finally {
      vi.useRealTimers();
    }
  });

  it('wrong_class_other_freetext_publishes_typed_label_message', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([
        {
          ...cowShedRow,
          correction_recorded: true,
          current_correction: 'WrongClass',
          corrected_label: 'tractor',
        },
      ]);
      const action = createController().correctToOther(hass, cowShedRow, 'tractor');

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'wrong_class',
        label: 'tractor',
      });
      await vi.advanceTimersByTimeAsync(5000);
      await action;
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing_there_publishes_false_alarm_message_with_no_label', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([
        {
          ...cowShedRow,
          correction_recorded: true,
          current_correction: 'FalseAlarm',
        },
      ]);
      const action = createController().nothingThere(hass, cowShedRow);

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'false_alarm',
      });
      expect(Object.hasOwn(publishedPayload(hass), 'label')).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      await action;
    } finally {
      vi.useRealTimers();
    }
  });

  it('chips_render_configured_class_set_minus_current_class', () => {
    const controller = createController();

    expect(
      controller.getPickerViewModel(cowShedRow, [
        'person',
        'cow',
        'goat',
        'vehicle',
      ]),
    ).toEqual({
      title: localize('vigil.corrections.picker_title'),
      chips: ['cow', 'goat', 'vehicle'],
      rowID: 'obs-7f3a',
    });
    expect(controller.getPickerChips(['forklift', 'pallet', 'person'], 'forklift')).toEqual(
      ['pallet', 'person'],
    );
  });

  it('two_durable_states_render_distinctly_in_feed_not_one_badge', () => {
    const rows = createController().deriveRows([confirmedCowRow, correctedCowRow]);

    expect(rows[0].state.state).toBe(VigilDurableReviewState.Confirmed);
    expect(rows[1].state.state).toBe(VigilDurableReviewState.Corrected);
    expect(rows[0].state.state).not.toBe(rows[1].state.state);
  });

  it('read_back_confirms_flag_flipped_and_state_survives_reload', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([confirmedCowRow]);

      const action = createController().looksRight(hass, cowShedRow);

      expect(hass.callService).toHaveBeenCalledWith('mqtt', 'publish', {
        topic: 'vigil/commands/correct',
        payload: expect.any(String),
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(hass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(result.rowState).toEqual({
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      });
      expect(createController().deriveRowState(confirmedCowRow).state).toBe(
        VigilDurableReviewState.Confirmed,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing_there_read_back_confirms_dismissed_false_alarm', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      const falseAlarmCowRow = {
        ...cowShedRow,
        correction_recorded: true,
        current_correction: 'FalseAlarm' as const,
      };
      vi.mocked(hass.callWS).mockResolvedValue([falseAlarmCowRow]);

      const action = createController().nothingThere(hass, cowShedRow);

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'false_alarm',
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(hass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(result.state).toBe(VigilCorrectionActionState.Done);
      expect(result.rowState).toEqual({
        state: VigilDurableReviewState.Dismissed,
        currentCorrection: 'FalseAlarm',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('read_back_not_confirmed_in_window_shows_couldnt_confirm_never_false_done', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([cowShedRow]);

      const action = createController().looksRight(hass, cowShedRow);

      expect(hass.callService).toHaveBeenCalledWith('mqtt', 'publish', {
        topic: 'vigil/commands/correct',
        payload: expect.any(String),
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(hass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(result.state).toBe(VigilCorrectionActionState.CouldNotConfirm);
      expect(result.rowState.state).not.toBe(VigilDurableReviewState.Confirmed);
    } finally {
      vi.useRealTimers();
    }
  });

  it('read_back_retries_until_late_server_confirmation_before_couldnt_confirm', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS)
        .mockResolvedValueOnce([cowShedRow])
        .mockResolvedValueOnce([confirmedCowRow]);

      const action = createController().looksRight(hass, cowShedRow);

      expect(hass.callService).toHaveBeenCalledWith('mqtt', 'publish', {
        topic: 'vigil/commands/correct',
        payload: expect.any(String),
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(hass.callWS).toHaveBeenCalledTimes(2);
      expect(result.state).toBe(VigilCorrectionActionState.Done);
      expect(result.rowState).toEqual({
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('read_back_confirms_loaded_older_row_with_expanded_window', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      const leadingRows = Array.from({ length: 120 }, (_, index) => ({
        ...serverOrderedRows[index % serverOrderedRows.length],
        observation_id: `visible-before-${index}`,
      }));
      vi.mocked(hass.callWS).mockResolvedValue([...leadingRows, confirmedCowRow]);

      const action = createController().looksRight(hass, cowShedRow);

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(hass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(result.state).toBe(VigilCorrectionActionState.Done);
      expect(result.rowState).toEqual({
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('enroll_as_confirms_only_server_enroll_correction_and_matching_name', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([enrolledSourceRoshanRow]);

      const action = createController().enrollAs(hass, cowShedRow, 'Roshan');

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'enroll',
        label: 'Roshan',
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(hass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(result.state).toBe(VigilCorrectionActionState.Done);
      expect(result.rowState).toEqual({
        state: 'enrolled',
        toLabel: 'Roshan',
        currentCorrection: 'Enroll',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('enroll_as_confirms_arbitrary_server_enrolled_name_not_only_roshan', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([enrolledSourceMaxRow]);

      const action = createController().enrollAs(hass, cowShedRow, 'Max');

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'enroll',
        label: 'Max',
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(result.state).toBe(VigilCorrectionActionState.Done);
      expect(result.rowState).toEqual({
        state: 'enrolled',
        toLabel: 'Max',
        currentCorrection: 'Enroll',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('enroll_as_does_not_confirm_from_matching_name_without_enroll_readback', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([
        {
          ...enrolledSourceRoshanRow,
          confirmed: false,
          current_correction: null,
          entity_name: 'Roshan',
        },
      ]);

      const action = createController().enrollAs(hass, cowShedRow, 'Roshan');

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'enroll',
        label: 'Roshan',
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(result.state).toBe(VigilCorrectionActionState.CouldNotConfirm);
      expect(result.rowState).not.toEqual({
        state: 'enrolled',
        toLabel: 'Roshan',
        currentCorrection: 'Enroll',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('enroll_as_does_not_confirm_from_enroll_readback_with_wrong_server_name', async () => {
    vi.useFakeTimers();
    try {
      const hass = createHASS();
      vi.mocked(hass.callWS).mockResolvedValue([enrolledSourceMaxRow]);

      const action = createController().enrollAs(hass, cowShedRow, 'Roshan');

      expect(publishedPayload(hass)).toEqual({
        detection_id: 'obs-7f3a',
        correction_type: 'enroll',
        label: 'Roshan',
      });

      await vi.advanceTimersByTimeAsync(5000);
      const result = await action;

      expect(result.state).toBe(VigilCorrectionActionState.CouldNotConfirm);
      expect(result.rowState).not.toEqual({
        state: 'enrolled',
        toLabel: 'Roshan',
        currentCorrection: 'Enroll',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('publish_failure_shows_couldnt_confirm_never_false_done', async () => {
    const hass = createHASS();
    vi.mocked(hass.callService).mockRejectedValueOnce(new Error('publish failed'));

    const result = await createController().looksRight(hass, cowShedRow);

    expect(result.state).toBe(VigilCorrectionActionState.CouldNotConfirm);
    expect(result.rowState.state).not.toBe(VigilDurableReviewState.Confirmed);
  });

  it('re_correction_reopens_picker_and_latest_is_current_feed_truth', async () => {
    const controller = createController();
    const hass = createHASS();
    const opened = controller.openChangePicker(correctedCowRow);

    expect(opened).toEqual({
      state: VigilCorrectionActionState.PickerOpen,
      pickerOpen: true,
    });

    await controller.correctToKnownClass(hass, correctedCowRow, 'cow');
    expect(publishedPayload(hass)).toEqual({
      detection_id: 'obs-7f3a',
      correction_type: 'wrong_class',
      label: 'cow',
    });
    expect(controller.deriveRowState(correctedCowRow)).toEqual({
      state: VigilDurableReviewState.Corrected,
      fromLabel: 'person',
      toLabel: 'cow',
      currentCorrection: 'WrongClass',
    });
  });

  it('both_flags_render_server_decided_current_correction', () => {
    const controller = createController();

    expect(controller.deriveRowState(bothFlagsWrongClassRow)).toEqual({
      state: VigilDurableReviewState.Corrected,
      fromLabel: 'person',
      toLabel: 'cow',
      currentCorrection: 'WrongClass',
    });
    expect(controller.deriveRowState(bothFlagsIdentityRow)).toEqual({
      state: VigilDurableReviewState.Confirmed,
      currentCorrection: 'Identity',
    });
  });

  it('cold_reload_from_scratch_derives_durable_state_from_events_reread_only', async () => {
    vi.useFakeTimers();
    try {
      const controller = createController();
      const hass = createHASS();
      const staleLocalRow = {
        ...correctedCowRow,
        corrected_label: 'cat',
      };
      const freshServerRow = bothFlagsIdentityRow;
      vi.mocked(hass.callWS)
        .mockResolvedValueOnce([staleLocalRow])
        .mockResolvedValue([freshServerRow]);

      const action = controller.correctToKnownClass(hass, cowShedRow, 'cat');
      expect(hass.callService).toHaveBeenCalledWith('mqtt', 'publish', {
        topic: 'vigil/commands/correct',
        payload: expect.any(String),
      });

      await vi.advanceTimersByTimeAsync(5000);
      await action;

      const reloaded = await controller.readBackAfterColdReload(hass);

      expect(reloaded.rows[0].row).toEqual(freshServerRow);
      expect(reloaded.rows[0].state).toEqual({
        state: VigilDurableReviewState.Confirmed,
        currentCorrection: 'Identity',
      });
      expect(reloaded.rows[0].state).not.toEqual({
        state: VigilDurableReviewState.Corrected,
        fromLabel: 'person',
        toLabel: 'cat',
        currentCorrection: 'WrongClass',
      });
      expect(hass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(vi.mocked(hass.callWS).mock.calls.length).toBeGreaterThanOrEqual(2);

      const freshController = createController();
      const freshHass = createHASS();
      vi.mocked(freshHass.callWS).mockResolvedValueOnce([correctedCowRow]);

      const freshReload = await freshController.readBackAfterColdReload(freshHass);

      expect(freshHass.callWS).toHaveBeenCalledWith({
        type: 'vigil/events/list',
        limit: 500,
      });
      expect(freshReload.rows[0].state).toEqual({
        state: VigilDurableReviewState.Corrected,
        fromLabel: 'person',
        toLabel: 'cow',
        currentCorrection: 'WrongClass',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('needs_review_filter_is_default_selected_view_with_count', () => {
    expect(
      createController().getDefaultFilter([
        ...serverOrderedRows,
        enrolledSourceRoshanRow,
      ]),
    ).toEqual({
      selected: 'needs_review',
      needsReviewCount: 1,
    });
  });

  it('every_new_user_facing_string_goes_through_localize', () => {
    const strings = createController().getRepresentativeStrings();

    expect(strings.pickerTitle).toBe(localize('vigil.corrections.picker_title'));
    expect(strings.looksRight).toBe(localize('vigil.corrections.looks_right'));
    expect(strings.wrong).toBe(localize('vigil.corrections.fix'));
    expect(strings.nothingThere).toBe(localize('vigil.corrections.nothing_there'));
    expect(strings.offline).toBe(localize('vigil.feed.offline'));
    expect(strings.couldNotConfirm).toBe(localize('vigil.feed.could_not_confirm'));
    expect(strings.confirmed).toBe(localize('vigil.feed.confirmed'));
    expect(strings.corrected).toBe(localize('vigil.feed.corrected'));
    expect(strings.localBadge).toBe(localize('vigil.feed.local_badge'));
    expect(strings.savedAttribution).toBe(localize('vigil.feed.saved_attribution'));
  });
});
