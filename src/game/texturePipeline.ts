import { TILE } from './blocks';
import { ATLAS_GRID, ATLAS_PX, TILE_PX } from './textureSpec';

export type TileMaterialClass =
  | 'organic'
  | 'foliage'
  | 'stone'
  | 'masonry'
  | 'wood'
  | 'ore'
  | 'metal'
  | 'gem'
  | 'liquid'
  | 'emissive'
  | 'fabric'
  | 'glass'
  | 'snow'
  | 'nether'
  | 'end';

/** Packed material animation/shimmer flags encoded into metalnessMap.g (0..255). */
export const MAT_ANIM_NONE = 0;
export const MAT_ANIM_LAVA = 85;
export const MAT_ANIM_EMISSIVE_FLICKER = 170;
export const MAT_ANIM_END_PORTAL = 255;

export interface TileMaterialProfile {
  materialClass: TileMaterialClass;
  /** 3x3 Scharr tangent-space normal relief strength (0.6..3.8). */
  normalStrength: number;
  /** Baked micro-cavity ambient occlusion depth (0..1). */
  cavityAoStrength: number;
  /** Convex ridge micro-specular / edge catchlight strength (0..1). */
  edgeHighlightStrength: number;
  /** Per-texel height-driven roughness contrast amplitude (0..0.35). */
  microRoughVariance: number;
  /** Rain wetness absorption / puddle responsiveness (0..1). */
  porosity: number;
  /** Backlit subsurface scattering translucency mask (0..1). */
  subsurface: number;
  /** True = toroidal seamless wrap across tile edges; false = framed clamped bevel. */
  tileWrap: boolean;
  /** Architectural 1px top-left catchlight / bottom-right shadow bevel (0..1). */
  bevelStrength: number;
  /** Soft radial emissive pre-halo radius blend (0..1). */
  emissiveHalo: number;
  /** Special fragment shader animation/shimmer mode (0, 85, 170, 255). */
  animMode: number;
}

const DEFAULT_PROFILE: TileMaterialProfile = {
  materialClass: 'stone',
  normalStrength: 2.3,
  cavityAoStrength: 0.42,
  edgeHighlightStrength: 0.25,
  microRoughVariance: 0.12,
  porosity: 0.65,
  subsurface: 0.0,
  tileWrap: true,
  bevelStrength: 0.0,
  emissiveHalo: 0.0,
  animMode: MAT_ANIM_NONE,
};

/**
 * Returns calibrated LabPBR material synthesis parameters for every atlas tile.
 */
