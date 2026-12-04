import { useMemo, useRef, useState } from 'react';
import { ChevronRight, Sparkles, Upload } from 'lucide-react';
import { motion, useMotionTemplate, useMotionValue, useSpring } from 'motion/react';
import { CATEGORIES, TOOLS } from '@shared/catalog';
import type { CategoryId } from '@shared/types';
import { useUniverseStore } from '../store/useUniverseStore';
import { CategoryIcon } from '../utils/icons';
import { CategorySquircle, isAiTool, ToolIcon } from '../utils/toolIcons';
import { PLANET_CONFIGS } from './solar/solarConfig';

type FilterId = 'all' | 'ai' | CategoryId;

const APPLE_EASE = [0.23, 1, 0.32, 1] as const;

export function GridCatalog({ onPickAnyFile }: { onPickAnyFile: () => void }) {
  const openTool = useUniverseStore((s) => s.openTool);
  const setPaletteOpen = useUniverseStore((s) => s.setPaletteOpen);
  const [activeFilter, setActiveFilter] = useState<FilterId>('all');

  // Subtle critically-damped pointer spotlight on the Omni-Drop Hero (emil-design-eng)
  const heroRef = useRef<HTMLDivElement>(null);
  const rawX = useMotionValue(320);
  const rawY = useMotionValue(60);
  const spotX = useSpring(rawX, { stiffness: 110, damping: 22 });
  const spotY = useSpring(rawY, { stiffness: 110, damping: 22 });
  const spotlightBg = useMotionTemplate`radial-gradient(380px circle at ${spotX}px ${spotY}px, color-mix(in srgb, var(--accent) 16%, transparent), transparent 72%)`;

  const aiCount = useMemo(() => TOOLS.filter((t) => isAiTool(t.id)).length, []);

  const visibleSections = useMemo(() => {
    if (activeFilter === 'ai') {
      return [
        {
          id: 'ai' as const,
          title: 'Inteligência Artificial Local',
          subtitle: '100% offline no seu PC',
          accentHex: '#8b5cf6',
          tools: TOOLS.filter((t) => isAiTool(t.id)),
        },
      ];
    }

    const cats =
      activeFilter === 'all' ? CATEGORIES : CATEGORIES.filter((c) => c.id === activeFilter);

    return cats.map((cat) => ({
      id: cat.id,
      title: cat.name,
      subtitle: PLANET_CONFIGS[cat.id].planetName,
      accentHex: cat.accentHex,
      tools: TOOLS.filter((t) => t.categoryId === cat.id),
    }));
  }, [activeFilter]);

  return (
    <motion.main
      className="grid-catalog-root"
      initial={{ opacity: 0, scale: 0.965, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.975, y: 8 }}
      transition={{ duration: 0.24, ease: APPLE_EASE }}
    >
      <div className="grid-catalog-inner">
        {/* Editorial Apple Bento Omni-Drop Hero */}
        <div
          ref={heroRef}
          className="bento-hero"
          onMouseMove={(e) => {
            const rect = heroRef.current?.getBoundingClientRect();
            if (!rect) return;
            rawX.set(e.clientX - rect.left);
            rawY.set(e.clientY - rect.top);
          }}
        >
          <motion.div
            className="bento-hero-spotlight"
            style={{ background: spotlightBg }}
            aria-hidden="true"
          />

          <div className="bento-hero-content">
            <div className="bento-hero-orb" aria-hidden="true">
              <Upload size={20} strokeWidth={2} color="#ffffff" />
            </div>
            <div className="bento-hero-copy">
              <h1 className="bento-hero-title">Solte qualquer arquivo ou cole um link</h1>
              <p className="bento-hero-sub">
                70 ferramentas essenciais rodando direto no seu computador — zero upload, zero assinatura.
              </p>
            </div>
          </div>

          <div className="bento-hero-actions">
            <button type="button" className="btn btn-primary" onClick={onPickAnyFile}>
              <Upload size={15} strokeWidth={2} />
              <span>Escolher arquivo</span>
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              onClick={() => setPaletteOpen(true)}
            >
              <span>Busca rápida</span>
              <span className="kbd-chip" style={{ marginLeft: 4 }}>⌘K</span>
            </button>
          </div>
        </div>

        {/* Sliding Apple Pill Category Filter Bar */}
        <nav className="bento-filter-bar" aria-label="Filtrar categorias">
          <button
            type="button"
            className="bento-filter-pill"
            data-active={activeFilter === 'all' ? 'true' : 'false'}
            onClick={() => setActiveFilter('all')}
          >
            {activeFilter === 'all' && (
              <motion.span
                layoutId="grid-cat-pill"
                className="bento-filter-pill-bg"
                transition={{ type: 'spring', duration: 0.34, bounce: 0.12 }}
              />
            )}
            <span className="bento-filter-pill-label">
              Todas <span className="bento-filter-count">{TOOLS.length}</span>
            </span>
          </button>

          <button
            type="button"
            className="bento-filter-pill"
            data-active={activeFilter === 'ai' ? 'true' : 'false'}
            onClick={() => setActiveFilter('ai')}
          >
            {activeFilter === 'ai' && (
              <motion.span
                layoutId="grid-cat-pill"
                className="bento-filter-pill-bg"
                transition={{ type: 'spring', duration: 0.34, bounce: 0.12 }}
              />
            )}
            <span className="bento-filter-pill-label">
              <Sparkles size={13} color="#a855f7" />
              IA Local
              <span className="bento-filter-count">{aiCount}</span>
            </span>
          </button>

          {CATEGORIES.map((category) => {
            const active = activeFilter === category.id;
            return (
              <button
                key={category.id}
                type="button"
                className="bento-filter-pill"
                data-active={active ? 'true' : 'false'}
                title={`${category.name} · ${PLANET_CONFIGS[category.id].planetName}`}
                onClick={() => setActiveFilter(category.id)}
              >
                {active && (
                  <motion.span
                    layoutId="grid-cat-pill"
                    className="bento-filter-pill-bg"
                    transition={{ type: 'spring', duration: 0.34, bounce: 0.12 }}
                  />
                )}
                <span className="bento-filter-pill-label">
                  <CategoryIcon name={category.icon} size={13} color={category.accentHex} />
                  {category.shortName}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Bento Sections Grid */}
        <motion.div
          key={activeFilter}
          className="bento-sections"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: APPLE_EASE }}
        >
          {visibleSections.map((section) => (
            <section key={section.id} className="category-section">
              <div className="category-section-head">
                {section.id === 'ai' ? (
                  <span
                    className="tool-squircle"
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 8,
                      background: 'linear-gradient(145deg, #a855f7, #6366f1)',
                    }}
                    aria-hidden="true"
                  >
                    <Sparkles size={14} color="#ffffff" />
                  </span>
                ) : (
                  <CategorySquircle categoryId={section.id} size={26} />
                )}
                <h2 className="category-section-title">{section.title}</h2>
                <span className="category-section-planet">· {section.subtitle}</span>
                <span className="category-section-count">{section.tools.length}</span>
              </div>

              <div className="category-tools-grid">
                {section.tools.map((tool) => {
                  const ai = isAiTool(tool.id);
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      className="bento-tool-card"
                      data-available={tool.available ? 'true' : 'false'}
                      disabled={!tool.available}
                      onClick={() => openTool(tool.id)}
                    >
                      <ToolIcon toolId={tool.id} size="md" />
                      <div className="bento-tool-body">
                        <div className="bento-tool-head">
                          <span className="bento-tool-name">{tool.name}</span>
                          {ai && <span className="ai-pill">IA</span>}
                        </div>
                        <span className="bento-tool-desc">{tool.description}</span>
                      </div>
                      <ChevronRight
                        size={15}
                        className="bento-tool-chevron"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </motion.div>
      </div>
    </motion.main>
  );
}
