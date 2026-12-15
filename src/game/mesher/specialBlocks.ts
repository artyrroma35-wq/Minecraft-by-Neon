import { BlockId, isBlockSolid, TILE, type ItemDef } from '../blocks';
import { computeVoxelVertexTintInto } from '../graphicsMath';
import { applyBlockLightTintInto } from '../lighting';
import { TypedMeshBuilder } from '../perfOptimizer';
import { computeRailTopology } from '../rails';
import { type FacingDir, isRedstoneConnectable } from '../redstone';
import {
  FACES,
  TILE_U0,
  TILE_U1,
  TILE_USPAN,
  TILE_V0,
  TILE_V1,
  TILE_VSPAN,
  TINT_RGB,
} from './mesherConstants';

export interface SpecialBlockExtraContext {
  getRedstonePower?: (x: number, y: number, z: number) => number;
  getPistonFacing?: (x: number, y: number, z: number) => FacingDir;
  isPistonExtended?: (x: number, y: number, z: number) => boolean;
  isPistonHeadSticky?: (x: number, y: number, z: number) => boolean;
}

export type LocalBlockSampler = (lx: number, y: number, lz: number) => BlockId;

/**
 * Dispatches custom non-cube block geometry (cross flora, torches, lanterns, portals, slabs,
 * stairs, fences, ladders, levers, enchanting tables, beacons, campfires, anvils, rails,
 * redstone components, pistons, end portal frames, dragon eggs, sculk sensors, hoppers, conduits).
 * Returns `true` if the block was fully handled and should not fall through to cube face emission.
 */
