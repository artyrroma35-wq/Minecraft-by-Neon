import { BlockId, ITEMS } from './blocks';
import { type BlueprintId, parseBlueprintId, parseTerraformingBlock } from './builderTools';
import { type DifficultyId, parseDifficultyToken } from './difficulty';
import { getMaxDurability, type StatusEffectId } from './enchanting';
import { type GameRuleId, parseGameRuleBool, parseGameRuleName } from './gamerules';
import type { InventorySlot, ItemStack } from './crafting';
import { RU_ITEM_NAMES } from './i18n';
import { parseStarterKitId, type StarterKitId } from './kits';
import { type ColorGradeId, parseColorGradeToken } from './neoRemaster';
import type { ShaderMode } from './shaderPack';
import { clampEffectDuration, parseStatusEffectToken, STATUS_EFFECT_META } from './statusEffects';

// ============================================================================
// 1. DEEP CAVES, SCULK VIBRATIONS & WARDEN ACOUSTIC SUPER-BOSS
// ============================================================================

export type VibrationKind = 'step' | 'sprint' | 'mine' | 'place' | 'projectile' | 'explosion';

export interface WardenAcousticState {
  anger: number; // 0..100
  lastVibration: { x: number; y: number; z: number } | null;
  sonicCooldown: number;
  darknessCooldown: number;
  spawned: boolean;
}

export function createWardenAcousticState(): WardenAcousticState {
  return {
    anger: 0,
    lastVibration: null,
    sonicCooldown: 0,
    darknessCooldown: 0,
    spawned: false,
  };
}

/**
 * Computes vibration loudness (0..45) for Sculk Sensors and the blind Warden.
 * Sneaking footsteps are completely silent!
 */
export function getVibrationLoudness(kind: VibrationKind, sneaking: boolean): number {
  if (kind === 'step' && sneaking) return 0;
  switch (kind) {
    case 'step':
      return 12;
    case 'sprint':
      return 26;
    case 'mine':
      return 30;
    case 'place':
      return 22;
    case 'projectile':
      return 28;
    case 'explosion':
      return 45;
  }
}

export function stepWardenAcousticAlert(
  state: WardenAcousticState,
  vibrationPos: { x: number; y: number; z: number } | null,
  kind: VibrationKind | null,
  sneaking: boolean,
  dt: number,
): { triggeredWardenSummon: boolean; angerDelta: number } {
  let angerDelta = 0;
  if (vibrationPos && kind) {
    const loudness = getVibrationLoudness(kind, sneaking);
    if (loudness > 0) {
      state.anger = Math.min(100, state.anger + loudness);
      state.lastVibration = { ...vibrationPos };
      angerDelta = loudness;
    }
  } else {
    state.anger = Math.max(0, state.anger - dt * 6);
  }
  state.sonicCooldown = Math.max(0, state.sonicCooldown - dt);
  state.darknessCooldown = Math.max(0, state.darknessCooldown - dt);

  let triggeredWardenSummon = false;
  if (state.anger >= 80 && !state.spawned) {
    state.spawned = true;
    triggeredWardenSummon = true;
  }
  return { triggeredWardenSummon, angerDelta };
}

/**
 * Warden Sonic Boom ignores regular armor somewhat (piercing acoustic shockwave).
 */
export function computeSonicBoomDamage(distance: number, armorDefense: number): number {
  if (distance > 18) return 0;
  const falloff = Math.max(0.5, 1 - distance / 26);
  const raw = 10 * falloff;
  // Pierces 65% of normal armor
  const effectiveMitigation = Math.min(0.35, (armorDefense / 20) * 0.35);
  return Math.max(2, Math.round(raw * (1 - effectiveMitigation)));
}

// ============================================================================
// 2. UPDATE AQUATIC: CONDUIT POWER & TRIDENT LOYALTY / CHANNELING
// ============================================================================

export interface ConduitCheckResult {
  active: boolean;
  frameBlocks: number;
  range: number;
  submerged: boolean;
}

