import { memo } from 'react';
import { getPrimaryCardinal, PrimaryCardinal } from '../game/hudPrefs';
import { RU_CARDINAL } from '../game/i18n';
import { HudSnapshot } from '../engine/MinecraftEngine';

interface CompassHudProps {
  headingDeg: number;
  facing: HudSnapshot['facing'];
}

const CARDINALS: readonly PrimaryCardinal[] = ['N', 'E', 'S', 'W'];

export const CompassHud = memo(function CompassHud({ headingDeg, facing }: CompassHudProps) {
  const primary = getPrimaryCardinal(headingDeg);
  const normalizedDeg = ((Math.round(headingDeg) % 360) + 360) % 360;
  const ruFacing = RU_CARDINAL[facing] ?? facing;

  return (
    <div
      className="px-2 py-1 sm:px-2.5 sm:py-1 text-[11px] sm:text-xs font-mono-num text-white mc-text-shadow flex items-center gap-1.5 whitespace-nowrap"
      style={{ backgroundColor: 'rgba(18, 22, 28, 0.64)', border: '1px solid rgba(255,255,255,0.16)' }}
      aria-label={`Компас: ${ruFacing} (${normalizedDeg}°)`}
      title={`Направление: ${ruFacing} (${normalizedDeg}°)`}
      data-testid="hud-compass"
      data-orientation={primary}
    >
      <svg
        viewBox="0 0 20 20"
        className="w-4 h-4 shrink-0"
        aria-hidden="true"
      >
        <circle cx="10" cy="10" r="8.5" fill="#13171e" stroke="rgba(255,255,255,0.38)" strokeWidth="1.2" />
        <rect x="9.25" y="1.8" width="1.5" height="2" fill="#f87171" />
        <rect x="9.25" y="16.2" width="1.5" height="1.8" fill="rgba(255,255,255,0.35)" />
        <rect x="16.2" y="9.25" width="1.8" height="1.5" fill="rgba(255,255,255,0.35)" />
        <rect x="2" y="9.25" width="1.8" height="1.5" fill="rgba(255,255,255,0.35)" />
        <g transform={`rotate(${normalizedDeg} 10 10)`}>
          <polygon points="10,3.2 12,10 8,10" fill="#ef4444" />
          <polygon points="10,16.8 12,10 8,10" fill="#cbd5e1" />
          <circle cx="10" cy="10" r="1.4" fill="#ffe48a" />
        </g>
      </svg>

      <div className="flex items-center gap-1.5 leading-none tracking-wide">
        {CARDINALS.map((dir) => {
          const active = dir === primary;
          return (
            <span
              key={dir}
              className={
                active
                  ? dir === 'N'
                    ? 'text-[#ff7b72] font-bold border-b border-[#ff7b72] pb-px'
                    : 'text-[#ffe48a] font-bold border-b border-[#ffe48a] pb-px'
                  : 'text-white/55 font-normal pb-px border-b border-transparent'
              }
              aria-current={active ? 'true' : undefined}
            >
              {RU_CARDINAL[dir] ?? dir}
            </span>
          );
        })}
      </div>
    </div>
  );
});
