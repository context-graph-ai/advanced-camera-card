import { LitElement } from 'lit';
import {
  VigilRecognitionDetail,
  VigilWhyDetail,
} from '../../camera-manager/vigil/types';
import { HomeAssistant } from '../../ha/types';
import { localize } from '../../localize/localize';

export enum VigilWhyState {
  Ready = 'ready',
  Blank = 'blank',
  NotFound = 'not_found',
}

export interface VigilWhyViewModel {
  state: VigilWhyState;
  stateLabel: string;
  camera: string | null;
  model: string | null;
  threshold: number | null;
  decision: string | null;
  intention: string | null;
  corrections: {
    label: string | null;
    correctionType: string | null;
  }[];
  recognition: VigilRecognitionDetail | null;
  renderedText: string;
  preciseCorrectionType: string | null;
}

export class VigilWhyDetailController {
  protected _host: LitElement;

  constructor(host: LitElement) {
    this._host = host;
  }

  public async getWhy(
    hass: HomeAssistant,
    detectionID: string,
  ): Promise<VigilWhyViewModel> {
    let detail: VigilWhyDetail;
    try {
      detail = await hass.callWS<VigilWhyDetail>({
        type: 'vigil/why/get',
        detection_id: detectionID,
      });
    } catch (error) {
      if (this._isNotFoundError(error)) {
        return {
          state: VigilWhyState.NotFound,
          stateLabel: localize('vigil.why.not_found'),
          camera: null,
          model: null,
          threshold: null,
          decision: null,
          intention: null,
          corrections: [],
          recognition: null,
          renderedText: '',
          preciseCorrectionType: null,
        };
      }
      return {
        state: VigilWhyState.Blank,
        stateLabel: localize('vigil.why.blank'),
        camera: null,
        model: null,
        threshold: null,
        decision: null,
        intention: null,
        corrections: [],
        recognition: null,
        renderedText: '',
        preciseCorrectionType: null,
      };
    }

    const camera = this._firstString(detail.camera_name, detail.camera);
    const model = this._firstString(detail.model_id, detail.model);
    const decision = this._firstString(detail.decision_id, detail.decision);
    const intention = this._firstString(
      detail.intention_description,
      detail.intention,
    );
    const corrections = (detail.corrections ?? []).map((correction) => ({
      label: correction.label,
      correctionType: correction.correction_type,
    }));
    const recognition = this._recognition(detail.recognition);
    const safeDetail = {
      camera,
      model,
      threshold: detail.threshold,
      decision,
      intention,
      corrections,
      ...(recognition ? { recognition } : {}),
    };

    this._host.requestUpdate();
    return {
      state: VigilWhyState.Ready,
      stateLabel: localize('vigil.why.ready'),
      camera,
      model,
      threshold: detail.threshold,
      decision,
      intention,
      corrections,
      recognition,
      renderedText: JSON.stringify(safeDetail),
      preciseCorrectionType: corrections[0]?.correctionType ?? null,
    };
  }

  protected _firstString(...values: unknown[]): string | null {
    return values.find((value): value is string => typeof value === 'string') ?? null;
  }

  protected _recognition(value: unknown): VigilRecognitionDetail | null {
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const record = value as Record<string, unknown>;
    const name = this._firstString(record.name);
    const score = typeof record.score === 'number' ? record.score : null;
    const referenceLabel = this._firstString(record.reference_label);
    const enrolledByCorrectionID = this._firstString(
      record.enrolled_by_correction_id,
    );
    if (!name || score === null || !referenceLabel) {
      return null;
    }
    return {
      name,
      score,
      reference_label: referenceLabel,
      enrolled_by_correction_id: enrolledByCorrectionID,
    };
  }

  protected _isNotFoundError(error: unknown): boolean {
    const codes = new Set(['not_found', 'invalid_format', 'ERR_NOT_FOUND', 'ERR_INVALID_FORMAT']);
    if (error instanceof Error) {
      return [...codes].some((code) => error.message.includes(code));
    }
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const value = error as Record<string, unknown>;
    return (
      (typeof value.code === 'string' && codes.has(value.code)) ||
      (typeof value.error === 'string' && codes.has(value.error))
    );
  }
}
