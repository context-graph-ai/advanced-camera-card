import { LitElement } from 'lit';
import {
  deriveVigilDurableReviewState,
  VigilDurableReviewState,
  VigilReviewStateViewModel,
} from '../../camera-manager/vigil/review-state';
import { VigilEventRow } from '../../camera-manager/vigil/types';
import { normalizeHomeAssistantObjectID } from '../../camera-manager/vigil/camera-id';
import { signVigilSnapshotURLs } from '../../camera-manager/vigil/signed-snapshot-url';
import { HomeAssistant } from '../../ha/types';
import { localize } from '../../localize/localize';

export enum VigilFeedState {
  Ready = 'ready',
  Loading = 'loading',
  Empty = 'empty',
  Error = 'error',
}

export interface VigilFeedRowViewModel {
  row: VigilEventRow;
  review: VigilReviewStateViewModel;
  liveState: 'live' | 'offline' | 'blank';
  liveLabel: string;
  snapshotURL: string | null;
}

export interface VigilFeedViewModel {
  state: VigilFeedState;
  stateLabel: string;
  rows: VigilFeedRowViewModel[];
  selectedFilter: string;
  needsReviewCount: number;
}

export const VIGIL_FEED_DEFAULT_LIMIT = 20;
export const VIGIL_FEED_MAX_LIMIT = 50;
export const VIGIL_FEED_REFRESH_INTERVAL_MS = 45 * 1000;
export const VIGIL_FEED_ERROR_BACKOFF_MS = 5 * 1000;

export interface VigilFeedOptions {
  limit?: number | null;
  forceRefresh?: boolean;
}

export class VigilFeedController {
  protected _host: LitElement;
  protected _inFlight: { limit: number; promise: Promise<VigilFeedViewModel> } | null =
    null;
  protected _cached:
    | { limit: number; expiresAt: number; viewModel: VigilFeedViewModel }
    | null = null;

  constructor(host: LitElement) {
    this._host = host;
  }

  public async getFeed(
    hass: HomeAssistant,
    options?: VigilFeedOptions,
  ): Promise<VigilFeedViewModel> {
    const limit = this._boundedLimit(options?.limit);
    const now = Date.now();
    if (
      !options?.forceRefresh &&
      this._cached?.limit === limit &&
      this._cached.expiresAt > now
    ) {
      return this._cached.viewModel;
    }

    if (!options?.forceRefresh && this._inFlight?.limit === limit) {
      return this._inFlight.promise;
    }

    const promise = this._loadFeed(hass, limit);
    this._inFlight = { limit, promise };
    try {
      const viewModel = await promise;
      this._cached = {
        limit,
        expiresAt:
          Date.now() +
          (viewModel.state === VigilFeedState.Error
            ? VIGIL_FEED_ERROR_BACKOFF_MS
            : VIGIL_FEED_REFRESH_INTERVAL_MS),
        viewModel,
      };
      return viewModel;
    } finally {
      if (this._inFlight?.promise === promise) {
        this._inFlight = null;
      }
    }
  }

  protected _boundedLimit(limit?: number | null): number {
    if (limit === undefined || limit === null || Number.isNaN(limit)) {
      return VIGIL_FEED_DEFAULT_LIMIT;
    }
    if (limit <= 0) {
      return 0;
    }
    return Math.min(Math.trunc(limit), VIGIL_FEED_MAX_LIMIT);
  }

  protected async _loadFeed(
    hass: HomeAssistant,
    limit: number,
  ): Promise<VigilFeedViewModel> {
    let rows: VigilEventRow[];
    try {
      rows =
        (await hass.callWS<VigilEventRow[]>({
          type: 'vigil/events/list',
          limit,
        })) ?? [];
    } catch {
      this._host.requestUpdate();
      return {
        state: VigilFeedState.Error,
        stateLabel: localize('vigil.feed.error'),
        rows: [],
        selectedFilter: 'needs_review',
        needsReviewCount: 0,
      };
    }

    if (!rows.length) {
      this._host.requestUpdate();
      return {
        state: VigilFeedState.Empty,
        stateLabel: localize('vigil.feed.all_caught_up'),
        rows: [],
        selectedFilter: 'needs_review',
        needsReviewCount: 0,
      };
    }

    const signedSnapshotURLs = await signVigilSnapshotURLs(hass, rows);
    const viewRows = rows.map((row) => {
      const liveTile = this.getLiveTile(hass, row.camera_name);
      return {
        row,
        review: deriveVigilDurableReviewState(row),
        liveState: liveTile.state,
        liveLabel: liveTile.label,
        snapshotURL: signedSnapshotURLs.get(row.observation_id) ?? null,
      };
    });

    this._host.requestUpdate();
    return {
      state: VigilFeedState.Ready,
      stateLabel: '',
      rows: viewRows,
      selectedFilter: 'needs_review',
      needsReviewCount: viewRows.filter(
        (row) => row.review.state === VigilDurableReviewState.Unreviewed,
      ).length,
    };
  }

  public getLiveTile(hass: HomeAssistant, cameraSlug: string): {
    state: 'live' | 'offline' | 'blank';
    label: string;
  } {
    const objectID = normalizeHomeAssistantObjectID(cameraSlug);
    const entity = objectID ? hass.states?.[`camera.${objectID}`] : null;
    if (!entity || entity.state === 'unavailable' || entity.state === 'offline') {
      return {
        state: 'offline',
        label: localize('vigil.feed.offline'),
      };
    }
    return {
      state: 'live',
      label: localize('common.live'),
    };
  }
}