export function computeConduitPower(
  getBlock: (x: number, y: number, z: number) => BlockId,
  cx: number,
  cy: number,
  cz: number,
): ConduitCheckResult {
  let waterCount = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        if (getBlock(cx + dx, cy + dy, cz + dz) === BlockId.Water) {
          waterCount++;
        }
      }
    }
  }
  const submerged = waterCount >= 6;
  let frameBlocks = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ringDist = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
        if (ringDist !== 2) continue;
        const b = getBlock(cx + dx, cy + dy, cz + dz);
        if (b === BlockId.Prismarine || b === BlockId.SeaLantern) {
          frameBlocks++;
        }
      }
    }
  }
  const active = submerged && frameBlocks >= 8;
  const range = active ? Math.min(48, 16 + Math.floor(frameBlocks / 2) * 2) : 0;
  return { active, frameBlocks, range, submerged };
}

export function computeTridentThrow(
  dirX: number,
  dirY: number,
  dirZ: number,
  inWater: boolean,
): { vx: number; vy: number; vz: number; damage: number } {
  const len = Math.hypot(dirX, dirY, dirZ) || 1;
  const speed = inWater ? 26 : 30;
  return {
    vx: (dirX / len) * speed,
    vy: (dirY / len) * speed + 1.8,
    vz: (dirZ / len) * speed,
    damage: 11,
  };
}

export function shouldTriggerChannelingLightning(
  weather: 'clear' | 'rain' | 'snow',
  dimension: 'overworld' | 'nether' | 'end',
): boolean {
  return dimension === 'overworld' && weather === 'rain';
}

// ============================================================================
// 3. NETHERITE SMITHING TABLE, LAVA-PROOF GEAR & PIGLIN BARTERING
// ============================================================================

const DIAMOND_TO_NETHERITE_MAP: Partial<Record<BlockId, BlockId>> = {
  [BlockId.DiamondPickaxe]: BlockId.NetheritePickaxe,
  [BlockId.DiamondSword]: BlockId.NetheriteSword,
  [BlockId.DiamondAxe]: BlockId.NetheriteAxe,
  [BlockId.DiamondShovel]: BlockId.NetheriteShovel,
  [BlockId.DiamondHelmet]: BlockId.NetheriteHelmet,
  [BlockId.DiamondChestplate]: BlockId.NetheriteChestplate,
  [BlockId.DiamondLeggings]: BlockId.NetheriteLeggings,
  [BlockId.DiamondBoots]: BlockId.NetheriteBoots,
};

export function isDiamondUpgradeable(id: BlockId): boolean {
  return DIAMOND_TO_NETHERITE_MAP[id] !== undefined;
}

/**
 * Upgrades any Diamond tool or armor piece with a Netherite Ingot on a Smithing Table,
 * preserving all enchantments and custom anvil names while scaling durability to Netherite!
 */
export function getSmithingUpgradeResult(
  baseStack: ItemStack | null,
  materialId: BlockId | null,
): ItemStack | null {
  if (!baseStack || materialId !== BlockId.NetheriteIngot) return null;
  const targetId = DIAMOND_TO_NETHERITE_MAP[baseStack.id];
  if (!targetId) return null;
  const nextMaxDur = getMaxDurability(targetId);
  return {
    id: targetId,
    count: 1,
    durability: nextMaxDur > 0 ? nextMaxDur : undefined,
    enchants: baseStack.enchants ? { ...baseStack.enchants } : undefined,
    customName: baseStack.customName,
  };
}

export function isLavaProofItem(id: BlockId): boolean {
  return (
    id === BlockId.AncientDebris ||
    id === BlockId.NetheriteScrap ||
    id === BlockId.NetheriteIngot ||
    id === BlockId.NetheriteBlock ||
    id === BlockId.NetheritePickaxe ||
    id === BlockId.NetheriteSword ||
    id === BlockId.NetheriteAxe ||
    id === BlockId.NetheriteShovel ||
    id === BlockId.NetheriteHelmet ||
    id === BlockId.NetheriteChestplate ||
    id === BlockId.NetheriteLeggings ||
    id === BlockId.NetheriteBoots
  );
}

const PIGLIN_BARTER_TABLE: ReadonlyArray<{ id: BlockId; min: number; max: number; weight: number }> = [
  { id: BlockId.EnderPearl, min: 2, max: 4, weight: 14 },
  { id: BlockId.Obsidian, min: 2, max: 4, weight: 16 },
  { id: BlockId.PotionFireRes, min: 1, max: 1, weight: 12 },
  { id: BlockId.Quartz, min: 4, max: 10, weight: 18 },
  { id: BlockId.Arrow, min: 8, max: 16, weight: 14 },
  { id: BlockId.Blackstone, min: 8, max: 16, weight: 14 },
  { id: BlockId.NetheriteScrap, min: 1, max: 1, weight: 5 },
  { id: BlockId.BlazeRod, min: 1, max: 2, weight: 7 },
];

