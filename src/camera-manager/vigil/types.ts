import {
  Engine,
  EventQueryResults,
  QueryResultsType,
} from '../types';

export type VigilCurrentCorrection =
  | 'Identity'
  | 'WrongClass'
  | 'FalseAlarm'
  | 'Enroll'
  | null;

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
  entity_name?: string | null;
}

export interface VigilEventQueryResults extends EventQueryResults {
  type: QueryResultsType.Event;
  engine: Engine.Vigil;
  events: VigilEventRow[];
  signedSnapshotURLs?: Map<string, string | null>;
}

export interface VigilCorrectionRecord {
  label: string | null;
  correction_type: Exclude<VigilCurrentCorrection, null>;
  anchored_detection_id: string;
}

export interface VigilRecognitionDetail {
  name: string;
  score: number;
  reference_label: string;
  enrolled_by_correction_id: string | null;
}

export interface VigilWhyDetail {
  camera?: string;
  camera_name?: string;
  site: string;
  model?: string;
  model_id?: string;
  threshold: number;
  decision?: string;
  decision_id?: string;
  intention?: string;
  intention_description?: string;
  corrections: VigilCorrectionRecord[];
  recognition?: unknown;
  [key: string]: unknown;
}

export const getVigilEventLabel = (row: VigilEventRow): string =>
  row.entity_name?.trim() || row.class_name;
