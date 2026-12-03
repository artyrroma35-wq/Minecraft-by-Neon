import { BlockId } from './blocks';

export type BlueprintId =
  | 'spire'
  | 'citadel'
  | 'temple'
  | 'observatory'
  | 'tower'
  | 'bridge'
  | 'house'
  | 'arena';

export interface BlueprintDef {
  id: BlueprintId;
  nameRu: string;
  descRu: string;
}

export const BLUEPRINTS: readonly BlueprintDef[] = [
  { id: 'spire', nameRu: 'Шпиль vNeon', descRu: 'Монументальный кристальный обелиск с маяком на вершине' },
  { id: 'citadel', nameRu: 'Цитадель Эфира', descRu: 'Крепость с 4 башнями, призмариновыми воротами и маяком' },
  { id: 'temple', nameRu: 'Храм Аметиста', descRu: 'Колонный святилищный павильон из песчаника и кристаллов' },
  { id: 'observatory', nameRu: 'Обсерватория', descRu: 'Стеклянный купол и каменный подиум с фонарями' },
  { id: 'tower', nameRu: 'Сторожевая башня', descRu: 'Высокая башня с обзорной площадкой и маяками' },
  { id: 'bridge', nameRu: 'Кристальный мост', descRu: 'Арочный мост длиной 14 блоков с перилами и фонарями' },
  { id: 'house', nameRu: 'Дом Зодчего', descRu: 'Уютный дом с панорамными окнами, верстаком и светом' },
  { id: 'arena', nameRu: 'Боевая арена', descRu: 'Круглая арена с ярусными трибунами и неоновым центром' },
];

export interface VoxelEdit {
  x: number;
  y: number;
  z: number;
  id: BlockId;
}

export interface UndoRecord {
  label: string;
  previous: VoxelEdit[];
}

