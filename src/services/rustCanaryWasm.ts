export interface RustCanaryExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  canary_version(): number;
  canary_init_engine(seed: number, creative: number): number;
  canary_set_screen(screen: number): void;
  canary_get_screen(): number;
  canary_set_creative(creative: number): void;
  canary_is_creative(): number;
  canary_toggle_fly(): number;
  canary_select_slot(slot: number): void;
  canary_selected_slot(): number;
  canary_set_input_full(forward: number, strafe: number, sprint: number, jump: number, crouch: number): void;
  canary_set_move(forward: number, strafe: number, sprint: number, jump: number): void;
  canary_add_look_delta(dyaw: number, dpitch: number): void;
  canary_set_look(yaw: number, pitch: number): void;
  canary_set_render_distance(chunks: number): void;
  canary_break_target_block(): number;
  canary_place_target_block(): number;
  canary_frame(dt: number, viewportW: number, viewportH: number): number;
  canary_step(dt: number): number;

  // Direct GPU / HUD / Audio linear memory exports
  canary_gpu_mesh_dirty(): number;
  canary_gpu_clear_dirty(): void;
  canary_gpu_vertex_ptr(): number;
  canary_gpu_vertex_floats(): number;
  canary_gpu_index_ptr(): number;
  canary_gpu_index_count(): number;
  canary_water_vertex_ptr(): number;
  canary_water_vertex_floats(): number;
  canary_water_index_ptr(): number;
  canary_water_index_count(): number;
  canary_mob_vertex_ptr(): number;
  canary_mob_vertex_floats(): number;
  canary_wireframe_vertex_ptr(): number;
  canary_wireframe_vertex_floats(): number;
  canary_camera_mvp_ptr(): number;
  canary_uniforms_ptr(): number;
  canary_hud_quad_ptr(): number;
  canary_hud_quad_count(): number;
  canary_audio_pull_stereo(frames: number): number;
  canary_audio_pcm_ptr(): number;

  // State & benchmark exports
  canary_player_x(): number;
  canary_player_y(): number;
  canary_player_z(): number;
  canary_player_health(): number;
  canary_player_hunger(): number;
  canary_rendered_chunks(): number;
  canary_blocks_mined(): number;
  canary_blocks_placed(): number;
  canary_world_seed(): number;
  canary_ticks(): number;
  canary_time_of_day(): number;
  canary_set_time_of_day(timeOfDay: number): void;
  canary_set_weather(weatherCode: number): void;
  canary_mob_count(): number;
  canary_spawn_director_mob(kindCode: number): number;
  canary_noise_fbm2d(seed: number, x: number, z: number, octaves: number): number;
  canary_noise_3d(seed: number, x: number, y: number, z: number): number;
  canary_concentric_disk_count(radius: number): number;
  canary_binary_greedy_mesh_chunk(seed: number, cx: number, cz: number): number;
  canary_last_mesh_quads_raw(): number;
  canary_last_mesh_quads_merged(): number;
  canary_last_mesh_vertices(): number;
  canary_audio_render_71(frames: number): number;
  canary_audio_ir_192k_len(): number;
  canary_mob_soa_step(mobCount: number, ticks: number): number;

  // Hybrid Live Gameplay Logic C-ABI exports
  rust_live_clear_world(): void;
  rust_live_set_block_prop(id: number, heightCode: number, flags: number): void;
  rust_live_chunk_upload_ptr(): number;
  rust_live_commit_chunk(cx: number, cz: number): void;
  rust_live_evict_chunk(cx: number, cz: number): void;
  rust_live_set_block(wx: number, wy: number, wz: number, id: number): number;
  rust_live_chunk_count(): number;
  rust_live_physics_io_ptr(): number;
  rust_live_step_player_physics(): void;
  rust_live_raycast_out_ptr(): number;
  rust_live_raycast_voxel(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    includeLiquids: number,
  ): number;
  rust_live_mobs_io_ptr(count: number): number;
  rust_live_step_mobs_batch(count: number, dt: number, playerY: number): number;
  rust_live_physics_steps(): number;
  rust_live_raycast_calls(): number;
  rust_live_mob_batch_steps(): number;
  rust_live_mob_entities_stepped(): number;
  rust_live_block_edits_synced(): number;

  // Pure-Rust Live Chunk Lighting & 4K PBR Geometry Mesher C-ABI exports
  rust_mesh_set_block_meta(
    id: number,
    flags: number,
    emission: number,
    emR: number,
    emG: number,
    emB: number,
    tTop: number,
    tBot: number,
    tSide: number,
    tFront: number,
  ): void;
  rust_mesh_set_tile_uv(tile: number, u0: number, v0: number, u1: number, v1: number): void;
  rust_mesh_neighbors_ptr(): number;
  rust_mesh_build_chunk(
    cx: number,
    cz: number,
    presentMask: number,
    isNether: number,
    maxNonAirY: number,
    haloMaxY: number,
    haloMinEmY: number,
    haloMaxEmY: number,
    sliceLo: number,
    sliceHi: number,
    skipWaterForFluidExtra: number,
  ): number;
  rust_mesh_vertex_count(layer: number): number;
  rust_mesh_index_count(layer: number): number;
  rust_mesh_positions_ptr(layer: number): number;
  rust_mesh_normals_ptr(layer: number): number;
  rust_mesh_uvs_ptr(layer: number): number;
  rust_mesh_tile_rects_ptr(layer: number): number;
  rust_mesh_colors_ptr(layer: number): number;
  rust_mesh_sways_ptr(layer: number): number;
  rust_mesh_indices_ptr(layer: number): number;
  rust_mesh_bounds_ptr(layer: number): number;
  rust_mesh_special_count(): number;
  rust_mesh_special_ptr(): number;
  rust_mesh_light_has_block_light(): number;
  rust_mesh_light_levels_ptr(): number;
  rust_mesh_light_r_ptr(): number;
  rust_mesh_light_g_ptr(): number;
  rust_mesh_light_b_ptr(): number;
  rust_mesh_light_sky_ptr(): number;
  rust_mesh_chunks_meshed(): number;
  rust_mesh_light_grids_computed(): number;
  rust_mesh_vertices_built(): number;
  rust_mesh_indices_built(): number;
}

