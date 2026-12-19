import { BlockId } from './blocks';
import type { ItemStack } from './crafting';

export const WITHER_MAX_HP = 300;
export const WITHER_PHASE2_HP_RATIO = 0.5;
export const WITHER_REGEN_PER_SEC = 1.0;
export const WITHER_PROJECTILE_DR_PHASE2 = 0.35;
export const WITHER_SPLASH_HEALING_MULTIPLIER = 1.5;
export const WITHER_EFFECT_DURATION_SEC = 8;

export type WitherPhase = 1 | 2;
export type WitherDamageSource = 'melee' | 'projectile' | 'splash_healing' | 'splash_harming' | 'explosion';

export interface WitherDamageResult {
  finalDamage: number;
  nextHp: number;
  phaseBefore: WitherPhase;
  phaseAfter: WitherPhase;
  enteredPhase2: boolean;
  blockedByArmor: boolean;
  defeated: boolean;
}

export interface WitherSummonMatch {
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  blocksToClear: Array<{ x: number; y: number; z: number }>;
}

export const WITHER_DEFEAT_REWARDS: readonly ItemStack[] = [
  { id: BlockId.NetherStar, count: 1 },
  { id: BlockId.Diamond, count: 4 },
  { id: BlockId.Emerald, count: 6 },
];

export function evaluateWitherPhase(hp: number, maxHp = WITHER_MAX_HP): WitherPhase {
  if (maxHp <= 0) return 2;
  return hp / maxHp <= WITHER_PHASE2_HP_RATIO ? 2 : 1;
}

/**
 * Pure two-phase Wither Boss damage calculation:
 * - Phase 1 (>50% HP): normal damage; Splash Healing deals 1.5x undead smite bonus.
 * - Phase 2 (<=50% HP): Wither Armor Shield reduces projectiles to 35% damage, rewarding melee & alchemy.
 */
export function computeWitherIncomingDamage(
  rawDamage: number,
  source: WitherDamageSource,
  currentHp: number,
  maxHp = WITHER_MAX_HP,
): WitherDamageResult {
  const safeRaw = Math.max(0, Number.isFinite(rawDamage) ? rawDamage : 0);
  const phaseBefore = evaluateWitherPhase(currentHp, maxHp);

  let multiplier = 1;
  let blockedByArmor = false;
  if (source === 'splash_healing') {
    multiplier = WITHER_SPLASH_HEALING_MULTIPLIER;
  } else if (source === 'projectile' && phaseBefore === 2) {
    multiplier = WITHER_PROJECTILE_DR_PHASE2;
    blockedByArmor = true;
  }

  const finalDamage = Math.max(safeRaw > 0 ? 1 : 0, Math.round(safeRaw * multiplier * 10) / 10);
  const nextHp = Math.max(0, currentHp - finalDamage);
  const phaseAfter = evaluateWitherPhase(nextHp, maxHp);

  return {
    finalDamage,
    nextHp,
    phaseBefore,
    phaseAfter,
    enteredPhase2: phaseBefore === 1 && phaseAfter === 2 && nextHp > 0,
    blockedByArmor,
    defeated: nextHp <= 0,
  };
}

export interface WitherVolleySpec {
  skullCount: number;
  spreadRad: number;
  cooldownSec: number;
  telegraphSec: number;
  projectileSpeed: number;
  idealDistance: number;
}

export function getWitherVolleySpec(phase: WitherPhase): WitherVolleySpec {
  if (phase === 2) {
    return {
      skullCount: 3,
      spreadRad: 0.16,
      cooldownSec: 1.55,
      telegraphSec: 0.45,
      projectileSpeed: 22,
      idealDistance: 8,
    };
  }
  return {
    skullCount: 1,
    spreadRad: 0,
    cooldownSec: 1.9,
    telegraphSec: 0.55,
    projectileSpeed: 19,
    idealDistance: 12,
  };
}

/**
 * Detects the classic Minecraft Wither summoning T-shape around a newly placed WitherSkeletonSkull
 * at (sx, sy, sz):
 *   Row y:     3x WitherSkeletonSkull (along X or Z axis)
 *   Row y - 1: 3x SoulSand (center + 2 arms)
 *   Row y - 2: 1x SoulSand (base stem)
 */
export function detectWitherSummonStructure(
  getBlock: (x: number, y: number, z: number) => BlockId,
  sx: number,
  sy: number,
  sz: number,
): WitherSummonMatch | null {
  if (getBlock(sx, sy, sz) !== BlockId.WitherSkeletonSkull) return null;

  const axes: Array<[number, number]> = [
    [1, 0],
    [0, 1],
  ];

  for (const [ax, az] of axes) {
    // Placed skull can be the left (-1), center (0), or right (+1) skull of the trio
    for (const offset of [-1, 0, 1]) {
      const cx = sx - ax * offset;
      const cz = sz - az * offset;

      const skullsOk =
        getBlock(cx - ax, sy, cz - az) === BlockId.WitherSkeletonSkull &&
        getBlock(cx, sy, cz) === BlockId.WitherSkeletonSkull &&
        getBlock(cx + ax, sy, cz + az) === BlockId.WitherSkeletonSkull;
      if (!skullsOk) continue;

      const armsOk =
        getBlock(cx - ax, sy - 1, cz - az) === BlockId.SoulSand &&
        getBlock(cx, sy - 1, cz) === BlockId.SoulSand &&
        getBlock(cx + ax, sy - 1, cz + az) === BlockId.SoulSand;
      if (!armsOk) continue;

      const stemOk = getBlock(cx, sy - 2, cz) === BlockId.SoulSand;
      if (!stemOk) continue;

      return {
        spawnX: cx + 0.5,
        spawnY: sy - 1,
        spawnZ: cz + 0.5,
        blocksToClear: [
          { x: cx - ax, y: sy, z: cz - az },
          { x: cx, y: sy, z: cz },
          { x: cx + ax, y: sy, z: cz + az },
          { x: cx - ax, y: sy - 1, z: cz - az },
          { x: cx, y: sy - 1, z: cz },
          { x: cx + ax, y: sy - 1, z: cz + az },
          { x: cx, y: sy - 2, z: cz },
        ],
      };
    }
  }

  return null;
}
