import { ArrowRight, FolderOpen, GripVertical, Save, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { findCompatibleTools } from '@shared/handoff';
import { useUniverseStore } from '../store/useUniverseStore';
import { ToolIcon } from '../utils/toolIcons';

const DRAWER_EASE = [0.32, 0.72, 0, 1] as const;

export function RecentsDrawer() {
  const open = useUniverseStore((s) => s.recentsOpen);
  const setOpen = useUniverseStore((s) => s.setRecentsOpen);
  const recents = useUniverseStore((s) => s.recents);
  const setRecents = useUniverseStore((s) => s.setRecents);
  const openTool = useUniverseStore((s) => s.openTool);
  const showToast = useUniverseStore((s) => s.showToast);

  const handleClear = async () => {
    await window.universe?.clearRecents();
    setRecents([]);
    showToast('Histórico limpo.');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Jobs recentes"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => setOpen(false)}
        >
          <motion.aside
            className="drawer-panel glass-sheet"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.3, ease: DRAWER_EASE }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Recentes</h2>
              <div style={{ display: 'flex', gap: 4 }}>
                {recents.length > 0 && (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Limpar histórico"
                    onClick={handleClear}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setOpen(false)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recents.length === 0 ? (
                <div style={{ padding: '40px 12px', textAlign: 'center', color: 'var(--label-secondary)', fontSize: 13 }}>
                  Nenhuma execução recente.
                </div>
              ) : (
                recents.map((job) => {
                  const primaryOut = job.outputArtifacts[0];
                  const handoffs = primaryOut
                    ? findCompatibleTools([primaryOut], { excludeToolId: job.toolId }).slice(0, 3)
                    : [];
                  return (
                    <div
                      key={job.id}
                      className={`surface-well ${primaryOut?.filePath ? 'artifact-row-draggable' : ''}`}
                      style={{ padding: 12 }}
                      draggable={Boolean(primaryOut?.filePath)}
                      title={primaryOut?.filePath ? 'Arraste para fora (Área de Trabalho, WhatsApp, pastas)' : undefined}
                      onDragStart={(e) => {
                        if (!primaryOut?.filePath || !window.universe) return;
                        e.preventDefault();
                        window.universe.startFileDrag(primaryOut.filePath);
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          {primaryOut?.filePath && (
                            <GripVertical
                              size={13}
                              style={{ color: 'var(--label-tertiary)', flexShrink: 0 }}
                              aria-hidden="true"
                            />
                          )}
                          <ToolIcon toolId={job.toolId} size="sm" />
                          <strong style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {job.toolName}
                          </strong>
                        </div>
                        <span style={{ fontSize: 11, color: 'var(--label-secondary)', flexShrink: 0 }}>
                          {new Date(job.createdAt).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {job.summary && (
                        <div style={{ fontSize: 12, color: 'var(--label-secondary)', marginTop: 6 }}>
                          {job.summary}
                        </div>
                      )}

                      {primaryOut && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                          <button
                            type="button"
                            className="btn"
                            style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                            onClick={async () => {
                              const res = await window.universe?.saveArtifact(primaryOut, true);
                              if (res?.savedPath) showToast('Arquivo salvo.');
                            }}
                          >
                            <Save size={13} />
                            Salvar
                          </button>
                          {primaryOut.filePath && (
                            <button
                              type="button"
                              className="btn btn-subtle"
                              style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                              onClick={() => window.universe?.revealInFolder(primaryOut.filePath!)}
                            >
                              <FolderOpen size={13} />
                              Pasta
                            </button>
                          )}
                          {handoffs.map((next) => (
                            <button
                              key={next.id}
                              type="button"
                              className="handoff-chip"
                              style={{ padding: '4px 10px', fontSize: 12 }}
                              onClick={() => {
                                setOpen(false);
                                openTool(next.id, [primaryOut]);
                              }}
                            >
                              <ArrowRight size={12} />
                              {next.shortName}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
