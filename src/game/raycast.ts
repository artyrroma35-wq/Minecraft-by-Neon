import { BlockId } from './blocks';
import { raycastVoxelInRust } from '../services/rustLiveLogic';

export interface VoxelHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  blockId: BlockId;
  distance: number;
}

/**
 * Zero-allocation Amanatides & Woo 3D DDA voxel grid raycaster writing directly into `out`.
 * Short-circuits cleanly when rays leave the vertical world bounds [0..63] heading outward.
 */
export function raycastVoxelInto(
  out: VoxelHit,
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
  getBlock: (x: number, y: number, z: number) => BlockId,
  includeLiquids = false,
): boolean {
  // Primary execution path: zero-allocation Pure-Rust WebAssembly 3D DDA voxel raycaster
  const rustHit = raycastVoxelInRust(
    out,
    originX,
    originY,
    originZ,
    dirX,
    dirY,
    dirZ,
    maxDistance,
    includeLiquids,
  );
  if (rustHit !== null) {
    return rustHit;
  }

  const lenSq = dirX * dirX + dirY * dirY + dirZ * dirZ;
  if (lenSq < 1e-16) return false;
  const invLen = 1 / Math.sqrt(lenSq);
  const dx = dirX * invLen;
  const dy = dirY * invLen;
  const dz = dirZ * invLen;

  let x = Math.floor(originX);
  let y = Math.floor(originY);
  let z = Math.floor(originZ);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX = stepX > 0 ? (x + 1 - originX) * tDeltaX : stepX < 0 ? (originX - x) * tDeltaX : Infinity;
  let tMaxY = stepY > 0 ? (y + 1 - originY) * tDeltaY : stepY < 0 ? (originY - y) * tDeltaY : Infinity;
  let tMaxZ = stepZ > 0 ? (z + 1 - originZ) * tDeltaZ : stepZ < 0 ? (originZ - z) * tDeltaZ : Infinity;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let dist = 0;

  const maxSteps = Math.ceil(maxDistance * 3) + 4;
  for (let i = 0; i < maxSteps; i++) {
    // Early-exit when ray has exited vertical world bounds and is moving further out
    if ((y < 0 && stepY <= 0) || (y >= 64 && stepY >= 0)) break;

    if (y >= 0 && y < 64) {
      const blockId = getBlock(x, y, z);
      if (blockId !== BlockId.Air) {
        const isLiquid = blockId === BlockId.Water || blockId === BlockId.Lava;
        if (includeLiquids || !isLiquid) {
          out.x = x;
          out.y = y;
          out.z = z;
          out.nx = nx;
          out.ny = ny;
          out.nz = nz;
          out.blockId = blockId;
          out.distance = dist;
          return true;
        }
      }
    }

    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      dist = tMaxX;
      if (dist > maxDistance) break;
      x += stepX;
      tMaxX += tDeltaX;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tMaxY < tMaxZ) {
      dist = tMaxY;
      if (dist > maxDistance) break;
      y += stepY;
      tMaxY += tDeltaY;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      dist = tMaxZ;
      if (dist > maxDistance) break;
      z += stepZ;
      tMaxZ += tDeltaZ;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }
  }

  return false;
}

/**
 * Fast Amanatides & Woo 3D DDA voxel grid raycaster.
 * Returns the first targetable non-air, non-water block hit within maxDistance.
 */
export function raycastVoxel(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
  getBlock: (x: number, y: number, z: number) => BlockId,
  includeLiquids = false,
): VoxelHit | null {
  const hit: VoxelHit = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, blockId: BlockId.Air, distance: 0 };
  return raycastVoxelInto(hit, originX, originY, originZ, dirX, dirY, dirZ, maxDistance, getBlock, includeLiquids)
    ? hit
    : null;
}
