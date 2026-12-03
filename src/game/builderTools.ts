import { BlockId, getItemDef } from './blocks';
import { HOTBAR_SIZE, type InventorySlot } from './crafting';

export type BlueprintId =
  | 'house'
  | 'tower'
  | 'bridge'
  | 'portal'
  | 'farm'
  | 'castle'
  | 'lighthouse'
  | 'mansion'
  | 'pagoda'
  | 'observatory';

export interface BlueprintVoxel {
  dx: number;
  dy: number;
  dz: number;
  block: BlockId;
}

export interface BlueprintMeta {
  id: BlueprintId;
  labelRu: string;
  descriptionRu: string;
  forwardOffset: number;
  voxels: readonly BlueprintVoxel[];
}

export interface WorldVoxelEdit {
  x: number;
  y: number;
  z: number;
  blockId: BlockId;
}

export interface UndoBatch {
  label: string;
  dimension: 'overworld' | 'nether' | 'end';
  previousBlocks: WorldVoxelEdit[];
}

export type PickBlockResult =
  | { action: 'none' }
  | { action: 'select'; slotIndex: number }
  | { action: 'swap'; fromBackpackIndex: number; toHotbarIndex: number }
  | { action: 'creative_give'; toHotbarIndex: number; blockId: BlockId; count: number };

/**
 * Pure Pick-Block resolver (Middle Mouse Button / X key).
 * - Survival: selects hotbar match, or swaps matching stack from backpack (9..35) into an empty hotbar slot (or active slot).
 * - Creative: selects hotbar match, or places a full stack in an empty hotbar slot (or active slot).
 */
export function resolvePickBlockAction(
  inventory: readonly InventorySlot[],
  selectedSlot: number,
  pickedBlock: BlockId,
  mode: 'survival' | 'creative',
): PickBlockResult {
  if (pickedBlock === BlockId.Air || pickedBlock === BlockId.Bedrock) {
    if (mode !== 'creative' || pickedBlock === BlockId.Air) {
      return { action: 'none' };
    }
  }
  const safeSelected = Math.max(0, Math.min(HOTBAR_SIZE - 1, selectedSlot));
  const hotbarIdx = inventory.slice(0, HOTBAR_SIZE).findIndex((s) => s?.id === pickedBlock);
  if (hotbarIdx >= 0) {
    return { action: 'select', slotIndex: hotbarIdx };
  }

  const emptyHotbarIdx = inventory.slice(0, HOTBAR_SIZE).findIndex((s) => s === null);
  const targetHotbar = emptyHotbarIdx >= 0 ? emptyHotbarIdx : safeSelected;

  if (mode === 'creative') {
    const def = getItemDef(pickedBlock);
    return {
      action: 'creative_give',
      toHotbarIndex: targetHotbar,
      blockId: pickedBlock,
      count: def.stackSize,
    };
  }

  for (let i = HOTBAR_SIZE; i < inventory.length; i++) {
    if (inventory[i]?.id === pickedBlock) {
      return { action: 'swap', fromBackpackIndex: i, toHotbarIndex: targetHotbar };
    }
  }
  return { action: 'none' };
}

function buildHouseVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 5x4x5 cozy oak & cobble house (dx: -2..2, dz: 0..4, dy: 0..4)
  for (let dz = 0; dz <= 4; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      // Floor
      voxels.push({ dx, dy: 0, dz, block: BlockId.Cobblestone });
      const isEdge = dx === -2 || dx === 2 || dz === 0 || dz === 4;
      const isCorner = (dx === -2 || dx === 2) && (dz === 0 || dz === 4);
      for (let dy = 1; dy <= 3; dy++) {
        if (!isEdge) {
          voxels.push({ dx, dy, dz, block: BlockId.Air });
        } else if (dz === 0 && dx === 0 && (dy === 1 || dy === 2)) {
          // Doorway opening
          voxels.push({ dx, dy, dz, block: dy === 1 ? BlockId.DoorClosed : BlockId.Air });
        } else if (dy === 2 && ((dz === 2 && (dx === -2 || dx === 2)) || (dz === 4 && dx === 0))) {
          voxels.push({ dx, dy, dz, block: BlockId.Glass });
        } else {
          voxels.push({ dx, dy, dz, block: isCorner ? BlockId.OakLog : BlockId.OakPlanks });
        }
      }
      // Roof
      voxels.push({ dx, dy: 4, dz, block: isEdge ? BlockId.OakLog : BlockId.OakPlanks });
    }
  }
  // Interior furniture & lighting
  voxels.push({ dx: -1, dy: 1, dz: 3, block: BlockId.CraftingTable });
  voxels.push({ dx: 1, dy: 1, dz: 3, block: BlockId.Furnace });
  voxels.push({ dx: 0, dy: 3, dz: 2, block: BlockId.Lantern });
  return voxels;
}

function buildTowerVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 3x8x3 stone watchtower with battlements & torches
  for (let dy = 0; dy <= 7; dy++) {
    for (let dz = 0; dz <= 2; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const isWall = dx === -1 || dx === 1 || dz === 0 || dz === 2;
        if (dy === 0 || dy === 6) {
          voxels.push({ dx, dy, dz, block: BlockId.Cobblestone });
        } else if (dy === 7) {
          const isCorner = (dx === -1 || dx === 1) && (dz === 0 || dz === 2);
          voxels.push({ dx, dy, dz, block: isCorner ? BlockId.Cobblestone : BlockId.Air });
        } else if (dz === 0 && dx === 0 && (dy === 1 || dy === 2)) {
          voxels.push({ dx, dy, dz, block: BlockId.Air });
        } else if (!isWall) {
          voxels.push({ dx, dy, dz, block: BlockId.Air });
        } else {
          const isWindow = dy === 4 && dx === 0 && dz === 2;
          voxels.push({ dx, dy, dz, block: isWindow ? BlockId.Glass : BlockId.Stone });
        }
      }
    }
  }
  // Center ladder climbing up interior back wall + top lantern
  for (let dy = 1; dy <= 6; dy++) {
    voxels.push({ dx: 0, dy, dz: 1, block: BlockId.Ladder });
  }
  voxels.push({ dx: -1, dy: 8, dz: 0, block: BlockId.Torch });
  voxels.push({ dx: 1, dy: 8, dz: 0, block: BlockId.Torch });
  voxels.push({ dx: -1, dy: 8, dz: 2, block: BlockId.Torch });
  voxels.push({ dx: 1, dy: 8, dz: 2, block: BlockId.Torch });
  return voxels;
}

function buildBridgeVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 3-wide, 9-long oak plank bridge with fences & lanterns
  for (let dz = 0; dz <= 8; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      voxels.push({ dx, dy: 0, dz, block: BlockId.OakPlanks });
      if (dx === -1 || dx === 1) {
        const isPost = dz === 0 || dz === 4 || dz === 8;
        voxels.push({ dx, dy: 1, dz, block: isPost ? BlockId.OakLog : BlockId.OakFence });
        if (isPost) {
          voxels.push({ dx, dy: 2, dz, block: BlockId.Torch });
        }
      } else {
        voxels.push({ dx, dy: 1, dz, block: BlockId.Air });
      }
    }
  }
  return voxels;
}

function buildPortalVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // Classic 4x5 Obsidian Nether Portal frame (dx: -1..2, dy: 0..4, dz: 0)
  for (let dy = 0; dy <= 4; dy++) {
    for (let dx = -1; dx <= 2; dx++) {
      const isFrame = dy === 0 || dy === 4 || dx === -1 || dx === 2;
      voxels.push({ dx, dy, dz: 0, block: isFrame ? BlockId.Obsidian : BlockId.NetherPortal });
    }
  }
  return voxels;
}

function buildFarmVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 5x5 fenced irrigated wheat farm with center water & corner torches
  for (let dz = 0; dz <= 4; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const isEdge = dx === -2 || dx === 2 || dz === 0 || dz === 4;
      const isCenter = dx === 0 && dz === 2;
      if (isCenter) {
        voxels.push({ dx, dy: 0, dz, block: BlockId.Water });
        voxels.push({ dx, dy: 1, dz, block: BlockId.Air });
      } else if (isEdge) {
        voxels.push({ dx, dy: 0, dz, block: BlockId.OakLog });
        const isGate = dz === 0 && dx === 0;
        voxels.push({ dx, dy: 1, dz, block: isGate ? BlockId.Air : BlockId.OakFence });
      } else {
        voxels.push({ dx, dy: 0, dz, block: BlockId.Farmland });
        voxels.push({ dx, dy: 1, dz, block: BlockId.WheatStage1 });
      }
    }
  }
  voxels.push({ dx: -2, dy: 2, dz: 0, block: BlockId.Torch });
  voxels.push({ dx: 2, dy: 2, dz: 0, block: BlockId.Torch });
  voxels.push({ dx: -2, dy: 2, dz: 4, block: BlockId.Torch });
  voxels.push({ dx: 2, dy: 2, dz: 4, block: BlockId.Torch });
  return voxels;
}

function buildCastleVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 9x7x9 stone fortress keep (dx: -4..4, dz: 0..8) with 4 crenellated corner turrets & courtyard lanterns
  for (let dz = 0; dz <= 8; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      const isOuter = dx === -4 || dx === 4 || dz === 0 || dz === 8;
      const isTurret =
        (Math.abs(dx) >= 3 && dz <= 1) ||
        (Math.abs(dx) >= 3 && dz >= 7);
      // Courtyard floor
      voxels.push({ dx, dy: 0, dz, block: isOuter ? BlockId.Cobblestone : BlockId.Stone });

      for (let dy = 1; dy <= 7; dy++) {
        if (isTurret) {
          const isTurretEdge =
            Math.abs(dx) === 4 || Math.abs(dx) === 3 || dz === 0 || dz === 8 || dz === 1 || dz === 7;
          if (dy <= 6) {
            voxels.push({ dx, dy, dz, block: isTurretEdge ? BlockId.Cobblestone : BlockId.Air });
          } else {
            const crenel = (Math.abs(dx) === 4 && (dz === 0 || dz === 8)) || (Math.abs(dx) === 3 && (dz === 1 || dz === 7));
            voxels.push({ dx, dy, dz, block: crenel ? BlockId.Stone : BlockId.Air });
          }
        } else if (isOuter) {
          const isGate = dz === 0 && Math.abs(dx) <= 1 && dy <= 3;
          if (isGate) {
            voxels.push({ dx, dy, dz, block: BlockId.Air });
          } else if (dy <= 4) {
            const isSlit = dy === 3 && (dx === 0 || dz === 4);
            voxels.push({ dx, dy, dz, block: isSlit ? BlockId.Glass : BlockId.Stone });
          } else if (dy === 5) {
            const battlement = (dx + dz) % 2 === 0;
            voxels.push({ dx, dy, dz, block: battlement ? BlockId.Cobblestone : BlockId.Air });
          }
        } else if (dy <= 4) {
          voxels.push({ dx, dy, dz, block: BlockId.Air });
        }
      }
    }
  }
  // Gate lanterns & central beacon pedestal
  voxels.push({ dx: -2, dy: 3, dz: 0, block: BlockId.Lantern });
  voxels.push({ dx: 2, dy: 3, dz: 0, block: BlockId.Lantern });
  voxels.push({ dx: 0, dy: 1, dz: 4, block: BlockId.GoldBlock });
  voxels.push({ dx: 0, dy: 2, dz: 4, block: BlockId.Lantern });
  // Turret torches
  voxels.push({ dx: -4, dy: 8, dz: 0, block: BlockId.Torch });
  voxels.push({ dx: 4, dy: 8, dz: 0, block: BlockId.Torch });
  voxels.push({ dx: -4, dy: 8, dz: 8, block: BlockId.Torch });
  voxels.push({ dx: 4, dy: 8, dz: 8, block: BlockId.Torch });
  return voxels;
}

function buildLighthouseVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 5x12x5 red & white striped lighthouse with glowstone lantern crown
  for (let dy = 0; dy <= 11; dy++) {
    for (let dz = 0; dz <= 4; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const isCorner = (dx === -2 || dx === 2) && (dz === 0 || dz === 4);
        if (isCorner && dy > 0 && dy < 9) continue; // Rounded octagonal silhouette
        const isWall = dx === -2 || dx === 2 || dz === 0 || dz === 4 || (Math.abs(dx) === 1 && (dz === 0 || dz === 4));
        if (dy === 0) {
          voxels.push({ dx, dy, dz, block: BlockId.Cobblestone });
        } else if (dy <= 8) {
          const isDoor = dz === 0 && dx === 0 && dy <= 2;
          if (isDoor) {
            voxels.push({ dx, dy, dz, block: dy === 1 ? BlockId.DoorClosed : BlockId.Air });
          } else if (isWall) {
            const stripe = Math.floor((dy - 1) / 2) % 2 === 0 ? BlockId.WoolRed : BlockId.WoolWhite;
            voxels.push({ dx, dy, dz, block: stripe });
          } else {
            voxels.push({ dx, dy, dz, block: BlockId.Air });
          }
        } else if (dy === 9) {
          voxels.push({ dx, dy, dz, block: BlockId.Stone });
        } else if (dy === 10) {
          const inner = Math.abs(dx) <= 1 && dz >= 1 && dz <= 3;
          if (dx === 0 && dz === 2) {
            voxels.push({ dx, dy, dz, block: BlockId.Glowstone });
          } else if (inner) {
            voxels.push({ dx, dy, dz, block: BlockId.Glass });
          }
        } else if (dy === 11) {
          const inner = Math.abs(dx) <= 1 && dz >= 1 && dz <= 3;
          if (inner) {
            voxels.push({ dx, dy, dz, block: BlockId.WoolRed });
          }
        }
      }
    }
  }
  for (let dy = 1; dy <= 9; dy++) {
    voxels.push({ dx: 0, dy, dz: 3, block: BlockId.Ladder });
  }
  voxels.push({ dx: 0, dy: 12, dz: 2, block: BlockId.Glowstone });
  return voxels;
}

function buildMansionVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // 7x7x7 two-story birch & oak manor with panorama glass windows, bookshelves & lanterns
  for (let dz = 0; dz <= 6; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const isEdge = dx === -3 || dx === 3 || dz === 0 || dz === 6;
      const isCorner = (dx === -3 || dx === 3) && (dz === 0 || dz === 6);
      // Ground floor
      voxels.push({ dx, dy: 0, dz, block: isEdge ? BlockId.Cobblestone : BlockId.OakPlanks });
      // Second floor slab
      voxels.push({ dx, dy: 4, dz, block: isEdge ? BlockId.OakLog : BlockId.OakPlanks });
      // Roof
      voxels.push({ dx, dy: 8, dz, block: isEdge ? BlockId.OakLog : BlockId.Bricks });

      for (const floorBase of [1, 5]) {
        for (let off = 0; off < 3; off++) {
          const dy = floorBase + off;
          if (!isEdge) {
            voxels.push({ dx, dy, dz, block: BlockId.Air });
          } else if (floorBase === 1 && dz === 0 && dx === 0 && off <= 1) {
            voxels.push({ dx, dy, dz, block: off === 0 ? BlockId.DoorClosed : BlockId.Air });
          } else if (off === 1 && !isCorner && (Math.abs(dx) <= 1 || (dz >= 2 && dz <= 4))) {
            voxels.push({ dx, dy, dz, block: BlockId.Glass });
          } else {
            voxels.push({ dx, dy, dz, block: isCorner ? BlockId.OakLog : BlockId.BirchLog });
          }
        }
      }
    }
  }
  // Stairway hole & ladder between floors + interior furnishing
  voxels.push({ dx: 2, dy: 4, dz: 5, block: BlockId.Air });
  for (let dy = 1; dy <= 5; dy++) {
    voxels.push({ dx: 2, dy, dz: 5, block: BlockId.Ladder });
  }
  voxels.push({ dx: -2, dy: 1, dz: 5, block: BlockId.Bookshelf });
  voxels.push({ dx: -1, dy: 1, dz: 5, block: BlockId.Bookshelf });
  voxels.push({ dx: -2, dy: 1, dz: 4, block: BlockId.CraftingTable });
  voxels.push({ dx: -2, dy: 1, dz: 3, block: BlockId.Furnace });
  voxels.push({ dx: 0, dy: 3, dz: 3, block: BlockId.Lantern });
  voxels.push({ dx: 0, dy: 7, dz: 3, block: BlockId.Lantern });
  return voxels;
}

function buildPagodaVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  // Stone courtyard foundation (9x9, dz = 0..8, center dz = 4)
  for (let dz = 0; dz <= 8; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      const isBorder = Math.abs(dx) === 4 || dz === 0 || dz === 8;
      voxels.push({ dx, dy: 0, dz, block: isBorder ? BlockId.Cobblestone : BlockId.Stone });
    }
  }
  // 3 tapered architectural tiers with flared upturned eaves & hanging lanterns
  const tiers = [
    { baseY: 1, wallR: 3, wallH: 3, eaveR: 4 },
    { baseY: 5, wallR: 2, wallH: 3, eaveR: 3 },
    { baseY: 9, wallR: 1, wallH: 2, eaveR: 2 },
  ];
  const cz = 4;
  for (let t = 0; t < tiers.length; t++) {
    const { baseY, wallR, wallH, eaveR } = tiers[t];
    // Interior walls + pillars + doorway on tier 0
    for (let h = 0; h < wallH; h++) {
      const dy = baseY + h;
      for (let dz = cz - wallR; dz <= cz + wallR; dz++) {
        for (let dx = -wallR; dx <= wallR; dx++) {
          const onEdge = Math.abs(dx) === wallR || Math.abs(dz - cz) === wallR;
          const isCorner = Math.abs(dx) === wallR && Math.abs(dz - cz) === wallR;
          if (!onEdge) {
            voxels.push({ dx, dy, dz, block: BlockId.Air });
          } else if (t === 0 && dz === cz - wallR && dx === 0 && h <= 1) {
            voxels.push({ dx, dy, dz, block: h === 0 ? BlockId.DoorClosed : BlockId.Air });
          } else if (isCorner) {
            voxels.push({ dx, dy, dz, block: BlockId.SpruceLog });
          } else if (h === 1 && (dx === 0 || dz === cz)) {
            voxels.push({ dx, dy, dz, block: BlockId.Glass });
          } else {
            voxels.push({ dx, dy, dz, block: h === 0 ? BlockId.WoolRed : BlockId.OakPlanks });
          }
        }
      }
    }
    // Flared upturned roof eaves + hanging lanterns on corners
    const roofY = baseY + wallH;
    for (let dz = cz - eaveR; dz <= cz + eaveR; dz++) {
      for (let dx = -eaveR; dx <= eaveR; dx++) {
        const isEaveCorner = Math.abs(dx) === eaveR && Math.abs(dz - cz) === eaveR;
        const isOuter = Math.abs(dx) === eaveR || Math.abs(dz - cz) === eaveR;
        voxels.push({
          dx,
          dy: isEaveCorner ? roofY + 1 : roofY,
          dz,
          block: isOuter ? BlockId.NetherBricks : BlockId.Bricks,
        });
        if (isEaveCorner) {
          voxels.push({ dx, dy: roofY - 1, dz, block: BlockId.Lantern });
        }
      }
    }
  }
  // Golden finial spire & glowing shrine centerpiece
  voxels.push({ dx: 0, dy: 12, dz: cz, block: BlockId.GoldBlock });
  voxels.push({ dx: 0, dy: 13, dz: cz, block: BlockId.GoldBlock });
  voxels.push({ dx: 0, dy: 14, dz: cz, block: BlockId.Glowstone });
  voxels.push({ dx: 0, dy: 1, dz: cz, block: BlockId.Lantern });
  voxels.push({ dx: -2, dy: 1, dz: cz + 2, block: BlockId.EnchantingTable });
  voxels.push({ dx: 2, dy: 1, dz: cz + 2, block: BlockId.Bookshelf });
  return voxels;
}

function buildObservatoryVoxels(): BlueprintVoxel[] {
  const voxels: BlueprintVoxel[] = [];
  const cz = 4;
  // Circular-ish stone base & 4-block tall rotunda walls (radius 3.5)
  for (let dz = cz - 4; dz <= cz + 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.hypot(dx, dz - cz);
      if (dist > 4.2) continue;
      const isRing = dist >= 3.1;
      voxels.push({ dx, dy: 0, dz, block: isRing ? BlockId.Cobblestone : BlockId.BirchLog });
      for (let dy = 1; dy <= 4; dy++) {
        if (!isRing) {
          voxels.push({ dx, dy, dz, block: BlockId.Air });
        } else if (dz < cz && Math.abs(dx) <= 1 && dy <= 2 && dz === cz - 4) {
          voxels.push({ dx, dy, dz, block: dy === 1 && dx === 0 ? BlockId.DoorClosed : BlockId.Air });
        } else if (dy === 2 && (Math.abs(dx) <= 1 || Math.abs(dz - cz) <= 1)) {
          voxels.push({ dx, dy, dz, block: BlockId.Glass });
        } else {
          voxels.push({ dx, dy, dz, block: dy === 4 ? BlockId.ChiseledSandstone : BlockId.Stone });
        }
      }
    }
  }
  // Glass hemisphere dome (dy = 5..8)
  for (let dy = 5; dy <= 8; dy++) {
    const r = Math.max(0.8, 3.8 - (dy - 4) * 0.85);
    for (let dz = cz - 4; dz <= cz + 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.hypot(dx, dz - cz);
        if (dist <= r + 0.45 && dist >= r - 0.85) {
          voxels.push({
            dx,
            dy,
            dz,
            block: dy === 8 ? BlockId.Glowstone : dx === 0 ? BlockId.IronBlock : BlockId.Glass,
          });
        }
      }
    }
  }
  // Telescope beacon spire + starlight library interior
  voxels.push({ dx: 0, dy: 1, dz: cz, block: BlockId.IronBlock });
  voxels.push({ dx: 0, dy: 2, dz: cz, block: BlockId.Beacon });
  voxels.push({ dx: -2, dy: 1, dz: cz + 2, block: BlockId.Bookshelf });
  voxels.push({ dx: -1, dy: 1, dz: cz + 2, block: BlockId.Bookshelf });
  voxels.push({ dx: 2, dy: 1, dz: cz + 2, block: BlockId.EnchantingTable });
  voxels.push({ dx: 0, dy: 4, dz: cz - 2, block: BlockId.Lantern });
  voxels.push({ dx: 0, dy: 4, dz: cz + 2, block: BlockId.Lantern });
  return voxels;
}