export interface RustCanaryMeshStats {
  rawQuads: number;
  mergedQuads: number;
  vertices: number;
  reductionRatio: number;
}

export interface RustCanaryStatus {
  ready: boolean;
  pureRustMode: boolean;
  threeJsLoaded: boolean;
  reactLoaded: boolean;
  version: number;
  screen: number;
  ticks: number;
  renderedChunks: number;
  gpuTriangles: number;
  mobTriangles: number;
  hudQuads: number;
  blocksMined: number;
  blocksPlaced: number;
  pos: { x: number; y: number; z: number };
  health: number;
  hunger: number;
  liveChunks: number;
  livePhysicsSteps: number;
  liveRaycastCalls: number;
  liveMobBatchSteps: number;
  liveMobEntitiesStepped: number;
  liveBlockEditsSynced: number;
  liveChunksMeshed: number;
  liveLightGridsComputed: number;
  liveVerticesBuilt: number;
  liveIndicesBuilt: number;
  error: string | null;
}

export function hashSeedStringToU32(seed: string | number): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  const text = String(seed);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export class RustCanaryKernel {
  public readonly ready = true;
  public readonly raw: RustCanaryExports;

  constructor(exports: RustCanaryExports) {
    this.raw = exports;
  }

  version(): number {
    return this.raw.canary_version() >>> 0;
  }

  initEngine(seed: string | number, creative: boolean, renderDistance = 16): boolean {
    const seedU32 = hashSeedStringToU32(seed);
    const ok = this.raw.canary_init_engine(seedU32, creative ? 1 : 0) === 1;
    if (ok && Number.isFinite(renderDistance)) {
      this.raw.canary_set_render_distance(Math.max(4, Math.min(512, Math.round(renderDistance))));
    }
    return ok;
  }

  setScreen(screen: 0 | 1 | 2): void {
    this.raw.canary_set_screen(screen);
  }

  screen(): number {
    return this.raw.canary_get_screen() >>> 0;
  }

  setMove(forward: number, strafe: number, sprint: boolean, jump: boolean, crouch = false): void {
    this.raw.canary_set_input_full(forward, strafe, sprint ? 1 : 0, jump ? 1 : 0, crouch ? 1 : 0);
  }

  setLook(yaw: number, pitch: number): void {
    this.raw.canary_set_look(yaw, pitch);
  }

  addLookDelta(dyaw: number, dpitch: number): void {
    this.raw.canary_add_look_delta(dyaw, dpitch);
  }

  setRenderDistance(chunks: number): void {
    this.raw.canary_set_render_distance(Math.max(4, Math.min(512, Math.round(chunks))));
  }

  frame(dt: number, viewportW: number, viewportH: number): number {
    return this.raw.canary_frame(dt, viewportW, viewportH) >>> 0;
  }

  step(dt: number): number {
    return this.raw.canary_step(dt) >>> 0;
  }

  playerPosition(): { x: number; y: number; z: number } {
    return {
      x: this.raw.canary_player_x(),
      y: this.raw.canary_player_y(),
      z: this.raw.canary_player_z(),
    };
  }

  playerHealth(): number {
    return this.raw.canary_player_health();
  }

  playerHunger(): number {
    return this.raw.canary_player_hunger();
  }

  renderedChunks(): number {
    return this.raw.canary_rendered_chunks() >>> 0;
  }

  ticks(): number {
    return this.raw.canary_ticks() >>> 0;
  }

  noiseFbm2d(seed: string | number, x: number, z: number, octaves = 4): number {
    return this.raw.canary_noise_fbm2d(hashSeedStringToU32(seed), x, z, octaves);
  }

  noise3d(seed: string | number, x: number, y: number, z: number): number {
    return this.raw.canary_noise_3d(hashSeedStringToU32(seed), x, y, z);
  }

  concentricDiskCount(radius: number): number {
    return this.raw.canary_concentric_disk_count(radius) >>> 0;
  }

  binaryGreedyMeshChunk(seed: string | number, cx: number, cz: number): RustCanaryMeshStats {
    const mergedQuads = this.raw.canary_binary_greedy_mesh_chunk(hashSeedStringToU32(seed), cx | 0, cz | 0) >>> 0;
    const rawQuads = this.raw.canary_last_mesh_quads_raw() >>> 0;
    const vertices = this.raw.canary_last_mesh_vertices() >>> 0;
    return {
      rawQuads,
      mergedQuads,
      vertices,
      reductionRatio: mergedQuads > 0 ? rawQuads / mergedQuads : 1,
    };
  }

  audioRender71(frames = 512): number {
    return this.raw.canary_audio_render_71(frames);
  }

  audioIr192kLen(): number {
    return this.raw.canary_audio_ir_192k_len() >>> 0;
  }

  mobSoaStep(mobCount = 32, ticks = 10): number {
    return this.raw.canary_mob_soa_step(mobCount, ticks) >>> 0;
  }

  getStatus(): RustCanaryStatus {
    return {
      ready: true,
      pureRustMode: false,
      threeJsLoaded: true,
      reactLoaded: true,
      version: this.version(),
      screen: this.screen(),
      ticks: this.ticks(),
      renderedChunks: this.renderedChunks(),
      gpuTriangles: Math.floor((this.raw.canary_gpu_index_count() >>> 0) / 3),
      mobTriangles: Math.floor((this.raw.canary_mob_vertex_floats() >>> 0) / 33),
      hudQuads: this.raw.canary_hud_quad_count() >>> 0,
      blocksMined: this.raw.canary_blocks_mined() >>> 0,
      blocksPlaced: this.raw.canary_blocks_placed() >>> 0,
      pos: this.playerPosition(),
      health: this.playerHealth(),
      hunger: this.playerHunger(),
      liveChunks: this.raw.rust_live_chunk_count() >>> 0,
      livePhysicsSteps: this.raw.rust_live_physics_steps() >>> 0,
      liveRaycastCalls: this.raw.rust_live_raycast_calls() >>> 0,
      liveMobBatchSteps: this.raw.rust_live_mob_batch_steps() >>> 0,
      liveMobEntitiesStepped: this.raw.rust_live_mob_entities_stepped() >>> 0,
      liveBlockEditsSynced: this.raw.rust_live_block_edits_synced() >>> 0,
      liveChunksMeshed: this.raw.rust_mesh_chunks_meshed() >>> 0,
      liveLightGridsComputed: this.raw.rust_mesh_light_grids_computed() >>> 0,
      liveVerticesBuilt: this.raw.rust_mesh_vertices_built() >>> 0,
      liveIndicesBuilt: this.raw.rust_mesh_indices_built() >>> 0,
      error: null,
    };
  }
}

