import { BlockId } from './blocks';

export type DimensionId = 'overworld' | 'nether' | 'end';
export type GraphicsQuality = 'ultra_lite' | 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsPresetConfig {
  quality: GraphicsQuality;
  label: string;
  renderDistance: number;
  shadows: boolean;
  shadowMapSize: number;
  pixelRatioCap: number;
  cloudCount: number;
  foliageSway: boolean;
  waterReflections: boolean;
  environmentIntensity: number;
  disableShaders: boolean;
  particleDensityCap: number;
  disableAtmosphereParticles: boolean;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPresetConfig> = {
  ultra_lite: {
    quality: 'ultra_lite',
    label: 'Ultra Lite',
    renderDistance: 2,
    shadows: false,
    shadowMapSize: 512,
    pixelRatioCap: 0.75,
    cloudCount: 0,
    foliageSway: false,
    waterReflections: false,
    environmentIntensity: 0.14,
    disableShaders: true,
    particleDensityCap: 0.25,
    disableAtmosphereParticles: true,
  },
  low: {
    quality: 'low',
    label: 'Low',
    renderDistance: 4,
    shadows: false,
    shadowMapSize: 1024,
    pixelRatioCap: 1.0,
    cloudCount: 16,
    foliageSway: false,
    waterReflections: false,
    environmentIntensity: 0.26,
    disableShaders: false,
    particleDensityCap: 0.6,
    disableAtmosphereParticles: false,
  },
  medium: {
    quality: 'medium',
    label: 'Medium',
    renderDistance: 8,
    shadows: true,
    shadowMapSize: 1024,
    pixelRatioCap: 1.15,
    cloudCount: 28,
    foliageSway: true,
    waterReflections: true,
    environmentIntensity: 0.34,
    disableShaders: false,
    particleDensityCap: 0.85,
    disableAtmosphereParticles: false,
  },
  high: {
    quality: 'high',
    label: 'High',
    renderDistance: 16,
    shadows: true,
    shadowMapSize: 1536,
    pixelRatioCap: 1.3,
    cloudCount: 40,
    foliageSway: true,
    waterReflections: true,
    environmentIntensity: 0.42,
    disableShaders: false,
    particleDensityCap: 1.0,
    disableAtmosphereParticles: false,
  },
  ultra: {
    quality: 'ultra',
    label: 'Ultra',
    renderDistance: 32,
    shadows: true,
    shadowMapSize: 1536,
    pixelRatioCap: 1.35,
    cloudCount: 54,
    foliageSway: true,
    waterReflections: true,
    environmentIntensity: 0.5,
    disableShaders: false,
    particleDensityCap: 1.0,
    disableAtmosphereParticles: false,
  },
};

export function getGraphicsPresetConfig(quality: GraphicsQuality): GraphicsPresetConfig {
  return GRAPHICS_PRESETS[quality] ?? GRAPHICS_PRESETS.high;
}

export interface PortalWorldAdapter {
  getBlock(x: number, y: number, z: number): BlockId;
  setBlock(x: number, y: number, z: number, id: BlockId): boolean;
}

export interface PortalIgnitionResult {
  ignited: boolean;
  portalBlocks: number;
  frameBuilt: boolean;
  center: { x: number; y: number; z: number };
}

/**
 * Checks if an existing 4-wide x 5-tall Obsidian portal frame exists along axis ('x' or 'z')
 * anchored at bottom-left (bx, by, bz) and fills its 2x3 interior with NetherPortal blocks.
 */
function tryFillExistingFrame(
  world: PortalWorldAdapter,
  bx: number,
  by: number,
  bz: number,
  axis: 'x' | 'z',
): PortalIgnitionResult | null {
  const dx = axis === 'x' ? 1 : 0;
  const dz = axis === 'z' ? 1 : 0;

  // Validate 4x5 border (corners optional, matching vanilla Minecraft!)
  for (let w = 1; w <= 2; w++) {
    if (world.getBlock(bx + dx * w, by, bz + dz * w) !== BlockId.Obsidian) return null;
    if (world.getBlock(bx + dx * w, by + 4, bz + dz * w) !== BlockId.Obsidian) return null;
  }
  for (let h = 1; h <= 3; h++) {
    if (world.getBlock(bx, by + h, bz) !== BlockId.Obsidian) return null;
    if (world.getBlock(bx + dx * 3, by + h, bz + dz * 3) !== BlockId.Obsidian) return null;
  }

  let count = 0;
  for (let h = 1; h <= 3; h++) {
    for (let w = 1; w <= 2; w++) {
      world.setBlock(bx + dx * w, by + h, bz + dz * w, BlockId.NetherPortal);
      count++;
    }
  }
  return {
    ignited: true,
    portalBlocks: count,
    frameBuilt: false,
    center: {
      x: bx + dx * 1.5 + 0.5,
      y: by + 2,
      z: bz + dz * 1.5 + 0.5,
    },
  };
}

/**
 * Uses Flint & Steel on an Obsidian block at (ox, oy, oz):
 * 1. First searches nearby offsets for an existing 4x5 Obsidian frame in either X or Z orientation and ignites it.
 * 2. If no complete frame exists yet, auto-completes a clean 4x5 Obsidian arch above the struck block and ignites it!
 */
export function igniteNetherPortalAt(
  world: PortalWorldAdapter,
  ox: number,
  oy: number,
  oz: number,
): PortalIgnitionResult {
  if (world.getBlock(ox, oy, oz) !== BlockId.Obsidian) {
    return { ignited: false, portalBlocks: 0, frameBuilt: false, center: { x: ox, y: oy, z: oz } };
  }

  // Search for any valid 4x5 frame touching (ox, oy, oz)
  for (const axis of ['x', 'z'] as const) {
    const dx = axis === 'x' ? 1 : 0;
    const dz = axis === 'z' ? 1 : 0;
    for (let wOff = 0; wOff <= 3; wOff++) {
      for (let hOff = 0; hOff <= 4; hOff++) {
        const res = tryFillExistingFrame(world, ox - dx * wOff, oy - hOff, oz - dz * wOff, axis);
        if (res) return res;
      }
    }
  }

  // Otherwise construct a clean 4x5 Obsidian Portal anchored at the clicked Obsidian base
  const bx = ox - 1;
  const by = Math.max(2, Math.min(54, oy));
  const bz = oz;
  for (let w = 0; w <= 3; w++) {
    for (let h = 0; h <= 4; h++) {
      const isBorder = w === 0 || w === 3 || h === 0 || h === 4;
      world.setBlock(bx + w, by + h, bz, isBorder ? BlockId.Obsidian : BlockId.NetherPortal);
    }
  }

  return {
    ignited: true,
    portalBlocks: 6,
    frameBuilt: true,
    center: { x: bx + 2, y: by + 2, z: bz + 0.5 },
  };
}

/**
 * Constructs a guaranteed-safe obsidian arrival platform and lit 4x5 Nether Portal
 * around (cx, cy, cz) so dimension travel always lands safely on solid footing.
 */
export function buildArrivalPortal(
  world: PortalWorldAdapter,
  cx: number,
  cy: number,
  cz: number,
): { x: number; y: number; z: number } {
  const baseY = Math.max(12, Math.min(48, Math.floor(cy)));
  const bx = Math.floor(cx) - 2;
  const bz = Math.floor(cz);

  // Carve safe 5x5x5 arrival chamber & lay solid cobblestone/obsidian safety deck
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -1; dx <= 4; dx++) {
      world.setBlock(bx + dx, baseY, bz + dz, dx >= 0 && dx <= 3 && dz === 0 ? BlockId.Obsidian : BlockId.NetherBricks);
      for (let dy = 1; dy <= 5; dy++) {
        world.setBlock(bx + dx, baseY + dy, bz + dz, BlockId.Air);
      }
    }
  }

  // Build lit 4x5 portal frame at dz = 0
  for (let w = 0; w <= 3; w++) {
    for (let h = 0; h <= 4; h++) {
      const isBorder = w === 0 || w === 3 || h === 0 || h === 4;
      world.setBlock(bx + w, baseY + h, bz, isBorder ? BlockId.Obsidian : BlockId.NetherPortal);
    }
  }

  // Torch/Lantern markers flanking the arrival pad
  world.setBlock(bx - 1, baseY + 1, bz + 2, BlockId.Lantern);
  world.setBlock(bx + 4, baseY + 1, bz + 2, BlockId.Lantern);

  // Stand safely 2 blocks in front of the portal so player doesn't immediately re-trigger travel
  return {
    x: bx + 2,
    y: baseY + 1.05,
    z: bz + 2.2,
  };
}
