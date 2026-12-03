import React, { useEffect, useRef } from 'react';
import { Compass, MapPin, X } from 'lucide-react';
import type { HudSnapshot, VNeonEngine } from '../engine/VNeonEngine';

interface WorldMapModalProps {
  snap: HudSnapshot;
  engineRef: React.RefObject<VNeonEngine | null>;
  onClose: () => void;
}

const MAP_RADIUS = 110;
const MAP_GRID = 110;

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  snap,
  engineRef,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { colors, size } = engine.sampleMapGrid(MAP_RADIUS, MAP_GRID);
    const cell = canvas.width / size;
    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        ctx.fillStyle = colors[gy * size + gx] || '#0f172a';
        ctx.fillRect(gx * cell, gy * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }

    // Draw Spire landmark marker (0, -24)
    const spirePx = ((0 - (snap.x - MAP_RADIUS)) / (MAP_RADIUS * 2)) * canvas.width;
    const spirePy = ((-24 - (snap.z - MAP_RADIUS)) / (MAP_RADIUS * 2)) * canvas.height;
    if (spirePx >= 0 && spirePx <= canvas.width && spirePy >= 0 && spirePy <= canvas.height) {
      ctx.fillStyle = '#c084fc';
      ctx.strokeStyle = '#080d16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(spirePx, spirePy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Center player arrow
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((snap.yawDeg * Math.PI) / 180);
    ctx.fillStyle = '#22d3ee';
    ctx.strokeStyle = '#080d16';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 7);
    ctx.lineTo(-6.5, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [engineRef, snap.x, snap.z, snap.yawDeg]);

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const targetX = Math.round(snap.x - MAP_RADIUS + nx * MAP_RADIUS * 2);
    const targetZ = Math.round(snap.z - MAP_RADIUS + ny * MAP_RADIUS * 2);
    engineRef.current?.teleportToSurface(targetX, targetZ);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="obsidian-panel-solid flex w-full max-w-[600px] flex-col rounded-sm">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Compass className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-base font-bold tracking-wider text-white uppercase">
              Карта Мира · {snap.archetypeLabelRu}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bevel-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-slate-300"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 p-5">
          <div className="relative overflow-hidden rounded-xs border border-slate-700">
            <canvas
              ref={canvasRef}
              width={440}
              height={440}
              onClick={handleMapClick}
              className="block h-[380px] w-[380px] cursor-crosshair sm:h-[440px] sm:w-[440px]"
            />
            <span className="font-mono-num absolute top-2 left-1/2 -translate-x-1/2 bg-slate-950/85 px-2 py-0.5 text-xs font-bold text-cyan-300">
              СЕВЕР (Шпиль Эфира)
            </span>
          </div>

          <div className="flex w-full items-center justify-between text-xs text-slate-300">
            <span className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-cyan-400" />
              Нажмите на любую точку карты для быстрого телепорта
            </span>
            <span className="font-mono-num text-cyan-200">
              X:{snap.x} Y:{snap.y} Z:{snap.z}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
