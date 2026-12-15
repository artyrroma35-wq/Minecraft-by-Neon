import { BlockId } from './blocks';
import { type GeoWorldPlace, type GeoWorldProfile } from './geoWorld';
import { fastChunkKey } from './graphicsMath';
import { blockIndex, CHUNK_HEIGHT, CHUNK_SIZE, SEA_LEVEL } from './world';

export interface GeoStructureContext {
  profile: GeoWorldProfile;
  geoRoadSet: ReadonlySet<number>;
  geoLampSet: ReadonlySet<number>;
  getSurfaceHeightAt: (x: number, z: number) => number;
}

function getGeoPalette(style: GeoWorldProfile['archStyle']) {
  switch (style) {
    case 'asian':
      return {
        wall: BlockId.BirchLog,
        trim: BlockId.SpruceLog,
        roof: BlockId.Cobblestone,
        accent: BlockId.WoolRed,
        paving: BlockId.Stone,
      };
    case 'modern':
      return {
        wall: BlockId.Stone,
        trim: BlockId.IronBlock,
        roof: BlockId.Stone,
        accent: BlockId.SeaLantern,
        paving: BlockId.Stone,
      };
    case 'desert':
      return {
        wall: BlockId.Sandstone,
        trim: BlockId.ChiseledSandstone,
        roof: BlockId.Sandstone,
        accent: BlockId.GoldBlock,
        paving: BlockId.Sandstone,
      };
    case 'nordic':
      return {
        wall: BlockId.OakPlanks,
        trim: BlockId.SpruceLog,
        roof: BlockId.Cobblestone,
        accent: BlockId.Lantern,
        paving: BlockId.Cobblestone,
      };
    case 'coastal':
      return {
        wall: BlockId.ChiseledSandstone,
        trim: BlockId.BirchLog,
        roof: BlockId.Bricks,
        accent: BlockId.WoolBlue,
        paving: BlockId.Sandstone,
      };
    case 'european':
    default:
      return {
        wall: BlockId.ChiseledSandstone,
        trim: BlockId.Stone,
        roof: BlockId.Bricks,
        accent: BlockId.Lantern,
        paving: BlockId.Cobblestone,
      };
  }
}

/**
 * Stamps real-world Google Maps GeoWorld features into a chunk:
 * Routes API roads & bridges, Arrival Plaza/Pier, Places API 3D buildings, and regional urban infill.
 */
