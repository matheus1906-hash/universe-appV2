import { useEffect, useRef, useState } from 'react';
import { Eraser, Paintbrush } from 'lucide-react';
import type { Artifact } from '@shared/types';

export function ImageInpaintEditor({
  artifact,
  onChange,
}: {
  artifact: Artifact;
  onChange: (maskDataUrl: string) => void;
}) {
  const [imageSrc, setImageSrc] = useState<string>('');
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [brushSize, setBrushSize] = useState<number>(32);
  const [hasStrokes, setHasStrokes] = useState(false);

  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!artifact.filePath || !window.universe) return;
      const base64 = await window.universe.readFileBase64(artifact.filePath);
      const mime = artifact.mimeType || 'image/png';
      const url = `data:${mime};base64,${base64}`;
      if (cancelled) return;
      setImageSrc(url);
      setHasStrokes(false);
      onChange('');

      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        setDims({ w: img.naturalWidth, h: img.naturalHeight });
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = img.naturalWidth;
        maskCanvas.height = img.naturalHeight;
        const mCtx = maskCanvas.getContext('2d');
        if (mCtx) {
          mCtx.fillStyle = '#000000';
          mCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
        }
        maskCanvasRef.current = maskCanvas;
      };
      img.src = url;
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [artifact.filePath]);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = overlayCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const paintSegment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const overlay = overlayCanvasRef.current;
    const mask = maskCanvasRef.current;
    if (!overlay || !mask) return;

    const scaledBrush = Math.max(6, (brushSize / Math.max(1, overlay.getBoundingClientRect().width)) * overlay.width);

    for (const [ctx, color] of [
      [overlay.getContext('2d'), 'rgba(255, 59, 48, 0.55)'],
      [mask.getContext('2d'), '#ffffff'],
    ] as const) {
      if (!ctx) continue;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = scaledBrush;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);
    drawingRef.current = true;
    lastPtRef.current = pt;
    paintSegment(pt, { x: pt.x + 0.1, y: pt.y + 0.1 });
    setHasStrokes(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const pt = toCanvasPoint(e);
    paintSegment(lastPtRef.current, pt);
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    if (maskCanvasRef.current) {
      onChange(maskCanvasRef.current.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const overlay = overlayCanvasRef.current;
    const mask = maskCanvasRef.current;
    if (overlay) {
      overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
    }
    if (mask) {
      const mCtx = mask.getContext('2d');
      if (mCtx) {
        mCtx.fillStyle = '#000000';
        mCtx.fillRect(0, 0, mask.width, mask.height);
      }
    }
    setHasStrokes(false);
    onChange('');
  };

  if (!imageSrc) return null;

  return (
    <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Paintbrush size={14} color="var(--accent-text)" />
          <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>
            Pinte sobre o objeto que deseja remover
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <label style={{ fontSize: 12, color: 'var(--label-secondary)' }}>
            Pincel ({brushSize}px)
          </label>
          <input
            type="range"
            min={8}
            max={96}
            step={4}
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
          />
          <button
            type="button"
            className="btn btn-subtle"
            style={{ minHeight: 28, fontSize: 12, padding: '0 10px' }}
            disabled={!hasStrokes}
            onClick={handleClear}
          >
            <Eraser size={13} />
            Limpar
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div
          style={{
            position: 'relative',
            display: 'inline-block',
            borderRadius: 'var(--radius-md)',
            overflow: 'hidden',
            border: '1px solid var(--separator)',
            maxWidth: '100%',
          }}
        >
          <img
            src={imageSrc}
            alt="Foto para edição"
            draggable={false}
            style={{ display: 'block', maxHeight: 360, maxWidth: '100%', width: 'auto' }}
          />
          {dims.w > 0 && (
            <canvas
              ref={overlayCanvasRef}
              width={dims.w}
              height={dims.h}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                cursor: 'crosshair',
                touchAction: 'none',
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
