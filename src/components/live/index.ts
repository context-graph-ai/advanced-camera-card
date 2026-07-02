import {
  CSSResultGroup,
  css,
  html,
  LitElement,
  TemplateResult,
  unsafeCSS,
  nothing,
} from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { CameraManager } from '../../camera-manager/manager.js';
import { MicrophoneState } from '../../card-controller/types.js';
import { ViewManagerEpoch } from '../../card-controller/view/types.js';
import { LiveController } from '../../components-lib/live/live-controller.js';
import { LiveConfig } from '../../config/schema/live.js';
import { CardWideConfig } from '../../config/schema/types.js';
import { HomeAssistant } from '../../ha/types.js';
import basicBlockStyle from '../../scss/basic-block.scss';
import './grid.js';
import '../vigil/feed-strip.js';

@customElement('advanced-camera-card-live')
export class AdvancedCameraCardLive extends LitElement {
  @property({ attribute: false })
  public hass?: HomeAssistant;

  @property({ attribute: false })
  public viewManagerEpoch?: ViewManagerEpoch;

  @property({ attribute: false })
  public liveConfig?: LiveConfig;

  @property({ attribute: false })
  public cameraManager?: CameraManager;

  @property({ attribute: false })
  public cardWideConfig?: CardWideConfig;

  @property({ attribute: false })
  public microphoneState?: MicrophoneState;

  @property({ attribute: false })
  public triggeredCameraIDs?: Set<string>;

  protected _controller = new LiveController(this);

  protected _getVigilCameraIDsInActiveLiveView(): Set<string> {
    const view = this.viewManagerEpoch?.manager.getView();
    const store = this.cameraManager?.getStore();
    if (!view?.is('live') || !store) {
      return new Set();
    }

    const cameraIDs = view.isGrid()
      ? store.getCameraIDs()
      : view.camera
        ? store.getAllDependentCameras(view.camera)
        : new Set<string>();

    return new Set(
      [...cameraIDs].filter(
        (cameraID) => store.getCameraConfig(cameraID)?.engine === 'vigil',
      ),
    );
  }

  protected render(): TemplateResult | void {
    if (!this.hass || !this.cameraManager) {
      return;
    }

    const vigilCameraIDs = this._getVigilCameraIDsInActiveLiveView();
    return html`
      <div class="live-stack">
        <advanced-camera-card-live-grid
          .hass=${this.hass}
          .viewManagerEpoch=${this.viewManagerEpoch}
          .liveConfig=${this.liveConfig}
          .inBackground=${this._controller.isInBackground()}
          .cardWideConfig=${this.cardWideConfig}
          .cameraManager=${this.cameraManager}
          .microphoneState=${this.microphoneState}
          .triggeredCameraIDs=${this.triggeredCameraIDs}
        >
        </advanced-camera-card-live-grid>
        ${vigilCameraIDs.size
          ? html`<advanced-camera-card-vigil-feed-strip
              .hass=${this.hass}
              .viewManagerEpoch=${this.viewManagerEpoch}
              .cameraManager=${this.cameraManager}
              .cameraIDs=${vigilCameraIDs}
              .cardWideConfig=${this.cardWideConfig}
            ></advanced-camera-card-vigil-feed-strip>`
          : nothing}
      </div>
    `;
  }

  static get styles(): CSSResultGroup {
    return [
      unsafeCSS(basicBlockStyle),
      css`
        .live-stack {
          display: flex;
          flex-direction: column;
          height: 100%;
          min-height: 0;
          width: 100%;
        }

        advanced-camera-card-live-grid {
          flex: 1 1 auto;
          min-height: 0;
        }
      `,
    ];
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'advanced-camera-card-live': AdvancedCameraCardLive;
  }
}
