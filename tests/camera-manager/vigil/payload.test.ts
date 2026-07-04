import { describe, expect, it } from 'vitest';
import {
  buildVigilFalseAlarmPayload,
  buildVigilIdentityPayload,
  buildVigilWrongClassPayload,
} from '../../../src/camera-manager/vigil/payload';

describe('Vigil correction payloads', () => {
  it('confirm_builds_identity_confirmed_payload', () => {
    expect(buildVigilIdentityPayload('obs-7f3a')).toEqual({
      detection_id: 'obs-7f3a',
      correction_type: 'identity',
      label: 'confirmed',
    });
  });

  it('wrong_class_chip_builds_wrong_class_payload_with_label', () => {
    expect(buildVigilWrongClassPayload('obs-7f3a', 'cow')).toEqual({
      detection_id: 'obs-7f3a',
      correction_type: 'wrong_class',
      label: 'cow',
    });
  });

  it('wrong_class_other_freetext_builds_wrong_class_payload_with_typed_label', () => {
    expect(buildVigilWrongClassPayload('obs-7f3a', 'peacock')).toEqual({
      detection_id: 'obs-7f3a',
      correction_type: 'wrong_class',
      label: 'peacock',
    });
  });

  it('false_alarm_builds_payload_with_no_label_key', () => {
    const payload = buildVigilFalseAlarmPayload('obs-7f3a');
    expect(payload).toEqual({
      detection_id: 'obs-7f3a',
      correction_type: 'false_alarm',
    });
    expect(Object.hasOwn(payload, 'label')).toBe(false);
  });
});

describe('Vigil enroll payload', () => {
  it('enroll_builds_enroll_payload_with_name_label', async () => {
    const { buildVigilEnrollPayload } = await import(
      '../../../src/camera-manager/vigil/payload'
    );
    expect(buildVigilEnrollPayload('obs-7f3a', 'Roshan')).toEqual({
      detection_id: 'obs-7f3a',
      correction_type: 'enroll',
      label: 'Roshan',
    });
  });
});
