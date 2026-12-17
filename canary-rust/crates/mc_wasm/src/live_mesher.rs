//! Pure-Rust Live Chunk Lighting & 4K PBR Geometry Mesher (`mc_wasm`).
//!
//! Computes 100% of chunk graphics buffers in compiled Rust WASM linear memory:
//! - 3D RGB Colored Block-Light BFS + Overworld Skylight Columns & Lateral Spill (`24x64x24` halo)
//! - Flat `18x66x18` padded block & opacity halo
//! - Pass 1: Cutout flora cross-billboards (with `aSway = 0.82`), Leaves (`aSway = 0.24`),
//!   Glass, Ice, Lava, and non-flat Water faces with smooth AO + smooth RGB lighting
//! - Pass 2: Full-opaque 2D-slice Greedy Meshing with 8-neighbor smooth AO, smooth RGB lighting,
//!   diagonal anisotropy flip, 4x4 organic grass foliage tinting, and 4K PBR `aTileRect` UVs
//! - Pass 2B: Capped 4x4 Greedy Flat Water surfaces (`y + 0.88`)
//! - O(1) analytical AABB + BoundingSphere bounds per layer (`opaque`, `cutout`, `water`)
//!
//! TypeScript + Three.js purely displays these Rust-generated `Float32Array`/`Uint32Array` buffers.

const CHUNK_SIZE: usize = 16;
const CHUNK_HEIGHT: usize = 64;
const CHUNK_BYTE_LEN: usize = CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE; // 16,384

const MAX_BLOCK_LIGHT: u8 = 15;
const LIGHT_HALO: usize = 4;
const LIGHT_GRID_W: usize = CHUNK_SIZE + LIGHT_HALO * 2; // 24
const LIGHT_GRID_SLICE: usize = LIGHT_GRID_W * LIGHT_GRID_W; // 576
pub const LIGHT_GRID_TOTAL: usize = CHUNK_HEIGHT * LIGHT_GRID_SLICE; // 36,864

const PADDED_W: usize = CHUNK_SIZE + 2; // 18
const PADDED_SLICE: usize = PADDED_W * PADDED_W; // 324
const PADDED_H: usize = CHUNK_HEIGHT + 2; // 66
const PADDED_TOTAL: usize = PADDED_H * PADDED_SLICE; // 21,384

// Block metadata flag bits uploaded once from TypeScript's block registry
pub const MFLAG_FULL_OPAQUE_CUBE: u32 = 1 << 0;
pub const MFLAG_OPAQUE: u32 = 1 << 1;
pub const MFLAG_LIQUID: u32 = 1 << 2;
pub const MFLAG_WATER: u32 = 1 << 3;
pub const MFLAG_LAVA: u32 = 1 << 4;
pub const MFLAG_GLASS: u32 = 1 << 5;
pub const MFLAG_ICE: u32 = 1 << 6;
pub const MFLAG_LEAVES: u32 = 1 << 7;
pub const MFLAG_GRASS: u32 = 1 << 8;
pub const MFLAG_CROSS: u32 = 1 << 9;
pub const MFLAG_TALL_GRASS: u32 = 1 << 10;
pub const MFLAG_HAS_FACES: u32 = 1 << 11;
pub const MFLAG_SPECIAL_SHAPE: u32 = 1 << 12;

const AO_CURVE: [f32; 4] = [0.44, 0.65, 0.83, 1.0];

const CORNER_UV_SIGNS: [[i32; 2]; 4] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

#[derive(Debug, Clone, Copy)]
struct FaceSpec {
    dir: [i32; 3],
    corners: [[f32; 3]; 4],
    uv_order: [[u8; 2]; 4],
    shade: f32,
    u_axis: [i32; 3],
    v_axis: [i32; 3],
}

const FACES: [FaceSpec; 6] = [
    FaceSpec {
        dir: [0, 1, 0],
        corners: [[0.0, 1.0, 1.0], [1.0, 1.0, 1.0], [1.0, 1.0, 0.0], [0.0, 1.0, 0.0]],
        uv_order: [[0, 0], [1, 0], [1, 1], [0, 1]],
        shade: 1.0,
        u_axis: [1, 0, 0],
        v_axis: [0, 0, -1],
    },
    FaceSpec {
        dir: [0, -1, 0],
        corners: [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 0.0, 1.0], [0.0, 0.0, 1.0]],
        uv_order: [[0, 0], [1, 0], [1, 1], [0, 1]],
        shade: 0.56,
        u_axis: [1, 0, 0],
        v_axis: [0, 0, 1],
    },
    FaceSpec {
        dir: [1, 0, 0],
        corners: [[1.0, 0.0, 1.0], [1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [1.0, 1.0, 1.0]],
        uv_order: [[0, 0], [1, 0], [1, 1], [0, 1]],
        shade: 0.84,
        u_axis: [0, 0, -1],
        v_axis: [0, 1, 0],
    },
    FaceSpec {
        dir: [-1, 0, 0],
        corners: [[0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 1.0], [0.0, 1.0, 0.0]],
        uv_order: [[0, 0], [1, 0], [1, 1], [0, 1]],
        shade: 0.78,
        u_axis: [0, 0, 1],
        v_axis: [0, 1, 0],
    },
    FaceSpec {
        dir: [0, 0, 1],
        corners: [[0.0, 0.0, 1.0], [1.0, 0.0, 1.0], [1.0, 1.0, 1.0], [0.0, 1.0, 1.0]],
        uv_order: [[0, 0], [1, 0], [1, 1], [0, 1]],
        shade: 0.9,
        u_axis: [1, 0, 0],
        v_axis: [0, 1, 0],
    },
    FaceSpec {
        dir: [0, 0, -1],
        corners: [[1.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 1.0, 0.0], [1.0, 1.0, 0.0]],
        uv_order: [[0, 0], [1, 0], [1, 1], [0, 1]],
        shade: 0.72,
        u_axis: [-1, 0, 0],
        v_axis: [0, 1, 0],
    },
];

#[derive(Debug, Clone, Copy, Default)]
struct BlockMeta {
    flags: u32,
    emission: u8,
    em_r: u8,
    em_g: u8,
    em_b: u8,
    face_tiles: [u8; 6],
}

#[derive(Debug, Clone, Copy, Default)]
struct TileUv {
    u0: f32,
    v0: f32,
    u1: f32,
    v1: f32,
    u_span: f32,
    v_span: f32,
}

#[derive(Debug)]
pub struct RustMeshBuffer {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub tile_rects: Vec<f32>,
    pub colors: Vec<f32>,
    pub sways: Vec<f32>,
    pub indices: Vec<u32>,
    pub bounds: [f32; 10], // [minX, minY, minZ, maxX, maxY, maxZ, cx, cy, cz, radius]
    pub vertex_count: u32,
    min_x: f32,
    min_y: f32,
    min_z: f32,
    max_x: f32,
    max_y: f32,
    max_z: f32,
    with_tile_rect: bool,
    with_sway: bool,
}

impl RustMeshBuffer {
    fn new(cap_verts: usize, with_tile_rect: bool, with_sway: bool) -> Self {
        Self {
            positions: Vec::with_capacity(cap_verts * 3),
            normals: Vec::with_capacity(cap_verts * 3),
            uvs: Vec::with_capacity(cap_verts * 2),
            tile_rects: if with_tile_rect {
                Vec::with_capacity(cap_verts * 4)
            } else {
                Vec::new()
            },
            colors: Vec::with_capacity(cap_verts * 3),
            sways: if with_sway {
                Vec::with_capacity(cap_verts)
            } else {
                Vec::new()
            },
            indices: Vec::with_capacity((cap_verts * 3) / 2),
            bounds: [0.0; 10],
            vertex_count: 0,
            min_x: f32::INFINITY,
            min_y: f32::INFINITY,
            min_z: f32::INFINITY,
            max_x: f32::NEG_INFINITY,
            max_y: f32::NEG_INFINITY,
            max_z: f32::NEG_INFINITY,
            with_tile_rect,
            with_sway,
        }
    }

    fn reset(&mut self) {
        self.positions.clear();
        self.normals.clear();
        self.uvs.clear();
        if self.with_tile_rect {
            self.tile_rects.clear();
        }
        self.colors.clear();
        if self.with_sway {
            self.sways.clear();
        }
        self.indices.clear();
        self.vertex_count = 0;
        self.min_x = f32::INFINITY;
        self.min_y = f32::INFINITY;
        self.min_z = f32::INFINITY;
        self.max_x = f32::NEG_INFINITY;
        self.max_y = f32::NEG_INFINITY;
        self.max_z = f32::NEG_INFINITY;
        self.bounds = [0.0; 10];
    }

    #[inline]
    #[allow(clippy::too_many_arguments)]
    fn push_vertex(
        &mut self,
        px: f32,
        py: f32,
        pz: f32,
        nx: f32,
        ny: f32,
        nz: f32,
        u: f32,
        v: f32,
        tr_u0: f32,
        tr_v0: f32,
        tr_u_span: f32,
        tr_v_span: f32,
        r: f32,
        g: f32,
        b: f32,
        sway: f32,
    ) {
        self.positions.push(px);
        self.positions.push(py);
        self.positions.push(pz);
        if px < self.min_x {
            self.min_x = px;
        }
        if px > self.max_x {
            self.max_x = px;
        }
        if py < self.min_y {
            self.min_y = py;
        }
        if py > self.max_y {
            self.max_y = py;
        }
        if pz < self.min_z {
            self.min_z = pz;
        }
        if pz > self.max_z {
            self.max_z = pz;
        }

        self.normals.push(nx);
        self.normals.push(ny);
        self.normals.push(nz);

        self.uvs.push(u);
        self.uvs.push(v);

        if self.with_tile_rect {
            self.tile_rects.push(tr_u0);
            self.tile_rects.push(tr_v0);
            self.tile_rects.push(tr_u_span);
            self.tile_rects.push(tr_v_span);
        }

        self.colors.push(r);
        self.colors.push(g);
        self.colors.push(b);

        if self.with_sway {
            self.sways.push(sway);
        }

        self.vertex_count += 1;
    }

    #[inline]
    fn push_quad_indices(&mut self, base: u32, flip_diag: bool) {
        if flip_diag {
            self.indices.push(base);
            self.indices.push(base + 1);
            self.indices.push(base + 3);
            self.indices.push(base + 1);
            self.indices.push(base + 2);
            self.indices.push(base + 3);
        } else {
            self.indices.push(base);
            self.indices.push(base + 1);
            self.indices.push(base + 2);
            self.indices.push(base);
            self.indices.push(base + 2);
            self.indices.push(base + 3);
        }
    }

    fn finalize_bounds(&mut self) {
        if self.vertex_count == 0 {
            self.bounds = [0.0; 10];
            return;
        }
        let cx = (self.min_x + self.max_x) * 0.5;
        let cy = (self.min_y + self.max_y) * 0.5;
        let cz = (self.min_z + self.max_z) * 0.5;
        let dx = self.max_x - cx;
        let dy = self.max_y - cy;
        let dz = self.max_z - cz;
        let radius = (dx * dx + dy * dy + dz * dz).sqrt();
        self.bounds = [
            self.min_x,
            self.min_y,
            self.min_z,
            self.max_x,
            self.max_y,
            self.max_z,
            cx,
            cy,
            cz,
            radius,
        ];
    }
}

/// Authoritative Pure-Rust Chunk Lighting & Mesher State.
#[derive(Debug)]
pub struct LiveMeshEngine {
    block_meta: [BlockMeta; 256],
    tile_uvs: [TileUv; 256],
    water_tile: u8,

    // Staging 3x3 chunk neighborhood (9 * 16,384 = 147,456 bytes)
    pub neighbors_buf: Vec<u8>,

    // 3D Lighting Grid (24 x 64 x 24 = 36,864)
    pub block_levels: Vec<u8>,
    pub light_r: Vec<u8>,
    pub light_g: Vec<u8>,
    pub light_b: Vec<u8>,
    pub sky_levels: Vec<u8>,
    pub has_block_light: bool,
    light_queue: Vec<u32>,
    last_block_light_dirty_end: usize,

    // Precomputed lighting coordinate LUTs
    idx_to_gx: Vec<u8>,
    idx_to_gz: Vec<u8>,
    idx_to_y: Vec<u8>,
    gx_to_dx: [u8; LIGHT_GRID_W],
    gx_to_lx: [u8; LIGHT_GRID_W],
    gz_to_dz3: [u8; LIGHT_GRID_W],
    gz_to_lz4: [usize; LIGHT_GRID_W],

    // 18 x 66 x 18 padded halo
    pad_blocks: Vec<u8>,
    pad_opaque: Vec<u8>,
    last_padded_dirty_end: usize,

    // 2D greedy scratch (16 x 64 = 1,024)
    greedy_mask: Vec<i32>,
    greedy_tile: Vec<u16>,
    greedy_light: Vec<u8>,
    greedy_sky: Vec<u8>,
    greedy_ao: Vec<u8>,
    greedy_emissive: Vec<u8>,
    greedy_foliage: Vec<u8>,

    // Output GPU buffers (layer 0 = opaque, 1 = cutout, 2 = water)
    pub opaque: RustMeshBuffer,
    pub cutout: RustMeshBuffer,
    pub water: RustMeshBuffer,

