export type CategoryId =
  | 'documents'
  | 'pdf'
  | 'images'
  | 'downloads'
  | 'media'
  | 'utilities'
  | 'extras';

export type ArtifactKind =
  | 'pdf'
  | 'image'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'video'
  | 'audio'
  | 'archive'
  | 'subtitle'
  | 'ebook'
  | 'text'
  | 'json'
  | 'csv'
  | 'html'
  | 'url'
  | 'any';

export interface Artifact {
  id: string;
  name: string;
  kind: ArtifactKind;
  extension: string; // lowercase without dot, e.g. 'pdf', 'png', 'txt', ''
  mimeType: string;
  sizeBytes: number;
  filePath?: string; // local file path when file-backed
  textContent?: string; // inline text/URL/JSON/CSV/HTML when text-backed
  secondaryText?: string; // second text input (e.g. for text-diff)
  metadata?: Record<string, unknown>;
}

export type ToolParamType =
  | 'number'
  | 'range'
  | 'select'
  | 'boolean'
  | 'text'
  | 'password'
  | 'color';

export interface ToolParamOption {
  label: string;
  value: string;
}

export interface ToolParamSchema {
  key: string;
  label: string;
  type: ToolParamType;
  defaultValue: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  options?: ToolParamOption[];
}

export type ToolInputMode =
  | 'single-file'
  | 'multi-file'
  | 'text'
  | 'dual-text'
  | 'url'
  | 'none';

export type ToolEditorKind =
  | 'standard'
  | 'pdf-pages-remove'
  | 'pdf-pages-reorder'
  | 'pdf-pages-rotate'
  | 'pdf-sign'
  | 'video-trim'
  | 'image-inpaint'
  | 'text-diff'
  | 'password-generator'
  | 'word-counter';

export interface MediaMetadata {
  durationSec: number;
  width?: number;
  height?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  formatName?: string;
}

export type WaveNumber = 1 | 2 | 3 | 4;

export interface ToolDefinition {
  number: number; // 1..70
  id: string;
  name: string;
  shortName: string;
  description: string;
  categoryId: CategoryId;
  wave: WaveNumber;
  available: boolean;
  inputMode: ToolInputMode;
  acceptedExtensions: string[]; // lowercase without dot, empty means any
  acceptedKinds: ArtifactKind[];
  outputKinds: ArtifactKind[];
  supportsBatch: boolean;
  editorKind: ToolEditorKind;
  requiresEngines?: EngineId[];
  params: ToolParamSchema[];
  keywords: string[];
}

export interface CategoryDefinition {
  id: CategoryId;
  order: number;
  name: string;
  shortName: string;
  icon: string; // lucide icon key
  accentHex: string;
  accentCssVar: string;
}

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobProgressEvent {
  jobId: string;
  batchId?: string;
  toolId: string;
  status: JobStatus;
  progress: number; // 0..100
  message?: string;
}

export interface JobRecord {
  id: string;
  batchId?: string;
  toolId: string;
  toolName: string;
  status: JobStatus;
  progress: number;
  createdAt: number;
  completedAt?: number;
  inputArtifacts: Artifact[];
  outputArtifacts: Artifact[];
  params: Record<string, unknown>;
  summary?: string;
  error?: string;
}

export interface BatchRequest {
  toolId: string;
  artifacts: Artifact[];
  params: Record<string, unknown>;
  mode: 'single-job' | 'per-artifact';
}

export interface BatchResult {
  batchId: string;
  jobs: JobRecord[];
}

export type EngineId =
  | 'node-core'
  | 'chromium-pdf'
  | 'ghostscript'
  | 'pdftoppm'
  | 'ffmpeg'
  | 'yt-dlp'
  | 'libreoffice'
  | 'onnx-ai';

export interface EngineStatus {
  id: EngineId;
  name: string;
  description: string;
  bundled: boolean;
  installed: boolean;
  canUpdate?: boolean;
  path?: string;
  version?: string;
  wave: WaveNumber;
}

export type ThemePreference = 'system' | 'light' | 'dark';
export type ViewMode = 'spatial' | 'grid';
export type CookieBrowserPreference = 'none' | 'chrome' | 'firefox' | 'edge' | 'brave' | 'safari';

export interface UserPreferences {
  theme: ThemePreference;
  defaultView: ViewMode;
  defaultSaveDir: string;
  reducedMotionOverride: boolean;
  urlShortenerProvider: 'isgd' | 'tinyurl' | 'custom';
  customShortenerApiUrl?: string;
  customShortenerApiKey?: string;
  downloaderCookieBrowser?: CookieBrowserPreference;
}

export interface LicenseStatus {
  enforcementEnabled: boolean;
  valid: boolean;
  holder?: string;
  issuedAt?: string;
  reason?: string;
}