export interface RustCanaryGlobalHandle {
  readonly ready: boolean;
  readonly pureRustMode: boolean;
  readonly threeJsLoaded: boolean;
  readonly reactLoaded: boolean;
  readonly error: string | null;
  readonly kernel: RustCanaryKernel | null;
  getStatus(): RustCanaryStatus;
  ticks(): number;
  binaryGreedyMeshChunk(seed: string | number, cx: number, cz: number): RustCanaryMeshStats | null;
  concentricDiskCount(radius: number): number;
  audioRender71(frames?: number): number;
  mobSoaStep(mobCount?: number, ticks?: number): number;
}

declare global {
  interface Window {
    __RUST_CANARY__?: RustCanaryGlobalHandle;
  }
}

let activeKernel: RustCanaryKernel | null = null;
let loadPromise: Promise<RustCanaryKernel | null> | null = null;
let loadError: string | null = null;
const readyListeners = new Set<(kernel: RustCanaryKernel) => void>();

export function onRustCanaryReady(cb: (kernel: RustCanaryKernel) => void): () => void {
  if (activeKernel) {
    cb(activeKernel);
    return () => {};
  }
  readyListeners.add(cb);
  return () => {
    readyListeners.delete(cb);
  };
}

function publishGlobalHandle(): void {
  if (typeof window === 'undefined') return;
  window.__RUST_CANARY__ = {
    get ready() {
      return activeKernel !== null;
    },
    pureRustMode: false,
    threeJsLoaded: true,
    reactLoaded: true,
    get error() {
      return loadError;
    },
    get kernel() {
      return activeKernel;
    },
    getStatus(): RustCanaryStatus {
      if (activeKernel) return activeKernel.getStatus();
      return {
        ready: false,
        pureRustMode: false,
        threeJsLoaded: true,
        reactLoaded: true,
        version: 0,
        screen: 0,
        ticks: 0,
        renderedChunks: 0,
        gpuTriangles: 0,
        mobTriangles: 0,
        hudQuads: 0,
        blocksMined: 0,
        blocksPlaced: 0,
        pos: { x: 0, y: 0, z: 0 },
        health: 0,
        hunger: 0,
        liveChunks: 0,
        livePhysicsSteps: 0,
        liveRaycastCalls: 0,
        liveMobBatchSteps: 0,
        liveMobEntitiesStepped: 0,
        liveBlockEditsSynced: 0,
        liveChunksMeshed: 0,
        liveLightGridsComputed: 0,
        liveVerticesBuilt: 0,
        liveIndicesBuilt: 0,
        error: loadError,
      };
    },
    ticks(): number {
      return activeKernel ? activeKernel.ticks() : 0;
    },
    binaryGreedyMeshChunk(seed: string | number, cx: number, cz: number): RustCanaryMeshStats | null {
      return activeKernel ? activeKernel.binaryGreedyMeshChunk(seed, cx, cz) : null;
    },
    concentricDiskCount(radius: number): number {
      return activeKernel ? activeKernel.concentricDiskCount(radius) : 0;
    },
    audioRender71(frames = 512): number {
      return activeKernel ? activeKernel.audioRender71(frames) : 0;
    },
    mobSoaStep(mobCount = 32, ticks = 10): number {
      return activeKernel ? activeKernel.mobSoaStep(mobCount, ticks) : 0;
    },
  };
}

