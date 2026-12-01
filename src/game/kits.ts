import { BlockId } from './blocks';

export type StarterKitId = 'miner' | 'builder' | 'knight' | 'redstone';

export interface KitItemGrant {
  itemId: BlockId;
  count: number;
}

export interface StarterKitMeta {
  id: StarterKitId;
  labelRu: string;
  descriptionRu: string;
  accentColor: string;
  items: readonly KitItemGrant[];
}

export const STARTER_KITS: Record<StarterKitId, StarterKitMeta> = {
  miner: {
    id: 'miner',
    labelRu: 'Набор шахтёра',
    descriptionRu: 'Алмазная кирка, факелы, лестницы, еда и ведро воды',
    accentColor: '#38bdf8',
    items: [
      { itemId: BlockId.DiamondPickaxe, count: 1 },
      { itemId: BlockId.Torch, count: 32 },
      { itemId: BlockId.Ladder, count: 16 },
      { itemId: BlockId.CookedPorkchop, count: 12 },
      { itemId: BlockId.WaterBucket, count: 1 },
      { itemId: BlockId.Cobblestone, count: 32 },
    ],
  },
  builder: {
    id: 'builder',
    labelRu: 'Набор строителя',
    descriptionRu: 'Дубовые доски, кирпичи, стекло, фонари, брёвна и лестницы',
    accentColor: '#fbbf24',
    items: [
      { itemId: BlockId.OakPlanks, count: 64 },
      { itemId: BlockId.OakLog, count: 32 },
      { itemId: BlockId.Bricks, count: 64 },
      { itemId: BlockId.Glass, count: 32 },
      { itemId: BlockId.Lantern, count: 16 },
      { itemId: BlockId.OakStairs, count: 24 },
    ],
  },
  knight: {
    id: 'knight',
    labelRu: 'Набор рыцаря',
    descriptionRu: 'Незеритовый меч, лук со стрелами, щит, тотем и золотые яблоки',
    accentColor: '#f87171',
    items: [
      { itemId: BlockId.NetheriteSword, count: 1 },
      { itemId: BlockId.Bow, count: 1 },
      { itemId: BlockId.Arrow, count: 32 },
      { itemId: BlockId.Shield, count: 1 },
      { itemId: BlockId.TotemOfUndying, count: 1 },
      { itemId: BlockId.GoldenApple, count: 4 },
    ],
  },
  redstone: {
    id: 'redstone',
    labelRu: 'Набор инженера',
    descriptionRu: 'Редстоун, рычаги, поршни, лампы, рельсы и вагонетка',
    accentColor: '#ef4444',
    items: [
      { itemId: BlockId.RedstoneDust, count: 32 },
      { itemId: BlockId.LeverOff, count: 8 },
      { itemId: BlockId.Piston, count: 8 },
      { itemId: BlockId.RedstoneLampOff, count: 8 },
      { itemId: BlockId.PoweredRail, count: 16 },
      { itemId: BlockId.Minecart, count: 2 },
    ],
  },
};

export const STARTER_KIT_LIST: readonly StarterKitMeta[] = [
  STARTER_KITS.miner,
  STARTER_KITS.builder,
  STARTER_KITS.knight,
  STARTER_KITS.redstone,
];

const KIT_ALIASES: Record<string, StarterKitId> = {
  miner: 'miner',
  mine: 'miner',
  шахтер: 'miner',
  шахтёр: 'miner',
  builder: 'builder',
  build: 'builder',
  строитель: 'builder',
  knight: 'knight',
  warrior: 'knight',
  pvp: 'knight',
  рыцарь: 'knight',
  воин: 'knight',
  redstone: 'redstone',
  engineer: 'redstone',
  редстоун: 'redstone',
  инженер: 'redstone',
};

export function parseStarterKitId(raw: string | undefined): StarterKitId | null {
  if (!raw) return null;
  return KIT_ALIASES[raw.trim().toLowerCase()] ?? null;
}
