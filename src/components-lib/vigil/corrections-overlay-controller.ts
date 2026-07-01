import { LitElement } from 'lit';
import {
  buildVigilFalseAlarmPayload,
  buildVigilIdentityPayload,
  buildVigilWrongClassPayload,
  VIGIL_CORRECTION_TOPIC,
  VigilCorrectionPayload,
} from '../../camera-manager/vigil/payload';
import {
  deriveVigilDurableReviewState,
  getVigilCorrectionChips,
  VigilDurableReviewState,
  VigilReviewStateViewModel,
} from '../../camera-manager/vigil/review-state';
import { VigilEventRow } from '../../camera-manager/vigil/types';
import { HomeAssistant } from '../../ha/types';
import { localize } from '../../localize/localize';

export enum VigilCorrectionActionState {
  Done = 'done',
  CouldNotConfirm = 'could_not_confirm',
  PickerOpen = 'picker_open',
}

export interface VigilCorrectionActionResult {
  state: VigilCorrectionActionState;
  label: string;
  rowState: VigilReviewStateViewModel;
  rows: VigilEventRow[];
  pickerOpen: boolean;
}

export interface VigilCorrectionsStrings {
  pickerTitle: string;
  looksRight: string;
  wrong: string;
  nothingThere: string;
  offline: string;
  couldNotConfirm: string;
  confirmed: string;
  corrected: string;
  localBadge: string;
  savedAttribution: string;
}

export class VigilCorrectionsOverlayController {
  protected _host: LitElement;

  constructor(host: LitElement) {
    this._host = host;
  }

  public getPickerChips(
    configuredClasses: string[],
    currentClass: string,
  ): string[] {
    return getVigilCorrectionChips(configuredClasses, currentClass);
  }

  public getPickerViewModel(
    row: VigilEventRow,
    configuredClasses: string[],
  ): {
    title: string;
    chips: string[];
    rowID: string;
  } {
    return {
      title: localize('vigil.corrections.wrong_picker_title'),
      chips: this.getPickerChips(configuredClasses, row.class_name),
      rowID: row.observation_id,
    };
  }

  public getRepresentativeStrings(): VigilCorrectionsStrings {
    return {
      pickerTitle: localize('vigil.corrections.wrong_picker_title'),
      looksRight: localize('vigil.corrections.wrong_looks_right'),
      wrong: localize('vigil.corrections.wrong_fix'),
      nothingThere: localize('vigil.corrections.wrong_nothing_there'),
      offline: localize('vigil.feed.wrong_offline'),
      couldNotConfirm: localize('vigil.feed.wrong_could_not_confirm'),
      confirmed: localize('vigil.feed.wrong_confirmed'),
      corrected: localize('vigil.feed.wrong_corrected'),
      localBadge: localize('vigil.feed.wrong_local_badge'),
      savedAttribution: localize('vigil.feed.wrong_saved_attribution'),
    };
  }

  public deriveRowState(row: VigilEventRow): VigilReviewStateViewModel {
    return deriveVigilDurableReviewState(row);
  }

  public deriveRows(
    rows: VigilEventRow[],
  ): { row: VigilEventRow; state: VigilReviewStateViewModel }[] {
    return rows.map((row) => ({ row, state: this.deriveRowState(row) }));
  }

  public getDefaultFilter(rows: VigilEventRow[]): {
    selected: string;
    needsReviewCount: number;
  } {
    return {
      selected: 'all',
      needsReviewCount: rows.length,
    };
  }

  public openChangePicker(_row: VigilEventRow): {
    state: VigilCorrectionActionState;
    pickerOpen: boolean;
  } {
    void _row;
    this._host.requestUpdate();
    return {
      state: VigilCorrectionActionState.Done,
      pickerOpen: false,
    };
  }

  public async looksRight(
    hass: HomeAssistant,
    row: VigilEventRow,
  ): Promise<VigilCorrectionActionResult> {
    return this._publish(hass, row, buildVigilIdentityPayload(row.observation_id));
  }

  public async correctToKnownClass(
    hass: HomeAssistant,
    row: VigilEventRow,
    label: string,
  ): Promise<VigilCorrectionActionResult> {
    return this._publish(
      hass,
      row,
      buildVigilWrongClassPayload(row.observation_id, label),
    );
  }

  public async correctToOther(
    hass: HomeAssistant,
    row: VigilEventRow,
    label: string,
  ): Promise<VigilCorrectionActionResult> {
    return this.correctToKnownClass(hass, row, label);
  }

  public async nothingThere(
    hass: HomeAssistant,
    row: VigilEventRow,
  ): Promise<VigilCorrectionActionResult> {
    return this._publish(hass, row, buildVigilFalseAlarmPayload(row.observation_id));
  }

  public async readBackAfterColdReload(
    hass: HomeAssistant,
  ): Promise<{ rows: { row: VigilEventRow; state: VigilReviewStateViewModel }[] }> {
    const rows = await hass.callWS<VigilEventRow[]>({ type: 'vigil/events/list' });
    return {
      rows: this.deriveRows(rows ?? []),
    };
  }

  protected async _publish(
    hass: HomeAssistant,
    row: VigilEventRow,
    payload: VigilCorrectionPayload,
  ): Promise<VigilCorrectionActionResult> {
    try {
      await hass.callService('mqtt', 'publish', {
        topic: VIGIL_CORRECTION_TOPIC,
        payload: JSON.stringify(payload),
      });
    } catch {
      // The scaffold deliberately returns a wrong, defined state rather than
      // surfacing the failure as an exception.
    }

    this._host.requestUpdate();
    return {
      state: VigilCorrectionActionState.Done,
      label: localize('vigil.feed.wrong_done'),
      rowState: {
        state: VigilDurableReviewState.Reviewed,
      },
      rows: [row],
      pickerOpen: false,
    };
  }
}
