import { create } from 'zustand';
import { TOOL_MAP } from '@shared/catalog';
import type {
  Artifact,
  CategoryId,
  EngineStatus,
  JobProgressEvent,
  JobRecord,
  LicenseStatus,
  ThemePreference,
  UserPreferences,
  ViewMode,
} from '@shared/types';

interface UniverseState {
  viewMode: ViewMode;
  webglAvailable: boolean;
  theme: ThemePreference;
  selectedCategoryId: CategoryId | null;
  activeToolId: string | null;
  stagedArtifacts: Artifact[];
  omniDroppedArtifacts: Artifact[];
  paletteOpen: boolean;
  recentsOpen: boolean;
  settingsOpen: boolean;
  recents: JobRecord[];
  engines: EngineStatus[];
  license: LicenseStatus;
  preferences: UserPreferences;
  liveProgress: Record<string, JobProgressEvent>;
  toastMessage: string | null;

  setViewMode: (mode: ViewMode) => void;
  setWebglAvailable: (ok: boolean) => void;
  setTheme: (theme: ThemePreference) => void;
  selectCategory: (categoryId: CategoryId | null) => void;
  openTool: (toolId: string, initialArtifacts?: Artifact[]) => void;
  closeTool: () => void;
  setStagedArtifacts: (artifacts: Artifact[]) => void;
  setOmniDroppedArtifacts: (artifacts: Artifact[]) => void;
  setPaletteOpen: (open: boolean) => void;
  setRecentsOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setRecents: (recents: JobRecord[]) => void;
  setEngines: (engines: EngineStatus[]) => void;
  setLicense: (license: LicenseStatus) => void;
  setPreferences: (prefs: UserPreferences) => void;
  updateProgress: (event: JobProgressEvent) => void;
  showToast: (msg: string) => void;
}

const DEFAULT_PREFS: UserPreferences = {
  theme: 'system',
  defaultView: 'spatial',
  defaultSaveDir: '',
  reducedMotionOverride: false,
  urlShortenerProvider: 'isgd',
};

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let initialPrefsApplied = false;

export const useUniverseStore = create<UniverseState>((set) => ({
  viewMode: 'spatial',
  webglAvailable: true,
  theme: 'system',
  selectedCategoryId: null,
  activeToolId: null,
  stagedArtifacts: [],
  omniDroppedArtifacts: [],
  paletteOpen: false,
  recentsOpen: false,
  settingsOpen: false,
  recents: [],
  engines: [],
  license: { enforcementEnabled: false, valid: true },
  preferences: DEFAULT_PREFS,
  liveProgress: {},
  toastMessage: null,

  setViewMode: (viewMode) => set({ viewMode }),
  setWebglAvailable: (webglAvailable) =>
    set((s) => ({
      webglAvailable,
      viewMode: webglAvailable ? s.viewMode : 'grid',
    })),
  setTheme: (theme) => set({ theme }),
  selectCategory: (selectedCategoryId) => set({ selectedCategoryId }),
  openTool: (toolId, initialArtifacts) => {
    const tool = TOOL_MAP[toolId];
    if (!tool || !tool.available) return;
    set({
      activeToolId: toolId,
      selectedCategoryId: tool.categoryId,
      stagedArtifacts: initialArtifacts ?? [],
      omniDroppedArtifacts: [],
      paletteOpen: false,
    });
  },
  closeTool: () => set({ activeToolId: null, stagedArtifacts: [] }),
  setStagedArtifacts: (stagedArtifacts) => set({ stagedArtifacts }),
  setOmniDroppedArtifacts: (omniDroppedArtifacts) => set({ omniDroppedArtifacts }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setRecentsOpen: (recentsOpen) => set({ recentsOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setRecents: (recents) => set({ recents }),
  setEngines: (engines) => set({ engines }),
  setLicense: (license) => set({ license }),
  setPreferences: (preferences) =>
    set((s) => {
      const shouldApplyDefaultView = !initialPrefsApplied;
      initialPrefsApplied = true;
      return {
        preferences,
        theme: preferences.theme,
        viewMode: shouldApplyDefaultView
          ? s.webglAvailable
            ? preferences.defaultView
            : 'grid'
          : s.viewMode,
      };
    }),
  updateProgress: (event) =>
    set((s) => ({
      liveProgress: { ...s.liveProgress, [event.jobId]: event },
    })),
  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => {
      set({ toastMessage: null });
    }, 3200);
  },
}));
