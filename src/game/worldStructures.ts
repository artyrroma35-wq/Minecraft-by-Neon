import { BlockId } from './blocks';
import { STRONGHOLD_PORTAL_X, STRONGHOLD_PORTAL_Z } from './endDimension';
import { SeededNoise } from './noise';
import {
  type BiomeType,
  blockIndex,
  CHUNK_HEIGHT,
  CHUNK_SIZE,
  SEA_LEVEL,
  worldToChunk,
  worldToLocal,
} from './world';

/**
 * Places deterministic Overworld surface landmarks & procedural outer ruins inside a chunk:
 * Explorer Cabin, Village Trading Post, Ruined Nether Portal, Desert Pyramid, Stronghold Sanctuary,
 * Pillager Outpost, Sunken Shipwreck, Ocean Monument, and sparse outer ruins.
 */
export function placeStructuresInChunk(
  blocks: Uint8Array,
  cx: number,
  cz: number,
  heights: Int16Array,
  biomes: BiomeType[],
  detailNoise: SeededNoise,
): void {
  const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 1 || y >= CHUNK_HEIGHT - 1) return;
    blocks[blockIndex(lx, y, lz)] = id;
  };

  // 1. Explorer Wooden Cabin in chunk (-3, 2)
  if (cx === -3 && cz === 2) {
    const baseY = Math.max(SEA_LEVEL + 2, heights[8 * CHUNK_SIZE + 8]);
    const x0 = 5;
    const z0 = 5;
    const w = 6;
    const d = 6;

    for (let dz = 0; dz < d; dz++) {
      for (let dx = 0; dx < w; dx++) {
        for (let y = Math.max(2, baseY - 4); y <= baseY; y++) {
          setLocal(x0 + dx, y, z0 + dz, y === baseY ? BlockId.OakPlanks : BlockId.Cobblestone);
        }
        for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
          setLocal(x0 + dx, y, z0 + dz, BlockId.Air);
        }
      }
    }

    for (let dy = 1; dy <= 3; dy++) {
      for (let dz = 0; dz < d; dz++) {
        for (let dx = 0; dx < w; dx++) {
          const onEdgeX = dx === 0 || dx === w - 1;
          const onEdgeZ = dz === 0 || dz === d - 1;
          if (!onEdgeX && !onEdgeZ) continue;
          const isCorner = onEdgeX && onEdgeZ;
          const isDoor = dz === d - 1 && dx === 2 && (dy === 1 || dy === 2);
          const isWindow = dy === 2 && ((onEdgeX && (dz === 2 || dz === 3)) || (dz === 0 && (dx === 2 || dx === 3)));

          if (isDoor) {
            setLocal(x0 + dx, baseY + dy, z0 + dz, dy === 1 ? BlockId.DoorClosed : BlockId.Air);
          } else if (isCorner) {
            setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.OakLog);
          } else if (isWindow) {
            setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.Glass);
          } else {
            setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.OakPlanks);
          }
        }
      }
    }

    for (let dz = 0; dz < d; dz++) {
      for (let dx = 0; dx < w; dx++) {
        setLocal(x0 + dx, baseY + 4, z0 + dz, BlockId.OakLog);
      }
    }
    for (let dz = 1; dz < d - 1; dz++) {
      for (let dx = 1; dx < w - 1; dx++) {
        setLocal(x0 + dx, baseY + 5, z0 + dz, BlockId.OakPlanks);
      }
    }

    setLocal(x0 + 1, baseY + 1, z0 + 1, BlockId.Chest);
    setLocal(x0 + 2, baseY + 1, z0 + 1, BlockId.Furnace);
    setLocal(x0 + 3, baseY + 1, z0 + 1, BlockId.CraftingTable);
    setLocal(x0 + 4, baseY + 1, z0 + 1, BlockId.Bed);
    setLocal(x0 + 4, baseY + 1, z0 + 4, BlockId.Jukebox);
    setLocal(x0 + 1, baseY + 2, z0 + 4, BlockId.Torch);
    setLocal(x0 + 3, baseY + 2, z0 + d, BlockId.Lantern);
    for (let fy = Math.max(2, baseY - 3); fy <= baseY; fy++) {
      setLocal(x0 + 2, fy, z0 + d, BlockId.Cobblestone);
      setLocal(x0 + 1, fy, z0 + d + 1, BlockId.Cobblestone);
    }
    setLocal(x0 + 2, baseY + 1, z0 + d, BlockId.PressurePlate);
    setLocal(x0 + 2, baseY + 2, z0 + d, BlockId.Air);
    setLocal(x0 + 1, baseY + 1, z0 + d + 1, BlockId.Campfire);
    setLocal(x0 + 1, baseY + 2, z0 + d + 1, BlockId.Air);
    setLocal(x0 + 1, baseY + 3, z0 + d + 1, BlockId.Air);
    return;
  }

  // 1b. Village Trading Post in chunk (3, -2)
  if (cx === 3 && cz === -2) {
    const baseY = Math.max(SEA_LEVEL + 2, heights[7 * CHUNK_SIZE + 8]);
    const x0 = 5;
    const z0 = 5;
    for (let dz = 0; dz < 6; dz++) {
      for (let dx = 0; dx < 6; dx++) {
        for (let y = Math.max(2, baseY - 4); y <= baseY; y++) {
          setLocal(x0 + dx, y, z0 + dz, y === baseY ? BlockId.Cobblestone : BlockId.MossyCobble);
        }
        for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
          setLocal(x0 + dx, y, z0 + dz, BlockId.Air);
        }
      }
    }
    for (let dy = 1; dy <= 3; dy++) {
      setLocal(x0, baseY + dy, z0, BlockId.SpruceLog);
      setLocal(x0 + 5, baseY + dy, z0, BlockId.SpruceLog);
      setLocal(x0, baseY + dy, z0 + 5, BlockId.SpruceLog);
      setLocal(x0 + 5, baseY + dy, z0 + 5, BlockId.SpruceLog);
      for (let dx = 1; dx <= 4; dx++) {
        setLocal(x0 + dx, baseY + dy, z0, dy === 2 && (dx === 2 || dx === 3) ? BlockId.Glass : BlockId.OakPlanks);
      }
    }
    for (let dz = 0; dz < 6; dz++) {
      for (let dx = 0; dx < 6; dx++) {
        const isBorder = dx === 0 || dx === 5 || dz === 0 || dz === 5;
        setLocal(x0 + dx, baseY + 4, z0 + dz, isBorder ? BlockId.SpruceLog : BlockId.OakPlanks);
      }
    }
    for (let dx = 1; dx <= 4; dx++) {
      setLocal(x0 + dx, baseY + 1, z0 + 3, BlockId.OakSlab);
    }
    setLocal(x0 + 1, baseY + 1, z0 + 1, BlockId.Chest);
    setLocal(x0 + 2, baseY + 1, z0 + 1, BlockId.Anvil);
    setLocal(x0 + 4, baseY + 1, z0 + 1, BlockId.EmeraldBlock);
    setLocal(x0 + 1, baseY + 3, z0 + 5, BlockId.Lantern);
    setLocal(x0 + 4, baseY + 3, z0 + 5, BlockId.Lantern);
    setLocal(x0 - 2, baseY + 1, z0 + 2, BlockId.HayBale);
    setLocal(x0 - 2, baseY + 1, z0 + 3, BlockId.HayBale);
    setLocal(x0 - 2, baseY + 2, z0 + 2, BlockId.HayBale);
    for (let dx = 1; dx <= 4; dx++) {
      setLocal(x0 + dx, baseY, z0 + 7, BlockId.Farmland);
      setLocal(x0 + dx, baseY + 1, z0 + 7, BlockId.WheatStage2);
    }
    for (let dz = 0; dz <= 6; dz++) {
      for (let fy = Math.max(2, baseY - 3); fy <= baseY; fy++) {
        setLocal(x0 + 7, fy, z0 + dz, BlockId.Cobblestone);
      }
      setLocal(x0 + 7, baseY + 1, z0 + dz, dz === 1 || dz === 5 ? BlockId.PoweredRail : BlockId.Rail);
      setLocal(x0 + 7, baseY + 2, z0 + dz, BlockId.Air);
      setLocal(x0 + 7, baseY + 3, z0 + dz, BlockId.Air);
    }
    return;
  }

  // 1c. Ruined Nether Portal landmark in chunk (-2, -4)
  if (cx === -2 && cz === -4) {
    const baseY = Math.max(SEA_LEVEL + 2, heights[8 * CHUNK_SIZE + 8]);
    for (let dz = 5; dz <= 11; dz++) {
      for (let dx = 4; dx <= 11; dx++) {
        for (let y = Math.max(2, baseY - 3); y <= baseY; y++) {
          const isCenter = dx >= 6 && dx <= 9 && dz >= 7 && dz <= 9;
          setLocal(dx, y, dz, isCenter ? BlockId.Netherrack : BlockId.MossyCobble);
        }
        for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
          setLocal(dx, y, dz, BlockId.Air);
        }
      }
    }
    for (let dx = 6; dx <= 9; dx++) {
      setLocal(dx, baseY + 1, 8, BlockId.Obsidian);
      setLocal(dx, baseY + 5, 8, BlockId.Obsidian);
    }
    for (let dy = 2; dy <= 4; dy++) {
      setLocal(6, baseY + dy, 8, BlockId.Obsidian);
      setLocal(9, baseY + dy, 8, BlockId.Obsidian);
    }
    setLocal(5, baseY + 1, 9, BlockId.Glowstone);
    setLocal(10, baseY + 1, 9, BlockId.Lantern);
    setLocal(8, baseY + 1, 10, BlockId.Chest);
    return;
  }

  // 1d. Grand Desert Pyramid Dungeon in chunk (2, 2)
  if (cx === 2 && cz === 2) {
    const baseY = Math.max(SEA_LEVEL + 3, Math.min(CHUNK_HEIGHT - 16, heights[8 * CHUNK_SIZE + 8]));
    buildDesertPyramid(blocks, baseY);
    return;
  }

  // 1e. Overworld Stronghold End Portal Sanctuary
  const shCx = worldToChunk(STRONGHOLD_PORTAL_X);
  const shCz = worldToChunk(STRONGHOLD_PORTAL_Z);
  if (cx === shCx && cz === shCz) {
    const lcX = worldToLocal(STRONGHOLD_PORTAL_X);
    const lcZ = worldToLocal(STRONGHOLD_PORTAL_Z);
    const baseY = Math.max(SEA_LEVEL + 2, Math.min(CHUNK_HEIGHT - 12, heights[lcZ * CHUNK_SIZE + lcX]));
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const lx = lcX + dx;
        const lz = lcZ + dz;
        for (let fy = Math.max(2, baseY - 5); fy <= baseY; fy++) {
          const isRim = Math.abs(dx) === 4 || Math.abs(dz) === 4;
          setLocal(lx, fy, lz, isRim ? BlockId.MossyCobble : BlockId.Cobblestone);
        }
        for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
          setLocal(lx, y, lz, BlockId.Air);
        }
        if (Math.abs(dx) === 4 && Math.abs(dz) === 4) {
          for (let dy = 1; dy <= 5; dy++) {
            setLocal(lx, baseY + dy, lz, dy === 5 ? BlockId.PurpurBlock : BlockId.MossyCobble);
          }
          setLocal(lx, baseY + 6, lz, BlockId.Lantern);
        }
      }
    }
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        setLocal(lcX + dx, baseY - 1, lcZ + dz, BlockId.Obsidian);
        setLocal(lcX + dx, baseY, lcZ + dz, BlockId.Lava);
        setLocal(lcX + dx, baseY + 1, lcZ + dz, BlockId.Air);
      }
    }
    for (let d = -1; d <= 1; d++) {
      setLocal(lcX + d, baseY + 1, lcZ - 2, BlockId.EndPortalFrameEye);
      setLocal(lcX - 2, baseY + 1, lcZ + d, BlockId.EndPortalFrameEye);
      setLocal(lcX + 2, baseY + 1, lcZ + d, BlockId.EndPortalFrameEye);
      setLocal(lcX + d, baseY + 1, lcZ + 2, BlockId.EndPortalFrame);
    }
    setLocal(lcX - 3, baseY + 1, lcZ + 3, BlockId.Chest);
    setLocal(lcX + 3, baseY + 1, lcZ + 3, BlockId.Bookshelf);
    setLocal(lcX + 3, baseY + 2, lcZ + 3, BlockId.Lantern);
    return;
  }

  // 1f. Pillager Outpost Watchtower in chunk (2, -3)
  if (cx === 2 && cz === -3) {
    const baseY = Math.max(SEA_LEVEL + 2, Math.min(CHUNK_HEIGHT - 14, heights[14 * CHUNK_SIZE + 6]));
    const x0 = 4;
    const z0 = 9;
    for (let dz = 0; dz < 6; dz++) {
      for (let dx = 0; dx < 6; dx++) {
        for (let fy = Math.max(2, baseY - 5); fy <= baseY; fy++) {
          setLocal(x0 + dx, fy, z0 + dz, BlockId.Cobblestone);
        }
        for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
          setLocal(x0 + dx, y, z0 + dz, BlockId.Air);
        }
      }
    }
    for (let dy = 1; dy <= 8; dy++) {
      for (let dz = 0; dz < 6; dz++) {
        for (let dx = 0; dx < 6; dx++) {
          const onEdge = dx === 0 || dx === 5 || dz === 0 || dz === 5;
          const isCorner = (dx === 0 || dx === 5) && (dz === 0 || dz === 5);
          const isDoor = dz === 5 && (dx === 2 || dx === 3) && dy <= 2;
          if (isDoor) continue;
          if (dy === 4 || dy === 8) {
            setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.OakPlanks);
          } else if (isCorner) {
            setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.SpruceLog);
          } else if (onEdge && dy < 8) {
            const isWindow = (dy === 2 || dy === 6) && (dx === 2 || dx === 3 || dz === 2 || dz === 3);
            setLocal(x0 + dx, baseY + dy, z0 + dz, isWindow ? BlockId.Air : BlockId.Cobblestone);
          }
        }
      }
    }
    for (let dx = 0; dx < 6; dx++) {
      setLocal(x0 + dx, baseY + 9, z0, BlockId.OakFence);
      setLocal(x0 + dx, baseY + 9, z0 + 5, BlockId.OakFence);
    }
    setLocal(x0 + 2, baseY + 9, z0 + 2, BlockId.Chest);
    setLocal(x0 + 3, baseY + 9, z0 + 2, BlockId.SmithingTable);
    setLocal(x0 + 1, baseY + 9, z0 + 1, BlockId.Lantern);
    setLocal(x0 + 4, baseY + 9, z0 + 4, BlockId.Lantern);
    for (let dy = 1; dy <= 8; dy++) {
      setLocal(x0 + 1, baseY + dy, z0 + 4, BlockId.Ladder);
    }
    return;
  }

  // 1g. Sunken Shipwreck in chunk (1, 1)
  if (cx === 1 && cz === 1) {
    const hullY = 14;
    for (let dz = 9; dz <= 14; dz++) {
      for (let dx = 4; dx <= 12; dx++) {
        for (let y = hullY; y <= SEA_LEVEL; y++) {
          setLocal(dx, y, dz, BlockId.Water);
        }
        const isRim = dx === 4 || dx === 12 || dz === 9 || dz === 14;
        setLocal(dx, hullY, dz, BlockId.SpruceLog);
        if (isRim) {
          setLocal(dx, hullY + 1, dz, BlockId.OakPlanks);
          setLocal(dx, hullY + 2, dz, BlockId.OakPlanks);
        }
      }
    }
    for (let my = hullY + 1; my <= SEA_LEVEL - 1; my++) {
      setLocal(8, my, 11, BlockId.OakLog);
    }
    setLocal(6, hullY + 1, 11, BlockId.Chest);
    setLocal(10, hullY + 1, 11, BlockId.SeaLantern);
    return;
  }

  // 1h. Ocean Monument Temple in chunk (-3, -3)
  if (cx === -3 && cz === -3) {
    const floorY = 11;
    for (let dz = 3; dz <= 13; dz++) {
      for (let dx = 3; dx <= 13; dx++) {
        for (let y = floorY; y <= SEA_LEVEL; y++) {
          setLocal(dx, y, dz, BlockId.Water);
        }
        setLocal(dx, floorY, dz, BlockId.Prismarine);
        const onWall = dx === 3 || dx === 13 || dz === 3 || dz === 13;
        if (onWall) {
          for (let dy = 1; dy <= 5; dy++) {
            const isEntrance = dz === 13 && dx >= 7 && dx <= 9 && dy <= 3;
            if (!isEntrance) {
              setLocal(dx, floorY + dy, dz, dy === 3 && (dx === 8 || dz === 8) ? BlockId.SeaLantern : BlockId.Prismarine);
            }
          }
        }
        if (dx >= 4 && dx <= 12 && dz >= 4 && dz <= 12) {
          setLocal(dx, floorY + 6, dz, BlockId.Prismarine);
        }
        if (dx >= 6 && dx <= 10 && dz >= 6 && dz <= 10) {
          setLocal(dx, floorY + 7, dz, BlockId.Prismarine);
        }
      }
    }
    setLocal(8, floorY + 1, 8, BlockId.GoldBlock);
    setLocal(8, floorY + 2, 8, BlockId.SeaLantern);
    setLocal(6, floorY + 1, 8, BlockId.Chest);
    setLocal(10, floorY + 1, 8, BlockId.Conduit);
    setLocal(8, floorY + 8, 8, BlockId.SeaLantern);
    return;
  }

  // 2. Procedural Outer Landmarks
  if (Math.abs(cx) <= 2 && Math.abs(cz) <= 2) return;
  const structHash = detailNoise.coordHash(cx * 17 + 3, 91, cz * 19 - 7);
  if (structHash < 0.94) return;

  const centerIdx = 8 * CHUNK_SIZE + 8;
  const baseY = heights[centerIdx];
  const biome = biomes[centerIdx];
  if (baseY <= SEA_LEVEL + 1 || baseY >= CHUNK_HEIGHT - 15) return;

  if (biome === 'Desert') {
    buildDesertPyramid(blocks, baseY);
  } else if (biome === 'Plains' || biome === 'Oak Forest' || biome === 'Birch Forest' || biome === 'Taiga') {
    for (let lz = 6; lz <= 10; lz++) {
      for (let lx = 6; lx <= 10; lx++) {
        for (let fy = Math.max(2, baseY - 3); fy <= baseY; fy++) {
          setLocal(lx, fy, lz, BlockId.MossyCobble);
        }
        for (let dy = 1; dy <= 6; dy++) {
          const onWall = lx === 6 || lx === 10 || lz === 6 || lz === 10;
          const isDoor = lz === 10 && lx === 8 && dy <= 2;
          const isBattlement = dy === 6 && (lx + lz) % 2 === 0;
          if (isDoor) {
            setLocal(lx, baseY + dy, lz, BlockId.Air);
          } else if (onWall && (dy < 6 || isBattlement)) {
            const wallId = (lx + dy + lz) % 4 === 0 ? BlockId.MossyCobble : BlockId.Cobblestone;
            setLocal(lx, baseY + dy, lz, dy === 3 && (lx === 8 || lz === 8) ? BlockId.Air : wallId);
          } else {
            setLocal(lx, baseY + dy, lz, BlockId.Air);
          }
        }
      }
    }
    setLocal(8, baseY + 1, 7, BlockId.Chest);
    setLocal(7, baseY + 2, 7, BlockId.Lantern);
    setLocal(9, baseY + 2, 7, BlockId.Lantern);
  }
}

