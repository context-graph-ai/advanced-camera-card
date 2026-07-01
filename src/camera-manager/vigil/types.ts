import {
  Engine,
  EventQueryResults,
  QueryResultsType,
} from '../types';

export type VigilCurrentCorrection = 'Identity' | 'WrongClass' | 'FalseAlarm' | null;

export interface VigilEventRow {
  observation_id: string;
  observed_at: string;
  camera_name: string;
  class_name: string;
  confidence: number;
  bbox: string;
  frame_index: number;
  clip_ref?: string;
  detector_image_ref: string;
  confirmed: boolean;
  correction_recorded: boolean;
  zone?: string | null;
  corrected_label?: string | null;
  current_correction?: VigilCurrentCorrection;
}

export interface VigilEventQueryResults extends EventQueryResults {
  type: QueryResultsType.Event;
  engine: Engine.Vigil;
  events: VigilEventRow[];
}

export interface VigilCorrectionRecord {
  label: string | null;
  correction_type: Exclude<VigilCurrentCorrection, null>;
  anchored_detection_id: string;
}

export interface VigilWhyDetail {
  camera: string;
  site: string;
  model: string;
  threshold: number;
  decision: string;
  intention: string;
  corrections: VigilCorrectionRecord[];
  [key: string]: unknown;
}
