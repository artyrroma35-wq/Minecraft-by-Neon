/**
 * Zero-Allocation Bridge to the Pure-Rust WebAssembly Live Logic Kernel (`mc_canary.wasm`).
 *
 * All hot gameplay calculations (active voxel store, exact AABB player physics & collisions,
 * 3D DDA voxel raycasting, and batched mob physics/herd-separation/hazard-avoidance) execute
 * natively in Rust WASM linear memory while TypeScript + Three.js handles rendering & UI.
 */

import { BlockId, getItemDef, isBlockSolid } from '../game/blocks';
import type { MovementInput, PlayerPhysicsState } from '../game/physics';
import type { VoxelHit } from '../game/raycast';
import { getRustCanaryKernel, type RustCanaryKernel } from './rustCanaryWasm';

const CHUNK_BYTE_LEN = 16 * 64 * 16; // 16,384 bytes
const PHYSICS_IO_LEN = 40;
const RAYCAST_OUT_LEN = 8;
const MOB_STRIDE = 16;

// Block property special flags matching canary-rust/crates/mc_wasm/src/live_logic.rs
const PROP_WATER = 1 << 0;
const PROP_LAVA = 1 << 1;
const PROP_LADDER = 1 << 2;
const PROP_COBWEB = 1 << 3;
const PROP_ICE = 1 << 4;
const PROP_SOUL_SAND = 1 << 5;
const PROP_SLIME = 1 << 6;
const PROP_HAY_BALE = 1 << 7;
const PROP_BED = 1 << 8;

// Mob flags matching live_logic.rs
export const RUST_MOB_FLAG_HOVERING = 1 << 0;
export const RUST_MOB_FLAG_DOLPHIN = 1 << 1;
export const RUST_MOB_FLAG_GUARDIAN = 1 << 2;
export const RUST_MOB_FLAG_WITHER = 1 << 3;
export const RUST_MOB_FLAG_CHICKEN = 1 << 4;
export const RUST_MOB_FLAG_SPIDER = 1 << 5;
export const RUST_MOB_FLAG_CAN_AGGRO = 1 << 6;

export interface RustLiveMobInput {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetVx: number;
  targetVz: number;
  flags: number;
  maxSafeDrop: number;
  idleTime: number;
  wanderYaw: number;
  panicYaw: number;
  strafeSign: number;
}

export interface RustLiveLogicStats {
  active: boolean;
  chunksSynced: number;
  physicsSteps: number;
  raycastCalls: number;
  mobBatchSteps: number;
  mobEntitiesStepped: number;
  blockEditsSynced: number;
  chunksMeshed: number;
  workerChunksMeshed: number;
  lightGridsComputed: number;
  verticesBuilt: number;
  indicesBuilt: number;
}

declare global {
  interface Window {
    __RUST_LIVE_LOGIC__?: {
      getStats(): RustLiveLogicStats;
    };
  }
}

let testKernelOverride: RustCanaryKernel | null = null;
const configuredKernels = new WeakSet<RustCanaryKernel>();

let workerChunksMeshedTotal = 0;
let workerLightGridsTotal = 0;
let workerVerticesBuiltTotal = 0;
let workerIndicesBuiltTotal = 0;

export function recordWorkerRustMeshStats(delta: {
  chunksMeshed: number;
  lightGridsComputed: number;
  verticesBuilt: number;
  indicesBuilt: number;
}): void {
  workerChunksMeshedTotal += delta.chunksMeshed;
  workerLightGridsTotal += delta.lightGridsComputed;
  workerVerticesBuiltTotal += delta.verticesBuilt;
  workerIndicesBuiltTotal += delta.indicesBuilt;
}

export function getActiveRustLiveKernel(): RustCanaryKernel | null {
  return activeKernel();
}

function activeKernel(): RustCanaryKernel | null {
  const kernel = testKernelOverride ?? getRustCanaryKernel();
  if (!kernel) return null;
  if (!configuredKernels.has(kernel)) {
    configureBlockPropertyLut(kernel);
    configuredKernels.add(kernel);
  }
  return kernel;
}