export function emitSpecialBlockGeometry(
  opaque: TypedMeshBuilder,
  cutout: TypedMeshBuilder,
  water: TypedMeshBuilder,
  id: BlockId,
  def: ItemDef,
  wx: number,
  y: number,
  wz: number,
  lx: number,
  lz: number,
  startX: number,
  startZ: number,
  centerLight: number,
  centerSky: number,
  isNether: boolean,
  sampleLocal: LocalBlockSampler,
  extra?: SpecialBlockExtraContext,
): boolean {
  const faces = def.faces;
  if (!faces) return true;

  if (def.cross) {
    addCrossBillboard(cutout, wx, y, wz, faces.side, id === BlockId.TallGrass, centerLight, centerSky, isNether);
    return true;
  }
  if (def.torch) {
    addTorchGeometry(cutout, wx, y, wz, faces.side);
    return true;
  }

  const shape = def.shape;
  if (!shape) return false;

  switch (shape) {
    case 'lantern':
      addLanternGeometry(opaque, wx, y, wz, faces.side, isBlockSolid(sampleLocal(lx, y + 1, lz)));
      return true;
    case 'portal':
      addPortalGeometry(water, wx, y, wz, faces.side, sampleLocal, lx, lz);
      return true;
    case 'slab':
      addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.5, 1, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      return true;
    case 'stairs':
      addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.5, 1, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      addBoxGeometry(opaque, wx, y, wz, 0, 0.5, 0, 1, 1, 0.5, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      return true;
    case 'fence': {
      addBoxGeometry(opaque, wx, y, wz, 0.375, 0, 0.375, 0.625, 1, 0.625, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      const connects = (nid: BlockId) => nid === BlockId.OakFence || isBlockSolid(nid);
      if (connects(sampleLocal(lx + 1, y, lz))) {
        addBoxGeometry(opaque, wx, y, wz, 0.625, 0.75, 0.4375, 1, 0.92, 0.5625, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
        addBoxGeometry(opaque, wx, y, wz, 0.625, 0.35, 0.4375, 1, 0.52, 0.5625, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      }
      if (connects(sampleLocal(lx - 1, y, lz))) {
        addBoxGeometry(opaque, wx, y, wz, 0, 0.75, 0.4375, 0.375, 0.92, 0.5625, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
        addBoxGeometry(opaque, wx, y, wz, 0, 0.35, 0.4375, 0.375, 0.52, 0.5625, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      }
      if (connects(sampleLocal(lx, y, lz + 1))) {
        addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.75, 0.625, 0.5625, 0.92, 1, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
        addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.35, 0.625, 0.5625, 0.52, 1, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      }
      if (connects(sampleLocal(lx, y, lz - 1))) {
        addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.75, 0, 0.5625, 0.92, 0.375, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
        addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.35, 0, 0.5625, 0.52, 0.375, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      }
      return true;
    }
    case 'ladder':
      addLadderGeometry(cutout, wx, y, wz, faces.side, sampleLocal, lx, lz, centerLight, centerSky, isNether);
      return true;
    case 'lever':
      addLeverGeometry(opaque, wx, y, wz, faces.bottom, faces.side, id === BlockId.LeverOn, centerLight, centerSky, isNether);
      return true;
    case 'enchant':
      addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.75, 1, faces.top, faces.bottom, faces.side, Math.max(centerLight, 7), centerSky, isNether, true, true);
      return true;
    case 'beacon':
      addBeaconGeometry(opaque, wx, y, wz);
      return true;
    case 'campfire':
      addCampfireGeometry(opaque, cutout, wx, y, wz, centerSky, isNether);
      return true;
    case 'anvil':
      addAnvilGeometry(opaque, wx, y, wz, faces.top, centerLight, centerSky, isNether);
      return true;
    case 'rail': {
      const topo = computeRailTopology((rx, ry, rz) => sampleLocal(rx - startX, ry, rz - startZ), wx, y, wz);
      addRailGeometry(
        cutout,
        wx,
        y,
        wz,
        faces.top,
        topo,
        id === BlockId.PoweredRail ? 10 : centerLight,
        centerSky,
        isNether,
        id === BlockId.PoweredRail,
      );
      return true;
    }
    case 'plate': {
      const pressed = id === BlockId.PressurePlatePressed;
      addBoxGeometry(
        opaque,
        wx,
        y,
        wz,
        0.08,
        0,
        0.08,
        0.92,
        pressed ? 0.035 : 0.09,
        0.92,
        faces.top,
        faces.bottom,
        faces.side,
        centerLight,
        centerSky,
        isNether,
        false,
        true,
      );
      return true;
    }
    case 'button': {
      const pressed = id === BlockId.StoneButtonPressed;
      addBoxGeometry(
        opaque,
        wx,
        y,
        wz,
        0.31,
        0,
        0.37,
        0.69,
        pressed ? 0.055 : 0.14,
        0.63,
        faces.top,
        faces.bottom,
        faces.side,
        pressed ? Math.max(centerLight, 8) : centerLight,
        centerSky,
        isNether,
        pressed,
        true,
      );
      return true;
    }
    case 'dust': {
      const power = extra?.getRedstonePower?.(wx, y, wz) ?? 0;
      addRedstoneDustGeometry(opaque, wx, y, wz, sampleLocal, lx, lz, power, centerLight, centerSky, isNether);
      return true;
    }
    case 'piston': {
      const facing = extra?.getPistonFacing?.(wx, y, wz) ?? 'up';
      const extended = extra?.isPistonExtended?.(wx, y, wz) ?? false;
      const sticky = id === BlockId.StickyPiston;
      addPistonGeometry(opaque, wx, y, wz, facing, sticky, extended, centerLight, centerSky, isNether);
      return true;
    }
    case 'piston_head': {
      const facing = extra?.getPistonFacing?.(wx, y, wz) ?? 'up';
      const sticky = extra?.isPistonHeadSticky?.(wx, y, wz) ?? false;
      addPistonHeadGeometry(opaque, wx, y, wz, facing, sticky, centerLight, centerSky, isNether);
      return true;
    }
    case 'end_portal_frame':
      addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.8125, 1, faces.top, faces.bottom, faces.side, centerLight, centerSky, isNether, false, true);
      if (id === BlockId.EndPortalFrameEye) {
        addBoxGeometry(opaque, wx, y, wz, 0.25, 0.8125, 0.25, 0.75, 1.0, 0.75, TILE.END_PORTAL_EYE, TILE.END_PORTAL_EYE, TILE.END_PORTAL_EYE, 15, 15, isNether, true, true);
      }
      return true;
    case 'end_portal':
      addBoxGeometry(opaque, wx, y, wz, 0, 0.68, 0, 1, 0.76, 1, TILE.END_PORTAL, TILE.END_PORTAL, TILE.END_PORTAL, 15, 15, isNether, true, true);
      return true;
    case 'dragon_egg':
      addBoxGeometry(opaque, wx, y, wz, 0.18, 0.0, 0.18, 0.82, 0.38, 0.82, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 8), centerSky, isNether, false, true);
      addBoxGeometry(opaque, wx, y, wz, 0.12, 0.22, 0.12, 0.88, 0.64, 0.88, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 8), centerSky, isNether, false, true);
      addBoxGeometry(opaque, wx, y, wz, 0.24, 0.64, 0.24, 0.76, 0.86, 0.76, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 9), centerSky, isNether, false, true);
      addBoxGeometry(opaque, wx, y, wz, 0.36, 0.86, 0.36, 0.64, 0.98, 0.64, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 10), centerSky, isNether, false, true);
      return true;
    case 'sculk_sensor':
      addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.5, 1, TILE.SCULK_SENSOR, TILE.SCULK_BLOCK, TILE.SCULK_SENSOR, Math.max(centerLight, 9), centerSky, isNether, false, true);
      for (const [tx, tz] of [[0.14, 0.14], [0.74, 0.14], [0.14, 0.74], [0.74, 0.74]]) {
        addBoxGeometry(opaque, wx, y, wz, tx, 0.5, tz, tx + 0.12, 0.92, tz + 0.12, TILE.SCULK_SENSOR, TILE.SCULK_SENSOR, TILE.SCULK_SENSOR, 14, centerSky, isNether, true, true);
      }
      return true;
    case 'repeater': {
      const powered = (extra?.getRedstonePower?.(wx, y, wz) ?? 0) > 0;
      const topTile = powered ? TILE.REPEATER_ON : TILE.REPEATER_OFF;
      addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.14, 1, topTile, TILE.STONE, TILE.STONE, powered ? 14 : centerLight, centerSky, isNether, powered, true);
      const torchTile = powered ? TILE.REDSTONE_DUST_ON : TILE.REDSTONE_DUST;
      addBoxGeometry(opaque, wx, y, wz, 0.42, 0.14, 0.18, 0.58, 0.42, 0.34, torchTile, torchTile, torchTile, powered ? 15 : centerLight, centerSky, isNether, powered, true);
      addBoxGeometry(opaque, wx, y, wz, 0.42, 0.14, 0.66, 0.58, 0.42, 0.82, torchTile, torchTile, torchTile, powered ? 15 : centerLight, centerSky, isNether, powered, true);
      return true;
    }
    case 'hopper':
      addBoxGeometry(opaque, wx, y, wz, 0.0, 0.62, 0.0, 1.0, 1.0, 1.0, TILE.HOPPER_TOP, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, centerLight, centerSky, isNether, false, true);
      addBoxGeometry(opaque, wx, y, wz, 0.22, 0.25, 0.22, 0.78, 0.62, 0.78, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, centerLight, centerSky, isNether, false, true);
      addBoxGeometry(opaque, wx, y, wz, 0.36, 0.0, 0.36, 0.64, 0.25, 0.64, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, centerLight, centerSky, isNether, false, true);
      return true;
    case 'conduit':
      addBoxGeometry(opaque, wx, y, wz, 0.26, 0.26, 0.26, 0.74, 0.74, 0.74, TILE.CONDUIT, TILE.CONDUIT, TILE.CONDUIT, 15, 15, isNether, true, true);
      return true;
    default:
      return false;
  }
}

