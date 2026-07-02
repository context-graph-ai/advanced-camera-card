import {
  CSSResultGroup,
  html,
  LitElement,
  PropertyValues,
  TemplateResult,
  unsafeCSS,
} from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { guard } from 'lit/directives/guard.js';
import { createRef, Ref, ref } from 'lit/directives/ref.js';
import { CameraManager } from '../../camera-manager/manager.js';
import { ViewManagerEpoch } from '../../card-controller/view/types.js';
import { LazyLoadController } from '../../components-lib/lazy-load-controller.js';
import { ZoomSettingsObserved } from '../../components-lib/zoom/types.js';
import { handleZoomSettingsObservedEvent } from '../../components-lib/zoom/zoom-view-context.js';
import { CameraConfig } from '../../config/schema/cameras.js';
import { CardWideConfig } from '../../config/schema/types.js';
import { ViewerConfig } from '../../config/schema/viewer.js';
import { canonicalizeHAURL } from '../../ha/canonical-url.js';
import { isHARelativeURL } from '../../ha/is-ha-relative-url.js';
import { ResolvedMediaCache, resolveMedia } from '../../ha/resolved-media.js';
import { homeAssistantSignPath } from '../../ha/sign-path.js';
import { HomeAssistant, ResolvedMedia } from '../../ha/types.js';
import { createProxiedEndpointIfNecessary } from '../../ha/web-proxy.js';
import '../../patches/ha-hls-player.js';
import viewerProviderStyle from '../../scss/viewer-provider.scss';
import { MediaPlayer, MediaPlayerController, MediaPlayerElement } from '../../types.js';
import { errorToConsole } from '../../utils/basic.js';
import { ViewItemClassifier } from '../../view/item-classifier.js';
import { VideoContentType, ViewMedia, ViewMediaType } from '../../view/item.js';
import { QueryClassifier } from '../../view/query-classifier.js';
import { VigilEventViewMedia } from '../../camera-manager/vigil/media.js';
import '../image-player.js';
import { renderMessage } from '../message.js';
import { renderProgressIndicator } from '../progress-indicator.js';
import '../video-player.js';
import '../vigil/overlay.js';
import './../media-dimensions-container';
import { localize } from '../../localize/localize.js';

@customElement('advanced-camera-card-viewer-provider')
export class AdvancedCameraCardViewerProvider extends LitElement implements MediaPlayer {
  @property({ attribute: false })
  public hass?: HomeAssistant;

  @property({ attribute: false })
  public viewManagerEpoch?: ViewManagerEpoch;

  @property({ attribute: false })
  public media?: ViewMedia;

  @property({ attribute: false })
  public viewerConfig?: ViewerConfig;

  @property({ attribute: false })
  public resolvedMediaCache?: ResolvedMediaCache;

  @property({ attribute: false })
  public cameraManager?: CameraManager;

  @property({ attribute: false })
  public cardWideConfig?: CardWideConfig;

  protected _refProvider: Ref<MediaPlayerElement> = createRef();
  protected _refContainer: Ref<HTMLElement> = createRef();
  protected _lazyLoadController: LazyLoadController = new LazyLoadController(this);

  @state()
  protected _url: string | null = null;

  constructor() {
    super();
    this._lazyLoadController.addListener((loaded) => loaded && this._setURL());
  }

  public async getMediaPlayerController(): Promise<MediaPlayerController | null> {
    await this.updateComplete;
    return (await this._refProvider.value?.getMediaPlayerController()) ?? null;
  }

  protected async _switchToRelatedClipView(): Promise<void> {
    const view = this.viewManagerEpoch?.manager.getView();
    if (
      !this.hass ||
      !view ||
      !this.cameraManager ||
      !this.media ||
      // If this specific media item has no clip, then do nothing (even if all
      // the other media items do).
      !ViewItemClassifier.isEvent(this.media) ||
      (this.media instanceof VigilEventViewMedia && !this.media.hasClip()) ||
      !QueryClassifier.isEventQuery(view.query)
    ) {
      return;
    }

    // Convert the query to a clips equivalent.
    const clipQuery = view.query.clone();
    clipQuery.convertToClipsQueries();

    const queries = clipQuery.getQuery();
    if (!queries) {
      return;
    }

    await this.viewManagerEpoch?.manager.setViewByParametersWithExistingQuery({
      params: {
        view: 'media',
        query: clipQuery,
      },
      queryExecutorOptions: {
        selectResult: {
          id: this.media.getID() ?? undefined,
        },
        rejectResults: (results) => !results.hasSelectedResult(),
      },
    });
  }

