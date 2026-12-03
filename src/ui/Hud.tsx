import React, { useEffect, useRef } from 'react';
import {
  Backpack,
  Compass,
  Map as MapIcon,
  MessageSquare,
  Pause,
  Shield,
  Sparkles,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ABILITY_COOLDOWNS } from '../core/abilities';
import { getBlockDef } from '../core/blocks';
import { HERO_CLASSES } from '../core/classes';
import { HOTBAR_SIZE } from '../core/crafting';
import { getWorldEventConfig } from '../core/worldEvents';
import { getItemSvgIcon } from '../engine/textures/pbrAtlas';
import type { HudSnapshot, VNeonEngine } from '../engine/VNeonEngine';

interface HudProps {
  snap: HudSnapshot;
  engineRef: React.RefObject<VNeonEngine | null>;
  onOpenInventory: () => void;
  onOpenHeroHub: () => void;
  onOpenMap: () => void;
  onOpenChat: () => void;
  onPause: () => void;
}

const COMPASS_DIRS = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];

function headingLabel(yawDeg: number): string {
  const idx = Math.round((yawDeg % 360) / 45) % 8;
  return COMPASS_DIRS[idx] ?? 'С';
}

const HeartSocket: React.FC<{ state: 'full' | 'half' | 'empty' }> = ({ state }) => (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
    <path
      d="M8 14.2 L2.1 8.4 C0.8 7.1 0.8 4.9 2.1 3.6 C3.4 2.3 5.5 2.3 6.8 3.6 L8 4.8 L9.2 3.6 C10.5 2.3 12.6 2.3 13.9 3.6 C15.2 4.9 15.2 7.1 13.9 8.4 Z"
      fill={state === 'empty' ? '#172235' : state === 'full' ? '#f43f5e' : '#172235'}
      stroke="#090e1a"
      strokeWidth="1.2"
    />
    {state === 'half' && (
      <path
        d="M8 14.2 L2.1 8.4 C0.8 7.1 0.8 4.9 2.1 3.6 C3.4 2.3 5.5 2.3 6.8 3.6 L8 4.8 Z"
        fill="#f43f5e"
      />
    )}
  </svg>
);

