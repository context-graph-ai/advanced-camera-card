import {
  CSSResultGroup,
  LitElement,
  PropertyValues,
  TemplateResult,
  css,
  html,
  nothing,
} from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { CameraManager } from '../../camera-manager/manager.js';
import { resolveVigilCardCameraID } from '../../camera-manager/vigil/camera-id.js';
import { getVigilEventLabel } from '../../camera-manager/vigil/types.js';
import { VigilEventViewMedia } from '../../camera-manager/vigil/media.js';
import { VigilDurableReviewState } from '../../camera-manager/vigil/review-state.js';
import { QueryType } from '../../camera-manager/types.js';
import {
  VigilFeedController,
  VIGIL_FEED_DEFAULT_LIMIT,
  VIGIL_FEED_REFRESH_INTERVAL_MS,
  VigilFeedRowViewModel,
  VigilFeedState,
  VigilFeedViewModel,
} from '../../components-lib/vigil/feed-controller.js';
import { RemoveContextViewModifier } from '../../card-controller/view/modifiers/remove-context.js';
import { ViewManagerEpoch } from '../../card-controller/view/types.js';
import { CardWideConfig } from '../../config/schema/types.js';
import { HomeAssistant } from '../../ha/types.js';
import { localize } from '../../localize/localize.js';
import { stopEventFromActivatingCardWideActions } from '../../utils/action.js';
import { ViewMediaType } from '../../view/item.js';
import { EventMediaQuery } from '../../view/query.js';
import { QueryResults } from '../../view/query-results.js';
import '../icon.js';
import { renderProgressIndicator } from '../progress-indicator.js';

const setContentsChanged = <T,>(value?: Set<T>, oldValue?: Set<T>): boolean => {
  if (value === oldValue) {
    return false;
  }
  if ((value?.size ?? 0) !== (oldValue?.size ?? 0)) {
    return true;
  }
  return [...(value ?? [])].some((item) => !oldValue?.has(item));
};

const createLoadingViewModel = (): VigilFeedViewModel => ({
  state: VigilFeedState.Loading,
  stateLabel: localize('vigil.feed.loading'),
  rows: [],
  selectedFilter: 'needs_review',
  needsReviewCount: 0,
});

@customElement('advanced-camera-card-vigil-feed-strip')
export class AdvancedCameraCardVigilFeedStrip extends LitElement {
  @property({ attribute: false })
  public hass?: HomeAssistant;

  @property({ attribute: false })
  public viewManagerEpoch?: ViewManagerEpoch;

  @property({ attribute: false })
  public cameraManager?: CameraManager;

  @property({ attribute: false, hasChanged: setContentsChanged })
  public cameraIDs?: Set<string>;

  @property({ attribute: false })
  public cardWideConfig?: CardWideConfig;

  protected _controller = new VigilFeedController(this);
  protected _refreshTimerID: number | null = null;
  protected _requestID = 0;

  @state()
  protected _feed: VigilFeedViewModel = createLoadingViewModel();

  protected _refreshHandler = (): void => {
    this._loadFeed({ forceRefresh: true });
  };

  public connectedCallback(): void {
    super.connectedCallback();
    this._refreshTimerID = window.setInterval(
      this._refreshHandler,
      VIGIL_FEED_REFRESH_INTERVAL_MS,
    );
    window.addEventListener(
      'advanced-camera-card:vigil:feed-refresh',
      this._refreshHandler,
    );
  }

  public disconnectedCallback(): void {
    if (this._refreshTimerID !== null) {
      window.clearInterval(this._refreshTimerID);
      this._refreshTimerID = null;
    }
    window.removeEventListener(
      'advanced-camera-card:vigil:feed-refresh',
      this._refreshHandler,
    );
    super.disconnectedCallback();
  }

  protected updated(changedProps: PropertyValues): void {
    const hassBecameAvailable =
      changedProps.has('hass') && !changedProps.get('hass') && this.hass;
    if (hassBecameAvailable || changedProps.has('cameraIDs')) {
      this._loadFeed();
    }
  }

  protected async _loadFeed(options?: { forceRefresh?: boolean }): Promise<void> {
    if (!this.hass) {
      return;
    }

    const requestID = ++this._requestID;
    const viewModel = await this._controller.getFeed(this.hass, {
      limit: VIGIL_FEED_DEFAULT_LIMIT,
      forceRefresh: options?.forceRefresh,
    });
    if (requestID !== this._requestID) {
      return;
    }

    this._feed = this._filterFeed(viewModel);
  }

