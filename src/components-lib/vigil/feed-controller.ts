import { LitElement } from 'lit';
import {
  deriveVigilDurableReviewState,
  VigilDurableReviewState,
  VigilReviewStateViewModel,
} from '../../camera-manager/vigil/review-state';
import { VigilEventRow } from '../../camera-manager/vigil/types';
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
}

export interface VigilFeedViewModel {
  state: VigilFeedState;
  stateLabel: string;
  rows: VigilFeedRowViewModel[];
  selectedFilter: string;
  needsReviewCount: number;
}

const normalizeHomeAssistantObjectID = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_+/gu, '_');

export class VigilFeedController {
  protected _host: LitElement;

  constructor(host: LitElement) {
    this._host = host;
  }

  public async getFeed(hass: HomeAssistant): Promise<VigilFeedViewModel> {
    let rows: VigilEventRow[];
    try {
      rows = (await hass.callWS<VigilEventRow[]>({ type: 'vigil/events/list' })) ?? [];
    } catch {
      return {
        state: VigilFeedState.Error,
        stateLabel: localize('vigil.feed.error'),
        rows: [],
        selectedFilter: 'needs_review',
        needsReviewCount: 0,
      };
    }

    if (!rows.length) {
      return {
        state: VigilFeedState.Empty,
        stateLabel: localize('vigil.feed.all_caught_up'),
        rows: [],
        selectedFilter: 'needs_review',
        needsReviewCount: 0,
      };
    }

    const viewRows = rows.map((row) => {
      const liveTile = this.getLiveTile(hass, row.camera_name);
      return {
        row,
        review: deriveVigilDurableReviewState(row),
        liveState: liveTile.state,
        liveLabel: liveTile.label,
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
    const entity = hass.states?.[`camera.${normalizeHomeAssistantObjectID(cameraSlug)}`];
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