export function rollPiglinBarter(rng: () => number = Math.random): { id: BlockId; count: number } {
  const totalWeight = PIGLIN_BARTER_TABLE.reduce((acc, e) => acc + e.weight, 0);
  let pick = rng() * totalWeight;
  for (const entry of PIGLIN_BARTER_TABLE) {
    pick -= entry.weight;
    if (pick <= 0) {
      const span = entry.max - entry.min + 1;
      const count = entry.min + Math.floor(rng() * span);
      return { id: entry.id, count };
    }
  }
  return { id: BlockId.Obsidian, count: 2 };
}

// ============================================================================
// 5. PILLAGER RAIDS, TOTEM OF UNDYING & HERO OF THE VILLAGE
// ============================================================================

export type RaidMobKind = 'pillager' | 'evoker' | 'ravager';

export interface RaidState {
  active: boolean;
  wave: number;
  maxWaves: number;
  remainingInWave: number;
  totalInWave: number;
  victoryBannerTimer: number;
  center: { x: number; z: number };
}

export function createRaidState(centerX = 0, centerZ = 0): RaidState {
  return {
    active: false,
    wave: 0,
    maxWaves: 3,
    remainingInWave: 0,
    totalInWave: 0,
    victoryBannerTimer: 0,
    center: { x: centerX, z: centerZ },
  };
}

export function getRaidWaveMobs(wave: number): RaidMobKind[] {
  if (wave <= 1) {
    return ['pillager', 'pillager', 'pillager'];
  }
  if (wave === 2) {
    return ['pillager', 'pillager', 'pillager', 'evoker'];
  }
  return ['pillager', 'pillager', 'evoker', 'ravager'];
}

export function startRaidState(centerX: number, centerZ: number): {
  state: RaidState;
  spawnMobs: RaidMobKind[];
} {
  const spawnMobs = getRaidWaveMobs(1);
  return {
    state: {
      active: true,
      wave: 1,
      maxWaves: 3,
      remainingInWave: spawnMobs.length,
      totalInWave: spawnMobs.length,
      victoryBannerTimer: 0,
      center: { x: centerX, z: centerZ },
    },
    spawnMobs,
  };
}

export function advanceRaidOnMobKilled(state: RaidState): {
  nextWaveMobs: RaidMobKind[];
  raidVictory: boolean;
} {
  if (!state.active) return { nextWaveMobs: [], raidVictory: false };
  state.remainingInWave = Math.max(0, state.remainingInWave - 1);
  if (state.remainingInWave > 0) {
    return { nextWaveMobs: [], raidVictory: false };
  }
  if (state.wave < state.maxWaves) {
    state.wave += 1;
    const nextWaveMobs = getRaidWaveMobs(state.wave);
    state.remainingInWave = nextWaveMobs.length;
    state.totalInWave = nextWaveMobs.length;
    return { nextWaveMobs, raidVictory: false };
  }
  state.active = false;
  state.victoryBannerTimer = 8;
  return { nextWaveMobs: [], raidVictory: true };
}

/**
 * Checks if player holds a Totem of Undying in selected hotbar slot, offhand, or hotbar,
 * consumes 1 Totem and prevents death!
 */
export function tryConsumeTotemOfUndying(
  inventory: InventorySlot[],
  selectedSlot: number,
  offhandItem: ItemStack | null,
): { saved: boolean; nextOffhand: ItemStack | null; consumedFrom: 'offhand' | 'mainhand' | 'hotbar' | null } {
  if (offhandItem && offhandItem.id === BlockId.TotemOfUndying && offhandItem.count > 0) {
    const rem = offhandItem.count - 1;
    return {
      saved: true,
      nextOffhand: rem > 0 ? { ...offhandItem, count: rem } : null,
      consumedFrom: 'offhand',
    };
  }
  const held = inventory[selectedSlot];
  if (held && held.id === BlockId.TotemOfUndying && held.count > 0) {
    held.count -= 1;
    if (held.count <= 0) inventory[selectedSlot] = null;
    return { saved: true, nextOffhand: offhandItem, consumedFrom: 'mainhand' };
  }
  // Also rescue if carried anywhere in hotbar (0..8) for smooth UX
  for (let i = 0; i < Math.min(9, inventory.length); i++) {
    const slot = inventory[i];
    if (slot && slot.id === BlockId.TotemOfUndying && slot.count > 0) {
      slot.count -= 1;
      if (slot.count <= 0) inventory[i] = null;
      return { saved: true, nextOffhand: offhandItem, consumedFrom: 'hotbar' };
    }
  }
  return { saved: false, nextOffhand: offhandItem, consumedFrom: null };
}

