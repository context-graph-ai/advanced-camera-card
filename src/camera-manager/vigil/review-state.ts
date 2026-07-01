import { VigilEventRow } from './types';

export enum VigilDurableReviewState {
  Unreviewed = 'unreviewed',
  Confirmed = 'confirmed',
  Corrected = 'corrected',
  Dismissed = 'dismissed',
  Reviewed = 'reviewed',
}

export interface VigilReviewStateViewModel {
  state: VigilDurableReviewState;
  fromLabel?: string | null;
  toLabel?: string | null;
  currentCorrection?: string | null;
}

type DurableRow = Pick<
  VigilEventRow,
  | 'class_name'
  | 'confirmed'
  | 'correction_recorded'
  | 'corrected_label'
  | 'current_correction'
>;

export const deriveVigilDurableReviewState = (
  row: DurableRow,
): VigilReviewStateViewModel => {
  if (row.current_correction === 'Identity') {
    return {
      state: VigilDurableReviewState.Confirmed,
      currentCorrection: 'Identity',
    };
  }

  if (row.current_correction === 'WrongClass') {
    return {
      state: VigilDurableReviewState.Corrected,
      fromLabel: row.class_name,
      toLabel: row.corrected_label,
      currentCorrection: 'WrongClass',
    };
  }

  if (row.current_correction === 'FalseAlarm') {
    return {
      state: VigilDurableReviewState.Dismissed,
      currentCorrection: 'FalseAlarm',
    };
  }

  return {
    state: VigilDurableReviewState.Unreviewed,
  };
};

export const deriveVigilOptimisticReviewState = (
  correctionType: string,
  fromLabel?: string,
  toLabel?: string,
): VigilReviewStateViewModel => {
  if (correctionType === 'identity') {
    return {
      state: VigilDurableReviewState.Confirmed,
    };
  }

  if (correctionType === 'wrong_class') {
    return {
      state: VigilDurableReviewState.Corrected,
      fromLabel,
      toLabel,
    };
  }

  if (correctionType === 'false_alarm') {
    return {
      state: VigilDurableReviewState.Dismissed,
      fromLabel,
    };
  }

  return {
    state: VigilDurableReviewState.Unreviewed,
  };
};

export const getVigilCorrectionChips = (
  configuredClasses: string[],
  currentClass: string,
): string[] => {
  return configuredClasses.filter((configuredClass) => configuredClass !== currentClass);
};