function configureBlockPropertyLut(kernel: RustCanaryKernel): void {
  const raw = kernel.raw;
  for (let id = 0; id < 256; id += 1) {
    const bid = id as BlockId;
    const solid = isBlockSolid(bid);
    let heightCode = 0;
    if (solid) {
      const def = getItemDef(bid);
      if (def?.shape === 'slab') heightCode = 2;
      else if (def?.shape === 'enchant') heightCode = 3;
      else if (def?.shape === 'fence') heightCode = 4;
      else heightCode = 1;
    }

    let flags = 0;
    if (bid === BlockId.Water) flags |= PROP_WATER;
    if (bid === BlockId.Lava) flags |= PROP_LAVA;
    if (bid === BlockId.Ladder) flags |= PROP_LADDER;
    if (bid === BlockId.Cobweb) flags |= PROP_COBWEB;
    if (bid === BlockId.Ice) flags |= PROP_ICE;
    if (bid === BlockId.SoulSand) flags |= PROP_SOUL_SAND;
    if (bid === BlockId.SlimeBlock) flags |= PROP_SLIME;
    if (bid === BlockId.HayBale) flags |= PROP_HAY_BALE;
    if (bid === BlockId.Bed) flags |= PROP_BED;

    raw.rust_live_set_block_prop(id, heightCode, flags);
  }
}

/** Unit-test hook to inject an instantiated RustCanaryKernel without browser fetch(). */
export function setRustLiveLogicTestKernel(kernel: RustCanaryKernel | null): void {
  testKernelOverride = kernel;
  if (kernel) {
    configureBlockPropertyLut(kernel);
    configuredKernels.add(kernel);
  }
}

export function clearRustLiveWorld(): void {
  const kernel = activeKernel();
  if (!kernel) return;
  kernel.raw.rust_live_clear_world();
}

export function syncChunkToRustLive(cx: number, cz: number, blocks: Uint8Array): boolean {
  const kernel = activeKernel();
  if (!kernel || blocks.byteLength < CHUNK_BYTE_LEN) return false;
  const ptr = kernel.raw.rust_live_chunk_upload_ptr() >>> 0;
  const view = new Uint8Array(kernel.raw.memory.buffer, ptr, CHUNK_BYTE_LEN);
  view.set(blocks.byteLength === CHUNK_BYTE_LEN ? blocks : blocks.subarray(0, CHUNK_BYTE_LEN));
  kernel.raw.rust_live_commit_chunk(cx | 0, cz | 0);
  return true;
}

export function evictChunkFromRustLive(cx: number, cz: number): void {
  const kernel = activeKernel();
  if (!kernel) return;
  kernel.raw.rust_live_evict_chunk(cx | 0, cz | 0);
}

export function syncBlockEditToRustLive(wx: number, wy: number, wz: number, blockId: BlockId): boolean {
  const kernel = activeKernel();
  if (!kernel) return false;
  return kernel.raw.rust_live_set_block(wx | 0, wy | 0, wz | 0, blockId & 255) === 1;
}

export function isRustLiveWorldReady(): boolean {
  const kernel = activeKernel();
  if (!kernel) return false;
  return (kernel.raw.rust_live_chunk_count() >>> 0) > 0;
}

