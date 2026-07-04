import { describe, expect, it, vi } from 'vitest';
import {
  VigilWhyDetailController,
  VigilWhyState,
} from '../../../src/components-lib/vigil/why-detail-controller';
import { VigilDurableReviewState } from '../../../src/camera-manager/vigil/review-state';
import { deriveVigilDurableReviewState } from '../../../src/camera-manager/vigil/review-state';
import { correctedCowRow, whyDetail } from '../../camera-manager/vigil/fixtures';
import { createHASS } from '../../test-utils';
import { createVigilControllerHost } from './host';

const createController = (): VigilWhyDetailController =>
  new VigilWhyDetailController(createVigilControllerHost());

describe('VigilWhyDetailController', () => {
  it('why_detail_renders_provenance_and_recorded_corrections', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce(whyDetail);

    const detail = await createController().getWhy(hass, 'obs-7f3a');

    expect(hass.callWS).toHaveBeenCalledWith({
      type: 'vigil/why/get',
      detection_id: 'obs-7f3a',
    });
    expect(detail.camera).toBe('cow_shed');
    expect(detail.model).toBe('default-detector');
    expect(detail.threshold).toBe(0.55);
    expect(detail.decision).toBe('alert');
    expect(detail.intention).toBe('watch the drive');
    expect(detail.corrections.map((correction) => correction.label)).toEqual([
      'cow',
      'cat',
    ]);
  });

  it('why_detail_never_exposes_camera_password_or_rtsp_url', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce({
      ...whyDetail,
      camera_url: 'rtsp://user:secret@example.invalid/stream',
      password: 'secret',
    });

    const detail = await createController().getWhy(hass, 'obs-7f3a');
    const renderedViewModel = JSON.stringify(detail);

    expect(renderedViewModel).not.toContain('rtsp://');
    expect(renderedViewModel).not.toContain('secret');
  });

  it('why_detail_passes_recognition_name_score_reference_and_enrollment_provenance_without_credentials', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce({
      ...whyDetail,
      recognition: {
        name: 'Roshan',
        score: 0.94,
        reference_label: 'enroll-detection-42',
        enrolled_by_correction_id: 'corr-enroll-1',
        camera_url: 'rtsp://user:secret@example.invalid/stream',
        token: 'secret',
      },
    });

    const detail = await createController().getWhy(hass, 'obs-roshan-later-match');
    const rendered = JSON.parse(detail.renderedText);
    const renderedViewModel = JSON.stringify(detail);

    expect(rendered.recognition).toEqual({
      name: 'Roshan',
      score: 0.94,
      reference_label: 'enroll-detection-42',
      enrolled_by_correction_id: 'corr-enroll-1',
    });
    expect(typeof rendered.recognition.score).toBe('number');
    expect(renderedViewModel).toContain('Roshan');
    expect(renderedViewModel).toContain('corr-enroll-1');
    expect(renderedViewModel).not.toContain('rtsp://');
    expect(renderedViewModel).not.toContain('secret');
  });

  it('precise_wrong_class_vs_false_alarm_type_is_read_from_why_not_feed_row', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockResolvedValueOnce({
      ...whyDetail,
      corrections: [
        {
          label: null,
          correction_type: 'FalseAlarm',
          anchored_detection_id: 'obs-7f3a',
        },
      ],
    });

    const feedState = deriveVigilDurableReviewState(correctedCowRow);
    const detail = await createController().getWhy(hass, 'obs-7f3a');

    expect(feedState.state).toBe(VigilDurableReviewState.Corrected);
    expect(detail.preciseCorrectionType).toBe('FalseAlarm');
  });

  it('unknown_detection_id_to_why_shows_honest_not_found', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockRejectedValueOnce({
      code: 'not_found',
      message: 'unknown detection',
    });

    const detail = await createController().getWhy(hass, 'missing');

    expect(detail.state).toBe(VigilWhyState.NotFound);
    expect(detail.stateLabel).toBe('Detection not found');
  });

  it('malformed_detection_id_to_why_shows_honest_not_found', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockRejectedValueOnce({
      code: 'invalid_format',
      message: 'invalid detection id',
    });

    const detail = await createController().getWhy(hass, '../bad');

    expect(detail.state).toBe(VigilWhyState.NotFound);
    expect(detail.stateLabel).toBe('Detection not found');
  });

  it('upstream_why_failure_stays_blank_not_not_found', async () => {
    const hass = createHASS();
    vi.mocked(hass.callWS).mockRejectedValueOnce({
      code: 'upstream_unavailable',
      message: 'upstream unavailable or timed out',
    });

    const detail = await createController().getWhy(hass, 'obs-7f3a');

    expect(detail.state).toBe(VigilWhyState.Blank);
    expect(detail.stateLabel).toBe('Could not load details');
  });
});
