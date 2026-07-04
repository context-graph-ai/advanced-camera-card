import {
  CSSResultGroup,
  LitElement,
  TemplateResult,
  css,
  html,
  nothing,
} from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { PropertyValues } from 'lit';
import { QueryType } from '../../camera-manager/types.js';
import { VigilEventViewMedia } from '../../camera-manager/vigil/media.js';
import { VigilEventRow } from '../../camera-manager/vigil/types.js';
import { MEDIA_CHUNK_SIZE_DEFAULT } from '../../const.js';
import {
  VigilDurableReviewState,
  VigilReviewStateViewModel,
} from '../../camera-manager/vigil/review-state.js';
import { RemoveContextViewModifier } from '../../card-controller/view/modifiers/remove-context.js';
import {
  VigilCorrectionActionResult,
  VigilCorrectionActionState,
  VigilCorrectionsOverlayController,
} from '../../components-lib/vigil/corrections-overlay-controller.js';
import {
  VigilWhyDetailController,
  VigilWhyViewModel,
} from '../../components-lib/vigil/why-detail-controller.js';
import { ViewManagerEpoch } from '../../card-controller/view/types.js';
import { HomeAssistant } from '../../ha/types.js';
import { localize } from '../../localize/localize.js';
import { fireAdvancedCameraCardEvent } from '../../utils/fire-advanced-camera-card-event.js';
import { ViewMediaType } from '../../view/item.js';
import { EventMediaQuery } from '../../view/query.js';
import { QueryClassifier } from '../../view/query-classifier.js';
import { QueryResults } from '../../view/query-results.js';

@customElement('advanced-camera-card-vigil-overlay')
export class AdvancedCameraCardVigilOverlay extends LitElement {
  @property({ attribute: false })
  public hass?: HomeAssistant;

  @property({ attribute: false })
  public row?: VigilEventRow;

  @property({ attribute: false })
  public configuredClasses: string[] = [];

  @property({ attribute: false })
  public viewManagerEpoch?: ViewManagerEpoch;

  @property({ attribute: false })
  public cameraID?: string | null;

  @property({ attribute: false })
  public mediaType?: ViewMediaType | null;

  protected _correctionsController = new VigilCorrectionsOverlayController(this);
  protected _whyController = new VigilWhyDetailController(this);

  @state()
  protected _pickerOpen = false;

  @state()
  protected _pending = false;

  @state()
  protected _actionResult: VigilCorrectionActionResult | null = null;

  protected _actionResultRowSignature: string | null = null;

  @state()
  protected _why: VigilWhyViewModel | null = null;

  protected _whyRowSignature: string | null = null;

  @state()
  protected _otherLabel = '';

  protected willUpdate(changedProperties: PropertyValues): void {
    if (changedProperties.has('row')) {
      const previousRow = changedProperties.get('row') as VigilEventRow | undefined;
      if (this._rowAuthoritySignature(previousRow) !== this._rowAuthoritySignature(this.row)) {
        this._resetLocalRowState();
      }
    }
  }

  protected _rowAuthoritySignature(row?: VigilEventRow): string {
    return [
      row?.observation_id ?? '',
      row?.current_correction ?? '',
      row?.corrected_label ?? '',
      row?.entity_name ?? '',
      row?.confirmed ? 'confirmed' : '',
      row?.correction_recorded ? 'corrected' : '',
    ].join('|');
  }

  protected _resetLocalRowState(): void {
    this._actionResult = null;
    this._actionResultRowSignature = null;
    this._why = null;
    this._whyRowSignature = null;
    this._pickerOpen = false;
    this._otherLabel = '';
  }

  protected _getCurrentActionResult(): VigilCorrectionActionResult | null {
    return this.row &&
      this._actionResult &&
      this._actionResultRowSignature === this._rowAuthoritySignature(this.row)
      ? this._actionResult
      : null;
  }

  protected _getRowState(): VigilReviewStateViewModel | null {
    if (!this.row) {
      return null;
    }
    const actionResult = this._getCurrentActionResult();
    return actionResult
      ? actionResult.rowState
      : this._correctionsController.deriveRowState(this.row);
  }