export const STRUCTURE_BLUEPRINTS: Record<BlueprintId, BlueprintMeta> = {
  house: {
    id: 'house',
    labelRu: 'Дом исследователя',
    descriptionRu: 'Уютный дом 5×5 с верстаком, печью, окнами и фонарём',
    forwardOffset: 3,
    voxels: buildHouseVoxels(),
  },
  tower: {
    id: 'tower',
    labelRu: 'Сторожевая башня',
    descriptionRu: 'Каменная башня 3×8 с лестницей, бойницами и факелами',
    forwardOffset: 3,
    voxels: buildTowerVoxels(),
  },
  bridge: {
    id: 'bridge',
    labelRu: 'Дубовый мост',
    descriptionRu: 'Освещённый мост длиной 9 блоков с перилами',
    forwardOffset: 2,
    voxels: buildBridgeVoxels(),
  },
  portal: {
    id: 'portal',
    labelRu: 'Портал в Незер',
    descriptionRu: 'Готовый активный обсидиановый портал 4×5',
    forwardOffset: 4,
    voxels: buildPortalVoxels(),
  },
  farm: {
    id: 'farm',
    labelRu: 'Ферма пшеницы',
    descriptionRu: 'Орошаемая грядка 5×5 с водой по центру и забором',
    forwardOffset: 3,
    voxels: buildFarmVoxels(),
  },
  castle: {
    id: 'castle',
    labelRu: 'Замок-крепость',
    descriptionRu: 'Каменная крепость 9×9 с 4 башнями, бойницами и двором',
    forwardOffset: 4,
    voxels: buildCastleVoxels(),
  },
  lighthouse: {
    id: 'lighthouse',
    labelRu: 'Морской маяк',
    descriptionRu: 'Высокая полосатая башня со светокамнем и стеклянным куполом',
    forwardOffset: 4,
    voxels: buildLighthouseVoxels(),
  },
  mansion: {
    id: 'mansion',
    labelRu: 'Особняк (2 этажа)',
    descriptionRu: 'Просторный двухэтажный дом с панорамными окнами и библиотекой',
    forwardOffset: 4,
    voxels: buildMansionVoxels(),
  },
  pagoda: {
    id: 'pagoda',
    labelRu: 'Нео-Пагода (3 яруса)',
    descriptionRu: 'Многоярусная пагода с изогнутыми карнизами, башнями и фонарями',
    forwardOffset: 4,
    voxels: buildPagodaVoxels(),
  },
  observatory: {
    id: 'observatory',
    labelRu: 'Обсерватория Neo',
    descriptionRu: 'Каменный купол со стеклянным телескопом, маяком и библиотекой',
    forwardOffset: 4,
    voxels: buildObservatoryVoxels(),
  },
};

export const BLUEPRINT_LIST: readonly BlueprintMeta[] = [
  STRUCTURE_BLUEPRINTS.house,
  STRUCTURE_BLUEPRINTS.tower,
  STRUCTURE_BLUEPRINTS.bridge,
  STRUCTURE_BLUEPRINTS.portal,
  STRUCTURE_BLUEPRINTS.farm,
  STRUCTURE_BLUEPRINTS.castle,
  STRUCTURE_BLUEPRINTS.lighthouse,
  STRUCTURE_BLUEPRINTS.mansion,
  STRUCTURE_BLUEPRINTS.pagoda,
  STRUCTURE_BLUEPRINTS.observatory,
];

