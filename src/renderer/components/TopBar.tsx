import { Clock, Globe, LayoutGrid, Search, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { useUniverseStore } from '../store/useUniverseStore';

export function TopBar() {
  const viewMode = useUniverseStore((s) => s.viewMode);
  const webglAvailable = useUniverseStore((s) => s.webglAvailable);
  const setViewMode = useUniverseStore((s) => s.setViewMode);
  const setPaletteOpen = useUniverseStore((s) => s.setPaletteOpen);
  const setRecentsOpen = useUniverseStore((s) => s.setRecentsOpen);
  const setSettingsOpen = useUniverseStore((s) => s.setSettingsOpen);
  const selectCategory = useUniverseStore((s) => s.selectCategory);
  const closeTool = useUniverseStore((s) => s.closeTool);
  const recentsCount = useUniverseStore((s) => s.recents.length);

  return (
    <header className="top-bar glass-bar">
      <div className="top-bar-group">
        <button
          type="button"
          className="brand-mark"
          onClick={() => {
            closeTool();
            selectCategory(null);
          }}
        >
          <span className="brand-orb-dot" aria-hidden="true" />
          <span>Universe</span>
        </button>
      </div>

      <div className="top-bar-group">
        <button
          type="button"
          className="search-trigger"
          onClick={() => setPaletteOpen(true)}
          aria-label="Buscar ferramenta"
        >
          <Search size={14} strokeWidth={1.8} />
          <span>Buscar ferramenta…</span>
          <span className="kbd-chip">⌘K</span>
        </button>
      </div>

      <div className="top-bar-group">
        {webglAvailable && (
          <div className="segmented" role="tablist" aria-label="Modo de visualização">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'spatial'}
              className="segmented-item"
              data-active={viewMode === 'spatial' ? 'true' : 'false'}
              onClick={() => setViewMode('spatial')}
            >
              {viewMode === 'spatial' && (
                <motion.span
                  layoutId="view-mode-pill"
                  className="segmented-thumb"
                  transition={{ type: 'spring', duration: 0.34, bounce: 0.14 }}
                />
              )}
              <span className="segmented-label">
                <Globe size={14} strokeWidth={1.8} />
                <span>3D</span>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'grid'}
              className="segmented-item"
              data-active={viewMode === 'grid' ? 'true' : 'false'}
              onClick={() => setViewMode('grid')}
            >
              {viewMode === 'grid' && (
                <motion.span
                  layoutId="view-mode-pill"
                  className="segmented-thumb"
                  transition={{ type: 'spring', duration: 0.34, bounce: 0.14 }}
                />
              )}
              <span className="segmented-label">
                <LayoutGrid size={14} strokeWidth={1.8} />
                <span>Grade</span>
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          className="icon-btn"
          aria-label="Recentes"
          title="Recentes"
          onClick={() => setRecentsOpen(true)}
          style={{ position: 'relative' }}
        >
          <Clock size={17} strokeWidth={1.75} />
          {recentsCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: 6,
                right: 6,
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: 'var(--accent)',
              }}
            />
          )}
        </button>

        <button
          type="button"
          className="icon-btn"
          aria-label="Preferências"
          title="Preferências"
          onClick={() => setSettingsOpen(true)}
        >
          <SlidersHorizontal size={17} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