export function placeGeoWorldFeaturesInChunk(
  blocks: Uint8Array,
  cx: number,
  cz: number,
  ctx: GeoStructureContext,
): void {
  const { profile, geoRoadSet, geoLampSet, getSurfaceHeightAt } = ctx;

  const startX = cx * CHUNK_SIZE;
  const startZ = cz * CHUNK_SIZE;
  const endX = startX + CHUNK_SIZE - 1;
  const endZ = startZ + CHUNK_SIZE - 1;

  const setWorld = (wx: number, y: number, wz: number, id: BlockId) => {
    if (wx < startX || wx > endX || wz < startZ || wz > endZ || y < 1 || y >= CHUNK_HEIGHT - 1) return;
    blocks[blockIndex(wx - startX, y, wz - startZ)] = id;
  };

  const clearAbove = (wx: number, fromY: number, wz: number, toY = Math.min(CHUNK_HEIGHT - 2, fromY + 18)) => {
    if (wx < startX || wx > endX || wz < startZ || wz > endZ) return;
    for (let y = Math.max(1, fromY); y <= toY; y++) {
      blocks[blockIndex(wx - startX, y, wz - startZ)] = BlockId.Air;
    }
  };

  // 1. Pave Google Maps Routes API road & bridges inside this chunk (zero-allocation numeric key lookups)
  if (geoRoadSet.size > 0 || geoLampSet.size > 0) {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const key = fastChunkKey(wx, wz);
        if (geoRoadSet.has(key)) {
          const surfY = getSurfaceHeightAt(wx, wz);
          const roadY = Math.max(SEA_LEVEL + 1, surfY);
          const isBridge = surfY <= SEA_LEVEL;
          setWorld(wx, roadY, wz, isBridge ? BlockId.OakPlanks : BlockId.Cobblestone);
          if (!isBridge && roadY > 2) {
            setWorld(wx, roadY - 1, wz, BlockId.Stone);
          }
          clearAbove(wx, roadY + 1, wz, roadY + 5);
        } else if (geoLampSet.has(key)) {
          const surfY = getSurfaceHeightAt(wx, wz);
          const lampBaseY = Math.max(SEA_LEVEL + 1, surfY);
          setWorld(wx, lampBaseY, wz, BlockId.Cobblestone);
          setWorld(wx, lampBaseY + 1, wz, BlockId.OakFence);
          setWorld(wx, lampBaseY + 2, wz, BlockId.OakFence);
          setWorld(wx, lampBaseY + 3, wz, BlockId.OakFence);
          setWorld(wx, lampBaseY + 4, wz, BlockId.Lantern);
        }
      }
    }
  }

  // 2. Build Geo Arrival Plaza or Floating Pier at origin (0, 0)
  if (startX <= 5 && endX >= -5 && startZ <= 5 && endZ >= -5) {
    const originSurfY = getSurfaceHeightAt(0, 0);
    const isWaterOrigin = originSurfY <= SEA_LEVEL;
    const plazaY = isWaterOrigin ? SEA_LEVEL + 1 : originSurfY;

    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (isWaterOrigin) {
          setWorld(dx, plazaY, dz, BlockId.OakPlanks);
          if (Math.abs(dx) === 3 && Math.abs(dz) === 3) {
            for (let py = Math.max(2, originSurfY); py < plazaY; py++) {
              setWorld(dx, py, dz, BlockId.OakLog);
            }
          }
        } else {
          for (let y = Math.max(2, plazaY - 3); y < plazaY; y++) {
            setWorld(dx, y, dz, BlockId.Cobblestone);
          }
          const isBorder = Math.abs(dx) === 3 || Math.abs(dz) === 3;
          setWorld(dx, plazaY, dz, isBorder ? BlockId.ChiseledSandstone : BlockId.Cobblestone);
        }
        clearAbove(dx, plazaY + 1, dz, plazaY + 10);
      }
    }

    for (const sx of [-3, 3]) {
      for (const sz of [-3, 3]) {
        setWorld(sx, plazaY + 1, sz, BlockId.OakFence);
        setWorld(sx, plazaY + 2, sz, BlockId.Lantern);
      }
    }

    setWorld(0, plazaY, 0, BlockId.Glowstone);
    setWorld(-1, plazaY, 0, BlockId.GoldBlock);
    setWorld(1, plazaY, 0, BlockId.GoldBlock);
    setWorld(0, plazaY, -1, BlockId.GoldBlock);
    setWorld(0, plazaY, 1, BlockId.GoldBlock);
  }

  // 3. Build 3D Voxel Architecture for every real nearby Google Maps Place intersecting this chunk
  for (const place of profile.places) {
    const pad = place.footprintRadius + 2;
    if (
      place.x + pad < startX ||
      place.x - pad > endX ||
      place.z + pad < startZ ||
      place.z - pad > endZ
    ) {
      continue;
    }
    buildGeoPlaceStructure(place, profile, getSurfaceHeightAt, setWorld, clearAbove);
  }

  // 4. Regional Urban Neighborhood Infill
  if (profile.isUrban) {
    stampGeoUrbanInfill(profile, geoRoadSet, getSurfaceHeightAt, startX, startZ, endX, endZ, setWorld, clearAbove);
  }
}

