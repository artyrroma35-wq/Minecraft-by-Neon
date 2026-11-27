import { BlockId } from './blocks';

export type MobLootKind =
  | 'pig'
  | 'sheep'
  | 'cow'
  | 'chicken'
  | 'wolf'
  | 'horse'
  | 'villager'
  | 'zombie'
  | 'skeleton'
  | 'creeper'
  | 'spider'
  | 'blaze'
  | 'enderman'
  | 'wither_boss'
  | 'warden'
  | 'dolphin'
  | 'guardian'
  | 'piglin'
  | 'pillager'
  | 'evoker'
  | 'ravager';

export interface MobLootDrop {
  id: BlockId;
  count: number;
}

export interface LootRule {
  id: BlockId;
  min: number;
  max: number;
  /** Probability in (0, 1] that this entry rolls on mob death */
  chance: number;
}

export interface PickupFeedItem {
  uid: number;
  id: BlockId;
  count: number;
  targetSlots: number[];
  toBackpack: boolean;
  /** Remaining lifetime in seconds (starts at PICKUP_FEED_LIFETIME) */
  ttl: number;
}

export const PICKUP_MAGNET_RADIUS = 2.4;
export const PICKUP_ANIM_DURATION = 0.24;
export const PICKUP_FEED_LIFETIME = 2.2;
export const HOTBAR_PULSE_DURATION = 0.42;

export const MOB_LOOT_TABLES: Record<MobLootKind, readonly LootRule[]> = {
  pig: [{ id: BlockId.RawPorkchop, min: 1, max: 3, chance: 1.0 }],
  sheep: [
    { id: BlockId.WoolWhite, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.RawPorkchop, min: 1, max: 1, chance: 0.55 },
  ],
  cow: [
    { id: BlockId.RawBeef, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Leather, min: 1, max: 2, chance: 1.0 },
  ],
  chicken: [
    { id: BlockId.RawChicken, min: 1, max: 1, chance: 1.0 },
    { id: BlockId.Feather, min: 1, max: 2, chance: 1.0 },
  ],
  wolf: [
    { id: BlockId.Bone, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Leather, min: 1, max: 1, chance: 0.6 },
  ],
  horse: [
    { id: BlockId.Leather, min: 1, max: 2, chance: 1.0 },
  ],
  villager: [
    { id: BlockId.Emerald, min: 1, max: 2, chance: 1.0 },
  ],
  zombie: [
    { id: BlockId.RottenFlesh, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.IronIngot, min: 1, max: 1, chance: 0.2 },
  ],
  skeleton: [
    { id: BlockId.Bone, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Arrow, min: 1, max: 3, chance: 1.0 },
    { id: BlockId.Bow, min: 1, max: 1, chance: 0.12 },
  ],
  creeper: [
    { id: BlockId.Gunpowder, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Coal, min: 1, max: 1, chance: 0.25 },
  ],
  spider: [
    { id: BlockId.SpiderString, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Leather, min: 1, max: 1, chance: 0.35 },
  ],
  blaze: [
    { id: BlockId.BlazeRod, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Glowstone, min: 1, max: 1, chance: 0.45 },
  ],
  enderman: [
    { id: BlockId.EnderPearl, min: 1, max: 2, chance: 1.0 },
  ],
  wither_boss: [
    { id: BlockId.NetherStar, min: 1, max: 1, chance: 1.0 },
    { id: BlockId.GoldenApple, min: 2, max: 2, chance: 1.0 },
    { id: BlockId.Diamond, min: 4, max: 6, chance: 1.0 },
    { id: BlockId.Emerald, min: 6, max: 10, chance: 1.0 },
  ],
  warden: [
    { id: BlockId.SculkEchoShard, min: 3, max: 6, chance: 1.0 },
    { id: BlockId.Diamond, min: 4, max: 6, chance: 1.0 },
    { id: BlockId.SculkSensor, min: 1, max: 2, chance: 1.0 },
  ],
  dolphin: [
    { id: BlockId.RawFish, min: 1, max: 2, chance: 1.0 },
  ],
  guardian: [
    { id: BlockId.Prismarine, min: 2, max: 4, chance: 1.0 },
    { id: BlockId.SeaLantern, min: 1, max: 2, chance: 1.0 },
    { id: BlockId.Trident, min: 1, max: 1, chance: 0.85 },
    { id: BlockId.HeartOfTheSea, min: 1, max: 1, chance: 0.75 },
  ],
  piglin: [
    { id: BlockId.GoldIngot, min: 1, max: 3, chance: 1.0 },
    { id: BlockId.NetheriteScrap, min: 1, max: 1, chance: 0.35 },
  ],
  pillager: [
    { id: BlockId.Arrow, min: 2, max: 5, chance: 1.0 },
    { id: BlockId.Emerald, min: 1, max: 2, chance: 0.8 },
    { id: BlockId.Crossbow, min: 1, max: 1, chance: 0.35 },
    { id: BlockId.OminousBanner, min: 1, max: 1, chance: 0.45 },
  ],
  evoker: [
    { id: BlockId.TotemOfUndying, min: 1, max: 1, chance: 1.0 },
    { id: BlockId.Emerald, min: 3, max: 5, chance: 1.0 },
  ],
  ravager: [
    { id: BlockId.Saddle, min: 1, max: 1, chance: 1.0 },
    { id: BlockId.Emerald, min: 4, max: 7, chance: 1.0 },
    { id: BlockId.Diamond, min: 2, max: 3, chance: 1.0 },
  ],
};

