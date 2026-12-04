import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Check,
  Copy,
  File,
  FolderOpen,
  GripVertical,
  Loader2,
  Play,
  Plus,
  Save,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { TOOL_MAP } from '@shared/catalog';
import { createTextArtifact, findCompatibleTools } from '@shared/handoff';
import type { Artifact, JobRecord } from '@shared/types';
import { useUniverseStore } from '../store/useUniverseStore';
import { isAiTool, ToolIcon } from '../utils/toolIcons';
import { ImageInpaintEditor } from './editors/ImageInpaintEditor';
import { PdfPageEditor, type PdfPageEditorValue } from './editors/PdfPageEditor';
import { PdfSignEditor, type PdfSignValue } from './editors/PdfSignEditor';
import { VideoTrimEditor, type VideoTrimValue } from './editors/VideoTrimEditor';

const APPLE_EASE = [0.23, 1, 0.32, 1] as const;

function AnimatedSuccessBadge() {
  return (
    <motion.span
      className="delivery-check-badge"
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.22, ease: APPLE_EASE }}
      aria-hidden="true"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <motion.path
          d="M3.6 8.3L6.6 11.3L12.6 5.1"
          stroke="#ffffff"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.32, delay: 0.06, ease: APPLE_EASE }}
        />
      </svg>
    </motion.span>
  );
}

function OutputImagePreview({ filePath, name }: { filePath: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void window.universe?.registerMediaPreview(filePath).then((url) => {
      if (active && url) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [filePath]);

  if (!src) return null;

  return (
    <motion.div
      className="delivery-preview-frame"
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.24, ease: APPLE_EASE }}
    >
      <img src={src} alt={name} className="delivery-preview-img" />
    </motion.div>
  );
}

