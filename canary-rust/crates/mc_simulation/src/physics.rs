//! Pure Rust player AABB physics: walking, sprinting, sprint-jump, coyote time, jump buffer,
//! slab/stair step-up, sneak ledge-guard, water/lava/cobweb/ladder/ice/soulsand, slime/hay/bed
//! fall mitigation, and Elytra gliding. Ported 1:1 from `src/game/physics.ts`.

use mc_gameplay::block_id::{BlockId, BlockShape, block_shape, is_block_solid};

use crate::end_dimension::{ElytraVelocity, step_elytra_glide};

pub const PLAYER_HALF_WIDTH: f64 = 0.3;
pub const PLAYER_HEIGHT: f64 = 1.8;
pub const PLAYER_EYE_HEIGHT: f64 = 1.62;
pub const GRAVITY: f64 = 28.0;
pub const JUMP_VELOCITY: f64 = 9.05;
pub const WALK_SPEED: f64 = 4.6;
pub const SPRINT_SPEED: f64 = 6.7;
pub const SNEAK_SPEED: f64 = 2.1;
pub const FLY_SPEED: f64 = 11.5;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlayerPhysicsState {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub on_ground: bool,
    pub in_water: bool,
    pub in_lava: bool,
    pub on_ladder: bool,
    pub head_in_water: bool,
    pub flying: bool,
    pub gliding: bool,
    pub sprinting: bool,
    pub sneaking: bool,
    pub coyote_timer: f64,
    pub jump_buffer_timer: f64,
    pub fall_start_y: f64,
    pub last_fall_damage: u32,
    pub last_step_up_delta: f64,
    pub swimming_sprint: bool,
    pub in_cobweb: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct MovementInput {
    pub forward: f64,
    pub strafe: f64,
    pub jump_held: bool,
    pub jump_just_pressed: bool,
    pub sprint: bool,
    pub sneak: bool,
    pub creative: bool,
    pub speed_multiplier: f64,
    pub fluid_current: Option<[f64; 3]>,
    pub wearing_elytra: bool,
}

#[must_use]
pub const fn create_initial_player_state(x: f64, y: f64, z: f64, yaw: f64) -> PlayerPhysicsState {
    PlayerPhysicsState {
        x,
        y,
        z,
        vx: 0.0,
        vy: 0.0,
        vz: 0.0,
        yaw,
        pitch: -0.08,
        on_ground: false,
        in_water: false,
        in_lava: false,
        on_ladder: false,
        head_in_water: false,
        flying: false,
        gliding: false,
        sprinting: false,
        sneaking: false,
        coyote_timer: 0.0,
        jump_buffer_timer: 0.0,
        fall_start_y: y,
        last_fall_damage: 0,
        last_step_up_delta: 0.0,
        swimming_sprint: false,
        in_cobweb: false,
    }
}

#[inline]
const fn get_solid_block_height(id: BlockId) -> f64 {
    if !is_block_solid(id) {
        return 0.0;
    }
    match block_shape(id) {
        BlockShape::Slab => 0.5,
        BlockShape::Enchant => 0.75,
        BlockShape::Fence => 1.35,
        _ => 1.0,
    }
}

#[inline]
#[must_use]
pub fn aabb_intersects_solid<F: Fn(i32, i32, i32) -> BlockId>(
    x: f64,
    y: f64,
    z: f64,
    get_block: &F,
) -> bool {
    let min_x = (x - PLAYER_HALF_WIDTH).floor() as i32;
    let max_x = (x + PLAYER_HALF_WIDTH).floor() as i32;
    let min_y = (y - 0.5).floor() as i32;
    let max_y = (y + PLAYER_HEIGHT - 0.001).floor() as i32;
    let min_z = (z - PLAYER_HALF_WIDTH).floor() as i32;
    let max_z = (z + PLAYER_HALF_WIDTH).floor() as i32;

    for by in min_y..=max_y {
        for bz in min_z..=max_z {
            for bx in min_x..=max_x {
                let h = get_solid_block_height(get_block(bx, by, bz));
                if h <= 0.0 {
                    continue;
                }
                let block_top = f64::from(by) + h;
                if block_top > y + 0.001 && f64::from(by) < y + PLAYER_HEIGHT - 0.001 {
                    return true;
                }
            }
        }
    }
    false
}

fn find_highest_floor_top<F: Fn(i32, i32, i32) -> BlockId>(
    x: f64,
    y: f64,
    z: f64,
    get_block: &F,
) -> f64 {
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
                let h = get_solid_block_height(get_block(bx, by, bz));
                if h <= 0.0 {
                    continue;
                }
                let top = f64::from(by) + h;
                if top > y + 0.001 && f64::from(by) < y + PLAYER_HEIGHT - 0.001
                    && (!found || top > highest)
                {
                    highest = top;
                    found = true;
                }
            }
        }
    }
    highest
}

