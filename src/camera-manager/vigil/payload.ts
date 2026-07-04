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
  correction_type: 'identity',
  label: 'confirmed',
});

export const buildVigilWrongClassPayload = (
  detectionID: string,
  label: string,
): VigilCorrectionPayload => ({
  detection_id: detectionID,
  correction_type: 'wrong_class',
  label,
});

export const buildVigilFalseAlarmPayload = (
  detectionID: string,
): VigilCorrectionPayload => ({
  detection_id: detectionID,
  correction_type: 'false_alarm',
});

export const buildVigilEnrollPayload = (
  detectionID: string,
  name: string,
): VigilCorrectionPayload => ({
  detection_id: detectionID,
  correction_type: 'enroll',
  label: name,
});