/**
 * Builds a grand Desert Pyramid with stepped sandstone roof, twin carved front towers,
 * vaulted sanctum, and an underground treasure shaft guarded by a Pressure Plate + 3x3 TNT trap
 * and 4 treasure chests.
 */
export function buildDesertPyramid(blocks: Uint8Array, baseY: number): void {
  const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 2 || y >= CHUNK_HEIGHT - 1) return;
    blocks[blockIndex(lx, y, lz)] = id;
  };

  for (let lz = 1; lz <= 14; lz++) {
    for (let lx = 1; lx <= 14; lx++) {
      for (let fy = Math.max(2, baseY - 8); fy <= baseY; fy++) {
        setLocal(lx, fy, lz, BlockId.Sandstone);
      }
      for (let cy = baseY + 1; cy <= Math.min(CHUNK_HEIGHT - 2, baseY + 9); cy++) {
        setLocal(lx, cy, lz, BlockId.Air);
      }
    }
  }

  for (let layer = 0; layer < 6; layer++) {
    const min = 2 + layer;
    const max = 13 - layer;
    for (let lz = min; lz <= max; lz++) {
      for (let lx = min; lx <= max; lx++) {
        const onBorder = lx === min || lx === max || lz === min || lz === max;
        if (onBorder || layer === 5) {
          const isTrim = layer === 2 && (lx === 7 || lx === 8 || lz === 7 || lz === 8);
          setLocal(lx, baseY + 1 + layer, lz, isTrim ? BlockId.ChiseledSandstone : BlockId.Sandstone);
        } else {
          setLocal(lx, baseY + 1 + layer, lz, BlockId.Air);
        }
      }
    }
  }
  setLocal(7, baseY + 7, 7, BlockId.ChiseledSandstone);
  setLocal(8, baseY + 7, 7, BlockId.ChiseledSandstone);
  setLocal(7, baseY + 7, 8, BlockId.ChiseledSandstone);
  setLocal(8, baseY + 7, 8, BlockId.ChiseledSandstone);

  for (const tx of [1, 11]) {
    for (let dy = 1; dy <= 7; dy++) {
      for (let dz = 0; dz < 4; dz++) {
        for (let dx = 0; dx < 4; dx++) {
          const onWall = dx === 0 || dx === 3 || dz === 0 || dz === 3;
          if (!onWall && dy < 7) continue;
          const isGlyph = dy === 4 && (dx === 1 || dx === 2) && dz === 3;
          const isSlit = dy === 5 && dx === 1 && dz === 3;
          setLocal(
            tx + dx,
            baseY + dy,
            11 + dz,
            isSlit ? BlockId.Air : isGlyph ? BlockId.ChiseledSandstone : BlockId.Sandstone,
          );
        }
      }
    }
    setLocal(tx + 1, baseY + 8, 12, BlockId.Lantern);
  }

  for (let dy = 1; dy <= 3; dy++) {
    setLocal(7, baseY + dy, 13, BlockId.Air);
    setLocal(8, baseY + dy, 13, BlockId.Air);
    setLocal(7, baseY + dy, 12, BlockId.Air);
    setLocal(8, baseY + dy, 12, BlockId.Air);
  }
  setLocal(6, baseY + 3, 13, BlockId.ChiseledSandstone);
  setLocal(9, baseY + 3, 13, BlockId.ChiseledSandstone);

  setLocal(7, baseY, 7, BlockId.WoolBlue);
  setLocal(8, baseY, 7, BlockId.ChiseledSandstone);
  setLocal(7, baseY, 8, BlockId.ChiseledSandstone);
  setLocal(6, baseY, 7, BlockId.ChiseledSandstone);
  setLocal(7, baseY, 6, BlockId.ChiseledSandstone);
  setLocal(5, baseY + 2, 5, BlockId.Torch);
  setLocal(10, baseY + 2, 5, BlockId.Torch);
  setLocal(5, baseY + 2, 10, BlockId.Torch);
  setLocal(10, baseY + 2, 10, BlockId.Torch);

  const vaultY = Math.max(5, baseY - 5);
  for (let y = vaultY; y < baseY; y++) {
    for (let lz = 6; lz <= 8; lz++) {
      for (let lx = 6; lx <= 8; lx++) {
        setLocal(lx, y, lz, BlockId.Air);
      }
    }
  }
  const alcoves: Array<[number, number]> = [
    [5, 7],
    [9, 7],
    [7, 5],
    [7, 9],
  ];
  for (const [ax, az] of alcoves) {
    setLocal(ax, vaultY, az, BlockId.Chest);
    setLocal(ax, vaultY + 1, az, BlockId.Air);
  }
  for (let lz = 6; lz <= 8; lz++) {
    for (let lx = 6; lx <= 8; lx++) {
      setLocal(lx, vaultY - 1, lz, BlockId.TNT);
    }
  }
  setLocal(7, vaultY, 7, BlockId.PressurePlate);
}