#[inline]
#[must_use]
pub fn block_intersects_player(bx: i32, by: i32, bz: i32, px: f64, py: f64, pz: f64) -> bool {
    let (fx, fy, fz) = (f64::from(bx), f64::from(by), f64::from(bz));
    fx + 1.0 > px - PLAYER_HALF_WIDTH
        && fx < px + PLAYER_HALF_WIDTH
        && fy + 1.0 > py
        && fy < py + PLAYER_HEIGHT
        && fz + 1.0 > pz - PLAYER_HALF_WIDTH
        && fz < pz + PLAYER_HALF_WIDTH
}

#[inline]
#[must_use]
pub fn is_player_touching_lava<F: Fn(i32, i32, i32) -> BlockId>(
    x: f64,
    y: f64,
    z: f64,
    get_block: &F,
) -> bool {
    const OFFSETS: [f64; 4] = [0.02, 0.45, 0.95, 1.45];
    let r = PLAYER_HALF_WIDTH * 0.85;
    let min_x = (x - r).floor() as i32;
    let max_x = (x + r).floor() as i32;
    let min_z = (z - r).floor() as i32;
    let max_z = (z + r).floor() as i32;
    for off in OFFSETS {
        let by = (y + off).floor() as i32;
        for bx in min_x..=max_x {
            for bz in min_z..=max_z {
                if get_block(bx, by, bz) == BlockId::LAVA {
                    return true;
                }
            }
        }
    }
    false
}

fn has_support_below<F: Fn(i32, i32, i32) -> BlockId>(
    x: f64,
    y: f64,
    z: f64,
    get_block: &F,
) -> bool {
    let below_y = (y - 0.08).floor() as i32;
    let min_x = (x - PLAYER_HALF_WIDTH).floor() as i32;
    let max_x = (x + PLAYER_HALF_WIDTH).floor() as i32;
    let min_z = (z - PLAYER_HALF_WIDTH).floor() as i32;
    let max_z = (z + PLAYER_HALF_WIDTH).floor() as i32;
    for bz in min_z..=max_z {
        for bx in min_x..=max_x {
            if is_block_solid(get_block(bx, below_y, bz)) {
                return true;
            }
        }
    }
    false
}

