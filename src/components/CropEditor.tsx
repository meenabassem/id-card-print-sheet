import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { detectCards } from '../lib/detect';
import { cropQuad, defaultQuad, fullImageQuad, rotateQuad } from '../lib/geometry';
import type { Point, Quad, SourceImage } from '../lib/types';

interface Props {
  title: string;
  source: SourceImage;
  initialQuad: Quad;
  /** Card width / height. */
  aspect: number;
  onApply: (quad: Quad) => void;
  onCancel: () => void;
}

/** 0–3: corners, 4–7: edge midpoints (edge i joins corner i and i+1), 8: whole quad. */
type DragTarget = number;
const WHOLE = 8;
const LOUPE_SIZE = 150;
const LOUPE_ZOOM = 3;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The point being dragged (corner or edge midpoint), or null when nothing precise is dragged. */
function focusPoint(quad: Quad, target: DragTarget | undefined): Point | null {
  if (target === undefined || target === WHOLE) {
    return null;
  }
  if (target < 4) {
    return quad[target];
  }
  return midpoint(quad[target - 4], quad[(target - 3) % 4]);
}

export function CropEditor({ title, source, initialQuad, aspect, onApply, onCancel }: Props) {
  const [quad, setQuad] = useState<Quad>(initialQuad);
  const [drag, setDrag] = useState<{ target: DragTarget; last: Point } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  /** Image pixels per screen pixel, so handles keep the same on-screen size. */
  const [unit, setUnit] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) {
      return;
    }
    const update = () => {
      const width = svg.getBoundingClientRect().width;
      if (width > 0) {
        setUnit(source.width / width);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [source.width]);

  // Live result preview, debounced while dragging.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const out = cropQuad(source.canvas, quad, 428, Math.round(428 / aspect));
        setPreviewUrl(out.toDataURL('image/jpeg', 0.85));
      } catch {
        setPreviewUrl(null);
      }
    }, drag ? 250 : 30);
    return () => clearTimeout(timer);
  }, [quad, source, aspect, drag]);

  // Magnifier while dragging a corner/edge, for precise placement on touch screens.
  const focus = focusPoint(quad, drag?.target);
  useEffect(() => {
    const canvas = loupeRef.current;
    if (!canvas || !focus) {
      return;
    }
    const ctx = canvas.getContext('2d')!;
    const region = (LOUPE_SIZE * unit) / LOUPE_ZOOM;
    ctx.fillStyle = '#222';
    ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);
    ctx.drawImage(source.canvas, focus.x - region / 2, focus.y - region / 2, region, region, 0, 0, LOUPE_SIZE, LOUPE_SIZE);
    // Quad edges inside the loupe.
    const toLoupe = (p: Point) => ({
      x: ((p.x - focus.x) / region + 0.5) * LOUPE_SIZE,
      y: ((p.y - focus.y) / region + 0.5) * LOUPE_SIZE,
    });
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    quad.forEach((p, i) => {
      const q = toLoupe(p);
      if (i === 0) {
        ctx.moveTo(q.x, q.y);
      } else {
        ctx.lineTo(q.x, q.y);
      }
    });
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = '#f43f5e';
    ctx.beginPath();
    ctx.moveTo(LOUPE_SIZE / 2, LOUPE_SIZE / 2 - 12);
    ctx.lineTo(LOUPE_SIZE / 2, LOUPE_SIZE / 2 + 12);
    ctx.moveTo(LOUPE_SIZE / 2 - 12, LOUPE_SIZE / 2);
    ctx.lineTo(LOUPE_SIZE / 2 + 12, LOUPE_SIZE / 2);
    ctx.stroke();
  });

  const toImage = (e: React.PointerEvent): Point => {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * source.width,
      y: ((e.clientY - rect.top) / rect.height) * source.height,
    };
  };

  const startDrag = (target: DragTarget) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    svgRef.current!.setPointerCapture(e.pointerId);
    setDrag({ target, last: toImage(e) });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) {
      return;
    }
    const p = toImage(e);
    const dx = p.x - drag.last.x;
    const dy = p.y - drag.last.y;
    const move = (pt: Point) => ({ x: clamp(pt.x + dx, 0, source.width), y: clamp(pt.y + dy, 0, source.height) });
    setQuad((q) => {
      const next = [...q] as Quad;
      if (drag.target < 4) {
        next[drag.target] = move(q[drag.target]);
      } else if (drag.target < WHOLE) {
        const i = drag.target - 4;
        next[i] = move(q[i]);
        next[(i + 1) % 4] = move(q[(i + 1) % 4]);
      } else {
        return q.map(move) as Quad;
      }
      return next;
    });
    setDrag({ target: drag.target, last: p });
  };

  const endDrag = () => setDrag(null);

  const autoDetect = async () => {
    setDetecting(true);
    setNote(null);
    try {
      const found = await detectCards(source.canvas, aspect, 1);
      if (found.length > 0) {
        setQuad(found[0]);
      } else {
        setNote('No card edges found — drag the corners manually.');
      }
    } catch (err) {
      console.error(err);
      setNote('Auto-detect is unavailable right now — drag the corners manually.');
    } finally {
      setDetecting(false);
    }
  };

  const handleR = 14 * unit;
  const loupeOnRight = focus ? focus.x < source.width / 2 : false;
  const shade = `M0 0H${source.width}V${source.height}H0Z M${quad.map((p) => `${p.x} ${p.y}`).join(' L')}Z`;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal crop-modal">
        <header className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="Close">✕</button>
        </header>

        <p className="hint">Drag the corners onto the card's corners (or drag an edge / the middle). Perspective is corrected automatically.</p>

        <div className="crop-stage">
          <div className="crop-frame">
            <img src={source.url} alt="" draggable={false} />
            <svg
              ref={svgRef}
              viewBox={`0 0 ${source.width} ${source.height}`}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <path d={shade} fillRule="evenodd" className="crop-shade" />
              <polygon
                points={quad.map((p) => `${p.x},${p.y}`).join(' ')}
                className="crop-quad"
                onPointerDown={startDrag(WHOLE)}
              />
              {quad.map((p, i) => {
                const m = midpoint(p, quad[(i + 1) % 4]);
                return (
                  <circle key={`e${i}`} cx={m.x} cy={m.y} r={handleR * 0.7} className="crop-handle edge" onPointerDown={startDrag(4 + i)} />
                );
              })}
              {quad.map((p, i) => (
                <g key={`c${i}`}>
                  <circle cx={p.x} cy={p.y} r={handleR * 2.2} className="crop-hit" onPointerDown={startDrag(i)} />
                  <circle cx={p.x} cy={p.y} r={handleR} className="crop-handle" pointerEvents="none" />
                </g>
              ))}
            </svg>
            {focus && (
              <canvas
                ref={loupeRef}
                width={LOUPE_SIZE}
                height={LOUPE_SIZE}
                className={`loupe ${loupeOnRight ? 'right' : 'left'}`}
              />
            )}
          </div>
        </div>

        <div className="crop-toolbar">
          <button type="button" onClick={autoDetect} disabled={detecting}>{detecting ? 'Detecting…' : '✨ Auto-detect'}</button>
          <button type="button" onClick={() => setQuad(fullImageQuad(source.width, source.height))}>Whole image</button>
          <button type="button" onClick={() => setQuad(defaultQuad(source.width, source.height, aspect))}>Reset</button>
          <button type="button" onClick={() => setQuad((q) => rotateQuad(q, 'ccw'))} aria-label="Rotate left">⟲ Rotate</button>
          <button type="button" onClick={() => setQuad((q) => rotateQuad(q, 'cw'))} aria-label="Rotate right">⟳ Rotate</button>
        </div>
        {note && <p className="note">{note}</p>}

        <div className="crop-result">
          <span className="muted">Result</span>
          {previewUrl && <img src={previewUrl} alt="Cropped result preview" style={{ aspectRatio: aspect }} />}
        </div>

        <footer className="modal-footer">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" onClick={() => onApply(quad)}>Use this crop</button>
        </footer>
      </div>
    </div>
  );
}
