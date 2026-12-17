//! Ultra-fast Pure-Rust Live Gameplay Logic Kernel for the Hybrid Architecture.
//!
//! Owns the active `16x64x16` chunk voxel store, exact AABB player physics & block collisions,
//! zero-allocation Amanatides & Woo 3D DDA voxel raycasting, and batched mob physics,
//! herd separation, hazard lookahead, spider climbing, and step-up jumping — all executing
//! natively in WebAssembly linear memory while TypeScript + Three.js handles rendering.

use std::collections::HashMap;

pub const LIVE_CHUNK_SIZE: usize = 16;
pub const LIVE_CHUNK_HEIGHT: usize = 64;
pub const LIVE_CHUNK_LEN: usize = LIVE_CHUNK_SIZE * LIVE_CHUNK_HEIGHT * LIVE_CHUNK_SIZE; // 16384

pub const PHYSICS_IO_LEN: usize = 40;
pub const RAYCAST_OUT_LEN: usize = 8;
pub const MOB_STRIDE: usize = 16;

// Block property special bitflags (u16)
pub const PROP_WATER: u16 = 1 << 0;
pub const PROP_LAVA: u16 = 1 << 1;
pub const PROP_LADDER: u16 = 1 << 2;
pub const PROP_COBWEB: u16 = 1 << 3;
pub const PROP_ICE: u16 = 1 << 4;
pub const PROP_SOUL_SAND: u16 = 1 << 5;
pub const PROP_SLIME: u16 = 1 << 6;
pub const PROP_HAY_BALE: u16 = 1 << 7;
pub const PROP_BED: u16 = 1 << 8;

// Player physics constants (exact 1:1 parity with src/game/physics.ts)
const PLAYER_HALF_WIDTH: f32 = 0.3;
const PLAYER_HEIGHT: f32 = 1.8;
const PLAYER_EYE_HEIGHT: f32 = 1.62;
const GRAVITY: f32 = 28.0;
const JUMP_VELOCITY: f32 = 9.05;
const WALK_SPEED: f32 = 4.6;
const SPRINT_SPEED: f32 = 6.7;
const SNEAK_SPEED: f32 = 2.1;
const FLY_SPEED: f32 = 11.5;

// Mob flags bitmask in mobs_io[base + 8]
const MOB_FLAG_HOVERING: u32 = 1 << 0;
const MOB_FLAG_DOLPHIN: u32 = 1 << 1;
const MOB_FLAG_GUARDIAN: u32 = 1 << 2;
const MOB_FLAG_WITHER: u32 = 1 << 3;
const MOB_FLAG_CHICKEN: u32 = 1 << 4;
const MOB_FLAG_SPIDER: u32 = 1 << 5;
const MOB_FLAG_CAN_AGGRO: u32 = 1 << 6;

#[derive(Debug)]
pub struct LiveVoxelStore {
    chunks: HashMap<(i32, i32), Box<[u8; LIVE_CHUNK_LEN]>>,
    pub chunk_upload_buf: Box<[u8; LIVE_CHUNK_LEN]>,
    block_height_code: [u8; 256],
    block_flags: [u16; 256],
    pub physics_io: [f32; PHYSICS_IO_LEN],
    pub raycast_out: [f32; RAYCAST_OUT_LEN],
    pub mobs_io: Vec<f32>,

    // Live telemetry counters
    pub physics_steps: u32,
    pub raycast_calls: u32,
    pub mob_batch_steps: u32,
    pub mob_entities_stepped: u32,
    pub block_edits_synced: u32,
}

impl Default for LiveVoxelStore {
    fn default() -> Self {
        let mut block_height_code = [1u8; 256];
        block_height_code[0] = 0; // Air is non-solid by default
        Self {
            chunks: HashMap::with_capacity(64),
            chunk_upload_buf: Box::new([0u8; LIVE_CHUNK_LEN]),
            block_height_code,
            block_flags: [0u16; 256],
            physics_io: [0.0; PHYSICS_IO_LEN],
            raycast_out: [0.0; RAYCAST_OUT_LEN],
            mobs_io: Vec::with_capacity(64 * MOB_STRIDE),
            physics_steps: 0,
            raycast_calls: 0,
            mob_batch_steps: 0,
            mob_entities_stepped: 0,
            block_edits_synced: 0,
        }
    }
}

impl LiveVoxelStore {
    pub fn clear_world(&mut self) {
        self.chunks.clear();
    }

    pub fn set_block_prop(&mut self, id: u32, height_code: u32, flags: u32) {
        let idx = (id & 255) as usize;
        self.block_height_code[idx] = (height_code & 255) as u8;
        self.block_flags[idx] = (flags & 0xFFFF) as u16;
    }

    pub fn commit_chunk(&mut self, cx: i32, cz: i32) {
        let entry = self
            .chunks
            .entry((cx, cz))
            .or_insert_with(|| Box::new([0u8; LIVE_CHUNK_LEN]));
        entry.copy_from_slice(&*self.chunk_upload_buf);
    }

    pub fn evict_chunk(&mut self, cx: i32, cz: i32) {
        self.chunks.remove(&(cx, cz));
    }

