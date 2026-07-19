import { useEffect, useRef, useState } from 'react';

/**
 * A draw-to-sign canvas. Captures pointer/touch strokes on a transparent canvas
 * and emits a trimmed transparent PNG data URL (so the ink overlays cleanly on
 * the certificate). Supports Undo (drop last stroke) and Clear.
 */

type Point = { x: number; y: number };

export function SignaturePad({
  value,
  onChange,
  width = 380,
  height = 130,
  inkColor = '#12203a',
}: {
  value?: string;
  onChange: (dataUrl: string | undefined) => void;
  width?: number;
  height?: number;
  inkColor?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Point[][]>([]);
  const drawingRef = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  const redraw = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    for (const stroke of strokesRef.current) {
      if (stroke.length < 2) {
        if (stroke.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke[0].x, stroke[0].y, 1.2, 0, Math.PI * 2);
          ctx.fillStyle = inkColor;
          ctx.fill();
        }
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length - 1; i += 1) {
        const mid = { x: (stroke[i].x + stroke[i + 1].x) / 2, y: (stroke[i].y + stroke[i + 1].y) / 2 };
        ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, mid.x, mid.y);
      }
      ctx.lineTo(stroke[stroke.length - 1].x, stroke[stroke.length - 1].y);
      ctx.stroke();
    }
  };

  // Size the backing store for crisp lines; clear when the value is reset externally.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, dpr]);

  useEffect(() => {
    if (!value) {
      strokesRef.current = [];
      setHasInk(false);
      redraw();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const pos = (e: React.PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const emit = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    if (strokesRef.current.length === 0) {
      setHasInk(false);
      onChange(undefined);
      return;
    }
    // Find the ink bounding box in device pixels.
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let minX = canvas.width;
    let minY = canvas.height;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if (img[(y * canvas.width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) {
      setHasInk(false);
      onChange(undefined);
      return;
    }
    const pad = Math.round(6 * dpr);
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(canvas.width, maxX + pad) - sx;
    const sh = Math.min(canvas.height, maxY + pad) - sy;
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d')!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    setHasInk(true);
    onChange(out.toDataURL('image/png'));
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    strokesRef.current.push([pos(e)]);
    redraw();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawingRef.current) return;
    strokesRef.current[strokesRef.current.length - 1].push(pos(e));
    redraw();
  };
  const onUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    emit();
  };

  const clear = () => {
    strokesRef.current = [];
    redraw();
    setHasInk(false);
    onChange(undefined);
  };
  const undo = () => {
    strokesRef.current.pop();
    redraw();
    emit();
  };

  return (
    <div className="cert-sigpad">
      <canvas
        ref={canvasRef}
        className="cert-sigpad-canvas"
        style={{ width, height, touchAction: 'none' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
      />
      <div className="cert-sigpad-baseline" aria-hidden />
      <div className="cert-sigpad-actions">
        <span className="cert-sigpad-hint">{hasInk ? 'Signature captured' : 'Sign above'}</span>
        <button type="button" className="cert-btn-ghost" onClick={undo} disabled={!hasInk}>
          Undo
        </button>
        <button type="button" className="cert-btn-ghost" onClick={clear} disabled={!hasInk}>
          Clear
        </button>
      </div>
    </div>
  );
}
