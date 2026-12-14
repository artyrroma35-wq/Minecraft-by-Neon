import { useEffect, useRef, useState } from 'react';
import { DimensionId } from '../game/world';
import { WORLD_LANDMARKS, WorldWaypoint } from '../game/expansions';
import { tDimension } from '../game/i18n';
import { mapCanvasToWorldCoords, type TrackedWaypointTarget } from '../game/waypointNav';

interface WorldMapModalProps {
  dimension: DimensionId;
  playerX: number;
  playerY: number;
  playerZ: number;
  headingDeg: number;
  waypoints: WorldWaypoint[];
  trackedWaypointId: string | null;
  remotePlayers: Array<{ id: string; name: string; color: string; dimension: DimensionId; x: number; z: number }>;
  sampleMap: (radius: number) => { size: number; centerX: number; centerZ: number; colors: string[] };
  onAddWaypoint: (name: string, color?: string) => void;
  onAddWaypointAt: (name: string, x: number, z: number, color?: string) => void;
  onRemoveWaypoint: (id: string) => void;
  onTrackWaypoint: (target: TrackedWaypointTarget | null) => void;
  onTeleport: (x: number, y: number, z: number) => void;
  geoPlaceName?: string | null;
  onOpenGoogleMaps?: () => void;
  onClose: () => void;
}

const WAYPOINT_COLORS = ['#5c94b8', '#5a9649', '#e6c24a', '#c96f8b', '#d97a38', '#9673b8'];

