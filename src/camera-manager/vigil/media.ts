import {
  EventViewMedia,
  VideoContentType,
  ViewMedia,
  ViewMediaType,
} from '../../view/item';
import { getVigilSnapshotEndpoint } from './url';
import { VigilEventRow } from './types';

export class VigilEventViewMedia extends ViewMedia implements EventViewMedia {
  protected _row: VigilEventRow;

  constructor(mediaType: ViewMediaType, cameraID: string, row: VigilEventRow) {
    super(mediaType, { cameraID });
    this._row = row;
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
    return this._row.clip_ref ?? '';
  }

  public getTitle(): string | null {
    return `${this._row.class_name} ${Math.round(this._row.confidence * 100)}`;
  }

  public getThumbnail(): string | null {
    return getVigilSnapshotEndpoint(this._row.detector_image_ref);
  }

  public getWhat(): string[] | null {
    return [this._row.class_name];
  }

  public getWhere(): string[] | null {
    return null;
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
    return this.getThumbnail();
  }

  public hasClip(): boolean {
    return true;
  }
}