export function applyHeroDiscount(baseCost: number, hasHeroEffect: boolean): number {
  if (!hasHeroEffect) return baseCost;
  return Math.max(1, Math.floor(baseCost * 0.65));
}

// ============================================================================
// 6. SLASH COMMAND CONSOLE & WORLD MAP WAYPOINTS
// ============================================================================

export type ParsedCommand =
  | { type: 'help' }
  | { type: 'seed' }
  | { type: 'heal' }
  | { type: 'spawn' }
  | { type: 'clear' }
  | { type: 'tp'; x: number; y: number; z: number }
  | { type: 'give'; itemId: BlockId; count: number }
  | { type: 'time'; preset: 'day' | 'sunset' | 'night' | 'dawn' }
  | { type: 'weather'; weather: 'clear' | 'rain' | 'snow' }
  | { type: 'gamemode'; mode: 'survival' | 'creative' }
  | { type: 'difficulty'; difficulty: DifficultyId }
  | { type: 'gamerule'; rule: GameRuleId; value?: boolean }
  | { type: 'effect'; effect: StatusEffectId | 'clear'; durationSec?: number }
  | { type: 'build'; blueprint: BlueprintId }
  | { type: 'fill'; blockId: BlockId; radius: number }
  | { type: 'sphere'; blockId: BlockId; radius: number; hollow: boolean }
  | { type: 'pyramid'; blockId: BlockId; radius: number; hollow: boolean }
  | { type: 'shader'; mode: ShaderMode }
  | { type: 'grade'; grade: ColorGradeId }
  | { type: 'kit'; kitId: StarterKitId }
  | { type: 'worldinfo' }
  | { type: 'undo' }
  | { type: 'xp'; levels: number }
  | { type: 'summon'; mob: string }
  | { type: 'raid' }
  | { type: 'locate'; structure: string }
  | { type: 'dim'; dimension: 'overworld' | 'nether' | 'end' }
  | { type: 'waypoint'; name: string }
  | { type: 'dungeon'; teleport: boolean }
  | { type: 'wither' }
  | { type: 'brew' }
  | { type: 'error'; message: string };

function normalizeSlug(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[\s\-]+/g, '_');
}

export function findItemIdByQuery(query: string): BlockId | null {
  const q = normalizeSlug(query);
  if (!q) return null;
  const asNum = Number(q);
  if (Number.isInteger(asNum) && ITEMS[asNum as BlockId]) {
    return asNum as BlockId;
  }
  // Exact match on BlockId enum key, English name, or Russian name
  for (const [key, val] of Object.entries(BlockId)) {
    if (typeof val !== 'number' || val === BlockId.Air) continue;
    const enumSlug = normalizeSlug(key.replace(/([a-z])([A-Z])/g, '$1_$2'));
    const enSlug = normalizeSlug(ITEMS[val as BlockId]?.name ?? '');
    const ruSlug = normalizeSlug(RU_ITEM_NAMES[val as BlockId] ?? '');
    if (enumSlug === q || enSlug === q || ruSlug === q) {
      return val as BlockId;
    }
  }
  // Substring fallback
  for (const [key, val] of Object.entries(BlockId)) {
    if (typeof val !== 'number' || val === BlockId.Air) continue;
    const enumSlug = normalizeSlug(key.replace(/([a-z])([A-Z])/g, '$1_$2'));
    const enSlug = normalizeSlug(ITEMS[val as BlockId]?.name ?? '');
    const ruSlug = normalizeSlug(RU_ITEM_NAMES[val as BlockId] ?? '');
    if (enumSlug.includes(q) || enSlug.includes(q) || ruSlug.includes(q)) {
      return val as BlockId;
    }
  }
  return null;
}