export const Hud: React.FC<HudProps> = ({
  snap,
  engineRef,
  onOpenInventory,
  onOpenHeroHub,
  onOpenMap,
  onOpenChat,
  onPause,
}) => {
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const cls = HERO_CLASSES[snap.heroClass];
  const evtCfg = getWorldEventConfig(snap.worldEvent);
  const overdriveActive = snap.abilities.overdriveRemaining > 0;

  const latestPoseRef = useRef({ x: snap.x, z: snap.z, yawDeg: snap.yawDeg });
  latestPoseRef.current = { x: snap.x, z: snap.z, yawDeg: snap.yawDeg };

  // Live procedural terrain minimap redraw (~2Hz)
  useEffect(() => {
    const draw = () => {
      const canvas = minimapRef.current;
      const engine = engineRef.current;
      if (!canvas || !engine) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const pose = latestPoseRef.current;

      const gridSize = 40;
      const { colors } = engine.sampleMapGrid(38, gridSize);
      const cell = canvas.width / gridSize;
      for (let gy = 0; gy < gridSize; gy++) {
        for (let gx = 0; gx < gridSize; gx++) {
          ctx.fillStyle = colors[gy * gridSize + gx] || '#1e293b';
          ctx.fillRect(gx * cell, gy * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }

      // Spire landmark diamond if in range
      const spireDx = (0 - pose.x) / 38;
      const spireDz = (-24 - pose.z) / 38;
      if (Math.abs(spireDx) < 0.92 && Math.abs(spireDz) < 0.92) {
        const sx = (0.5 + spireDx * 0.5) * canvas.width;
        const sy = (0.5 + spireDz * 0.5) * canvas.height;
        ctx.fillStyle = '#c084fc';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      }

      // Player heading triangle at center
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const rad = (pose.yawDeg * Math.PI) / 180;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.fillStyle = '#22d3ee';
      ctx.strokeStyle = '#080d16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, 5);
      ctx.lineTo(-4.5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    draw();
    const id = window.setInterval(draw, 500);
    return () => window.clearInterval(id);
  }, [engineRef]);

  const activeHeld = snap.inventory[snap.selectedSlot];
  const activeHeldName = activeHeld ? getBlockDef(activeHeld.id).nameRu : 'Пустая рука';
  const recentChat = snap.chat.slice(-4);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none">
      {/* Subtle Overdrive Edge Vignette */}
      {overdriveActive && (
        <div className="overdrive-edge-aura pointer-events-none absolute inset-0" />
      )}

      {/* TOP BAR */}
      <div className="flex items-start justify-between px-3.5 pt-3">
        {/* Top-Left Compact Obsidian Telemetry Strip */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenHeroHub}
            className="obsidian-panel flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:border-cyan-400"
            title="Открыть центр героя (J)"
          >
            <span
              className="h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: cls.accentHex }}
            />
            <span className="font-display text-xs font-bold tracking-wide text-white">
              {cls.shortRu}
            </span>
          </button>

          <div className="obsidian-panel flex items-center gap-3 rounded-sm px-3 py-1.5 text-xs text-slate-200">
            <span className="font-semibold text-cyan-200">{snap.biomeRu}</span>
            <span className="text-slate-600">|</span>
            <span className="font-mono-num text-slate-300">
              День {snap.dayCount} · {snap.timeClock}
            </span>
            <span className="text-slate-600">|</span>
            <span className="font-mono-num text-slate-300">
              {snap.x} {snap.y} {snap.z}
            </span>
            <span className="flex items-center gap-1 font-mono-num text-amber-300">
              <Compass className="h-3.5 w-3.5" />
              {headingLabel(snap.yawDeg)}
            </span>
          </div>
        </div>

        {/* Top-Center Conditional Banners (Event / Boss / WAILA Target Block) */}
        <div className="flex flex-col items-center gap-1.5">
          {snap.worldEvent !== 'none' && (
            <div
              className="obsidian-panel flex items-center gap-2.5 rounded-sm px-3.5 py-1 text-xs font-semibold"
              style={{ borderColor: evtCfg.accentHex }}
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: evtCfg.accentHex }} />
              <span className="font-display tracking-wide text-white">{evtCfg.labelRu}</span>
              <span className="font-mono-num text-slate-300">{snap.worldEventRemaining}с</span>
            </div>
          )}

          {snap.boss && (
            <div className="obsidian-panel w-72 rounded-sm border-rose-500/80 px-3 py-1.5">
              <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                <span className="font-display tracking-wider text-rose-300 uppercase">
                  {snap.boss.nameRu}
                </span>
                <span className="font-mono-num text-rose-200">
                  {snap.boss.hp} / {snap.boss.maxHp}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden bg-slate-900">
                <div
                  className="h-full bg-gradient-to-r from-rose-600 to-fuchsia-400 transition-all duration-100"
                  style={{ width: `${Math.max(0, (snap.boss.hp / snap.boss.maxHp) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {snap.targetBlock && (
            <div className="obsidian-panel flex items-center gap-2 rounded-sm px-2.5 py-1 text-xs">
              <img
                src={getItemSvgIcon(snap.targetBlock.id)}
                alt=""
                className="h-4 w-4"
              />
              <span className="font-medium text-slate-100">{snap.targetBlock.nameRu}</span>
              {snap.targetBlock.progress > 0.02 && (
                <div className="h-1.5 w-16 overflow-hidden bg-slate-800">
                  <div
                    className="h-full bg-cyan-400"
                    style={{ width: `${Math.round(snap.targetBlock.progress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-Right Square SVG Utility Dock */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {[
            { icon: MapIcon, label: 'Карта (M)', onClick: onOpenMap },
            { icon: Shield, label: 'Герой (J)', onClick: onOpenHeroHub },
            { icon: Backpack, label: 'Инвентарь (E)', onClick: onOpenInventory },
            { icon: MessageSquare, label: 'Чат (T)', onClick: onOpenChat },
            {
              icon: Video,
              label: 'Камера (F5)',
              onClick: () => engineRef.current?.toggleCameraMode(),
            },
            {
              icon: snap.muted ? VolumeX : Volume2,
              label: 'Звук (N)',
              onClick: () => engineRef.current?.toggleMute(),
            },
            { icon: Pause, label: 'Пауза (Esc)', onClick: onPause },
          ].map(({ icon: Icon, label, onClick }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              title={label}
              aria-label={label}
              className="bevel-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-slate-200 hover:text-cyan-300"
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
      </div>

      {/* CENTER CROSSHAIR & FLOATING COMBAT / ABILITY POPUPS */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative flex items-center justify-center">
          <div className="h-[2px] w-4 bg-white/90 shadow-[0_0_4px_#000]" />
          <div className="absolute h-4 w-[2px] bg-white/90 shadow-[0_0_4px_#000]" />
          {snap.abilities.comboStreak >= 2 && (
            <div className="font-display absolute left-6 whitespace-nowrap text-xs font-extrabold tracking-wider text-amber-300 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              {snap.abilities.comboStreak}× СЕРИЯ
            </div>
          )}
        </div>

        {snap.popups.length > 0 && (
          <div className="absolute top-[37%] flex flex-col items-center gap-1">
            {snap.popups.map((p) => (
              <span
                key={p.id}
                className="font-display rounded-xs bg-slate-950/80 px-2.5 py-0.5 text-xs font-bold tracking-wide"
                style={{ color: p.color }}
              >
                {p.text}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT MINIMAP & QUIET CHAT FEED */}
      <div className="pointer-events-auto absolute bottom-3 left-3.5 flex flex-col items-start gap-2">
        {recentChat.length > 0 && (
          <div className="flex max-w-[320px] flex-col gap-0.5">
            {recentChat.map((m) => (
              <div
                key={m.id}
                className="rounded-xs bg-slate-950/75 px-2 py-0.5 text-[11px] leading-snug text-slate-200"
              >
                <span
                  className="mr-1.5 font-semibold"
                  style={{ color: m.accentHex ?? (m.system ? '#38bdf8' : '#34d399') }}
                >
                  {m.sender}:
                </span>
                <span>{m.text}</span>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenMap}
          title="Открыть карту мира (M)"
          className="obsidian-panel group relative h-[116px] w-[116px] cursor-pointer overflow-hidden rounded-sm p-1 hover:border-cyan-400"
        >
          <canvas ref={minimapRef} width={108} height={108} className="block h-full w-full" />
          <span className="font-mono-num absolute top-1 left-1/2 -translate-x-1/2 bg-slate-950/85 px-1 text-[9px] font-bold text-cyan-300">
            С
          </span>
          <span className="font-mono-num absolute right-1 bottom-1 bg-slate-950/80 px-1 text-[9px] text-slate-300">
            M
          </span>
        </button>
      </div>

      {/* BOTTOM-CENTER VITALITY, 9-SLOT HOTBAR & 4-SKILL ACTION DOCK */}
      <div className="pointer-events-auto absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {/* Held Item Name */}
        <span className="font-display text-[11px] font-semibold tracking-wider text-slate-100 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
          {activeHeldName}
          {snap.flying ? ' · ПОЛЁТ' : ''}
        </span>

        {/* Hearts, XP Level & Energy Strip */}
        <div className="flex w-[444px] items-center justify-between px-0.5">
          {/* 10 Crisp SVG Hearts */}
          <div className="flex items-center gap-0.5">
            {Array.from({ length: 10 }, (_, idx) => {
              const threshold = (idx + 1) * 2;
              const heartState =
                snap.hp >= threshold ? 'full' : snap.hp === threshold - 1 ? 'half' : 'empty';
              return <HeartSocket key={idx} state={heartState} />;
            })}
          </div>

          {/* Center XP Level */}
          <span className="font-mono-num text-xs font-bold text-lime-300 drop-shadow-[0_1px_2px_#000]">
            Ур. {snap.xpLevel}
          </span>

          {/* Hunger Bar (10 amber notches) */}
          <div className="flex items-center gap-0.5">
            {Array.from({ length: 10 }, (_, idx) => {
              const filled = snap.food >= (idx + 1) * 2;
              return (
                <span
                  key={idx}
                  className={`h-2.5 w-2.5 rotate-45 border border-slate-950 ${
                    filled ? 'bg-amber-400' : 'bg-slate-800'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Dual Energy + Overdrive Meter */}
        <div className="grid w-[444px] grid-cols-2 gap-1.5">
          <div className="h-1.5 overflow-hidden border border-slate-900 bg-slate-900/90">
            <div
              className="h-full bg-cyan-400 transition-all duration-100"
              style={{
                width: `${Math.round((snap.abilities.energy / snap.abilities.maxEnergy) * 100)}%`,
              }}
            />
          </div>
          <div className="h-1.5 overflow-hidden border border-slate-900 bg-slate-900/90">
            <div
              className={`h-full transition-all duration-100 ${
                overdriveActive ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              style={{
                width: `${Math.round(
                  overdriveActive
                    ? (snap.abilities.overdriveRemaining / ABILITY_COOLDOWNS.overdriveDuration) * 100
                    : snap.abilities.overdriveCharge,
                )}%`,
              }}
            />
          </div>
        </div>

        {/* 9-Slot Hotbar + 4-Skill Action Dock Side-by-Side */}
        <div className="flex items-center gap-2">
          {/* 9-Slot Hotbar */}
          <div className="obsidian-panel flex items-center gap-1 rounded-sm p-1">
            {Array.from({ length: HOTBAR_SIZE }, (_, idx) => {
              const slot = snap.inventory[idx];
              const active = snap.selectedSlot === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => engineRef.current?.selectHotbarSlot(idx)}
                  className={`relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-xs border transition-colors ${
                    active
                      ? 'border-cyan-300 bg-slate-800 shadow-[inset_0_0_10px_rgba(34,211,238,0.28)]'
                      : 'border-slate-700/70 bg-slate-950/75 hover:border-slate-500'
                  }`}
                >
                  <span className="font-mono-num absolute top-0.5 left-1 text-[9px] text-slate-400">
                    {idx + 1}
                  </span>
                  {slot && (
                    <>
                      <img
                        src={getItemSvgIcon(slot.id)}
                        alt={getBlockDef(slot.id).nameRu}
                        className="h-7 w-7"
                      />
                      {slot.count > 1 && (
                        <span className="font-mono-num absolute right-0.5 bottom-0 text-[10px] font-bold text-white drop-shadow-[0_1px_2px_#000]">
                          {slot.count}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {/* 4-Skill Tactical Dock [V] [C] [X] [R] */}
          <div className="obsidian-panel flex items-center gap-1 rounded-sm p-1">
            {[
              {
                keyLabel: 'V',
                title: 'Рывок',
                cd: snap.abilities.dashCooldown,
                accent: '#22d3ee',
                ready: snap.abilities.dashCooldown <= 0 && snap.abilities.energy >= 30,
                onCast: () => engineRef.current?.castDash(),
              },
              {
                keyLabel: 'C',
                title: 'Блинк',
                cd: snap.abilities.blinkCooldown,
                accent: '#38bdf8',
                ready: snap.abilities.blinkCooldown <= 0 && snap.abilities.energy >= 38,
                onCast: () => engineRef.current?.castBlink(),
              },
              {
                keyLabel: 'X',
                title: 'Импульс',
                cd: snap.abilities.shockwaveCooldown,
                accent: '#c084fc',
                ready: snap.abilities.shockwaveCooldown <= 0 && snap.abilities.energy >= 52,
                onCast: () => engineRef.current?.castShockwave(),
              },
              {
                keyLabel: 'R',
                title: overdriveActive ? `${Math.ceil(snap.abilities.overdriveRemaining)}с` : 'Ульта',
                cd: 0,
                accent: '#10b981',
                ready: overdriveActive || snap.abilities.overdriveCharge >= 100 || snap.mode === 'creative',
                onCast: () => engineRef.current?.castOverdrive(),
              },
            ].map((sk) => (
              <button
                key={sk.keyLabel}
                type="button"
                onClick={sk.onCast}
                className={`relative flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-xs border text-center transition-colors ${
                  sk.ready
                    ? 'bg-slate-800/95 text-white'
                    : 'border-slate-800 bg-slate-950/85 text-slate-500'
                }`}
                style={sk.ready ? { borderColor: sk.accent } : undefined}
                title={`${sk.title} [${sk.keyLabel}]`}
              >
                <span
                  className="font-mono-num text-[10px] font-extrabold leading-none"
                  style={{ color: sk.ready ? sk.accent : '#64748b' }}
                >
                  {sk.keyLabel}
                </span>
                <span className="mt-0.5 text-[9px] font-semibold leading-none">
                  {sk.cd > 0 ? `${sk.cd.toFixed(1)}с` : sk.title}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
