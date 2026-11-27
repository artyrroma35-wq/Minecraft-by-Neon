import { useEffect, useRef, useState } from 'react';
import { DimensionId } from '../game/world';
import { WORLD_LANDMARKS, WorldWaypoint } from '../game/expansions';
import { tDimension } from '../game/i18n';

interface WorldMapModalProps {
  dimension: DimensionId;
  playerX: number;
  playerY: number;
  playerZ: number;
  headingDeg: number;
  waypoints: WorldWaypoint[];
  remotePlayers: Array<{ id: string; name: string; color: string; dimension: DimensionId; x: number; z: number }>;
  sampleMap: (radius: number) => { size: number; centerX: number; centerZ: number; colors: string[] };
  onAddWaypoint: (name: string, color?: string) => void;
  onRemoveWaypoint: (id: string) => void;
  onTeleport: (x: number, y: number, z: number) => void;
  geoPlaceName?: string | null;
  onOpenGoogleMaps?: () => void;
  onClose: () => void;
}

const WAYPOINT_COLORS = ['#38bdf8', '#4ade80', '#facc15', '#f472b6', '#f97316', '#c084fc'];

export function WorldMapModal({
  dimension,
  playerX,
  playerY,
  playerZ,
  headingDeg,
  waypoints,
  remotePlayers,
  sampleMap,
  onAddWaypoint,
  onRemoveWaypoint,
  onTeleport,
  geoPlaceName,
  onOpenGoogleMaps,
  onClose,
}: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [wpName, setWpName] = useState('');
  const [wpColor, setWpColor] = useState(WAYPOINT_COLORS[0]);
  const radius = 64;

  const dimLandmarks =
    geoPlaceName && dimension === 'overworld'
      ? []
      : WORLD_LANDMARKS.filter((l) => l.dimension === dimension);
  const dimWaypoints = waypoints.filter((w) => w.dimension === dimension);
  const dimPlayers = remotePlayers.filter((p) => p.dimension === dimension);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sample = sampleMap(radius);
    const W = canvas.width;
    const H = canvas.height;
    const cellW = W / sample.size;
    const cellH = H / sample.size;

    let idx = 0;
    for (let gz = 0; gz < sample.size; gz++) {
      for (let gx = 0; gx < sample.size; gx++) {
        ctx.fillStyle = sample.colors[idx++] ?? '#1e293b';
        ctx.fillRect(Math.floor(gx * cellW), Math.floor(gz * cellH), Math.ceil(cellW + 0.5), Math.ceil(cellH + 0.5));
      }
    }

    // Subtle chunk grid overlay
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const p = Math.round((W / 8) * i);
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, H);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(W, p);
      ctx.stroke();
    }

    const toCanvas = (wx: number, wz: number) => ({
      cx: ((wx - (sample.centerX - radius)) / (radius * 2)) * W,
      cy: ((wz - (sample.centerZ - radius)) / (radius * 2)) * H,
    });

    const drawMapLabel = (text: string, cx: number, cy: number, fill: string) => {
      ctx.font = 'bold 11px monospace';
      const w = ctx.measureText(text).width;
      let lx = cx + 8;
      if (lx + w > W - 8) {
        lx = Math.max(8, cx - 8 - w);
      }
      const ly = Math.max(16, Math.min(H - 8, cy + 4));
      ctx.fillStyle = fill;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.strokeText(text, lx, ly);
      ctx.fillText(text, lx, ly);
    };

    // Draw world landmarks
    for (const lm of dimLandmarks) {
      const { cx, cy } = toCanvas(lm.x, lm.z);
      if (cx < -10 || cx > W + 10 || cy < -10 || cy > H + 10) continue;
      ctx.fillStyle = lm.color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.rect(cx - 5, cy - 5, 10, 10);
      ctx.fill();
      ctx.stroke();
      drawMapLabel(lm.name, cx, cy, '#ffffff');
    }

    // Draw user waypoints
    for (const wp of dimWaypoints) {
      const { cx, cy } = toCanvas(wp.x, wp.z);
      if (cx < -10 || cx > W + 10 || cy < -10 || cy > H + 10) continue;
      ctx.fillStyle = wp.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawMapLabel(wp.name, cx, cy, '#fef08a');
    }

    // Draw remote multiplayer allies
    for (const rp of dimPlayers) {
      const { cx, cy } = toCanvas(rp.x, rp.z);
      ctx.fillStyle = rp.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawMapLabel(rp.name, cx, cy, '#ffffff');
    }

    // Draw local player directional arrow at center
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate((headingDeg * Math.PI) / 180);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [dimension, playerX, playerZ, headingDeg, dimLandmarks, dimWaypoints, dimPlayers, sampleMap]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-panel-dark w-full max-w-[920px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white" data-testid="worldmap-modal">
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Карта мира — {geoPlaceName && dimension === 'overworld' ? geoPlaceName : tDimension(dimension)}
            </h2>
            <p className="text-xs text-[#cbd5e1] font-mono-num">
              Ваши координаты: X {playerX} · Y {playerY} · Z {playerZ} (нажмите M или Esc чтобы закрыть)
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenGoogleMaps && (
              <button
                type="button"
                data-testid="worldmap-open-gmaps-btn"
                onClick={onOpenGoogleMaps}
                className="mc-btn px-2.5 py-1.5 font-pixel text-xs cursor-pointer"
              >
                Google Карты
              </button>
            )}
            <button type="button" onClick={onClose} className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer">
              Закрыть
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-4">
          {/* Interactive Map Canvas */}
          <div className="relative bg-[#0f172a] border-2 border-black/80 p-1">
            <canvas
              ref={canvasRef}
              width={540}
              height={460}
              className="w-full h-auto block pixelated"
            />
            <div className="absolute top-2.5 left-3 bg-black/70 px-2 py-0.5 text-[11px] font-pixel text-white">
              С (N)
            </div>
            <div className="absolute bottom-2.5 right-3 bg-black/70 px-2 py-0.5 text-[11px] text-[#cbd5e1]">
              Радиус обзора: ±{radius} блоков
            </div>
          </div>

          {/* Right sidebar: Landmarks + Waypoints */}
          <div className="flex flex-col gap-3">
            {/* Add Waypoint form */}
            <div className="bg-[#23262e] border-2 border-black/65 p-3">
              <div className="font-pixel text-xs text-[#facc15] mb-2">Новая метка (Waypoint)</div>
              <input
                type="text"
                value={wpName}
                onChange={(e) => setWpName(e.target.value)}
                placeholder="Название (напр. База)"
                className="w-full bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white mb-2 outline-none focus:border-[#4ade80]"
              />
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex gap-1.5">
                  {WAYPOINT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setWpColor(c)}
                      className={`w-5 h-5 border ${wpColor === c ? 'border-white scale-110' : 'border-black/60'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onAddWaypoint(wpName || `Метка ${waypoints.length + 1}`, wpColor);
                    setWpName('');
                  }}
                  className="mc-btn mc-btn-primary px-2.5 py-1 font-pixel text-[11px]"
                >
                  + Сохранить
                </button>
              </div>
            </div>

            {/* User Waypoints List */}
            <div className="bg-[#23262e] border-2 border-black/65 p-3">
              <div className="font-pixel text-xs text-[#38bdf8] mb-2">
                Мои метки ({dimWaypoints.length})
              </div>
              {dimWaypoints.length === 0 ? (
                <p className="text-[11px] text-[#94a3b8]">Нет сохранённых меток в этом измерении.</p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                  {dimWaypoints.map((wp) => (
                    <div
                      key={wp.id}
                      className="flex items-center justify-between gap-1 bg-black/35 px-2 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: wp.color }} />
                        <span className="truncate text-white">{wp.name}</span>
                        <span className="text-[10px] text-[#94a3b8] font-mono-num">
                          ({wp.x},{wp.z})
                        </span>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onTeleport(wp.x, wp.y, wp.z);
                            onClose();
                          }}
                          className="bg-[#166534] hover:bg-[#15803d] px-1.5 py-0.5 text-[10px] text-white"
                          title="Телепорт"
                        >
                          ТП
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveWaypoint(wp.id)}
                          className="bg-[#7f1d1d] hover:bg-[#991b1b] px-1.5 py-0.5 text-[10px] text-white"
                          title="Удалить"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* World Structures & Landmarks */}
            <div className="bg-[#23262e] border-2 border-black/65 p-3">
              <div className="font-pixel text-xs text-[#4ade80] mb-2">
                Структуры мира ({dimLandmarks.length})
              </div>
              <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                {dimLandmarks.map((lm) => (
                  <div
                    key={lm.id}
                    className="flex items-center justify-between gap-2 bg-black/35 px-2 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: lm.color }} />
                      <div className="min-w-0">
                        <div className="truncate text-[#f1f5f9]">{lm.name}</div>
                        <div className="text-[10px] text-[#94a3b8] font-mono-num">
                          X {lm.x} · Y {lm.y} · Z {lm.z}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onTeleport(lm.x, lm.y, lm.z);
                        onClose();
                      }}
                      className="mc-btn px-2 py-0.5 text-[10px] shrink-0"
                    >
                      ТП
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