const BLUEPRINT_ALIASES: Record<string, BlueprintId> = {
  house: 'house',
  cabin: 'house',
  home: 'house',
  дом: 'house',
  хижина: 'house',
  tower: 'tower',
  watchtower: 'tower',
  башня: 'tower',
  bridge: 'bridge',
  мост: 'bridge',
  portal: 'portal',
  nether: 'portal',
  портал: 'portal',
  farm: 'farm',
  wheat: 'farm',
  ферма: 'farm',
  castle: 'castle',
  fort: 'castle',
  fortress: 'castle',
  замок: 'castle',
  крепость: 'castle',
  lighthouse: 'lighthouse',
  маяк: 'lighthouse',
  mansion: 'mansion',
  manor: 'mansion',
  villa: 'mansion',
  особняк: 'mansion',
  вилла: 'mansion',
  pagoda: 'pagoda',
  temple: 'pagoda',
  пагода: 'pagoda',
  храм: 'pagoda',
  observatory: 'observatory',
  dome: 'observatory',
  обсерватория: 'observatory',
  телескоп: 'observatory',
};

export function parseBlueprintId(raw: string | undefined): BlueprintId | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return BLUEPRINT_ALIASES[key] ?? null;
}

const TERRAFORM_BLOCKS: Record<string, BlockId> = {
  air: BlockId.Air,
  воздух: BlockId.Air,
  clear: BlockId.Air,
  stone: BlockId.Stone,
  камень: BlockId.Stone,
  cobble: BlockId.Cobblestone,
  cobblestone: BlockId.Cobblestone,
  булыжник: BlockId.Cobblestone,
  grass: BlockId.Grass,
  трава: BlockId.Grass,
  dirt: BlockId.Dirt,
  земля: BlockId.Dirt,
  sand: BlockId.Sand,
  песок: BlockId.Sand,
  glass: BlockId.Glass,
  стекло: BlockId.Glass,
  oak: BlockId.OakPlanks,
  planks: BlockId.OakPlanks,
  доски: BlockId.OakPlanks,
  bricks: BlockId.Bricks,
  кирпич: BlockId.Bricks,
  кирпичи: BlockId.Bricks,
  obsidian: BlockId.Obsidian,
  обсидиан: BlockId.Obsidian,
  glowstone: BlockId.Glowstone,
  светокамень: BlockId.Glowstone,
  gold: BlockId.GoldBlock,
  золото: BlockId.GoldBlock,
  diamond: BlockId.DiamondBlock,
  алмаз: BlockId.DiamondBlock,
  emerald: BlockId.EmeraldBlock,
  изумруд: BlockId.EmeraldBlock,
  water: BlockId.Water,
  вода: BlockId.Water,
  snow: BlockId.Snow,
  снег: BlockId.Snow,
  ice: BlockId.Ice,
  лед: BlockId.Ice,
  лёд: BlockId.Ice,
  wool: BlockId.WoolWhite,
  шерсть: BlockId.WoolWhite,
};

export function parseTerraformingBlock(raw: string | undefined): BlockId | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return TERRAFORM_BLOCKS[key] ?? null;
}

/**
 * Generates horizontal platform edits for `/fill <block> <radius>` (radius clamped 1..10).
 * When blockId is Air, clears a 4-block-tall walking corridor above player's feet; otherwise lays a solid slab beneath feet.
 */
export function computeFillPlatformBlocks(
  playerX: number,
  playerY: number,
  playerZ: number,
  radius: number,
  blockId: BlockId,
): WorldVoxelEdit[] {
  const r = Math.max(1, Math.min(10, Math.round(radius)));
  const cx = Math.floor(playerX);
  const cz = Math.floor(playerZ);
  const footY = Math.max(1, Math.min(60, Math.floor(playerY)));
  const edits: WorldVoxelEdit[] = [];

  if (blockId === BlockId.Air) {
    for (let dy = 0; dy < 4; dy++) {
      const y = footY + dy;
      if (y < 1 || y > 62) continue;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          edits.push({ x: cx + dx, y, z: cz + dz, blockId: BlockId.Air });
        }
      }
    }
    return edits;
  }

  const slabY = Math.max(1, footY - 1);
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      edits.push({ x: cx + dx, y: slabY, z: cz + dz, blockId });
    }
  }
  return edits;
}

