//! Port of `src/game/rails.ts`.
//!
//! Automatic 10-way rail topology solver (straight, 90° curves, 45° slopes) and
//! full Minecart track-following physics with powered-rail boost, slope gravity,
//! centerline snapping, and off-rail coasting friction.

use std::f64::consts::FRAC_1_SQRT_2;

use crate::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RailTopology {
    Ns,
    Ew,
    SlopeN,
    SlopeS,
    SlopeE,
    SlopeW,
    CurveNe,
    CurveNw,
    CurveSe,
    CurveSw,
}

#[must_use]
#[inline(always)]
pub const fn is_rail_block(id: BlockId) -> bool {
    matches!(id, BlockId::RAIL | BlockId::POWERED_RAIL)
}

/// Resolves automatic rail alignment, curves, and 45-degree slopes from neighboring voxels.
#[must_use]
pub fn compute_rail_topology<G>(mut get_block: G, x: i32, y: i32, z: i32) -> RailTopology
where
    G: FnMut(i32, i32, i32) -> BlockId,
{
    if is_rail_block(get_block(x, y + 1, z - 1)) {
        return RailTopology::SlopeN;
    }
    if is_rail_block(get_block(x, y + 1, z + 1)) {
        return RailTopology::SlopeS;
    }
    if is_rail_block(get_block(x + 1, y + 1, z)) {
        return RailTopology::SlopeE;
    }
    if is_rail_block(get_block(x - 1, y + 1, z)) {
        return RailTopology::SlopeW;
    }

    let has_n = is_rail_block(get_block(x, y, z - 1)) || is_rail_block(get_block(x, y - 1, z - 1));
    let has_s = is_rail_block(get_block(x, y, z + 1)) || is_rail_block(get_block(x, y - 1, z + 1));
    let has_e = is_rail_block(get_block(x + 1, y, z)) || is_rail_block(get_block(x + 1, y - 1, z));
    let has_w = is_rail_block(get_block(x - 1, y, z)) || is_rail_block(get_block(x - 1, y - 1, z));

    if has_n && has_e && !has_s && !has_w {
        return RailTopology::CurveNe;
    }
    if has_n && has_w && !has_s && !has_e {
        return RailTopology::CurveNw;
    }
    if has_s && has_e && !has_n && !has_w {
        return RailTopology::CurveSe;
    }
    if has_s && has_w && !has_n && !has_e {
        return RailTopology::CurveSw;
    }

    if (has_e || has_w) && !(has_n || has_s) {
        return RailTopology::Ew;
    }
    RailTopology::Ns
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MinecartPhysicsState {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vz: f64,
    pub yaw: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MinecartStepResult {
    pub on_rail: bool,
    pub on_powered_rail: bool,
    pub speed: f64,
}

/// Pure Minecart track-following physics step.
pub fn step_minecart_on_rails<G>(
    cart: &mut MinecartPhysicsState,
    mut get_block: G,
    throttle: f64,
    look_yaw: f64,
    dt: f64,
) -> MinecartStepResult
where
    G: FnMut(i32, i32, i32) -> BlockId,
{
    let safe_dt = dt.clamp(0.001, 0.05);
    let bx = cart.x.floor() as i32;
    let mut by = (cart.y + 0.25).floor() as i32;
    let bz = cart.z.floor() as i32;

    let mut rail_id = get_block(bx, by, bz);
    if !is_rail_block(rail_id) {
        if is_rail_block(get_block(bx, by - 1, bz)) {
            by -= 1;
            rail_id = get_block(bx, by, bz);
        } else if is_rail_block(get_block(bx, by + 1, bz)) {
            by += 1;
            rail_id = get_block(bx, by, bz);
        }
    }

    if !is_rail_block(rail_id) {
        let drag = (-6.5 * safe_dt).exp();
        cart.vx *= drag;
        cart.vz *= drag;
        cart.x += cart.vx * safe_dt;
        cart.z += cart.vz * safe_dt;
        return MinecartStepResult {
            on_rail: false,
            on_powered_rail: false,
            speed: cart.vx.hypot(cart.vz),
        };
    }

    let topo = compute_rail_topology(&mut get_block, bx, by, bz);
    let on_powered_rail = rail_id == BlockId::POWERED_RAIL;
    let cx = f64::from(bx) + 0.5;
    let cz = f64::from(bz) + 0.5;
    let lx = cart.x - f64::from(bx);
    let lz = cart.z - f64::from(bz);

    let (ax, az) = match topo {
        RailTopology::Ew | RailTopology::SlopeE | RailTopology::SlopeW => (1.0, 0.0),
        RailTopology::CurveNe | RailTopology::CurveSw => (FRAC_1_SQRT_2, FRAC_1_SQRT_2),
        RailTopology::CurveNw | RailTopology::CurveSe => (FRAC_1_SQRT_2, -FRAC_1_SQRT_2),
        RailTopology::Ns | RailTopology::SlopeN | RailTopology::SlopeS => (0.0, 1.0),
    };

    let prev_speed = cart.vx.hypot(cart.vz);
    let mut signed_speed = cart.vx * ax + cart.vz * az;
    if prev_speed > 0.15 {
        let sign = if signed_speed >= 0.0 { 1.0 } else { -1.0 };
        signed_speed = sign * prev_speed;
    }

    if throttle.abs() > 0.01 {
        let look_x = -look_yaw.sin();
        let look_z = -look_yaw.cos();
        let align = look_x * ax + look_z * az;
        let dir = if align >= 0.0 { 1.0 } else { -1.0 };
        signed_speed += throttle * dir * 11.5 * safe_dt;
    }

    let slope_accel = 6.2 * safe_dt;
    match topo {
        RailTopology::SlopeN => signed_speed += slope_accel,
        RailTopology::SlopeS => signed_speed -= slope_accel,
        RailTopology::SlopeE => signed_speed -= slope_accel,
        RailTopology::SlopeW => signed_speed += slope_accel,
        _ => {}
    }

    if on_powered_rail {
        let mut dir = if signed_speed >= 0.0 { 1.0 } else { -1.0 };
        if signed_speed.abs() < 0.25 {
            let look_x = -look_yaw.sin();
            let look_z = -look_yaw.cos();
            dir = if look_x * ax + look_z * az >= 0.0 {
                1.0
            } else {
                -1.0
            };
        }
        signed_speed += dir * 18.0 * safe_dt;
    } else {
        signed_speed *= (-0.55 * safe_dt).exp();
    }

    let max_speed = if on_powered_rail { 13.5 } else { 10.5 };
    signed_speed = signed_speed.clamp(-max_speed, max_speed);

    cart.vx = ax * signed_speed;
    cart.vz = az * signed_speed;
    cart.x += cart.vx * safe_dt;
    cart.z += cart.vz * safe_dt;

    let snap = 1.0 - (-14.0 * safe_dt).exp();
    match topo {
        RailTopology::Ns | RailTopology::SlopeN | RailTopology::SlopeS => {
            cart.x += (cx - cart.x) * snap;
        }
        RailTopology::Ew | RailTopology::SlopeE | RailTopology::SlopeW => {
            cart.z += (cz - cart.z) * snap;
        }
        _ => {}
    }

    let base_y = f64::from(by) + 0.08;
    cart.y = match topo {
        RailTopology::SlopeN => base_y + (1.0 - lz.clamp(0.0, 1.0)),
        RailTopology::SlopeS => base_y + lz.clamp(0.0, 1.0),
        RailTopology::SlopeE => base_y + lx.clamp(0.0, 1.0),
        RailTopology::SlopeW => base_y + (1.0 - lx.clamp(0.0, 1.0)),
        _ => base_y,
    };

    if signed_speed.abs() > 0.12 {
        cart.yaw = cart.vx.atan2(cart.vz);
    }

    MinecartStepResult {
        on_rail: true,
        on_powered_rail,
        speed: signed_speed.abs(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solves_curves_slopes_and_boosts_on_powered_rails() {
        let curve = compute_rail_topology(
            |x, y, z| {
                if y == 10 && ((x == 0 && z == -1) || (x == 1 && z == 0)) {
                    BlockId::RAIL
                } else {
                    BlockId::AIR
                }
            },
            0,
            10,
            0,
        );
        assert_eq!(curve, RailTopology::CurveNe);

        let mut cart = MinecartPhysicsState {
            x: 0.2,
            y: 10.0,
            z: 0.5,
            vx: 0.0,
            vz: 0.0,
            yaw: 0.0,
        };
        let mut last = MinecartStepResult {
            on_rail: false,
            on_powered_rail: false,
            speed: 0.0,
        };
        for _ in 0..40 {
            last = step_minecart_on_rails(
                &mut cart,
                |x, y, _| if y == 10 && x == 0 { BlockId::POWERED_RAIL } else { BlockId::AIR },
                0.0,
                0.0,
                0.05,
            );
        }
        assert!(last.on_rail && last.on_powered_rail);
        assert!(last.speed > 10.0);
        assert!((cart.x - 0.5).abs() < 0.01);
    }
}