function stampGeoUrbanInfill(
  profile: GeoWorldProfile,
  geoRoadSet: ReadonlySet<number>,
  getSurfaceHeightAt: (x: number, z: number) => number,
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  setWorld: (wx: number, y: number, wz: number, id: BlockId) => void,
  clearAbove: (wx: number, fromY: number, wz: number, toY?: number) => void,
): void {
  const pal = getGeoPalette(profile.archStyle);
  const cellStep = 14;
  const minCellX = Math.floor((startX - 5) / cellStep);
  const maxCellX = Math.floor((endX + 5) / cellStep);
  const minCellZ = Math.floor((startZ - 5) / cellStep);
  const maxCellZ = Math.floor((endZ + 5) / cellStep);

  for (let czIdx = minCellZ; czIdx <= maxCellZ; czIdx++) {
    for (let cxIdx = minCellX; cxIdx <= maxCellX; cxIdx++) {
      const bx = cxIdx * cellStep + 6;
      const bz = czIdx * cellStep + 6;
      const distFromOrigin = Math.hypot(bx, bz);
      if (distFromOrigin < 11 || distFromOrigin > profile.radiusBlocks - 9) continue;

      const h = Math.abs(Math.imul(cxIdx, 73856093) ^ Math.imul(czIdx, 19349663)) % 100;
      if (h < 30) continue;

      const nearPoi = profile.places.some(
        (p) => Math.hypot(p.x - bx, p.z - bz) < p.footprintRadius + 6.5,
      );
      if (nearPoi) continue;

      let hitsRoad = false;
      for (let oz = -3; oz <= 3 && !hitsRoad; oz++) {
        for (let ox = -3; ox <= 3; ox++) {
          if (geoRoadSet.has(fastChunkKey(bx + ox, bz + oz))) {
            hitsRoad = true;
            break;
          }
        }
      }
      if (hitsRoad) continue;

      const baseY = getSurfaceHeightAt(bx, bz);
      if (baseY <= SEA_LEVEL + 1 || baseY > CHUNK_HEIGHT - 12) continue;
      const hE = getSurfaceHeightAt(bx + 2, bz);
      const hS = getSurfaceHeightAt(bx, bz + 2);
      if (Math.abs(hE - baseY) > 2 || Math.abs(hS - baseY) > 2) continue;

      const stories = profile.urbanDensity === 'metropolis' ? 5 + (h % 3) : 4 + (h % 2);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          for (let y = Math.max(2, baseY - 2); y < baseY; y++) {
            setWorld(bx + dx, y, bz + dz, BlockId.Cobblestone);
          }
          setWorld(bx + dx, baseY, bz + dz, pal.paving);
          clearAbove(bx + dx, baseY + 1, bz + dz, baseY + stories + 3);
        }
      }
      for (let dy = 1; dy <= stories; dy++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const onEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
            if (!onEdge) continue;
            const isCorner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
            const isWindow = !isCorner && dy >= 2 && dy <= stories - 1 && (dx === 0 || dz === 0);
            const isDoor = dz === 2 && dx === 0 && dy <= 2;
            if (isDoor) {
              if (dy === 1) setWorld(bx, baseY + 1, bz + 2, BlockId.DoorClosed);
              continue;
            }
            setWorld(
              bx + dx,
              baseY + dy,
              bz + dz,
              isCorner ? pal.trim : isWindow ? BlockId.Glass : pal.wall,
            );
          }
        }
      }
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const onEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          setWorld(bx + dx, baseY + stories + 1, bz + dz, onEdge ? pal.trim : pal.roof);
        }
      }
      setWorld(bx, baseY + Math.max(2, stories - 1), bz, BlockId.Lantern);
    }
  }
}

