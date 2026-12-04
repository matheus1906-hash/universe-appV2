import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, X } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { CATEGORY_MAP } from '@shared/catalog';
import { createTextArtifact, findCompatibleTools } from '@shared/handoff';
import type { CategoryId } from '@shared/types';
import { CommandPalette } from './components/CommandPalette';
import { GridCatalog } from './components/GridCatalog';
import { RecentsDrawer } from './components/RecentsDrawer';
import { SettingsModal } from './components/SettingsModal';
import { PLANET_CONFIGS } from './components/solar/solarConfig';
import { SpatialStage } from './components/SpatialStage';
import { TopBar } from './components/TopBar';
import { Workbench } from './components/Workbench';
import { useUniverseStore } from './store/useUniverseStore';
import { CategoryIcon } from './utils/icons';
import { isAiTool, ToolIcon } from './utils/toolIcons';

const APPLE_EASE = [0.23, 1, 0.32, 1] as const;

function inferCategoryFromDrag(e: React.DragEvent): CategoryId | null {
  const types = Array.from(e.dataTransfer.types || []);
  const items = Array.from(e.dataTransfer.items || []);

  for (const item of items) {
    const mime = (item.type || '').toLowerCase();
    if (!mime) continue;
    if (mime === 'application/pdf') return 'pdf';
    if (mime.startsWith('image/')) return 'images';
    if (mime.startsWith('video/') || mime.startsWith('audio/')) return 'media';
    if (mime.includes('epub') || mime === 'text/csv' || mime === 'text/vtt' || mime.includes('subrip')) {
      return 'extras';
    }
    if (
      mime.includes('zip') ||
      mime.includes('tar') ||
      mime.includes('gzip') ||
      mime.includes('json')
    ) {
      return 'utilities';
    }
    if (
      mime.includes('word') ||
      mime.includes('excel') ||
      mime.includes('spreadsheet') ||
      mime.includes('powerpoint') ||
      mime.includes('presentation') ||
      mime === 'text/html' ||
      mime === 'text/plain'
    ) {
      return 'documents';
    }
  }

  if (types.includes('text/uri-list')) return 'downloads';
  return null;
}