export function addBoxGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  wy: number,
  wz: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  topTile: number,
  bottomTile: number,
  sideTile: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
  isEmissive: boolean,
  useTileRect = true,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;

  acc.ensureVertices(24);
  for (let fi = 0; fi < FACES.length; fi++) {
    const face = FACES[fi];
    const tile = (fi === 0 ? topTile : fi === 1 ? bottomTile : sideTile) & 255;
    const u0 = TILE_U0[tile];
    const v0 = TILE_V0[tile];
    const u1 = TILE_U1[tile];
    const v1 = TILE_V1[tile];
    const uSpan = TILE_USPAN[tile];
    const vSpan = TILE_VSPAN[tile];
    const base = acc.vertexCount;

    computeVoxelVertexTintInto(
      TINT_RGB,
      face.shade,
      0.95,
      fi === 0,
      fi === 1,
      wx,
      wz,
      false,
      isEmissive,
      skyLight,
      isNether,
    );
    if (!isEmissive && blockLight > 0) {
      applyBlockLightTintInto(TINT_RGB, blockLight);
    }
    const cr = TINT_RGB[0];
    const cg = TINT_RGB[1];
    const cb = TINT_RGB[2];
    const dirX = face.dir[0];
    const dirY = face.dir[1];
    const dirZ = face.dir[2];

    for (let ci = 0; ci < 4; ci++) {
      const c = face.corners[ci];
      const uo = face.uvOrder[ci];
      const uvU = useTileRect ? uo[0] : uo[0] === 0 ? u0 : u1;
      const uvV = useTileRect ? uo[1] : uo[1] === 0 ? v0 : v1;
      acc.pushVertex(
        wx + x0 + c[0] * dx,
        wy + y0 + c[1] * dy,
        wz + z0 + c[2] * dz,
        dirX,
        dirY,
        dirZ,
        uvU,
        uvV,
        u0,
        v0,
        uSpan,
        vSpan,
        cr,
        cg,
        cb,
        0,
      );
    }
    acc.pushQuadIndices(base, false);
  }
}

function addLanternGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  hanging: boolean,
): void {
  const yOff = hanging ? 0.14 : 0.0;
  addBoxGeometry(acc, wx, y, wz, 0.31, yOff, 0.31, 0.69, yOff + 0.48, 0.69, tile, tile, tile, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.36, yOff + 0.48, 0.36, 0.64, yOff + 0.6, 0.64, tile, tile, tile, 15, 15, false, true, true);
  if (hanging) {
    addBoxGeometry(acc, wx, y, wz, 0.46, yOff + 0.6, 0.46, 0.54, 1.0, 0.54, tile, tile, tile, 12, 15, false, false, true);
  }
}

function emitDoubleSidedQuad(
  acc: TypedMeshBuilder,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number,
  nx: number, ny: number, nz: number,
  u0: number, v0: number, u1: number, v1: number,
  rBottom: number, gBottom: number, bBottom: number,
  rTop: number, gTop: number, bTop: number,
  swayTop: number,
  flipNormal = true,
): void {
  acc.ensureVertices(8);
  let base = acc.vertexCount;
  acc.pushVertex(x0, y0, z0, nx, ny, nz, u0, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x1, y1, z1, nx, ny, nz, u1, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x2, y2, z2, nx, ny, nz, u1, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushVertex(x3, y3, z3, nx, ny, nz, u0, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushQuadIndices(base, false);

  const bnx = flipNormal ? -nx : nx;
  const bny = flipNormal ? -ny : ny;
  const bnz = flipNormal ? -nz : nz;
  base = acc.vertexCount;
  acc.pushVertex(x1, y1, z1, bnx, bny, bnz, u0, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x0, y0, z0, bnx, bny, bnz, u1, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x3, y3, z3, bnx, bny, bnz, u1, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushVertex(x2, y2, z2, bnx, bny, bnz, u0, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushQuadIndices(base, false);
}

function addPortalGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  sampleLocal: LocalBlockSampler,
  lx: number,
  lz: number,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const xNeighbor =
    sampleLocal(lx + 1, y, lz) === BlockId.NetherPortal ||
    sampleLocal(lx - 1, y, lz) === BlockId.NetherPortal ||
    sampleLocal(lx + 1, y, lz) === BlockId.Obsidian ||
    sampleLocal(lx - 1, y, lz) === BlockId.Obsidian;

  if (xNeighbor) {
    emitDoubleSidedQuad(acc, wx, y, wz + 0.5, wx + 1, y, wz + 0.5, wx + 1, y + 1, wz + 0.5, wx, y + 1, wz + 0.5, 0, 0, 1, u0, v0, u1, v1, 1.22, 0.72, 1.38, 1.22, 0.72, 1.38, 0, true);
  } else {
    emitDoubleSidedQuad(acc, wx + 0.5, y, wz, wx + 0.5, y, wz + 1, wx + 0.5, y + 1, wz + 1, wx + 0.5, y + 1, wz, 1, 0, 0, u0, v0, u1, v1, 1.22, 0.72, 1.38, 1.22, 0.72, 1.38, 0, true);
  }
}

function addLadderGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  sampleLocal: LocalBlockSampler,
  lx: number,
  lz: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const off = 0.06;

  computeVoxelVertexTintInto(TINT_RGB, 0.92, 1, false, false, wx, wz, false, false, skyLight, isNether);
  if (blockLight > 0) applyBlockLightTintInto(TINT_RGB, blockLight);
  const cr = TINT_RGB[0];
  const cg = TINT_RGB[1];
  const cb = TINT_RGB[2];

  if (isBlockSolid(sampleLocal(lx, y, lz - 1))) {
    emitDoubleSidedQuad(acc, wx, y, wz + off, wx + 1, y, wz + off, wx + 1, y + 1, wz + off, wx, y + 1, wz + off, 0, 0, 1, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  } else if (isBlockSolid(sampleLocal(lx, y, lz + 1))) {
    emitDoubleSidedQuad(acc, wx + 1, y, wz + 1 - off, wx, y, wz + 1 - off, wx, y + 1, wz + 1 - off, wx + 1, y + 1, wz + 1 - off, 0, 0, -1, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  } else if (isBlockSolid(sampleLocal(lx - 1, y, lz))) {
    emitDoubleSidedQuad(acc, wx + off, y, wz + 1, wx + off, y, wz, wx + off, y + 1, wz, wx + off, y + 1, wz + 1, 1, 0, 0, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  } else {
    emitDoubleSidedQuad(acc, wx + 1 - off, y, wz, wx + 1 - off, y, wz + 1, wx + 1 - off, y + 1, wz + 1, wx + 1 - off, y + 1, wz, -1, 0, 0, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  }
}

function addLeverGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  baseTile: number,
  handleTile: number,
  active: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  addBoxGeometry(acc, wx, y, wz, 0.3, 0, 0.25, 0.7, 0.16, 0.75, baseTile, baseTile, baseTile, blockLight, skyLight, isNether, false, true);
  const zShift = active ? 0.12 : -0.12;
  addBoxGeometry(
    acc,
    wx,
    y,
    wz,
    0.44,
    0.16,
    0.44 + zShift,
    0.56,
    0.66,
    0.56 + zShift,
    handleTile,
    handleTile,
    handleTile,
    active ? 12 : blockLight,
    skyLight,
    isNether,
    active,
    true,
  );
}

function addCrossBillboard(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  isGrass: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const inset = 0.14;
  const xA = wx + inset;
  const xB = wx + 1 - inset;
  const zA = wz + inset;
  const zB = wz + 1 - inset;
  const yTop = y + 0.92;

  computeVoxelVertexTintInto(TINT_RGB, 1.0, 1.0, true, false, wx, wz, isGrass, false, skyLight, isNether);
  if (blockLight > 0) applyBlockLightTintInto(TINT_RGB, blockLight);
  const tr = TINT_RGB[0];
  const tg = TINT_RGB[1];
  const tb = TINT_RGB[2];
  const br = tr * 0.74;
  const bg = tg * 0.74;
  const bb = tb * 0.74;

  emitDoubleSidedQuad(acc, xA, y, zA, xB, y, zB, xB, yTop, zB, xA, yTop, zA, 0, 1, 0, u0, v0, u1, v1, br, bg, bb, tr, tg, tb, 0.82, false);
  emitDoubleSidedQuad(acc, xB, y, zA, xA, y, zB, xA, yTop, zB, xB, yTop, zA, 0, 1, 0, u0, v0, u1, v1, br, bg, bb, tr, tg, tb, 0.82, false);
}

function addTorchGeometry(acc: TypedMeshBuilder, wx: number, y: number, wz: number, tile: number): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const uSpan = TILE_USPAN[t];
  const v1 = TILE_V1[t];
  const w = 0.12;
  const h = 0.65;
  const x0 = wx + 0.5 - w * 0.5;
  const x1 = wx + 0.5 + w * 0.5;
  const z0 = wz + 0.5 - w * 0.5;
  const z1 = wz + 0.5 + w * 0.5;
  const y1 = y + h;
  const uMid0 = u0 + uSpan * 0.42;
  const uMid1 = u0 + uSpan * 0.58;

  acc.ensureVertices(20);
  const pushTorchQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
  ) => {
    const base = acc.vertexCount;
    acc.pushVertex(ax, ay, az, nx, ny, nz, uMid0, v0, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushVertex(bx, by, bz, nx, ny, nz, uMid1, v0, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushVertex(cx, cy, cz, nx, ny, nz, uMid1, v1, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushVertex(dx, dy, dz, nx, ny, nz, uMid0, v1, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushQuadIndices(base, false);
  };

  pushTorchQuad(x0, y, z1, x1, y, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1);
  pushTorchQuad(x1, y, z0, x0, y, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1);
  pushTorchQuad(x1, y, z1, x1, y, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0);
  pushTorchQuad(x0, y, z0, x0, y, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0);
  pushTorchQuad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0);
}

function addBeaconGeometry(acc: TypedMeshBuilder, wx: number, y: number, wz: number): void {
  addBoxGeometry(acc, wx, y, wz, 0.1, 0.0, 0.1, 0.9, 0.2, 0.9, TILE.OBSIDIAN, TILE.OBSIDIAN, TILE.OBSIDIAN, 15, 15, false, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.22, 0.2, 0.22, 0.78, 0.82, 0.78, TILE.BEACON_CORE, TILE.BEACON_CORE, TILE.BEACON_CORE, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.03, 0.02, 0.03, 0.11, 0.96, 0.11, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.89, 0.02, 0.03, 0.97, 0.96, 0.11, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.03, 0.02, 0.89, 0.11, 0.96, 0.97, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.89, 0.02, 0.89, 0.97, 0.96, 0.97, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.04, 0.92, 0.04, 0.96, 0.99, 0.12, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true, true);
  addBoxGeometry(acc, wx, y, wz, 0.04, 0.92, 0.88, 0.96, 0.99, 0.96, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true, true);
}

function addCampfireGeometry(
  opaque: TypedMeshBuilder,
  cutout: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  skyLight: number,
  isNether: boolean,
): void {
  addBoxGeometry(opaque, wx, y, wz, 0.04, 0.0, 0.08, 0.96, 0.22, 0.32, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false, true);
  addBoxGeometry(opaque, wx, y, wz, 0.04, 0.0, 0.68, 0.96, 0.22, 0.92, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false, true);
  addBoxGeometry(opaque, wx, y, wz, 0.08, 0.18, 0.04, 0.32, 0.38, 0.96, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false, true);
  addBoxGeometry(opaque, wx, y, wz, 0.68, 0.18, 0.04, 0.92, 0.38, 0.96, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false, true);
  addBoxGeometry(opaque, wx, y, wz, 0.24, 0.05, 0.24, 0.76, 0.22, 0.76, TILE.LAVA, TILE.LAVA, TILE.LAVA, 15, 15, false, true, true);

  const t = TILE.CAMPFIRE_FIRE & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const inset = 0.22;
  const xA = wx + inset;
  const xB = wx + 1 - inset;
  const zA = wz + inset;
  const zB = wz + 1 - inset;

  emitDoubleSidedQuad(cutout, xA, y + 0.18, zA, xB, y + 0.18, zB, xB, y + 0.95, zB, xA, y + 0.95, zA, 0, 1, 0, u0, v0, u1, v1, 1.25, 1.15, 0.95, 1.25, 1.15, 0.95, 0.45, false);
  emitDoubleSidedQuad(cutout, xB, y + 0.18, zA, xA, y + 0.18, zB, xA, y + 0.95, zB, xB, y + 0.95, zA, 0, 1, 0, u0, v0, u1, v1, 1.25, 1.15, 0.95, 1.25, 1.15, 0.95, 0.45, false);
}

function addAnvilGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  addBoxGeometry(acc, wx, y, wz, 0.12, 0.0, 0.12, 0.88, 0.25, 0.88, tile, tile, tile, blockLight, skyLight, isNether, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.22, 0.25, 0.18, 0.78, 0.36, 0.82, tile, tile, tile, blockLight, skyLight, isNether, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.31, 0.36, 0.26, 0.69, 0.62, 0.74, tile, tile, tile, blockLight, skyLight, isNether, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.18, 0.62, 0.02, 0.82, 1.0, 0.98, tile, tile, tile, blockLight, skyLight, isNether, false, true);
}

function addRailGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  topo: ReturnType<typeof computeRailTopology>,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
  isPowered: boolean,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const yBase = y + 0.04;
  let y0 = yBase;
  let y1 = yBase;
  let y2 = yBase;
  let y3 = yBase;

  let rotate90 = topo === 'ew' || topo === 'slope_e' || topo === 'slope_w';
  if (topo === 'slope_n') {
    y2 = yBase + 1;
    y3 = yBase + 1;
  } else if (topo === 'slope_s') {
    y0 = yBase + 1;
    y1 = yBase + 1;
  } else if (topo === 'slope_e') {
    y1 = yBase + 1;
    y2 = yBase + 1;
  } else if (topo === 'slope_w') {
    y0 = yBase + 1;
    y3 = yBase + 1;
  }

  let vx0 = wx, vy0 = y0, vz0 = wz + 1;
  let vx1 = wx + 1, vy1 = y1, vz1 = wz + 1;
  let vx2 = wx + 1, vy2 = y2, vz2 = wz;
  let vx3 = wx, vy3 = y3, vz3 = wz;

  if (topo === 'curve_ne') {
    vx0 = wx + 0.12; vy0 = yBase; vz0 = wz;
    vx1 = wx + 1.0; vy1 = yBase; vz1 = wz + 0.88;
    vx2 = wx + 1.0; vy2 = yBase; vz2 = wz + 0.12;
    vx3 = wx + 0.88; vy3 = yBase; vz3 = wz;
    rotate90 = false;
  } else if (topo === 'curve_nw') {
    vx0 = wx; vy0 = yBase; vz0 = wz + 0.88;
    vx1 = wx + 0.88; vy1 = yBase; vz1 = wz;
    vx2 = wx + 0.12; vy2 = yBase; vz2 = wz;
    vx3 = wx; vy3 = yBase; vz3 = wz + 0.12;
    rotate90 = false;
  } else if (topo === 'curve_se') {
    vx0 = wx + 0.12; vy0 = yBase; vz0 = wz + 1.0;
    vx1 = wx + 0.88; vy1 = yBase; vz1 = wz + 1.0;
    vx2 = wx + 1.0; vy2 = yBase; vz2 = wz + 0.88;
    vx3 = wx + 1.0; vy3 = yBase; vz3 = wz + 0.12;
    rotate90 = false;
  } else if (topo === 'curve_sw') {
    vx0 = wx; vy0 = yBase; vz0 = wz + 0.12;
    vx1 = wx; vy1 = yBase; vz1 = wz + 0.88;
    vx2 = wx + 0.12; vy2 = yBase; vz2 = wz + 1.0;
    vx3 = wx + 0.88; vy3 = yBase; vz3 = wz + 1.0;
    rotate90 = false;
  }

  computeVoxelVertexTintInto(TINT_RGB, 1.0, 0.96, true, false, wx, wz, false, isPowered, skyLight, isNether);
  if (!isPowered && blockLight > 0) applyBlockLightTintInto(TINT_RGB, blockLight);
  const cr = TINT_RGB[0];
  const cg = TINT_RGB[1];
  const cb = TINT_RGB[2];

  const tu0 = u0;
  const tv0 = rotate90 ? v1 : v0;
  const tu1 = rotate90 ? u0 : u1;
  const tv1 = v0;
  const tu2 = u1;
  const tv2 = rotate90 ? v0 : v1;
  const tu3 = rotate90 ? u1 : u0;
  const tv3 = v1;

  acc.ensureVertices(8);
  let base = acc.vertexCount;
  acc.pushVertex(vx0, vy0, vz0, 0, 1, 0, tu0, tv0, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx1, vy1, vz1, 0, 1, 0, tu1, tv1, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx2, vy2, vz2, 0, 1, 0, tu2, tv2, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx3, vy3, vz3, 0, 1, 0, tu3, tv3, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushQuadIndices(base, false);

  base = acc.vertexCount;
  acc.pushVertex(vx1, vy1, vz1, 0, -1, 0, tu1, tv1, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx0, vy0, vz0, 0, -1, 0, tu0, tv0, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx3, vy3, vz3, 0, -1, 0, tu3, tv3, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx2, vy2, vz2, 0, -1, 0, tu2, tv2, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushQuadIndices(base, false);
}

function addRedstoneDustGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  sampleLocal: LocalBlockSampler,
  lx: number,
  lz: number,
  power: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const powered = power > 0;
  const tile = powered ? TILE.REDSTONE_DUST_ON : TILE.REDSTONE_DUST;
  const light = powered ? Math.max(blockLight, 10) : blockLight;

  const connectsDir = (dx: number, dz: number): boolean => {
    if (isRedstoneConnectable(sampleLocal(lx + dx, y, lz + dz))) return true;
    if (sampleLocal(lx + dx, y + 1, lz + dz) === BlockId.RedstoneDust) return true;
    if (sampleLocal(lx + dx, y - 1, lz + dz) === BlockId.RedstoneDust) return true;
    return false;
  };

  addBoxGeometry(acc, wx, y, wz, 0.36, 0.0, 0.36, 0.64, 0.045, 0.64, tile, tile, tile, light, skyLight, isNether, powered, true);

  if (connectsDir(1, 0)) {
    addBoxGeometry(acc, wx, y, wz, 0.62, 0.0, 0.42, 1.0, 0.042, 0.58, tile, tile, tile, light, skyLight, isNether, powered, true);
  }
  if (connectsDir(-1, 0)) {
    addBoxGeometry(acc, wx, y, wz, 0.0, 0.0, 0.42, 0.38, 0.042, 0.58, tile, tile, tile, light, skyLight, isNether, powered, true);
  }
  if (connectsDir(0, 1)) {
    addBoxGeometry(acc, wx, y, wz, 0.42, 0.0, 0.62, 0.58, 0.042, 1.0, tile, tile, tile, light, skyLight, isNether, powered, true);
  }
  if (connectsDir(0, -1)) {
    addBoxGeometry(acc, wx, y, wz, 0.42, 0.0, 0.0, 0.58, 0.042, 0.38, tile, tile, tile, light, skyLight, isNether, powered, true);
  }
}

function addPistonGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  facing: FacingDir,
  sticky: boolean,
  extended: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const plateTile = sticky ? TILE.PISTON_TOP_STICKY : TILE.PISTON_TOP;
  const bodyTile = TILE.PISTON_SIDE;
  const backTile = TILE.PISTON_BOTTOM;

  if (facing === 'up') {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 0.76, 1, backTile, backTile, bodyTile, blockLight, skyLight, isNether, false, true);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0.76, 0, 1, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false, true);
    }
  } else if (facing === 'down') {
    addBoxGeometry(acc, wx, y, wz, 0, 0.24, 0, 1, 1, 1, backTile, backTile, bodyTile, blockLight, skyLight, isNether, false, true);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 0.24, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false, true);
    }
  } else if (facing === 'east') {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 0.76, 1, 1, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false, true);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0.76, 0, 0, 1, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false, true);
    }
  } else if (facing === 'west') {
    addBoxGeometry(acc, wx, y, wz, 0.24, 0, 0, 1, 1, 1, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false, true);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 0.24, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false, true);
    }
  } else if (facing === 'south') {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 1, 0.76, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false, true);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0.76, 1, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false, true);
    }
  } else {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0.24, 1, 1, 1, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false, true);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 1, 0.24, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false, true);
    }
  }
}

function addPistonHeadGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  facing: FacingDir,
  sticky: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const plateTile = sticky ? TILE.PISTON_TOP_STICKY : TILE.PISTON_TOP;
  const shaftTile = TILE.OAK_PLANKS;
  if (facing === 'up') {
    addBoxGeometry(acc, wx, y, wz, 0.36, -0.24, 0.36, 0.64, 0.76, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false, true);
    addBoxGeometry(acc, wx, y, wz, 0, 0.76, 0, 1, 1, 1, plateTile, TILE.PISTON_TOP, TILE.PISTON_TOP, blockLight, skyLight, isNether, false, true);
  } else if (facing === 'down') {
    addBoxGeometry(acc, wx, y, wz, 0.36, 0.24, 0.36, 0.64, 1.24, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false, true);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 0.24, 1, TILE.PISTON_TOP, plateTile, TILE.PISTON_TOP, blockLight, skyLight, isNether, false, true);
  } else if (facing === 'east') {
    addBoxGeometry(acc, wx, y, wz, -0.24, 0.36, 0.36, 0.76, 0.64, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false, true);
    addBoxGeometry(acc, wx, y, wz, 0.76, 0, 0, 1, 1, 1, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false, true);
  } else if (facing === 'west') {
    addBoxGeometry(acc, wx, y, wz, 0.24, 0.36, 0.36, 1.24, 0.64, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false, true);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 0.24, 1, 1, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false, true);
  } else if (facing === 'south') {
    addBoxGeometry(acc, wx, y, wz, 0.36, 0.36, -0.24, 0.64, 0.64, 0.76, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false, true);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0.76, 1, 1, 1, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false, true);
  } else {
    addBoxGeometry(acc, wx, y, wz, 0.36, 0.36, 0.24, 0.64, 0.64, 1.24, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false, true);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 1, 0.24, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false, true);
  }
}