function isPreviewableImage(name: string): boolean {
  return /\.(png|jpe?g|webp|gif|svg)$/i.test(name);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function Workbench() {
  const activeToolId = useUniverseStore((s) => s.activeToolId);
  const stagedArtifacts = useUniverseStore((s) => s.stagedArtifacts);
  const setStagedArtifacts = useUniverseStore((s) => s.setStagedArtifacts);
  const closeTool = useUniverseStore((s) => s.closeTool);
  const openTool = useUniverseStore((s) => s.openTool);
  const liveProgress = useUniverseStore((s) => s.liveProgress);
  const setRecents = useUniverseStore((s) => s.setRecents);
  const showToast = useUniverseStore((s) => s.showToast);

  const tool = activeToolId ? TOOL_MAP[activeToolId] : null;

  const [params, setParams] = useState<Record<string, unknown>>({});
  const [textInput, setTextInput] = useState('');
  const [secondaryTextInput, setSecondaryTextInput] = useState('');
  const [running, setRunning] = useState(false);
  const [justSucceeded, setJustSucceeded] = useState(false);
  const [dropHover, setDropHover] = useState(false);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Reset form when tool changes
  useEffect(() => {
    if (!tool) return;
    const defaults: Record<string, unknown> = {};
    for (const p of tool.params) {
      defaults[p.key] = p.defaultValue;
    }
    setParams(defaults);
    setJobs([]);
    setErrorMsg(null);
    setRunning(false);
    setJustSucceeded(false);
    setDropHover(false);

    const first = stagedArtifacts[0];
    if (first?.textContent) {
      setTextInput(first.textContent);
    } else {
      setTextInput('');
    }
    setSecondaryTextInput(first?.secondaryText ?? '');
  }, [tool?.id]);

  const handlePdfPageEditorChange = useCallback((val: PdfPageEditorValue) => {
    setParams((prev) => ({
      ...prev,
      removedPages: val.removedPages,
      pageOrder: val.pageOrder,
      rotations: val.rotations,
    }));
  }, []);

  const handlePdfSignChange = useCallback((val: PdfSignValue) => {
    setParams((prev) => ({ ...prev, ...val }));
  }, []);

  const handleVideoTrimChange = useCallback((val: VideoTrimValue) => {
    setParams((prev) => ({ ...prev, startSec: val.startSec, endSec: val.endSec }));
  }, []);

  const handleInpaintMaskChange = useCallback((maskDataUrl: string) => {
    setParams((prev) => ({ ...prev, maskDataUrl }));
  }, []);

  const allOutputs = useMemo(
    () => jobs.flatMap((j) => j.outputArtifacts),
    [jobs],
  );

  const compatibleHandoffs = useMemo(() => {
    if (!tool || allOutputs.length === 0) return [];
    return findCompatibleTools(allOutputs, { excludeToolId: tool.id }).slice(0, 6);
  }, [tool, allOutputs]);

  const isFileMode = tool ? tool.inputMode === 'single-file' || tool.inputMode === 'multi-file' : false;
  const allowMultiple = tool ? tool.inputMode === 'multi-file' || tool.supportsBatch : false;

  const handlePickFiles = async () => {
    if (!tool) return;
    if (!window.universe) {
      showToast('Execute no aplicativo desktop Electron para selecionar arquivos locais.');
      return;
    }
    const picked = await window.universe.pickFiles({
      multiple: allowMultiple,
      extensions: tool.acceptedExtensions.length > 0 ? tool.acceptedExtensions : undefined,
    });
    if (picked.length > 0) {
      setStagedArtifacts(allowMultiple ? [...stagedArtifacts, ...picked] : [picked[0]!]);
      setJobs([]);
      setErrorMsg(null);
      setJustSucceeded(false);
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropHover(false);
    if (!tool || !window.universe) return;
    const droppedPaths: string[] = [];
    for (const file of Array.from(e.dataTransfer.files)) {
      const p = window.universe.getPathForFile(file);
      if (p) droppedPaths.push(p);
    }
    if (droppedPaths.length > 0) {
      const arts = await window.universe.statPaths(droppedPaths);
      setStagedArtifacts(allowMultiple ? [...stagedArtifacts, ...arts] : arts.slice(0, 1));
      setJobs([]);
      setErrorMsg(null);
      setJustSucceeded(false);
    }
  };

  const handleRun = async () => {
    if (!tool) return;
    if (!window.universe) {
      setErrorMsg('O processamento local ocorre no aplicativo desktop Electron.');
      return;
    }

    setErrorMsg(null);
    setJustSucceeded(false);
    setRunning(true);
    setJobs([]);

    try {
      let inputArtifacts: Artifact[] = [];
      if (tool.inputMode === 'none') {
        inputArtifacts = [];
      } else if (tool.inputMode === 'url') {
        inputArtifacts = [createTextArtifact(textInput, 'url')];
      } else if (tool.inputMode === 'text') {
        if (stagedArtifacts.length > 0 && !textInput.trim()) {
          inputArtifacts = stagedArtifacts;
        } else {
          inputArtifacts = [createTextArtifact(textInput)];
        }
      } else if (tool.inputMode === 'dual-text') {
        const art = createTextArtifact(textInput, 'text');
        art.secondaryText = secondaryTextInput;
        inputArtifacts = [art];
      } else {
        inputArtifacts = stagedArtifacts;
      }

      const mode =
        tool.inputMode === 'multi-file' || !tool.supportsBatch ? 'single-job' : 'per-artifact';

      const batch = await window.universe.runBatch({
        toolId: tool.id,
        artifacts: inputArtifacts,
        params,
        mode,
      });

      setJobs(batch.jobs);
      const failed = batch.jobs.find((j) => j.status === 'failed');
      if (failed?.error) {
        setErrorMsg(failed.error);
      } else if (batch.jobs.some((j) => j.outputArtifacts.length > 0)) {
        setJustSucceeded(true);
        setTimeout(() => setJustSucceeded(false), 2200);
      }

      const updatedRecents = await window.universe.listRecents();
      setRecents(updatedRecents);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao executar ferramenta.');
    } finally {
      setRunning(false);
    }
  };

  const handleCancelAll = async () => {
    if (!tool || !window.universe) return;
    const activeIds = Object.values(liveProgress)
      .filter((p) => p.toolId === tool.id && p.status === 'running')
      .map((p) => p.jobId);
    await Promise.all(activeIds.map((id) => window.universe!.cancelJob(id)));
  };

  const copyText = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    showToast('Copiado.');
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const activeProgress = tool
    ? Object.values(liveProgress).filter((p) => p.toolId === tool.id && p.status === 'running')
    : [];
  const avgProgress =
    activeProgress.length > 0
      ? Math.round(activeProgress.reduce((sum, p) => sum + p.progress, 0) / activeProgress.length)
      : 0;

  return (
    <AnimatePresence>
      {tool && (
        <motion.div
          key={`workbench-${tool.id}`}
          className="workbench-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={tool.name}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={closeTool}
        >
          <motion.div
            className="workbench-sheet glass-sheet"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="workbench-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ToolIcon toolId={tool.id} size="lg" />
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: '-0.02em' }}>
                      {tool.name}
                    </h2>
                    {isAiTool(tool.id) && <span className="ai-pill">IA Local</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--label-secondary)', marginTop: 1 }}>
                    {tool.description}
                  </div>
                </div>
              </div>
              <button type="button" className="icon-btn" aria-label="Fechar" onClick={closeTool}>
                <X size={17} />
              </button>
            </div>

            <div className="workbench-body">
              {/* Input Reception Section */}
              {isFileMode && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    className="drop-zone"
                    data-drag-active={dropHover ? 'true' : 'false'}
                    onClick={handlePickFiles}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      setDropHover(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!dropHover) setDropHover(true);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget === e.target) setDropHover(false);
                    }}
                    onDrop={handleDropFiles}
                  >
                    <motion.div
                      animate={{ y: dropHover ? -3 : 0, scale: dropHover ? 1.08 : 1 }}
                      transition={{ duration: 0.16, ease: APPLE_EASE }}
                      className="drop-zone-icon-ring"
                    >
                      <Upload size={20} color="var(--accent-text)" strokeWidth={1.85} />
                    </motion.div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      {dropHover
                        ? 'Solte agora para adicionar'
                        : stagedArtifacts.length > 0
                          ? allowMultiple
                            ? 'Adicionar mais arquivos'
                            : 'Trocar arquivo'
                          : allowMultiple
                            ? 'Solte arquivos aqui ou clique para selecionar'
                            : 'Solte um arquivo aqui ou clique para selecionar'}
                    </div>
                    {tool.acceptedExtensions.length > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                        {tool.acceptedExtensions.map((e) => `.${e}`).join(' · ')}
                      </div>
                    )}
                  </div>

                  <AnimatePresence initial={false}>
                    {stagedArtifacts.length > 0 && (
                      <div className="artifact-chip-list">
                        {stagedArtifacts.map((art, index) => (
                          <motion.div
                            key={art.id}
                            className="artifact-row"
                            initial={{ opacity: 0, y: 6, scale: 0.985 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.97 }}
                            transition={{ duration: 0.18, ease: APPLE_EASE }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                              <File size={15} color="var(--accent-text)" />
                              <span
                                style={{
                                  fontWeight: 500,
                                  fontSize: 13,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {art.name}
                              </span>
                              <span style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                                {formatSize(art.sizeBytes)}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              aria-label="Remover arquivo"
                              onClick={() =>
                                setStagedArtifacts(stagedArtifacts.filter((_, i) => i !== index))
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </AnimatePresence>
                </div>
              )}

          {tool.inputMode === 'url' && (
            <div className="surface-well field">
              <label className="field-label" htmlFor="url-input">
                Link (URL)
              </label>
              <input
                id="url-input"
                className="input"
                type="url"
                placeholder="https://…"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
              />
            </div>
          )}

          {tool.inputMode === 'text' && (
            <div className="surface-well field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="field-label" htmlFor="text-input">
                  Conteúdo
                </label>
                {tool.acceptedExtensions.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-subtle"
                    style={{ minHeight: 28, fontSize: 12, padding: '0 8px' }}
                    onClick={handlePickFiles}
                  >
                    <Plus size={13} />
                    Abrir arquivo
                  </button>
                )}
              </div>
              <textarea
                id="text-input"
                className={`textarea ${tool.id.includes('json') ? 'mono' : ''}`}
                placeholder="Cole ou digite aqui…"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
              />
            </div>
          )}

          {tool.inputMode === 'dual-text' && (
            <div className="field-grid">
              <div className="surface-well field">
                <label className="field-label" htmlFor="diff-left">
                  Texto original
                </label>
                <textarea
                  id="diff-left"
                  className="textarea mono"
                  placeholder="Cole a versão anterior…"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                />
              </div>
              <div className="surface-well field">
                <label className="field-label" htmlFor="diff-right">
                  Texto modificado
                </label>
                <textarea
                  id="diff-right"
                  className="textarea mono"
                  placeholder="Cole a nova versão…"
                  value={secondaryTextInput}
                  onChange={(e) => setSecondaryTextInput(e.target.value)}
                />
              </div>
            </div>
          )}

          {/* Dedicated Visual PDF Mini-Editors (#14, #15, #16, #17) */}
          {(tool.editorKind === 'pdf-pages-remove' ||
            tool.editorKind === 'pdf-pages-reorder' ||
            tool.editorKind === 'pdf-pages-rotate') &&
            stagedArtifacts[0] && (
              <PdfPageEditor
                artifact={stagedArtifacts[0]}
                mode={tool.editorKind}
                onChange={handlePdfPageEditorChange}
              />
            )}

          {tool.editorKind === 'pdf-sign' && stagedArtifacts[0] && (
            <PdfSignEditor artifact={stagedArtifacts[0]} onChange={handlePdfSignChange} />
          )}

          {tool.editorKind === 'video-trim' && stagedArtifacts[0] && (
            <VideoTrimEditor artifact={stagedArtifacts[0]} onChange={handleVideoTrimChange} />
          )}

          {tool.editorKind === 'image-inpaint' && stagedArtifacts[0] && (
            <ImageInpaintEditor artifact={stagedArtifacts[0]} onChange={handleInpaintMaskChange} />
          )}

          {/* Tool Parameters */}
          {tool.params.length > 0 && (
            <div className="surface-well field-grid">
              {tool.params.map((schema) => {
                const value = params[schema.key] ?? schema.defaultValue;
                return (
                  <div key={schema.key} className="field">
                    <label className="field-label" htmlFor={`param-${schema.key}`}>
                      {schema.label}
                      {schema.type === 'range' && (
                        <strong style={{ marginLeft: 6, color: 'var(--label)' }}>
                          {String(value)}
                          {schema.unit ?? ''}
                        </strong>
                      )}
                    </label>

                    {schema.type === 'select' && (
                      <select
                        id={`param-${schema.key}`}
                        className="select"
                        value={String(value)}
                        onChange={(e) => setParams({ ...params, [schema.key]: e.target.value })}
                      >
                        {schema.options?.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}

                    {schema.type === 'range' && (
                      <input
                        id={`param-${schema.key}`}
                        type="range"
                        min={schema.min}
                        max={schema.max}
                        step={schema.step}
                        value={Number(value)}
                        onChange={(e) =>
                          setParams({ ...params, [schema.key]: Number(e.target.value) })
                        }
                      />
                    )}

                    {schema.type === 'number' && (
                      <input
                        id={`param-${schema.key}`}
                        className="input"
                        type="number"
                        min={schema.min}
                        max={schema.max}
                        value={Number(value)}
                        onChange={(e) =>
                          setParams({ ...params, [schema.key]: Number(e.target.value) })
                        }
                      />
                    )}

                    {(schema.type === 'text' || schema.type === 'password') && (
                      <input
                        id={`param-${schema.key}`}
                        className="input"
                        type={schema.type}
                        placeholder={schema.placeholder}
                        value={String(value)}
                        onChange={(e) => setParams({ ...params, [schema.key]: e.target.value })}
                      />
                    )}

                    {schema.type === 'color' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          id={`param-${schema.key}`}
                          type="color"
                          value={String(value)}
                          onChange={(e) => setParams({ ...params, [schema.key]: e.target.value })}
                          style={{ width: 38, height: 34, border: 'none', background: 'transparent' }}
                        />
                        <span className="mono" style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                          {String(value)}
                        </span>
                      </div>
                    )}

                    {schema.type === 'boolean' && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          id={`param-${schema.key}`}
                          type="checkbox"
                          checked={Boolean(value)}
                          onChange={(e) => setParams({ ...params, [schema.key]: e.target.checked })}
                        />
                        <span style={{ fontSize: 13 }}>{Boolean(value) ? 'Ativado' : 'Desativado'}</span>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Action Bar — Morphing Execution State */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <AnimatePresence mode="wait">
                {running && (
                  <motion.div
                    key="progress-state"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                  >
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${Math.max(10, avgProgress)}%` }} />
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--label-secondary)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Loader2 size={12} className="spin-fast" />
                      {activeProgress[0]?.message ?? 'Processando…'} ({avgProgress}%)
                    </span>
                  </motion.div>
                )}
                {!running && errorMsg && (
                  <motion.div
                    key="error-state"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    style={{ fontSize: 13, color: 'var(--destructive)', fontWeight: 500 }}
                  >
                    {errorMsg}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              {running ? (
                <button type="button" className="btn btn-danger" onClick={handleCancelAll}>
                  <Square size={14} />
                  Cancelar
                </button>
              ) : (
                <button
                  type="button"
                  className={`btn ${justSucceeded ? 'btn-success' : 'btn-primary'}`}
                  onClick={handleRun}
                  disabled={isFileMode && stagedArtifacts.length === 0}
                  style={{ minWidth: 118 }}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {justSucceeded ? (
                      <motion.span
                        key="btn-done"
                        initial={{ opacity: 0, scale: 0.85, filter: 'blur(2px)' }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, scale: 0.85, filter: 'blur(2px)' }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        <Check size={14} strokeWidth={2.5} />
                        Pronto
                      </motion.span>
                    ) : (
                      <motion.span
                        key="btn-run"
                        initial={{ opacity: 0, scale: 0.85, filter: 'blur(2px)' }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, scale: 0.85, filter: 'blur(2px)' }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        <Play size={14} />
                        Executar
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              )}
            </div>
          </div>

          {/* Animated Delivery Card ("Entrega") & Handoff */}
          <AnimatePresence>
            {allOutputs.length > 0 && (
              <motion.div
                key={`delivery-${jobs.map((j) => j.id).join('-')}`}
                className="surface-well delivery-card"
                initial={{ opacity: 0, y: 12, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.985 }}
                transition={{ duration: 0.24, ease: APPLE_EASE }}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <AnimatedSuccessBadge />
                    <strong style={{ fontSize: 14 }}>
                      Entrega pronta ({allOutputs.length})
                    </strong>
                    {allOutputs.some((o) => Boolean(o.filePath)) && (
                      <span className="delivery-drag-hint">Arraste para fora</span>
                    )}
                  </div>
                  {allOutputs.length > 1 && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ minHeight: 30, fontSize: 12 }}
                        onClick={async () => {
                          const res = await window.universe?.saveArtifactsBatch(allOutputs, true);
                          if (res?.savedPath) showToast('ZIP salvo com sucesso.');
                        }}
                      >
                        <Archive size={13} />
                        Salvar tudo em ZIP
                      </button>
                      <button
                        type="button"
                        className="btn btn-subtle"
                        style={{ minHeight: 30, fontSize: 12 }}
                        onClick={async () => {
                          const res = await window.universe?.saveArtifactsBatch(allOutputs, false);
                          if (res?.savedPath) showToast('Arquivos salvos na pasta.');
                        }}
                      >
                        <FolderOpen size={13} />
                        Salvar em pasta
                      </button>
                    </div>
                  )}
                </div>

                {jobs.map((job) =>
                  job.summary ? (
                    <div key={job.id} style={{ fontSize: 13, color: 'var(--label-secondary)' }}>
                      {job.summary}
                    </div>
                  ) : null,
                )}

                {allOutputs.map((out) => (
                  <div key={out.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {out.filePath && isPreviewableImage(out.name) && (
                      <OutputImagePreview filePath={out.filePath} name={out.name} />
                    )}

                    <div
                      className={`artifact-row ${out.filePath ? 'artifact-row-draggable' : ''}`}
                      draggable={Boolean(out.filePath)}
                      title={out.filePath ? 'Arraste para fora (Área de Trabalho, WhatsApp, pastas)' : undefined}
                      onDragStart={(e) => {
                        if (!out.filePath || !window.universe) return;
                        e.preventDefault();
                        window.universe.startFileDrag(out.filePath);
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        {out.filePath && (
                          <GripVertical
                            size={14}
                            style={{ color: 'var(--label-tertiary)', flexShrink: 0 }}
                            aria-hidden="true"
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{out.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                            {formatSize(out.sizeBytes)}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {out.textContent && (
                          <button
                            type="button"
                            className="btn"
                            style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                            onClick={() => copyText(out.textContent!, out.id)}
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              {copiedKey === out.id ? (
                                <motion.span
                                  key="copied"
                                  initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                                  animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                                  exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                                  transition={{ duration: 0.14 }}
                                  style={{ display: 'inline-flex' }}
                                >
                                  <Check size={13} color="var(--green)" />
                                </motion.span>
                              ) : (
                                <motion.span
                                  key="copy"
                                  initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                                  animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                                  exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                                  transition={{ duration: 0.14 }}
                                  style={{ display: 'inline-flex' }}
                                >
                                  <Copy size={13} />
                                </motion.span>
                              )}
                            </AnimatePresence>
                            Copiar
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ minHeight: 30, padding: '0 12px', fontSize: 12 }}
                          onClick={async () => {
                            const res = await window.universe?.saveArtifact(out, true);
                            if (res?.savedPath) showToast('Salvo com sucesso.');
                          }}
                        >
                          <Save size={13} />
                          Salvar
                        </button>
                        {out.filePath && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 30, height: 30 }}
                            title="Abrir na pasta"
                            onClick={() => window.universe?.revealInFolder(out.filePath!)}
                          >
                            <FolderOpen size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Special structured views for Password / Diff / Text outputs */}
                    {Array.isArray(out.metadata?.passwords) ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {(out.metadata.passwords as string[]).map((pw, idx) => (
                          <div key={idx} className="artifact-row" style={{ padding: '7px 12px' }}>
                            <code className="mono" style={{ fontSize: 13 }}>
                              {pw}
                            </code>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              onClick={() => copyText(pw, `${out.id}-${idx}`)}
                            >
                              {copiedKey === `${out.id}-${idx}` ? (
                                <Check size={13} color="var(--green)" />
                              ) : (
                                <Copy size={13} />
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : Array.isArray(out.metadata?.parts) ? (
                      <pre
                        className="mono"
                        style={{
                          margin: 0,
                          padding: 12,
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--surface-2)',
                          fontSize: 12,
                          overflowX: 'auto',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {(out.metadata.parts as Array<{ value: string; added: boolean; removed: boolean }>).map(
                          (part, idx) => (
                            <span
                              key={idx}
                              style={{
                                background: part.added
                                  ? 'color-mix(in srgb, var(--green) 22%, transparent)'
                                  : part.removed
                                    ? 'color-mix(in srgb, var(--red) 22%, transparent)'
                                    : 'transparent',
                              }}
                            >
                              {part.value}
                            </span>
                          ),
                        )}
                      </pre>
                    ) : out.textContent ? (
                      <pre
                        className="mono"
                        style={{
                          margin: 0,
                          padding: 12,
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--surface-2)',
                          fontSize: 12,
                          maxHeight: 220,
                          overflow: 'auto',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {out.textContent}
                      </pre>
                    ) : null}
                  </div>
                ))}

                {/* Handoff Bar */}
                {compatibleHandoffs.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--separator)', paddingTop: 12 }}>
                    <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--label-secondary)' }}>
                      Continuar com o resultado em
                    </div>
                    <div className="handoff-row">
                      {compatibleHandoffs.map((next) => (
                        <button
                          key={next.id}
                          type="button"
                          className="handoff-chip"
                          onClick={() => openTool(next.id, allOutputs)}
                        >
                          <ArrowRight size={13} />
                          {next.shortName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
