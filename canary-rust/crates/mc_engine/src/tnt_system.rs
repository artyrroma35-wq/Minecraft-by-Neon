//! Pure Rust primed TNT entity manager: vertical bounce physics, pulsing fuse flash,
//! spark particle cues, and detonation triggers.
//! Ported 1:1 from `src/engine/systems/tntSystem.ts`.

use mc_gameplay::block_id::{BlockId, is_block_solid};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PrimedTnt {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vy: f64,
    pub fuse: f64,
    pub pulse_scale: f64,
    pub flash_white: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TntDetonation {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub radius: f64,
}

#[derive(Debug, Clone, Default)]
pub struct TntSystem {
    pub active: Vec<PrimedTnt>,
}

impl TntSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self { active: Vec::new() }
    }

    pub fn ignite(&mut self, bx: i32, by: i32, bz: i32, fuse_seconds: f64) -> PrimedTnt {
        let rec = PrimedTnt {
            x: f64::from(bx) + 0.5,
            y: f64::from(by) + 0.5,
            z: f64::from(bz) + 0.5,
            vy: 3.4,
            fuse: fuse_seconds,
            pulse_scale: 1.0,
            flash_white: false,
        };
        self.active.push(rec);
        rec
    }

    pub fn update<F>(&mut self, dt: f64, get_block: F) -> Vec<TntDetonation>
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut detonations = Vec::new();
        let mut i = self.active.len();
        while i > 0 {
            i -= 1;
            let t = &mut self.active[i];
            t.fuse -= dt;
            t.vy -= 22.0 * dt;
            let ny = t.y + t.vy * dt;
            if t.vy < 0.0
                && is_block_solid(get_block(
                    t.x.floor() as i32,
                    (ny - 0.48).floor() as i32,
                    t.z.floor() as i32,
                ))
            {
                t.y = (ny - 0.48).floor() + 1.48;
                t.vy = 0.0;
            } else {
                t.y = ny.max(1.5);
            }

            t.pulse_scale = 1.0 + (t.fuse * 26.0).sin() * 0.08 + (0.45 - t.fuse).max(0.0) * 0.3;
            t.flash_white = (t.fuse * 22.0).sin() > 0.0;

            if t.fuse <= 0.0 {
                let removed = self.active.remove(i);
                detonations.push(TntDetonation {
                    x: removed.x,
                    y: removed.y,
                    z: removed.z,
                    radius: 3.6,
                });
            }
        }
        detonations
    }

    pub fn clear(&mut self) {
        self.active.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounces_and_detonates_when_fuse_expires() {
        let mut sys = TntSystem::new();
        sys.ignite(3, 21, 4, 0.25);
        let d1 = sys.update(0.15, |_, y, _| if y < 21 { BlockId::STONE } else { BlockId::AIR });
        assert!(d1.is_empty());
        assert_eq!(sys.active.len(), 1);
        let d2 = sys.update(0.15, |_, y, _| if y < 21 { BlockId::STONE } else { BlockId::AIR });
        assert_eq!(d2.len(), 1);
        assert!((d2[0].radius - 3.6).abs() < 1e-6);
        assert!(sys.active.is_empty());
    }
}