export function generateBlueprintEdits(
  id: BlueprintId,
  ox: number,
  oy: number,
  oz: number,
): VoxelEdit[] {
  const edits: VoxelEdit[] = [];
  const put = (dx: number, dy: number, dz: number, block: BlockId) => {
    edits.push({ x: ox + dx, y: oy + dy, z: oz + dz, id: block });
  };

  if (id === 'spire') {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (Math.abs(dx) + Math.abs(dz) <= 4) {
          put(dx, 0, dz, Math.abs(dx) === 3 || Math.abs(dz) === 3 ? BlockId.Obsidian : BlockId.StoneBricks);
        }
      }
    }
    for (let y = 1; y <= 18; y++) {
      const r = y <= 5 ? 2 : y <= 12 ? 1 : 0;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) + Math.abs(dz) > r) continue;
          const blk =
            dx === 0 && dz === 0
              ? y % 3 === 0
                ? BlockId.PrismarineCore
                : BlockId.AmethystCrystal
              : y % 2 === 0
                ? BlockId.Obsidian
                : BlockId.AmethystCrystal;
          put(dx, y, dz, blk);
        }
      }
    }
    put(0, 19, 0, BlockId.NeonBeacon);
    return edits;
  }

  if (id === 'house') {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        put(dx, 0, dz, BlockId.OakPlanks);
        const wall = Math.abs(dx) === 3 || Math.abs(dz) === 3;
        const corner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
        for (let y = 1; y <= 4; y++) {
          if (wall) {
            if (dz === 3 && dx === 0 && y <= 2) {
              put(dx, y, dz, BlockId.Air);
            } else if (corner) {
              put(dx, y, dz, BlockId.OakLog);
            } else if (y === 2 && (Math.abs(dx) <= 1 || Math.abs(dz) <= 1)) {
              put(dx, y, dz, BlockId.Glass);
            } else {
              put(dx, y, dz, BlockId.OakPlanks);
            }
          } else {
            put(dx, y, dz, BlockId.Air);
          }
        }
        put(dx, 5, dz, Math.abs(dx) === 3 || Math.abs(dz) === 3 ? BlockId.StoneBricks : BlockId.OakPlanks);
      }
    }
    put(-2, 1, -2, BlockId.CraftingTable);
    put(2, 3, -2, BlockId.Lantern);
    put(-2, 3, 2, BlockId.Lantern);
    return edits;
  }

  if (id === 'tower') {
    for (let y = 0; y <= 14; y++) {
      const r = y === 14 ? 3 : 2;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const edge = Math.abs(dx) === r || Math.abs(dz) === r;
          if (y === 0 || y === 13) {
            put(dx, y, dz, BlockId.StoneBricks);
          } else if (y === 14) {
            if (edge && (dx + dz) % 2 === 0) put(dx, y, dz, BlockId.Obsidian);
          } else if (edge) {
            const corner = Math.abs(dx) === r && Math.abs(dz) === r;
            put(dx, y, dz, corner ? BlockId.Basalt : y % 4 === 2 && (dx === 0 || dz === 0) ? BlockId.Glass : BlockId.StoneBricks);
          } else {
            put(dx, y, dz, BlockId.Air);
          }
        }
      }
    }
    put(0, 14, 0, BlockId.NeonBeacon);
    return edits;
  }

  if (id === 'bridge') {
    for (let z = 0; z < 14; z++) {
      const arch = z >= 3 && z <= 10 ? 1 : 0;
      for (let x = -2; x <= 2; x++) {
        put(x, arch, -z, x === 0 ? BlockId.PrismarineCore : BlockId.StoneBricks);
        if (Math.abs(x) === 2) {
          put(x, arch + 1, -z, z % 3 === 0 ? BlockId.Lantern : BlockId.Basalt);
        }
      }
    }
    return edits;
  }

  if (id === 'observatory') {
    const r = 5;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dz);
        if (d <= r) {
          put(dx, 0, dz, d < 2 ? BlockId.PrismarineCore : BlockId.Basalt);
          for (let y = 1; y <= r + 1; y++) {
            const d3 = Math.hypot(dx, y - 1, dz);
            if (d3 <= r + 0.3 && d3 >= r - 0.85) {
              put(dx, y, dz, y === 1 ? BlockId.StoneBricks : BlockId.Glass);
            } else if (d3 < r - 0.85) {
              put(dx, y, dz, BlockId.Air);
            }
          }
        }
      }
    }
    put(0, 1, 0, BlockId.NeonBeacon);
    return edits;
  }

  if (id === 'temple') {
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        put(dx, 0, dz, (dx + dz) % 2 === 0 ? BlockId.Sandstone : BlockId.StoneBricks);
        const cornerPillar = Math.abs(dx) === 4 && Math.abs(dz) === 4;
        const midPillar = (Math.abs(dx) === 4 && dz === 0) || (Math.abs(dz) === 4 && dx === 0);
        if (cornerPillar || midPillar) {
          for (let y = 1; y <= 6; y++) put(dx, y, dz, y === 6 ? BlockId.PrismarineCore : BlockId.Sandstone);
        }
        put(dx, 7, dz, Math.abs(dx) <= 3 && Math.abs(dz) <= 3 ? BlockId.AmethystCrystal : BlockId.Obsidian);
      }
    }
    put(0, 1, 0, BlockId.NeonBeacon);
    return edits;
  }

  if (id === 'arena') {
    const r = 8;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dz);
        if (d <= r) {
          put(dx, 0, dz, d < 2.2 ? BlockId.PrismarineCore : d > r - 2 ? BlockId.Obsidian : BlockId.StoneBricks);
          if (d >= r - 1.2) {
            for (let y = 1; y <= 4; y++) {
              put(dx, y, dz, y === 4 && (dx + dz) % 2 === 0 ? BlockId.Lantern : BlockId.Basalt);
            }
          }
        }
      }
    }
    return edits;
  }

  // Citadel
  for (let dz = -6; dz <= 6; dz++) {
    for (let dx = -6; dx <= 6; dx++) {
      put(dx, 0, dz, BlockId.StoneBricks);
      const wall = Math.abs(dx) === 6 || Math.abs(dz) === 6;
      const tower = Math.abs(dx) >= 4 && Math.abs(dz) >= 4;
      if (tower) {
        for (let y = 1; y <= 9; y++) {
          const edge = Math.abs(dx) === 6 || Math.abs(dz) === 6 || Math.abs(dx) === 4 || Math.abs(dz) === 4;
          if (edge) put(dx, y, dz, y === 9 ? BlockId.PrismarineCore : BlockId.Obsidian);
        }
      } else if (wall) {
        const gate = dz === 6 && Math.abs(dx) <= 1;
        for (let y = 1; y <= 5; y++) {
          if (gate && y <= 3) put(dx, y, dz, BlockId.Air);
          else put(dx, y, dz, y === 5 && (dx + dz) % 2 === 0 ? BlockId.Lantern : BlockId.StoneBricks);
        }
      }
    }
  }
  put(0, 1, 0, BlockId.NeonBeacon);
  return edits;
}

export function generateFillEdits(
  ox: number,
  oy: number,
  oz: number,
  radius: number,
  block: BlockId,
): VoxelEdit[] {
  const r = Math.max(1, Math.min(12, Math.floor(radius)));
  const edits: VoxelEdit[] = [];
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      edits.push({ x: ox + dx, y: oy, z: oz + dz, id: block });
    }
  }
  return edits;
}

export function generateSphereEdits(
  ox: number,
  oy: number,
  oz: number,
  radius: number,
  block: BlockId,
  hollow: boolean,
): VoxelEdit[] {
  const r = Math.max(1, Math.min(10, Math.floor(radius)));
  const edits: VoxelEdit[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dy, dz);
        if (d <= r + 0.35 && (!hollow || d >= r - 0.85)) {
          edits.push({ x: ox + dx, y: oy + dy, z: oz + dz, id: block });
        }
      }
    }
  }
  return edits;
}

export function generateRingEdits(
  ox: number,
  oy: number,
  oz: number,
  radius: number,
  height: number,
  block: BlockId,
): VoxelEdit[] {
  const r = Math.max(2, Math.min(14, Math.floor(radius)));
  const h = Math.max(1, Math.min(10, Math.floor(height)));
  const edits: VoxelEdit[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dz);
        if (d <= r + 0.4 && d >= r - 0.8) {
          edits.push({ x: ox + dx, y: oy + dy, z: oz + dz, id: block });
        }
      }
    }
  }
  return edits;
}