/**
 * Carves underground Abandoned Mineshafts, Lush Caves, Hollow Amethyst Geodes,
 * and the Deep Dark Ancient City Sanctuary inside a chunk.
 */
export function placeUndergroundDungeonsInChunk(
  blocks: Uint8Array,
  cx: number,
  cz: number,
  heights: Int16Array,
  detailNoise: SeededNoise,
): void {
  const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 2 || y >= CHUNK_HEIGHT - 2) return;
    blocks[blockIndex(lx, y, lz)] = id;
  };

  // 1. Abandoned Mineshaft spanning chunks (0, 1) and (1, 1) at y = 12..15
  if ((cx === 0 || cx === 1) && cz === 1) {
    const floorY = 11;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 7; lz <= 9; lz++) {
        setLocal(lx, floorY, lz, BlockId.OakPlanks);
        for (let dy = 1; dy <= 3; dy++) {
          setLocal(lx, floorY + dy, lz, BlockId.Air);
        }
      }
      setLocal(lx, floorY + 1, 8, lx % 5 === 0 ? BlockId.PoweredRail : BlockId.Rail);

      if (lx % 4 === 2) {
        setLocal(lx, floorY + 1, 7, BlockId.OakFence);
        setLocal(lx, floorY + 2, 7, BlockId.OakFence);
        setLocal(lx, floorY + 1, 9, BlockId.OakFence);
        setLocal(lx, floorY + 2, 9, BlockId.OakFence);
        setLocal(lx, floorY + 3, 7, BlockId.OakPlanks);
        setLocal(lx, floorY + 3, 8, BlockId.OakPlanks);
        setLocal(lx, floorY + 3, 9, BlockId.OakPlanks);
        if (lx % 8 === 2) {
          setLocal(lx, floorY + 2, 8, BlockId.Lantern);
        }
      }

      if (lx % 5 === 3) {
        setLocal(lx, floorY + 3, 7, BlockId.Cobweb);
      }
      if (lx % 7 === 4) {
        setLocal(lx, floorY + 2, 6, BlockId.IronOre);
        setLocal(lx, floorY + 1, 10, cx === 1 ? BlockId.DiamondOre : BlockId.GoldOre);
      }
    }

    if (cx === 0) {
      for (let lz = 2; lz <= 14; lz++) {
        for (let lx = 7; lx <= 9; lx++) {
          setLocal(lx, floorY, lz, BlockId.OakPlanks);
          for (let dy = 1; dy <= 3; dy++) {
            setLocal(lx, floorY + dy, lz, BlockId.Air);
          }
        }
        setLocal(8, floorY + 1, lz, BlockId.Rail);
      }
      setLocal(7, floorY + 3, 4, BlockId.Cobweb);
      setLocal(9, floorY + 3, 12, BlockId.Cobweb);
      setLocal(4, floorY + 1, 7, BlockId.Chest);

      const surfY = Math.max(SEA_LEVEL + 2, heights[3 * CHUNK_SIZE + 8]);
      for (let y = floorY + 1; y <= surfY + 3; y++) {
        setLocal(8, y, 3, BlockId.Air);
        setLocal(8, y, 4, BlockId.Air);
        if (y <= surfY) {
          setLocal(8, y, 2, BlockId.Cobblestone);
          setLocal(8, y, 3, BlockId.Ladder);
        }
      }
      for (let dy = 1; dy <= 3; dy++) {
        setLocal(7, surfY + dy, 3, BlockId.OakFence);
        setLocal(9, surfY + dy, 3, BlockId.OakFence);
      }
      setLocal(7, surfY + 4, 3, BlockId.OakPlanks);
      setLocal(8, surfY + 4, 3, BlockId.OakPlanks);
      setLocal(9, surfY + 4, 3, BlockId.OakPlanks);
      setLocal(8, surfY + 3, 3, BlockId.Lantern);
    } else {
      setLocal(13, floorY + 1, 7, BlockId.Chest);
      setLocal(13, floorY + 2, 9, BlockId.Cobweb);
    }
  }

  // 2. Lush Caves
  const isFixedLush = (cx === -1 && cz === 1) || (cx === 2 && cz === -1);
  const lushHash = detailNoise.coordHash(cx * 23 + 7, 53, cz * 29 - 11);
  if (isFixedLush || (Math.abs(cx) >= 2 && lushHash > 0.78)) {
    const centerX = 8;
    const centerZ = 8;
    const centerY = 13;
    const invRadX2 = 1 / (5.6 * 5.6);
    const invRadY2 = 1 / (3.8 * 3.8);
    for (let dz = -6; dz <= 6; dz++) {
      for (let dx = -6; dx <= 6; dx++) {
        const lx = centerX + dx;
        const lz = centerZ + dz;
        if (lx < 1 || lx >= CHUNK_SIZE - 1 || lz < 1 || lz >= CHUNK_SIZE - 1) continue;
        const surfY = heights[lz * CHUNK_SIZE + lx];
        if (surfY < 20) continue;

        const horizTerm = (dx * dx + dz * dz) * invRadX2;
        for (let dy = -4; dy <= 4; dy++) {
          const y = centerY + dy;
          if (y < 4 || y >= surfY - 3) continue;
          const normDist = horizTerm + dy * dy * invRadY2;
          if (normDist < 0.85) {
            setLocal(lx, y, lz, y <= 10 ? BlockId.Water : BlockId.Air);
          } else if (normDist < 1.18) {
            setLocal(lx, y, lz, BlockId.MossBlock);
          }
        }
      }
    }
    for (let lz = 3; lz <= 13; lz++) {
      for (let lx = 3; lx <= 13; lx++) {
        const h = detailNoise.coordHash(cx * 16 + lx, 303, cz * 16 + lz);
        for (let y = 15; y >= 13; y--) {
          if (
            blocks[blockIndex(lx, y + 1, lz)] === BlockId.MossBlock &&
            blocks[blockIndex(lx, y, lz)] === BlockId.Air &&
            h > 0.76
          ) {
            setLocal(lx, y, lz, BlockId.GlowVines);
            if (h > 0.88 && blocks[blockIndex(lx, y - 1, lz)] === BlockId.Air) {
              setLocal(lx, y - 1, lz, h > 0.93 ? BlockId.GlowBerries : BlockId.GlowVines);
            }
            break;
          }
        }
        for (let y = 10; y <= 12; y++) {
          if (
            blocks[blockIndex(lx, y, lz)] === BlockId.MossBlock &&
            blocks[blockIndex(lx, y + 1, lz)] === BlockId.Air &&
            h < 0.24
          ) {
            setLocal(lx, y + 1, lz, h < 0.08 ? BlockId.FlowerYellow : BlockId.TallGrass);
            break;
          }
        }
      }
    }
  }

  // 3. Hollow Amethyst Geodes
  const isFixedGeode = (cx === 0 && cz === -1) || (cx === -2 && cz === 0);
  const geoHash = detailNoise.coordHash(cx * 37 + 11, 89, cz * 41 - 17);
  if (isFixedGeode || geoHash > 0.84) {
    const gx = 8;
    const gy = 10;
    const gz = 8;
    const outerR2 = 4.2 * 4.2;
    const midR2 = 3.2 * 3.2;
    const innerR2 = 2.2 * 2.2;
    for (let dy = -4; dy <= 4; dy++) {
      const dy2 = dy * dy;
      for (let dz = -4; dz <= 4; dz++) {
        const dyz2 = dy2 + dz * dz;
        for (let dx = -4; dx <= 4; dx++) {
          const dist2 = dyz2 + dx * dx;
          if (dist2 > outerR2) continue;
          const lx = gx + dx;
          const ly = gy + dy;
          const lz = gz + dz;
          if (dist2 > midR2) {
            setLocal(lx, ly, lz, BlockId.Obsidian);
          } else if (dist2 > innerR2) {
            setLocal(lx, ly, lz, BlockId.AmethystBlock);
          } else {
            setLocal(lx, ly, lz, BlockId.Air);
          }
        }
      }
    }
    setLocal(gx, gy - 1, gz, BlockId.AmethystCluster);
    setLocal(gx + 1, gy, gz, BlockId.AmethystCluster);
    setLocal(gx - 1, gy, gz, BlockId.AmethystCluster);
    setLocal(gx, gy, gz + 1, BlockId.AmethystCluster);
    setLocal(gx, gy + 1, gz, BlockId.AmethystCluster);
  }

  // 4. Deep Dark Ancient City Sanctuary in chunk (-3, 1)
  if (cx === -3 && cz === 1) {
    const floorY = 6;
    for (let dz = 2; dz <= 14; dz++) {
      for (let dx = 2; dx <= 14; dx++) {
        for (let y = floorY + 1; y <= floorY + 7; y++) {
          setLocal(dx, y, dz, BlockId.Air);
        }
        const isSculk = (dx + dz) % 2 === 0 || (dx >= 5 && dx <= 11 && dz >= 5 && dz <= 11);
        setLocal(dx, floorY, dz, isSculk ? BlockId.SculkBlock : BlockId.Deepslate);
        setLocal(dx, floorY + 8, dz, BlockId.Deepslate);
      }
    }
    for (let dx = 6; dx <= 10; dx++) {
      setLocal(dx, floorY + 1, 4, BlockId.Deepslate);
      setLocal(dx, floorY + 6, 4, BlockId.Deepslate);
    }
    for (let dy = 2; dy <= 5; dy++) {
      setLocal(6, floorY + dy, 4, BlockId.Deepslate);
      setLocal(10, floorY + dy, 4, BlockId.Deepslate);
    }
    setLocal(5, floorY + 1, 8, BlockId.SculkSensor);
    setLocal(11, floorY + 1, 8, BlockId.SculkSensor);
    setLocal(8, floorY + 1, 11, BlockId.SculkSensor);
    setLocal(8, floorY + 1, 6, BlockId.Chest);
    setLocal(4, floorY + 1, 12, BlockId.Chest);
    setLocal(4, floorY + 3, 4, BlockId.Lantern);
    setLocal(12, floorY + 3, 4, BlockId.Lantern);
    setLocal(4, floorY + 3, 12, BlockId.Lantern);
    setLocal(12, floorY + 3, 12, BlockId.Lantern);
  }
}