export async function instantiateRustCanaryFromBytes(bytes: BufferSource): Promise<RustCanaryKernel> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return new RustCanaryKernel(instance.exports as unknown as RustCanaryExports);
}

export function getRustCanaryKernel(): RustCanaryKernel | null {
  return activeKernel;
}

export function loadRustCanaryWasm(url = '/wasm/mc_canary.wasm'): Promise<RustCanaryKernel | null> {
  if (activeKernel) return Promise.resolve(activeKernel);
  if (loadPromise) return loadPromise;

  publishGlobalHandle();

  loadPromise = (async () => {
    try {
      let instance: WebAssembly.Instance;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading ${url}`);
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (typeof WebAssembly.instantiateStreaming === 'function' && contentType.includes('application/wasm')) {
        const result = await WebAssembly.instantiateStreaming(response, {});
        instance = result.instance;
      } else {
        const buffer = await response.arrayBuffer();
        const result = await WebAssembly.instantiate(buffer, {});
        instance = result.instance;
      }

      const kernel = new RustCanaryKernel(instance.exports as unknown as RustCanaryExports);
      activeKernel = kernel;
      loadError = null;
      publishGlobalHandle();
      for (const listener of Array.from(readyListeners)) {
        try {
          listener(kernel);
        } catch {
          // ignore listener failure
        }
      }
      readyListeners.clear();
      return kernel;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
      publishGlobalHandle();
      return null;
    }
  })();

  return loadPromise;
}

export function syncRustCanaryStart(seed: string | number, creative: boolean, renderDistance = 16): void {
  if (activeKernel) {
    activeKernel.initEngine(seed, creative, renderDistance);
  }
}

export function stepRustCanaryFrame(
  dt: number,
  yaw: number,
  pitch: number,
  forward: number,
  strafe: number,
  sprint: boolean,
  jump: boolean,
): void {
  if (!activeKernel) return;
  activeKernel.setLook(yaw, pitch);
  activeKernel.setMove(forward, strafe, sprint, jump);
  activeKernel.step(dt);
}