    pub fn set_block(&mut self, wx: i32, wy: i32, wz: i32, id: u8) -> bool {
        if !(0..LIVE_CHUNK_HEIGHT as i32).contains(&wy) {
            return false;
        }
        let cx = wx >> 4;
        let cz = wz >> 4;
        let lx = (wx & 15) as usize;
        let lz = (wz & 15) as usize;
        let idx = ((wy as usize) << 8) | (lz << 4) | lx;
        if let Some(chunk) = self.chunks.get_mut(&(cx, cz)) {
            chunk[idx] = id;
            self.block_edits_synced = self.block_edits_synced.wrapping_add(1);
            true
        } else {
            false
        }
    }

    #[inline]
    pub fn chunk_count(&self) -> u32 {
        self.chunks.len() as u32
    }

    #[inline]
    pub fn get_block(&self, wx: i32, wy: i32, wz: i32) -> u8 {
        if !(0..LIVE_CHUNK_HEIGHT as i32).contains(&wy) {
            return 0;
        }
        let cx = wx >> 4;
        let cz = wz >> 4;
        match self.chunks.get(&(cx, cz)) {
            Some(chunk) => {
                let lx = (wx & 15) as usize;
                let lz = (wz & 15) as usize;
                chunk[((wy as usize) << 8) | (lz << 4) | lx]
            }
            None => 0,
        }
    }

    #[inline]
    fn solid_height(&self, id: u8) -> f32 {
        match self.block_height_code[id as usize] {
            0 => 0.0,
            2 => 0.5,
            3 => 0.75,
            4 => 1.35,
            _ => 1.0,
        }
    }

    #[inline]
    fn is_solid(&self, id: u8) -> bool {
        self.block_height_code[id as usize] != 0
    }

    #[inline]
    fn has_flag(&self, id: u8, flag: u16) -> bool {
        (self.block_flags[id as usize] & flag) != 0
    }

    fn aabb_intersects_solid(&self, x: f32, y: f32, z: f32) -> bool {
        let min_x = (x - PLAYER_HALF_WIDTH).floor() as i32;
        let max_x = (x + PLAYER_HALF_WIDTH).floor() as i32;
        let min_y = (y - 0.5).floor() as i32;
        let max_y = (y + PLAYER_HEIGHT - 0.001).floor() as i32;
        let min_z = (z - PLAYER_HALF_WIDTH).floor() as i32;
        let max_z = (z + PLAYER_HALF_WIDTH).floor() as i32;

        for by in min_y..=max_y {
            for bz in min_z..=max_z {
                for bx in min_x..=max_x {
                    let h = self.solid_height(self.get_block(bx, by, bz));
                    if h <= 0.0 {
                        continue;
                    }
                    let block_top = by as f32 + h;
                    if block_top > y + 0.001 && (by as f32) < y + PLAYER_HEIGHT - 0.001 {
                        return true;
                    }
                }
            }
        }
        false
    }

    fn find_highest_floor_top(&self, x: f32, y: f32, z: f32) -> f32 {
        let min_x = (x - PLAYER_HALF_WIDTH).floor() as i32;
        let max_x = (x + PLAYER_HALF_WIDTH).floor() as i32;
        let min_y = (y - 0.5).floor() as i32;
        let max_y = (y + PLAYER_HEIGHT - 0.001).floor() as i32;
        let min_z = (z - PLAYER_HALF_WIDTH).floor() as i32;
        let max_z = (z + PLAYER_HALF_WIDTH).floor() as i32;

        let mut highest = y.floor() + 1.0;
        let mut found = false;
        for by in min_y..=max_y {
            for bz in min_z..=max_z {
                for bx in min_x..=max_x {
                    let h = self.solid_height(self.get_block(bx, by, bz));
                    if h <= 0.0 {
                        continue;
                    }
                    let top = by as f32 + h;
                    if top > y + 0.001 && (by as f32) < y + PLAYER_HEIGHT - 0.001 {
                        if !found || top > highest {
                            highest = top;
                            found = true;
                        }
                    }
                }
            }
        }
        highest
    }

    fn has_support_below(&self, x: f32, y: f32, z: f32) -> bool {
        let below_y = (y - 0.08).floor() as i32;
        let min_x = (x - PLAYER_HALF_WIDTH).floor() as i32;
        let max_x = (x + PLAYER_HALF_WIDTH).floor() as i32;
        let min_z = (z - PLAYER_HALF_WIDTH).floor() as i32;
        let max_z = (z + PLAYER_HALF_WIDTH).floor() as i32;
        for bz in min_z..=max_z {
            for bx in min_x..=max_x {
                if self.is_solid(self.get_block(bx, below_y, bz)) {
                    return true;
                }
            }
        }
        false
    }

    fn is_touching_lava(&self, x: f32, y: f32, z: f32) -> bool {
        const LAVA_Y_OFFSETS: [f32; 4] = [0.02, 0.45, 0.95, 1.45];
        let r = PLAYER_HALF_WIDTH * 0.85;
        let min_x = (x - r).floor() as i32;
        let max_x = (x + r).floor() as i32;
        let min_z = (z - r).floor() as i32;
        let max_z = (z + r).floor() as i32;
        for &yo in &LAVA_Y_OFFSETS {
            let by = (y + yo).floor() as i32;
            for bx in min_x..=max_x {
                for bz in min_z..=max_z {
                    if self.has_flag(self.get_block(bx, by, bz), PROP_LAVA) {
                        return true;
                    }
                }
            }
        }
        false
    }

