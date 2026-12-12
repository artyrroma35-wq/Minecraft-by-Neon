import { memo, useEffect, useRef, useState } from 'react';
import { BEACON_EFFECTS } from '../game/beacon';
import { inspectTargetBlock } from '../game/blockInspector';
import { BlockId } from '../game/blocks';
import { HOTBAR_SIZE } from '../game/crafting';
import { getEfficiencySpeedMultiplier } from '../game/enchanting';
import { computeLowHealthUrgency } from '../game/gameplayPolish';
import { formatCoordinates } from '../game/hudPrefs';
import { tBeaconEffect, tBiome, tDimension, tEffect, tItemName, tTime } from '../game/i18n';
import { formatComboLabelRu } from '../game/neoCombat';
import { HudSnapshot, MinimapData } from '../engine/MinecraftEngine';
import { formatLatLngRu } from '../services/googleMapsHelpers';
import { getStatusEffectAccent } from '../game/statusEffects';
import { computeWaypointNavigation, type TrackedWaypointTarget } from '../game/waypointNav';
import { CompassHud } from './CompassHud';
import { ItemIcon } from './ItemIcon';
import { Minimap } from './Minimap';

const STAT_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const HOTBAR_INDICES = Array.from({ length: HOTBAR_SIZE }, (_, i) => i);

interface GameHudProps {
  hud: HudSnapshot;
  touchControlsEnabled: boolean;
  minimapVisible: boolean;
  coordsVisible: boolean;
  blockInspectorVisible: boolean;
  trackedWaypoint?: TrackedWaypointTarget | null;
  onClearTrackedWaypoint?: () => void;
  getMinimapData: () => MinimapData | null;
  onToggleTouchControls: () => void;
  onToggleCameraView: () => void;
  onSelectSlot: (idx: number) => void;
  onSwapOffhand: () => void;
  onOpenInventory: () => void;
  onOpenWorldMap: () => void;
  onOpenMultiplayer: () => void;
  onOpenGoogleDrive: () => void;
  onOpenIntegrations: () => void;
  onOpenGoogleMaps?: () => void;
  onOpenGeoExplorer?: () => void;
  onStartGeoDemo?: () => void;
  onOpenChat: () => void;
  onToggleMute: () => void;
  onPause: () => void;
}

function getRuSlotName(slot: { id: BlockId; customName?: string } | null | undefined): string {
  if (!slot) return '';
  if (slot.customName && slot.customName.trim().length > 0) return slot.customName.trim();
  return tItemName(slot.id);
}

const HeartIcon = memo(function HeartIcon({ state }: { state: 'full' | 'half' | 'empty' }) {
  return (
    <svg viewBox="0 0 11 10" className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" aria-hidden="true">
      <path
        d="M2 0h2v1h1v1h1V1h1V0h2v1h1v1h1v3h-1v1H9v1H8v1H7v1H6v1H5V9H4V8H3V7H2V6H1V5H0V2h1V1h1V0z"
        fill="#1b1414"
      />
      <path
        d="M2 1h2v1h1v1h1V2h1V1h2v1h1v3H9v1H8v1H7v1H6v1H5V8H4V7H3V6H2V5H1V2h1V1z"
        fill="#3e2626"
      />
      {state === 'full' && (
        <>
          <path
            d="M2 1h2v1h1v1h1V2h1V1h2v1h1v3H9v1H8v1H7v1H6v1H5V8H4V7H3V6H2V5H1V2h1V1z"
            fill="#dc2626"
          />
          <rect x="2" y="2" width="1" height="1" fill="#ff9e9e" />
        </>
      )}
      {state === 'half' && (
        <>
          <path d="M2 1h2v1h1v7H5V8H4V7H3V6H2V5H1V2h1V1z" fill="#dc2626" />
          <rect x="2" y="2" width="1" height="1" fill="#ff9e9e" />
        </>
      )}
    </svg>
  );
});

const HungerIcon = memo(function HungerIcon({ state }: { state: 'full' | 'half' | 'empty' }) {
  return (
    <svg viewBox="0 0 10 10" className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" aria-hidden="true">
      <path
        d="M5 0h3v1h1v1h1v3H9v1H7v1H6v1H4v1H2v1H1V9H0V7h1V6h1V5h1V4h1V2h1V0z"
        fill="#1c1510"
      />
      <path d="M5 1h3v1h1v3H8v1H6v1H4V5h1V3h1V2H5V1z" fill="#3a2d24" />
      {state !== 'empty' && (
        <>
          <path
            d={state === 'full' ? 'M5 1h3v1h1v3H8v1H6v1H4V5h1V3h1V2H5V1z' : 'M5 1h2v4H5V1z'}
            fill="#c67c3b"
          />
          <rect x="6" y="2" width="1" height="1" fill="#f3c68f" />
          <rect x="2" y="7" width="2" height="2" fill="#e6dcc8" />
        </>
      )}
    </svg>
  );
});

const BubbleIcon = memo(function BubbleIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 10 10" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
      <circle
        cx="5"
        cy="5"
        r="4"
        fill={filled ? '#38bdf8' : 'none'}
        stroke="#0c4a6e"
        strokeWidth="1.2"
      />
      {filled && <rect x="3" y="3" width="2" height="1.5" fill="#e0f2fe" />}
    </svg>
  );
});

const ArmorIcon = memo(function ArmorIcon({ state, reinforced }: { state: 'full' | 'half' | 'empty'; reinforced: boolean }) {
  const fillMain = reinforced ? '#38bdf8' : '#cbd5e1';
  const fillHi = reinforced ? '#e0f2fe' : '#ffffff';
  const fillShade = reinforced ? '#0284c7' : '#8a95a5';

  return (
    <svg viewBox="0 0 10 10" className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" aria-hidden="true">
      <path
        d="M1 0h3v1h2V0h3v1h1v4H9v4H8v1H2V9H1V5H0V1h1V0z"
        fill="#141821"
      />
      <path d="M1 1h2v1h4V1h2v3H8v5H2V4H1V1z" fill="#2c3342" />
      {state === 'full' && (
        <>
          <path d="M1 1h2v1h4V1h2v3H8v5H2V4H1V1z" fill={fillMain} />
          <rect x="2" y="2" width="2" height="1" fill={fillHi} />
          <rect x="2" y="3" width="1" height="2" fill={fillHi} />
          <rect x="6" y="4" width="2" height="4" fill={fillShade} />
          <rect x="2" y="8" width="6" height="1" fill={fillShade} />
        </>
      )}
      {state === 'half' && (
        <>
          <path d="M5 2h2V1h2v3H8v5H5V2z" fill={fillMain} />
          <rect x="7" y="2" width="1" height="2" fill={fillHi} />
          <rect x="5" y="7" width="3" height="2" fill={fillShade} />
        </>
      )}
    </svg>
  );
});

