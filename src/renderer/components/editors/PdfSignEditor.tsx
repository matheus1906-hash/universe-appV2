import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Eraser, PenTool, Type } from 'lucide-react';
import type { Artifact } from '@shared/types';

GlobalWorkerOptions.workerSrc = pdfjsWorker;

export interface PdfSignValue {
  signatureDataUrl: string;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function PdfSignEditor({
  artifact,
  onChange,
}: {
  artifact: Artifact;
  onChange: (value: PdfSignValue) => void;
}) {
  const [pageCount, setPageCount] = useState(1);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageImage, setPageImage] = useState<string>('');
  const [sigMode, setSigMode] = useState<'draw' | 'type'>('draw');
  const [typedName, setTypedName] = useState('');
  const [sigDataUrl, setSigDataUrl] = useState('');
  const [box, setBox] = useState({ x: 0.6, y: 0.78, width: 0.3, height: 0.1 });

  const padRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drawingRef = useRef(false);
  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  // Render active PDF page
  useEffect(() => {
    let cancelled = false;
    async function renderPage() {
      if (!artifact.filePath || !window.universe) return;
      const base64 = await window.universe.readFileBase64(artifact.filePath);
      const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const pdf = await getDocument({ data: binary }).promise;
      if (cancelled) return;
      setPageCount(pdf.numPages);
      const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
      const page = await pdf.getPage(safePage);
      const viewport = page.getViewport({ scale: 0.85 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport }).promise;
      }
      if (!cancelled) {
        setPageImage(canvas.toDataURL('image/png'));
      }
    }
    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [artifact.filePath, pageNumber]);

  // Propagate value changes
  useEffect(() => {
    onChange({
      signatureDataUrl: sigDataUrl,
      pageNumber,
      ...box,
    });
  }, [sigDataUrl, pageNumber, box, onChange]);

  // Render typed signature into transparent PNG
  useEffect(() => {
    if (sigMode !== 'type') return;
    if (!typedName.trim()) {
      setSigDataUrl('');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111827';
    ctx.font = 'italic 58px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName.trim(), canvas.width / 2, canvas.height / 2);
    setSigDataUrl(canvas.toDataURL('image/png'));
  }, [sigMode, typedName]);

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(((e.clientX - rect.left) / rect.width) * canvas.width, ((e.clientY - rect.top) / rect.height) * canvas.height);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !padRef.current) return;
    const canvas = padRef.current;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(((e.clientX - rect.left) / rect.width) * canvas.width, ((e.clientY - rect.top) / rect.height) * canvas.height);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawingRef.current || !padRef.current) return;
    drawingRef.current = false;
    setSigDataUrl(padRef.current.toDataURL('image/png'));
  };

  const clearPad = () => {
    const canvas = padRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setSigDataUrl('');
  };

  const onOverlayPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: box.x,
      origY: box.y,
    };
  };

  const onOverlayPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const dx = (e.clientX - draggingRef.current.startX) / rect.width;
    const dy = (e.clientY - draggingRef.current.startY) / rect.height;
    setBox((prev) => ({
      ...prev,
      x: Math.max(0, Math.min(1 - prev.width, draggingRef.current!.origX + dx)),
      y: Math.max(0, Math.min(1 - prev.height, draggingRef.current!.origY + dy)),
    }));
  };

  const onOverlayPointerUp = () => {
    draggingRef.current = null;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div className="segmented">
            <button
              type="button"
              className="segmented-item"
              data-active={sigMode === 'draw' ? 'true' : 'false'}
              onClick={() => setSigMode('draw')}
            >
              <PenTool size={13} />
              Desenhar
            </button>
            <button
              type="button"
              className="segmented-item"
              data-active={sigMode === 'type' ? 'true' : 'false'}
              onClick={() => setSigMode('type')}
            >
              <Type size={13} />
              Digitar
            </button>
          </div>
          {sigMode === 'draw' && (
            <button type="button" className="btn btn-subtle" style={{ minHeight: 30, fontSize: 12 }} onClick={clearPad}>
              <Eraser size={13} />
              Limpar
            </button>
          )}
        </div>

        {sigMode === 'draw' ? (
          <canvas
            ref={padRef}
            width={560}
            height={140}
            onPointerDown={startDraw}
            onPointerMove={moveDraw}
            onPointerUp={endDraw}
            style={{
              width: '100%',
              height: 120,
              borderRadius: 'var(--radius-md)',
              background: '#ffffff',
              border: '1px solid var(--separator)',
              touchAction: 'none',
              cursor: 'crosshair',
            }}
          />
        ) : (
          <input
            className="input"
            placeholder="Digite seu nome completo…"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 20 }}
          />
        )}
      </div>

      {pageImage && (
        <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>
              Arraste a assinatura para posicionar na página
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label style={{ fontSize: 12, color: 'var(--label-secondary)' }}>Tamanho</label>
              <input
                type="range"
                min={0.14}
                max={0.55}
                step={0.02}
                value={box.width}
                onChange={(e) => {
                  const w = Number(e.target.value);
                  setBox((b) => ({ ...b, width: w, height: w * 0.34 }));
                }}
              />
              {pageCount > 1 && (
                <select
                  className="select"
                  style={{ width: 'auto', padding: '4px 8px' }}
                  value={pageNumber}
                  onChange={(e) => setPageNumber(Number(e.target.value))}
                >
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
                    <option key={p} value={p}>
                      Página {p}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div ref={stageRef} className="sign-stage">
              <img
                src={pageImage}
                alt={`Página ${pageNumber}`}
                draggable={false}
                style={{ display: 'block', maxHeight: 380, width: 'auto' }}
              />
              {sigDataUrl && (
                <div
                  className="sign-overlay-box"
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.width * 100}%`,
                    height: `${box.height * 100}%`,
                  }}
                  onPointerDown={onOverlayPointerDown}
                  onPointerMove={onOverlayPointerMove}
                  onPointerUp={onOverlayPointerUp}
                >
                  <img
                    src={sigDataUrl}
                    alt="Assinatura"
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