export function stepPlayerPhysicsInRust(
  state: PlayerPhysicsState,
  input: MovementInput,
  dt: number,
): boolean {
  const kernel = activeKernel();
  if (!kernel || (kernel.raw.rust_live_chunk_count() >>> 0) === 0) return false;

  const ptr = kernel.raw.rust_live_physics_io_ptr() >>> 0;
  const io = new Float32Array(kernel.raw.memory.buffer, ptr, PHYSICS_IO_LEN);

  io[0] = state.x;
  io[1] = state.y;
  io[2] = state.z;
  io[3] = state.vx;
  io[4] = state.vy;
  io[5] = state.vz;
  io[6] = state.yaw;
  io[7] = state.pitch;
  io[8] = state.onGround ? 1 : 0;
  io[9] = state.inWater ? 1 : 0;
  io[10] = state.inLava ? 1 : 0;
  io[11] = state.onLadder ? 1 : 0;
  io[12] = state.headInWater ? 1 : 0;
  io[13] = state.flying ? 1 : 0;
  io[14] = state.gliding ? 1 : 0;
  io[15] = state.sprinting ? 1 : 0;
  io[16] = state.sneaking ? 1 : 0;
  io[17] = state.coyoteTimer;
  io[18] = state.jumpBufferTimer;
  io[19] = state.fallStartY;
  io[20] = 0;
  io[21] = 0;
  io[22] = state.swimmingSprint ? 1 : 0;
  io[23] = state.inCobweb ? 1 : 0;

  io[24] = input.forward;
  io[25] = input.strafe;
  io[26] = input.jumpHeld ? 1 : 0;
  io[27] = input.jumpJustPressed ? 1 : 0;
  io[28] = input.sprint ? 1 : 0;
  io[29] = input.sneak ? 1 : 0;
  io[30] = input.creative ? 1 : 0;
  io[31] = input.speedMultiplier ?? 1;
  io[32] = input.fluidCurrent?.vx ?? 0;
  io[33] = input.fluidCurrent?.vy ?? 0;
  io[34] = input.fluidCurrent?.vz ?? 0;
  io[35] = input.wearingElytra ? 1 : 0;
  io[36] = dt;

  kernel.raw.rust_live_step_player_physics();

  // Re-create view in case WASM memory grew
  const out = new Float32Array(kernel.raw.memory.buffer, ptr, PHYSICS_IO_LEN);
  state.x = out[0];
  state.y = out[1];
  state.z = out[2];
  state.vx = out[3];
  state.vy = out[4];
  state.vz = out[5];
  state.onGround = out[8] > 0.5;
  state.inWater = out[9] > 0.5;
  state.inLava = out[10] > 0.5;
  state.onLadder = out[11] > 0.5;
  state.headInWater = out[12] > 0.5;
  state.flying = out[13] > 0.5;
  state.gliding = out[14] > 0.5;
  state.sprinting = out[15] > 0.5;
  state.sneaking = out[16] > 0.5;
  state.coyoteTimer = out[17];
  state.jumpBufferTimer = out[18];
  state.fallStartY = out[19];
  state.lastFallDamage = out[20];
  state.lastStepUpDelta = out[21];
  state.swimmingSprint = out[22] > 0.5;
  state.inCobweb = out[23] > 0.5;

  return true;
}

export function raycastVoxelInRust(
  out: VoxelHit,
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
  includeLiquids: boolean,
): boolean | null {
  const kernel = activeKernel();
  if (!kernel || (kernel.raw.rust_live_chunk_count() >>> 0) === 0) return null;

  const hit = kernel.raw.rust_live_raycast_voxel(
    originX,
    originY,
    originZ,
    dirX,
    dirY,
    dirZ,
    maxDistance,
    includeLiquids ? 1 : 0,
  );
  if (hit !== 1) return false;

  const ptr = kernel.raw.rust_live_raycast_out_ptr() >>> 0;
  const view = new Float32Array(kernel.raw.memory.buffer, ptr, RAYCAST_OUT_LEN);
  out.x = view[0];
  out.y = view[1];
  out.z = view[2];
  out.nx = view[3];
  out.ny = view[4];
  out.nz = view[5];
  out.blockId = view[6] as BlockId;
  out.distance = view[7];
  return true;
}