    /// Exact 1:1 Rust port of `stepPlayerPhysics` reading & writing `self.physics_io`.
    ///
    /// Layout of `physics_io`:
    /// 0..=7:  x, y, z, vx, vy, vz, yaw, pitch
    /// 8..=15: onGround, inWater, inLava, onLadder, headInWater, flying, gliding, sprinting
    /// 16..=23: sneaking, coyoteTimer, jumpBufferTimer, fallStartY, lastFallDamage, lastStepUpDelta, swimmingSprint, inCobweb
    /// 24..=31: forward, strafe, jumpHeld, jumpJustPressed, sprint, sneak, creative, speedMultiplier
    /// 32..=36: flowVx, flowVy, flowVz, wearingElytra, dt
    pub fn step_player_physics(&mut self) {
        self.physics_steps = self.physics_steps.wrapping_add(1);
        let io = self.physics_io;

        let mut x = io[0];
        let mut y = io[1];
        let mut z = io[2];
        let mut vx = io[3];
        let mut vy = io[4];
        let mut vz = io[5];
        let yaw = io[6];
        let pitch = io[7];

        let mut on_ground = io[8] > 0.5;
        let mut flying = io[13] > 0.5;
        let mut gliding = io[14] > 0.5;
        let mut coyote_timer = io[17];
        let mut jump_buffer_timer = io[18];
        let mut fall_start_y = io[19];

        let forward = io[24];
        let strafe = io[25];
        let jump_held = io[26] > 0.5;
        let jump_just_pressed = io[27] > 0.5;
        let input_sprint = io[28] > 0.5;
        let input_sneak = io[29] > 0.5;
        let creative = io[30] > 0.5;
        let speed_mult = if io[31] > 0.0 { io[31] } else { 1.0 };
        let flow_vx = io[32];
        let flow_vy = io[33];
        let flow_vz = io[34];
        let wearing_elytra = io[35] > 0.5;
        let dt = io[36].clamp(0.0, 0.05);

        let mut last_fall_damage = 0.0f32;
        let mut last_step_up_delta = 0.0f32;

        let fx = x.floor() as i32;
        let fz = z.floor() as i32;
        let feet_block = self.get_block(fx, (y + 0.15).floor() as i32, fz);
        let mid_block = self.get_block(fx, (y + 0.9).floor() as i32, fz);
        let eye_block = self.get_block(fx, (y + PLAYER_EYE_HEIGHT).floor() as i32, fz);
        let support_block = if on_ground {
            self.get_block(fx, (y - 0.12).floor() as i32, fz)
        } else {
            0
        };

        let in_water = self.has_flag(feet_block, PROP_WATER) || self.has_flag(mid_block, PROP_WATER);
        let in_lava = self.is_touching_lava(x, y, z);
        let on_ladder = self.has_flag(feet_block, PROP_LADDER) || self.has_flag(mid_block, PROP_LADDER);
        let head_in_water = self.has_flag(eye_block, PROP_WATER);
        let in_cobweb = self.has_flag(feet_block, PROP_COBWEB) || self.has_flag(mid_block, PROP_COBWEB);

        if !creative {
            flying = false;
        }

        // Elytra glide toggle
        if !wearing_elytra || flying || on_ground || in_water || in_lava || on_ladder {
            gliding = false;
        } else if !gliding && jump_just_pressed && coyote_timer <= 0.0 && vy < 3.0 {
            gliding = true;
            jump_buffer_timer = 0.0;
            let horiz = vx.hypot(vz);
            if horiz < 6.0 {
                vx = -yaw.sin() * 6.5;
                vz = -yaw.cos() * 6.5;
            }
        }

        // Coyote time & jump input buffer
        if on_ground {
            coyote_timer = 0.1;
        } else {
            coyote_timer = (coyote_timer - dt).max(0.0);
        }

        if jump_just_pressed {
            jump_buffer_timer = 0.12;
        } else {
            jump_buffer_timer = (jump_buffer_timer - dt).max(0.0);
        }

        let sneaking = input_sneak && !flying;
        let swimming_sprint =
            !flying && in_water && input_sprint && forward > 0.0 && !sneaking && !in_cobweb;
        let sprinting =
            (input_sprint && forward > 0.0 && !sneaking && !in_water && !in_lava && !in_cobweb)
                || swimming_sprint;

        let sin_yaw = yaw.sin();
        let cos_yaw = yaw.cos();
        let mut move_x = -sin_yaw * forward + cos_yaw * strafe;
        let mut move_z = -cos_yaw * forward - sin_yaw * strafe;
        let mag = move_x.hypot(move_z);
        if mag > 1e-4 {
            move_x /= mag;
            move_z /= mag;
        }

        let on_ice = on_ground && !flying && self.has_flag(support_block, PROP_ICE);
        let on_soul_sand = on_ground && !flying && self.has_flag(support_block, PROP_SOUL_SAND);
        let surface_speed_mult = if in_cobweb {
            0.25
        } else if on_soul_sand {
            0.42
        } else if on_ice {
            1.12
        } else {
            1.0
        };

        let potion_boost = speed_mult.max(0.25);
        let speed = if flying {
            FLY_SPEED * (if input_sprint { 1.5 } else { 1.0 }) * potion_boost
        } else if in_lava {
            WALK_SPEED * 0.45
        } else if in_water {
            WALK_SPEED * (if swimming_sprint { 1.02 } else { 0.65 }) * potion_boost * surface_speed_mult
        } else {
            let base = if sneaking {
                SNEAK_SPEED
            } else if sprinting {
                SPRINT_SPEED
            } else {
                WALK_SPEED
            };
            base * potion_boost * surface_speed_mult
        };

        if gliding {
            // Exact port of stepElytraGlide
            let cp = pitch.cos();
            let look_x = -sin_yaw * cp;
            let look_y = pitch.sin();
            let look_z = -cos_yaw * cp;

            let mut gvx = vx;
            let mut gvy = vy;
            let mut gvz = vz;

            let horiz = gvx.hypot(gvz);
            let look_horiz = look_x.hypot(look_z).max(0.001);
            let pitch_factor = cp * cp;

            gvy += (-13.5 + pitch_factor * 11.8) * dt;
            if look_y < 0.0 {
                let dive_boost = -look_y * 14.5 * dt;
                gvx += (look_x / look_horiz) * dive_boost;
                gvz += (look_z / look_horiz) * dive_boost;
            } else if horiz > 4.0 {
                let pull_up = look_y * horiz * 1.15 * dt;
                gvy += pull_up;
                let bleed = (1.0 - look_y * 0.65 * dt).max(0.5);
                gvx *= bleed;
                gvz *= bleed;
            }

            let steer_blend = 1.0 - (-3.8 * dt).exp();
            let target_speed = gvx.hypot(gvz).clamp(7.5, 22.0);
            gvx += ((look_x / look_horiz) * target_speed - gvx) * steer_blend;
            gvz += ((look_z / look_horiz) * target_speed - gvz) * steer_blend;

            let drag = 1.0 - 0.14 * dt;
            gvx *= drag;
            gvz *= drag;
            gvy = gvy.clamp(-18.0, 9.5);

            vx = gvx;
            vy = gvy;
            vz = gvz;
            if vy > -10.5 {
                fall_start_y = y;
            }
        } else {
            let has_flow = !flying && (in_water || in_lava);
            let target_vx = move_x * speed + if has_flow { flow_vx } else { 0.0 };
            let target_vz = move_z * speed + if has_flow { flow_vz } else { 0.0 };
            let accel = if in_cobweb {
                24.0
            } else if on_ice {
                2.6
            } else if on_ground || flying || on_ladder {
                18.0
            } else {
                6.5
            };
            let blend = 1.0 - (-accel * dt).exp();
            vx += (target_vx - vx) * blend;
            vz += (target_vz - vz) * blend;

            if flying {
                let mut target_vy = 0.0f32;
                if jump_held {
                    target_vy += FLY_SPEED * 0.75;
                }
                if input_sneak {
                    target_vy -= FLY_SPEED * 0.75;
                }
                vy += (target_vy - vy) * (1.0 - (-14.0 * dt).exp());
                fall_start_y = y;
            } else if in_cobweb {
                fall_start_y = y;
                let cobweb_target_vy = if jump_held { 1.2 } else { -1.05 };
                vy += (cobweb_target_vy - vy) * (1.0 - (-16.0 * dt).exp());
            } else if on_ladder {
                if jump_held || forward > 0.25 {
                    vy = 3.8;
                } else if input_sneak {
                    vy = 0.0;
                } else if forward < -0.25 {
                    vy = -3.4;
                } else {
                    vy = -1.2;
                }
                fall_start_y = y;
            } else if in_water || in_lava {
                let grav_mult = if in_lava {
                    0.25
                } else if swimming_sprint {
                    0.08
                } else {
                    0.28
                };
                vy -= GRAVITY * grav_mult * dt;
                if flow_vy != 0.0 {
                    vy += flow_vy * 4.5 * dt;
                }
                if swimming_sprint && head_in_water {
                    let swim_pitch_thrust = pitch.sin() * 4.4;
                    vy += (swim_pitch_thrust - vy) * (1.0 - (-7.0 * dt).exp());
                }
                if jump_held {
                    let cap: f32 = if in_lava { 2.1 } else { 4.4 };
                    let boost: f32 = if in_lava { 12.0 } else { 18.0 };
                    vy = cap.min(vy + boost * dt);
                } else if input_sneak && in_water {
                    vy = (-4.2_f32).max(vy - 12.0 * dt);
                }
                vy = (if in_lava { -2.6 } else { -4.5_f32 }).max(vy);
                fall_start_y = y;
            } else {
                let triggered_jump =
                    (jump_buffer_timer > 0.0 && coyote_timer > 0.0) || (jump_held && on_ground);
                if triggered_jump {
                    vy = JUMP_VELOCITY;
                    on_ground = false;
                    coyote_timer = 0.0;
                    jump_buffer_timer = 0.0;
                    if sprinting && mag > 1e-4 {
                        vx += -sin_yaw * 1.65;
                        vz += -cos_yaw * 1.65;
                    }
                }
                vy -= GRAVITY * dt;
                if vy < -42.0 {
                    vy = -42.0;
                }
            }
        }

        // Move X with collision, slab/stair step-up & sneak ledge-guard
        let next_x = x + vx * dt;
        if !self.aabb_intersects_solid(next_x, y, z) {
            if sneaking && on_ground && !self.has_support_below(next_x, y, z) {
                vx = 0.0;
            } else {
                x = next_x;
            }
        } else if on_ground && !sneaking && !self.aabb_intersects_solid(next_x, y + 0.55, z) {
            let prev_y = y;
            let step_top = self.find_highest_floor_top(next_x, y, z);
            let target_y = (prev_y + 0.55).min((prev_y + 0.01).max(step_top));
            x = next_x;
            y = target_y;
            last_step_up_delta += target_y - prev_y;
        } else {
            vx = 0.0;
        }

        // Move Z with collision, slab/stair step-up & sneak ledge-guard
        let next_z = z + vz * dt;
        if !self.aabb_intersects_solid(x, y, next_z) {
            if sneaking && on_ground && !self.has_support_below(x, y, next_z) {
                vz = 0.0;
            } else {
                z = next_z;
            }
        } else if on_ground && !sneaking && !self.aabb_intersects_solid(x, y + 0.55, next_z) {
            let prev_y = y;
            let step_top = self.find_highest_floor_top(x, y, next_z);
            let target_y = (prev_y + 0.55).min((prev_y + 0.01).max(step_top));
            z = next_z;
            y = target_y;
            last_step_up_delta += target_y - prev_y;
        } else {
            vz = 0.0;
        }

        // Move Y with collision & Slime/Hay/Bed landing rules
        let was_on_ground = on_ground;
        let next_y = y + vy * dt;
        let mut early_bounce = false;

        if !self.aabb_intersects_solid(x, next_y, z) {
            if was_on_ground && vy <= 0.0 {
                fall_start_y = y;
            } else if vy > 0.0 {
                fall_start_y = fall_start_y.max(next_y);
            }
            y = next_y;
            on_ground = false;
        } else if vy < 0.0 {
            let prev_vy = vy;
            let floor_y = self.find_highest_floor_top(x, next_y, z);
            y = floor_y;
            let landed_block = self.get_block(
                x.floor() as i32,
                (floor_y - 0.15).floor() as i32,
                z.floor() as i32,
            );
            if self.has_flag(landed_block, PROP_SLIME) {
                fall_start_y = y;
                gliding = false;
                if !sneaking && prev_vy < -3.2 {
                    vy = 18.5_f32.min(8.5_f32.max(-prev_vy * 0.86));
                    on_ground = false;
                } else {
                    on_ground = true;
                    vy = 0.0;
                }
                early_bounce = true;
            } else {
                if !was_on_ground
                    && !creative
                    && !in_water
                    && !in_lava
                    && !on_ladder
                    && !gliding
                    && !in_cobweb
                {
                    let fall_distance = fall_start_y - y;
                    if fall_distance > 3.5 {
                        let raw_fall_dmg = (fall_distance - 3.0).floor();
                        if self.has_flag(landed_block, PROP_HAY_BALE) {
                            last_fall_damage = (raw_fall_dmg * 0.2).floor();
                        } else if self.has_flag(landed_block, PROP_BED) {
                            last_fall_damage = (raw_fall_dmg * 0.5).floor();
                        } else {
                            last_fall_damage = raw_fall_dmg;
                        }
                    }
                }
                if self.has_flag(landed_block, PROP_BED) && !sneaking && prev_vy < -5.0 {
                    fall_start_y = y;
                    gliding = false;
                    vy = 10.5_f32.min(-prev_vy * 0.52);
                    on_ground = false;
                    early_bounce = true;
                } else {
                    on_ground = true;
                    gliding = false;
                    fall_start_y = y;
                }
            }
        } else {
            y = (next_y + PLAYER_HEIGHT).floor() - PLAYER_HEIGHT - 0.001;
        }

        if !early_bounce && self.aabb_intersects_solid(x, next_y, z) && vy != 0.0 {
            vy = 0.0;
        }

        // Write updated physics state back into shared linear memory
        self.physics_io[0] = x;
        self.physics_io[1] = y;
        self.physics_io[2] = z;
        self.physics_io[3] = vx;
        self.physics_io[4] = vy;
        self.physics_io[5] = vz;
        self.physics_io[6] = yaw;
        self.physics_io[7] = pitch;
        self.physics_io[8] = if on_ground { 1.0 } else { 0.0 };
        self.physics_io[9] = if in_water { 1.0 } else { 0.0 };
        self.physics_io[10] = if in_lava { 1.0 } else { 0.0 };
        self.physics_io[11] = if on_ladder { 1.0 } else { 0.0 };
        self.physics_io[12] = if head_in_water { 1.0 } else { 0.0 };
        self.physics_io[13] = if flying { 1.0 } else { 0.0 };
        self.physics_io[14] = if gliding { 1.0 } else { 0.0 };
        self.physics_io[15] = if sprinting { 1.0 } else { 0.0 };
        self.physics_io[16] = if sneaking { 1.0 } else { 0.0 };
        self.physics_io[17] = coyote_timer;
        self.physics_io[18] = jump_buffer_timer;
        self.physics_io[19] = fall_start_y;
        self.physics_io[20] = last_fall_damage;
        self.physics_io[21] = last_step_up_delta;
        self.physics_io[22] = if swimming_sprint { 1.0 } else { 0.0 };
        self.physics_io[23] = if in_cobweb { 1.0 } else { 0.0 };
    }

