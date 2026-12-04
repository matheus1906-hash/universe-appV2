import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS, type UniverseApi } from '@shared/ipc';
import type { Artifact, BatchRequest, JobProgressEvent, UserPreferences } from '@shared/types';

const api: UniverseApi = {
  runBatch: (request: BatchRequest) => ipcRenderer.invoke(IPC_CHANNELS.JOB_RUN_BATCH, request),
  cancelJob: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.JOB_CANCEL, jobId),
  onJobProgress: (callback: (event: JobProgressEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: JobProgressEvent) => {
      callback(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.JOB_PROGRESS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.JOB_PROGRESS, listener);
    };
  },
  pickFiles: (options) => ipcRenderer.invoke(IPC_CHANNELS.FILES_PICK, options),
  statPaths: (filePaths: string[]) => ipcRenderer.invoke(IPC_CHANNELS.FILES_STAT_PATH, filePaths),
  saveArtifact: (artifact: Artifact, askDestination = true) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILES_SAVE_ARTIFACT, artifact, askDestination),
  saveArtifactsBatch: (artifacts: Artifact[], asZip = false) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILES_SAVE_ALL, artifacts, asZip),
  revealInFolder: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILES_REVEAL, filePath),
  startFileDrag: (filePath: string) => ipcRenderer.send(IPC_CHANNELS.FILES_START_DRAG, filePath),
  readFileBase64: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILES_READ_BASE64, filePath),
  probeMedia: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_PROBE, filePath),
  registerMediaPreview: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEDIA_REGISTER_PREVIEW, filePath),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  listRecents: () => ipcRenderer.invoke(IPC_CHANNELS.RECENTS_LIST),
  clearRecents: () => ipcRenderer.invoke(IPC_CHANNELS.RECENTS_CLEAR),
  cleanTempStorage: () => ipcRenderer.invoke(IPC_CHANNELS.STORAGE_CLEAN_TEMP),
  getPreferences: () => ipcRenderer.invoke(IPC_CHANNELS.PREFS_GET),
  setPreferences: (partial: Partial<UserPreferences>) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFS_SET, partial),
  pickDefaultSaveDir: () => ipcRenderer.invoke(IPC_CHANNELS.PREFS_PICK_SAVE_DIR),
  listEngines: () => ipcRenderer.invoke(IPC_CHANNELS.ENGINES_LIST),
  updateYtDlp: () => ipcRenderer.invoke(IPC_CHANNELS.ENGINES_UPDATE_YTDLP),
  getLicenseStatus: () => ipcRenderer.invoke(IPC_CHANNELS.LICENSE_STATUS),
  activateLicense: (token: string) => ipcRenderer.invoke(IPC_CHANNELS.LICENSE_ACTIVATE, token),
};

contextBridge.exposeInMainWorld('universe', api);
