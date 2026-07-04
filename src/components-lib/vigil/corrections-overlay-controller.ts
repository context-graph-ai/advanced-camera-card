import { LitElement } from 'lit';
import {
  buildVigilEnrollPayload,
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

const VIGIL_CORRECTION_READBACK_LIMIT = 500;
const VIGIL_CORRECTION_READBACK_ATTEMPTS = 5;
const VIGIL_CORRECTION_READBACK_INTERVAL_MS = 1000;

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
      title: localize('vigil.corrections.picker_title'),
      chips: this.getPickerChips(configuredClasses, row.class_name),
      rowID: row.observation_id,
    };
  }

  public getRepresentativeStrings(): VigilCorrectionsStrings {
    return {
      pickerTitle: localize('vigil.corrections.picker_title'),
      looksRight: localize('vigil.corrections.looks_right'),
      wrong: localize('vigil.corrections.fix'),
      nothingThere: localize('vigil.corrections.nothing_there'),
      offline: localize('vigil.feed.offline'),
      couldNotConfirm: localize('vigil.feed.could_not_confirm'),
      confirmed: localize('vigil.feed.confirmed'),
      corrected: localize('vigil.feed.corrected'),
      localBadge: localize('vigil.feed.local_badge'),
      savedAttribution: localize('vigil.feed.saved_attribution'),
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
    const needsReviewCount = rows.filter(
      (row) =>
        deriveVigilDurableReviewState(row).state ===
        VigilDurableReviewState.Unreviewed,
    ).length;
    return {
      selected: 'needs_review',
      needsReviewCount,
    };
  }

  public openChangePicker(_row: VigilEventRow): {
    state: VigilCorrectionActionState;
    pickerOpen: boolean;
  } {
    void _row;
    this._host.requestUpdate();
    return {
      state: VigilCorrectionActionState.PickerOpen,
      pickerOpen: true,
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

  /**
   * Enroll this detection's subject as a named entity ("mark as Roshan"). The
   * readback confirms once the server-authoritative row carries entity_name.
   */
  public async enrollAs(
    hass: HomeAssistant,
    row: VigilEventRow,
    name: string,
  ): Promise<VigilCorrectionActionResult> {
    return this._publish(
      hass,
      row,
      buildVigilEnrollPayload(row.observation_id, name),
    );
  }

  public async readBackAfterColdReload(
    hass: HomeAssistant,
  ): Promise<{ rows: { row: VigilEventRow; state: VigilReviewStateViewModel }[] }> {
    const rows = await hass.callWS<VigilEventRow[]>({
      type: 'vigil/events/list',
      limit: VIGIL_CORRECTION_READBACK_LIMIT,
    });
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
      return this._couldNotConfirm(row, [row]);
    }

    let latestRows = [row];
    let latestRow = row;
    let latestRowState = deriveVigilDurableReviewState(row);
    for (let attempt = 0; attempt < VIGIL_CORRECTION_READBACK_ATTEMPTS; attempt++) {
      try {
        await new Promise((resolve) =>
          setTimeout(resolve, VIGIL_CORRECTION_READBACK_INTERVAL_MS),
        );
        const rows =
          (await hass.callWS<VigilEventRow[]>({
            type: 'vigil/events/list',
            limit: VIGIL_CORRECTION_READBACK_LIMIT,
          })) ?? [];
        latestRows = rows;
        latestRow =
          rows.find((candidate) => candidate.observation_id === row.observation_id) ??
          row;
        latestRowState = deriveVigilDurableReviewState(latestRow);
        if (this._matchesRequestedCorrection(latestRowState, payload, latestRow)) {
          this._host.requestUpdate();
          return {
            state: VigilCorrectionActionState.Done,
            label:
              latestRowState.state === VigilDurableReviewState.Confirmed
                ? localize('vigil.feed.confirmed')
                : latestRowState.state === VigilDurableReviewState.Enrolled
                  ? localize('vigil.feed.named')
                : latestRowState.state === VigilDurableReviewState.Dismissed
                  ? localize('vigil.feed.dismissed')
                  : localize('vigil.feed.corrected'),
            rowState: latestRowState,
            rows: latestRows,
            pickerOpen: false,
          };
        }
      } catch {
        continue;
      }
    }

    return this._couldNotConfirm(latestRow, latestRows);
  }

  protected _couldNotConfirm(
    row: VigilEventRow,
    rows: VigilEventRow[],
  ): VigilCorrectionActionResult {
    this._host.requestUpdate();
    return {
      state: VigilCorrectionActionState.CouldNotConfirm,
      label: localize('vigil.feed.could_not_confirm'),
      rowState: deriveVigilDurableReviewState(row),
      rows,
      pickerOpen: false,
    };
  }

  protected _matchesRequestedCorrection(
    rowState: VigilReviewStateViewModel,
    payload: VigilCorrectionPayload,
    row: VigilEventRow,
  ): boolean {
    if (payload.correction_type === 'enroll') {
      // Enrollment is confirmed by the server-authoritative name on the row.
      return (
        rowState.state === VigilDurableReviewState.Enrolled &&
        rowState.currentCorrection === 'Enroll' &&
        rowState.toLabel === payload.label &&
        row.entity_name === payload.label
      );
    }
    if (payload.correction_type === 'identity') {
      return (
        rowState.state === VigilDurableReviewState.Confirmed &&
        rowState.currentCorrection === 'Identity'
      );
    }
    if (payload.correction_type === 'wrong_class') {
      return (
        rowState.state === VigilDurableReviewState.Corrected &&
        rowState.currentCorrection === 'WrongClass' &&
        rowState.toLabel === payload.label
      );
    }
    if (payload.correction_type === 'false_alarm') {
      return (
        rowState.state === VigilDurableReviewState.Dismissed &&
        rowState.currentCorrection === 'FalseAlarm'
      );
    }
    return false;
  }
}