    // Packed local coords (y << 8) | (lz << 4) | lx for rare special blocks (slabs/fences/torches/pistons)
    pub special_coords: Vec<u16>,

    // Live runtime telemetry
    pub chunks_meshed: u32,
    pub light_grids_computed: u32,
    pub vertices_built: u32,
    pub indices_built: u32,
}

impl Default for LiveMeshEngine {
    fn default() -> Self {
        let mut idx_to_gx = vec![0u8; LIGHT_GRID_TOTAL];
        let mut idx_to_gz = vec![0u8; LIGHT_GRID_TOTAL];
        let mut idx_to_y = vec![0u8; LIGHT_GRID_TOTAL];
        for y in 0..CHUNK_HEIGHT {
            let y_off = y * LIGHT_GRID_SLICE;
            for gz in 0..LIGHT_GRID_W {
                let z_off = y_off + gz * LIGHT_GRID_W;
                for gx in 0..LIGHT_GRID_W {
                    let idx = z_off + gx;
                    idx_to_gx[idx] = gx as u8;
                    idx_to_gz[idx] = gz as u8;
                    idx_to_y[idx] = y as u8;
                }
            }
        }

        let mut gx_to_dx = [0u8; LIGHT_GRID_W];
        let mut gx_to_lx = [0u8; LIGHT_GRID_W];
        let mut gz_to_dz3 = [0u8; LIGHT_GRID_W];
        let mut gz_to_lz4 = [0usize; LIGHT_GRID_W];
        for g in 0..LIGHT_GRID_W {
            let o = g as i32 - LIGHT_HALO as i32;
            if o < 0 {
                gx_to_dx[g] = 0;
                gx_to_lx[g] = (o + CHUNK_SIZE as i32) as u8;
                gz_to_dz3[g] = 0;
                gz_to_lz4[g] = ((o + CHUNK_SIZE as i32) as usize) << 4;
            } else if o >= CHUNK_SIZE as i32 {
                gx_to_dx[g] = 2;
                gx_to_lx[g] = (o - CHUNK_SIZE as i32) as u8;
                gz_to_dz3[g] = 6;
                gz_to_lz4[g] = ((o - CHUNK_SIZE as i32) as usize) << 4;
            } else {
                gx_to_dx[g] = 1;
                gx_to_lx[g] = o as u8;
                gz_to_dz3[g] = 3;
                gz_to_lz4[g] = (o as usize) << 4;
            }
        }

        Self {
            block_meta: [BlockMeta::default(); 256],
            tile_uvs: [TileUv::default(); 256],
            water_tile: 0,
            neighbors_buf: vec![0u8; 9 * CHUNK_BYTE_LEN],
            block_levels: vec![0u8; LIGHT_GRID_TOTAL],
            light_r: vec![0u8; LIGHT_GRID_TOTAL],
            light_g: vec![0u8; LIGHT_GRID_TOTAL],
            light_b: vec![0u8; LIGHT_GRID_TOTAL],
            sky_levels: vec![0u8; LIGHT_GRID_TOTAL],
            has_block_light: false,
            light_queue: vec![0u32; LIGHT_GRID_TOTAL],
            last_block_light_dirty_end: LIGHT_GRID_TOTAL,
            idx_to_gx,
            idx_to_gz,
            idx_to_y,
            gx_to_dx,
            gx_to_lx,
            gz_to_dz3,
            gz_to_lz4,
            pad_blocks: vec![0u8; PADDED_TOTAL],
            pad_opaque: vec![0u8; PADDED_TOTAL],
            last_padded_dirty_end: PADDED_TOTAL,
            greedy_mask: vec![0i32; CHUNK_SIZE * CHUNK_HEIGHT],
            greedy_tile: vec![0u16; CHUNK_SIZE * CHUNK_HEIGHT],
            greedy_light: vec![0u8; CHUNK_SIZE * CHUNK_HEIGHT],
            greedy_sky: vec![0u8; CHUNK_SIZE * CHUNK_HEIGHT],
            greedy_ao: vec![0u8; CHUNK_SIZE * CHUNK_HEIGHT],
            greedy_emissive: vec![0u8; CHUNK_SIZE * CHUNK_HEIGHT],
            greedy_foliage: vec![0u8; CHUNK_SIZE * CHUNK_HEIGHT],
            opaque: RustMeshBuffer::new(4096, true, false),
            cutout: RustMeshBuffer::new(1024, false, true),
            water: RustMeshBuffer::new(512, false, false),
            special_coords: Vec::with_capacity(64),
            chunks_meshed: 0,
            light_grids_computed: 0,
            vertices_built: 0,
            indices_built: 0,
        }
    }
}

impl LiveMeshEngine {
    #[allow(clippy::too_many_arguments)]
    pub fn set_block_meta(
        &mut self,
        id: u32,
        flags: u32,
        emission: u32,
        em_r: u32,
        em_g: u32,
        em_b: u32,
        t_top: u32,
        t_bot: u32,
        t_side: u32,
        t_front: u32,
    ) {
        let idx = (id & 255) as usize;
        let top = (t_top & 255) as u8;
        let bot = (t_bot & 255) as u8;
        let side = (t_side & 255) as u8;
        let front = (t_front & 255) as u8;
        self.block_meta[idx] = BlockMeta {
            flags,
            emission: (emission & 15) as u8,
            em_r: (em_r & 15) as u8,
            em_g: (em_g & 15) as u8,
            em_b: (em_b & 15) as u8,
            face_tiles: [top, bot, side, side, front, side],
        };
        if (flags & MFLAG_WATER) != 0 {
            self.water_tile = top;
        }
    }

    pub fn set_tile_uv(&mut self, tile: u32, u0: f32, v0: f32, u1: f32, v1: f32) {
        let idx = (tile & 255) as usize;
        self.tile_uvs[idx] = TileUv {
            u0,
            v0,
            u1,
            v1,
            u_span: u1 - u0,
            v_span: v1 - v0,
        };
    }

    pub fn layer(&self, layer: u32) -> &RustMeshBuffer {
        match layer {
            0 => &self.opaque,
            1 => &self.cutout,
            _ => &self.water,
        }
    }

    #[inline]
    fn is_opaque(&self, id: u8) -> u8 {
        u8::from((self.block_meta[id as usize].flags & MFLAG_OPAQUE) != 0)
    }

    #[inline]
    fn neighbor_block(&self, present_mask: u32, slot: usize, idx: usize) -> u8 {
        if (present_mask & (1u32 << slot)) == 0 {
            return 0;
        }
        self.neighbors_buf[slot * CHUNK_BYTE_LEN + idx]
    }

    fn compute_chunk_lighting(
        &mut self,
        present_mask: u32,
        is_nether: bool,
        halo_max_y: i32,
        halo_min_em_y: i32,
        halo_max_em_y: i32,
    ) {
        self.light_grids_computed = self.light_grids_computed.wrapping_add(1);
        self.has_block_light = false;

        let max_y = halo_max_y.clamp(1, (CHUNK_HEIGHT - 1) as i32) as usize;
        let scan_top = (CHUNK_HEIGHT - 1).min(max_y + 2);
        let top_y = (CHUNK_HEIGHT - 1).min(scan_top + 1);
        let active_clear_end = LIGHT_GRID_TOTAL.min((top_y + 2) * LIGHT_GRID_SLICE);

        if self.last_block_light_dirty_end > 0 {
            let end = self.last_block_light_dirty_end;
            self.block_levels[..end].fill(0);
            self.light_r[..end].fill(0);
            self.light_g[..end].fill(0);
            self.light_b[..end].fill(0);
            self.last_block_light_dirty_end = 0;
        }
        self.sky_levels[..active_clear_end].fill(if is_nether { 5 } else { 0 });

        // 1. Seed & propagate 3D RGB Colored BFS Block Light
        if halo_max_em_y >= halo_min_em_y {
            let mut head = 0usize;
            let mut tail = 0usize;
            let mut max_touched_idx = 0usize;
            let em_start_y = halo_min_em_y.max(0) as usize;
            let em_end_y = (halo_max_em_y.max(0) as usize).min(scan_top);

            for y in em_start_y..=em_end_y {
                let y_off = y * LIGHT_GRID_SLICE;
                let y_shift = y << 8;
                for gz in 0..LIGHT_GRID_W {
                    let dz3 = self.gz_to_dz3[gz] as usize;
                    let lz4 = self.gz_to_lz4[gz];
                    let z_off = y_off + gz * LIGHT_GRID_W;
                    for gx in 0..LIGHT_GRID_W {
                        let slot = dz3 + self.gx_to_dx[gx] as usize;
                        if (present_mask & (1u32 << slot)) == 0 {
                            continue;
                        }
                        let id = self.neighbors_buf
                            [slot * CHUNK_BYTE_LEN + (y_shift | lz4 | self.gx_to_lx[gx] as usize)];
                        if id == 0 {
                            continue;
                        }
                        let meta = self.block_meta[id as usize];
                        let em = meta.emission;
                        if em > 0 {
                            let idx = z_off + gx;
                            if em > self.block_levels[idx] {
                                self.block_levels[idx] = em;
                            }
                            if meta.em_r > self.light_r[idx] {
                                self.light_r[idx] = meta.em_r;
                            }
                            if meta.em_g > self.light_g[idx] {
                                self.light_g[idx] = meta.em_g;
                            }
                            if meta.em_b > self.light_b[idx] {
                                self.light_b[idx] = meta.em_b;
                            }
                            if tail < LIGHT_GRID_TOTAL {
                                self.light_queue[tail] = idx as u32;
                                tail += 1;
                            }
                            if idx > max_touched_idx {
                                max_touched_idx = idx;
                            }
                        }
                    }
                }
            }

            if tail > 0 {
                self.has_block_light = true;
                while head < tail {
                    let idx = self.light_queue[head] as usize;
                    head += 1;
                    let cur_lvl = self.block_levels[idx];
                    let cur_r = self.light_r[idx];
                    let cur_g = self.light_g[idx];
                    let cur_b = self.light_b[idx];
                    if cur_lvl <= 1 && cur_r <= 1 && cur_g <= 1 && cur_b <= 1 {
                        continue;
                    }
                    let gx = self.idx_to_gx[idx] as usize;
                    let gz = self.idx_to_gz[idx] as usize;
                    let y = self.idx_to_y[idx] as usize;
                    let next_lvl = cur_lvl.saturating_sub(1);
                    let next_r = cur_r.saturating_sub(1);
                    let next_g = cur_g.saturating_sub(1);
                    let next_b = cur_b.saturating_sub(1);

                    let dirs: [(bool, usize, usize, usize, usize); 6] = [
                        (gx + 1 < LIGHT_GRID_W, idx + 1, gx + 1, y, gz),
                        (gx > 0, idx.wrapping_sub(1), gx.wrapping_sub(1), y, gz),
                        (y + 1 < CHUNK_HEIGHT, idx + LIGHT_GRID_SLICE, gx, y + 1, gz),
                        (y > 0, idx.wrapping_sub(LIGHT_GRID_SLICE), gx, y.wrapping_sub(1), gz),
                        (gz + 1 < LIGHT_GRID_W, idx + LIGHT_GRID_W, gx, y, gz + 1),
                        (gz > 0, idx.wrapping_sub(LIGHT_GRID_W), gx, y, gz.wrapping_sub(1)),
                    ];

                    for (ok, n_idx, nx, ny, nz) in dirs {
                        if !ok {
                            continue;
                        }
                        if self.block_levels[n_idx] >= next_lvl
                            && self.light_r[n_idx] >= next_r
                            && self.light_g[n_idx] >= next_g
                            && self.light_b[n_idx] >= next_b
                        {
                            continue;
                        }
                        let slot = self.gz_to_dz3[nz] as usize + self.gx_to_dx[nx] as usize;
                        if (present_mask & (1u32 << slot)) != 0 {
                            let bid = self.neighbors_buf[slot * CHUNK_BYTE_LEN
                                + ((ny << 8) | self.gz_to_lz4[nz] | self.gx_to_lx[nx] as usize)];
                            if (self.block_meta[bid as usize].flags & MFLAG_OPAQUE) != 0 {
                                continue;
                            }
                        }
                        if next_lvl > self.block_levels[n_idx] {
                            self.block_levels[n_idx] = next_lvl;
                        }
                        if next_r > self.light_r[n_idx] {
                            self.light_r[n_idx] = next_r;
                        }
                        if next_g > self.light_g[n_idx] {
                            self.light_g[n_idx] = next_g;
                        }
                        if next_b > self.light_b[n_idx] {
                            self.light_b[n_idx] = next_b;
                        }
                        if tail < LIGHT_GRID_TOTAL {
                            self.light_queue[tail] = n_idx as u32;
                            tail += 1;
                        }
                        if n_idx > max_touched_idx {
                            max_touched_idx = n_idx;
                        }
                    }
                }
                self.last_block_light_dirty_end = LIGHT_GRID_TOTAL.min(max_touched_idx + 1);
            }
        }

        // 2. Overworld Vertical Skylight Columns + Frontier-Gated Lateral Spill
        if !is_nether {
            self.sky_levels[top_y * LIGHT_GRID_SLICE..LIGHT_GRID_TOTAL].fill(MAX_BLOCK_LIGHT);

            let top_base = top_y * LIGHT_GRID_SLICE;
            for gz in 0..LIGHT_GRID_W {
                let dz3 = self.gz_to_dz3[gz] as usize;
                let lz4 = self.gz_to_lz4[gz];
                let z_off = gz * LIGHT_GRID_W;
                for gx in 0..LIGHT_GRID_W {
                    let slot = dz3 + self.gx_to_dx[gx] as usize;
                    let mut idx = top_base + z_off + gx;
                    if (present_mask & (1u32 << slot)) == 0 {
                        for _ in (0..=top_y).rev() {
                            self.sky_levels[idx] = MAX_BLOCK_LIGHT;
                            idx = idx.wrapping_sub(LIGHT_GRID_SLICE);
                        }
                        continue;
                    }
                    let base_off = slot * CHUNK_BYTE_LEN;
                    let col = lz4 | self.gx_to_lx[gx] as usize;
                    let mut sky = MAX_BLOCK_LIGHT;
                    for y in (0..=top_y).rev() {
                        let id = self.neighbors_buf[base_off + ((y << 8) | col)];
                        if id != 0 {
                            let flags = self.block_meta[id as usize].flags;
                            if (flags & MFLAG_OPAQUE) != 0 {
                                break;
                            }
                            if (flags & (MFLAG_LEAVES | MFLAG_WATER)) != 0 {
                                sky = sky.saturating_sub(2);
                            }
                        }
                        self.sky_levels[idx] = sky;
                        idx = idx.wrapping_sub(LIGHT_GRID_SLICE);
                    }
                }
            }

            let mut sky_head = 0usize;
            let mut sky_tail = 0usize;
            for y in 0..=scan_top {
                let y_off = y * LIGHT_GRID_SLICE;
                let has_down = y > 0;
                for gz in 0..LIGHT_GRID_W {
                    let z_off = y_off + gz * LIGHT_GRID_W;
                    let has_z_plus = gz + 1 < LIGHT_GRID_W;
                    let has_z_minus = gz > 0;
                    for gx in 0..LIGHT_GRID_W {
                        let idx = z_off + gx;
                        let cur_sky = self.sky_levels[idx];
                        if cur_sky <= 2 {
                            continue;
                        }
                        let threshold = cur_sky - 2;
                        if (gx + 1 < LIGHT_GRID_W && self.sky_levels[idx + 1] < threshold)
                            || (gx > 0 && self.sky_levels[idx - 1] < threshold)
                            || (has_z_plus && self.sky_levels[idx + LIGHT_GRID_W] < threshold)
                            || (has_z_minus && self.sky_levels[idx - LIGHT_GRID_W] < threshold)
                            || (has_down && self.sky_levels[idx - LIGHT_GRID_SLICE] < threshold)
                        {
                            self.light_queue[sky_tail] = idx as u32;
                            sky_tail += 1;
                        }
                    }
                }
            }

            while sky_head < sky_tail {
                let idx = self.light_queue[sky_head] as usize;
                sky_head += 1;
                let cur_sky = self.sky_levels[idx];
                if cur_sky <= 2 {
                    continue;
                }
                let gx = self.idx_to_gx[idx] as usize;
                let gz = self.idx_to_gz[idx] as usize;
                let y = self.idx_to_y[idx] as usize;
                let next_sky = cur_sky - 2;
                let y_shift = y << 8;
                let dz3 = self.gz_to_dz3[gz] as usize;
                let lz4 = self.gz_to_lz4[gz];

                let try_sky = |engine: &mut Self,
                               n_idx: usize,
                               slot: usize,
                               vox_off: usize,
                               tail: &mut usize| {
                    if engine.sky_levels[n_idx] < next_sky {
                        let blocked = if (present_mask & (1u32 << slot)) != 0 {
                            let bid = engine.neighbors_buf[slot * CHUNK_BYTE_LEN + vox_off];
                            (engine.block_meta[bid as usize].flags & MFLAG_OPAQUE) != 0
                        } else {
                            false
                        };
                        if !blocked {
                            engine.sky_levels[n_idx] = next_sky;
                            if *tail < LIGHT_GRID_TOTAL {
                                engine.light_queue[*tail] = n_idx as u32;
                                *tail += 1;
                            }
                        }
                    }
                };

                if gx + 1 < LIGHT_GRID_W {
                    let slot = dz3 + self.gx_to_dx[gx + 1] as usize;
                    let off = y_shift | lz4 | self.gx_to_lx[gx + 1] as usize;
                    try_sky(self, idx + 1, slot, off, &mut sky_tail);
                }
                if gx > 0 {
                    let slot = dz3 + self.gx_to_dx[gx - 1] as usize;
                    let off = y_shift | lz4 | self.gx_to_lx[gx - 1] as usize;
                    try_sky(self, idx - 1, slot, off, &mut sky_tail);
                }
                if y + 1 <= scan_top {
                    let slot = dz3 + self.gx_to_dx[gx] as usize;
                    let off = ((y + 1) << 8) | lz4 | self.gx_to_lx[gx] as usize;
                    try_sky(self, idx + LIGHT_GRID_SLICE, slot, off, &mut sky_tail);
                }
                if y > 0 {
                    let slot = dz3 + self.gx_to_dx[gx] as usize;
                    let off = ((y - 1) << 8) | lz4 | self.gx_to_lx[gx] as usize;
                    try_sky(self, idx - LIGHT_GRID_SLICE, slot, off, &mut sky_tail);
                }
                if gz + 1 < LIGHT_GRID_W {
                    let slot = self.gz_to_dz3[gz + 1] as usize + self.gx_to_dx[gx] as usize;
                    let off = y_shift | self.gz_to_lz4[gz + 1] | self.gx_to_lx[gx] as usize;
                    try_sky(self, idx + LIGHT_GRID_W, slot, off, &mut sky_tail);
                }
                if gz > 0 {
                    let slot = self.gz_to_dz3[gz - 1] as usize + self.gx_to_dx[gx] as usize;
                    let off = y_shift | self.gz_to_lz4[gz - 1] | self.gx_to_lx[gx] as usize;
                    try_sky(self, idx - LIGHT_GRID_W, slot, off, &mut sky_tail);
                }
            }
        } else if active_clear_end < LIGHT_GRID_TOTAL {
            self.sky_levels[active_clear_end..LIGHT_GRID_TOTAL].fill(5);
        }
    }