    /// Zero-allocation Amanatides & Woo 3D DDA voxel raycaster querying `LiveVoxelStore`.
    #[allow(clippy::too_many_arguments)]
    pub fn raycast_voxel(
        &mut self,
        ox: f32,
        oy: f32,
        oz: f32,
        dir_x: f32,
        dir_y: f32,
        dir_z: f32,
        max_dist: f32,
        include_liquids: bool,
    ) -> u32 {
        self.raycast_calls = self.raycast_calls.wrapping_add(1);
        let len_sq = dir_x * dir_x + dir_y * dir_y + dir_z * dir_z;
        if len_sq < 1e-16 {
            return 0;
        }
        let inv_len = 1.0 / len_sq.sqrt();
        let dx = dir_x * inv_len;
        let dy = dir_y * inv_len;
        let dz = dir_z * inv_len;

        let mut x = ox.floor() as i32;
        let mut y = oy.floor() as i32;
        let mut z = oz.floor() as i32;

        let step_x = if dx > 0.0 { 1 } else if dx < 0.0 { -1 } else { 0 };
        let step_y = if dy > 0.0 { 1 } else if dy < 0.0 { -1 } else { 0 };
        let step_z = if dz > 0.0 { 1 } else if dz < 0.0 { -1 } else { 0 };

        let t_delta_x = if step_x != 0 { (1.0 / dx).abs() } else { f32::INFINITY };
        let t_delta_y = if step_y != 0 { (1.0 / dy).abs() } else { f32::INFINITY };
        let t_delta_z = if step_z != 0 { (1.0 / dz).abs() } else { f32::INFINITY };

        let mut t_max_x = if step_x > 0 {
            ((x + 1) as f32 - ox) * t_delta_x
        } else if step_x < 0 {
            (ox - x as f32) * t_delta_x
        } else {
            f32::INFINITY
        };
        let mut t_max_y = if step_y > 0 {
            ((y + 1) as f32 - oy) * t_delta_y
        } else if step_y < 0 {
            (oy - y as f32) * t_delta_y
        } else {
            f32::INFINITY
        };
        let mut t_max_z = if step_z > 0 {
            ((z + 1) as f32 - oz) * t_delta_z
        } else if step_z < 0 {
            (oz - z as f32) * t_delta_z
        } else {
            f32::INFINITY
        };

        let mut nx = 0i32;
        let mut ny = 0i32;
        let mut nz = 0i32;
        let mut dist = 0.0f32;

        let max_steps = (max_dist * 3.0).ceil() as i32 + 4;
        for _ in 0..max_steps {
            if (y < 0 && step_y <= 0) || (y >= LIVE_CHUNK_HEIGHT as i32 && step_y >= 0) {
                break;
            }
            if (0..LIVE_CHUNK_HEIGHT as i32).contains(&y) {
                let block_id = self.get_block(x, y, z);
                if block_id != 0 {
                    let is_liquid = self.has_flag(block_id, PROP_WATER | PROP_LAVA);
                    if include_liquids || !is_liquid {
                        self.raycast_out = [
                            x as f32,
                            y as f32,
                            z as f32,
                            nx as f32,
                            ny as f32,
                            nz as f32,
                            block_id as f32,
                            dist,
                        ];
                        return 1;
                    }
                }
            }

            if t_max_x < t_max_y && t_max_x < t_max_z {
                dist = t_max_x;
                if dist > max_dist {
                    break;
                }
                x += step_x;
                t_max_x += t_delta_x;
                nx = -step_x;
                ny = 0;
                nz = 0;
            } else if t_max_y < t_max_z {
                dist = t_max_y;
                if dist > max_dist {
                    break;
                }
                y += step_y;
                t_max_y += t_delta_y;
                nx = 0;
                ny = -step_y;
                nz = 0;
            } else {
                dist = t_max_z;
                if dist > max_dist {
                    break;
                }
                z += step_z;
                t_max_z += t_delta_z;
                nx = 0;
                ny = 0;
                nz = -step_z;
            }
        }
        0
    }