  protected async _runCorrection(
    action: (
      hass: HomeAssistant,
      row: VigilEventRow,
    ) => Promise<VigilCorrectionActionResult>,
  ): Promise<void> {
    if (!this.hass || !this.row || this._pending) {
      return;
    }

    this._pending = true;
    const actionRow = this.row;
    const actionRowSignature = this._rowAuthoritySignature(actionRow);
    try {
      this._actionResult = await action(this.hass, actionRow);
      this._actionResultRowSignature = actionRowSignature;
      this._pickerOpen = this._actionResult.pickerOpen;
      if (this._actionResult.state === VigilCorrectionActionState.Done) {
        fireAdvancedCameraCardEvent(this, 'vigil:feed-refresh', {
          detectionID: actionRow.observation_id,
        });
      }
    } finally {
      this._pending = false;
    }
  }

  protected async _correctToOther(): Promise<void> {
    const label = this._otherLabel.trim();
    if (!label) {
      return;
    }
    await this._runCorrection((hass, row) =>
      this._correctionsController.correctToOther(hass, row, label),
    );
  }

  protected async _showWhy(): Promise<void> {
    if (!this.hass || !this.row || this._pending) {
      return;
    }

    const currentRowSignature = this._rowAuthoritySignature(this.row);
    if (this._why && this._whyRowSignature === currentRowSignature) {
      this._why = null;
      this._whyRowSignature = null;
      return;
    }

    this._pending = true;
    const whyRow = this.row;
    const whyRowSignature = this._rowAuthoritySignature(whyRow);
    try {
      this._why = await this._whyController.getWhy(this.hass, whyRow.observation_id);
      this._whyRowSignature = whyRowSignature;
    } finally {
      this._pending = false;
    }
  }

  protected _showLive(): void {
    this.viewManagerEpoch?.manager.setViewByParameters({
      params: {
        view: 'live',
        ...(this.cameraID ? { camera: this.cameraID } : {}),
        query: null,
        queryResults: null,
      },
    });
  }

  protected _createReviewMediaQuery(
    targetMediaType: ViewMediaType.Clip | ViewMediaType.Snapshot,
    cameraID: string,
  ): EventMediaQuery {
    const currentQuery = this.viewManagerEpoch?.manager.getView()?.query;
    const query = QueryClassifier.isEventQuery(currentQuery)
      ? currentQuery.clone()
      : new EventMediaQuery([
          {
            type: QueryType.Event,
            cameraIDs: new Set([cameraID]),
          },
        ]);

    const convertedQuery = targetMediaType === ViewMediaType.Clip
      ? query.convertToClipsQueries()
      : query.convertToSnapshotQueries();
    for (const rawQuery of convertedQuery.getQuery() ?? []) {
      rawQuery.limit ??= MEDIA_CHUNK_SIZE_DEFAULT;
    }
    return convertedQuery;
  }

  protected _hasTargetReviewResult(
    results: QueryResults,
    detectionID: string,
    targetMediaType: ViewMediaType.Clip | ViewMediaType.Snapshot,
  ): boolean {
    return !!results.getResults()?.some(
      (item) =>
        item instanceof VigilEventViewMedia &&
        item.getID() === detectionID &&
        item.getMediaType() === targetMediaType,
    );
  }

  protected async _showReviewMedia(
    targetMediaType: ViewMediaType.Clip | ViewMediaType.Snapshot,
  ): Promise<void> {
    const row = this.row;
    if (!row) {
      return;
    }
    if (targetMediaType === ViewMediaType.Clip && !row.clip_ref?.trim()) {
      return;
    }
    const cameraID = this.cameraID ?? row.camera_name;
    if (!cameraID) {
      return;
    }

    await this.viewManagerEpoch?.manager.setViewByParametersWithExistingQuery({
      params: {
        view: 'media',
        camera: cameraID,
        query: this._createReviewMediaQuery(targetMediaType, cameraID),
      },
      queryExecutorOptions: {
        selectResult: {
          id: row.observation_id,
        },
        rejectResults: (results) =>
          !this._hasTargetReviewResult(
            results,
            row.observation_id,
            targetMediaType,
          ),
      },
      modifiers: [new RemoveContextViewModifier(['timeline', 'mediaViewer'])],
    });
  }