  protected _filterFeed(viewModel: VigilFeedViewModel): VigilFeedViewModel {
    const store = this.cameraManager?.getStore();
    if (viewModel.state !== VigilFeedState.Ready || !store || !this.cameraIDs?.size) {
      return viewModel;
    }

    const rows = viewModel.rows.filter((row) => {
      const resolved = resolveVigilCardCameraID(store, row.row);
      return resolved.matched && this.cameraIDs?.has(resolved.cameraID);
    });

    if (!rows.length) {
      return {
        state: VigilFeedState.Empty,
        stateLabel: localize('vigil.feed.all_caught_up'),
        rows: [],
        selectedFilter: viewModel.selectedFilter,
        needsReviewCount: 0,
      };
    }

    return {
      ...viewModel,
      rows,
      needsReviewCount: rows.filter(
        (row) => row.review.state === VigilDurableReviewState.Unreviewed,
      ).length,
    };
  }

  protected _getReviewLabel(row: VigilFeedRowViewModel): string {
    if (row.review.state === VigilDurableReviewState.Confirmed) {
      return localize('vigil.feed.confirmed');
    }
    if (row.review.state === VigilDurableReviewState.Corrected) {
      return localize('vigil.feed.corrected');
    }
    if (row.review.state === VigilDurableReviewState.Dismissed) {
      return localize('vigil.feed.dismissed');
    }
    if (row.review.state === VigilDurableReviewState.Enrolled) {
      return localize('vigil.feed.named');
    }
    return localize('vigil.feed.needs_review');
  }