    fn fill_padded_halo(&mut self, present_mask: u32, halo_max_y: i32) {
        let clamped_max_y = halo_max_y.clamp(0, (CHUNK_HEIGHT - 1) as i32) as usize;
        let active_end = (clamped_max_y + 2) * PADDED_SLICE;
        let clear_end = active_end.max(self.last_padded_dirty_end);
        self.pad_blocks[PADDED_SLICE..clear_end].fill(0);
        self.pad_opaque[PADDED_SLICE..clear_end].fill(0);
        self.last_padded_dirty_end = active_end;

        let has = |slot: usize| (present_mask & (1u32 << slot)) != 0;

        for y in 0..=clamped_max_y {
            let y_off = y << 8;
            let p_y = (y + 1) * PADDED_SLICE;

            if has(4) {
                let base = 4 * CHUNK_BYTE_LEN;
                for lz in 0..CHUNK_SIZE {
                    let z_off = y_off | (lz << 4);
                    let p_row = p_y + (lz + 1) * PADDED_W + 1;
                    for lx in 0..CHUNK_SIZE {
                        let id = self.neighbors_buf[base + (z_off | lx)];
                        if id != 0 {
                            self.pad_blocks[p_row + lx] = id;
                            self.pad_opaque[p_row + lx] = self.is_opaque(id);
                        }
                    }
                }
            }

            if has(1) {
                let base = CHUNK_BYTE_LEN;
                let z_off = y_off | (15 << 4);
                let p_row = p_y + 1;
                for lx in 0..CHUNK_SIZE {
                    let id = self.neighbors_buf[base + (z_off | lx)];
                    if id != 0 {
                        self.pad_blocks[p_row + lx] = id;
                        self.pad_opaque[p_row + lx] = self.is_opaque(id);
                    }
                }
            }

            if has(7) {
                let base = 7 * CHUNK_BYTE_LEN;
                let p_row = p_y + 17 * PADDED_W + 1;
                for lx in 0..CHUNK_SIZE {
                    let id = self.neighbors_buf[base + (y_off | lx)];
                    if id != 0 {
                        self.pad_blocks[p_row + lx] = id;
                        self.pad_opaque[p_row + lx] = self.is_opaque(id);
                    }
                }
            }

            if has(3) {
                let base = 3 * CHUNK_BYTE_LEN;
                for lz in 0..CHUNK_SIZE {
                    let id = self.neighbors_buf[base + (y_off | (lz << 4) | 15)];
                    if id != 0 {
                        let p_idx = p_y + (lz + 1) * PADDED_W;
                        self.pad_blocks[p_idx] = id;
                        self.pad_opaque[p_idx] = self.is_opaque(id);
                    }
                }
            }

            if has(5) {
                let base = 5 * CHUNK_BYTE_LEN;
                for lz in 0..CHUNK_SIZE {
                    let id = self.neighbors_buf[base + (y_off | (lz << 4))];
                    if id != 0 {
                        let p_idx = p_y + (lz + 1) * PADDED_W + 17;
                        self.pad_blocks[p_idx] = id;
                        self.pad_opaque[p_idx] = self.is_opaque(id);
                    }
                }
            }

            if has(0) {
                let id = self.neighbor_block(present_mask, 0, y_off | (15 << 4) | 15);
                if id != 0 {
                    self.pad_blocks[p_y] = id;
                    self.pad_opaque[p_y] = self.is_opaque(id);
                }
            }
            if has(2) {
                let id = self.neighbor_block(present_mask, 2, y_off | (15 << 4));
                if id != 0 {
                    self.pad_blocks[p_y + 17] = id;
                    self.pad_opaque[p_y + 17] = self.is_opaque(id);
                }
            }
            if has(6) {
                let id = self.neighbor_block(present_mask, 6, y_off | 15);
                if id != 0 {
                    self.pad_blocks[p_y + 17 * PADDED_W] = id;
                    self.pad_opaque[p_y + 17 * PADDED_W] = self.is_opaque(id);
                }
            }
            if has(8) {
                let id = self.neighbor_block(present_mask, 8, y_off);
                if id != 0 {
                    self.pad_blocks[p_y + 17 * PADDED_W + 17] = id;
                    self.pad_opaque[p_y + 17 * PADDED_W + 17] = self.is_opaque(id);
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build_chunk(
        &mut self,
        cx: i32,
        cz: i32,
        present_mask: u32,
        is_nether: bool,
        max_non_air_y: i32,
        halo_max_y: i32,
        halo_min_em_y: i32,
        halo_max_em_y: i32,
        slice_lo: u32,
        slice_hi: u32,
        skip_water_for_fluid_extra: bool,
    ) -> u32 {
        self.opaque.reset();
        self.cutout.reset();
        self.water.reset();
        self.special_coords.clear();

        if (present_mask & (1u32 << 4)) == 0 {
            return 0;
        }

        // 1. 3D RGB Block-Light BFS + Skylight Columns & Lateral Spill in Rust
        self.compute_chunk_lighting(present_mask, is_nether, halo_max_y, halo_min_em_y, halo_max_em_y);

        // 2. Pack 18x66x18 flat padded block & opacity halo in Rust
        self.fill_padded_halo(present_mask, halo_max_y);

        let start_x = cx * CHUNK_SIZE as i32;
        let start_z = cz * CHUNK_SIZE as i32;
        let max_y = max_non_air_y.clamp(0, (CHUNK_HEIGHT - 1) as i32) as usize;

        // 3. Pass 1: Non-opaque cubes (leaves, glass, ice, lava, water) + cross flora
        let (has_flat_water, flat_water_min_y, flat_water_max_y) = self.run_non_opaque_pass(
            start_x,
            start_z,
            is_nether,
            max_y,
            slice_lo,
            slice_hi,
            skip_water_for_fluid_extra,
        );

        // 4. Pass 2: Full-opaque 2D-slice Greedy Meshing + Smooth AO + Smooth RGB Lighting
        self.run_opaque_greedy_pass(start_x, start_z, is_nether, max_y, slice_lo, slice_hi);

        // 5. Pass 2B: Capped 4x4 Greedy Flat Water surfaces
        if has_flat_water && !skip_water_for_fluid_extra {
            self.run_flat_water_greedy_pass(
                start_x,
                start_z,
                is_nether,
                flat_water_min_y,
                flat_water_max_y,
                slice_lo,
                slice_hi,
            );
        }

        // 6. Finalize analytical bounds
        self.opaque.finalize_bounds();
        self.cutout.finalize_bounds();
        self.water.finalize_bounds();

        let verts = self.opaque.vertex_count + self.cutout.vertex_count + self.water.vertex_count;
        let inds = (self.opaque.indices.len() + self.cutout.indices.len() + self.water.indices.len()) as u32;
        self.chunks_meshed = self.chunks_meshed.wrapping_add(1);
        self.vertices_built = self.vertices_built.wrapping_add(verts);
        self.indices_built = self.indices_built.wrapping_add(inds);

        verts
    }

    #[allow(clippy::too_many_arguments)]
    fn run_non_opaque_pass(
        &mut self,
        start_x: i32,
        start_z: i32,
        is_nether: bool,
        max_y: usize,
        slice_lo: u32,
        slice_hi: u32,
        skip_water_for_fluid_extra: bool,
    ) -> (bool, usize, usize) {
        let center_base = 4 * CHUNK_BYTE_LEN;
        let top_sky_value: u8 = if is_nether { 5 } else { 15 };

        let mut has_flat_water = false;
        let mut flat_water_min_y = CHUNK_HEIGHT;
        let mut flat_water_max_y = 0usize;

        for y in 0..=max_y {
            let slice_bit = if y < 32 {
                slice_lo & (1u32 << y)
            } else {
                slice_hi & (1u32 << (y - 32))
            };
            if slice_bit == 0 {
                continue;
            }

            let y_offset = y << 8;
            let p_y = (y + 1) * PADDED_SLICE;
            let l_y = y * LIGHT_GRID_SLICE;

            for lz in 0..CHUNK_SIZE {
                let wz = start_z + lz as i32;
                let z_offset = y_offset | (lz << 4);
                let p_row = p_y + (lz + 1) * PADDED_W + 1;
                let l_row = l_y + (lz + LIGHT_HALO) * LIGHT_GRID_W + LIGHT_HALO;

                for lx in 0..CHUNK_SIZE {
                    let id = self.neighbors_buf[center_base + (z_offset | lx)];
                    if id == 0 {
                        continue;
                    }
                    let meta = self.block_meta[id as usize];
                    if (meta.flags & MFLAG_FULL_OPAQUE_CUBE) != 0 {
                        continue;
                    }
                    if (meta.flags & MFLAG_HAS_FACES) == 0 {
                        continue;
                    }

                    let wx = start_x + lx as i32;
                    let l_idx = l_row + lx;
                    let center_light = if self.has_block_light {
                        self.block_levels[l_idx]
                    } else {
                        0
                    };
                    let center_sky = self.sky_levels[l_idx];

                    // Cross-billboard flora (TallGrass, flowers, saplings) emitted directly in Rust!
                    if (meta.flags & MFLAG_CROSS) != 0 {
                        let is_tall_grass = (meta.flags & MFLAG_TALL_GRASS) != 0;
                        let side_tile = meta.face_tiles[2];
                        self.emit_cross_billboard(
                            wx,
                            y as i32,
                            wz,
                            side_tile,
                            is_tall_grass,
                            center_light,
                            center_sky,
                            is_nether,
                        );
                        continue;
                    }

                    // Rare non-cube interactive blocks (torches, fences, slabs, stairs, pistons, rails...)
                    if (meta.flags & MFLAG_SPECIAL_SHAPE) != 0 {
                        self.special_coords
                            .push(((y << 8) | (lz << 4) | lx) as u16);
                        continue;
                    }

                    let is_water = (meta.flags & MFLAG_WATER) != 0;
                    let is_lava = (meta.flags & MFLAG_LAVA) != 0;
                    let is_liquid = (meta.flags & MFLAG_LIQUID) != 0;
                    if is_liquid && skip_water_for_fluid_extra {
                        self.special_coords
                            .push(((y << 8) | (lz << 4) | lx) as u16);
                        continue;
                    }

                    let is_glass = (meta.flags & MFLAG_GLASS) != 0;
                    let is_ice = (meta.flags & MFLAG_ICE) != 0;
                    let is_leaves = (meta.flags & MFLAG_LEAVES) != 0;
                    let is_emissive = meta.emission > 0;
                    let target_layer: u8 = if is_water {
                        2
                    } else if is_lava {
                        0
                    } else {
                        1
                    };
                    let use_tile_rect = is_lava;
                    let use_sway = !is_water && !is_lava;
                    let p_center = p_row + lx;
                    let above_same_liquid = is_liquid && self.pad_blocks[p_center + PADDED_SLICE] == id;
                    let liquid_top_y: f32 = if is_liquid {
                        if above_same_liquid { 1.0 } else { 0.88 }
                    } else {
                        1.0
                    };

                    for fi in 0..6usize {
                        let face = FACES[fi];
                        let nlx = lx as i32 + face.dir[0];
                        let nly = y as i32 + face.dir[1];
                        let nlz = lz as i32 + face.dir[2];
                        let p_n = (p_center as isize
                            + face.dir[0] as isize
                            + (face.dir[2] as isize) * (PADDED_W as isize)
                            + (face.dir[1] as isize) * (PADDED_SLICE as isize))
                            as usize;
                        let neighbor = self.pad_blocks[p_n];

                        if is_liquid {
                            if self.pad_opaque[p_n] == 1 {
                                continue;
                            }
                            if neighbor == id {
                                if fi == 0 || fi == 1 {
                                    continue;
                                }
                                let n_above_same = self.pad_blocks[p_n + PADDED_SLICE] == id;
                                let n_top_y = if n_above_same { 1.0 } else { 0.88 };
                                if liquid_top_y <= n_top_y + 0.02 {
                                    continue;
                                }
                            }
                            if is_water && fi == 0 && !above_same_liquid {
                                has_flat_water = true;
                                if y < flat_water_min_y {
                                    flat_water_min_y = y;
                                }
                                if y > flat_water_max_y {
                                    flat_water_max_y = y;
                                }
                                continue;
                            }
                        } else {
                            if is_glass && neighbor == id {
                                continue;
                            }
                            if is_ice && neighbor == id {
                                continue;
                            }
                            if self.pad_opaque[p_n] == 1 {
                                continue;
                            }
                        }

                        let tile = meta.face_tiles[fi];
                        let (face_light, face_sky) = if is_emissive {
                            (15u8, 15u8)
                        } else if nly < 0 {
                            (0u8, 0u8)
                        } else if (nly as usize) < CHUNK_HEIGHT {
                            let nl_idx = (nly as usize) * LIGHT_GRID_SLICE
                                + ((nlz + LIGHT_HALO as i32) as usize) * LIGHT_GRID_W
                                + ((nlx + LIGHT_HALO as i32) as usize);
                            (
                                if self.has_block_light {
                                    self.block_levels[nl_idx]
                                } else {
                                    0
                                },
                                self.sky_levels[nl_idx],
                            )
                        } else {
                            (0u8, top_sky_value)
                        };

                        let foliage_tint = is_leaves || ((meta.flags & MFLAG_GRASS) != 0 && fi == 0);
                        let leaf_sway = if use_sway && is_leaves { 0.24 } else { 0.0 };

                        self.emit_single_face(
                            target_layer,
                            use_tile_rect,
                            fi,
                            tile,
                            wx,
                            y as i32,
                            wz,
                            nlx,
                            nly,
                            nlz,
                            is_liquid,
                            is_emissive,
                            foliage_tint,
                            leaf_sway,
                            liquid_top_y,
                            face_light,
                            face_sky,
                            is_nether,
                            top_sky_value,
                        );
                    }
                }
            }
        }

        (has_flat_water, flat_water_min_y, flat_water_max_y)
    }

    #[allow(clippy::too_many_arguments)]
    fn emit_cross_billboard(
        &mut self,
        wx: i32,
        y: i32,
        wz: i32,
        tile: u8,
        is_grass: bool,
        block_light: u8,
        sky_light: u8,
        is_nether: bool,
    ) {
        let uv = self.tile_uvs[tile as usize];
        let inset = 0.14f32;
        let x_a = wx as f32 + inset;
        let x_b = wx as f32 + 1.0 - inset;
        let z_a = wz as f32 + inset;
        let z_b = wz as f32 + 1.0 - inset;
        let y_f = y as f32;
        let y_top = y_f + 0.92;

        let mut rgb = compute_voxel_vertex_tint(
            1.0,
            1.0,
            true,
            false,
            wx,
            wz,
            is_grass,
            false,
            sky_light as f32,
            is_nether,
        );
        if block_light > 0 {
            apply_block_light_tint(&mut rgb, block_light as f32);
        }
        let tr = rgb[0];
        let tg = rgb[1];
        let tb = rgb[2];
        let br = tr * 0.74;
        let bg = tg * 0.74;
        let bb = tb * 0.74;

        // Diagonal 1 (front + back)
        emit_double_sided_quad(
            &mut self.cutout,
            x_a, y_f, z_a,
            x_b, y_f, z_b,
            x_b, y_top, z_b,
            x_a, y_top, z_a,
            0.0, 1.0, 0.0,
            uv.u0, uv.v0, uv.u1, uv.v1,
            br, bg, bb,
            tr, tg, tb,
            0.82,
        );
        // Diagonal 2 (front + back)
        emit_double_sided_quad(
            &mut self.cutout,
            x_b, y_f, z_a,
            x_a, y_f, z_b,
            x_a, y_top, z_b,
            x_b, y_top, z_a,
            0.0, 1.0, 0.0,
            uv.u0, uv.v0, uv.u1, uv.v1,
            br, bg, bb,
            tr, tg, tb,
            0.82,
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn emit_single_face(
        &mut self,
        target_layer: u8,
        use_tile_rect: bool,
        fi: usize,
        tile: u8,
        wx: i32,
        y: i32,
        wz: i32,
        nlx: i32,
        nly: i32,
        nlz: i32,
        is_liquid: bool,
        is_emissive: bool,
        foliage_tint: bool,
        leaf_sway: f32,
        liquid_top_y: f32,
        face_light: u8,
        face_sky: u8,
        is_nether: bool,
        top_sky_value: u8,
    ) {
        let face = FACES[fi];
        let uv = self.tile_uvs[tile as usize];
        let is_top = fi == 0;
        let is_bottom = fi == 1;
        let dir_x = face.dir[0] as f32;
        let dir_y = face.dir[1] as f32;
        let dir_z = face.dir[2] as f32;

        let n_in_y = nly >= 0 && (nly as usize) < CHUNK_HEIGHT;
        let nl_idx = if n_in_y {
            Some(
                (nly as usize) * LIGHT_GRID_SLICE
                    + ((nlz + LIGHT_HALO as i32) as usize) * LIGHT_GRID_W
                    + ((nlx + LIGHT_HALO as i32) as usize),
            )
        } else {
            None
        };
        let face_r = if is_emissive {
            15.0
        } else if self.has_block_light {
            nl_idx.map_or(0.0, |i| self.light_r[i] as f32)
        } else {
            0.0
        };
        let face_g = if is_emissive {
            15.0
        } else if self.has_block_light {
            nl_idx.map_or(0.0, |i| self.light_g[i] as f32)
        } else {
            0.0
        };
        let face_b = if is_emissive {
            15.0
        } else if self.has_block_light {
            nl_idx.map_or(0.0, |i| self.light_b[i] as f32)
        } else {
            0.0
        };

        let mut verts = [[0.0f32; 8]; 4]; // px, py, pz, uv_u, uv_v, r, g, b
        let mut aos = [0.0f32; 4];

        for ci in 0..4usize {
            let c = face.corners[ci];
            let py = if is_liquid && c[1] > 0.5 {
                y as f32 + liquid_top_y
            } else {
                y as f32 + c[1]
            };
            let uo = face.uv_order[ci];
            let uv_u = if use_tile_rect {
                uo[0] as f32
            } else if uo[0] == 0 {
                uv.u0
            } else {
                uv.u1
            };
            let uv_v = if use_tile_rect {
                uo[1] as f32
            } else if uo[1] == 0 {
                uv.v0
            } else {
                uv.v1
            };

            let mut ao = 1.0f32;
            let mut corner_sky = face_sky as f32;
            let mut corner_light = face_light as f32;
            let mut corner_r = face_r;
            let mut corner_g = face_g;
            let mut corner_b = face_b;

            if !is_liquid && !is_emissive {
                let sign = CORNER_UV_SIGNS[ci];
                let su = sign[0];
                let sv = sign[1];
                let s1x = nlx + face.u_axis[0] * su;
                let s1y = nly + face.u_axis[1] * su;
                let s1z = nlz + face.u_axis[2] * su;
                let s2x = nlx + face.v_axis[0] * sv;
                let s2y = nly + face.v_axis[1] * sv;
                let s2z = nlz + face.v_axis[2] * sv;
                let crx = nlx + face.u_axis[0] * su + face.v_axis[0] * sv;
                let cry = nly + face.u_axis[1] * su + face.v_axis[1] * sv;
                let crz = nlz + face.u_axis[2] * su + face.v_axis[2] * sv;

                let s1 = self.pad_opaque[((s1y + 1) as usize) * PADDED_SLICE
                    + ((s1z + 1) as usize) * PADDED_W
                    + ((s1x + 1) as usize)];
                let s2 = self.pad_opaque[((s2y + 1) as usize) * PADDED_SLICE
                    + ((s2z + 1) as usize) * PADDED_W
                    + ((s2x + 1) as usize)];
                let cr = self.pad_opaque[((cry + 1) as usize) * PADDED_SLICE
                    + ((crz + 1) as usize) * PADDED_W
                    + ((crx + 1) as usize)];
                let ao_idx = if s1 != 0 && s2 != 0 {
                    0usize
                } else {
                    (3 - s1 - s2 - cr) as usize
                };
                ao = AO_CURVE[ao_idx];

                let l_idx1 = if s1 == 0 && s1y >= 0 && (s1y as usize) < CHUNK_HEIGHT {
                    Some(
                        (s1y as usize) * LIGHT_GRID_SLICE
                            + ((s1z + LIGHT_HALO as i32) as usize) * LIGHT_GRID_W
                            + ((s1x + LIGHT_HALO as i32) as usize),
                    )
                } else {
                    None
                };
                let l_idx2 = if s2 == 0 && s2y >= 0 && (s2y as usize) < CHUNK_HEIGHT {
                    Some(
                        (s2y as usize) * LIGHT_GRID_SLICE
                            + ((s2z + LIGHT_HALO as i32) as usize) * LIGHT_GRID_W
                            + ((s2x + LIGHT_HALO as i32) as usize),
                    )
                } else {
                    None
                };
                let l_idx_c = if cr == 0 && cry >= 0 && (cry as usize) < CHUNK_HEIGHT {
                    Some(
                        (cry as usize) * LIGHT_GRID_SLICE
                            + ((crz + LIGHT_HALO as i32) as usize) * LIGHT_GRID_W
                            + ((crx + LIGHT_HALO as i32) as usize),
                    )
                } else {
                    None
                };

                let sk1 = if s1 == 0 {
                    l_idx1.map_or(if s1y >= CHUNK_HEIGHT as i32 { top_sky_value as f32 } else { 0.0 }, |i| {
                        self.sky_levels[i] as f32
                    })
                } else {
                    0.0
                };
                let sk2 = if s2 == 0 {
                    l_idx2.map_or(if s2y >= CHUNK_HEIGHT as i32 { top_sky_value as f32 } else { 0.0 }, |i| {
                        self.sky_levels[i] as f32
                    })
                } else {
                    0.0
                };
                let sk_c = if cr == 0 {
                    l_idx_c.map_or(if cry >= CHUNK_HEIGHT as i32 { top_sky_value as f32 } else { 0.0 }, |i| {
                        self.sky_levels[i] as f32
                    })
                } else {
                    0.0
                };
                corner_sky = compute_smooth_corner_light(face_sky as f32, sk1, sk2, sk_c, s1, s2, cr);

                if self.has_block_light {
                    let l1 = l_idx1.map_or(0.0, |i| self.block_levels[i] as f32);
                    let l2 = l_idx2.map_or(0.0, |i| self.block_levels[i] as f32);
                    let lc = l_idx_c.map_or(0.0, |i| self.block_levels[i] as f32);
                    corner_light =
                        compute_smooth_corner_light(face_light as f32, l1, l2, lc, s1, s2, cr);
                    if face_light > 0 || l1 > 0.0 || l2 > 0.0 || lc > 0.0 {
                        corner_r = compute_smooth_corner_light(
                            face_r,
                            l_idx1.map_or(0.0, |i| self.light_r[i] as f32),
                            l_idx2.map_or(0.0, |i| self.light_r[i] as f32),
                            l_idx_c.map_or(0.0, |i| self.light_r[i] as f32),
                            s1,
                            s2,
                            cr,
                        );
                        corner_g = compute_smooth_corner_light(
                            face_g,
                            l_idx1.map_or(0.0, |i| self.light_g[i] as f32),
                            l_idx2.map_or(0.0, |i| self.light_g[i] as f32),
                            l_idx_c.map_or(0.0, |i| self.light_g[i] as f32),
                            s1,
                            s2,
                            cr,
                        );
                        corner_b = compute_smooth_corner_light(
                            face_b,
                            l_idx1.map_or(0.0, |i| self.light_b[i] as f32),
                            l_idx2.map_or(0.0, |i| self.light_b[i] as f32),
                            l_idx_c.map_or(0.0, |i| self.light_b[i] as f32),
                            s1,
                            s2,
                            cr,
                        );
                    }
                }
            }

            let max_corner = corner_sky.max(corner_light);
            aos[ci] = ao * (0.52 + 0.48 * (max_corner * (1.0 / 15.0)));

            let mut rgb = compute_voxel_vertex_tint(
                face.shade,
                ao,
                is_top,
                is_bottom,
                wx,
                wz,
                foliage_tint,
                is_emissive,
                corner_sky,
                is_nether,
            );
            if !is_emissive && corner_light > 0.01 {
                apply_colored_block_light_tint(&mut rgb, corner_r, corner_g, corner_b);
            }

            verts[ci] = [
                wx as f32 + c[0],
                py,
                wz as f32 + c[2],
                uv_u,
                uv_v,
                rgb[0],
                rgb[1],
                rgb[2],
            ];
        }

        let target = match target_layer {
            0 => &mut self.opaque,
            1 => &mut self.cutout,
            _ => &mut self.water,
        };
        let base_vertex = target.vertex_count;
        for v in verts {
            target.push_vertex(
                v[0],
                v[1],
                v[2],
                dir_x,
                dir_y,
                dir_z,
                v[3],
                v[4],
                uv.u0,
                uv.v0,
                uv.u_span,
                uv.v_span,
                v[5],
                v[6],
                v[7],
                leaf_sway,
            );
        }
        target.push_quad_indices(base_vertex, aos[0] + aos[2] < aos[1] + aos[3]);
    }

    #[allow(clippy::too_many_arguments)]
    fn run_opaque_greedy_pass(
        &mut self,
        start_x: i32,
        start_z: i32,
        is_nether: bool,
        max_y: usize,
        slice_lo: u32,
        slice_hi: u32,
    ) {
        let center_base = 4 * CHUNK_BYTE_LEN;
        let top_sky_value: u8 = if is_nether { 5 } else { 15 };
        let slice_count_h = max_y + 1;

        for fi in 0..6usize {
            let face = FACES[fi];
            let is_y_face = fi == 0 || fi == 1;
            let is_x_face = fi == 2 || fi == 3;
            let is_top = fi == 0;
            let is_bottom = fi == 1;
            let check_sky_grad = !is_bottom;
            let dir_x = face.dir[0];
            let dir_y = face.dir[1];
            let dir_z = face.dir[2];
            let dir_xf = dir_x as f32;
            let dir_yf = dir_y as f32;
            let dir_zf = dir_z as f32;
            let face_shade = face.shade;

            let p_dir = dir_x as isize
                + (dir_z as isize) * (PADDED_W as isize)
                + (dir_y as isize) * (PADDED_SLICE as isize);
            let p_u = face.u_axis[0] as isize
                + (face.u_axis[2] as isize) * (PADDED_W as isize)
                + (face.u_axis[1] as isize) * (PADDED_SLICE as isize);
            let p_v = face.v_axis[0] as isize
                + (face.v_axis[2] as isize) * (PADDED_W as isize)
                + (face.v_axis[1] as isize) * (PADDED_SLICE as isize);
            let p_neg_u = -p_u;
            let p_neg_v = -p_v;
            let p_d0 = p_neg_u + p_neg_v;
            let p_d1 = p_u + p_neg_v;
            let p_d2 = p_u + p_v;
            let p_d3 = p_neg_u + p_v;

            let l_u = face.u_axis[0] as isize
                + (face.u_axis[2] as isize) * (LIGHT_GRID_W as isize)
                + (face.u_axis[1] as isize) * (LIGHT_GRID_SLICE as isize);
            let l_v = face.v_axis[0] as isize
                + (face.v_axis[2] as isize) * (LIGHT_GRID_W as isize)
                + (face.v_axis[1] as isize) * (LIGHT_GRID_SLICE as isize);
            let l_neg_u = -l_u;
            let l_neg_v = -l_v;
            let l_d0 = l_neg_u + l_neg_v;
            let l_d1 = l_u + l_neg_v;
            let l_d2 = l_u + l_v;
            let l_d3 = l_neg_u + l_v;

            let d_limit = if is_y_face { slice_count_h } else { CHUNK_SIZE };
            let u_limit = CHUNK_SIZE;
            let v_limit = if is_y_face { CHUNK_SIZE } else { slice_count_h };

            let c_step: usize = if is_x_face { 16 } else { 1 };
            let p_step: isize = if is_x_face { PADDED_W as isize } else { 1 };
            let l_step: isize = if is_x_face { LIGHT_GRID_W as isize } else { 1 };

            for d in 0..d_limit {
                if is_y_face {
                    let y_bit = if d < 32 {
                        slice_lo & (1u32 << d)
                    } else {
                        slice_hi & (1u32 << (d - 32))
                    };
                    if y_bit == 0 {
                        continue;
                    }
                }

                let mut any_face_in_slice = false;

                for v in 0..v_limit {
                    if !is_y_face {
                        let y_bit = if v < 32 {
                            slice_lo & (1u32 << v)
                        } else {
                            slice_hi & (1u32 << (v - 32))
                        };
                        if y_bit == 0 {
                            continue;
                        }
                    }

                    let row_off = v * u_limit;
                    let y = if is_y_face { d } else { v };
                    let nly = y as i32 + dir_y;
                    let y_in_light_bounds = nly >= 0 && (nly as usize) < CHUNK_HEIGHT;
                    let out_of_bounds_sky: u8 = if nly >= CHUNK_HEIGHT as i32 {
                        top_sky_value
                    } else {
                        0
                    };
                    let has_v_below = if is_y_face { y_in_light_bounds } else { y > 0 };
                    let has_v_above = if is_y_face {
                        y_in_light_bounds
                    } else {
                        y + 1 < CHUNK_HEIGHT
                    };
                    let y_off = y << 8;
                    let p_y = ((y + 1) * PADDED_SLICE) as isize;
                    let l_ny = if y_in_light_bounds {
                        ((nly as usize) * LIGHT_GRID_SLICE) as isize
                    } else {
                        0
                    };

                    let (mut c_idx, mut p_n, mut l_n): (usize, isize, isize) = if is_y_face {
                        (
                            y_off | (v << 4),
                            p_y + ((v + 1) * PADDED_W + 1) as isize + p_dir,
                            if y_in_light_bounds {
                                l_ny + ((v as i32 + dir_z + LIGHT_HALO as i32) as isize)
                                    * (LIGHT_GRID_W as isize)
                                    + (dir_x + LIGHT_HALO as i32) as isize
                            } else {
                                -1
                            },
                        )
                    } else if is_x_face {
                        (
                            y_off | d,
                            p_y + (PADDED_W + d + 1) as isize + p_dir,
                            if y_in_light_bounds {
                                l_ny + ((dir_z + LIGHT_HALO as i32) as isize)
                                    * (LIGHT_GRID_W as isize)
                                    + (d as i32 + dir_x + LIGHT_HALO as i32) as isize
                            } else {
                                -1
                            },
                        )
                    } else {
                        (
                            y_off | (d << 4),
                            p_y + ((d + 1) * PADDED_W + 1) as isize + p_dir,
                            if y_in_light_bounds {
                                l_ny + ((d as i32 + dir_z + LIGHT_HALO as i32) as isize)
                                    * (LIGHT_GRID_W as isize)
                                    + (dir_x + LIGHT_HALO as i32) as isize
                            } else {
                                -1
                            },
                        )
                    };

                    for u in 0..u_limit {
                        let id = self.neighbors_buf[center_base + c_idx];
                        let meta = self.block_meta[id as usize];

                        if (meta.flags & MFLAG_FULL_OPAQUE_CUBE) != 0
                            && self.pad_opaque[p_n as usize] == 0
                        {
                            let tile = meta.face_tiles[fi];
                            let is_emissive = meta.emission > 0;

                            if is_emissive {
                                let cell = row_off + u;
                                self.greedy_mask[cell] =
                                    ((tile as i32) << 12) | (15 << 8) | (15 << 4) | (3 << 2) | 2 | 1;
                                self.greedy_tile[cell] = tile as u16;
                                self.greedy_light[cell] = 15;
                                self.greedy_sky[cell] = 15;
                                self.greedy_ao[cell] = 3;
                                self.greedy_emissive[cell] = 1;
                                self.greedy_foliage[cell] = 0;
                                any_face_in_slice = true;
                            } else {
                                let foliage_tint = is_top && (meta.flags & MFLAG_GRASS) != 0;

                                let s_u0 = self.pad_opaque[(p_n + p_neg_u) as usize];
                                let s_u1 = self.pad_opaque[(p_n + p_u) as usize];
                                let s_v0 = self.pad_opaque[(p_n + p_neg_v) as usize];
                                let s_v1 = self.pad_opaque[(p_n + p_v) as usize];
                                let d0 = self.pad_opaque[(p_n + p_d0) as usize];
                                let d1 = self.pad_opaque[(p_n + p_d1) as usize];
                                let d2 = self.pad_opaque[(p_n + p_d2) as usize];
                                let d3 = self.pad_opaque[(p_n + p_d3) as usize];

                                let ao0 = if (s_u0 & s_v0) != 0 { 0 } else { 3 - s_u0 - s_v0 - d0 };
                                let ao1 = if (s_u1 & s_v0) != 0 { 0 } else { 3 - s_u1 - s_v0 - d1 };
                                let ao2 = if (s_u1 & s_v1) != 0 { 0 } else { 3 - s_u1 - s_v1 - d2 };
                                let ao3 = if (s_u0 & s_v1) != 0 { 0 } else { 3 - s_u0 - s_v1 - d3 };

                                let face_sky = if y_in_light_bounds {
                                    self.sky_levels[l_n as usize]
                                } else {
                                    out_of_bounds_sky
                                };
                                let face_light = if self.has_block_light && y_in_light_bounds {
                                    self.block_levels[l_n as usize]
                                } else {
                                    0
                                };

                                let (mut sky_u0, mut sky_u1, mut sky_v0, mut sky_v1) = (0u8, 0u8, 0u8, 0u8);
                                let (mut sky_d0, mut sky_d1, mut sky_d2, mut sky_d3) = (0u8, 0u8, 0u8, 0u8);
                                if y_in_light_bounds {
                                    if s_u0 == 0 {
                                        sky_u0 = self.sky_levels[(l_n + l_neg_u) as usize];
                                    }
                                    if s_u1 == 0 {
                                        sky_u1 = self.sky_levels[(l_n + l_u) as usize];
                                    }
                                    if has_v_below {
                                        if s_v0 == 0 {
                                            sky_v0 = self.sky_levels[(l_n + l_neg_v) as usize];
                                        }
                                        if d0 == 0 {
                                            sky_d0 = self.sky_levels[(l_n + l_d0) as usize];
                                        }
                                        if d1 == 0 {
                                            sky_d1 = self.sky_levels[(l_n + l_d1) as usize];
                                        }
                                    }
                                    if has_v_above {
                                        if s_v1 == 0 {
                                            sky_v1 = self.sky_levels[(l_n + l_v) as usize];
                                        }
                                        if d2 == 0 {
                                            sky_d2 = self.sky_levels[(l_n + l_d2) as usize];
                                        }
                                        if d3 == 0 {
                                            sky_d3 = self.sky_levels[(l_n + l_d3) as usize];
                                        }
                                    } else if !is_y_face {
                                        if s_v1 == 0 {
                                            sky_v1 = top_sky_value;
                                        }
                                        if d2 == 0 {
                                            sky_d2 = top_sky_value;
                                        }
                                        if d3 == 0 {
                                            sky_d3 = top_sky_value;
                                        }
                                    }
                                } else if out_of_bounds_sky > 0 {
                                    if s_u0 == 0 { sky_u0 = out_of_bounds_sky; }
                                    if s_u1 == 0 { sky_u1 = out_of_bounds_sky; }
                                    if s_v0 == 0 { sky_v0 = out_of_bounds_sky; }
                                    if s_v1 == 0 { sky_v1 = out_of_bounds_sky; }
                                    if d0 == 0 { sky_d0 = out_of_bounds_sky; }
                                    if d1 == 0 { sky_d1 = out_of_bounds_sky; }
                                    if d2 == 0 { sky_d2 = out_of_bounds_sky; }
                                    if d3 == 0 { sky_d3 = out_of_bounds_sky; }
                                }

                                let (mut bl_u0, mut bl_u1, mut bl_v0, mut bl_v1) = (0u8, 0u8, 0u8, 0u8);
                                let (mut bl_d0, mut bl_d1, mut bl_d2, mut bl_d3) = (0u8, 0u8, 0u8, 0u8);
                                let mut any_bl = face_light > 0;
                                if self.has_block_light && y_in_light_bounds {
                                    if s_u0 == 0 {
                                        bl_u0 = self.block_levels[(l_n + l_neg_u) as usize];
                                        if bl_u0 > 0 { any_bl = true; }
                                    }
                                    if s_u1 == 0 {
                                        bl_u1 = self.block_levels[(l_n + l_u) as usize];
                                        if bl_u1 > 0 { any_bl = true; }
                                    }
                                    if has_v_below {
                                        if s_v0 == 0 {
                                            bl_v0 = self.block_levels[(l_n + l_neg_v) as usize];
                                            if bl_v0 > 0 { any_bl = true; }
                                        }
                                        if d0 == 0 {
                                            bl_d0 = self.block_levels[(l_n + l_d0) as usize];
                                            if bl_d0 > 0 { any_bl = true; }
                                        }
                                        if d1 == 0 {
                                            bl_d1 = self.block_levels[(l_n + l_d1) as usize];
                                            if bl_d1 > 0 { any_bl = true; }
                                        }
                                    }
                                    if has_v_above {
                                        if s_v1 == 0 {
                                            bl_v1 = self.block_levels[(l_n + l_v) as usize];
                                            if bl_v1 > 0 { any_bl = true; }
                                        }
                                        if d2 == 0 {
                                            bl_d2 = self.block_levels[(l_n + l_d2) as usize];
                                            if bl_d2 > 0 { any_bl = true; }
                                        }
                                        if d3 == 0 {
                                            bl_d3 = self.block_levels[(l_n + l_d3) as usize];
                                            if bl_d3 > 0 { any_bl = true; }
                                        }
                                    }
                                }

                                let mut is_uniform = !any_bl && ao0 == ao1 && ao0 == ao2 && ao0 == ao3;
                                if is_uniform
                                    && check_sky_grad
                                    && ((s_u0 == 0 && sky_u0 != face_sky)
                                        || (s_u1 == 0 && sky_u1 != face_sky)
                                        || (s_v0 == 0 && sky_v0 != face_sky)
                                        || (s_v1 == 0 && sky_v1 != face_sky)
                                        || (d0 == 0 && sky_d0 != face_sky)
                                        || (d1 == 0 && sky_d1 != face_sky)
                                        || (d2 == 0 && sky_d2 != face_sky)
                                        || (d3 == 0 && sky_d3 != face_sky))
                                {
                                    is_uniform = false;
                                }

                                let lx = if is_x_face { d } else { u };
                                let lz = if is_y_face {
                                    v
                                } else if is_x_face {
                                    u
                                } else {
                                    d
                                };

                                if is_uniform {
                                    let foliage_patch_bits: i32 = if foliage_tint {
                                        (1 << 20)
                                            | ((((lx >> 2) & 3) | (((lz >> 2) & 3) << 2)) << 21)
                                                as i32
                                    } else {
                                        0
                                    };
                                    let cell = row_off + u;
                                    self.greedy_mask[cell] = foliage_patch_bits
                                        | ((tile as i32) << 12)
                                        | ((face_sky as i32 & 0xf) << 4)
                                        | ((ao0 as i32 & 0x3) << 2)
                                        | 1;
                                    self.greedy_tile[cell] = tile as u16;
                                    self.greedy_light[cell] = 0;
                                    self.greedy_sky[cell] = face_sky;
                                    self.greedy_ao[cell] = ao0;
                                    self.greedy_emissive[cell] = 0;
                                    self.greedy_foliage[cell] = u8::from(foliage_tint);
                                    any_face_in_slice = true;
                                } else {
                                    // Non-uniform face: emit directly with smooth AO + smooth RGB lighting
                                    let wx = start_x + lx as i32;
                                    let wz = start_z + lz as i32;
                                    let uv = self.tile_uvs[tile as usize];

                                    let o0u = s_u0 == 0;
                                    let o0v = s_v0 == 0;
                                    let o0d = (o0u || o0v) && d0 == 0;
                                    let c0_inv =
                                        1.0 / (1 + u8::from(o0u) + u8::from(o0v) + u8::from(o0d)) as f32;
                                    let c_sky0 = (face_sky as f32
                                        + if o0u { sky_u0 as f32 } else { 0.0 }
                                        + if o0v { sky_v0 as f32 } else { 0.0 }
                                        + if o0d { sky_d0 as f32 } else { 0.0 })
                                        * c0_inv;

                                    let o1u = s_u1 == 0;
                                    let o1v = o0v;
                                    let o1d = (o1u || o1v) && d1 == 0;
                                    let c1_inv =
                                        1.0 / (1 + u8::from(o1u) + u8::from(o1v) + u8::from(o1d)) as f32;
                                    let c_sky1 = (face_sky as f32
                                        + if o1u { sky_u1 as f32 } else { 0.0 }
                                        + if o1v { sky_v0 as f32 } else { 0.0 }
                                        + if o1d { sky_d1 as f32 } else { 0.0 })
                                        * c1_inv;

                                    let o2u = o1u;
                                    let o2v = s_v1 == 0;
                                    let o2d = (o2u || o2v) && d2 == 0;
                                    let c2_inv =
                                        1.0 / (1 + u8::from(o2u) + u8::from(o2v) + u8::from(o2d)) as f32;
                                    let c_sky2 = (face_sky as f32
                                        + if o2u { sky_u1 as f32 } else { 0.0 }
                                        + if o2v { sky_v1 as f32 } else { 0.0 }
                                        + if o2d { sky_d2 as f32 } else { 0.0 })
                                        * c2_inv;

                                    let o3u = o0u;
                                    let o3v = o2v;
                                    let o3d = (o3u || o3v) && d3 == 0;
                                    let c3_inv =
                                        1.0 / (1 + u8::from(o3u) + u8::from(o3v) + u8::from(o3d)) as f32;
                                    let c_sky3 = (face_sky as f32
                                        + if o3u { sky_u0 as f32 } else { 0.0 }
                                        + if o3v { sky_v1 as f32 } else { 0.0 }
                                        + if o3d { sky_d3 as f32 } else { 0.0 })
                                        * c3_inv;

                                    let f_ao0 = AO_CURVE[ao0 as usize];
                                    let f_ao1 = AO_CURVE[ao1 as usize];
                                    let f_ao2 = AO_CURVE[ao2 as usize];
                                    let f_ao3 = AO_CURVE[ao3 as usize];

                                    let (mut c_bl0, mut c_bl1, mut c_bl2, mut c_bl3) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
                                    let (mut r0, mut g0, mut b0) = (0.0f32, 0.0f32, 0.0f32);
                                    let (mut r1, mut g1, mut b1) = (0.0f32, 0.0f32, 0.0f32);
                                    let (mut r2, mut g2, mut b2) = (0.0f32, 0.0f32, 0.0f32);
                                    let (mut r3, mut g3, mut b3) = (0.0f32, 0.0f32, 0.0f32);

                                    if any_bl && y_in_light_bounds {
                                        c_bl0 = (face_light as f32
                                            + if o0u { bl_u0 as f32 } else { 0.0 }
                                            + if o0v { bl_v0 as f32 } else { 0.0 }
                                            + if o0d { bl_d0 as f32 } else { 0.0 })
                                            * c0_inv;
                                        c_bl1 = (face_light as f32
                                            + if o1u { bl_u1 as f32 } else { 0.0 }
                                            + if o1v { bl_v0 as f32 } else { 0.0 }
                                            + if o1d { bl_d1 as f32 } else { 0.0 })
                                            * c1_inv;
                                        c_bl2 = (face_light as f32
                                            + if o2u { bl_u1 as f32 } else { 0.0 }
                                            + if o2v { bl_v1 as f32 } else { 0.0 }
                                            + if o2d { bl_d2 as f32 } else { 0.0 })
                                            * c2_inv;
                                        c_bl3 = (face_light as f32
                                            + if o3u { bl_u0 as f32 } else { 0.0 }
                                            + if o3v { bl_v1 as f32 } else { 0.0 }
                                            + if o3d { bl_d3 as f32 } else { 0.0 })
                                            * c3_inv;

                                        let f_r = self.light_r[l_n as usize] as f32;
                                        let f_g = self.light_g[l_n as usize] as f32;
                                        let f_b = self.light_b[l_n as usize] as f32;

                                        let (r_u0, g_u0, b_u0) = if o0u {
                                            let i = (l_n + l_neg_u) as usize;
                                            (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                        } else {
                                            (0.0, 0.0, 0.0)
                                        };
                                        let (r_u1, g_u1, b_u1) = if o1u {
                                            let i = (l_n + l_u) as usize;
                                            (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                        } else {
                                            (0.0, 0.0, 0.0)
                                        };
                                        let (r_v0, g_v0, b_v0) = if has_v_below && o0v {
                                            let i = (l_n + l_neg_v) as usize;
                                            (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                        } else {
                                            (0.0, 0.0, 0.0)
                                        };
                                        let (r_v1, g_v1, b_v1) = if has_v_above && o2v {
                                            let i = (l_n + l_v) as usize;
                                            (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                        } else {
                                            (0.0, 0.0, 0.0)
                                        };

                                        if c_bl0 > 0.01 {
                                            let (rd, gd, bd) = if has_v_below && o0d {
                                                let i = (l_n + l_d0) as usize;
                                                (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                            } else {
                                                (0.0, 0.0, 0.0)
                                            };
                                            r0 = (f_r + r_u0 + r_v0 + rd) * c0_inv;
                                            g0 = (f_g + g_u0 + g_v0 + gd) * c0_inv;
                                            b0 = (f_b + b_u0 + b_v0 + bd) * c0_inv;
                                        }
                                        if c_bl1 > 0.01 {
                                            let (rd, gd, bd) = if has_v_below && o1d {
                                                let i = (l_n + l_d1) as usize;
                                                (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                            } else {
                                                (0.0, 0.0, 0.0)
                                            };
                                            r1 = (f_r + r_u1 + r_v0 + rd) * c1_inv;
                                            g1 = (f_g + g_u1 + g_v0 + gd) * c1_inv;
                                            b1 = (f_b + b_u1 + b_v0 + bd) * c1_inv;
                                        }
                                        if c_bl2 > 0.01 {
                                            let (rd, gd, bd) = if has_v_above && o2d {
                                                let i = (l_n + l_d2) as usize;
                                                (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                            } else {
                                                (0.0, 0.0, 0.0)
                                            };
                                            r2 = (f_r + r_u1 + r_v1 + rd) * c2_inv;
                                            g2 = (f_g + g_u1 + g_v1 + gd) * c2_inv;
                                            b2 = (f_b + b_u1 + b_v1 + bd) * c2_inv;
                                        }
                                        if c_bl3 > 0.01 {
                                            let (rd, gd, bd) = if has_v_above && o3d {
                                                let i = (l_n + l_d3) as usize;
                                                (self.light_r[i] as f32, self.light_g[i] as f32, self.light_b[i] as f32)
                                            } else {
                                                (0.0, 0.0, 0.0)
                                            };
                                            r3 = (f_r + r_u0 + r_v1 + rd) * c3_inv;
                                            g3 = (f_g + g_u0 + g_v1 + gd) * c3_inv;
                                            b3 = (f_b + b_u0 + b_v1 + bd) * c3_inv;
                                        }
                                    }

                                    let lum0 = f_ao0 * (0.52 + 0.48 * (c_sky0.max(c_bl0) * (1.0 / 15.0)));
                                    let lum1 = f_ao1 * (0.52 + 0.48 * (c_sky1.max(c_bl1) * (1.0 / 15.0)));
                                    let lum2 = f_ao2 * (0.52 + 0.48 * (c_sky2.max(c_bl2) * (1.0 / 15.0)));
                                    let lum3 = f_ao3 * (0.52 + 0.48 * (c_sky3.max(c_bl3) * (1.0 / 15.0)));

                                    let base_vertex = self.opaque.vertex_count;
                                    let wxf = wx as f32;
                                    let yf = y as f32;
                                    let wzf = wz as f32;

                                    let corners_data = [
                                        (face.corners[0], 0.0f32, 0.0f32, f_ao0, c_sky0, c_bl0, r0, g0, b0),
                                        (face.corners[1], 1.0f32, 0.0f32, f_ao1, c_sky1, c_bl1, r1, g1, b1),
                                        (face.corners[2], 1.0f32, 1.0f32, f_ao2, c_sky2, c_bl2, r2, g2, b2),
                                        (face.corners[3], 0.0f32, 1.0f32, f_ao3, c_sky3, c_bl3, r3, g3, b3),
                                    ];

                                    for (c, cu, cv, fao, csky, cbl, cr, cg, cb) in corners_data {
                                        let mut rgb = compute_voxel_vertex_tint(
                                            face_shade,
                                            fao,
                                            is_top,
                                            is_bottom,
                                            wx,
                                            wz,
                                            foliage_tint,
                                            false,
                                            csky,
                                            is_nether,
                                        );
                                        if cbl > 0.01 {
                                            apply_colored_block_light_tint(&mut rgb, cr, cg, cb);
                                        }
                                        self.opaque.push_vertex(
                                            wxf + c[0],
                                            yf + c[1],
                                            wzf + c[2],
                                            dir_xf,
                                            dir_yf,
                                            dir_zf,
                                            cu,
                                            cv,
                                            uv.u0,
                                            uv.v0,
                                            uv.u_span,
                                            uv.v_span,
                                            rgb[0],
                                            rgb[1],
                                            rgb[2],
                                            0.0,
                                        );
                                    }
                                    self.opaque
                                        .push_quad_indices(base_vertex, lum0 + lum2 < lum1 + lum3);
                                }
                            }
                        }

                        c_idx += c_step;
                        p_n += p_step;
                        l_n += l_step;
                    }
                }

                if !any_face_in_slice {
                    continue;
                }

                // 2D Greedy Rectangle Sweep across populated mask (clears every written cell back to 0)
                for v in 0..v_limit {
                    let v_row = v * u_limit;
                    let mut u = 0usize;
                    while u < u_limit {
                        let cell = v_row + u;
                        let key = self.greedy_mask[cell];
                        if key == 0 {
                            u += 1;
                            continue;
                        }

                        let mut w = 1usize;
                        while u + w < u_limit && self.greedy_mask[cell + w] == key {
                            w += 1;
                        }

                        let mut h = 1usize;
                        'outer_h: while v + h < v_limit {
                            let next_row = (v + h) * u_limit + u;
                            for k in 0..w {
                                if self.greedy_mask[next_row + k] != key {
                                    break 'outer_h;
                                }
                            }
                            h += 1;
                        }

                        for dv in 0..h {
                            let clear_row = (v + dv) * u_limit + u;
                            for du in 0..w {
                                self.greedy_mask[clear_row + du] = 0;
                            }
                        }

                        let tile = (self.greedy_tile[cell] & 255) as usize;
                        let face_light = self.greedy_light[cell];
                        let face_sky = self.greedy_sky[cell];
                        let ao = AO_CURVE[self.greedy_ao[cell] as usize];
                        let is_emissive = self.greedy_emissive[cell] == 1;
                        let is_foliage = self.greedy_foliage[cell] == 1;
                        let uv = self.tile_uvs[tile];

                        let base_x = start_x + (if is_x_face { d } else { u }) as i32;
                        let base_y = (if is_y_face { d } else { v }) as i32;
                        let base_z = start_z
                            + (if is_y_face {
                                v
                            } else if is_x_face {
                                u
                            } else {
                                d
                            }) as i32;

                        let mut rgb = compute_voxel_vertex_tint(
                            face_shade,
                            ao,
                            is_top,
                            is_bottom,
                            base_x,
                            base_z,
                            is_foliage,
                            is_emissive,
                            face_sky as f32,
                            is_nether,
                        );
                        if !is_emissive && face_light > 0 {
                            apply_block_light_tint(&mut rgb, face_light as f32);
                        }

                        let bx = base_x as f32;
                        let by = base_y as f32;
                        let bz = base_z as f32;
                        let wf = w as f32;
                        let hf = h as f32;

                        let (p0, p1, p2, p3) = match fi {
                            0 => (
                                [bx, by + 1.0, bz + hf],
                                [bx + wf, by + 1.0, bz + hf],
                                [bx + wf, by + 1.0, bz],
                                [bx, by + 1.0, bz],
                            ),
                            1 => (
                                [bx, by, bz],
                                [bx + wf, by, bz],
                                [bx + wf, by, bz + hf],
                                [bx, by, bz + hf],
                            ),
                            2 => (
                                [bx + 1.0, by, bz + wf],
                                [bx + 1.0, by, bz],
                                [bx + 1.0, by + hf, bz],
                                [bx + 1.0, by + hf, bz + wf],
                            ),
                            3 => (
                                [bx, by, bz],
                                [bx, by, bz + wf],
                                [bx, by + hf, bz + wf],
                                [bx, by + hf, bz],
                            ),
                            4 => (
                                [bx, by, bz + 1.0],
                                [bx + wf, by, bz + 1.0],
                                [bx + wf, by + hf, bz + 1.0],
                                [bx, by + hf, bz + 1.0],
                            ),
                            _ => (
                                [bx + wf, by, bz],
                                [bx, by, bz],
                                [bx, by + hf, bz],
                                [bx + wf, by + hf, bz],
                            ),
                        };

                        let base_vertex = self.opaque.vertex_count;
                        self.opaque.push_vertex(
                            p0[0], p0[1], p0[2], dir_xf, dir_yf, dir_zf, 0.0, 0.0, uv.u0, uv.v0,
                            uv.u_span, uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                        );
                        self.opaque.push_vertex(
                            p1[0], p1[1], p1[2], dir_xf, dir_yf, dir_zf, wf, 0.0, uv.u0, uv.v0,
                            uv.u_span, uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                        );
                        self.opaque.push_vertex(
                            p2[0], p2[1], p2[2], dir_xf, dir_yf, dir_zf, wf, hf, uv.u0, uv.v0,
                            uv.u_span, uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                        );
                        self.opaque.push_vertex(
                            p3[0], p3[1], p3[2], dir_xf, dir_yf, dir_zf, 0.0, hf, uv.u0, uv.v0,
                            uv.u_span, uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                        );
                        self.opaque.push_quad_indices(base_vertex, false);

                        u += w;
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run_flat_water_greedy_pass(
        &mut self,
        start_x: i32,
        start_z: i32,
        is_nether: bool,
        flat_water_min_y: usize,
        flat_water_max_y: usize,
        slice_lo: u32,
        slice_hi: u32,
    ) {
        const MAX_WATER_MERGE: usize = 4;
        let center_base = 4 * CHUNK_BYTE_LEN;
        let top_sky_value: u8 = if is_nether { 5 } else { 15 };
        let uv = self.tile_uvs[self.water_tile as usize];
        let top_shade = FACES[0].shade;

        for y in flat_water_min_y..=flat_water_max_y {
            let y_bit = if y < 32 {
                slice_lo & (1u32 << y)
            } else {
                slice_hi & (1u32 << (y - 32))
            };
            if y_bit == 0 {
                continue;
            }

            let mut any_water_in_slice = false;
            let y_offset = y << 8;
            let p_above_y = (y + 2) * PADDED_SLICE;
            let l_above_y = if y + 1 < CHUNK_HEIGHT {
                Some((y + 1) * LIGHT_GRID_SLICE)
            } else {
                None
            };

            for lz in 0..CHUNK_SIZE {
                let z_offset = y_offset | (lz << 4);
                let row_off = lz << 4;
                let p_row = p_above_y + (lz + 1) * PADDED_W + 1;
                let l_row = l_above_y.map(|ly| ly + (lz + LIGHT_HALO) * LIGHT_GRID_W + LIGHT_HALO);
                for lx in 0..CHUNK_SIZE {
                    let id = self.neighbors_buf[center_base + (z_offset | lx)];
                    if (self.block_meta[id as usize].flags & MFLAG_WATER) == 0 {
                        continue;
                    }
                    let above = self.pad_blocks[p_row + lx];
                    if (self.block_meta[above as usize].flags & MFLAG_WATER) != 0
                        || self.pad_opaque[p_row + lx] == 1
                    {
                        continue;
                    }
                    let face_light = if self.has_block_light {
                        l_row.map_or(0, |lr| self.block_levels[lr + lx])
                    } else {
                        0
                    };
                    let face_sky = l_row.map_or(top_sky_value, |lr| self.sky_levels[lr + lx]);
                    let cell = row_off + lx;
                    self.greedy_mask[cell] =
                        (((face_light as i32) & 0xf) << 5) | (((face_sky as i32) & 0xf) << 1) | 1;
                    self.greedy_light[cell] = face_light;
                    self.greedy_sky[cell] = face_sky;
                    any_water_in_slice = true;
                }
            }

            if !any_water_in_slice {
                continue;
            }

            let py = y as f32 + 0.88;
            for lz in 0..CHUNK_SIZE {
                let v_row = lz << 4;
                let mut lx = 0usize;
                while lx < CHUNK_SIZE {
                    let cell = v_row + lx;
                    let key = self.greedy_mask[cell];
                    if key == 0 {
                        lx += 1;
                        continue;
                    }

                    let mut w = 1usize;
                    while w < MAX_WATER_MERGE
                        && lx + w < CHUNK_SIZE
                        && self.greedy_mask[cell + w] == key
                    {
                        w += 1;
                    }

                    let mut h = 1usize;
                    'outer_water_h: while h < MAX_WATER_MERGE && lz + h < CHUNK_SIZE {
                        let next_row = ((lz + h) << 4) + lx;
                        for k in 0..w {
                            if self.greedy_mask[next_row + k] != key {
                                break 'outer_water_h;
                            }
                        }
                        h += 1;
                    }

                    for dz in 0..h {
                        let clear_row = ((lz + dz) << 4) + lx;
                        for dx in 0..w {
                            self.greedy_mask[clear_row + dx] = 0;
                        }
                    }

                    let face_light = self.greedy_light[cell];
                    let face_sky = self.greedy_sky[cell];
                    let base_x = start_x + lx as i32;
                    let base_z = start_z + lz as i32;

                    let mut rgb = compute_voxel_vertex_tint(
                        top_shade,
                        1.0,
                        true,
                        false,
                        base_x,
                        base_z,
                        false,
                        false,
                        face_sky as f32,
                        is_nether,
                    );
                    if face_light > 0 {
                        if let Some(ly) = l_above_y {
                            let wl_idx =
                                ly + (lz + LIGHT_HALO) * LIGHT_GRID_W + (lx + LIGHT_HALO);
                            apply_colored_block_light_tint(
                                &mut rgb,
                                self.light_r[wl_idx] as f32,
                                self.light_g[wl_idx] as f32,
                                self.light_b[wl_idx] as f32,
                            );
                        }
                    }

                    let bx = base_x as f32;
                    let bz = base_z as f32;
                    let wf = w as f32;
                    let hf = h as f32;
                    let base_vertex = self.water.vertex_count;
                    self.water.push_vertex(
                        bx, py, bz + hf, 0.0, 1.0, 0.0, uv.u0, uv.v0, uv.u0, uv.v0, uv.u_span,
                        uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                    );
                    self.water.push_vertex(
                        bx + wf, py, bz + hf, 0.0, 1.0, 0.0, uv.u1, uv.v0, uv.u0, uv.v0, uv.u_span,
                        uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                    );
                    self.water.push_vertex(
                        bx + wf, py, bz, 0.0, 1.0, 0.0, uv.u1, uv.v1, uv.u0, uv.v0, uv.u_span,
                        uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                    );
                    self.water.push_vertex(
                        bx, py, bz, 0.0, 1.0, 0.0, uv.u0, uv.v1, uv.u0, uv.v0, uv.u_span,
                        uv.v_span, rgb[0], rgb[1], rgb[2], 0.0,
                    );
                    self.water.push_quad_indices(base_vertex, false);

                    lx += w;
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn emit_double_sided_quad(
    acc: &mut RustMeshBuffer,
    x0: f32,
    y0: f32,
    z0: f32,
    x1: f32,
    y1: f32,
    z1: f32,
    x2: f32,
    y2: f32,
    z2: f32,
    x3: f32,
    y3: f32,
    z3: f32,
    nx: f32,
    ny: f32,
    nz: f32,
    u0: f32,
    v0: f32,
    u1: f32,
    v1: f32,
    rb: f32,
    gb: f32,
    bb: f32,
    rt: f32,
    gt: f32,
    bt: f32,
    sway_top: f32,
) {
    let base = acc.vertex_count;
    acc.push_vertex(x0, y0, z0, nx, ny, nz, u0, v0, 0.0, 0.0, 0.0, 0.0, rb, gb, bb, 0.0);
    acc.push_vertex(x1, y1, z1, nx, ny, nz, u1, v0, 0.0, 0.0, 0.0, 0.0, rb, gb, bb, 0.0);
    acc.push_vertex(x2, y2, z2, nx, ny, nz, u1, v1, 0.0, 0.0, 0.0, 0.0, rt, gt, bt, sway_top);
    acc.push_vertex(x3, y3, z3, nx, ny, nz, u0, v1, 0.0, 0.0, 0.0, 0.0, rt, gt, bt, sway_top);
    acc.push_quad_indices(base, false);

    let base2 = acc.vertex_count;
    acc.push_vertex(x1, y1, z1, nx, ny, nz, u0, v0, 0.0, 0.0, 0.0, 0.0, rb, gb, bb, 0.0);
    acc.push_vertex(x0, y0, z0, nx, ny, nz, u1, v0, 0.0, 0.0, 0.0, 0.0, rb, gb, bb, 0.0);
    acc.push_vertex(x3, y3, z3, nx, ny, nz, u1, v1, 0.0, 0.0, 0.0, 0.0, rt, gt, bt, sway_top);
    acc.push_vertex(x2, y2, z2, nx, ny, nz, u0, v1, 0.0, 0.0, 0.0, 0.0, rt, gt, bt, sway_top);
    acc.push_quad_indices(base2, false);
}

#[inline]
fn hash2_int(x: i32, z: i32) -> f32 {
    let n = x
        .wrapping_mul(374_761_393)
        .wrapping_add(z.wrapping_mul(668_265_263)) as u32;
    let n = (n ^ (n >> 13)).wrapping_mul(1_274_126_177);
    ((n ^ (n >> 16)) as f64 / 4_294_967_296.0) as f32
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn compute_voxel_vertex_tint(
    face_shade: f32,
    ao: f32,
    is_top: bool,
    is_bottom: bool,
    wx: i32,
    wz: i32,
    is_foliage: bool,
    is_emissive: bool,
    sky_light: f32,
    is_nether: bool,
) -> [f32; 3] {
    if is_emissive {
        return [1.1, 1.05, 0.98];
    }

    let sky_norm = if sky_light <= 0.0 {
        0.0
    } else if sky_light >= 15.0 {
        1.0
    } else {
        sky_light * (1.0 / 15.0)
    };
    let sky_factor = if is_nether {
        0.62 + sky_norm * 0.24
    } else {
        0.36 + sky_norm * sky_norm * 0.64
    };

    let base = face_shade * ao * sky_factor;
    let shadow_cool = (1.0 - ao) * 0.085;
    let warm_top = if is_top { 0.028 * ao * sky_norm } else { 0.0 };
    let cool_bottom = if is_bottom { 0.04 } else { 0.0 };

    let (mut r, mut g, mut b) = if is_nether {
        (
            base * (1.14 + warm_top),
            base * (0.86 - shadow_cool * 0.35),
            base * (0.8 - shadow_cool * 0.45),
        )
    } else {
        (
            base * (1.0 + warm_top - shadow_cool * 0.7 - cool_bottom * 0.8),
            base * (1.0 + warm_top * 0.4 - shadow_cool * 0.15 - cool_bottom * 0.2),
            base * (1.0 - warm_top * 0.7 + shadow_cool * 0.95 + cool_bottom * 0.65),
        )
    };

    if is_foliage {
        let cx = wx >> 2;
        let cz = wz >> 2;
        let patch = (hash2_int(cx, cz) - 0.5) * 0.08;
        let fine = (hash2_int(wx, wz) - 0.5) * 0.03;
        let delta = patch + fine;
        r *= 1.0 + delta * 0.95;
        g *= 1.0 + delta * 0.55;
        b *= 1.0 - delta * 0.65;
    }

    [
        r.clamp(0.14, 1.2),
        g.clamp(0.14, 1.2),
        b.clamp(0.14, 1.2),
    ]
}

#[inline]
fn compute_smooth_corner_light(
    center: f32,
    side1: f32,
    side2: f32,
    diag: f32,
    side1_opaque: u8,
    side2_opaque: u8,
    diag_opaque: u8,
) -> f32 {
    let mut sum = center;
    let mut count = 1.0f32;
    if side1_opaque == 0 {
        sum += side1;
        count += 1.0;
    }
    if side2_opaque == 0 {
        sum += side2;
        count += 1.0;
    }
    if (side1_opaque == 0 || side2_opaque == 0) && diag_opaque == 0 {
        sum += diag;
        count += 1.0;
    }
    sum / count
}

#[inline]
fn apply_colored_block_light_tint(rgb: &mut [f32; 3], light_r: f32, light_g: f32, light_b: f32) {
    if light_r <= 0.01 && light_g <= 0.01 && light_b <= 0.01 {
        return;
    }
    let inv_max = 1.0 / (MAX_BLOCK_LIGHT as f32);
    let tr = (light_r * inv_max).clamp(0.0, 1.0);
    let tg = (light_g * inv_max).clamp(0.0, 1.0);
    let tb = (light_b * inv_max).clamp(0.0, 1.0);
    let gr = tr * tr * 0.62 + tr * 0.16;
    let gg = tg * tg * 0.62 + tg * 0.16;
    let gb = tb * tb * 0.62 + tb * 0.16;
    rgb[0] = (rgb[0] + gr * 0.60).min(1.46);
    rgb[1] = (rgb[1] + gg * 0.56).min(1.42);
    rgb[2] = (rgb[2] + gb * 0.56).min(1.44);
}

#[inline]
fn apply_block_light_tint(rgb: &mut [f32; 3], block_light: f32) {
    if block_light <= 0.0 {
        return;
    }
    let t = (block_light * (1.0 / MAX_BLOCK_LIGHT as f32)).clamp(0.0, 1.0);
    let glow = t * t * 0.64 + t * 0.17;
    rgb[0] = (rgb[0] + glow * 0.58).min(1.44);
    rgb[1] = (rgb[1] + glow * 0.40).min(1.36);
    rgb[2] = (rgb[2] + glow * 0.16).min(1.24);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_test_engine() -> LiveMeshEngine {
        let mut eng = LiveMeshEngine::default();
        // Tile 1 = stone, 2 = grass top, 3 = water, 4 = tall grass, 5 = glowstone
        for t in 0..16u32 {
            let u0 = (t as f32) / 16.0;
            eng.set_tile_uv(t, u0, 0.0, u0 + 1.0 / 16.0, 1.0 / 16.0);
        }
        // Block 1: Stone (full opaque)
        eng.set_block_meta(
            1,
            MFLAG_FULL_OPAQUE_CUBE | MFLAG_OPAQUE | MFLAG_HAS_FACES,
            0, 0, 0, 0, 1, 1, 1, 1,
        );
        // Block 2: Grass
        eng.set_block_meta(
            2,
            MFLAG_FULL_OPAQUE_CUBE | MFLAG_OPAQUE | MFLAG_GRASS | MFLAG_HAS_FACES,
            0, 0, 0, 0, 2, 1, 1, 1,
        );
        // Block 3: Water
        eng.set_block_meta(
            3,
            MFLAG_LIQUID | MFLAG_WATER | MFLAG_HAS_FACES,
            0, 0, 0, 0, 3, 3, 3, 3,
        );
        // Block 4: TallGrass (cross billboard)
        eng.set_block_meta(
            4,
            MFLAG_CROSS | MFLAG_TALL_GRASS | MFLAG_HAS_FACES,
            0, 0, 0, 0, 4, 4, 4, 4,
        );
        // Block 5: Glowstone (emissive full opaque)
        eng.set_block_meta(
            5,
            MFLAG_FULL_OPAQUE_CUBE | MFLAG_OPAQUE | MFLAG_HAS_FACES,
            15, 15, 11, 5, 5, 5, 5, 5,
        );
        eng
    }

    #[test]
    fn greedy_merges_flat_stone_slab_and_computes_analytical_bounds() {
        let mut eng = setup_test_engine();
        let center_base = 4 * CHUNK_BYTE_LEN;
        // Fill 16x16 flat stone slab at y = 10
        for lz in 0..16usize {
            for lx in 0..16usize {
                eng.neighbors_buf[center_base + ((10 << 8) | (lz << 4) | lx)] = 1;
            }
        }
        let verts = eng.build_chunk(0, 0, 1u32 << 4, false, 10, 10, 64, -1, 1u32 << 10, 0, false);
        assert!(verts > 0);
        // Floating 16x16 slab has 576 raw faces (2,304 verts); greedy meshing + skylight rings compresses by >90%
        assert!(eng.opaque.vertex_count >= 24 && eng.opaque.vertex_count <= 200);
        assert_eq!(eng.opaque.indices.len() % 6, 0);
        assert_eq!(eng.opaque.bounds[0], 0.0);
        assert_eq!(eng.opaque.bounds[1], 10.0);
        assert_eq!(eng.opaque.bounds[3], 16.0);
        assert_eq!(eng.opaque.bounds[4], 11.0);
        assert_eq!(eng.chunks_meshed, 1);
        assert_eq!(eng.light_grids_computed, 1);

        // Ground-level 16x16 slab at y = 0: 1 merged top quad (4) + 1 merged bottom quad (4) + 64 smooth-lit side quads (256) = 264
        eng.neighbors_buf[center_base..center_base + CHUNK_BYTE_LEN].fill(0);
        for lz in 0..16usize {
            for lx in 0..16usize {
                eng.neighbors_buf[center_base + ((lz << 4) | lx)] = 1;
            }
        }
        let ground_verts = eng.build_chunk(0, 0, 1u32 << 4, false, 0, 0, 64, -1, 1u32, 0, false);
        assert_eq!(ground_verts, 264);
        assert_eq!(eng.opaque.indices.len(), 396);
    }

    #[test]
    fn emits_rgb_block_light_flat_water_greedy_and_cross_billboard_flora() {
        let mut eng = setup_test_engine();
        let center_base = 4 * CHUNK_BYTE_LEN;
        // 8x8 flat water pool at y = 5
        for lz in 0..8usize {
            for lx in 0..8usize {
                eng.neighbors_buf[center_base + ((5 << 8) | (lz << 4) | lx)] = 3;
            }
        }
        // Tall grass cross billboard at (10, 6, 10)
        eng.neighbors_buf[center_base + ((6 << 8) | (10 << 4) | 10)] = 4;
        // Glowstone emitter at (12, 6, 12)
        eng.neighbors_buf[center_base + ((6 << 8) | (12 << 4) | 12)] = 5;

        let verts = eng.build_chunk(0, 0, 1u32 << 4, false, 6, 6, 6, 6, (1 << 5) | (1 << 6), 0, false);
        assert!(verts > 0);
        assert!(eng.has_block_light);
        // 8x8 water capped at 4x4 greedy -> 4 top quads (16 verts) + side faces
        assert!(eng.water.vertex_count >= 16);
        // Tall grass double-sided X-cross = 4 quads = 16 vertices with wind sway 0.82
        assert_eq!(eng.cutout.vertex_count, 16);
        assert!(eng.cutout.sways.iter().any(|&s| (s - 0.82).abs() < 0.001));
        // Glowstone emitted RGB light into neighboring air cell (11, 6, 12)
        let nl = 6 * LIGHT_GRID_SLICE + (12 + LIGHT_HALO) * LIGHT_GRID_W + (11 + LIGHT_HALO);
        assert_eq!(eng.block_levels[nl], 14);
        assert_eq!(eng.light_r[nl], 14);
        assert_eq!(eng.light_g[nl], 10);
        assert_eq!(eng.light_b[nl], 4);
    }
}
