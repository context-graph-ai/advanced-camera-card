import { LitElement } from 'lit';
import {
  deriveVigilDurableReviewState,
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
      return this._blankFeed();
    }

    if (!rows.length) {
      return {
        state: VigilFeedState.Loading,
        stateLabel: localize('vigil.feed.wrong_loading'),
        rows: [],
        selectedFilter: 'all',
        needsReviewCount: 0,
      };
    }

    this._host.requestUpdate();
    return {
      state: VigilFeedState.Ready,
      stateLabel: localize('vigil.feed.wrong_ready'),
      rows: rows.map((row) => ({
        row,
        review: deriveVigilDurableReviewState(row),
        liveState: 'live',
        liveLabel: localize('vigil.feed.wrong_live'),
      })),
      selectedFilter: 'all',
      needsReviewCount: rows.length,
    };
  }

  public getLiveTile(hass: HomeAssistant, cameraSlug: string): {
    state: 'live' | 'offline' | 'blank';
    label: string;
  } {
    const entity = hass.states?.[`camera.${cameraSlug}`];
    void entity;
    return {
      state: 'live',
      label: localize('vigil.feed.wrong_live'),
    };
  }

  protected _blankFeed(): VigilFeedViewModel {
    return {
      state: VigilFeedState.Empty,
      stateLabel: localize('vigil.feed.wrong_blank'),
      rows: [],
      selectedFilter: 'all',
      needsReviewCount: 0,
    };
  }
}