export function WorldMapModal({
  dimension,
  playerX,
  playerY,
  playerZ,
  headingDeg,
  waypoints,
  trackedWaypointId,
  remotePlayers,
  sampleMap,
  onAddWaypoint,
  onAddWaypointAt,
  onRemoveWaypoint,
  onTrackWaypoint,
  onTeleport,
  geoPlaceName,
  onOpenGoogleMaps,
  onClose,
}: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCenterRef = useRef<{ x: number; z: number }>({ x: playerX, z: playerZ });
  const [wpName, setWpName] = useState('');
  const [wpColor, setWpColor] = useState(WAYPOINT_COLORS[0]);
  const [hoverCoords, setHoverCoords] = useState<{ x: number; z: number } | null>(null);
  const [pickedCoords, setPickedCoords] = useState<{ x: number; z: number } | null>(null);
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
    sampleCenterRef.current = { x: sample.centerX, z: sample.centerZ };
    const W = canvas.width;
    const H = canvas.height;
    const cellW = W / sample.size;
    const cellH = H / sample.size;

    let idx = 0;
    for (let gz = 0; gz < sample.size; gz++) {
      for (let gx = 0; gx < sample.size; gx++) {
        ctx.fillStyle = sample.colors[idx++] ?? '#242424';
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
      if (trackedWaypointId === lm.id) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = lm.color;
      ctx.strokeStyle = '#121212';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.rect(cx - 5, cy - 5, 10, 10);
      ctx.fill();
      ctx.stroke();
      drawMapLabel(lm.name, cx, cy, trackedWaypointId === lm.id ? '#ffdf6b' : '#ffffff');
    }

    // Draw user waypoints
    for (const wp of dimWaypoints) {
      const { cx, cy } = toCanvas(wp.x, wp.z);
      if (cx < -10 || cx > W + 10 || cy < -10 || cy > H + 10) continue;
      if (trackedWaypointId === wp.id) {
        ctx.strokeStyle = '#e6c24a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = wp.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawMapLabel(wp.name, cx, cy, '#ffdf6b');
    }

    // Draw picked map coordinate pin if active
    if (pickedCoords) {
      const { cx, cy } = toCanvas(pickedCoords.x, pickedCoords.z);
      ctx.strokeStyle = '#ffdf6b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx + 8, cy);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.stroke();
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
    ctx.strokeStyle = '#121212';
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
  }, [dimension, playerX, playerZ, headingDeg, dimLandmarks, dimWaypoints, dimPlayers, trackedWaypointId, pickedCoords, sampleMap]);

  const readEventWorldCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = (e.clientX - rect.left) / rect.width;
    const normY = (e.clientY - rect.top) / rect.height;
    return mapCanvasToWorldCoords(
      normX,
      normY,
      sampleCenterRef.current.x,
      sampleCenterRef.current.z,
      radius,
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-panel-dark w-full max-w-[940px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white" data-testid="worldmap-modal">
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Карта мира — {geoPlaceName && dimension === 'overworld' ? geoPlaceName : tDimension(dimension)}
            </h2>
            <p className="text-xs text-[#cbd5e1] font-mono-num">
              Ваши координаты: X {playerX} · Y {playerY} · Z {playerZ} · Нажмите на карту, чтобы выбрать точку
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenGoogleMaps && (
              <button
                type="button"
                data-testid="worldmap-open-gmaps-btn"
                onClick={onOpenGoogleMaps}
                className="mc-btn px-2.5 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
              >
                Google Карты
              </button>
            )}
            <button type="button" onClick={onClose} className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap">
              Закрыть
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
          {/* Interactive Map Canvas */}
          <div className="flex flex-col gap-2">
            <div className="relative bg-[#161616] border-2 border-[#0e0e0e] p-1">
              <canvas
                ref={canvasRef}
                width={540}
                height={460}
                onMouseMove={(e) => {
                  const pt = readEventWorldCoords(e);
                  if (pt) setHoverCoords(pt);
                }}
                onMouseLeave={() => setHoverCoords(null)}
                onClick={(e) => {
                  const pt = readEventWorldCoords(e);
                  if (pt) setPickedCoords(pt);
                }}
                className="w-full h-auto block pixelated cursor-crosshair"
                data-testid="worldmap-canvas"
              />
              <div className="absolute top-2.5 left-3 bg-black/75 px-2 py-0.5 text-[11px] font-pixel text-white pointer-events-none">
                С (N)
              </div>
              {hoverCoords && (
                <div className="absolute bottom-2.5 left-3 bg-black/75 px-2 py-0.5 text-[11px] font-mono-num text-[#ffdf6b] pointer-events-none">
                  Курсор: X {hoverCoords.x} · Z {hoverCoords.z}
                </div>
              )}
              <div className="absolute bottom-2.5 right-3 bg-black/75 px-2 py-0.5 text-[11px] text-[#d4d4d4] pointer-events-none">
                Радиус: ±{radius} блоков
              </div>
            </div>

            {pickedCoords && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 bg-[#1c1c1c] border border-[#4a4a4a] px-3 py-2 text-xs"
                data-testid="worldmap-picked-bar"
              >
                <span className="font-mono-num text-[#f0f0f0]">
                  Выбрана точка: <strong>X {pickedCoords.x} · Z {pickedCoords.z}</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="worldmap-pin-picked-btn"
                    onClick={() => {
                      onAddWaypointAt(
                        wpName.trim() || `Точка (${pickedCoords.x}, ${pickedCoords.z})`,
                        pickedCoords.x,
                        pickedCoords.z,
                        wpColor,
                      );
                      setWpName('');
                      setPickedCoords(null);
                    }}
                    className="mc-btn mc-btn-primary px-2.5 py-1 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    + Метка здесь
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickedCoords(null)}
                    className="mc-btn px-2 py-1 font-pixel text-[10px] cursor-pointer"
                  >
                    Сброс
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right sidebar: Landmarks + Waypoints */}
          <div className="flex flex-col gap-3">
            {/* Add Waypoint form */}
            <div className="bg-[#1c1c1c] border-2 border-[#0e0e0e] p-3">
              <div className="font-pixel text-xs text-[#ffdf6b] mb-2">Новая метка (Waypoint)</div>
              <input
                type="text"
                value={wpName}
                onChange={(e) => setWpName(e.target.value)}
                placeholder="Название (напр. База)"
                className="w-full bg-[#121212] border border-[#4a4a4a] px-2.5 py-1.5 text-xs text-white mb-2 outline-none focus:border-[#c6c6c6]"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {WAYPOINT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setWpColor(c)}
                      aria-label={`Цвет метки ${c}`}
                      className={`w-5 h-5 border cursor-pointer ${wpColor === c ? 'border-white scale-110' : 'border-black/60'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (pickedCoords) {
                      onAddWaypointAt(
                        wpName.trim() || `Точка (${pickedCoords.x}, ${pickedCoords.z})`,
                        pickedCoords.x,
                        pickedCoords.z,
                        wpColor,
                      );
                      setPickedCoords(null);
                    } else {
                      onAddWaypoint(wpName || `Метка ${waypoints.length + 1}`, wpColor);
                    }
                    setWpName('');
                  }}
                  className="mc-btn mc-btn-primary px-2.5 py-1 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                >
                  + Сохранить
                </button>
              </div>
            </div>

            {/* User Waypoints List */}
            <div className="bg-[#1c1c1c] border-2 border-[#0e0e0e] p-3">
              <div className="font-pixel text-xs text-[#e6e6e6] mb-2">
                Мои метки ({dimWaypoints.length})
              </div>
              {dimWaypoints.length === 0 ? (
                <p className="text-[11px] text-[#a0a0a0]">Нет сохранённых меток в этом измерении.</p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                  {dimWaypoints.map((wp) => {
                    const isTracked = trackedWaypointId === wp.id;
                    return (
                      <div
                        key={wp.id}
                        className={`flex items-center justify-between gap-1 px-2 py-1.5 text-xs border ${
                          isTracked ? 'bg-[#2a2815] border-[#a88e32]' : 'bg-black/35 border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: wp.color }} />
                          <span className="truncate text-white">{wp.name}</span>
                          <span className="text-[10px] text-[#a0a0a0] font-mono-num">
                            ({wp.x},{wp.z})
                          </span>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onTrackWaypoint(
                                isTracked
                                  ? null
                                  : {
                                      id: wp.id,
                                      name: wp.name,
                                      x: wp.x,
                                      y: wp.y,
                                      z: wp.z,
                                      dimension: wp.dimension,
                                      color: wp.color,
                                    },
                              )
                            }
                            className={`px-1.5 py-0.5 text-[10px] text-white cursor-pointer border border-black/70 ${
                              isTracked ? 'bg-[#8c6b1c] hover:bg-[#a67e22]' : 'bg-[#4a4a4a] hover:bg-[#5c5c5c]'
                            }`}
                            title={isTracked ? 'Остановить навигацию' : 'Вести по компасу'}
                          >
                            {isTracked ? '★' : 'Вести'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onTeleport(wp.x, wp.y, wp.z);
                              onClose();
                            }}
                            className="bg-[#3f6d34] hover:bg-[#4b803e] px-1.5 py-0.5 text-[10px] text-white cursor-pointer border border-black/70"
                            title="Телепорт"
                          >
                            ТП
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isTracked) onTrackWaypoint(null);
                              onRemoveWaypoint(wp.id);
                            }}
                            className="bg-[#7f2424] hover:bg-[#992b2b] px-1.5 py-0.5 text-[10px] text-white cursor-pointer border border-black/70"
                            title="Удалить"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* World Structures & Landmarks */}
            <div className="bg-[#1c1c1c] border-2 border-[#0e0e0e] p-3">
              <div className="font-pixel text-xs text-[#8cc868] mb-2">
                Структуры мира ({dimLandmarks.length})
              </div>
              <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                {dimLandmarks.map((lm) => {
                  const isTracked = trackedWaypointId === lm.id;
                  return (
                    <div
                      key={lm.id}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 text-xs border ${
                        isTracked ? 'bg-[#2a2815] border-[#a88e32]' : 'bg-black/35 border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: lm.color }} />
                        <div className="min-w-0">
                          <div className="truncate text-[#f0f0f0]">{lm.name}</div>
                          <div className="text-[10px] text-[#a0a0a0] font-mono-num">
                            X {lm.x} · Y {lm.y} · Z {lm.z}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`track-landmark-${lm.id}`}
                          onClick={() =>
                            onTrackWaypoint(
                              isTracked
                                ? null
                                : {
                                    id: lm.id,
                                    name: lm.name,
                                    x: lm.x,
                                    y: lm.y,
                                    z: lm.z,
                                    dimension: lm.dimension,
                                    color: lm.color,
                                    isLandmark: true,
                                  },
                            )
                          }
                          className={`px-2 py-0.5 text-[10px] text-white cursor-pointer whitespace-nowrap border border-black/70 ${
                            isTracked ? 'bg-[#8c6b1c] hover:bg-[#a67e22]' : 'bg-[#4a4a4a] hover:bg-[#5c5c5c]'
                          }`}
                          title={isTracked ? 'Остановить навигацию' : 'Вести по компасу'}
                        >
                          {isTracked ? '★ Ведёт' : 'Вести'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onTeleport(lm.x, lm.y, lm.z);
                            onClose();
                          }}
                          className="mc-btn px-2 py-0.5 text-[10px] shrink-0 cursor-pointer"
                        >
                          ТП
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
