import { useEffect, useRef, useState } from 'react';
import { Scissors } from 'lucide-react';
import type { Artifact } from '@shared/types';

export interface VideoTrimValue {
  startSec: number;
  endSec: number;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function VideoTrimEditor({
  artifact,
  onChange,
}: {
  artifact: Artifact;
  onChange: (value: VideoTrimValue) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [duration, setDuration] = useState<number>(0);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(0);
  const [currentSec, setCurrentSec] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!artifact.filePath || !window.universe) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [meta, url] = await Promise.all([
          window.universe.probeMedia(artifact.filePath),
          window.universe.registerMediaPreview(artifact.filePath),
        ]);
        if (cancelled) return;
        const dur = meta.durationSec > 0 ? meta.durationSec : 10;
        setPreviewUrl(url);
        setDuration(dur);
        setStartSec(0);
        setEndSec(Number(dur.toFixed(1)));
        onChange({ startSec: 0, endSec: Number(dur.toFixed(1)) });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [artifact.filePath]);

  const commit = (nextStart: number, nextEnd: number) => {
    const s = Math.max(0, Math.min(nextStart, nextEnd - 0.1));
    const e = Math.min(duration || nextEnd, Math.max(nextEnd, s + 0.1));
    setStartSec(s);
    setEndSec(e);
    onChange({ startSec: Number(s.toFixed(2)), endSec: Number(e.toFixed(2)) });
  };

  if (loading) {
    return (
      <div className="surface-well" style={{ textAlign: 'center', color: 'var(--label-secondary)' }}>
        Carregando vídeo…
      </div>
    );
  }

  const clipDuration = Math.max(0, endSec - startSec);
  const startPct = duration > 0 ? (startSec / duration) * 100 : 0;
  const widthPct = duration > 0 ? ((endSec - startSec) / duration) * 100 : 100;

  return (
    <div className="surface-well" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {previewUrl && (
        <video
          ref={videoRef}
          src={previewUrl}
          controls
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0 && duration === 0) {
              setDuration(d);
              setEndSec(Number(d.toFixed(1)));
              onChange({ startSec: 0, endSec: Number(d.toFixed(1)) });
            }
          }}
          onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
          style={{
            width: '100%',
            maxHeight: 300,
            borderRadius: 'var(--radius-md)',
            background: '#000000',
          }}
        />
      )}

      {/* Visual Trim Range Indicator */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div
          style={{
            position: 'relative',
            height: 10,
            borderRadius: 'var(--radius-capsule)',
            background: 'var(--fill-tertiary)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: `${startPct}%`,
              width: `${widthPct}%`,
              top: 0,
              bottom: 0,
              background: 'var(--accent)',
              borderRadius: 'var(--radius-capsule)',
            }}
          />
        </div>

        <div className="field-grid">
          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label" htmlFor="trim-start">
                Início: <strong className="mono">{formatTimecode(startSec)}</strong>
              </label>
              <button
                type="button"
                className="btn btn-subtle"
                style={{ minHeight: 24, padding: '0 8px', fontSize: 11 }}
                onClick={() => commit(currentSec, endSec)}
              >
                Usar posição atual
              </button>
            </div>
            <input
              id="trim-start"
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.1}
              value={startSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                commit(v, endSec);
                if (videoRef.current) videoRef.current.currentTime = v;
              }}
            />
          </div>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label" htmlFor="trim-end">
                Fim: <strong className="mono">{formatTimecode(endSec)}</strong>
              </label>
              <button
                type="button"
                className="btn btn-subtle"
                style={{ minHeight: 24, padding: '0 8px', fontSize: 11 }}
                onClick={() => commit(startSec, currentSec)}
              >
                Usar posição atual
              </button>
            </div>
            <input
              id="trim-end"
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.1}
              value={endSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                commit(startSec, v);
                if (videoRef.current) videoRef.current.currentTime = v;
              }}
            />
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            color: 'var(--label-secondary)',
          }}
        >
          <Scissors size={13} color="var(--accent-text)" />
          <span>
            Duração selecionada: <strong className="mono">{formatTimecode(clipDuration)}</strong>
            {duration > 0 ? ` de ${formatTimecode(duration)}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