    fn is_step_safe_for_mob(&self, nx: f32, y: f32, nz: f32, max_safe_drop: i32) -> bool {
        let bx = nx.floor() as i32;
        let bz = nz.floor() as i32;
        let foot_y = (y + 0.2).floor() as i32;
        let head_y = (y + 1.1).floor() as i32;

        let foot_blk = self.get_block(bx, foot_y, bz);
        let head_blk = self.get_block(bx, head_y, bz);
        if self.is_solid(foot_blk) || self.is_solid(head_blk) {
            return false;
        }
        if self.has_flag(foot_blk, PROP_WATER | PROP_LAVA)
            || self.has_flag(head_blk, PROP_WATER | PROP_LAVA)
        {
            return false;
        }

        let start_y = (y - 0.1).floor() as i32;
        for drop in 0..=max_safe_drop {
            let check_y = start_y - drop;
            let below = self.get_block(bx, check_y, bz);
            if self.has_flag(below, PROP_LAVA | PROP_WATER) {
                return false;
            }
            if self.is_solid(below) {
                return true;
            }
        }
        false
    }

    pub fn ensure_mobs_capacity(&mut self, count: usize) -> *mut f32 {
        let needed = count.max(1) * MOB_STRIDE;
        if self.mobs_io.len() < needed {
            self.mobs_io.resize(needed, 0.0);
        }
        self.mobs_io.as_mut_ptr()
    }