  protected _formatObservedAt(value: string): string {
    const observedAt = new Date(value);
    if (Number.isNaN(observedAt.getTime())) {
      return '';
    }
    return observedAt.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  protected _getMedia(
    row: VigilFeedRowViewModel,
    mediaType: ViewMediaType,
  ): VigilEventViewMedia {
    const store = this.cameraManager?.getStore();
    const resolved = store ? resolveVigilCardCameraID(store, row.row) : null;
    return new VigilEventViewMedia(
      mediaType,
      resolved?.cameraID ?? row.row.camera_name,
      row.row,
      row.snapshotURL,
    );
  }

  protected _openMedia(
    row: VigilFeedRowViewModel,
    mediaType: ViewMediaType,
    ev?: Event,
  ): void {
    if (ev) {
      stopEventFromActivatingCardWideActions(ev);
    }

    const media = this._getMedia(row, mediaType);
    const cameraID = media.getCameraID();
    if (!cameraID) {
      return;
    }

    this.viewManagerEpoch?.manager.setViewByParameters({
      params: {
        view: 'media',
        camera: cameraID,
        query: new EventMediaQuery([
          {
            type: QueryType.Event,
            cameraIDs: new Set([cameraID]),
            limit: VIGIL_FEED_DEFAULT_LIMIT,
            ...(mediaType === ViewMediaType.Clip
              ? { hasClip: true }
              : { hasSnapshot: true }),
          },
        ]),
        queryResults: new QueryResults({
          results: [media],
          selectedIndex: 0,
        }),
      },
      modifiers: [new RemoveContextViewModifier(['timeline', 'mediaViewer'])],
    });
  }

  protected _renderRow(row: VigilFeedRowViewModel): TemplateResult {
    const hasClip = !!row.row.clip_ref?.trim();
    return html`
      <div class="vigil-feed-strip__item" role="listitem">
        <button
          type="button"
          class="vigil-feed-strip__thumb-button"
          @click=${(ev: Event) => this._openMedia(row, ViewMediaType.Snapshot, ev)}
        >
          ${row.snapshotURL
            ? html`<img
                class="vigil-feed-strip__thumb"
                src=${row.snapshotURL}
                alt=${getVigilEventLabel(row.row)}
              />`
            : html`<div class="vigil-feed-strip__thumb-placeholder">
                ${renderProgressIndicator({
                  cardWideConfig: this.cardWideConfig,
                  size: 'small',
                })}
              </div>`}
          <span class="vigil-feed-strip__meta">
            <span class="vigil-feed-strip__class"
              >${getVigilEventLabel(row.row)}</span
            >
            <span class="vigil-feed-strip__subline">
              ${this._formatObservedAt(row.row.observed_at)}
              ${row.row.zone ? html`<span>${row.row.zone}</span>` : nothing}
            </span>
            <span class="vigil-feed-strip__badge">${this._getReviewLabel(row)}</span>
          </span>
        </button>
        ${hasClip
          ? html`<button
              type="button"
              class="vigil-feed-strip__clip"
              title=${localize('vigil.feed.open_clip')}
              @click=${(ev: Event) => this._openMedia(row, ViewMediaType.Clip, ev)}
            >
              <advanced-camera-card-icon
                .icon=${{ icon: 'mdi:movie-open-play' }}
              ></advanced-camera-card-icon>
            </button>`
          : nothing}
      </div>
    `;
  }

  protected render(): TemplateResult {
    if (this._feed.state === VigilFeedState.Loading) {
      return html`
        <section class="vigil-feed-strip" aria-label=${localize('vigil.feed.title')}>
          ${renderProgressIndicator({
            message: this._feed.stateLabel,
            cardWideConfig: this.cardWideConfig,
            size: 'small',
          })}
        </section>
      `;
    }

    if (
      this._feed.state === VigilFeedState.Error ||
      this._feed.state === VigilFeedState.Empty
    ) {
      return html`
        <section class="vigil-feed-strip" aria-label=${localize('vigil.feed.title')}>
          <div class="vigil-feed-strip__state">${this._feed.stateLabel}</div>
        </section>
      `;
    }

    return html`
      <section class="vigil-feed-strip" aria-label=${localize('vigil.feed.title')}>
        <div class="vigil-feed-strip__header">
          <span>${localize('vigil.feed.title')}</span>
          <span
            >${this._feed.needsReviewCount}
            ${localize('vigil.feed.needs_review')}</span
          >
        </div>
        <div class="vigil-feed-strip__rows" role="list">
          ${this._feed.rows.map((row) => this._renderRow(row))}
        </div>
      </section>
    `;
  }

  static get styles(): CSSResultGroup {
    return css`
      :host {
        display: block;
        width: 100%;
        background: var(--card-background-color);
        border-top: 1px solid var(--divider-color);
      }

      .vigil-feed-strip {
        box-sizing: border-box;
        display: grid;
        gap: 6px;
        padding: 8px;
      }

      .vigil-feed-strip__header {
        align-items: center;
        color: var(--secondary-text-color);
        display: flex;
        font-size: 12px;
        justify-content: space-between;
        line-height: 16px;
      }

      .vigil-feed-strip__rows {
        display: flex;
        gap: 8px;
        overflow-x: auto;
        overflow-y: hidden;
        padding-bottom: 2px;
        scrollbar-width: thin;
      }

      .vigil-feed-strip__item {
        display: grid;
        flex: 0 0 132px;
        gap: 4px;
        grid-template-columns: minmax(0, 1fr) 28px;
      }

      .vigil-feed-strip__thumb-button,
      .vigil-feed-strip__clip {
        appearance: none;
        background: var(--secondary-background-color);
        border: 1px solid var(--divider-color);
        border-radius: 6px;
        color: var(--primary-text-color);
        cursor: pointer;
        font: inherit;
        margin: 0;
        padding: 0;
      }

      .vigil-feed-strip__thumb-button {
        display: grid;
        gap: 4px;
        grid-template-rows: 72px auto;
        min-width: 0;
        overflow: hidden;
        text-align: left;
      }

      .vigil-feed-strip__thumb-button:focus-visible,
      .vigil-feed-strip__clip:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }

      .vigil-feed-strip__thumb {
        display: block;
        height: 72px;
        object-fit: cover;
        width: 100%;
      }

      .vigil-feed-strip__thumb-placeholder {
        align-items: center;
        display: flex;
        height: 72px;
        justify-content: center;
      }

      .vigil-feed-strip__meta {
        display: grid;
        gap: 2px;
        min-width: 0;
        padding: 0 6px 6px;
      }

      .vigil-feed-strip__class,
      .vigil-feed-strip__subline,
      .vigil-feed-strip__badge {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .vigil-feed-strip__class {
        font-size: 13px;
        line-height: 16px;
      }

      .vigil-feed-strip__subline {
        color: var(--secondary-text-color);
        display: flex;
        font-size: 11px;
        gap: 6px;
        line-height: 14px;
      }

      .vigil-feed-strip__badge {
        color: var(--primary-color);
        font-size: 11px;
        line-height: 14px;
      }

      .vigil-feed-strip__clip {
        align-items: center;
        display: flex;
        height: 28px;
        justify-content: center;
        min-width: 0;
      }

      .vigil-feed-strip__state {
        color: var(--secondary-text-color);
        font-size: 12px;
        line-height: 16px;
        min-height: 28px;
        display: flex;
        align-items: center;
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'advanced-camera-card-vigil-feed-strip': AdvancedCameraCardVigilFeedStrip;
  }
}