function buildGeoPlaceStructure(
  place: GeoWorldPlace,
  profile: GeoWorldProfile,
  getSurfaceHeightAt: (x: number, z: number) => number,
  setWorld: (wx: number, y: number, wz: number, id: BlockId) => void,
  clearAbove: (wx: number, fromY: number, wz: number, toY?: number) => void,
): void {
  const pal = getGeoPalette(profile.archStyle);
  const cx = place.x;
  const cz = place.z;
  const rawY = getSurfaceHeightAt(cx, cz);
  const baseY = Math.max(SEA_LEVEL + 1, Math.min(CHUNK_HEIGHT - 19, rawY));

  const layFoundation = (rx: number, rz: number, floorId: BlockId, clearH = 18) => {
    for (let dz = -rz; dz <= rz; dz++) {
      for (let dx = -rx; dx <= rx; dx++) {
        for (let y = Math.max(2, baseY - 4); y < baseY; y++) {
          setWorld(cx + dx, y, cz + dz, BlockId.Cobblestone);
        }
        setWorld(cx + dx, baseY, cz + dz, floorId);
        clearAbove(cx + dx, baseY + 1, cz + dz, baseY + clearH);
      }
    }
  };

  switch (place.archetype) {
    case 'landmark': {
      layFoundation(3, 3, BlockId.ChiseledSandstone, 20);
      for (let dy = 1; dy <= 5; dy++) {
        for (const sx of [-2, 2]) {
          for (const sz of [-2, 2]) {
            const legBlock = dy === 1 ? BlockId.ChiseledSandstone : dy === 5 ? BlockId.IronBlock : BlockId.Stone;
            setWorld(cx + sx, baseY + dy, cz + sz, legBlock);
            if (dy <= 2) {
              setWorld(cx + (sx > 0 ? 1 : -1), baseY + dy, cz + sz, BlockId.Stone);
              setWorld(cx + sx, baseY + dy, cz + (sz > 0 ? 1 : -1), BlockId.Stone);
            }
          }
        }
        if (dy === 4 || dy === 5) {
          for (let d = -1; d <= 1; d++) {
            const archMat = dy === 5 ? BlockId.ChiseledSandstone : BlockId.Stone;
            setWorld(cx + d, baseY + dy, cz - 2, archMat);
            setWorld(cx + d, baseY + dy, cz + 2, archMat);
            setWorld(cx - 2, baseY + dy, cz + d, archMat);
            setWorld(cx + 2, baseY + dy, cz + d, archMat);
          }
        }
      }
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          setWorld(cx + dx, baseY + 6, cz + dz, Math.abs(dx) === 2 || Math.abs(dz) === 2 ? BlockId.IronBlock : BlockId.ChiseledSandstone);
        }
      }
      for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
        setWorld(cx + lx, baseY + 7, cz + lz, BlockId.Lantern);
      }
      for (let dy = 7; dy <= 12; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const onEdge = Math.abs(dx) === 1 || Math.abs(dz) === 1;
            if (!onEdge) continue;
            const isCorner = Math.abs(dx) === 1 && Math.abs(dz) === 1;
            let mat = BlockId.IronBlock;
            if (dy === 9) mat = BlockId.GoldBlock;
            else if (dy === 11) mat = isCorner ? BlockId.IronBlock : BlockId.Glass;
            else if (!isCorner && dy % 2 === 0) mat = BlockId.Glass;
            setWorld(cx + dx, baseY + dy, cz + dz, mat);
          }
        }
      }
      setWorld(cx, baseY + 13, cz, BlockId.GoldBlock);
      setWorld(cx, baseY + 14, cz, BlockId.IronBlock);
      setWorld(cx, baseY + 15, cz, BlockId.Beacon);
      setWorld(cx, baseY + 16, cz, BlockId.Glowstone);
      for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
        setWorld(cx + lx, baseY + 1, cz + lz, BlockId.OakFence);
        setWorld(cx + lx, baseY + 2, cz + lz, BlockId.Lantern);
      }
      break;
    }

    case 'skyscraper': {
      layFoundation(3, 3, BlockId.Stone, 19);
      for (let dy = 1; dy <= 12; dy++) {
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const onEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
            if (!onEdge) {
              if (dy % 4 === 0 && Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
                setWorld(cx + dx, baseY + dy, cz + dz, dx === 0 && dz === 0 ? BlockId.SeaLantern : BlockId.Stone);
              }
              continue;
            }
            const isDoor = dz === 3 && Math.abs(dx) <= 1 && dy <= 2;
            if (isDoor) continue;
            const isCorner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
            if (isCorner) {
              setWorld(cx + dx, baseY + dy, cz + dz, BlockId.IronBlock);
            } else if (dy === 1 || dy % 4 === 0) {
              setWorld(cx + dx, baseY + dy, cz + dz, BlockId.Stone);
            } else {
              setWorld(cx + dx, baseY + dy, cz + dz, BlockId.Glass);
            }
          }
        }
      }
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          setWorld(
            cx + dx,
            baseY + 13,
            cz + dz,
            Math.abs(dx) === 3 || Math.abs(dz) === 3 ? BlockId.IronBlock : BlockId.Stone,
          );
        }
      }
      for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
        setWorld(cx + lx, baseY + 14, cz + lz, BlockId.Lantern);
      }
      setWorld(cx, baseY + 14, cz, BlockId.IronBlock);
      setWorld(cx, baseY + 15, cz, BlockId.SeaLantern);
      break;
    }

    case 'park': {
      layFoundation(4, 4, BlockId.Grass, 12);
      for (let dz = -4; dz <= 4; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          if (Math.abs(dx) === 4 || Math.abs(dz) === 4) {
            setWorld(cx + dx, baseY, cz + dz, BlockId.Cobblestone);
            if (Math.abs(dx) === 4 && Math.abs(dz) === 4) {
              setWorld(cx + dx, baseY + 1, cz + dz, BlockId.OakFence);
              setWorld(cx + dx, baseY + 2, cz + dz, BlockId.Lantern);
            }
          } else if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
            setWorld(cx + dx, baseY, cz + dz, BlockId.Stone);
            if (dx === 0 && dz === 0) {
              setWorld(cx, baseY + 1, cz, BlockId.Glowstone);
              setWorld(cx, baseY + 2, cz, BlockId.Water);
            } else {
              setWorld(cx + dx, baseY + 1, cz + dz, BlockId.Water);
            }
          } else if ((dx + dz) % 2 === 0 && Math.abs(dx) !== 3 && Math.abs(dz) !== 3) {
            setWorld(cx + dx, baseY + 1, cz + dz, (dx * 3 + dz) % 2 === 0 ? BlockId.FlowerRed : BlockId.FlowerYellow);
          }
        }
      }
      for (const [tx, tz] of [[-3, -3], [3, 3]]) {
        for (let dy = 1; dy <= 3; dy++) setWorld(cx + tx, baseY + dy, cz + tz, BlockId.OakLog);
        for (let lx = -1; lx <= 1; lx++) {
          for (let lz = -1; lz <= 1; lz++) {
            setWorld(cx + tx + lx, baseY + 4, cz + tz + lz, BlockId.OakLeaves);
          }
        }
        setWorld(cx + tx, baseY + 5, cz + tz, BlockId.OakLeaves);
      }
      break;
    }

    case 'civic': {
      layFoundation(4, 3, BlockId.Stone, 10);
      for (let dy = 1; dy <= 5; dy++) {
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            const onEdge = Math.abs(dx) === 4 || Math.abs(dz) === 3;
            if (!onEdge) continue;
            const isEntrance = dz === 3 && Math.abs(dx) <= 1 && dy <= 2;
            if (isEntrance) {
              if (dx === 0 && dy === 1) setWorld(cx + dx, baseY + dy, cz + dz, BlockId.DoorClosed);
              continue;
            }
            const isColumn = Math.abs(dx) === 4 || (dz === 3 && Math.abs(dx) === 2);
            const isWindow = dy === 2 || dy === 3;
            setWorld(
              cx + dx,
              baseY + dy,
              cz + dz,
              isColumn ? BlockId.ChiseledSandstone : isWindow ? BlockId.Glass : BlockId.Stone,
            );
          }
        }
      }
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          setWorld(cx + dx, baseY + 6, cz + dz, Math.abs(dx) === 4 || Math.abs(dz) === 3 ? BlockId.ChiseledSandstone : BlockId.OakPlanks);
        }
      }
      setWorld(cx - 2, baseY + 1, cz - 2, BlockId.Bookshelf);
      setWorld(cx + 2, baseY + 1, cz - 2, BlockId.Bookshelf);
      setWorld(cx, baseY + 5, cz, BlockId.Lantern);
      break;
    }

    case 'worship': {
      layFoundation(3, 3, BlockId.Cobblestone, 15);
      for (let dy = 1; dy <= 4; dy++) {
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const onEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
            if (!onEdge) continue;
            if (dz === 3 && dx === 0 && dy <= 2) {
              if (dy === 1) setWorld(cx, baseY + 1, cz + 3, BlockId.DoorClosed);
              continue;
            }
            setWorld(cx + dx, baseY + dy, cz + dz, dy === 2 && (dx === 0 || dz === 0) ? BlockId.Glass : BlockId.Stone);
          }
        }
      }
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          setWorld(cx + dx, baseY + 5, cz + dz, BlockId.OakPlanks);
        }
      }
      for (let dy = 6; dy <= 10; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (Math.abs(dx) === 1 || Math.abs(dz) === 1) {
              setWorld(cx + dx, baseY + dy, cz + dz, dy === 9 && (dx === 0 || dz === 0) ? BlockId.Air : BlockId.Stone);
            }
          }
        }
      }
      setWorld(cx, baseY + 9, cz, BlockId.Lantern);
      setWorld(cx, baseY + 11, cz, BlockId.GoldBlock);
      setWorld(cx, baseY + 12, cz, BlockId.Glowstone);
      break;
    }

    case 'transit': {
      layFoundation(4, 2, BlockId.Stone, 8);
      for (let dx = -4; dx <= 4; dx++) {
        setWorld(cx + dx, baseY + 1, cz, BlockId.Rail);
        setWorld(cx + dx, baseY + 4, cz - 1, BlockId.IronBlock);
        setWorld(cx + dx, baseY + 4, cz, BlockId.Glass);
        setWorld(cx + dx, baseY + 4, cz + 1, BlockId.IronBlock);
      }
      for (const sx of [-4, 0, 4]) {
        for (let dy = 1; dy <= 3; dy++) {
          setWorld(cx + sx, baseY + dy, cz - 2, BlockId.IronBlock);
          setWorld(cx + sx, baseY + dy, cz + 2, BlockId.IronBlock);
        }
      }
      setWorld(cx - 2, baseY + 3, cz, BlockId.Lantern);
      setWorld(cx + 2, baseY + 3, cz, BlockId.Lantern);
      break;
    }

    case 'arena': {
      layFoundation(4, 4, BlockId.Grass, 10);
      for (let dz = -4; dz <= 4; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          const distEdge = Math.max(Math.abs(dx), Math.abs(dz));
          if (distEdge === 4) {
            setWorld(cx + dx, baseY + 1, cz + dz, BlockId.Stone);
            setWorld(cx + dx, baseY + 2, cz + dz, BlockId.Cobblestone);
          } else if (distEdge === 3) {
            setWorld(cx + dx, baseY + 1, cz + dz, BlockId.CobbleSlab);
          }
        }
      }
      for (const sx of [-4, 4]) {
        for (const sz of [-4, 4]) {
          for (let dy = 3; dy <= 6; dy++) setWorld(cx + sx, baseY + dy, cz + sz, BlockId.IronBlock);
          setWorld(cx + sx, baseY + 7, cz + sz, BlockId.Glowstone);
        }
      }
      break;
    }

    case 'waterfront': {
      layFoundation(4, 2, BlockId.OakPlanks, 13);
      for (let dx = -4; dx <= 4; dx++) {
        setWorld(cx + dx, baseY + 1, cz - 2, BlockId.OakFence);
        setWorld(cx + dx, baseY + 1, cz + 2, BlockId.OakFence);
      }
      for (let dy = 1; dy <= 7; dy++) {
        const mat = dy === 6 ? BlockId.Glass : dy % 2 === 0 ? BlockId.WoolRed : BlockId.WoolWhite;
        setWorld(cx - 3, baseY + dy, cz, mat);
      }
      setWorld(cx - 3, baseY + 6, cz, BlockId.Glowstone);
      setWorld(cx - 3, baseY + 8, cz, BlockId.IronBlock);
      setWorld(cx + 4, baseY + 2, cz - 2, BlockId.Lantern);
      setWorld(cx + 4, baseY + 2, cz + 2, BlockId.Lantern);
      setWorld(cx + 1, baseY + 1, cz, BlockId.Chest);
      break;
    }

    case 'shop':
    default: {
      layFoundation(3, 2, pal.paving, 8);
      for (let dy = 1; dy <= 3; dy++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const onEdge = Math.abs(dx) === 3 || Math.abs(dz) === 2;
            if (!onEdge) continue;
            if (dz === 2 && dx === 0 && dy <= 2) {
              if (dy === 1) setWorld(cx, baseY + 1, cz + 2, BlockId.DoorClosed);
              continue;
            }
            const isCorner = Math.abs(dx) === 3 && Math.abs(dz) === 2;
            const isWindow = dy === 2 && (Math.abs(dx) === 1 || Math.abs(dx) === 2) && dz === 2;
            setWorld(
              cx + dx,
              baseY + dy,
              cz + dz,
              isCorner ? pal.trim : isWindow ? BlockId.Glass : pal.wall,
            );
          }
        }
      }
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          setWorld(cx + dx, baseY + 4, cz + dz, pal.roof);
        }
      }
      for (let dx = -3; dx <= 3; dx++) {
        setWorld(cx + dx, baseY + 3, cz + 3, dx % 2 === 0 ? BlockId.WoolRed : BlockId.WoolWhite);
      }
      setWorld(cx, baseY + 3, cz, BlockId.Lantern);
      setWorld(cx - 2, baseY + 1, cz - 1, BlockId.CraftingTable);
      break;
    }
  }
}
