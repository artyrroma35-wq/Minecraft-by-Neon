import { memo, useEffect, useRef } from 'react';
import { MinimapData } from '../engine/MinecraftEngine';

interface MinimapProps {
  getMinimapData: () => MinimapData | null;
}

const CANVAS_PX = 84; // 21 cells * 4px

export const Minimap = memo(function Minimap({ getMinimapData }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    // Persistent offscreen 21x21 terrain layer updated in 1 Uint32 ImageData copy ONLY when terrainVersion changes!
    const terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = 21;
    terrainCanvas.height = 21;
    const terrainCtx = terrainCanvas.getContext('2d');
    const terrainImg = terrainCtx ? terrainCtx.createImageData(21, 21) : null;
    const terrainU32 = terrainImg ? new Uint32Array(terrainImg.data.buffer) : null;
    let lastTerrainVersion = -1;

    const draw = () => {
      if (document.hidden) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const data = getMinimapData();
      if (!data) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (terrainCtx && terrainImg && terrainU32 && data.abgrPixels && data.abgrPixels.length === 441) {
        if (data.terrainVersion !== lastTerrainVersion) {
          lastTerrainVersion = data.terrainVersion;
          terrainU32.set(data.abgrPixels);
          terrainCtx.putImageData(terrainImg, 0, 0);
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(terrainCanvas, 0, 0, CANVAS_PX, CANVAS_PX);
      } else {
        const cell = CANVAS_PX / data.gridSize;
        for (let gz = 0; gz < data.gridSize; gz++) {
          for (let gx = 0; gx < data.gridSize; gx++) {
            ctx.fillStyle = data.colors[gz * data.gridSize + gx] || '#1d2733';
            ctx.fillRect(gx * cell, gz * cell, Math.ceil(cell), Math.ceil(cell));
          }
        }
      }

      // Subtle inner vignette border for readability
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, CANVAS_PX - 2, CANVAS_PX - 2);

      // Draw nearby mobs
      const halfPx = CANVAS_PX / 2;
      for (let i = 0; i < data.mobs.length; i++) {
        const m = data.mobs[i];
        const mx = Math.round(halfPx + m.dx * (halfPx - 5));
        const my = Math.round(halfPx + m.dz * (halfPx - 5));
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(mx - 2, my - 2, 5, 5);
        ctx.fillStyle = m.hostile ? '#ef4444' : '#86efac';
        ctx.fillRect(mx - 1, my - 1, 3, 3);
      }

      // Draw online multiplayer friends as bright colored diamonds with white border
      if (data.players && data.players.length > 0) {
        for (let i = 0; i < data.players.length; i++) {
          const p = data.players[i];
          const clampedX = Math.max(-1, Math.min(1, p.dx));
          const clampedZ = Math.max(-1, Math.min(1, p.dz));
          const px = Math.round(halfPx + clampedX * (halfPx - 5));
          const py = Math.round(halfPx + clampedZ * (halfPx - 5));
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-3.5, -3.5, 7, 7);
          ctx.fillStyle = p.color || '#38bdf8';
          ctx.fillRect(-2.2, -2.2, 4.4, 4.4);
          ctx.restore();
        }
      }

      // Draw rotating player directional arrow (North = up, East = right)
      const fx = -Math.sin(data.yaw);
      const fz = -Math.cos(data.yaw);
      const angle = Math.atan2(fz, fx);

      ctx.save();
      ctx.translate(halfPx, halfPx);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(6.5, 0);
      ctx.lineTo(-4.5, -4);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-4.5, 4);
      ctx.closePath();
      ctx.fillStyle = '#fef08a';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = '#111827';
      ctx.stroke();
      ctx.restore();
    };

    draw();
    const id = window.setInterval(draw, 220);
    return () => window.clearInterval(id);
  }, [getMinimapData]);

  return (
    <div
      className="fixed bottom-3 left-3 z-10 pointer-events-none select-none"
      style={{ contain: 'layout style paint' }}
      data-testid="hud-minimap"
      aria-label="Миникарта местности"
    >
      <div
        className="relative p-1"
        style={{
          backgroundColor: 'rgba(20, 22, 28, 0.88)',
          border: '2px solid #121215',
          boxShadow: 'inset 1px 1px 0 rgba(255,255,255,0.18), 0 4px 12px rgba(0,0,0,0.45)',
        }}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_PX}
          height={CANVAS_PX}
          className="block"
          style={{ width: CANVAS_PX, height: CANVAS_PX, imageRendering: 'pixelated' }}
        />
        <span
          className="absolute top-0.5 left-1/2 -translate-x-1/2 px-1 font-pixel text-[9px] leading-tight text-[#ffe48a] mc-text-shadow"
          style={{ backgroundColor: 'rgba(18, 22, 28, 0.72)' }}
          aria-hidden="true"
        >
          С
        </span>
      </div>
    </div>
  );
});
