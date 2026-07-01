import { LitElement } from 'lit';
import { VigilWhyDetail } from '../../camera-manager/vigil/types';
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
    } catch {
      return {
        state: VigilWhyState.Blank,
        stateLabel: localize('vigil.why.wrong_blank'),
        camera: null,
        model: null,
        threshold: null,
        decision: null,
        intention: null,
        corrections: [],
        renderedText: '',
        preciseCorrectionType: null,
      };
    }

    this._host.requestUpdate();
    return {
      state: VigilWhyState.Ready,
      stateLabel: localize('vigil.why.wrong_ready'),
      camera: null,
      model: null,
      threshold: null,
      decision: null,
      intention: null,
      corrections: [...(detail.corrections ?? [])].reverse().map((correction) => ({
        label: correction.label,
        correctionType: null,
      })),
      renderedText: JSON.stringify(detail),
      preciseCorrectionType: null,
    };
  }
}