function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function App() {
  const viewMode = useUniverseStore((s) => s.viewMode);
  const webglAvailable = useUniverseStore((s) => s.webglAvailable);
  const setWebglAvailable = useUniverseStore((s) => s.setWebglAvailable);
  const theme = useUniverseStore((s) => s.theme);
  const paletteOpen = useUniverseStore((s) => s.paletteOpen);
  const setPaletteOpen = useUniverseStore((s) => s.setPaletteOpen);
  const activeToolId = useUniverseStore((s) => s.activeToolId);
  const omniDroppedArtifacts = useUniverseStore((s) => s.omniDroppedArtifacts);
  const setOmniDroppedArtifacts = useUniverseStore((s) => s.setOmniDroppedArtifacts);
  const openTool = useUniverseStore((s) => s.openTool);
  const setPreferences = useUniverseStore((s) => s.setPreferences);
  const setRecents = useUniverseStore((s) => s.setRecents);
  const setEngines = useUniverseStore((s) => s.setEngines);
  const setLicense = useUniverseStore((s) => s.setLicense);
  const updateProgress = useUniverseStore((s) => s.updateProgress);
  const toastMessage = useUniverseStore((s) => s.toastMessage);
  const showToast = useUniverseStore((s) => s.showToast);
  const reducedMotionOverride = useUniverseStore((s) => s.preferences.reducedMotionOverride);

  const [isDraggingWindow, setIsDraggingWindow] = useState(false);
  const [dragTargetCategoryId, setDragTargetCategoryId] = useState<CategoryId | null>(null);
  const [systemDark, setSystemDark] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  // Detect WebGL capability upfront
  useEffect(() => {
    if (!detectWebGL()) {
      setWebglAvailable(false);
    }
  }, [setWebglAvailable]);

  // Theme synchronization with OS & apple-tokens.css data-theme
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
  }, [theme]);

  const isDark = theme === 'dark' || (theme === 'system' && systemDark);

  // Bootstrap data from Electron main process
  useEffect(() => {
    if (!window.universe) return;
    void window.universe.getPreferences().then(setPreferences);
    void window.universe.listRecents().then(setRecents);
    void window.universe.listEngines().then(setEngines);
    void window.universe.getLicenseStatus().then(setLicense);
    const unsub = window.universe.onJobProgress(updateProgress);
    return unsub;
  }, [setPreferences, setRecents, setEngines, setLicense, updateProgress]);

  // Global keyboard shortcuts (⌘K / Ctrl+K) and Omni-Paste
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (activeToolId || paletteOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const text = e.clipboardData?.getData('text')?.trim();
      if (!text) return;
      const art = createTextArtifact(text);
      setOmniDroppedArtifacts([art]);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [paletteOpen, setPaletteOpen, activeToolId, setOmniDroppedArtifacts]);

  const handlePickAnyFile = useCallback(async () => {
    if (!window.universe) {
      showToast('Use o aplicativo desktop para selecionar arquivos locais.');
      return;
    }
    const picked = await window.universe.pickFiles({ multiple: true });
    if (picked.length > 0) {
      setOmniDroppedArtifacts(picked);
    }
  }, [setOmniDroppedArtifacts, showToast]);

  // Global window drag & drop for Omni-Drop
  const handleWindowDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!activeToolId) {
      setIsDraggingWindow(true);
      const inferred = inferCategoryFromDrag(e);
      if (inferred !== dragTargetCategoryId) {
        setDragTargetCategoryId(inferred);
      }
    }
  };

  const handleWindowDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDraggingWindow(false);
      setDragTargetCategoryId(null);
    }
  };

  const handleWindowDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingWindow(false);
    setDragTargetCategoryId(null);
    if (activeToolId) return;

    if (window.universe && e.dataTransfer.files.length > 0) {
      const paths: string[] = [];
      for (const file of Array.from(e.dataTransfer.files)) {
        const p = window.universe.getPathForFile(file);
        if (p) paths.push(p);
      }
      if (paths.length > 0) {
        const arts = await window.universe.statPaths(paths);
        if (arts.length > 0) {
          setOmniDroppedArtifacts(arts);
          return;
        }
      }
    }

    const droppedText = e.dataTransfer.getData('text/plain')?.trim();
    if (droppedText) {
      setOmniDroppedArtifacts([createTextArtifact(droppedText)]);
    }
  };

  const omniCompatibleTools = useMemo(
    () => findCompatibleTools(omniDroppedArtifacts, { onlyAvailable: true }),
    [omniDroppedArtifacts],
  );

  return (
    <MotionConfig reducedMotion={reducedMotionOverride ? 'always' : 'user'}>
      <div
        className="app-shell"
        onDragOver={handleWindowDragOver}
        onDragLeave={handleWindowDragLeave}
        onDrop={handleWindowDrop}
      >
        <TopBar />

        {webglAvailable && (
          <SpatialStage
            visible={viewMode === 'spatial'}
            isDragging={isDraggingWindow}
            dragTargetCategoryId={dragTargetCategoryId}
            isDark={isDark}
            onPickAnyFile={handlePickAnyFile}
          />
        )}

        <AnimatePresence initial={false}>
          {(viewMode === 'grid' || !webglAvailable) && (
            <GridCatalog key="grid-catalog" onPickAnyFile={handlePickAnyFile} />
          )}
        </AnimatePresence>

        {/* Omni-Drop Global Drag Indicator (bottom-anchored so Sun & highlighted planet remain unobstructed) */}
        <AnimatePresence>
          {isDraggingWindow && (
            <motion.div
              key="omni-drag-overlay"
              className="omni-drag-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: APPLE_EASE }}
            >
              <motion.div
                className="glass-pill"
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.2, ease: APPLE_EASE }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 22px',
                  borderRadius: 'var(--radius-capsule)',
                  fontWeight: 600,
                  fontSize: 14,
                }}
              >
                {dragTargetCategoryId ? (
                  <>
                    <CategoryIcon
                      name={CATEGORY_MAP[dragTargetCategoryId].icon}
                      size={16}
                      color={CATEGORY_MAP[dragTargetCategoryId].accentHex}
                    />
                    <span>
                      Solte no Sol — {CATEGORY_MAP[dragTargetCategoryId].shortName} ·{' '}
                      {PLANET_CONFIGS[dragTargetCategoryId].planetName}
                    </span>
                  </>
                ) : (
                  <span>Solte no Sol para escolher a ferramenta ideal</span>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Omni-Drop Compatible Tools Sheet */}
        <AnimatePresence>
          {omniDroppedArtifacts.length > 0 && !activeToolId && (
            <motion.div
              key="omni-sheet-backdrop"
              className="workbench-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Ferramentas compatíveis"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setOmniDroppedArtifacts([])}
            >
              <motion.div
                className="workbench-sheet glass-sheet"
                style={{ width: 'min(720px, 100%)' }}
                initial={{ opacity: 0, scale: 0.96, y: 14 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 8 }}
                transition={{ duration: 0.22, ease: APPLE_EASE }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="workbench-header">
                  <div>
                    <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                      {omniDroppedArtifacts.length === 1
                        ? omniDroppedArtifacts[0]!.name
                        : `${omniDroppedArtifacts.length} itens prontos`}
                    </h2>
                    <div style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                      Escolha o que deseja fazer
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Fechar"
                    onClick={() => setOmniDroppedArtifacts([])}
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="workbench-body">
                  {omniCompatibleTools.length === 0 ? (
                    <div style={{ color: 'var(--label-secondary)', textAlign: 'center', padding: 20 }}>
                      Nenhuma ferramenta corresponde a este formato.
                    </div>
                  ) : (
                    <div className="shelf-grid">
                      {omniCompatibleTools.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className="bento-tool-card"
                          onClick={() => openTool(t.id, omniDroppedArtifacts)}
                        >
                          <ToolIcon toolId={t.id} size="md" />
                          <div className="bento-tool-body">
                            <div className="bento-tool-head">
                              <span className="bento-tool-name">{t.name}</span>
                              {isAiTool(t.id) && <span className="ai-pill">IA</span>}
                            </div>
                            <span className="bento-tool-desc">{t.description}</span>
                          </div>
                          <ArrowRight
                            size={14}
                            className="bento-tool-chevron"
                            aria-hidden="true"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <Workbench />
        <CommandPalette />
        <RecentsDrawer />
        <SettingsModal />

        <AnimatePresence>
          {toastMessage && (
            <motion.div
              key={toastMessage}
              className="glass-pill"
              role="status"
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.2, ease: APPLE_EASE }}
              style={{
                position: 'fixed',
                bottom: 24,
                right: 24,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 16px',
                borderRadius: 'var(--radius-capsule)',
                fontSize: 13,
                fontWeight: 500,
                zIndex: 'var(--z-alert)',
              }}
            >
              <CheckCircle2 size={15} color="var(--green)" />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