export function parseChatCommand(raw: string): ParsedCommand | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  const parts = trimmed.slice(1).split(/\s+/).filter(Boolean);
  const cmd = (parts[0] ?? '').toLowerCase();

  switch (cmd) {
    case 'help':
    case '?':
      return { type: 'help' };

    case 'seed':
    case 'сид':
      return { type: 'seed' };

    case 'heal':
    case 'лечение':
      return { type: 'heal' };

    case 'spawn':
    case 'спавн':
      return { type: 'spawn' };

    case 'clear':
    case 'очистить':
      return { type: 'clear' };

    case 'day':
    case 'день':
      return { type: 'time', preset: 'day' };

    case 'night':
    case 'ночь':
      return { type: 'time', preset: 'night' };

    case 'tp':
    case 'teleport': {
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        return { type: 'error', message: 'Использование: /tp <x> <y> <z>' };
      }
      return { type: 'tp', x, y: Math.max(2, Math.min(60, y)), z };
    }

    case 'give': {
      if (!parts[1]) {
        return { type: 'error', message: 'Использование: /give <предмет> [количество]' };
      }
      const itemId = findItemIdByQuery(parts[1]);
      if (!itemId) {
        return { type: 'error', message: `Предмет «${parts[1]}» не найден.` };
      }
      const rawCount = parts[2] ? Number(parts[2]) : 1;
      const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(64, Math.floor(rawCount))) : 1;
      return { type: 'give', itemId, count };
    }

    case 'time': {
      const arg = (parts[1] ?? '').toLowerCase();
      if (arg === 'day' || arg === 'день') return { type: 'time', preset: 'day' };
      if (arg === 'sunset' || arg === 'закат') return { type: 'time', preset: 'sunset' };
      if (arg === 'night' || arg === 'ночь') return { type: 'time', preset: 'night' };
      if (arg === 'dawn' || arg === 'рассвет') return { type: 'time', preset: 'dawn' };
      return { type: 'error', message: 'Использование: /time <day|sunset|night|dawn>' };
    }

    case 'weather': {
      const arg = (parts[1] ?? '').toLowerCase();
      if (arg === 'clear' || arg === 'ясно') return { type: 'weather', weather: 'clear' };
      if (arg === 'rain' || arg === 'дождь') return { type: 'weather', weather: 'rain' };
      if (arg === 'snow' || arg === 'снег') return { type: 'weather', weather: 'snow' };
      return { type: 'error', message: 'Использование: /weather <clear|rain|snow>' };
    }

    case 'gamemode':
    case 'gm': {
      const arg = (parts[1] ?? '').toLowerCase();
      if (arg === 'creative' || arg === 'c' || arg === '1' || arg === 'творческий') {
        return { type: 'gamemode', mode: 'creative' };
      }
      if (arg === 'survival' || arg === 's' || arg === '0' || arg === 'выживание') {
        return { type: 'gamemode', mode: 'survival' };
      }
      return { type: 'error', message: 'Использование: /gamemode <survival|creative>' };
    }

    case 'difficulty':
    case 'diff':
    case 'сложность': {
      const diff = parseDifficultyToken(parts[1]);
      if (diff) return { type: 'difficulty', difficulty: diff };
      return {
        type: 'error',
        message: 'Использование: /difficulty <peaceful|easy|normal|hard>',
      };
    }

    case 'gamerule':
    case 'gr':
    case 'правило': {
      const rule = parseGameRuleName(parts[1]);
      if (!rule) {
        return {
          type: 'error',
          message: 'Использование: /gamerule <keepInventory|doDaylightCycle|doWeatherCycle|doMobSpawning> [true|false]',
        };
      }
      if (parts[2] === undefined) {
        return { type: 'gamerule', rule };
      }
      const val = parseGameRuleBool(parts[2]);
      if (val === null) {
        return {
          type: 'error',
          message: `Неверное значение «${parts[2]}». Используйте true/false (или вкл/выкл).`,
        };
      }
      return { type: 'gamerule', rule, value: val };
    }

    case 'summon': {
      const mob = (parts[1] ?? '').toLowerCase();
      if (!mob) {
        return {
          type: 'error',
          message: 'Использование: /summon <warden|dolphin|guardian|piglin|pillager|evoker|ravager|zombie|creeper|enderman|horse>',
        };
      }
      return { type: 'summon', mob };
    }

    case 'raid':
      return { type: 'raid' };

    case 'locate': {
      const structure = (parts[1] ?? 'all').toLowerCase();
      return { type: 'locate', structure };
    }

    case 'dim':
    case 'dimension': {
      const arg = (parts[1] ?? '').toLowerCase();
      if (arg === 'overworld' || arg === 'мир') return { type: 'dim', dimension: 'overworld' };
      if (arg === 'nether' || arg === 'незер' || arg === 'ад') return { type: 'dim', dimension: 'nether' };
      if (arg === 'end' || arg === 'энд' || arg === 'край') return { type: 'dim', dimension: 'end' };
      return { type: 'error', message: 'Использование: /dim <overworld|nether|end>' };
    }

    case 'effect':
    case 'эффект': {
      const target = parseStatusEffectToken(parts[1]);
      if (!target) {
        return {
          type: 'error',
          message: 'Использование: /effect <speed|regen|fireres|nightvision|jump|clear> [сек]',
        };
      }
      if (target === 'clear') {
        return { type: 'effect', effect: 'clear' };
      }
      const rawSec = parts[2] ? Number(parts[2]) : undefined;
      const durationSec = clampEffectDuration(rawSec, STATUS_EFFECT_META[target].defaultDurationSec);
      return { type: 'effect', effect: target, durationSec };
    }

    case 'build':
    case 'построить': {
      const bp = parseBlueprintId(parts[1]);
      if (!bp) {
        return {
          type: 'error',
          message:
            'Использование: /build <house|tower|bridge|portal|farm|castle|lighthouse|mansion|pagoda|observatory>',
        };
      }
      return { type: 'build', blueprint: bp };
    }

    case 'fill':
    case 'заполнить': {
      const blockId = parseTerraformingBlock(parts[1]);
      if (blockId === null) {
        return {
          type: 'error',
          message: 'Использование: /fill <stone|glass|oak|bricks|air|...> [радиус 1-10]',
        };
      }
      const rawR = parts[2] ? Number(parts[2]) : 4;
      const radius = Number.isFinite(rawR) ? Math.max(1, Math.min(10, Math.round(rawR))) : 4;
      return { type: 'fill', blockId, radius };
    }

    case 'sphere':
    case 'сфера': {
      const blockId = parseTerraformingBlock(parts[1]);
      if (blockId === null) {
        return {
          type: 'error',
          message: 'Использование: /sphere <glass|stone|gold|air|...> [радиус 2-9] [hollow]',
        };
      }
      const rawR = parts[2] ? Number(parts[2]) : 4;
      const radius = Number.isFinite(rawR) ? Math.max(2, Math.min(9, Math.round(rawR))) : 4;
      const hollowFlag = (parts[3] ?? '').toLowerCase();
      const hollow = hollowFlag === 'hollow' || hollowFlag === 'полая' || hollowFlag === 'h';
      return { type: 'sphere', blockId, radius, hollow };
    }

    case 'pyramid':
    case 'пирамида': {
      const blockId = parseTerraformingBlock(parts[1]);
      if (blockId === null) {
        return {
          type: 'error',
          message: 'Использование: /pyramid <sand|stone|gold|bricks|...> [радиус 2-10] [hollow]',
        };
      }
      const rawR = parts[2] ? Number(parts[2]) : 5;
      const radius = Number.isFinite(rawR) ? Math.max(2, Math.min(10, Math.round(rawR))) : 5;
      const hollowFlag = (parts[3] ?? '').toLowerCase();
      const hollow = hollowFlag === 'hollow' || hollowFlag === 'полая' || hollowFlag === 'h';
      return { type: 'pyramid', blockId, radius, hollow };
    }

    case 'shader':
    case 'шейдер':
    case 'шейдеры': {
      const arg = (parts[1] ?? '').toLowerCase();
      if (arg === 'off' || arg === 'выкл' || arg === '0') return { type: 'shader', mode: 'off' };
      if (arg === 'standard' || arg === 'bsl' || arg === '1') return { type: 'shader', mode: 'standard' };
      if (arg === 'vibrant' || arg === 'v' || arg === '2') return { type: 'shader', mode: 'vibrant' };
      if (arg === 'neo' || arg === 'нео' || arg === '3') return { type: 'shader', mode: 'neo' };
      if (arg === 'v2' || arg === 'ultra' || arg === '4') return { type: 'shader', mode: 'v2' };
      return { type: 'error', message: 'Использование: /shader <off|standard|vibrant|neo>' };
    }

    case 'grade':
    case 'lut':
    case 'фильтр': {
      const grade = parseColorGradeToken(parts[1]);
      if (!grade) {
        return { type: 'error', message: 'Использование: /grade <neo|golden|nordic|retro>' };
      }
      return { type: 'grade', grade };
    }

    case 'kit':
    case 'набор': {
      const kitId = parseStarterKitId(parts[1]);
      if (!kitId) {
        return {
          type: 'error',
          message: 'Использование: /kit <miner|builder|knight|redstone> (или шахтёр/строитель/рыцарь/инженер)',
        };
      }
      return { type: 'kit', kitId };
    }

    case 'worldinfo':
    case 'info':
    case 'мир':
      return { type: 'worldinfo' };

    case 'undo':
    case 'отмена':
      return { type: 'undo' };

    case 'xp':
    case 'опыт': {
      const raw = parts[1] ? Number(parts[1]) : 5;
      if (!Number.isFinite(raw)) {
        return { type: 'error', message: 'Использование: /xp <уровни> (например /xp 5)' };
      }
      const levels = Math.max(1, Math.min(100, Math.round(raw)));
      return { type: 'xp', levels };
    }

    case 'waypoint':
    case 'wp': {
      const name = parts.slice(1).join(' ').trim();
      if (!name) return { type: 'error', message: 'Использование: /waypoint <название>' };
      return { type: 'waypoint', name: name.slice(0, 24) };
    }

    case 'dungeon':
    case 'crypt':
    case 'склеп': {
      const arg = (parts[1] ?? '').toLowerCase();
      return { type: 'dungeon', teleport: arg === 'tp' || arg === 'go' || arg === 'тп' };
    }

    case 'wither':
    case 'иссушитель':
      return { type: 'wither' };

    case 'brew':
    case 'alchemy':
    case 'алхимия':
      return { type: 'brew' };

    default:
      return { type: 'error', message: `Неизвестная команда /${cmd}. Введите /help.` };
  }
}