export function stepMobsBatchInRust(
  mobs: RustLiveMobInput[],
  dt: number,
  playerY: number,
): boolean {
  const count = mobs.length;
  if (count === 0) return true;
  const kernel = activeKernel();
  if (!kernel || (kernel.raw.rust_live_chunk_count() >>> 0) === 0) return false;

  const ptr = kernel.raw.rust_live_mobs_io_ptr(count) >>> 0;
  const buf = new Float32Array(kernel.raw.memory.buffer, ptr, count * MOB_STRIDE);

  for (let i = 0; i < count; i += 1) {
    const m = mobs[i];
    const base = i * MOB_STRIDE;
    buf[base] = m.x;
    buf[base + 1] = m.y;
    buf[base + 2] = m.z;
    buf[base + 3] = m.vx;
    buf[base + 4] = m.vy;
    buf[base + 5] = m.vz;
    buf[base + 6] = m.targetVx;
    buf[base + 7] = m.targetVz;
    buf[base + 8] = m.flags;
    buf[base + 9] = m.maxSafeDrop;
    buf[base + 10] = m.idleTime;
    buf[base + 11] = m.wanderYaw;
    buf[base + 12] = m.panicYaw;
    buf[base + 13] = m.strafeSign;
    buf[base + 14] = 0;
    buf[base + 15] = 0;
  }

  kernel.raw.rust_live_step_mobs_batch(count, dt, playerY);

  const out = new Float32Array(kernel.raw.memory.buffer, ptr, count * MOB_STRIDE);
  for (let i = 0; i < count; i += 1) {
    const m = mobs[i];
    const base = i * MOB_STRIDE;
    m.x = out[base];
    m.y = out[base + 1];
    m.z = out[base + 2];
    m.vx = out[base + 3];
    m.vy = out[base + 4];
    m.vz = out[base + 5];
    m.wanderYaw = out[base + 11];
    m.panicYaw = out[base + 12];
    m.strafeSign = out[base + 13];
  }

  return true;
}

export function getRustLiveLogicStats(): RustLiveLogicStats {
  const kernel = activeKernel();
  if (!kernel) {
    return {
      active: workerChunksMeshedTotal > 0,
      chunksSynced: 0,
      physicsSteps: 0,
      raycastCalls: 0,
      mobBatchSteps: 0,
      mobEntitiesStepped: 0,
      blockEditsSynced: 0,
      chunksMeshed: workerChunksMeshedTotal,
      workerChunksMeshed: workerChunksMeshedTotal,
      lightGridsComputed: workerLightGridsTotal,
      verticesBuilt: workerVerticesBuiltTotal,
      indicesBuilt: workerIndicesBuiltTotal,
    };
  }
  const raw = kernel.raw;
  const chunksSynced = raw.rust_live_chunk_count() >>> 0;
  const mainChunksMeshed = raw.rust_mesh_chunks_meshed() >>> 0;
  const mainLightGrids = raw.rust_mesh_light_grids_computed() >>> 0;
  const mainVertices = raw.rust_mesh_vertices_built() >>> 0;
  const mainIndices = raw.rust_mesh_indices_built() >>> 0;
  const chunksMeshed = mainChunksMeshed + workerChunksMeshedTotal;
  return {
    active: chunksSynced > 0 || chunksMeshed > 0,
    chunksSynced,
    physicsSteps: raw.rust_live_physics_steps() >>> 0,
    raycastCalls: raw.rust_live_raycast_calls() >>> 0,
    mobBatchSteps: raw.rust_live_mob_batch_steps() >>> 0,
    mobEntitiesStepped: raw.rust_live_mob_entities_stepped() >>> 0,
    blockEditsSynced: raw.rust_live_block_edits_synced() >>> 0,
    chunksMeshed,
    workerChunksMeshed: workerChunksMeshedTotal,
    lightGridsComputed: mainLightGrids + workerLightGridsTotal,
    verticesBuilt: mainVertices + workerVerticesBuiltTotal,
    indicesBuilt: mainIndices + workerIndicesBuiltTotal,
  };
}

if (typeof window !== 'undefined') {
  window.__RUST_LIVE_LOGIC__ = {
    getStats: getRustLiveLogicStats,
  };
}