export function isMobLootKind(kind: string): kind is MobLootKind {
  return Object.prototype.hasOwnProperty.call(MOB_LOOT_TABLES, kind);
}

/**
 * Rolls mob-specific item drops using the mob's loot table and an optional RNG for determinism.
 */
export function rollMobLoot(
  kind: MobLootKind,
  rng: () => number = Math.random,
): MobLootDrop[] {
  const rules = MOB_LOOT_TABLES[kind];
  const drops: MobLootDrop[] = [];

  for (const rule of rules) {
    const roll = rng();
    if (rule.chance < 1 && roll >= rule.chance) continue;
    const span = Math.max(0, rule.max - rule.min);
    const count = rule.min + Math.floor(rng() * (span + 1));
    if (count > 0) {
      drops.push({ id: rule.id, count });
    }
  }

  return drops;
}

export interface DropPickupArcInput {
  startX: number;
  startY: number;
  startZ: number;
  progress: number;
}

export interface DropPickupArcStep {
  x: number;
  y: number;
  z: number;
  progress: number;
  scale: number;
  shadowScale: number;
  spinBoost: number;
  completed: boolean;
}

/**
 * Pure solver for the 3D magnetic-suck pickup arc when the player walks over a dropped item.
 * Lifts the item in a crisp parabolic curve into the player's torso while spinning and shrinking.
 */
export function stepDropPickupAnimation(
  input: DropPickupArcInput,
  playerX: number,
  playerY: number,
  playerZ: number,
  dt: number,
): DropPickupArcStep {
  const nextProgress = Math.min(1, input.progress + dt / PICKUP_ANIM_DURATION);
  // Smooth ease-in-out curve biased toward brisk arrival into chest
  const ease = nextProgress * nextProgress * (2.2 - 1.2 * nextProgress);
  const targetY = playerY + 0.92;
  const arcLift = Math.sin(nextProgress * Math.PI) * 0.42;

  const x = input.startX + (playerX - input.startX) * ease;
  const y = input.startY + (targetY - input.startY) * ease + arcLift;
  const z = input.startZ + (playerZ - input.startZ) * ease;

  const scale = Math.max(0.22, 1 - nextProgress * 0.78);
  const shadowScale = Math.max(0, 1 - nextProgress * 1.4);
  const spinBoost = 2.4 + nextProgress * 14.0;

  return {
    x,
    y,
    z,
    progress: nextProgress,
    scale,
    shadowScale,
    spinBoost,
    completed: nextProgress >= 1,
  };
}

/**
 * Updates the HUD pickup feed, coalescing consecutive pickups of the same item within a brief window.
 */
export function recordPickupFeedItem(
  feed: readonly PickupFeedItem[],
  id: BlockId,
  count: number,
  targetSlots: number[],
  uid: number,
  hotbarSize = 9,
  maxEntries = 4,
): PickupFeedItem[] {
  const toBackpack = targetSlots.length > 0 && targetSlots.every((s) => s >= hotbarSize);
  const next = feed.map((item) => ({ ...item, targetSlots: [...item.targetSlots] }));

  // Coalesce with the most recent identical item if it's still fresh (> 1.4s left)
  const existingIdx = next.findIndex(
    (item) => item.id === id && item.ttl > PICKUP_FEED_LIFETIME - 0.8,
  );
  if (existingIdx >= 0) {
    const existing = next[existingIdx];
    existing.count += count;
    existing.ttl = PICKUP_FEED_LIFETIME;
    existing.toBackpack = existing.toBackpack && toBackpack;
    for (const slotIdx of targetSlots) {
      if (!existing.targetSlots.includes(slotIdx)) existing.targetSlots.push(slotIdx);
    }
    return next;
  }

  next.push({
    uid,
    id,
    count,
    targetSlots: [...targetSlots],
    toBackpack,
    ttl: PICKUP_FEED_LIFETIME,
  });

  if (next.length > maxEntries) {
    next.splice(0, next.length - maxEntries);
  }
  return next;
}
