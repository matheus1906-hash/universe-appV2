import type {
  Artifact,
  BatchRequest,
  BatchResult,
  EngineStatus,
  JobProgressEvent,
  JobRecord,
  LicenseStatus,
  MediaMetadata,
  UserPreferences,
} from './types';

export const IPC_CHANNELS = {
  JOB_RUN_BATCH: 'universe:job:run-batch',
  JOB_CANCEL: 'universe:job:cancel',
  JOB_PROGRESS: 'universe:job:progress',
  FILES_PICK: 'universe:files:pick',
  FILES_SAVE_ARTIFACT: 'universe:files:save-artifact',
  FILES_SAVE_ALL: 'universe:files:save-all',
  FILES_REVEAL: 'universe:files:reveal',
  FILES_START_DRAG: 'universe:files:start-drag',
  FILES_READ_BASE64: 'universe:files:read-base64',
  FILES_STAT_PATH: 'universe:files:stat-path',
  MEDIA_PROBE: 'universe:media:probe',
  MEDIA_REGISTER_PREVIEW: 'universe:media:register-preview',
  RECENTS_LIST: 'universe:recents:list',
  RECENTS_CLEAR: 'universe:recents:clear',
  STORAGE_CLEAN_TEMP: 'universe:storage:clean-temp',
  PREFS_GET: 'universe:prefs:get',
  PREFS_SET: 'universe:prefs:set',
  PREFS_PICK_SAVE_DIR: 'universe:prefs:pick-save-dir',
  ENGINES_LIST: 'universe:engines:list',
  ENGINES_UPDATE_YTDLP: 'universe:engines:update-ytdlp',
  LICENSE_STATUS: 'universe:license:status',
  LICENSE_ACTIVATE: 'universe:license:activate',
} as const;

export interface UniverseApi {
  runBatch: (request: BatchRequest) => Promise<BatchResult>;
  cancelJob: (jobId: string) => Promise<boolean>;
  onJobProgress: (callback: (event: JobProgressEvent) => void) => () => void;
  pickFiles: (options: { multiple: boolean; extensions?: string[] }) => Promise<Artifact[]>;
  statPaths: (filePaths: string[]) => Promise<Artifact[]>;
  saveArtifact: (artifact: Artifact, askDestination?: boolean) => Promise<{ savedPath?: string; cancelled?: boolean }>;
  saveArtifactsBatch: (artifacts: Artifact[], asZip?: boolean) => Promise<{ savedPath?: string; cancelled?: boolean }>;
  revealInFolder: (filePath: string) => Promise<void>;
  startFileDrag: (filePath: string) => void;
  readFileBase64: (filePath: string) => Promise<string>;
  probeMedia: (filePath: string) => Promise<MediaMetadata>;
  registerMediaPreview: (filePath: string) => Promise<string>;
  getPathForFile: (file: File) => string;
  listRecents: () => Promise<JobRecord[]>;
  clearRecents: () => Promise<void>;
  cleanTempStorage: () => Promise<{ removedFiles: number }>;
  getPreferences: () => Promise<UserPreferences>;
  setPreferences: (partial: Partial<UserPreferences>) => Promise<UserPreferences>;
  pickDefaultSaveDir: () => Promise<string | null>;
  listEngines: () => Promise<EngineStatus[]>;
  updateYtDlp: () => Promise<EngineStatus>;
  getLicenseStatus: () => Promise<LicenseStatus>;
  activateLicense: (token: string) => Promise<LicenseStatus>;
}

declare global {
  interface Window {
    universe?: UniverseApi;
  }
}
