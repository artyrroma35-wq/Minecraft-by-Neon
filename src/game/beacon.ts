import { BlockId, isBlockOpaque } from './blocks';

export type BeaconEffectId = 'speed' | 'haste' | 'jump_boost' | 'regeneration';

export interface BeaconEffectDef {
  id: BeaconEffectId;
  label: string;
  description: string;
  minTier: number;
  accent: string;
}

export const BEACON_EFFECTS: readonly BeaconEffectDef[] = [
  {
    id: 'speed',
    label: 'Swiftness',
    description: '+32% movement & sprint speed within beacon aura',
    minTier: 1,
    accent: '#38bdf8',
  },
  {
    id: 'haste',
    label: 'Haste',
    description: '+45% faster block mining speed within beacon aura',
    minTier: 1,
    accent: '#facc15',
  },
  {
    id: 'jump_boost',
    label: 'Jump Boost',
    description: '+35% jump height for effortless ledge climbing',
    minTier: 2,
    accent: '#4ade80',
  },
  {
    id: 'regeneration',
    label: 'Regeneration',
    description: 'Continuous passive health restoration near your base',
    minTier: 3,
    accent: '#f472b6',
  },
];

export function isBeaconBaseBlock(id: BlockId): boolean {
  return (
    id === BlockId.IronBlock ||
    id === BlockId.GoldBlock ||
    id === BlockId.DiamondBlock ||
    id === BlockId.EmeraldBlock
  );
}

/**
 * Checks if the beacon has an unobstructed column to the sky above it
 * (transparent blocks like Glass, Water, Leaves, or Air allow the sky beam through).
 */
export function hasBeaconSkyAccess(
  getBlock: (x: number, y: number, z: number) => BlockId,
  bx: number,
  by: number,
  bz: number,
  maxHeight = 64,
): boolean {
  for (let y = by + 1; y < maxHeight; y++) {
    const id = getBlock(bx, y, bz);
    if (id !== BlockId.Air && isBlockOpaque(id)) {
      return false;
    }
  }
  return true;
}

/**
 * Computes Beacon pyramid tier (0..4):
 * - Tier 0: No precious base block directly beneath the Beacon
 * - Tier 1: At least 1 precious block directly beneath (y - 1) -> radius 26
 * - Tier 2: Full 3x3 precious layer at y - 1 -> radius 38
 * - Tier 3: Full 3x3 at y - 1 AND 5x5 at y - 2 -> radius 52
 * - Tier 4: Full 3x3 + 5x5 + 7x7 pyramid -> radius 68
 */
export function computeBeaconPyramidTier(
  getBlock: (x: number, y: number, z: number) => BlockId,
  bx: number,
  by: number,
  bz: number,
): number {
  if (by <= 1) return 0;
  if (!isBeaconBaseBlock(getBlock(bx, by - 1, bz))) {
    return 0;
  }

  let tier = 1;
  for (let layer = 1; layer <= 3; layer++) {
    const y = by - layer;
    if (y < 1) break;
    let fullLayer = true;
    for (let dz = -layer; dz <= layer && fullLayer; dz++) {
      for (let dx = -layer; dx <= layer; dx++) {
        if (!isBeaconBaseBlock(getBlock(bx + dx, y, bz + dz))) {
          fullLayer = false;
          break;
        }
      }
    }
    if (!fullLayer) break;
    tier = layer + 1;
  }
  return tier;
}

export function getBeaconRadius(tier: number): number {
  if (tier <= 0) return 0;
  if (tier === 1) return 26;
  if (tier === 2) return 38;
  if (tier === 3) return 52;
  return 68;
}

export function isBeaconEffectUnlocked(effect: BeaconEffectId, tier: number): boolean {
  const def = BEACON_EFFECTS.find((e) => e.id === effect);
  if (!def) return false;
  return tier >= def.minTier;
}
