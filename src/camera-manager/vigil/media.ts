import {
  EventViewMedia,
  VideoContentType,
  ViewMedia,
  ViewMediaType,
} from '../../view/item';
import { getVigilMediaIdentifier, getVigilSnapshotEndpoint } from './url';
import { getVigilEventLabel, VigilEventRow } from './types';

export class VigilEventViewMedia extends ViewMedia implements EventViewMedia {
  protected _row: VigilEventRow;
  protected _signedSnapshotURL: string | null | undefined;

  constructor(
    mediaType: ViewMediaType,
    cameraID: string,
    row: VigilEventRow,
    signedSnapshotURL?: string | null,
  ) {
    super(mediaType, { cameraID });
    this._row = row;
    this._signedSnapshotURL = signedSnapshotURL;
  }

  public getRow(): VigilEventRow {
    return this._row;
  }

  public getID(): string {
    return this._row.observation_id;
  }

  public getStartTime(): Date {
    return new Date(this._row.observed_at);
  }

  public getEndTime(): Date | null {
    return null;
  }

  public inProgress(): boolean | null {
    return false;
  }

  public getVideoContentType(): VideoContentType | null {
    return this.getMediaType() === ViewMediaType.Clip ? VideoContentType.MP4 : null;
  }

  public getContentID(): string | null {
    if (this.getMediaType() !== ViewMediaType.Clip) {
      return null;
    }
    const clipRef = this._row.clip_ref?.trim();
    if (!clipRef) {
      return null;
    }
    return `media-source://vigil/${getVigilMediaIdentifier(clipRef)}`;
  }

  public getTitle(): string | null {
    return `${getVigilEventLabel(this._row)} ${Math.round(this._row.confidence * 100)}`;
  }

  public getThumbnail(): string | null {
    // undefined means no async signing result was supplied; null means signing was
    // attempted and failed, so do not render an unauthenticated proxy URL.
    if (this._signedSnapshotURL !== undefined) {
      return this._signedSnapshotURL;
    }
    return getVigilSnapshotEndpoint(this._row.detector_image_ref);
  }

  public getSignedSnapshotURL(): string | null {
    return this._signedSnapshotURL ?? null;
  }

  public getWhat(): string[] | null {
    return [getVigilEventLabel(this._row)];
  }

  public getWhere(): string[] | null {
    return this._row.zone ? [this._row.zone] : null;
  }

  public getScore(): number | null {
    return this._row.confidence;
  }

  public getTags(): string[] | null {
    return null;
  }

  public isGroupableWith(_that: EventViewMedia): boolean {
    void _that;
    return false;
  }

  public getSnapshotEndpoint(): string | null {
    return getVigilSnapshotEndpoint(this._row.detector_image_ref);
  }

  public hasClip(): boolean {
    return !!this._row.clip_ref?.trim();
  }
}