export interface WorldWaypoint {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  dimension: 'overworld' | 'nether' | 'end';
  color: string;
}

export const WORLD_LANDMARKS: ReadonlyArray<{
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  dimension: 'overworld' | 'nether' | 'end';
  color: string;
}> = [
  { id: 'lm_cabin', name: 'Хижина исследователя', x: -8, y: 24, z: -8, dimension: 'overworld', color: '#f59e0b' },
  { id: 'lm_starter_crypt', name: 'Склеп Забытых Алхимиков', x: 19, y: 24, z: -29, dimension: 'overworld', color: '#a855f7' },
  { id: 'lm_village', name: 'Деревня жителей', x: 24, y: 24, z: -12, dimension: 'overworld', color: '#22c55e' },
  { id: 'lm_portal', name: 'Разрушенный портал', x: 8, y: 23, z: -24, dimension: 'overworld', color: '#a855f7' },
  { id: 'lm_outpost', name: 'Аванпост разбойников', x: 38, y: 26, z: -34, dimension: 'overworld', color: '#ef4444' },
  { id: 'lm_shipwreck', name: 'Затонувший корабль', x: 24, y: 15, z: 28, dimension: 'overworld', color: '#38bdf8' },
  { id: 'lm_monument', name: 'Подводная крепость', x: -38, y: 14, z: -36, dimension: 'overworld', color: '#14b8a6' },
  { id: 'lm_ancient_city', name: 'Древний город (Варден)', x: -36, y: 9, z: 28, dimension: 'overworld', color: '#06b6d4' },
  { id: 'lm_stronghold', name: 'Крепость Энда', x: -24, y: 13, z: 24, dimension: 'overworld', color: '#c084fc' },
  { id: 'lm_bastion', name: 'Бастион Пиглинов', x: 24, y: 22, z: 24, dimension: 'nether', color: '#eab308' },
];

const WAYPOINTS_STORAGE_KEY = 'minecraft_world_waypoints_v1';

export function loadWaypoints(storage?: Pick<Storage, 'getItem'>): WorldWaypoint[] {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return [];
    const raw = store.getItem(WAYPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (w): w is WorldWaypoint =>
        w &&
        typeof w.id === 'string' &&
        typeof w.name === 'string' &&
        typeof w.x === 'number' &&
        typeof w.y === 'number' &&
        typeof w.z === 'number',
    );
  } catch {
    return [];
  }
}

export function saveWaypoints(
  waypoints: readonly WorldWaypoint[],
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    store.setItem(WAYPOINTS_STORAGE_KEY, JSON.stringify(waypoints.slice(0, 32)));
  } catch {
    // Ignore storage quota errors
  }
}