  protected async _showClip(): Promise<void> {
    await this._showReviewMedia(ViewMediaType.Clip);
  }

  protected async _showSnapshot(): Promise<void> {
    await this._showReviewMedia(ViewMediaType.Snapshot);
  }

  protected _renderBadge(state: VigilReviewStateViewModel): TemplateResult {
    const actionResult = this._getCurrentActionResult();
    const label =
      actionResult?.state === VigilCorrectionActionState.CouldNotConfirm
        ? actionResult.label
        : state.state === VigilDurableReviewState.Confirmed
          ? localize('vigil.feed.confirmed')
          : state.state === VigilDurableReviewState.Enrolled
            ? localize('vigil.feed.named')
          : state.state === VigilDurableReviewState.Dismissed
            ? localize('vigil.feed.dismissed')
          : state.state === VigilDurableReviewState.Corrected
            ? localize('vigil.feed.corrected')
            : localize('vigil.feed.local_badge');
    const correction =
      state.state === VigilDurableReviewState.Corrected && state.toLabel
        ? html`<span class="vigil-overlay__correction"
            >${state.fromLabel} -&gt; ${state.toLabel}</span
          >`
        : state.state === VigilDurableReviewState.Enrolled && state.toLabel
          ? html`<span class="vigil-overlay__correction">${state.toLabel}</span>`
        : nothing;

    return html`
      <span class="vigil-overlay__badge">${label}</span>
      ${correction}
      ${state.state !== VigilDurableReviewState.Unreviewed
        ? html`<span class="vigil-overlay__attribution"
            >${localize('vigil.feed.saved_attribution')}</span
          >`
        : nothing}
    `;
  }

  protected _renderPicker(): TemplateResult | typeof nothing {
    if (!this._pickerOpen || !this.row) {
      return nothing;
    }

    const picker = this._correctionsController.getPickerViewModel(
      this.row,
      this.configuredClasses,
    );

    return html`
      <div class="vigil-overlay__picker" role="group" aria-label=${picker.title}>
        ${picker.chips.map(
          (chip) => html`
            <button
              type="button"
              class="vigil-overlay__button"
              ?disabled=${this._pending}
              @click=${() =>
                this._runCorrection((hass, row) =>
                  this._correctionsController.correctToKnownClass(hass, row, chip),
                )}
            >
              ${chip}
            </button>
          `,
        )}
        <button
          type="button"
          class="vigil-overlay__button"
          ?disabled=${this._pending}
          @click=${() => this._correctToOther()}
        >
          ${localize('vigil.corrections.other')}
        </button>
        <input
          class="vigil-overlay__input"
          aria-label=${localize('vigil.corrections.other')}
          .value=${this._otherLabel}
          ?disabled=${this._pending}
          @input=${(ev: Event) => {
            this._otherLabel = (ev.target as HTMLInputElement).value;
          }}
          @keydown=${(ev: KeyboardEvent) => {
            if (ev.key === 'Enter') {
              this._correctToOther();
            }
          }}
        />
      </div>
    `;
  }

  protected _renderWhy(): TemplateResult | typeof nothing {
    if (
      !this._why ||
      !this.row ||
      this._whyRowSignature !== this._rowAuthoritySignature(this.row)
    ) {
      return nothing;
    }

    return html`
      <div class="vigil-overlay__why">
        <span class="vigil-overlay__why-title">${this._why.stateLabel}</span>
        <code>${this._why.renderedText}</code>
      </div>
    `;
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this.hass || !this.row) {
      return nothing;
    }

    const rowState = this._getRowState();
    const strings = this._correctionsController.getRepresentativeStrings();
    const isClipReview = this.mediaType === ViewMediaType.Clip;

