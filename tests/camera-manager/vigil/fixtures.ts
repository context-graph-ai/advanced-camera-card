import {
  Engine,
  EventQuery,
  QueryResultsType,
  QueryType,
} from '../../../src/camera-manager/types';
import {
  VigilEventQueryResults,
  VigilEventRow,
  VigilWhyDetail,
} from '../../../src/camera-manager/vigil/types';

export const cowShedRow: VigilEventRow = {
  observation_id: 'obs-7f3a',
  observed_at: '2026-07-01T08:15:00Z',
  camera_name: 'cow_shed',
  class_name: 'person',
  confidence: 0.71,
  bbox: '10,20,110,180',
  frame_index: 12,
  clip_ref: '/media/clip-1.mp4',
  detector_image_ref: '/media/snap-1.png',
  confirmed: false,
  correction_recorded: false,
  zone: 'drive',
  corrected_label: null,
  current_correction: null,
};

export const topGateRow: VigilEventRow = {
  observation_id: 'obs-top-gate',
  observed_at: '2026-07-01T08:10:00Z',
  camera_name: 'top_gate',
  class_name: 'vehicle',
  confidence: 0.83,
  bbox: '20,30,120,190',
  frame_index: 3,
  clip_ref: '/media/clip-2.mp4',
  detector_image_ref: '/media/snap-2.png',
  confirmed: true,
  correction_recorded: false,
  zone: 'gate',
  corrected_label: null,
  current_correction: 'Identity',
};

export const forestRow: VigilEventRow = {
  observation_id: 'obs-forest',
  observed_at: '2026-07-01T08:20:00Z',
  camera_name: 'forest_side',
  class_name: 'elephant',
  confidence: 0.6,
  bbox: '5,10,40,90',
  frame_index: 1,
  clip_ref: '',
  detector_image_ref: '/media/snap-3.png',
  confirmed: false,
  correction_recorded: true,
  zone: 'forest',
  corrected_label: null,
  current_correction: 'FalseAlarm',
};

export const correctedCowRow: VigilEventRow = {
  ...cowShedRow,
  confirmed: false,
  correction_recorded: true,
  corrected_label: 'cow',
  current_correction: 'WrongClass',
};

export const confirmedCowRow: VigilEventRow = {
  ...cowShedRow,
  confirmed: true,
  correction_recorded: false,
  corrected_label: null,
  current_correction: 'Identity',
};

export const enrolledSourceRoshanRow: VigilEventRow = {
  ...cowShedRow,
  confirmed: true,
  correction_recorded: false,
  corrected_label: null,
  current_correction: 'Enroll' as unknown as VigilEventRow['current_correction'],
  entity_name: 'Roshan',
};

export const enrolledSourceMaxRow: VigilEventRow = {
  ...enrolledSourceRoshanRow,
  entity_name: 'Max',
};

export const laterMatchedRoshanRow: VigilEventRow = {
  ...cowShedRow,
  observation_id: 'obs-roshan-later-match',
  observed_at: '2026-07-01T09:30:00Z',
  confirmed: false,
  correction_recorded: false,
  corrected_label: null,
  current_correction: null,
  entity_name: 'Roshan',
};

export const bothFlagsWrongClassRow: VigilEventRow = {
  ...cowShedRow,
  confirmed: true,
  correction_recorded: true,
  corrected_label: 'cow',
  current_correction: 'WrongClass',
};

export const bothFlagsIdentityRow: VigilEventRow = {
  ...cowShedRow,
  confirmed: true,
  correction_recorded: true,
  corrected_label: 'cow',
  current_correction: 'Identity',
};

export const noClipRow: VigilEventRow = {
  ...cowShedRow,
  observation_id: 'obs-no-clip',
  clip_ref: '',
};

export const serverOrderedRows: VigilEventRow[] = [
  cowShedRow,
  forestRow,
  topGateRow,
];

export const createVigilQuery = (
  cameraIDs: string[] = ['cow_shed', 'top_gate', 'forest_side'],
  options?: Partial<EventQuery>,
): EventQuery => ({
  type: QueryType.Event,
  cameraIDs: new Set(cameraIDs),
  ...options,
});

export const createVigilResults = (
  rows: VigilEventRow[],
): VigilEventQueryResults => ({
  type: QueryResultsType.Event,
  engine: Engine.Vigil,
  events: rows,
});

export const whyDetail: VigilWhyDetail = {
  camera: 'cow_shed',
  site: 'farm',
  model: 'default-detector',
  threshold: 0.55,
  decision: 'alert',
  intention: 'watch the drive',
  corrections: [
    {
      label: 'cow',
      correction_type: 'WrongClass',
      anchored_detection_id: 'obs-7f3a',
    },
    {
      label: 'cat',
      correction_type: 'WrongClass',
      anchored_detection_id: 'obs-7f3a',
    },
  ],
};