  protected async _setURL(): Promise<void> {
    if (
      !this.media ||
      !this.hass ||
      !this._lazyLoadController?.isLoaded()
    ) {
      return;
    }

    if (
      this.media instanceof VigilEventViewMedia &&
      this.media.getMediaType() === ViewMediaType.Snapshot
    ) {
      this._url = this.media.getSignedSnapshotURL();
      return;
    }

    const mediaContentID = this.media.getContentID();
    if (!mediaContentID) {
      return;
    }

    let resolvedMedia: ResolvedMedia | null =
      this.resolvedMediaCache?.get(mediaContentID) ?? null;
    if (!resolvedMedia) {
      resolvedMedia = await resolveMedia(
        this.hass,
        mediaContentID,
        this.resolvedMediaCache,
      );
    }

    if (!resolvedMedia) {
      return;
    }

    const unsignedURL = resolvedMedia.url;
    if (this.media instanceof VigilEventViewMedia && isHARelativeURL(unsignedURL)) {
      this._url = unsignedURL;
      return;
    }
    if (isHARelativeURL(unsignedURL)) {
      // No need to proxy or sign local resolved URLs.
      this._url = canonicalizeHAURL(this.hass, unsignedURL);
      return;
    }

    const cameraID = this.media.getCameraID();
    const camera = cameraID ? this.cameraManager?.getStore().getCamera(cameraID) : null;
    const proxyConfig = camera?.getProxyConfig();

    if (!proxyConfig) {
      this._url = unsignedURL;
      return;
    }

    try {
      // Create endpoint from unsigned URL - it doesn't need signing initially
      const unsignedEndpoint = { endpoint: unsignedURL, sign: false };
      const proxiedEndpoint = await createProxiedEndpointIfNecessary(
        this.hass,
        unsignedEndpoint,
        proxyConfig,
        {
          context: 'media',
          // The link may need to be opened multiple times.
          openLimit: 0,
        },
      );

      if (proxiedEndpoint.sign) {
        this._url = await homeAssistantSignPath(this.hass, proxiedEndpoint.endpoint);
      } else {
        this._url = proxiedEndpoint.endpoint;
      }
    } catch (e) {
      errorToConsole(e as Error);
    }
  }

  protected willUpdate(changedProps: PropertyValues): void {
    if (
      changedProps.has('viewerConfig') ||
      (!this._lazyLoadController && this.viewerConfig)
    ) {
      this._lazyLoadController.setConfiguration(this.viewerConfig?.lazy_load);
    }

    if (
      changedProps.has('media') ||
      changedProps.has('viewerConfig') ||
      changedProps.has('resolvedMediaCache') ||
      changedProps.has('hass')
    ) {
      this._setURL();
    }

    if (changedProps.has('viewerConfig') && this.viewerConfig?.zoomable) {
      import('../zoomer.js');
    }
  }

  private _getRelevantCameraConfig(): CameraConfig | null {
    const cameraID = this.media?.getCameraID();
    const store = this.cameraManager?.getStore();
    return cameraID ? store?.getCameraConfig(cameraID) ?? null : null;
  }

  private _isVigilSnapshotSigningFailure(): boolean {
    return (
      this.media instanceof VigilEventViewMedia &&
      this.media.getMediaType() === ViewMediaType.Snapshot &&
      !this._url
    );
  }

  private _isVigilMissingMedia(): boolean {
    return (
      this.media instanceof VigilEventViewMedia &&
      this.media.getMediaType() === ViewMediaType.Clip &&
      !this.media.getContentID()
    );
  }

  private _getHomeAssistantOrigin(): string | null {
    try {
      const root = this.hass?.hassUrl?.('/');
      return root ? new URL(root, window.location.href).origin : null;
    } catch {
      return null;
    }
  }

  private _isHomeAssistantVigilProxyURL(url: string | null): boolean {
    if (!url) {
      return false;
    }

    try {
      const parsed = new URL(url, this._getHomeAssistantOrigin() ?? window.location.href);
      if (!parsed.pathname.startsWith('/api/vigil/')) {
        return false;
      }
      if (isHARelativeURL(url)) {
        return true;
      }
      const homeAssistantOrigin = this._getHomeAssistantOrigin();
      return !!homeAssistantOrigin && parsed.origin === homeAssistantOrigin;
    } catch {
      return false;
    }
  }

  private _isUnsafeVigilReviewMediaSource(): boolean {
    return (
      this.media instanceof VigilEventViewMedia &&
      !!this._url &&
      !this._isHomeAssistantVigilProxyURL(this._url)
    );
  }