pub fn step_player_physics<F: Fn(i32, i32, i32) -> BlockId>(
    state: &mut PlayerPhysicsState,
    input: &MovementInput,
    dt: f64,
    get_block: F,
) {
    let clamped_dt = dt.clamp(0.0, 0.05);
    state.last_fall_damage = 0;
    state.last_step_up_delta = 0.0;

    let fx = state.x.floor() as i32;
    let fz = state.z.floor() as i32;
    let feet_block = get_block(fx, (state.y + 0.15).floor() as i32, fz);
    let mid_block = get_block(fx, (state.y + 0.9).floor() as i32, fz);
    let eye_block = get_block(fx, (state.y + PLAYER_EYE_HEIGHT).floor() as i32, fz);
    let support_block = if state.on_ground {
        get_block(fx, (state.y - 0.12).floor() as i32, fz)
    } else {
        BlockId::AIR
    };

    state.in_water = feet_block == BlockId::WATER || mid_block == BlockId::WATER;
    state.in_lava = is_player_touching_lava(state.x, state.y, state.z, &get_block);
    state.on_ladder = feet_block == BlockId::LADDER || mid_block == BlockId::LADDER;
    state.head_in_water = eye_block == BlockId::WATER;
    state.in_cobweb = feet_block == BlockId::COBWEB || mid_block == BlockId::COBWEB;

    if !input.creative {
        state.flying = false;
    }

    if !input.wearing_elytra
        || state.flying
        || state.on_ground
        || state.in_water
        || state.in_lava
        || state.on_ladder
    {
        state.gliding = false;
    } else if !state.gliding && input.jump_just_pressed && state.coyote_timer <= 0.0 && state.vy < 3.0 {
        state.gliding = true;
        state.jump_buffer_timer = 0.0;
        if state.vx.hypot(state.vz) < 6.0 {
            state.vx = -state.yaw.sin() * 6.5;
            state.vz = -state.yaw.cos() * 6.5;
        }
    }

    if state.on_ground {
        state.coyote_timer = 0.1;
    } else {
        state.coyote_timer = (state.coyote_timer - clamped_dt).max(0.0);
    }
    if input.jump_just_pressed {
        state.jump_buffer_timer = 0.12;
    } else {
        state.jump_buffer_timer = (state.jump_buffer_timer - clamped_dt).max(0.0);
    }

    state.sneaking = input.sneak && !state.flying;
    let swimming_sprint =
        !state.flying && state.in_water && input.sprint && input.forward > 0.0 && !state.sneaking && !state.in_cobweb;
    state.swimming_sprint = swimming_sprint;
    state.sprinting = (input.sprint
        && input.forward > 0.0
        && !state.sneaking
        && !state.in_water
        && !state.in_lava
        && !state.in_cobweb)
        || swimming_sprint;

    let sin_yaw = state.yaw.sin();
    let cos_yaw = state.yaw.cos();
    let mut move_x = -sin_yaw * input.forward + cos_yaw * input.strafe;
    let mut move_z = -cos_yaw * input.forward - sin_yaw * input.strafe;
    let mag = move_x.hypot(move_z);
    if mag > 1e-4 {
        move_x /= mag;
        move_z /= mag;
    }

    let on_ice = state.on_ground && !state.flying && support_block == BlockId::ICE;
    let on_soul_sand = state.on_ground && !state.flying && support_block == BlockId::SOUL_SAND;
    let surface_mult = if state.in_cobweb {
        0.25
    } else if on_soul_sand {
        0.42
    } else if on_ice {
        1.12
    } else {
        1.0
    };

    let potion_boost = if input.speed_multiplier <= 0.0 {
        1.0
    } else {
        input.speed_multiplier.max(0.25)
    };
    let speed = if state.flying {
        FLY_SPEED * if input.sprint { 1.5 } else { 1.0 } * potion_boost
    } else if state.in_lava {
        WALK_SPEED * 0.45
    } else if state.in_water {
        WALK_SPEED * if swimming_sprint { 1.02 } else { 0.65 } * potion_boost * surface_mult
    } else {
        let base = if state.sneaking {
            SNEAK_SPEED
        } else if state.sprinting {
            SPRINT_SPEED
        } else {
            WALK_SPEED
        };
        base * potion_boost * surface_mult
    };

    if state.gliding {
        let next_vel = step_elytra_glide(
            ElytraVelocity { vx: state.vx, vy: state.vy, vz: state.vz },
            state.yaw,
            state.pitch,
            clamped_dt,
        );
        state.vx = next_vel.vx;
        state.vy = next_vel.vy;
        state.vz = next_vel.vz;
        if state.vy > -10.5 {
            state.fall_start_y = state.y;
        }
    } else {
        let flow = if !state.flying && (state.in_water || state.in_lava) {
            input.fluid_current
        } else {
            None
        };
        let target_vx = move_x * speed + flow.map_or(0.0, |f| f[0]);
        let target_vz = move_z * speed + flow.map_or(0.0, |f| f[2]);
        let accel = if state.in_cobweb {
            24.0
        } else if on_ice {
            2.6
        } else if state.on_ground || state.flying || state.on_ladder {
            18.0
        } else {
            6.5
        };
        let blend = 1.0 - (-accel * clamped_dt).exp();
        state.vx += (target_vx - state.vx) * blend;
        state.vz += (target_vz - state.vz) * blend;

        if state.flying {
            let mut target_vy = 0.0;
            if input.jump_held {
                target_vy += FLY_SPEED * 0.75;
            }
            if input.sneak {
                target_vy -= FLY_SPEED * 0.75;
            }
            state.vy += (target_vy - state.vy) * (1.0 - (-14.0 * clamped_dt).exp());
            state.fall_start_y = state.y;
        } else if state.in_cobweb {
            state.fall_start_y = state.y;
            let cobweb_vy = if input.jump_held { 1.2 } else { -1.05 };
            state.vy += (cobweb_vy - state.vy) * (1.0 - (-16.0 * clamped_dt).exp());
        } else if state.on_ladder {
            state.vy = if input.jump_held || input.forward > 0.25 {
                3.8
            } else if input.sneak {
                0.0
            } else if input.forward < -0.25 {
                -3.4
            } else {
                -1.2
            };
            state.fall_start_y = state.y;
        } else if state.in_water || state.in_lava {
            let grav_mult = if state.in_lava {
                0.25
            } else if swimming_sprint {
                0.08
            } else {
                0.28
            };
            state.vy -= GRAVITY * grav_mult * clamped_dt;
            if let Some(f) = flow
                && f[1] != 0.0
            {
                state.vy += f[1] * 4.5 * clamped_dt;
            }
            if swimming_sprint && state.head_in_water {
                let thrust = state.pitch.sin() * 4.4;
                state.vy += (thrust - state.vy) * (1.0 - (-7.0 * clamped_dt).exp());
            }
            if input.jump_held {
                let cap = if state.in_lava { 2.1 } else { 4.4 };
                let up = if state.in_lava { 12.0 } else { 18.0 };
                state.vy = (state.vy + up * clamped_dt).min(cap);
            } else if input.sneak && state.in_water {
                state.vy = (state.vy - 12.0 * clamped_dt).max(-4.2);
            }
            state.vy = state.vy.max(if state.in_lava { -2.6 } else { -4.5 });
            state.fall_start_y = state.y;
        } else {
            let triggered_jump = (state.jump_buffer_timer > 0.0 && state.coyote_timer > 0.0)
                || (input.jump_held && state.on_ground);
            if triggered_jump {
                state.vy = JUMP_VELOCITY;
                state.on_ground = false;
                state.coyote_timer = 0.0;
                state.jump_buffer_timer = 0.0;
                if state.sprinting && mag > 1e-4 {
                    state.vx += -sin_yaw * 1.65;
                    state.vz += -cos_yaw * 1.65;
                }
            }
            state.vy = (state.vy - GRAVITY * clamped_dt).max(-42.0);
        }
    }

    // X collision + slab step-up + sneak ledge guard
    let next_x = state.x + state.vx * clamped_dt;
    if !aabb_intersects_solid(next_x, state.y, state.z, &get_block) {
        if state.sneaking && state.on_ground && !has_support_below(next_x, state.y, state.z, &get_block) {
            state.vx = 0.0;
        } else {
            state.x = next_x;
        }
    } else if state.on_ground
        && !state.sneaking
        && !aabb_intersects_solid(next_x, state.y + 0.55, state.z, &get_block)
    {
        let prev_y = state.y;
        let step_top = find_highest_floor_top(next_x, state.y, state.z, &get_block);
        let target_y = step_top.max(prev_y + 0.01).min(prev_y + 0.55);
        state.x = next_x;
        state.y = target_y;
        state.last_step_up_delta += target_y - prev_y;
    } else {
        state.vx = 0.0;
    }

    // Z collision + slab step-up + sneak ledge guard
    let next_z = state.z + state.vz * clamped_dt;
    if !aabb_intersects_solid(state.x, state.y, next_z, &get_block) {
        if state.sneaking && state.on_ground && !has_support_below(state.x, state.y, next_z, &get_block) {
            state.vz = 0.0;
        } else {
            state.z = next_z;
        }
    } else if state.on_ground
        && !state.sneaking
        && !aabb_intersects_solid(state.x, state.y + 0.55, next_z, &get_block)
    {
        let prev_y = state.y;
        let step_top = find_highest_floor_top(state.x, state.y, next_z, &get_block);
        let target_y = step_top.max(prev_y + 0.01).min(prev_y + 0.55);
        state.z = next_z;
        state.y = target_y;
        state.last_step_up_delta += target_y - prev_y;
    } else {
        state.vz = 0.0;
    }

    // Y collision + Slime/HayBale/Bed fall handling
    let was_on_ground = state.on_ground;
    let next_y = state.y + state.vy * clamped_dt;
    if !aabb_intersects_solid(state.x, next_y, state.z, &get_block) {
        if was_on_ground && state.vy <= 0.0 {
            state.fall_start_y = state.y;
        } else if state.vy > 0.0 {
            state.fall_start_y = state.fall_start_y.max(next_y);
        }
        state.y = next_y;
        state.on_ground = false;
    } else {
        if state.vy < 0.0 {
            let prev_vy = state.vy;
            let floor_y = find_highest_floor_top(state.x, next_y, state.z, &get_block);
            state.y = floor_y;
            let landed = get_block(
                state.x.floor() as i32,
                (floor_y - 0.15).floor() as i32,
                state.z.floor() as i32,
            );
            if landed == BlockId::SLIME_BLOCK {
                state.fall_start_y = state.y;
                state.gliding = false;
                if !state.sneaking && prev_vy < -3.2 {
                    state.vy = (-prev_vy * 0.86).clamp(8.5, 18.5);
                    state.on_ground = false;
                    return;
                }
                state.on_ground = true;
                state.vy = 0.0;
                return;
            }
            if !was_on_ground
                && !input.creative
                && !state.in_water
                && !state.in_lava
                && !state.on_ladder
                && !state.gliding
                && !state.in_cobweb
            {
                let fall_dist = state.fall_start_y - state.y;
                if fall_dist > 3.5 {
                    let raw = (fall_dist - 3.0).floor();
                    state.last_fall_damage = if landed == BlockId::HAY_BALE {
                        (raw * 0.2).floor() as u32
                    } else if landed == BlockId::BED {
                        (raw * 0.5).floor() as u32
                    } else {
                        raw as u32
                    };
                }
            }
            if landed == BlockId::BED && !state.sneaking && prev_vy < -5.0 {
                state.fall_start_y = state.y;
                state.gliding = false;
                state.vy = (-prev_vy * 0.52).min(10.5);
                state.on_ground = false;
                return;
            }
            state.on_ground = true;
            state.gliding = false;
            state.fall_start_y = state.y;
        } else {
            state.y = (next_y + PLAYER_HEIGHT).floor() - PLAYER_HEIGHT - 0.001;
        }
        state.vy = 0.0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slime_block_bounces_without_fall_damage() {
        let mut st = create_initial_player_state(0.5, 15.0, 0.5, 0.0);
        st.fall_start_y = 20.0;
        st.vy = -12.0;
        let inp = MovementInput::default();
        for _ in 0..40 {
            step_player_physics(&mut st, &inp, 0.02, |_, y, _| {
                if y == 10 { BlockId::SLIME_BLOCK } else { BlockId::AIR }
            });
            if st.vy > 5.0 {
                break;
            }
        }
        assert_eq!(st.last_fall_damage, 0);
        assert!(st.vy > 5.0);
    }
}