export const GameHud = memo(function GameHud({
  hud,
  touchControlsEnabled,
  minimapVisible,
  coordsVisible,
  blockInspectorVisible,
  trackedWaypoint,
  onClearTrackedWaypoint,
  getMinimapData,
  onToggleTouchControls,
  onToggleCameraView,
  onSelectSlot,
  onSwapOffhand,
  onOpenInventory,
  onOpenWorldMap,
  onOpenMultiplayer,
  onOpenGoogleDrive,
  onOpenIntegrations,
  onOpenGoogleMaps,
  onOpenGeoExplorer,
  onStartGeoDemo,
  onOpenChat,
  onToggleMute,
  onPause,
}: GameHudProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (hud.appState !== 'playing' && moreOpen) {
      setMoreOpen(false);
    }
  }, [hud.appState, moreOpen]);

  const isWebGpu = hud.renderBackend === 'WebGPU';
  const activeSlot = hud.inventory[hud.selectedSlot];
  const activeItemName = getRuSlotName(activeSlot);
  const activeCustomRenamed = Boolean(activeSlot?.customName && activeSlot.customName.trim().length > 0);
  const beaconDef = hud.beaconEffect
    ? BEACON_EFFECTS.find((e) => e.id === hud.beaconEffect) ?? null
    : null;
  const rx = Math.round(hud.x) || 0;
  const ry = Math.round(hud.y) || 0;
  const rz = Math.round(hud.z) || 0;
  const lowHealthUrgency = computeLowHealthUrgency(hud.hp, hud.maxHp, hud.mode);
  const targetBlockInfo =
    blockInspectorVisible && hud.appState === 'playing' && hud.targetBlockId !== null
      ? inspectTargetBlock(
          hud.targetBlockId,
          activeSlot?.id ?? null,
          hud.mode === 'creative',
          getEfficiencySpeedMultiplier(activeSlot),
        )
      : null;
  const waypointNav =
    trackedWaypoint &&
    trackedWaypoint.dimension === hud.dimension &&
    hud.appState === 'playing'
      ? computeWaypointNavigation(hud.x, hud.y, hud.z, hud.headingDeg, trackedWaypoint)
      : null;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Spyglass Brass Telescope Vignette Overlay */}
      {hud.spyglassZooming && hud.appState === 'playing' && (
        <div
          className="fixed inset-0 pointer-events-none z-20 flex items-center justify-center"
          style={{
            background:
              'radial-gradient(circle at center, transparent 34%, rgba(56, 38, 18, 0.85) 37.5%, rgba(16, 12, 8, 0.98) 41%, #050507 100%)',
          }}
          data-testid="spyglass-overlay"
        >
          <div
            className="rounded-full pointer-events-none"
            style={{
              width: 'min(74vh, 74vw)',
              height: 'min(74vh, 74vw)',
              border: '6px solid #a17034',
              boxShadow: 'inset 0 0 24px rgba(10, 18, 28, 0.55), 0 0 0 3px #422b10',
            }}
          />
          <span
            className="fixed bottom-24 left-1/2 -translate-x-1/2 px-2.5 py-0.5 font-pixel text-[11px] text-[#fde68a] mc-text-shadow"
            style={{ backgroundColor: 'rgba(18, 22, 28, 0.72)', border: '1px solid rgba(250, 204, 21, 0.45)' }}
          >
            Подзорная труба 4× · Отпустите ПКМ / Z
          </span>
        </div>
      )}

      {/* Underwater blue screen tint */}
      {hud.underwater && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            backgroundColor: hud.conduitActive ? 'rgba(14, 116, 144, 0.22)' : 'rgba(20, 72, 138, 0.36)',
          }}
        />
      )}

      {/* Lava fiery screen glow */}
      {hud.inLava && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            backgroundColor: 'rgba(234, 88, 12, 0.24)',
            boxShadow: 'inset 0 0 120px rgba(255, 92, 14, 0.78)',
          }}
        />
      )}

      {/* Nether / End Portal swirling purple warp overlay */}
      {hud.portalOverlay > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            backgroundColor: `rgba(126, 34, 206, ${Math.min(0.62, hud.portalOverlay * 0.62)})`,
            boxShadow: `inset 0 0 140px rgba(192, 132, 252, ${Math.min(0.9, hud.portalOverlay)})`,
          }}
        />
      )}

      {/* Warden Deep Dark pulsing darkness vignette */}
      {hud.darknessPulse > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at center, rgba(2, 18, 26, ${hud.darknessPulse * 0.22}) 24%, rgba(2, 10, 16, ${Math.min(0.92, hud.darknessPulse * 0.88)}) 100%)`,
          }}
          data-testid="warden-darkness-overlay"
        />
      )}

      {/* Totem of Undying Golden Resurrection Burst Overlay */}
      {hud.totemFlash > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none z-20 flex items-center justify-center"
          style={{
            backgroundColor: `rgba(250, 204, 21, ${Math.min(0.32, hud.totemFlash * 0.28)})`,
            boxShadow: `inset 0 0 160px rgba(74, 222, 128, ${Math.min(0.7, hud.totemFlash * 0.65)})`,
            opacity: Math.min(1, hud.totemFlash),
          }}
          data-testid="totem-resurrect-overlay"
        >
          <div
            className="flex flex-col items-center gap-2"
            style={{
              transform: `scale(${0.75 + (1 - Math.min(1, hud.totemFlash)) * 0.7})`,
            }}
          >
            <ItemIcon id={BlockId.TotemOfUndying} size={96} showCount={false} />
            <span className="font-pixel text-sm sm:text-base text-[#fef08a] mc-text-shadow">
              Тотем бессмертия спас вас!
            </span>
          </div>
        </div>
      )}

      {/* Damage red vignette flash */}
      {hud.damageFlash > 0.01 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 110px rgba(210, 28, 28, ${Math.min(0.85, hud.damageFlash)})`,
          }}
        />
      )}

      {/* Critical Low-HP Survival Heartbeat Vignette (<= 3 hearts) */}
      {lowHealthUrgency > 0.01 && hud.appState === 'playing' && (
        <div
          className="fixed inset-0 pointer-events-none mc-low-hp-pulse"
          style={{
            boxShadow: `inset 0 0 130px rgba(185, 28, 28, ${0.28 + lowHealthUrgency * 0.42})`,
          }}
          data-testid="low-hp-vignette"
        />
      )}

      {/* Top-Center Boss Health Bar (Ender Dragon / Warden / Elder Guardian / Nether Guardian) */}
      {hud.activeBoss && hud.appState === 'playing' && (() => {
        const isDragon = hud.activeBoss.name.includes('Дракон') || hud.activeBoss.name === 'Ender Dragon';
        const isWarden = hud.activeBoss.name.includes('Хранитель (Warden)') || hud.activeBoss.name.includes('Warden');
        const isGuardian = hud.activeBoss.name.includes('Страж') || hud.activeBoss.name.includes('Guardian');
        const titleColor = isDragon
          ? 'text-[#f0abfc]'
          : isWarden
            ? 'text-[#2dd4bf]'
            : isGuardian
              ? 'text-[#7dd3fc]'
              : 'text-[#fda4af]';
        const barBg = isDragon ? 'bg-[#1a0924]' : isWarden ? 'bg-[#06181e]' : isGuardian ? 'bg-[#081b26]' : 'bg-[#1a0d12]';
        const barBorder = isDragon ? '#7e22ce' : isWarden ? '#0d9488' : isGuardian ? '#0284c7' : '#4c1d24';
        const barFill = isDragon
          ? 'bg-gradient-to-r from-[#7e22ce] via-[#c026d3] to-[#f0abfc]'
          : isWarden
            ? 'bg-gradient-to-r from-[#0f766e] via-[#14b8a6] to-[#5eead4]'
            : isGuardian
              ? 'bg-gradient-to-r from-[#0369a1] via-[#0ea5e9] to-[#7dd3fc]'
              : 'bg-gradient-to-r from-[#b91c1c] via-[#ef4444] to-[#f97316]';

        return (
          <div
            className="fixed top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-[260px] sm:w-[360px] pointer-events-none"
            data-testid="boss-health-bar"
          >
            <div className="flex items-center justify-between w-full px-1">
              <span className={`font-pixel text-xs mc-text-shadow tracking-wide ${titleColor}`}>
                {hud.activeBoss.name}
              </span>
              <span className="font-mono-num text-[11px] text-white/90 mc-text-shadow">
                {Math.ceil(hud.activeBoss.hp)} / {hud.activeBoss.maxHp}
              </span>
            </div>
            <div className={`w-full h-3 p-0.5 ${barBg}`} style={{ border: `2px solid ${barBorder}` }}>
              <div
                className={`h-full ${barFill}`}
                style={{ width: `${Math.max(0, Math.min(100, (hud.activeBoss.hp / hud.activeBoss.maxHp) * 100))}%` }}
              />
            </div>
          </div>
        );
      })()}

      {/* Top-Center Pillager Raid Progress Banner */}
      {hud.raid.active && hud.appState === 'playing' && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-[260px] sm:w-[340px] pointer-events-none ${
            hud.activeBoss ? 'top-14' : 'top-3'
          }`}
          data-testid="raid-banner"
        >
          <div className="flex items-center justify-between w-full px-1">
            <span className="font-pixel text-[11px] text-[#fca5a5] mc-text-shadow">
              Рейд разбойников · Волна {hud.raid.wave}/{hud.raid.maxWaves}
            </span>
            <span className="font-mono-num text-[11px] text-[#fef08a] mc-text-shadow">
              Осталось: {hud.raid.remainingInWave}
            </span>
          </div>
          <div className="w-full h-2.5 p-0.5 bg-[#1f0b0e]" style={{ border: '2px solid #991b1b' }}>
            <div
              className="h-full bg-gradient-to-r from-[#991b1b] via-[#dc2626] to-[#f87171]"
              style={{
                width: `${Math.max(5, Math.min(100, (hud.raid.remainingInWave / Math.max(1, hud.raid.totalInWave)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Top-Center Live Target Mob Inspector Bar */}
      {hud.targetMob && !hud.activeBoss && hud.appState === 'playing' && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-[210px] sm:w-[248px] px-2.5 py-1.5 pointer-events-none ${
            hud.raid.active ? 'top-14' : 'top-3'
          }`}
          style={{
            backgroundColor: 'rgba(18, 22, 28, 0.78)',
            border: `2px solid ${
              hud.targetMob.hostile
                ? 'rgba(239, 68, 68, 0.72)'
                : hud.targetMob.tamed
                  ? 'rgba(56, 189, 248, 0.72)'
                  : 'rgba(134, 239, 172, 0.62)'
            }`,
          }}
          data-testid="target-mob-bar"
        >
          <div className="flex items-center justify-between w-full gap-2">
            <span
              className={`font-pixel text-[11px] mc-text-shadow truncate ${
                hud.targetMob.hostile
                  ? 'text-[#fca5a5]'
                  : hud.targetMob.tamed
                    ? 'text-[#7dd3fc]'
                    : 'text-[#dcfce7]'
              }`}
            >
              {hud.targetMob.name}
              {hud.targetMob.isBaby ? ' (дет.)' : ''}
              {hud.targetMob.tamed ? ' ★' : ''}
            </span>
            <span className="font-mono-num text-[10px] text-white/90 mc-text-shadow whitespace-nowrap">
              {hud.targetMob.hp}/{hud.targetMob.maxHp} HP
            </span>
          </div>
          <div className="w-full h-2 bg-[#14171d] border border-black/80 p-px">
            <div
              className="h-full transition-[width] duration-100"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.targetMob.hp / Math.max(1, hud.targetMob.maxHp)) * 100))}%`,
                backgroundColor: hud.targetMob.hostile
                  ? '#ef4444'
                  : hud.targetMob.tamed
                    ? '#38bdf8'
                    : '#4ade80',
              }}
            />
          </div>
        </div>
      )}

      {/* Top-Center WAILA / Jade Target Block Inspector */}
      {targetBlockInfo && !hud.targetMob && !hud.activeBoss && hud.appState === 'playing' && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 flex items-center gap-2 px-2.5 py-1.5 pointer-events-none ${
            hud.raid.active ? 'top-14' : 'top-3'
          }`}
          style={{
            backgroundColor: 'rgba(18, 22, 28, 0.78)',
            border: '2px solid rgba(255, 255, 255, 0.22)',
            boxShadow: '0 2px 0 rgba(0, 0, 0, 0.45)',
          }}
          data-testid="target-block-inspector"
        >
          <div className="w-7 h-7 shrink-0 flex items-center justify-center bg-black/35 border border-white/15">
            <ItemIcon id={targetBlockInfo.blockId} size={24} showCount={false} />
          </div>
          <div className="flex flex-col leading-tight min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-pixel text-[11px] text-white mc-text-shadow truncate max-w-[160px] sm:max-w-[210px]">
                {targetBlockInfo.name}
              </span>
              {coordsVisible && hud.targetBlockPos && (
                <span className="hidden sm:inline font-mono-num text-[10px] text-white/55">
                  {hud.targetBlockPos.x}, {hud.targetBlockPos.y}, {hud.targetBlockPos.z}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-mono-num">
              <span
                className={
                  targetBlockInfo.unbreakable
                    ? 'text-[#f87171]'
                    : targetBlockInfo.optimalHeld
                      ? 'text-[#4ade80]'
                      : 'text-[#fbbf24]'
                }
              >
                {targetBlockInfo.unbreakable
                  ? '✕ Неразрушим'
                  : `${targetBlockInfo.optimalHeld ? '✓ ' : ''}${targetBlockInfo.preferredToolLabel}`}
              </span>
              {!targetBlockInfo.unbreakable && (
                <>
                  <span className="text-white/40" aria-hidden="true">·</span>
                  <span className="text-white/80">{targetBlockInfo.breakLabel}</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Top-Left Compact Perf/Backend Strip + World Info + Compass & Coordinates + Geo Badge + Status Effects */}
      <div className="fixed top-2.5 left-2.5 sm:top-3 sm:left-3 flex flex-col items-start gap-1.5 max-w-[66vw] sm:max-w-none">
        {/* Row 1: Always-visible truthful FPS & Render Backend indicator (+ inline compact coords on mobile) */}
        <div className="flex items-center gap-1.5 flex-wrap max-w-full">
          <div
            data-testid="hud-perf-badge"
            title={hud.renderBackendLabel}
            className="px-2 py-1 text-[11px] sm:text-xs font-mono-num text-white mc-text-shadow flex items-center gap-1.5 whitespace-nowrap"
            style={{
              backgroundColor: 'rgba(14, 18, 26, 0.72)',
              border: `1px solid ${isWebGpu ? 'rgba(74, 222, 128, 0.45)' : 'rgba(56, 189, 248, 0.45)'}`,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${isWebGpu ? 'bg-[#4ade80]' : 'bg-[#38bdf8]'}`}
              aria-hidden="true"
            />
            <span className="font-semibold">
              {hud.fps > 0 ? `${hud.fps} FPS` : '… FPS'}
            </span>
            <span className="text-white/40" aria-hidden="true">·</span>
            <span className={isWebGpu ? 'text-[#86efac]' : 'text-[#7dd3fc]'}>
              {hud.renderBackend}
              {hud.isSoftwareRenderer ? ' SW' : ''}
            </span>
          </div>

          {/* Mobile-only compact coordinates right beside perf pill */}
          {coordsVisible && (
            <div
              className="flex sm:hidden px-2 py-1 text-[11px] font-mono-num text-white mc-text-shadow items-center gap-1.5 whitespace-nowrap"
              style={{ backgroundColor: 'rgba(18, 22, 28, 0.64)', border: '1px solid rgba(255,255,255,0.14)' }}
              aria-label={formatCoordinates(rx, ry, rz)}
              data-testid="hud-coords-mobile"
            >
              <span className="text-[#ff9b85]">{rx}</span>
              <span className="text-[#95f089]">{ry}</span>
              <span className="text-[#8ad4ff]">{rz}</span>
            </div>
          )}
        </div>

        {/* Row 2 (Desktop only): Biome, Day/Time, Weather & Active Mode/Network flags */}
        <div
          className="hidden sm:flex px-2.5 py-1 text-xs font-mono-num text-white mc-text-shadow items-center gap-2 max-w-full truncate"
          style={{ backgroundColor: 'rgba(18, 22, 28, 0.56)', border: '1px solid rgba(255,255,255,0.14)' }}
        >
          {hud.dimension === 'nether' && (
            <>
              <span className="text-[#f87171] font-semibold whitespace-nowrap" data-testid="hud-dimension-badge">
                {tDimension('nether')}
              </span>
              <span className="text-white/50" aria-hidden="true">·</span>
            </>
          )}
          {hud.dimension === 'end' && (
            <>
              <span className="text-[#e879f9] font-semibold whitespace-nowrap" data-testid="hud-dimension-badge">
                {tDimension('end')}
              </span>
              <span className="text-white/50" aria-hidden="true">·</span>
            </>
          )}
          <span className="truncate">
            {hud.dimension === 'end' ? 'Остров Дракона' : tBiome(hud.biome)}
          </span>
          {hud.dimension === 'overworld' && (
            <>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">
                День {hud.dayCount} ({tTime(hud.timeLabel)})
              </span>
            </>
          )}
          {hud.dimension === 'overworld' && hud.weather !== 'clear' && (
            <>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className={hud.weather === 'snow' || hud.biome === 'Snowy Peaks' ? 'text-sky-100' : 'text-sky-300'}>
                {hud.weather === 'snow' || hud.biome === 'Snowy Peaks'
                  ? 'Снег'
                  : hud.biome === 'Desert'
                    ? 'Пасмурно'
                    : 'Дождь'}
              </span>
            </>
          )}
          {hud.gliding && (
            <>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className="text-[#e879f9] font-semibold" data-testid="hud-gliding-badge">Элитры</span>
            </>
          )}
          {hud.flying && !hud.gliding && (
            <>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className="text-sky-300">Полёт</span>
            </>
          )}
          {hud.handheldLightLabel && (
            <>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className="text-[#fde68a] font-semibold whitespace-nowrap" data-testid="hud-dynamic-light-badge">
                ☀ {hud.handheldLightLabel}
              </span>
            </>
          )}
          {hud.multiplayer.connected && (
            <>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className="text-[#4ade80] font-semibold whitespace-nowrap" data-testid="hud-coop-badge">
                Онлайн: {hud.multiplayer.players.length + 1}
              </span>
            </>
          )}
        </div>

        {/* Row 3 (Desktop only): Compass + Coordinates */}
        <div className="hidden sm:flex items-center gap-1.5 flex-wrap">
          <CompassHud headingDeg={hud.headingDeg} facing={hud.facing} />

          {coordsVisible && (
            <div
              className="px-2.5 py-1 text-xs font-mono-num text-white mc-text-shadow flex items-center gap-2 whitespace-nowrap"
              style={{ backgroundColor: 'rgba(18, 22, 28, 0.64)', border: '1px solid rgba(255,255,255,0.16)' }}
              aria-label={formatCoordinates(rx, ry, rz)}
              data-testid="hud-coords"
            >
              <span>
                <span className="text-[#ff9b85] font-semibold">X:</span> {rx}
              </span>
              <span>
                <span className="text-[#95f089] font-semibold">Y:</span> {ry}
              </span>
              <span>
                <span className="text-[#8ad4ff] font-semibold">Z:</span> {rz}
              </span>
            </div>
          )}
        </div>

        {/* Active Waypoint / Landmark Navigation Tracker */}
        {trackedWaypoint && waypointNav && (
          <div
            className="px-2 py-1 sm:px-2.5 sm:py-1 text-[11px] sm:text-xs font-mono-num text-white mc-text-shadow flex items-center gap-2 whitespace-nowrap pointer-events-auto"
            style={{
              backgroundColor: 'rgba(18, 22, 28, 0.72)',
              border: `1px solid ${waypointNav.arrived ? 'rgba(74, 222, 128, 0.75)' : 'rgba(250, 204, 21, 0.48)'}`,
            }}
            data-testid="hud-waypoint-tracker"
          >
            <span
              className="w-2.5 h-2.5 shrink-0 border border-black/70"
              style={{ backgroundColor: trackedWaypoint.color }}
              aria-hidden="true"
            />
            <span
              className={`font-bold text-sm leading-none ${
                waypointNav.arrived ? 'text-[#4ade80]' : 'text-[#facc15]'
              }`}
              aria-hidden="true"
            >
              {waypointNav.arrow}
            </span>
            <span className="font-pixel text-[10px] sm:text-[11px] text-[#f8fafc] truncate max-w-[140px] sm:max-w-[180px]">
              {trackedWaypoint.name}
            </span>
            <span className={waypointNav.arrived ? 'text-[#4ade80] font-semibold' : 'text-[#fde68a]'}>
              {waypointNav.arrived ? 'На месте!' : waypointNav.distanceLabel}
            </span>
            {!waypointNav.arrived && waypointNav.elevationLabel && (
              <span className="hidden sm:inline text-white/65 text-[10px]">{waypointNav.elevationLabel}</span>
            )}
            {onClearTrackedWaypoint && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onClearTrackedWaypoint();
                }}
                aria-label="Снять отслеживание метки"
                title="Снять отслеживание метки"
                className="ml-0.5 text-white/60 hover:text-white cursor-pointer leading-none px-0.5"
                data-testid="clear-waypoint-tracker-btn"
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* Interactive Real-World 3D Location Badge (click opens GeoExplorerModal) */}
        {hud.geoLocation && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenGeoExplorer?.();
            }}
            className="pointer-events-auto cursor-pointer text-left px-2 py-1 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-mono-num text-[#dcfce7] mc-text-shadow flex items-center gap-1.5 flex-wrap max-w-[78vw] sm:max-w-[600px] hover:brightness-110 transition-[filter]"
            style={{ backgroundColor: 'rgba(15, 36, 25, 0.8)', border: '1px solid rgba(74, 222, 128, 0.55)' }}
            data-testid="hud-geo-badge"
            title="Открыть навигатор 3D-места (объекты, GPS-луч, телепорт, аэроблёт)"
          >
            <span className="font-semibold text-[#4ade80] truncate max-w-[140px] sm:max-w-[210px]">
              {hud.geoLocation.placeName}
            </span>
            <span className="hidden sm:inline text-white/40" aria-hidden="true">·</span>
            <span className="hidden sm:inline">{formatLatLngRu(hud.geoLocation.lat, hud.geoLocation.lng)}</span>
            <span className="text-white/40" aria-hidden="true">·</span>
            <span className="text-[#93c5fd]">{hud.geoLocation.elevationM}м</span>
            {hud.geoLocation.places.length > 0 && (
              <>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span className="text-[#fde68a]">
                  {hud.geoLocation.discoveredIds.length}/{hud.geoLocation.places.length}
                </span>
              </>
            )}
            {hud.geoLocation.aerialTourActive && hud.geoLocation.aerialTourCaption ? (
              <>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span className="text-[#38bdf8] font-semibold truncate max-w-[160px]">
                  ✈ {hud.geoLocation.aerialTourCaption}
                </span>
              </>
            ) : hud.geoLocation.trackedPlace ? (
              <>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span className="text-[#fde047] font-semibold truncate max-w-[160px]">
                  ➤ {hud.geoLocation.trackedPlace.name} ({hud.geoLocation.trackedPlace.distanceMeters}м)
                </span>
              </>
            ) : null}
            <span className="text-[#4ade80]/90 font-pixel text-[9px] ml-0.5" aria-hidden="true">▸</span>
          </button>
        )}

        {/* Active Potion, Beacon, Conduit & Hero Status Effects */}
        {(hud.statusEffects.length > 0 || beaconDef || hud.conduitActive || hud.heroOfVillage) && (
          <div className="flex items-center gap-1.5 flex-wrap" data-testid="hud-status-effects">
            {beaconDef && (
              <div
                className="px-2 py-0.5 text-[10px] sm:text-[11px] font-pixel text-white mc-text-shadow flex items-center gap-1.5"
                style={{
                  backgroundColor: 'rgba(12, 28, 38, 0.82)',
                  border: `1px solid ${beaconDef.accent}`,
                }}
                data-testid="hud-beacon-aura"
              >
                <span className="w-2 h-2 inline-block shrink-0" style={{ backgroundColor: beaconDef.accent }} />
                <span>Маяк: {tBeaconEffect(beaconDef.id)}</span>
              </div>
            )}
            {hud.conduitActive && (
              <div
                className="px-2 py-0.5 text-[10px] sm:text-[11px] font-pixel text-[#bae6fd] mc-text-shadow flex items-center gap-1.5"
                style={{
                  backgroundColor: 'rgba(8, 38, 52, 0.84)',
                  border: '1px solid #38bdf8',
                }}
              >
                <span className="w-2 h-2 inline-block shrink-0 bg-[#38bdf8]" />
                <span>Сила источника</span>
              </div>
            )}
            {hud.heroOfVillage && (
              <div
                className="px-2 py-0.5 text-[10px] sm:text-[11px] font-pixel text-[#bbf7d0] mc-text-shadow flex items-center gap-1.5"
                style={{
                  backgroundColor: 'rgba(14, 44, 24, 0.84)',
                  border: '1px solid #22c55e',
                }}
              >
                <span className="w-2 h-2 inline-block shrink-0 bg-[#22c55e]" />
                <span>Герой деревни (-35%)</span>
              </div>
            )}
            {hud.statusEffects.map((eff) => {
              const accent = getStatusEffectAccent(eff.id);
              return (
                <div
                  key={eff.id}
                  className="px-2 py-0.5 text-[10px] sm:text-[11px] font-pixel text-white mc-text-shadow flex items-center gap-1.5"
                  style={{
                    backgroundColor: 'rgba(18, 22, 28, 0.74)',
                    border: `1px solid ${accent}`,
                  }}
                >
                  <span className="w-2 h-2 inline-block shrink-0" style={{ backgroundColor: accent }} />
                  <span>{tEffect(eff.id)}</span>
                  <span className="font-mono-num text-white/80">{Math.ceil(eff.remainingSec)}с</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Top-Right Streamlined Controls: Desktop (4 buttons + More popover) | Mobile (ONLY 2 spacious 44x44 buttons) */}
      <div className="fixed top-2.5 right-2.5 sm:top-3 sm:right-3 pointer-events-auto" ref={moreRef}>
        {/* Desktop Toolbar (sm+): Map, Inventory, More ▾, Pause */}
        <div className="hidden sm:flex items-center gap-1.5" data-testid="hud-desktop-toolbar">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setMoreOpen(false);
              onOpenWorldMap();
            }}
            className="mc-btn w-10 h-10 flex items-center justify-center cursor-pointer"
            aria-label="Открыть карту мира (M)"
            title="Карта мира и метки (M)"
            data-testid="hud-worldmap-btn"
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M2 4l5-2 6 2 5-2v14l-5 2-6-2-5 2V4zm6 .6v10.8l4 1.3V5.9L8 4.6z" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setMoreOpen(false);
              onOpenInventory();
            }}
            className="relative mc-btn w-10 h-10 flex items-center justify-center cursor-pointer"
            aria-label="Открыть инвентарь и крафт (E)"
            title="Инвентарь и книга рецептов (E)"
            data-testid="hud-inventory-btn"
            data-backpack-pulse={hud.backpackPulseToken}
          >
            {hud.backpackPulseToken > 0 && (
              <span
                key={`bag-ring-${hud.backpackPulseToken}`}
                className="pointer-events-none absolute inset-0 mc-pickup-ring"
                aria-hidden="true"
              />
            )}
            <svg
              key={hud.backpackPulseToken > 0 ? `bag-pop-${hud.backpackPulseToken}` : 'bag-steady'}
              viewBox="0 0 20 20"
              className={`w-5 h-5 ${hud.backpackPulseToken > 0 ? 'mc-pickup-pop' : ''}`}
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M3 3h6v6H3V3zm8 0h6v6h-6V3zM3 11h6v6H3v-6zm8 0h6v6h-6v-6z" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setMoreOpen((v) => !v);
            }}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            className={`${moreOpen ? 'mc-btn-primary' : 'mc-btn'} h-10 px-2.5 flex items-center justify-center gap-1 font-pixel text-[11px] cursor-pointer whitespace-nowrap`}
            aria-label="Дополнительные инструменты"
            title="Ещё: чат, камера, звук, 3D-город, сеть и облако"
            data-testid="hud-more-btn"
          >
            <span>Ещё</span>
            <span className="text-[10px]" aria-hidden="true">{moreOpen ? '▴' : '▾'}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setMoreOpen(false);
              onPause();
            }}
            className="mc-btn w-10 h-10 flex items-center justify-center cursor-pointer"
            aria-label="Пауза (Esc)"
            title="Пауза и настройки (Esc / P)"
            data-testid="hud-pause-btn"
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <rect x="4" y="3" width="4" height="14" />
              <rect x="12" y="3" width="4" height="14" />
            </svg>
          </button>
        </div>

        {/* Mobile Toolbar (< 640px): ONLY 2 spacious 44×44px buttons (Inventory + Menu) */}
        <div className="flex sm:hidden items-center gap-2" data-testid="hud-mobile-toolbar">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenInventory();
            }}
            className="relative mc-btn w-11 h-11 flex items-center justify-center cursor-pointer"
            aria-label="Инвентарь"
            title="Инвентарь"
            data-testid="hud-mobile-inventory-btn"
            data-backpack-pulse={hud.backpackPulseToken}
          >
            {hud.backpackPulseToken > 0 && (
              <span
                key={`mob-bag-ring-${hud.backpackPulseToken}`}
                className="pointer-events-none absolute inset-0 mc-pickup-ring"
                aria-hidden="true"
              />
            )}
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M3 3h6v6H3V3zm8 0h6v6h-6V3zM3 11h6v6H3v-6zm8 0h6v6h-6v-6z" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="mc-btn w-11 h-11 flex items-center justify-center cursor-pointer"
            aria-label="Меню и настройки"
            title="Меню и настройки"
            data-testid="hud-mobile-menu-btn"
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <rect x="3" y="4" width="14" height="2.4" />
              <rect x="3" y="8.8" width="14" height="2.4" />
              <rect x="3" y="13.6" width="14" height="2.4" />
            </svg>
          </button>
        </div>

        {/* Desktop Compact Popover for Secondary Tools */}
        {moreOpen && (
          <div
            role="menu"
            data-testid="hud-more-menu"
            className="hidden sm:flex flex-col gap-1 mt-1.5 p-2 w-[232px] mc-panel-dark text-white shadow-2xl absolute right-0 top-full z-40"
          >
            <button
              type="button"
              role="menuitem"
              data-testid="hud-chat-btn"
              onClick={() => {
                setMoreOpen(false);
                onOpenChat();
              }}
              className="mc-btn w-full py-1.5 px-2.5 text-left font-pixel text-[11px] flex items-center justify-between cursor-pointer"
            >
              <span>Чат и команды</span>
              <span className="text-white/60 text-[10px]">[T]</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onToggleCameraView();
              }}
              className={`${hud.cameraView === 'third' ? 'mc-btn-primary' : 'mc-btn'} w-full py-1.5 px-2.5 text-left font-pixel text-[11px] flex items-center justify-between cursor-pointer`}
            >
              <span>Камера: {hud.cameraView === 'third' ? '3-е лицо' : '1-е лицо'}</span>
              <span className="text-white/60 text-[10px]">[F5]</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onToggleMute();
              }}
              className={`${hud.muted ? 'mc-btn' : 'mc-btn-primary'} w-full py-1.5 px-2.5 text-left font-pixel text-[11px] flex items-center justify-between cursor-pointer`}
            >
              <span>Звук: {hud.muted ? 'ВЫКЛ' : 'ВКЛ'}</span>
              <span className="text-white/60 text-[10px]">[N]</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onToggleTouchControls();
              }}
              className={`${touchControlsEnabled ? 'mc-btn-primary' : 'mc-btn'} w-full py-1.5 px-2.5 text-left font-pixel text-[11px] flex items-center justify-between cursor-pointer`}
            >
              <span>Сенсорные кнопки</span>
              <span className="text-white/60 text-[10px]">{touchControlsEnabled ? 'ВКЛ' : 'ВЫКЛ'}</span>
            </button>

            <div className="border-t border-white/15 my-0.5" />

            {hud.geoLocation && onOpenGeoExplorer && (
              <button
                type="button"
                role="menuitem"
                data-testid="hud-more-geo-explorer-btn"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenGeoExplorer();
                }}
                className="mc-btn-primary w-full py-1.5 px-2.5 text-left font-pixel text-[11px] cursor-pointer"
              >
                Навигатор 3D-места
              </button>
            )}

            {onOpenGoogleMaps && (
              <button
                type="button"
                role="menuitem"
                data-testid="hud-more-gmaps-btn"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenGoogleMaps();
                }}
                className="mc-btn w-full py-1.5 px-2.5 text-left font-pixel text-[11px] cursor-pointer"
              >
                Google Карты · 3D-мир
              </button>
            )}

            {onStartGeoDemo && (
              <button
                type="button"
                role="menuitem"
                data-testid="hud-more-geodemo-btn"
                onClick={() => {
                  setMoreOpen(false);
                  onStartGeoDemo();
                }}
                className="mc-btn w-full py-1.5 px-2.5 text-left font-pixel text-[11px] cursor-pointer"
              >
                Демо 3D-город (Париж)
              </button>
            )}

            <div className="border-t border-white/15 my-0.5" />

            <button
              type="button"
              role="menuitem"
              data-testid="hud-multiplayer-btn"
              onClick={() => {
                setMoreOpen(false);
                onOpenMultiplayer();
              }}
              className={`${hud.multiplayer.connected ? 'mc-btn-primary' : 'mc-btn'} w-full py-1.5 px-2.5 text-left font-pixel text-[11px] cursor-pointer`}
            >
              {hud.multiplayer.connected ? `Кооп (${hud.multiplayer.players.length + 1})` : 'Сетевая игра (Кооп)'}
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="hud-gdrive-btn"
              onClick={() => {
                setMoreOpen(false);
                onOpenGoogleDrive();
              }}
              className="mc-btn w-full py-1.5 px-2.5 text-left font-pixel text-[11px] cursor-pointer"
            >
              Google Диск
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="hud-integrations-btn"
              onClick={() => {
                setMoreOpen(false);
                onOpenIntegrations();
              }}
              className="mc-btn w-full py-1.5 px-2.5 text-left font-pixel text-[11px] cursor-pointer"
            >
              Интеграции Google
            </button>
          </div>
        )}
      </div>

      {/* Exact Center Crosshair + Combat Hit-Confirm Marker + Quick-Zoom Badge */}
      <div
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center"
        aria-hidden="true"
      >
        <div className="relative flex items-center justify-center">
          <svg viewBox="0 0 20 20" className="w-5 h-5">
            <rect x="9" y="2" width="2" height="16" fill="#000000" opacity="0.55" />
            <rect x="2" y="9" width="16" height="2" fill="#000000" opacity="0.55" />
            <rect
              x="9.35"
              y="3"
              width="1.3"
              height="14"
              fill={hud.targetMob ? '#ff7b7b' : hud.targetBlockName ? '#fff7b0' : '#ffffff'}
            />
            <rect
              x="3"
              y="9.35"
              width="14"
              height="1.3"
              fill={hud.targetMob ? '#ff7b7b' : hud.targetBlockName ? '#fff7b0' : '#ffffff'}
            />
          </svg>

          {hud.hitMarker > 0.02 && (
            <svg
              viewBox="0 0 24 24"
              className="absolute w-6 h-6 pointer-events-none"
              style={{
                opacity: hud.hitMarker,
                transform: `scale(${0.85 + (1 - hud.hitMarker) * 0.35})`,
              }}
              data-testid="hit-marker"
            >
              <g
                stroke={hud.hitMarkerCrit ? '#fde047' : '#ffffff'}
                strokeWidth={hud.hitMarkerCrit ? '2.4' : '1.9'}
                strokeLinecap="square"
              >
                <line x1="4" y1="4" x2="8.5" y2="8.5" />
                <line x1="20" y1="4" x2="15.5" y2="8.5" />
                <line x1="4" y1="20" x2="8.5" y2="15.5" />
                <line x1="20" y1="20" x2="15.5" y2="15.5" />
              </g>
            </svg>
          )}
        </div>

        {hud.quickZooming && (
          <span
            className="mt-2 px-1.5 py-0.5 font-pixel text-[9px] text-[#e0f2fe] mc-text-shadow"
            style={{ backgroundColor: 'rgba(18, 22, 28, 0.72)', border: '1px solid rgba(125,211,252,0.45)' }}
            data-testid="quick-zoom-badge"
          >
            Зум 2× [Z]
          </span>
        )}

        {hud.miningProgress > 0.04 ? (
          <div className="mt-2 w-14 h-1.5 bg-black/75 border border-white/30">
            <div
              className="h-full bg-[#7ee04f]"
              style={{ width: `${Math.round(hud.miningProgress * 100)}%` }}
            />
          </div>
        ) : hud.bowCharge > 0.05 ? (
          <div className="mt-2 w-14 h-1.5 bg-black/75 border border-[#fde047]/60">
            <div
              className="h-full bg-[#facc15]"
              style={{ width: `${Math.round(hud.bowCharge * 100)}%` }}
            />
          </div>
        ) : hud.attackCharge < 0.99 ? (
          <div className="mt-2 w-10 h-1 bg-black/65 border border-white/25">
            <div
              className="h-full bg-white/90"
              style={{ width: `${Math.round(hud.attackCharge * 100)}%` }}
            />
          </div>
        ) : null}

        {hud.comboStreak >= 2 && hud.appState === 'playing' && (
          <span
            data-testid="hud-combo-streak"
            className="mt-2 px-2 py-0.5 font-pixel text-[10px] text-[#fde047] mc-text-shadow whitespace-nowrap"
            style={{
              backgroundColor: 'rgba(24, 16, 12, 0.78)',
              border: '1px solid rgba(250, 204, 21, 0.65)',
            }}
          >
            {formatComboLabelRu(hud.comboStreak, hud.comboLastCrit)}
          </span>
        )}
      </div>

      {/* Biome Discovery Announcement Banner */}
      {hud.biomeBannerRu && hud.appState === 'playing' && (
        <div
          data-testid="biome-discovery-banner"
          className="fixed left-1/2 -translate-x-1/2 top-24 px-4 py-1.5 text-center pointer-events-none"
          style={{
            backgroundColor: 'rgba(14, 20, 28, 0.82)',
            borderTop: '2px solid rgba(56, 189, 248, 0.7)',
            borderBottom: '2px solid rgba(56, 189, 248, 0.7)',
          }}
        >
          <div className="font-pixel text-[9px] uppercase tracking-widest text-[#7dd3fc] mc-text-shadow">
            Открыт новый биом
          </div>
          <div className="font-pixel text-sm text-white mc-text-shadow mt-0.5">
            {hud.biomeBannerRu}
          </div>
        </div>
      )}

      {/* Toast message */}
      {hud.toastMessage && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 px-3.5 py-1.5 font-pixel text-xs text-[#ffff88] mc-text-shadow max-w-[90vw] text-center ${
            hud.activeBoss || hud.raid.active ? 'top-20' : 'top-14'
          }`}
          style={{ backgroundColor: 'rgba(18, 22, 28, 0.78)', border: '2px solid #2c2c2c' }}
        >
          {hud.toastMessage}
        </div>
      )}

      {/* Jukebox Now Playing Banner */}
      {hud.nowPlayingDisc && hud.appState === 'playing' && (
        <div
          className="fixed left-1/2 -translate-x-1/2 top-28 px-3 py-1 font-pixel text-[11px] text-[#86efac] mc-text-shadow whitespace-nowrap"
          style={{ backgroundColor: 'rgba(14, 24, 20, 0.82)', border: '1px solid rgba(74, 222, 128, 0.55)' }}
          data-testid="jukebox-now-playing"
        >
          ♪ Сейчас играет: {hud.nowPlayingDisc}
        </div>
      )}

      {/* Survival Advancement Banner */}
      {hud.advancementBanner && (
        <div
          className="fixed top-14 right-2.5 sm:right-3 flex items-center gap-2.5 px-3 py-2 pointer-events-none"
          style={{
            backgroundColor: 'rgba(26, 26, 30, 0.94)',
            border: '2px solid #6b6b76',
            boxShadow: 'inset 0 0 0 2px #141418, 0 4px 14px rgba(0,0,0,0.45)',
          }}
          role="status"
          aria-live="polite"
          data-testid="advancement-banner"
        >
          <div className="w-8 h-8 flex items-center justify-center bg-[#383842] border border-[#1a1a20] shrink-0">
            <ItemIcon id={hud.advancementBanner.icon} size={24} />
          </div>
          <div className="flex flex-col leading-tight">
            <span className="font-pixel text-[10px] text-[#ffe066] mc-text-shadow">
              Достижение получено!
            </span>
            <span className="font-pixel text-xs text-white mc-text-shadow mt-0.5">
              {hud.advancementBanner.title}
            </span>
          </div>
        </div>
      )}

      {/* Live Terrain Minimap Radar (Desktop only to keep phones uncluttered) */}
      {minimapVisible && hud.appState === 'playing' && !touchControlsEnabled && (
        <div className="hidden sm:block">
          <Minimap getMinimapData={getMinimapData} />
        </div>
      )}

      {/* Animated Floating Item Pickup Feed */}
      {hud.pickupFeed.length > 0 && hud.appState === 'playing' && (
        <div
          className={`fixed right-3 sm:right-4 flex flex-col items-end gap-1.5 pointer-events-none ${
            touchControlsEnabled ? 'top-16' : 'bottom-3 sm:bottom-4'
          }`}
          aria-live="polite"
          data-testid="pickup-feed"
        >
          {hud.pickupFeed.map((entry) => {
            const fadeOpacity = entry.ttl < 0.45 ? Math.max(0, entry.ttl / 0.45) : 1;
            return (
              <div
                key={entry.uid}
                className="mc-pickup-feed-item flex items-center gap-2 px-2.5 py-1.5 text-white mc-text-shadow"
                style={{
                  backgroundColor: 'rgba(18, 22, 28, 0.82)',
                  border: '1px solid rgba(255, 224, 102, 0.48)',
                  boxShadow: '0 3px 10px rgba(0, 0, 0, 0.4)',
                  opacity: fadeOpacity,
                }}
                data-testid="pickup-feed-entry"
              >
                <div className="w-6 h-6 flex items-center justify-center shrink-0">
                  <ItemIcon id={entry.id} count={entry.count} size={22} showCount={false} />
                </div>
                <span className="font-pixel text-[10px] sm:text-[11px] text-[#ffe066] font-mono-num">
                  +{entry.count}
                </span>
                <span className="font-pixel text-[10px] sm:text-[11px] text-white whitespace-nowrap">
                  {tItemName(entry.id)}
                </span>
                {entry.toBackpack && (
                  <span className="font-mono-num text-[9px] text-white/65 whitespace-nowrap">
                    (Рюкзак)
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom-Center Survival Bars + Offhand & 9-Slot Classic Hotbar */}
      <div
        className="fixed bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 sm:gap-1.5 w-full max-w-[492px] px-2"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {/* Contextual interactive block or Vehicle prompt */}
        {hud.ridingHorse && hud.appState === 'playing' ? (
          <div className="flex flex-col items-center gap-1 w-full max-w-[360px]">
            <div
              className="px-2.5 py-0.5 font-pixel text-[10px] sm:text-[11px] text-[#fde68a] mc-text-shadow"
              style={{ backgroundColor: 'rgba(18, 22, 28, 0.76)', border: '1px solid rgba(250, 204, 21, 0.5)' }}
              data-testid="riding-horse-banner"
            >
              Верхом на лошади · WASD скакать · Пробел прыжок · C слезть
            </div>
            {hud.horseJumpCharge > 0.01 && (
              <div
                className="w-56 h-2 bg-[#1a1610] border border-[#78350f] p-px"
                data-testid="horse-jump-bar"
              >
                <div
                  className="h-full bg-gradient-to-r from-[#f59e0b] via-[#facc15] to-[#fef08a]"
                  style={{ width: `${Math.round(hud.horseJumpCharge * 100)}%` }}
                />
              </div>
            )}
          </div>
        ) : hud.ridingMinecart && hud.appState === 'playing' ? (
          <div
            className="px-2.5 py-0.5 font-pixel text-[10px] sm:text-[11px] text-[#cbd5e1] mc-text-shadow"
            style={{ backgroundColor: 'rgba(18, 22, 28, 0.76)', border: '1px solid rgba(148, 163, 184, 0.5)' }}
            data-testid="riding-minecart-banner"
          >
            В вагонетке · W/S ехать по рельсам · C или Shift выйти
          </div>
        ) : hud.ridingBoat && hud.appState === 'playing' ? (
          <div
            className="px-2.5 py-0.5 font-pixel text-[10px] sm:text-[11px] text-[#7dd3fc] mc-text-shadow"
            style={{ backgroundColor: 'rgba(18, 22, 28, 0.72)', border: '1px solid rgba(125,211,252,0.45)' }}
          >
            В лодке · WASD грести · Shift / Пробел выйти
          </div>
        ) : hud.targetInteractionHint && hud.appState === 'playing' ? (
          <div
            className="px-2.5 py-0.5 font-pixel text-[10px] sm:text-[11px] text-[#ffe066] mc-text-shadow"
            style={{ backgroundColor: 'rgba(18, 22, 28, 0.72)', border: '1px solid rgba(255,224,102,0.45)' }}
            data-testid="interaction-hint"
          >
            {hud.targetInteractionHint}
          </div>
        ) : null}

        {/* Active item name + Bow/Crossbow arrow counter + Shield Guard + targeted block hint */}
        <div className="flex items-center gap-2 text-[11px] sm:text-xs font-pixel text-white mc-text-shadow min-h-[15px] max-w-full truncate">
          {activeItemName && (
            <span
              className={`truncate ${activeCustomRenamed ? 'italic text-[#7dd3fc]' : activeSlot?.enchants ? 'text-[#e9d5ff]' : ''}`}
            >
              {activeItemName}
            </span>
          )}
          {hud.blockingWithShield && (
            <span className="text-[#7dd3fc] text-[10px] sm:text-[11px] whitespace-nowrap">
              · Блок (-70%)
            </span>
          )}
          {(activeSlot?.id === BlockId.Bow || activeSlot?.id === BlockId.Crossbow) && (
            <span className="text-[#ffe48a] text-[10px] sm:text-[11px] font-mono-num whitespace-nowrap">
              · {hud.mode === 'creative' ? '∞ стрел' : `${hud.arrowCount} стрел`}
            </span>
          )}
          {hud.targetBlockName && (
            <span className="text-white/75 text-[10px] sm:text-[11px] truncate">
              · {hud.targetBlockName}
            </span>
          )}
        </div>

        {/* Survival Mode Hearts, Oxygen, Armor Toughness, Hunger & XP Bar */}
        {hud.mode === 'survival' && (
          <div className="w-full max-w-[356px] sm:max-w-[414px] flex flex-col gap-1">
            {hud.underwater && (
              <div className="flex justify-end gap-0.5 pr-0.5" aria-label={`Кислород ${hud.oxygen} из ${hud.maxOxygen}`}>
                {STAT_INDICES.map((i) => (
                  <BubbleIcon key={i} filled={i < hud.oxygen} />
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-1.5 px-0.5">
              {hud.armorToughness > 0 && (
                <span
                  className="font-pixel text-[9px] sm:text-[10px] leading-none text-[#7dd3fc] mc-text-shadow font-mono-num"
                  data-testid="hud-armor-toughness"
                  title={`Твёрдость брони: +${hud.armorToughness}`}
                >
                  Т+{hud.armorToughness}
                </span>
              )}
              <div
                className={`flex items-center gap-px sm:gap-0.5 ${hud.armorDefense > 0 ? 'opacity-100' : 'opacity-50'}`}
                aria-label={`Броня ${hud.armorDefense} из ${hud.maxArmorDefense}, Твёрдость ${hud.armorToughness}`}
                data-testid="hud-armor-bar"
              >
                {STAT_INDICES.map((i) => {
                  const slotFromRight = 9 - i;
                  const val = hud.armorDefense - slotFromRight * 2;
                  const state = val >= 2 ? 'full' : val === 1 ? 'half' : 'empty';
                  const toughUnits =
                    hud.armorToughness > 0
                      ? Math.max(1, Math.round((hud.armorToughness / hud.maxArmorToughness) * 10))
                      : 0;
                  const reinforced = state !== 'empty' && slotFromRight < toughUnits;
                  return <ArmorIcon key={i} state={state} reinforced={reinforced} />;
                })}
              </div>
            </div>

            <div className="flex items-center justify-between px-0.5 gap-2">
              <div
                className={`flex items-center gap-px sm:gap-0.5 ${lowHealthUrgency > 0.01 ? 'mc-heart-low' : ''}`}
                aria-label={`Здоровье ${hud.hp} из ${hud.maxHp}`}
              >
                {STAT_INDICES.map((i) => {
                  const val = hud.hp - i * 2;
                  const state = val >= 2 ? 'full' : val === 1 ? 'half' : 'empty';
                  return <HeartIcon key={i} state={state} />;
                })}
              </div>

              <div
                className="flex items-center gap-px sm:gap-0.5"
                aria-label={`Сытость ${hud.hunger} из ${hud.maxHunger}`}
                data-testid="hud-hunger-bar"
              >
                {STAT_INDICES.map((i) => {
                  const val = hud.hunger - (9 - i) * 2;
                  const state = val >= 2 ? 'full' : val === 1 ? 'half' : 'empty';
                  return <HungerIcon key={i} state={state} />;
                })}
              </div>
            </div>

            <div className="relative w-full h-1.5 bg-[#1a1a1a] border border-black">
              <div
                className="h-full bg-[#6fe038]"
                style={{ width: `${Math.round(hud.xpProgress * 100)}%` }}
              />
              {hud.xpLevel > 0 && (
                <span className="absolute left-1/2 -top-3.5 -translate-x-1/2 font-pixel text-[11px] text-[#80ff20] mc-text-shadow font-mono-num">
                  {hud.xpLevel}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Offhand [F] Mini-Slot + 9-Slot Classic Hotbar */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <div
            className="p-1"
            style={{ backgroundColor: 'rgba(20, 20, 24, 0.85)', border: '2px solid #121215' }}
          >
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onSwapOffhand();
              }}
              aria-label={
                hud.offhandSlot
                  ? `Левая рука: ${getRuSlotName(hud.offhandSlot)} (${hud.offhandSlot.count}). F — поменять.`
                  : 'Левая рука пуста. F — поменять руки.'
              }
              title="Левая рука (клавиша F — поменять)"
              data-testid="hud-offhand-slot"
              className="relative mc-hotbar-slot w-[36px] h-[36px] sm:w-11 sm:h-11 flex items-center justify-center cursor-pointer"
            >
              <span className="hidden sm:block absolute top-0.5 left-1 font-pixel text-[8px] leading-none text-white/60">
                F
              </span>
              {hud.offhandSlot ? (
                <ItemIcon
                  id={hud.offhandSlot.id}
                  count={hud.offhandSlot.count}
                  size={26}
                  durability={hud.offhandSlot.durability}
                  enchanted={Boolean(
                    hud.offhandSlot.enchants && Object.keys(hud.offhandSlot.enchants).length > 0,
                  )}
                />
              ) : (
                <svg viewBox="0 0 16 16" className="w-4 h-4 opacity-25 text-white" fill="currentColor" aria-hidden="true">
                  <path d="M3 2h10v6c0 3.2-2.2 5.3-5 6-2.8-.7-5-2.8-5-6V2z" />
                </svg>
              )}
            </button>
          </div>

          <div
            className="flex items-center gap-0.5 p-1"
            style={{ backgroundColor: 'rgba(20, 20, 24, 0.85)', border: '2px solid #121215' }}
            role="toolbar"
            aria-label="Панель быстрого доступа"
            data-testid="hotbar"
          >
            {HOTBAR_INDICES.map((idx) => {
              const slot = hud.inventory[idx];
              const selected = idx === hud.selectedSlot;
              const pulseToken = hud.hotbarPulseTokens[idx] ?? 0;
              const label = slot
                ? `Слот ${idx + 1}: ${getRuSlotName(slot)} (${slot.count})`
                : `Слот ${idx + 1}: Пусто`;
              return (
                <button
                  key={idx}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectSlot(idx);
                  }}
                  aria-label={label}
                  aria-pressed={selected}
                  data-pulse-token={pulseToken}
                  className={`relative w-[36px] h-[36px] sm:w-11 sm:h-11 flex items-center justify-center cursor-pointer ${
                    selected ? 'mc-hotbar-slot-active z-10' : 'mc-hotbar-slot'
                  }`}
                >
                  {pulseToken > 0 && (
                    <span
                      key={`ring-${pulseToken}`}
                      className="pointer-events-none absolute inset-0 mc-pickup-ring"
                      aria-hidden="true"
                    />
                  )}
                  <span className="hidden sm:block absolute top-0.5 left-1 font-mono-num text-[9px] leading-none text-white/60">
                    {idx + 1}
                  </span>
                  {slot && (
                    <div
                      key={pulseToken > 0 ? `pop-${pulseToken}` : 'steady'}
                      className={pulseToken > 0 ? 'mc-pickup-pop' : undefined}
                    >
                      <ItemIcon
                        id={slot.id}
                        count={slot.count}
                        size={26}
                        durability={slot.durability}
                        enchanted={Boolean(slot.enchants && Object.keys(slot.enchants).length > 0)}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});