  protected _renderContainer(template: TemplateResult): TemplateResult {
    if (!this.media) {
      return template;
    }
    const mediaID = this.media.getID() ?? undefined;
    const cameraConfig = this._getRelevantCameraConfig();
    const view = this.viewManagerEpoch?.manager.getView();

    const mediaTemplate = html` <advanced-camera-card-media-dimensions-container
      .dimensionsConfig=${this._getRelevantCameraConfig()?.dimensions}
    >
      <div class="viewer-provider__media">${template}</div>
    </advanced-camera-card-media-dimensions-container>`;

    const reviewPanel = this._renderVigilReviewPanel();
    const playerTemplate = this.viewerConfig?.zoomable && !reviewPanel
      ? html`<advanced-camera-card-zoomer
          .defaultSettings=${guard([cameraConfig?.dimensions?.layout], () =>
            cameraConfig?.dimensions?.layout
              ? {
                  pan: cameraConfig.dimensions.layout.pan,
                  zoom: cameraConfig.dimensions.layout.zoom,
                }
              : undefined,
          )}
          .settings=${mediaID ? view?.context?.zoom?.[mediaID]?.requested : undefined}
          @advanced-camera-card:zoom:zoomed=${async () =>
            (await this.getMediaPlayerController())?.setControls(false)}
          @advanced-camera-card:zoom:unzoomed=${async () =>
            (await this.getMediaPlayerController())?.setControls()}
          @advanced-camera-card:zoom:change=${(
            ev: CustomEvent<ZoomSettingsObserved>,
          ) =>
            handleZoomSettingsObservedEvent(
              ev,
              this.viewManagerEpoch?.manager,
              mediaID,
            )}
        >
          ${mediaTemplate}
        </advanced-camera-card-zoomer>`
      : mediaTemplate;

    return reviewPanel
      ? html`<div class="vigil-review-layout">${playerTemplate}${reviewPanel}</div>`
      : playerTemplate;
  }

  protected _renderVigilReviewPanel(): TemplateResult | void {
    if (
      !this.hass ||
      !this.media ||
      !(this.media instanceof VigilEventViewMedia)
    ) {
      return;
    }

    const cameraConfig = this._getRelevantCameraConfig();

    return html`<div class="vigil-review-panel">
      <advanced-camera-card-vigil-overlay
        .hass=${this.hass}
        .row=${this.media.getRow()}
        .configuredClasses=${cameraConfig?.vigil.classes ?? []}
        .viewManagerEpoch=${this.viewManagerEpoch}
        .cameraID=${this.media.getCameraID()}
        .mediaType=${this.media.getMediaType()}
      ></advanced-camera-card-vigil-overlay>
    </div>`;
  }

  protected render(): TemplateResult | void {
    if (
      !this._lazyLoadController?.isLoaded() ||
      !this.media ||
      !this.hass ||
      !this.viewerConfig
    ) {
      return;
    }

    if (this._isVigilSnapshotSigningFailure()) {
      return this._renderContainer(
        renderMessage({
          type: 'error',
          message: localize('error.failed_sign'),
        }),
      );
    }

    if (this._isVigilMissingMedia()) {
      return this._renderContainer(
        renderMessage({
          type: 'error',
          message: localize('error.awaiting_media'),
        }),
      );
    }

    if (this._isUnsafeVigilReviewMediaSource()) {
      return this._renderContainer(
        renderMessage({
          type: 'error',
          message: localize('error.failed_response'),
        }),
      );
    }

    if (!this._url) {
      return renderProgressIndicator({
        cardWideConfig: this.cardWideConfig,
      });
    }

    // Note: crossorigin="anonymous" is required on <video> below in order to
    // allow screenshot of motionEye videos which currently go cross-origin.
    return this._renderContainer(html`
      ${ViewItemClassifier.isVideo(this.media)
        ? this.media.getVideoContentType() === VideoContentType.HLS
          ? html`<advanced-camera-card-ha-hls-player
              ${ref(this._refProvider)}
              allow-exoplayer
              aria-label="${this.media.getTitle() ?? ''}"
              ?autoplay=${false}
              controls
              muted
              playsinline
              title="${this.media.getTitle() ?? ''}"
              url=${this._url}
              .hass=${this.hass}
              ?controls=${this.viewerConfig.controls.builtin}
            >
            </advanced-camera-card-ha-hls-player>`
          : html`
              <advanced-camera-card-video-player
                ${ref(this._refProvider)}
                url=${this._url}
                aria-label="${this.media.getTitle() ?? ''}"
                title="${this.media.getTitle() ?? ''}"
                ?controls=${this.viewerConfig.controls.builtin}
              >
              </advanced-camera-card-video-player>
            `
        : html`<advanced-camera-card-image-player
            ${ref(this._refProvider)}
            url="${this._url}"
            aria-label="${this.media.getTitle() ?? ''}"
            title="${this.media.getTitle() ?? ''}"
            @click=${() => {
              if (this.viewerConfig?.snapshot_click_plays_clip) {
                this._switchToRelatedClipView();
              }
            }}
          ></advanced-camera-card-image-player>`}
    `);
  }

  static get styles(): CSSResultGroup {
    return unsafeCSS(viewerProviderStyle);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'advanced-camera-card-viewer-provider': AdvancedCameraCardViewerProvider;
  }
}
