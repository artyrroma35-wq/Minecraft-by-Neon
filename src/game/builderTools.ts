import { BlockId, getItemDef } from './blocks';
import { HOTBAR_SIZE, type InventorySlot } from './crafting';

export type BlueprintId = 'house' | 'tower' | 'bridge' | 'portal' | 'farm';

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
};

export const BLUEPRINT_LIST: readonly BlueprintMeta[] = [
  STRUCTURE_BLUEPRINTS.house,
  STRUCTURE_BLUEPRINTS.tower,
  STRUCTURE_BLUEPRINTS.bridge,
  STRUCTURE_BLUEPRINTS.portal,
  STRUCTURE_BLUEPRINTS.farm,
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
};

export function parseBlueprintId(raw: string | undefined): BlueprintId | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return BLUEPRINT_ALIASES[key] ?? null;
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