    /// Batched Rust Mob physics, herd separation, hazard lookahead, spider climbing & step-up solver.
    pub fn step_mobs_batch(&mut self, count: usize, dt: f32, player_y: f32) -> u32 {
        let n = count.min(self.mobs_io.len() / MOB_STRIDE);
        if n == 0 {
            return 0;
        }
        let clamped_dt = dt.clamp(0.0, 0.05);
        self.mob_batch_steps = self.mob_batch_steps.wrapping_add(1);
        self.mob_entities_stepped = self.mob_entities_stepped.wrapping_add(n as u32);

        // Snapshot positions for O(N^2) herd separation so every mob sees a consistent frame
        let mut snap_x = [0.0f32; 256];
        let mut snap_y = [0.0f32; 256];
        let mut snap_z = [0.0f32; 256];
        let snap_n = n.min(256);
        for i in 0..snap_n {
            let base = i * MOB_STRIDE;
            snap_x[i] = self.mobs_io[base];
            snap_y[i] = self.mobs_io[base + 1];
            snap_z[i] = self.mobs_io[base + 2];
        }

        let blend = 1.0 - (-8.0 * clamped_dt).exp();

        for i in 0..n {
            let base = i * MOB_STRIDE;
            let mut x = self.mobs_io[base];
            let mut y = self.mobs_io[base + 1];
            let mut z = self.mobs_io[base + 2];
            let mut vx = self.mobs_io[base + 3];
            let mut vy = self.mobs_io[base + 4];
            let mut vz = self.mobs_io[base + 5];
            let mut target_vx = self.mobs_io[base + 6];
            let mut target_vz = self.mobs_io[base + 7];
            let flags = self.mobs_io[base + 8] as u32;
            let max_safe_drop = (self.mobs_io[base + 9].round() as i32).clamp(1, 12);
            let idle_time = self.mobs_io[base + 10];
            let mut wander_yaw = self.mobs_io[base + 11];
            let mut panic_yaw = self.mobs_io[base + 12];
            let mut strafe_sign = self.mobs_io[base + 13];

            let is_hovering = (flags & MOB_FLAG_HOVERING) != 0;
            let is_dolphin = (flags & MOB_FLAG_DOLPHIN) != 0;
            let is_guardian = (flags & MOB_FLAG_GUARDIAN) != 0;
            let is_wither = (flags & MOB_FLAG_WITHER) != 0;
            let is_chicken = (flags & MOB_FLAG_CHICKEN) != 0;
            let is_spider = (flags & MOB_FLAG_SPIDER) != 0;
            let can_aggro = (flags & MOB_FLAG_CAN_AGGRO) != 0;

            // Soft herd separation (exact parity with accumulateMobSeparation)
            if !is_hovering && snap_n > 1 && i < snap_n {
                let min_dist = 1.05f32;
                let min_dist_sq = min_dist * min_dist;
                let push_strength = 1.85f32;
                let mut sep_x = 0.0f32;
                let mut sep_z = 0.0f32;
                for j in 0..snap_n {
                    if j == i || (snap_y[j] - y).abs() > 1.5 {
                        continue;
                    }
                    let dx = x - snap_x[j];
                    let dz = z - snap_z[j];
                    let d2 = dx * dx + dz * dz;
                    if d2 > 1e-6 && d2 < min_dist_sq {
                        let d = d2.sqrt();
                        let push = ((min_dist - d) / min_dist) * push_strength;
                        sep_x += (dx / d) * push;
                        sep_z += (dz / d) * push;
                    }
                }
                target_vx += sep_x;
                target_vz += sep_z;
            }

            vx += (target_vx - vx) * blend;
            vz += (target_vz - vz) * blend;

            if is_dolphin || is_guardian {
                let swim_target_y = if is_dolphin {
                    18.6 + (idle_time * 2.4).sin() * 0.8
                } else {
                    15.8 + (idle_time * 1.5).sin() * 1.1
                };
                vy = (swim_target_y - y) * 2.4;
            } else if is_hovering {
                let hover_y = 24.5_f32.max(player_y + if is_wither { 2.2 } else { 1.1 });
                vy = (hover_y - y) * 2.5;
            } else {
                let g = if is_chicken && vy < 0.0 { 11.0 } else { 26.0 };
                vy -= g * clamped_dt;
            }

            let nx = x + vx * clamped_dt;
            let nz = z + vz * clamped_dt;
            let step_safe = is_hovering || self.is_step_safe_for_mob(nx, y, nz, max_safe_drop);
            let blocked_by_wall = !is_hovering
                && self.is_solid(self.get_block(nx.floor() as i32, (y + 0.2).floor() as i32, nz.floor() as i32));

            if step_safe {
                x = nx;
                z = nz;
            } else if blocked_by_wall && is_spider && can_aggro {
                vy = 4.2;
            } else if blocked_by_wall {
                let can_step_up = !self.is_solid(self.get_block(
                    nx.floor() as i32,
                    (y + 1.2).floor() as i32,
                    nz.floor() as i32,
                )) && !self.is_solid(self.get_block(
                    nx.floor() as i32,
                    (y + 2.1).floor() as i32,
                    nz.floor() as i32,
                ));
                if can_step_up && vy.abs() < 0.5 {
                    vy = 8.4;
                } else {
                    wander_yaw += std::f32::consts::PI * 0.72;
                    panic_yaw += std::f32::consts::PI * 0.65;
                    vx = 0.0;
                    vz = 0.0;
                }
            } else {
                wander_yaw += std::f32::consts::PI * 0.85;
                panic_yaw += std::f32::consts::PI * 0.85;
                strafe_sign = -strafe_sign;
                vx *= -0.25;
                vz *= -0.25;
            }

            let ny = y + vy * clamped_dt;
            if !is_hovering
                && vy <= 0.0
                && self.is_solid(self.get_block(x.floor() as i32, ny.floor() as i32, z.floor() as i32))
            {
                y = ny.floor() + 1.0;
                vy = 0.0;
            } else {
                y = ny.clamp(2.0, 44.0);
            }

            self.mobs_io[base] = x;
            self.mobs_io[base + 1] = y;
            self.mobs_io[base + 2] = z;
            self.mobs_io[base + 3] = vx;
            self.mobs_io[base + 4] = vy;
            self.mobs_io[base + 5] = vz;
            self.mobs_io[base + 11] = wander_yaw;
            self.mobs_io[base + 12] = panic_yaw;
            self.mobs_io[base + 13] = strafe_sign;
        }

        n as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_flat_store() -> LiveVoxelStore {
        let mut store = LiveVoxelStore::default();
        store.set_block_prop(0, 0, 0); // Air
        store.set_block_prop(1, 1, 0); // Solid stone
        store.set_block_prop(2, 2, 0); // Half slab (0.5)
        store.set_block_prop(3, 0, u32::from(PROP_WATER)); // Water
        store.set_block_prop(4, 1, u32::from(PROP_SLIME)); // Slime block

        // Fill y = 20 with solid stone across chunk (0, 0)
        for lz in 0..16 {
            for lx in 0..16 {
                store.chunk_upload_buf[(20 << 8) | (lz << 4) | lx] = 1;
            }
        }
        store.commit_chunk(0, 0);
        store
    }

    #[test]
    fn rust_live_physics_gravity_jump_and_slab_step_up() {
        let mut store = build_flat_store();
        // Place a 3-block slab walkway at x=5..=7, y=21, z=4
        for sx in 5..=7 {
            assert!(store.set_block(sx, 21, 4, 2));
        }

        // Start player standing on y=21.0 at (4.2, 21.0, 4.5) facing +X (yaw = -PI/2)
        store.physics_io = [0.0; PHYSICS_IO_LEN];
        store.physics_io[0] = 4.2;
        store.physics_io[1] = 21.0;
        store.physics_io[2] = 4.5;
        store.physics_io[6] = -std::f32::consts::FRAC_PI_2;
        store.physics_io[8] = 1.0; // onGround
        store.physics_io[19] = 21.0; // fallStartY
        store.physics_io[24] = 1.0; // forward = 1
        store.physics_io[31] = 1.0; // speedMult = 1
        store.physics_io[36] = 1.0 / 60.0;

        for _ in 0..24 {
            store.step_player_physics();
        }
        assert!(store.physics_io[0] > 5.0, "player should walk onto slab, x={}", store.physics_io[0]);
        assert!(
            (store.physics_io[1] - 21.5).abs() < 0.05,
            "player should auto-step onto 0.5 slab, y={}",
            store.physics_io[1]
        );
        assert!(store.physics_steps == 24);
    }

    #[test]
    fn rust_live_raycast_and_mob_batch_step() {
        let mut store = build_flat_store();
        assert!(store.set_block(8, 22, 8, 1));

        // Raycast from (8.5, 22.5, 4.5) toward +Z
        let hit = store.raycast_voxel(8.5, 22.5, 4.5, 0.0, 0.0, 1.0, 6.0, false);
        assert_eq!(hit, 1);
        assert_eq!(store.raycast_out[0], 8.0);
        assert_eq!(store.raycast_out[1], 22.0);
        assert_eq!(store.raycast_out[2], 8.0);
        assert_eq!(store.raycast_out[5], -1.0);
        assert_eq!(store.raycast_out[6], 1.0);

        // Batched mob stepping: 2 close mobs should separate and settle on floor y=21
        let _ = store.ensure_mobs_capacity(2);
        // Mob 0 at (4.0, 22.0, 4.0)
        store.mobs_io[0] = 4.0;
        store.mobs_io[1] = 22.0;
        store.mobs_io[2] = 4.0;
        store.mobs_io[9] = 3.0;
        // Mob 1 at (4.3, 22.0, 4.0)
        store.mobs_io[16] = 4.3;
        store.mobs_io[17] = 22.0;
        store.mobs_io[18] = 4.0;
        store.mobs_io[25] = 3.0;

        for _ in 0..40 {
            assert_eq!(store.step_mobs_batch(2, 1.0 / 60.0, 21.0), 2);
        }
        let dist_after = (store.mobs_io[16] - store.mobs_io[0]).abs();
        assert!(dist_after > 0.45, "mobs should separate cleanly, dist={dist_after}");
        assert!((store.mobs_io[1] - 21.0).abs() < 0.05, "mob 0 should land on floor y=21");
    }
}
