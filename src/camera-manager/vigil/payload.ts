export const VIGIL_CORRECTION_TOPIC = 'vigil/commands/correct';

export interface VigilCorrectionPayload {
  detection_id: string;
  correction_type: string;
  label?: string;
}

export const buildVigilIdentityPayload = (
  detectionID: string,
): VigilCorrectionPayload => ({
  detection_id: detectionID,
  correction_type: 'confirmed',
});

export const buildVigilWrongClassPayload = (
  detectionID: string,
  _label: string,
): VigilCorrectionPayload => {
  void _label;
  return {
    detection_id: detectionID,
    correction_type: 'wrong_class',
  };
};

export const buildVigilFalseAlarmPayload = (
  detectionID: string,
): VigilCorrectionPayload => ({
  detection_id: detectionID,
  correction_type: 'false_alarm',
  label: '',
});