/**
 * Generates solid or hollow voxel sphere edits for `/sphere <block> <radius> [hollow]` (radius clamped 2..9).
 */
export function computeSphereBlocks(
  centerX: number,
  centerY: number,
  centerZ: number,
  radius: number,
  blockId: BlockId,
  hollow = false,
): WorldVoxelEdit[] {
  const r = Math.max(2, Math.min(9, Math.round(radius)));
  const cx = Math.floor(centerX);
  const cy = Math.max(2, Math.min(58, Math.floor(centerY)));
  const cz = Math.floor(centerZ);
  const outerSq = (r + 0.35) * (r + 0.35);
  const innerSq = hollow ? (r - 0.85) * (r - 0.85) : -1;
  const edits: WorldVoxelEdit[] = [];

  for (let dy = -r; dy <= r; dy++) {
    const y = cy + dy;
    if (y < 1 || y > 62) continue;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq <= outerSq && (!hollow || dSq >= innerSq)) {
          edits.push({ x: cx + dx, y, z: cz + dz, blockId });
        }
      }
    }
  }
  return edits;
}

/**
 * Generates a stepped architectural pyramid for `/pyramid <block> [radius] [hollow]` (radius clamped 2..10).
 */
export function computePyramidBlocks(
  centerX: number,
  baseY: number,
  centerZ: number,
  radius: number,
  blockId: BlockId,
  hollow = false,
): WorldVoxelEdit[] {
  const r = Math.max(2, Math.min(10, Math.round(radius)));
  const cx = Math.floor(centerX);
  const startY = Math.max(1, Math.min(54, Math.floor(baseY)));
  const cz = Math.floor(centerZ);
  const edits: WorldVoxelEdit[] = [];

  for (let dy = 0; dy <= r; dy++) {
    const y = startY + dy;
    if (y > 62) break;
    const span = r - dy;
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        const isShell =
          dy === 0 ||
          dy === r ||
          Math.abs(dx) === span ||
          Math.abs(dz) === span;
        if (!hollow || isShell) {
          edits.push({ x: cx + dx, y, z: cz + dz, blockId });
        }
      }
    }
  }
  return edits;
}

/**
 * Projects a blueprint's local (dx = right, dy = up, dz = forward) coordinates
 * into world coordinates aligned to the player's nearest cardinal yaw direction.
 */
export function computeBlueprintWorldBlocks(
  blueprintId: BlueprintId,
  playerX: number,
  playerY: number,
  playerZ: number,
  yawRad: number,
): WorldVoxelEdit[] {
  const bp = STRUCTURE_BLUEPRINTS[blueprintId];
  // Three.js camera forward on XZ plane is (-sin(yaw), -cos(yaw))
  const fxRaw = -Math.sin(yawRad);
  const fzRaw = -Math.cos(yawRad);

  let fx = 0;
  let fz = -1;
  if (Math.abs(fxRaw) >= Math.abs(fzRaw)) {
    fx = fxRaw >= 0 ? 1 : -1;
    fz = 0;
  } else {
    fx = 0;
    fz = fzRaw >= 0 ? 1 : -1;
  }
  // Right vector perpendicular to forward on XZ plane: ( -fz, fx )
  const rx = -fz;
  const rz = fx;

  const baseX = Math.floor(playerX) + fx * bp.forwardOffset;
  const baseY = Math.max(2, Math.min(54, Math.floor(playerY) - 1));
  const baseZ = Math.floor(playerZ) + fz * bp.forwardOffset;

  return bp.voxels
    .map((v) => ({
      x: baseX + rx * v.dx + fx * v.dz,
      y: baseY + v.dy,
      z: baseZ + rz * v.dx + fz * v.dz,
      blockId: v.block,
    }))
    .filter((v) => v.y >= 1 && v.y <= 62);
}

/**
 * Bounded FIFO ring-buffer storing batch voxel edits for instant `/undo` / `Ctrl+Z`.
 */
export class BuildUndoHistory {
  private readonly stack: UndoBatch[] = [];

  constructor(private readonly maxEntries = 20) {}

  push(batch: UndoBatch): void {
    if (batch.previousBlocks.length === 0) return;
    this.stack.push(batch);
    while (this.stack.length > this.maxEntries) {
      this.stack.shift();
    }
  }

  pop(): UndoBatch | null {
    return this.stack.pop() ?? null;
  }

  clear(): void {
    this.stack.length = 0;
  }

  get size(): number {
    return this.stack.length;
  }
}