export function getTileMaterialProfile(tileIndex: number): TileMaterialProfile {
  switch (tileIndex) {
    // Lush organic turf, soil & farmland
    case TILE.GRASS_TOP:
    case TILE.MOSS_BLOCK:
      return {
        materialClass: 'organic',
        normalStrength: 1.15,
        cavityAoStrength: 0.18,
        edgeHighlightStrength: 0.1,
        microRoughVariance: 0.1,
        porosity: 0.88,
        subsurface: 0.28,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.GRASS_SIDE:
    case TILE.DIRT:
    case TILE.FARMLAND:
    case TILE.GRAVEL:
      return {
        materialClass: 'organic',
        normalStrength: 1.35,
        cavityAoStrength: 0.22,
        edgeHighlightStrength: 0.1,
        microRoughVariance: 0.12,
        porosity: 0.92,
        subsurface: 0.0,
        tileWrap: tileIndex !== TILE.GRASS_SIDE,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.SAND:
    case TILE.SANDSTONE_TOP:
    case TILE.SANDSTONE_SIDE:
      return {
        materialClass: 'organic',
        normalStrength: 2.0,
        cavityAoStrength: 0.34,
        edgeHighlightStrength: 0.26,
        microRoughVariance: 0.18,
        porosity: 0.78,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: tileIndex === TILE.SANDSTONE_SIDE ? 0.18 : 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.CHISELED_SANDSTONE:
      return {
        materialClass: 'masonry',
        normalStrength: 3.2,
        cavityAoStrength: 0.62,
        edgeHighlightStrength: 0.38,
        microRoughVariance: 0.16,
        porosity: 0.72,
        subsurface: 0.0,
        tileWrap: false,
        bevelStrength: 0.55,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Foliage, flowers, wheat, vines (high subsurface translucency)
    case TILE.OAK_LEAVES:
    case TILE.BIRCH_LEAVES:
    case TILE.SPRUCE_LEAVES:
    case TILE.TALL_GRASS:
    case TILE.FLOWER_RED:
    case TILE.FLOWER_YELLOW:
    case TILE.WHEAT_0:
    case TILE.WHEAT_1:
    case TILE.WHEAT_2:
    case TILE.CACTUS_SIDE:
    case TILE.CACTUS_TOP:
      return {
        materialClass: 'foliage',
        normalStrength: 1.8,
        cavityAoStrength: 0.32,
        edgeHighlightStrength: 0.24,
        microRoughVariance: 0.14,
        porosity: 0.55,
        subsurface: 0.85,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.GLOW_VINES:
    case TILE.GLOW_BERRIES:
      return {
        materialClass: 'emissive',
        normalStrength: 1.8,
        cavityAoStrength: 0.26,
        edgeHighlightStrength: 0.2,
        microRoughVariance: 0.14,
        porosity: 0.4,
        subsurface: 0.85,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.55,
        animMode: MAT_ANIM_EMISSIVE_FLICKER,
      };
    case TILE.CORAL_RED:
    case TILE.CORAL_BLUE:
    case TILE.KELP:
      return {
        materialClass: 'foliage',
        normalStrength: 2.0,
        cavityAoStrength: 0.32,
        edgeHighlightStrength: 0.24,
        microRoughVariance: 0.14,
        porosity: 0.65,
        subsurface: 0.72,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Natural & architectural stone / masonry
    case TILE.STONE:
    case TILE.BEDROCK:
    case TILE.DEEPSLATE:
    case TILE.BLACKSTONE:
    case TILE.PRISMARINE:
      return {
        materialClass: 'stone',
        normalStrength: 2.75,
        cavityAoStrength: 0.5,
        edgeHighlightStrength: 0.3,
        microRoughVariance: 0.18,
        porosity: 0.76,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.AMETHYST_BLOCK:
    case TILE.AMETHYST_CLUSTER:
    case TILE.CONDUIT:
    case TILE.SEA_LANTERN:
    case TILE.SCULK_SENSOR:
      return {
        materialClass: 'gem',
        normalStrength: 2.8,
        cavityAoStrength: 0.4,
        edgeHighlightStrength: 0.55,
        microRoughVariance: 0.16,
        porosity: 0.2,
        subsurface: 0.45,
        tileWrap: true,
        bevelStrength: 0.3,
        emissiveHalo: tileIndex === TILE.SEA_LANTERN || tileIndex === TILE.CONDUIT ? 0.6 : 0.28,
        animMode: tileIndex === TILE.CONDUIT || tileIndex === TILE.SCULK_SENSOR ? MAT_ANIM_EMISSIVE_FLICKER : MAT_ANIM_NONE,
      };
    case TILE.NETHERITE_BLOCK:
    case TILE.ANCIENT_DEBRIS_SIDE:
    case TILE.ANCIENT_DEBRIS_TOP:
    case TILE.GILDED_BLACKSTONE:
    case TILE.HOPPER_TOP:
    case TILE.HOPPER_SIDE:
    case TILE.SMITHING_TOP:
      return {
        materialClass: 'metal',
        normalStrength: 3.1,
        cavityAoStrength: 0.55,
        edgeHighlightStrength: 0.48,
        microRoughVariance: 0.2,
        porosity: 0.25,
        subsurface: 0.0,
        tileWrap: false,
        bevelStrength: 0.38,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.SLIME_BLOCK:
      return {
        materialClass: 'glass',
        normalStrength: 1.4,
        cavityAoStrength: 0.2,
        edgeHighlightStrength: 0.48,
        microRoughVariance: 0.1,
        porosity: 0.15,
        subsurface: 0.68,
        tileWrap: false,
        bevelStrength: 0.32,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.COBBLESTONE:
    case TILE.MOSSY_COBBLE:
    case TILE.BRICKS:
    case TILE.NETHER_BRICKS:
    case TILE.PURPUR:
    case TILE.OBSERVER_FRONT:
    case TILE.OBSERVER_SIDE:
    case TILE.DISPENSER_FRONT:
    case TILE.NOTE_BLOCK:
    case TILE.SMITHING_SIDE:
    case TILE.SCULK_BLOCK:
    case TILE.REPEATER_OFF:
    case TILE.REPEATER_ON:
      return {
        materialClass: 'masonry',
        normalStrength: 1.45,
        cavityAoStrength: 0.24,
        edgeHighlightStrength: 0.14,
        microRoughVariance: 0.14,
        porosity: 0.82,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: tileIndex === TILE.PURPUR ? 0.32 : 0.0,
        emissiveHalo: tileIndex === TILE.REPEATER_ON || tileIndex === TILE.SCULK_BLOCK ? 0.35 : 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Timber, bark, planks & wooden craft blocks
    case TILE.OAK_LOG_SIDE:
    case TILE.BIRCH_LOG_SIDE:
    case TILE.SPRUCE_LOG_SIDE:
      return {
        materialClass: 'wood',
        normalStrength: 1.4,
        cavityAoStrength: 0.22,
        edgeHighlightStrength: 0.12,
        microRoughVariance: 0.12,
        porosity: 0.84,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.OAK_LOG_TOP:
    case TILE.BIRCH_LOG_TOP:
    case TILE.SPRUCE_LOG_TOP:
    case TILE.OAK_PLANKS:
    case TILE.HAY_SIDE:
    case TILE.HAY_TOP:
      return {
        materialClass: 'wood',
        normalStrength: 1.25,
        cavityAoStrength: 0.18,
        edgeHighlightStrength: 0.1,
        microRoughVariance: 0.12,
        porosity: 0.75,
        subsurface: 0.0,
        tileWrap: tileIndex === TILE.OAK_PLANKS || tileIndex === TILE.HAY_SIDE,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.CRAFTING_TOP:
    case TILE.CRAFTING_SIDE:
    case TILE.CHEST_FRONT:
    case TILE.CHEST_SIDE:
    case TILE.CHEST_TOP:
    case TILE.BOOKSHELF_SIDE:
    case TILE.DOOR_CLOSED:
    case TILE.DOOR_OPEN:
    case TILE.LADDER:
    case TILE.JUKEBOX_TOP:
    case TILE.JUKEBOX_SIDE:
    case TILE.FURNACE_FRONT:
    case TILE.FURNACE_SIDE:
    case TILE.FURNACE_TOP:
    case TILE.TNT_SIDE:
    case TILE.TNT_TOP:
    case TILE.PISTON_TOP:
    case TILE.PISTON_TOP_STICKY:
    case TILE.PISTON_SIDE:
    case TILE.PISTON_BOTTOM:
    case TILE.PRESSURE_PLATE:
    case TILE.STONE_BUTTON:
      return {
        materialClass: 'masonry',
        normalStrength: 1.5,
        cavityAoStrength: 0.24,
        edgeHighlightStrength: 0.15,
        microRoughVariance: 0.14,
        porosity: 0.62,
        subsurface: 0.0,
        tileWrap: false,
        bevelStrength:
          tileIndex === TILE.CHEST_FRONT || tileIndex === TILE.CHEST_SIDE || tileIndex === TILE.CHEST_TOP
            ? 0.34
            : 0.0,
        emissiveHalo: tileIndex === TILE.FURNACE_FRONT ? 0.4 : 0.0,
        animMode: tileIndex === TILE.FURNACE_FRONT ? MAT_ANIM_EMISSIVE_FLICKER : MAT_ANIM_NONE,
      };

    // Faceted crystalline ores
    case TILE.COAL_ORE:
    case TILE.IRON_ORE:
    case TILE.GOLD_ORE:
    case TILE.DIAMOND_ORE:
    case TILE.EMERALD_ORE:
    case TILE.QUARTZ_ORE:
    case TILE.REDSTONE_ORE:
      return {
        materialClass: 'ore',
        normalStrength: 3.45,
        cavityAoStrength: 0.62,
        edgeHighlightStrength: 0.48,
        microRoughVariance: 0.28,
        porosity: 0.68,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo:
          tileIndex === TILE.DIAMOND_ORE ||
          tileIndex === TILE.EMERALD_ORE ||
          tileIndex === TILE.REDSTONE_ORE
            ? 0.35
            : 0.0,
        animMode: tileIndex === TILE.REDSTONE_ORE ? MAT_ANIM_EMISSIVE_FLICKER : MAT_ANIM_NONE,
      };

    // Brushed & forged metals
    case TILE.IRON_BLOCK:
    case TILE.GOLD_BLOCK:
    case TILE.ANVIL:
    case TILE.RAIL:
    case TILE.POWERED_RAIL:
      return {
        materialClass: 'metal',
        normalStrength: 2.85,
        cavityAoStrength: 0.45,
        edgeHighlightStrength: 0.56,
        microRoughVariance: 0.24,
        porosity: 0.22,
        subsurface: 0.0,
        tileWrap: false,
        bevelStrength: 0.65,
        emissiveHalo: tileIndex === TILE.POWERED_RAIL ? 0.35 : 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Precious faceted gems & volcanic glass
    case TILE.DIAMOND_BLOCK:
    case TILE.EMERALD_BLOCK:
    case TILE.OBSIDIAN:
    case TILE.ENCHANT_TOP:
    case TILE.ENCHANT_SIDE:
    case TILE.DRAGON_EGG:
    case TILE.END_PORTAL_FRAME_TOP:
    case TILE.END_PORTAL_FRAME_SIDE:
    case TILE.END_PORTAL_EYE:
      return {
        materialClass: 'gem',
        normalStrength: 3.4,
        cavityAoStrength: 0.52,
        edgeHighlightStrength: 0.58,
        microRoughVariance: 0.26,
        porosity: 0.28,
        subsurface: 0.0,
        tileWrap: tileIndex === TILE.OBSIDIAN,
        bevelStrength: tileIndex === TILE.OBSIDIAN ? 0.0 : 0.58,
        emissiveHalo:
          tileIndex === TILE.END_PORTAL_EYE || tileIndex === TILE.ENCHANT_TOP ? 0.5 : 0.0,
        animMode:
          tileIndex === TILE.END_PORTAL_EYE ? MAT_ANIM_EMISSIVE_FLICKER : MAT_ANIM_NONE,
      };

    // Glowing light emitters & magma
    case TILE.LAVA:
      return {
        materialClass: 'emissive',
        normalStrength: 2.4,
        cavityAoStrength: 0.3,
        edgeHighlightStrength: 0.15,
        microRoughVariance: 0.24,
        porosity: 0.0,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.72,
        animMode: MAT_ANIM_LAVA,
      };
    case TILE.GLOWSTONE:
    case TILE.TORCH:
    case TILE.LANTERN:
    case TILE.REDSTONE_LAMP_ON:
    case TILE.CAMPFIRE:
    case TILE.BEACON:
    case TILE.REDSTONE_DUST_ON:
    case TILE.REDSTONE_TORCH:
      return {
        materialClass: 'emissive',
        normalStrength: 2.8,
        cavityAoStrength: 0.42,
        edgeHighlightStrength: 0.36,
        microRoughVariance: 0.2,
        porosity: 0.25,
        subsurface: 0.0,
        tileWrap: tileIndex === TILE.GLOWSTONE,
        bevelStrength: tileIndex === TILE.REDSTONE_LAMP_ON || tileIndex === TILE.BEACON ? 0.5 : 0.0,
        emissiveHalo: 0.78,
        animMode: MAT_ANIM_EMISSIVE_FLICKER,
      };
    case TILE.END_PORTAL:
      return {
        materialClass: 'end',
        normalStrength: 1.5,
        cavityAoStrength: 0.15,
        edgeHighlightStrength: 0.1,
        microRoughVariance: 0.12,
        porosity: 0.0,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.5,
        animMode: MAT_ANIM_END_PORTAL,
      };

    // Liquids & glass & ice
    case TILE.WATER:
    case TILE.NETHER_PORTAL:
      return {
        materialClass: 'liquid',
        normalStrength: 1.75,
        cavityAoStrength: 0.12,
        edgeHighlightStrength: 0.18,
        microRoughVariance: 0.12,
        porosity: 0.0,
        subsurface: 0.35,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: tileIndex === TILE.NETHER_PORTAL ? 0.65 : 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.ICE:
    case TILE.GLASS:
      return {
        materialClass: 'glass',
        normalStrength: 1.85,
        cavityAoStrength: 0.2,
        edgeHighlightStrength: 0.46,
        microRoughVariance: 0.16,
        porosity: 0.1,
        subsurface: 0.25,
        tileWrap: tileIndex === TILE.ICE,
        bevelStrength: tileIndex === TILE.GLASS ? 0.42 : 0.18,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Snow & frost
    case TILE.SNOW:
    case TILE.SNOW_SIDE:
      return {
        materialClass: 'snow',
        normalStrength: 1.65,
        cavityAoStrength: 0.24,
        edgeHighlightStrength: 0.3,
        microRoughVariance: 0.22,
        porosity: 0.35,
        subsurface: 0.32,
        tileWrap: tileIndex === TILE.SNOW,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Woven fabrics
    case TILE.WOOL_WHITE:
    case TILE.WOOL_RED:
    case TILE.WOOL_BLUE:
    case TILE.BED_TOP:
    case TILE.BED_SIDE:
    case TILE.COBWEB:
      return {
        materialClass: 'fabric',
        normalStrength: 2.3,
        cavityAoStrength: 0.42,
        edgeHighlightStrength: 0.16,
        microRoughVariance: 0.1,
        porosity: 0.9,
        subsurface: 0.15,
        tileWrap: tileIndex !== TILE.BED_TOP && tileIndex !== TILE.BED_SIDE,
        bevelStrength: tileIndex === TILE.BED_TOP ? 0.2 : 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };

    // Nether & End raw terrain
    case TILE.NETHERRACK:
    case TILE.SOUL_SAND:
      return {
        materialClass: 'nether',
        normalStrength: 3.15,
        cavityAoStrength: 0.58,
        edgeHighlightStrength: 0.26,
        microRoughVariance: 0.2,
        porosity: 0.85,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };
    case TILE.END_STONE:
      return {
        materialClass: 'end',
        normalStrength: 2.95,
        cavityAoStrength: 0.56,
        edgeHighlightStrength: 0.3,
        microRoughVariance: 0.2,
        porosity: 0.72,
        subsurface: 0.0,
        tileWrap: true,
        bevelStrength: 0.0,
        emissiveHalo: 0.0,
        animMode: MAT_ANIM_NONE,
      };

    default:
      return DEFAULT_PROFILE;
  }
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function hash2Int(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Tileable 2D Worley / cellular distance noise in [0, 1] for crisp stone fractures,
 * cratered End Stone, ice veins, and obsidian conchoidal planes.
 */
export function worleyNoise2D(x: number, y: number, period: number, seed: number): number {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let minD1 = 99;
  let minD2 = 99;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = (((cx + dx) % period) + period) % period;
      const ny = (((cy + dy) % period) + period) % period;
      const px = cx + dx + hash2Int(nx, ny, seed);
      const py = cy + dy + hash2Int(nx, ny, seed + 57);
      const d = Math.hypot(x - px, y - py);
      if (d < minD1) {
        minD2 = minD1;
        minD1 = d;
      } else if (d < minD2) {
        minD2 = d;
      }
    }
  }
  // Edge crack metric (F2 - F1) blended with cell core F1 for crisp mineral facets
  return Math.max(0, Math.min(1, (minD2 - minD1) * 1.15));
}

/**
 * Tileable 2D ridge noise in [0, 1] for sinuous bark furrows, wind-blown sand ripples,
 * and volcanic lava crust ridges.
 */
export function ridgeNoise2D(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const wrap = (n: number) => ((n % period) + period) % period;
  const a = hash2Int(wrap(x0), wrap(y0), seed);
  const b = hash2Int(wrap(x0 + 1), wrap(y0), seed);
  const c = hash2Int(wrap(x0), wrap(y0 + 1), seed);
  const d = hash2Int(wrap(x0 + 1), wrap(y0 + 1), seed);
  const val = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  const ridge = 1 - Math.abs(val * 2 - 1);
  return ridge * ridge;
}

/**
 * Rotation-isotropic 3x3 Scharr gradient tangent-space normal vector (RGB 0..255).
 * Produces dramatically cleaner diagonal bevels and stone/bark relief than 4-tap Sobel.
 */
export function computeScharrNormal3x3(
  tl: number,
  tc: number,
  tr: number,
  ml: number,
  mr: number,
  bl: number,
  bc: number,
  br: number,
  strength = 2.6,
): [number, number, number] {
  // Scharr 3x3 weights: [3, 10, 3] / 16 normalized to [-1..1] height span
  const gx = ((tr - tl) * 3 + (mr - ml) * 10 + (br - bl) * 3) / (16 * 255);
  const gy = ((bl - tl) * 3 + (bc - tc) * 10 + (br - tr) * 3) / (16 * 255);
  const nx = -gx * strength;
  const ny = gy * strength; // Flip Y for OpenGL/Three.js tangent space (+Y = up)
  const nz = 1.0;
  const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
  return [
    clampByte((nx * invLen * 0.5 + 0.5) * 255),
    clampByte((ny * invLen * 0.5 + 0.5) * 255),
    clampByte((nz * invLen * 0.5 + 0.5) * 255),
  ];
}

/**
 * Computes physically grounded micro-cavity Ambient Occlusion in [0.45..1.0]
 * from a texel's height relative to its 8-neighbor average.
 */
export function computeCavityAO(
  centerHeight: number,
  avgNeighborHeight: number,
  strength: number,
): number {
  const recess = Math.max(0, (avgNeighborHeight - centerHeight) / 255);
  return Math.max(0.45, Math.min(1.0, 1.0 - recess * 2.8 * strength));
}

/**
 * Computes subtle convex edge curvature highlight in [-0.1..0.14] so raised cobble
 * corners, plank bevels, and carved runes catch crisp directional light.
 */
export function computeEdgeCurvature(
  centerHeight: number,
  avgNeighborHeight: number,
  strength: number,
): number {
  const delta = (centerHeight - avgNeighborHeight) / 255;
  return Math.max(-0.1, Math.min(0.14, delta * 1.45 * strength));
}

/**
 * Applies warm-ridge / cool-crevice micro color grading to an albedo pixel.
 */
export function applyMicroColorGrading(
  r: number,
  g: number,
  b: number,
  cavityAo: number,
  edgeCurve: number,
): [number, number, number] {
  // Subtle ambient shadow cool shift in crevices + gentle catchlight on ridges (preserves crisp Minecraft palettes)
  const shade = 0.90 + cavityAo * 0.10 + edgeCurve * 0.14;
  const coolBoost = (1 - cavityAo) * 3.5;
  const warmBoost = Math.max(0, edgeCurve) * 7.5;
  return [
    clampByte(r * shade + warmBoost - coolBoost * 0.5),
    clampByte(g * shade + warmBoost * 0.65),
    clampByte(b * shade - warmBoost * 0.3 + coolBoost),
  ];
}

/**
 * Modulates base PBR roughness by local heightfield relief:
 * crevices become slightly rougher (dust/grit), convex crests slightly smoother (wear/polish).
 */
export function modulateMicroRoughness(
  baseRough01: number,
  centerHeight: number,
  avgNeighborHeight: number,
  variance: number,
): number {
  const delta = (centerHeight - avgNeighborHeight) / 255;
  // Positive delta (raised ridge) -> smoother (-roughness); negative delta (crevice) -> rougher
  return Math.max(0.06, Math.min(0.99, baseRough01 - delta * variance * 2.1));
}

/**
 * Computes real-time shader rain wetness factor in [0, 1] from weather blend,
 * effective precipitation type, and current dimension.
 */
export function computeSurfaceWetness(
  weatherBlend: number,
  effectivePrecip: 'none' | 'rain' | 'snow',
  dimension: 'overworld' | 'nether' | 'end',
): number {
  if (dimension !== 'overworld' || effectivePrecip !== 'rain') return 0;
  return Math.max(0, Math.min(1, weatherBlend));
}

export interface TileSynthesisBuffers {
  colorBuf: Uint8ClampedArray;
  heightVals: Uint8Array;
  bumpBuf: Uint8ClampedArray;
  normalBuf: Uint8ClampedArray;
  /** Packed ORM buffer: R = Cavity AO, G = Roughness, B = Rain Porosity. */
  roughBuf: Uint8ClampedArray;
  /** Packed Material buffer: R = Subsurface Mask, G = Anim Mode, B = Metalness. */
  metalBuf: Uint8ClampedArray;
  emissiveBuf: Uint8ClampedArray;
}

/**
 * Runs the full multi-pass LabPBR synthesis pipeline for a single 32x32 atlas tile:
 * 1. Architectural 1px framed bevel injection (where enabled)
 * 2. 3x3 Scharr normal map synthesis (toroidal wrap or clamped per material)
 * 3. Micro-cavity AO + edge curvature + cool/warm micro-grading
 * 4. Packed ORM channels (R=CavityAO, G=Roughness, B=Porosity)
 * 5. Packed Material channels (R=Subsurface, G=AnimMode, B=Metalness)
 * 6. Soft organic radial emissive halo pre-filter for luminous tiles
 */
export function synthesizeTilePbrPass(
  tileIdx: number,
  buffers: TileSynthesisBuffers,
  atlasPx = ATLAS_PX,
  tilePx = TILE_PX,
  atlasGrid = ATLAS_GRID,
): void {
  const profile = getTileMaterialProfile(tileIdx);
  const col = tileIdx % atlasGrid;
  const row = Math.floor(tileIdx / atlasGrid);
  const ox = col * tilePx;
  const oy = row * tilePx;

  const { colorBuf, heightVals, bumpBuf, normalBuf, roughBuf, metalBuf, emissiveBuf } = buffers;

  // Pass 1: Optional 1px architectural rim bevel into heightVals (e.g. chests, bricks, metal blocks)
  if (profile.bevelStrength > 0.01) {
    const bevelAmp = Math.round(profile.bevelStrength * 28);
    for (let dy = 0; dy < tilePx; dy++) {
      for (let dx = 0; dx < tilePx; dx++) {
        const pi = (oy + dy) * atlasPx + (ox + dx);
        if (colorBuf[pi * 4 + 3] < 32) continue;
        let bh = heightVals[pi];
        if (dx === 0 || dy === 0) bh = clampByte(bh + bevelAmp);
        else if (dx === tilePx - 1 || dy === tilePx - 1) bh = clampByte(bh - bevelAmp * 1.15);
        heightVals[pi] = bh;
        const o = pi * 4;
        bumpBuf[o] = bh;
        bumpBuf[o + 1] = bh;
        bumpBuf[o + 2] = bh;
      }
    }
  }

  const sampleH = (dx: number, dy: number): number => {
    const sx = profile.tileWrap
      ? ((dx % tilePx) + tilePx) % tilePx
      : dx < 0
        ? 0
        : dx >= tilePx
          ? tilePx - 1
          : dx;
    const sy = profile.tileWrap
      ? ((dy % tilePx) + tilePx) % tilePx
      : dy < 0
        ? 0
        : dy >= tilePx
          ? tilePx - 1
          : dy;
    return heightVals[(oy + sy) * atlasPx + (ox + sx)];
  };

  const porosityByte = clampByte(profile.porosity * 255);
  const subsurfaceByte = clampByte(profile.subsurface * 255);
  const animByte = clampByte(profile.animMode);

  // Pass 2: 3x3 Scharr Normals + Micro-Cavity AO + Edge Curvature + ORM & Material Packing
  for (let dy = 0; dy < tilePx; dy++) {
    for (let dx = 0; dx < tilePx; dx++) {
      const pi = (oy + dy) * atlasPx + (ox + dx);
      const o = pi * 4;

      const tl = sampleH(dx - 1, dy - 1);
      const tc = sampleH(dx, dy - 1);
      const tr = sampleH(dx + 1, dy - 1);
      const ml = sampleH(dx - 1, dy);
      const mc = sampleH(dx, dy);
      const mr = sampleH(dx + 1, dy);
      const bl = sampleH(dx - 1, dy + 1);
      const bc = sampleH(dx, dy + 1);
      const br = sampleH(dx + 1, dy + 1);

      const [nr, ng, nb] = computeScharrNormal3x3(
        tl,
        tc,
        tr,
        ml,
        mr,
        bl,
        bc,
        br,
        profile.normalStrength,
      );
      normalBuf[o] = nr;
      normalBuf[o + 1] = ng;
      normalBuf[o + 2] = nb;
      normalBuf[o + 3] = 255;

      const avgN = (tl + tc + tr + ml + mr + bl + bc + br) * 0.125;
      const cavityAo = computeCavityAO(mc, avgN, profile.cavityAoStrength);
      const edgeCurve = computeEdgeCurvature(mc, avgN, profile.edgeHighlightStrength);

      // Subtle micro-color grading strictly on visible non-transparent pixels
      if (colorBuf[o + 3] >= 24) {
        const [gr, gg, gb] = applyMicroColorGrading(
          colorBuf[o],
          colorBuf[o + 1],
          colorBuf[o + 2],
          cavityAo,
          edgeCurve,
        );
        colorBuf[o] = gr;
        colorBuf[o + 1] = gg;
        colorBuf[o + 2] = gb;
      }

      // Pack ORM into roughBuf: R = Cavity AO, G = Modulated Roughness, B = Rain Porosity
      const baseRough01 = roughBuf[o + 1] / 255;
      const modRough01 = modulateMicroRoughness(baseRough01, mc, avgN, profile.microRoughVariance);
      roughBuf[o] = clampByte(cavityAo * 255);
      roughBuf[o + 1] = clampByte(modRough01 * 255);
      roughBuf[o + 2] = porosityByte;
      roughBuf[o + 3] = 255;

      // Pack Material into metalBuf: R = Subsurface Mask, G = Anim Mode, B = Metalness
      const metalByte = metalBuf[o + 2];
      metalBuf[o] = subsurfaceByte;
      metalBuf[o + 1] = animByte;
      metalBuf[o + 2] = metalByte;
      metalBuf[o + 3] = 255;
    }
  }

  // Pass 3: Soft radial warm emissive pre-halo inside tile bounds so selective bloom looks velvety
  if (profile.emissiveHalo > 0.01) {
    const tmpR = new Uint8Array(tilePx * tilePx);
    const tmpG = new Uint8Array(tilePx * tilePx);
    const tmpB = new Uint8Array(tilePx * tilePx);
    for (let dy = 0; dy < tilePx; dy++) {
      for (let dx = 0; dx < tilePx; dx++) {
        const o = ((oy + dy) * atlasPx + (ox + dx)) * 4;
        const ti = dy * tilePx + dx;
        tmpR[ti] = emissiveBuf[o];
        tmpG[ti] = emissiveBuf[o + 1];
        tmpB[ti] = emissiveBuf[o + 2];
      }
    }
    const haloScale = profile.emissiveHalo * 0.28;
    for (let dy = 0; dy < tilePx; dy++) {
      for (let dx = 0; dx < tilePx; dx++) {
        const ti = dy * tilePx + dx;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        for (let ky = -1; ky <= 1; ky++) {
          const ny = dy + ky;
          if (ny < 0 || ny >= tilePx) continue;
          for (let kx = -1; kx <= 1; kx++) {
            const nx = dx + kx;
            if (nx < 0 || nx >= tilePx) continue;
            if (kx === 0 && ky === 0) continue;
            const nti = ny * tilePx + nx;
            sr += tmpR[nti];
            sg += tmpG[nti];
            sb += tmpB[nti];
            count++;
          }
        }
        if (count === 0) continue;
        const o = ((oy + dy) * atlasPx + (ox + dx)) * 4;
        emissiveBuf[o] = Math.max(tmpR[ti], clampByte((sr / count) * haloScale));
        emissiveBuf[o + 1] = Math.max(tmpG[ti], clampByte((sg / count) * haloScale));
        emissiveBuf[o + 2] = Math.max(tmpB[ti], clampByte((sb / count) * haloScale));
        emissiveBuf[o + 3] = 255;
      }
    }
  }
}

export type MipFilterKind = 'albedo' | 'normal' | 'orm' | 'emissive';

export interface MipLevelData {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Downsamples an entire 16x16 texture atlas strictly within each individual tile boundary
 * (ZERO cross-tile bleeding across mip levels!).
 * - 'albedo': alpha-weighted RGB average + cutout alpha-coverage preservation (prevents distant leaves disappearing!)
 * - 'normal': averages tangent vectors and renormalizes to unit length
 * - 'orm': accurate box filter preserving Cavity AO (R), Roughness (G), Porosity (B)
 * - 'emissive': energy-preserving peak+mean blend so distant torches & lanterns remain vivid
 */
export function downsampleAtlasPerTile(
  src: Uint8Array | Uint8ClampedArray,
  srcSize: number,
  gridSize: number,
  kind: MipFilterKind,
): MipLevelData {
  const dstSize = srcSize >> 1;
  const srcTile = srcSize / gridSize;
  const dstTile = dstSize / gridSize;
  const dst = new Uint8Array(dstSize * dstSize * 4);

  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      const sOx = col * srcTile;
      const sOy = row * srcTile;
      const dOx = col * dstTile;
      const dOy = row * dstTile;

      for (let dy = 0; dy < dstTile; dy++) {
        const sy0 = sOy + dy * 2;
        const sy1 = Math.min(sOy + srcTile - 1, sy0 + 1);
        for (let dx = 0; dx < dstTile; dx++) {
          const sx0 = sOx + dx * 2;
          const sx1 = Math.min(sOx + srcTile - 1, sx0 + 1);

          const i00 = (sy0 * srcSize + sx0) * 4;
          const i10 = (sy0 * srcSize + sx1) * 4;
          const i01 = (sy1 * srcSize + sx0) * 4;
          const i11 = (sy1 * srcSize + sx1) * 4;
          const di = ((dOy + dy) * dstSize + (dOx + dx)) * 4;

          if (kind === 'normal') {
            const nx =
              (src[i00] + src[i10] + src[i01] + src[i11]) * 0.25 / 127.5 - 1.0;
            const ny =
              (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1]) * 0.25 / 127.5 - 1.0;
            const nz =
              (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2]) * 0.25 / 127.5 - 1.0;
            const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            dst[di] = clampByte(((nx / len) * 0.5 + 0.5) * 255);
            dst[di + 1] = clampByte(((ny / len) * 0.5 + 0.5) * 255);
            dst[di + 2] = clampByte(((nz / len) * 0.5 + 0.5) * 255);
            dst[di + 3] = 255;
          } else if (kind === 'albedo') {
            const a00 = src[i00 + 3];
            const a10 = src[i10 + 3];
            const a01 = src[i01 + 3];
            const a11 = src[i11 + 3];
            const aSum = a00 + a10 + a01 + a11;
            if (aSum === 0) {
              dst[di] = 0;
              dst[di + 1] = 0;
              dst[di + 2] = 0;
              dst[di + 3] = 0;
            } else {
              // Alpha-weighted RGB prevents dark halos around cutout leaves/grass
              dst[di] = clampByte(
                (src[i00] * a00 + src[i10] * a10 + src[i01] * a01 + src[i11] * a11) / aSum,
              );
              dst[di + 1] = clampByte(
                (src[i00 + 1] * a00 + src[i10 + 1] * a10 + src[i01 + 1] * a01 + src[i11 + 1] * a11) /
                  aSum,
              );
              dst[di + 2] = clampByte(
                (src[i00 + 2] * a00 + src[i10 + 2] * a10 + src[i01 + 2] * a01 + src[i11 + 2] * a11) /
                  aSum,
              );
              const avgA = aSum * 0.25;
              // Alpha-coverage preservation for cutout foliage (leaves/flowers stay lush at distance)
              dst[di + 3] =
                avgA > 60 && avgA < 250 ? clampByte(Math.min(255, avgA * 1.18)) : clampByte(avgA);
            }
          } else if (kind === 'emissive') {
            for (let c = 0; c < 3; c++) {
              const v00 = src[i00 + c];
              const v10 = src[i10 + c];
              const v01 = src[i01 + c];
              const v11 = src[i11 + c];
              const mean = (v00 + v10 + v01 + v11) * 0.25;
              const peak = Math.max(v00, v10, v01, v11);
              dst[di + c] = clampByte(mean * 0.65 + peak * 0.35);
            }
            dst[di + 3] = 255;
          } else {
            // 'orm' / packed material channels: clean 2x2 box filter
            dst[di] = (src[i00] + src[i10] + src[i01] + src[i11] + 2) >> 2;
            dst[di + 1] = (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1] + 2) >> 2;
            dst[di + 2] = (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2] + 2) >> 2;
            dst[di + 3] = 255;
          }
        }
      }
    }
  }

  return { data: dst, width: dstSize, height: dstSize };
}

/**
 * Builds a complete zero-bleed mipmap pyramid (from 512 down to 16x16 = 1px per tile)
 * strictly within tile boundaries, ready for WebGL2 `DataTexture.mipmaps`.
 */
export function buildZeroBleedMipChain(
  baseRgba: Uint8Array | Uint8ClampedArray,
  atlasPx = ATLAS_PX,
  gridSize = ATLAS_GRID,
  kind: MipFilterKind = 'albedo',
): MipLevelData[] {
  const levels: MipLevelData[] = [
    { data: new Uint8Array(baseRgba), width: atlasPx, height: atlasPx },
  ];
  let curData: Uint8Array = levels[0].data;
  let curSize = atlasPx;
  // Stop at gridSize (1 texel per tile) so adjacent tiles NEVER mix in hardware!
  while (curSize > gridSize) {
    const next = downsampleAtlasPerTile(curData, curSize, gridSize, kind);
    levels.push(next);
    curData = next.data;
    curSize = next.width;
  }
  // Finish remaining tail down to 1x1 required by WebGL2 complete mipmap pyramid spec
  while (curSize > 1) {
    const nextSize = curSize >> 1;
    const dst = new Uint8Array(nextSize * nextSize * 4);
    for (let y = 0; y < nextSize; y++) {
      for (let x = 0; x < nextSize; x++) {
        const i00 = (y * 2 * curSize + x * 2) * 4;
        const i10 = (y * 2 * curSize + x * 2 + 1) * 4;
        const i01 = ((y * 2 + 1) * curSize + x * 2) * 4;
        const i11 = ((y * 2 + 1) * curSize + x * 2 + 1) * 4;
        const di = (y * nextSize + x) * 4;
        dst[di] = (curData[i00] + curData[i10] + curData[i01] + curData[i11] + 2) >> 2;
        dst[di + 1] = (curData[i00 + 1] + curData[i10 + 1] + curData[i01 + 1] + curData[i11 + 1] + 2) >> 2;
        dst[di + 2] = (curData[i00 + 2] + curData[i10 + 2] + curData[i01 + 2] + curData[i11 + 2] + 2) >> 2;
        dst[di + 3] = kind === 'albedo' ? (curData[i00 + 3] + curData[i10 + 3] + curData[i01 + 3] + curData[i11 + 3] + 2) >> 2 : 255;
      }
    }
    levels.push({ data: dst, width: nextSize, height: nextSize });
    curData = dst;
    curSize = nextSize;
  }
  return levels;
}
