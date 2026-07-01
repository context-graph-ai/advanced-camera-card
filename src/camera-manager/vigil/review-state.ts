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

export const deriveVigilDurableReviewState = (
  _row: Pick<
    VigilEventRow,
    | 'class_name'
    | 'confirmed'
    | 'correction_recorded'
    | 'corrected_label'
    | 'current_correction'
  >,
): VigilReviewStateViewModel => {
  void _row;
  return {
    state: VigilDurableReviewState.Reviewed,
  };
};

export const deriveVigilOptimisticReviewState = (
  _correctionType: string,
  _fromLabel?: string,
  _toLabel?: string,
): VigilReviewStateViewModel => {
  void _correctionType;
  void _fromLabel;
  void _toLabel;
  return {
    state: VigilDurableReviewState.Reviewed,
  };
};

export const getVigilCorrectionChips = (
  configuredClasses: string[],
  _currentClass: string,
): string[] => {
  void _currentClass;
  return [...configuredClasses];
};
