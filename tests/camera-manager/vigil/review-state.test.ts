import { describe, expect, it } from 'vitest';
import {
  deriveVigilDurableReviewState,
  deriveVigilOptimisticReviewState,
  getVigilCorrectionChips,
  VigilDurableReviewState,
} from '../../../src/camera-manager/vigil/review-state';
import {
  bothFlagsIdentityRow,
  bothFlagsWrongClassRow,
  confirmedCowRow,
  correctedCowRow,
  cowShedRow,
  enrolledSourceRoshanRow,
} from './fixtures';

describe('Vigil review state derivation', () => {
  it('durable_state_confirmed_from_confirmed_flag', () => {
    expect(deriveVigilDurableReviewState(confirmedCowRow)).toEqual({
      state: VigilDurableReviewState.Confirmed,
      currentCorrection: 'Identity',
    });
  });

  it('durable_state_corrected_from_correction_recorded_flag', () => {
    const state = deriveVigilDurableReviewState(correctedCowRow);
    expect(state.state).toBe(VigilDurableReviewState.Corrected);
    expect(state.state).not.toBe(VigilDurableReviewState.Confirmed);
  });

  it('durable_state_dismissed_from_false_alarm_marker', () => {
    const misleadingLegacyFields = {
      ...cowShedRow,
      confirmed: true,
      correction_recorded: false,
      corrected_label: 'cow',
    };

    expect(
      deriveVigilDurableReviewState({
        ...misleadingLegacyFields,
        current_correction: 'FalseAlarm',
      }),
    ).toEqual({
      state: VigilDurableReviewState.Dismissed,
      currentCorrection: 'FalseAlarm',
    });
    expect(
      deriveVigilDurableReviewState({
        ...misleadingLegacyFields,
        current_correction: 'Identity',
      }),
    ).toEqual({
      state: VigilDurableReviewState.Confirmed,
      currentCorrection: 'Identity',
    });
  });

  it('durable_state_unreviewed_when_no_flag', () => {
    expect(deriveVigilDurableReviewState(cowShedRow)).toEqual({
      state: VigilDurableReviewState.Unreviewed,
    });
  });

  it('durable_state_enroll_is_named_positive_state_never_needs_review', () => {
    const enrolled = deriveVigilDurableReviewState(enrolledSourceRoshanRow);
    const identity = deriveVigilDurableReviewState(confirmedCowRow);
    const wrongClass = deriveVigilDurableReviewState(correctedCowRow);
    const falseAlarm = deriveVigilDurableReviewState({
      ...cowShedRow,
      current_correction: 'FalseAlarm',
    });

    expect(enrolled).toEqual({
      state: 'enrolled',
      toLabel: 'Roshan',
      currentCorrection: 'Enroll',
    });
    expect(enrolled.state).not.toBe(VigilDurableReviewState.Unreviewed);
    expect(enrolled.state).not.toBe(identity.state);
    expect(enrolled.state).not.toBe(wrongClass.state);
    expect(enrolled.state).not.toBe(falseAlarm.state);
    expect(enrolled.state).not.toBe(VigilDurableReviewState.Reviewed);
  });

  it('durable_two_states_are_distinct_never_one_merged_reviewed', () => {
    const confirmed = deriveVigilDurableReviewState(confirmedCowRow);
    const corrected = deriveVigilDurableReviewState(correctedCowRow);

    expect(confirmed.state).not.toBe(corrected.state);
    expect(confirmed.state).not.toBe(VigilDurableReviewState.Reviewed);
    expect(corrected.state).not.toBe(VigilDurableReviewState.Reviewed);
  });

  it('both_flags_set_resolve_to_one_deterministic_state_never_ambiguous', () => {
    const first = deriveVigilDurableReviewState(bothFlagsWrongClassRow);
    const second = deriveVigilDurableReviewState(bothFlagsWrongClassRow);

    expect(first).toEqual(second);
    expect(first).toEqual({
      state: VigilDurableReviewState.Corrected,
      fromLabel: 'person',
      toLabel: 'cow',
      currentCorrection: 'WrongClass',
    });

    expect(deriveVigilDurableReviewState(bothFlagsIdentityRow)).toEqual({
      state: VigilDurableReviewState.Confirmed,
      currentCorrection: 'Identity',
    });
  });

  it('optimistic_three_way_distinct_confirmed_corrected_dismissed_in_the_moment', () => {
    const confirmed = deriveVigilOptimisticReviewState('identity', 'person');
    const corrected = deriveVigilOptimisticReviewState('wrong_class', 'person', 'cat');
    const dismissed = deriveVigilOptimisticReviewState('false_alarm', 'person');

    expect(new Set([confirmed.state, corrected.state, dismissed.state]).size).toBe(3);
    expect(corrected).toEqual({
      state: VigilDurableReviewState.Corrected,
      fromLabel: 'person',
      toLabel: 'cat',
    });
  });

  it('chip_set_is_configured_class_set_minus_current_class_nothing_site_hardcoded', () => {
    expect(
      getVigilCorrectionChips(['cat', 'dog', 'cow', 'goat', 'bird', 'vehicle'], 'person'),
    ).toEqual(['cat', 'dog', 'cow', 'goat', 'bird', 'vehicle']);
    expect(getVigilCorrectionChips(['forklift', 'pallet', 'person'], 'forklift')).toEqual(
      ['pallet', 'person'],
    );
  });
});
