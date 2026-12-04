import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { CATEGORY_MAP, TOOLS } from '@shared/catalog';
import { useUniverseStore } from '../store/useUniverseStore';
import { isAiTool, ToolIcon } from '../utils/toolIcons';

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Instant Command Palette (⌘K).
 * Intentionally has ZERO open/close animation per emil-design-eng.
 */
export function CommandPalette() {
  const open = useUniverseStore((s) => s.paletteOpen);
  const setOpen = useUniverseStore((s) => s.setPaletteOpen);
  const openTool = useUniverseStore((s) => s.openTool);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const results = useMemo(() => {
    const q = normalize(query.trim());
    const list = q
      ? TOOLS.filter((tool) => {
          const cat = CATEGORY_MAP[tool.categoryId];
          const haystack = normalize(
            `${tool.name} ${tool.shortName} ${tool.description} ${cat.name} ${tool.keywords.join(' ')}`,
          );
          return q.split(/\s+/).every((part) => haystack.includes(part));
        })
      : TOOLS;
    // Sort available Wave 1 tools first
    return [...list].sort((a, b) => Number(b.available) - Number(a.available) || a.number - b.number);
  }, [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[activeIndex];
      if (target?.available) {
        openTool(target.id);
      }
    }
  };

  return (
    <div
      className="palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Buscar ferramenta"
      onClick={() => setOpen(false)}
    >
      <div
        className="palette-box glass-sheet"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="palette-input-row">
          <Search size={17} color="var(--label-secondary)" />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Digite o que deseja fazer (ex: PDF, QR, comprimir, JSON)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="kbd-chip">ESC</span>
        </div>

        <div className="palette-list">
          {results.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--label-secondary)' }}>
              Nenhuma ferramenta encontrada para “{query}”.
            </div>
          ) : (
            results.map((tool, index) => {
              const cat = CATEGORY_MAP[tool.categoryId];
              return (
                <button
                  key={tool.id}
                  type="button"
                  className="palette-row"
                  data-active={index === activeIndex ? 'true' : 'false'}
                  data-available={tool.available ? 'true' : 'false'}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => {
                    if (tool.available) openTool(tool.id);
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                    <ToolIcon toolId={tool.id} size="sm" />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 14 }}>
                        <span>{tool.name}</span>
                        {isAiTool(tool.id) && <span className="ai-pill">IA</span>}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                        {tool.description}
                      </div>
                    </div>
                  </div>
                  {tool.available ? (
                    <span className="wave-badge">{cat.shortName}</span>
                  ) : (
                    <span className="wave-badge">Onda {tool.wave}</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