    return html`
      <section class="vigil-overlay">
        <div class="vigil-overlay__status">${rowState ? this._renderBadge(rowState) : nothing}</div>
        <div class="vigil-overlay__actions">
          ${this.viewManagerEpoch
            ? html`<button
                type="button"
                class="vigil-overlay__button"
                @click=${() => this._showLive()}
              >
                ${localize('common.live')}
              </button>`
            : nothing}
          ${this.viewManagerEpoch && isClipReview
            ? html`<button
                type="button"
                class="vigil-overlay__button"
                @click=${() => this._showSnapshot()}
              >
                ${localize('vigil.feed.back_to_snapshot')}
              </button>`
            : this.viewManagerEpoch && this.row.clip_ref?.trim()
              ? html`<button
                  type="button"
                  class="vigil-overlay__button"
                  @click=${() => this._showClip()}
                >
                  ${localize('vigil.feed.open_clip')}
                </button>`
              : nothing}
          <button
            type="button"
            class="vigil-overlay__button"
            ?disabled=${this._pending}
            @click=${() =>
              this._runCorrection((hass, row) =>
                this._correctionsController.looksRight(hass, row),
              )}
          >
            ${strings.looksRight}
          </button>
          <button
            type="button"
            class="vigil-overlay__button"
            ?disabled=${this._pending}
            @click=${() => {
              if (this.row) {
                this._pickerOpen = this._correctionsController.openChangePicker(
                  this.row,
                ).pickerOpen;
              }
            }}
          >
            ${strings.wrong}
          </button>
          <button
            type="button"
            class="vigil-overlay__button"
            ?disabled=${this._pending}
            @click=${() =>
              this._runCorrection((hass, row) =>
                this._correctionsController.nothingThere(hass, row),
              )}
          >
            ${strings.nothingThere}
          </button>
          <button
            type="button"
            class="vigil-overlay__button"
            ?disabled=${this._pending}
            @click=${() => {
              const name = window.prompt(localize('vigil.corrections.enroll_prompt'));
              const trimmed = name?.trim();
              if (trimmed) {
                void this._runCorrection((hass, row) =>
                  this._correctionsController.enrollAs(hass, row, trimmed),
                );
              }
            }}
          >
            ${localize('vigil.corrections.enroll')}
          </button>
          <button
            type="button"
            class="vigil-overlay__button"
            ?disabled=${this._pending}
            @click=${() => this._showWhy()}
          >
            ${localize('vigil.why.ready')}
          </button>
        </div>
        ${this._renderPicker()} ${this._renderWhy()}
      </section>
    `;
  }

  static get styles(): CSSResultGroup {
    return css`
      :host {
        display: block;
        width: 100%;
      }

      .vigil-overlay {
        display: grid;
        gap: 8px;
        color: var(--primary-text-color);
      }

      .vigil-overlay__status,
      .vigil-overlay__actions,
      .vigil-overlay__picker {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }

      .vigil-overlay__status:empty {
        display: none;
      }

      .vigil-overlay__button,
      .vigil-overlay__badge,
      .vigil-overlay__input {
        min-height: 32px;
        border: 0;
        border-radius: 6px;
        padding: 0 10px;
        font: inherit;
        white-space: nowrap;
      }

      .vigil-overlay__button {
        color: var(--primary-text-color);
        background: var(--secondary-background-color);
        cursor: pointer;
      }

      .vigil-overlay__button:disabled {
        opacity: 0.55;
        cursor: wait;
      }

      .vigil-overlay__input {
        box-sizing: border-box;
        width: 120px;
        color: var(--primary-text-color);
        background: var(--secondary-background-color);
      }

      .vigil-overlay__badge {
        display: inline-flex;
        align-items: center;
        background: var(--success-color, #3f8f46);
        color: var(--text-primary-color, #fff);
      }

      .vigil-overlay__correction,
      .vigil-overlay__attribution,
      .vigil-overlay__why-title {
        font-size: 12px;
        line-height: 1.2;
      }

      .vigil-overlay__why {
        display: grid;
        gap: 4px;
        width: 100%;
      }

      code {
        overflow: auto;
        max-height: 84px;
        border-radius: 6px;
        padding: 6px;
        background: var(--secondary-background-color);
        font-size: 11px;
        white-space: pre-wrap;
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'advanced-camera-card-vigil-overlay': AdvancedCameraCardVigilOverlay;
  }
}
