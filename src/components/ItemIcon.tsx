import { memo, useMemo } from 'react';
import { BlockId, getItemDef } from '../game/blocks';
import { getItemIconUrl } from '../engine/textures';

interface ItemIconProps {
  id: BlockId;
  count?: number;
  size?: number;
  showCount?: boolean;
  durability?: number;
  enchanted?: boolean;
}

export const ItemIcon = memo(function ItemIcon({
  id,
  count = 1,
  size = 32,
  showCount = true,
  durability,
  enchanted = false,
}: ItemIconProps) {
  const src = useMemo(() => getItemIconUrl(id), [id]);
  const def = getItemDef(id);
  const maxDur = def.maxDurability ?? 0;
  const showDurBar = maxDur > 0 && durability !== undefined && durability < maxDur;
  const durRatio = showDurBar ? Math.max(0, Math.min(1, durability / maxDur)) : 1;
  const durColor = durRatio > 0.55 ? '#4ade80' : durRatio > 0.25 ? '#facc15' : '#ef4444';

  return (
    <div
      className="relative flex items-center justify-center w-full h-full select-none pointer-events-none"
      style={
        enchanted
          ? { boxShadow: 'inset 0 0 8px rgba(168, 85, 247, 0.72)' }
          : undefined
      }
    >
      <img
        src={src}
        alt={def.name}
        width={size}
        height={size}
        draggable={false}
        className="pixelated object-contain"
        style={{
          width: size,
          height: size,
          filter: enchanted ? 'drop-shadow(0 0 3px rgba(192, 132, 252, 0.85))' : undefined,
        }}
      />
      {enchanted && (
        <span
          className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-[#d8b4fe]"
          aria-hidden="true"
        />
      )}
      {showDurBar && (
        <div
          className="absolute bottom-0.5 left-1 right-1 h-[3px] bg-black/85"
          aria-hidden="true"
        >
          <div
            className="h-full"
            style={{ width: `${Math.max(4, Math.round(durRatio * 100))}%`, backgroundColor: durColor }}
          />
        </div>
      )}
      {showCount && count > 1 && (
        <span className="absolute -bottom-0.5 right-0.5 font-pixel text-[11px] leading-none text-white mc-text-shadow font-mono-num">
          {count}
        </span>
      )}
    </div>
  );
});
