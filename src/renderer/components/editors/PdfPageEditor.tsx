import { useEffect, useState } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ArrowLeft, ArrowRight, RotateCw, Trash2 } from 'lucide-react';
import type { Artifact } from '@shared/types';

GlobalWorkerOptions.workerSrc = pdfjsWorker;

interface PageThumb {
  pageNumber: number; // original 1-based index
  dataUrl: string;
}

export interface PdfPageEditorValue {
  removedPages: number[];
  pageOrder: number[];
  rotations: Record<string, number>;
}

export function PdfPageEditor({
  artifact,
  mode,
  onChange,
}: {
  artifact: Artifact;
  mode: 'pdf-pages-remove' | 'pdf-pages-reorder' | 'pdf-pages-rotate';
  onChange: (value: PdfPageEditorValue) => void;
}) {
  const [thumbs, setThumbs] = useState<PageThumb[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<number[]>([]);
  const [order, setOrder] = useState<number[]>([]);
  const [rotations, setRotations] = useState<Record<string, number>>({});

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!artifact.filePath || !window.universe) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const base64 = await window.universe.readFileBase64(artifact.filePath);
        const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const pdf = await getDocument({ data: binary }).promise;
        const rendered: PageThumb[] = [];

        for (let p = 1; p <= pdf.numPages; p += 1) {
          if (cancelled) return;
          const page = await pdf.getPage(p);
          const viewport = page.getViewport({ scale: 0.35 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport }).promise;
          }
          rendered.push({ pageNumber: p, dataUrl: canvas.toDataURL('image/png') });
        }

        if (!cancelled) {
          const initialOrder = rendered.map((r) => r.pageNumber);
          setThumbs(rendered);
          setOrder(initialOrder);
          setRemoved([]);
          setRotations({});
          onChange({ removedPages: [], pageOrder: initialOrder, rotations: {} });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Não foi possível carregar as páginas.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [artifact.filePath]);

  const emit = (nextRemoved: number[], nextOrder: number[], nextRot: Record<string, number>) => {
    onChange({ removedPages: nextRemoved, pageOrder: nextOrder, rotations: nextRot });
  };

  const toggleRemove = (pageNum: number) => {
    const exists = removed.includes(pageNum);
    const next = exists ? removed.filter((p) => p !== pageNum) : [...removed, pageNum];
    if (next.length >= thumbs.length) return; // keep at least 1 page
    setRemoved(next);
    emit(next, order, rotations);
  };

  const movePage = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const tmp = next[idx]!;
    next[idx] = next[target]!;
    next[target] = tmp;
    setOrder(next);
    emit(removed, next, rotations);
  };

  const rotatePage = (pageNum: number) => {
    const key = String(pageNum);
    const nextRot = { ...rotations, [key]: ((rotations[key] ?? 0) + 90) % 360 };
    setRotations(nextRot);
    emit(removed, order, nextRot);
  };

  const rotateAll = () => {
    const nextRot: Record<string, number> = {};
    for (const t of thumbs) {
      const key = String(t.pageNumber);
      nextRot[key] = ((rotations[key] ?? 0) + 90) % 360;
    }
    setRotations(nextRot);
    emit(removed, order, nextRot);
  };

  if (loading) {
    return (
      <div className="surface-well" style={{ textAlign: 'center', color: 'var(--label-secondary)' }}>
        Carregando miniaturas das páginas…
      </div>
    );
  }

  if (error) {
    return (
      <div className="surface-well" style={{ color: 'var(--destructive)' }}>
        {error}
      </div>
    );
  }

  const orderedThumbs = order
    .map((p) => thumbs.find((t) => t.pageNumber === p))
    .filter((t): t is PageThumb => Boolean(t));

  return (
    <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>
          {mode === 'pdf-pages-remove' && `Clique nas páginas para remover (${removed.length} selecionadas)`}
          {mode === 'pdf-pages-reorder' && 'Use as setas para definir a nova ordem'}
          {mode === 'pdf-pages-rotate' && 'Clique em uma página para girar 90°'}
        </span>
        {mode === 'pdf-pages-rotate' && (
          <button type="button" className="btn" style={{ minHeight: 30, fontSize: 12 }} onClick={rotateAll}>
            <RotateCw size={13} />
            Girar todas 90°
          </button>
        )}
      </div>

      <div className="pdf-thumb-grid">
        {orderedThumbs.map((thumb, idx) => {
          const isRemoved = removed.includes(thumb.pageNumber);
          const angle = rotations[String(thumb.pageNumber)] ?? 0;

          return (
            <div
              key={`${thumb.pageNumber}-${idx}`}
              className="pdf-thumb-card"
              data-marked={isRemoved ? 'true' : 'false'}
              onClick={() => {
                if (mode === 'pdf-pages-remove') toggleRemove(thumb.pageNumber);
                if (mode === 'pdf-pages-rotate') rotatePage(thumb.pageNumber);
              }}
            >
              <img
                src={thumb.dataUrl}
                alt={`Página ${thumb.pageNumber}`}
                className="pdf-thumb-img"
                style={{ transform: `rotate(${angle}deg)` }}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <span style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
                  Pág. {thumb.pageNumber}
                  {angle > 0 ? ` (${angle}°)` : ''}
                </span>

                {mode === 'pdf-pages-remove' && isRemoved && (
                  <Trash2 size={13} color="var(--destructive)" />
                )}

                {mode === 'pdf-pages-reorder' && (
                  <div style={{ display: 'flex', gap: 2 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      disabled={idx === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        movePage(idx, -1);
                      }}
                    >
                      <ArrowLeft size={12} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      disabled={idx === orderedThumbs.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        movePage(idx, 1);
                      }}
                    >
                      <ArrowRight size={12} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
