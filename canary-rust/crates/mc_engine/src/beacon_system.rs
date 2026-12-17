//! Pure Rust Beacon sky-beam manager: pyramid tier validation, effect color mapping,
//! beam rotation animation, periodic aura scanning, and regeneration healing ticks.
//! Ported 1:1 from `src/engine/systems/beaconSystem.ts`.

use std::collections::BTreeMap;

use mc_gameplay::beacon::{
    BeaconEffectId, compute_beacon_pyramid_tier, get_beacon_radius, has_beacon_sky_access,
};
use mc_gameplay::block_id::{BlockId, is_block_solid};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BeaconBeamRecord {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub effect: Option<BeaconEffectId>,
    pub visible: bool,
    pub beam_color_hex: u32,
    pub inner_rot_y: f64,
    pub outer_rot_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SerializedBeacon {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub effect: Option<BeaconEffectId>,
}

#[derive(Debug, Clone, Default)]
pub struct BeaconSystem {
    beams: BTreeMap<(i32, i32, i32), BeaconBeamRecord>,
    scan_accum: f64,
    regen_accum: f64,
    pub active_aura: Option<BeaconEffectId>,
}

impl BeaconSystem {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub const fn color_hex_for_effect(effect: Option<BeaconEffectId>) -> u32 {
        match effect {
            Some(BeaconEffectId::Speed) => 0x38bdf8,
            Some(BeaconEffectId::Haste) => 0xfacc15,
            Some(BeaconEffectId::JumpBoost) => 0x4ade80,
            Some(BeaconEffectId::Regeneration) => 0xf472b6,
            None => 0x99f6e4,
        }
    }

    #[must_use]
    pub fn effect_at(&self, x: i32, y: i32, z: i32) -> Option<BeaconEffectId> {
        self.beams.get(&(x, y, z)).and_then(|b| b.effect)
    }

    #[must_use]
    pub fn export_all(&self) -> Vec<SerializedBeacon> {
        self.beams
            .values()
            .map(|b| SerializedBeacon {
                x: b.x,
                y: b.y,
                z: b.z,
                effect: b.effect,
            })
            .collect()
    }

    #[must_use]
    pub fn beams(&self) -> &BTreeMap<(i32, i32, i32), BeaconBeamRecord> {
        &self.beams
    }

    pub fn sync_at<F>(
        &mut self,
        get_block: F,
        x: i32,
        y: i32,
        z: i32,
        override_effect: Option<Option<BeaconEffectId>>,
    ) where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let key = (x, y, z);
        if get_block(x, y, z) != BlockId::BEACON {
            self.beams.remove(&key);
            return;
        }
        let existing_effect = self.beams.get(&key).and_then(|b| b.effect);
        let effect = override_effect.unwrap_or(existing_effect);
        let tier = compute_beacon_pyramid_tier(&get_block, x, y, z);
        let sky_clear = has_beacon_sky_access(&get_block, is_block_solid, x, y, z, 64);
        let visible = sky_clear && tier >= 1;
        let beam_color_hex = Self::color_hex_for_effect(effect);

        self.beams
            .entry(key)
            .and_modify(|rec| {
                rec.effect = effect;
                rec.visible = visible;
                rec.beam_color_hex = beam_color_hex;
            })
            .or_insert(BeaconBeamRecord {
                x,
                y,
                z,
                effect,
                visible,
                beam_color_hex,
                inner_rot_y: 0.0,
                outer_rot_y: 0.0,
            });
    }

    pub fn refresh_near<F>(&mut self, get_block: F, px: i32, py: i32, pz: i32)
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let coords: Vec<(i32, i32, i32)> = self
            .beams
            .values()
            .filter(|b| {
                let in_column = b.x == px && b.z == pz && py > b.y;
                let in_pyramid = (b.x - px).abs() <= 4
                    && (b.z - pz).abs() <= 4
                    && py <= b.y
                    && py >= b.y - 4;
                in_column || in_pyramid
            })
            .map(|b| (b.x, b.y, b.z))
            .collect();
        for (bx, by, bz) in coords {
            self.sync_at(&get_block, bx, by, bz, None);
        }
    }

    pub fn clear(&mut self) {
        self.beams.clear();
        self.active_aura = None;
        self.scan_accum = 0.0;
        self.regen_accum = 0.0;
    }

    /// Rotates visible beacon beams, updates active aura, and returns HP to heal (0 or 1).
    pub fn update<F>(
        &mut self,
        dt: f64,
        active_play: bool,
        player_x: f64,
        player_z: f64,
        needs_heal: bool,
        get_block: F,
    ) -> u32
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        for b in self.beams.values_mut() {
            if !b.visible {
                continue;
            }
            b.inner_rot_y += dt * 1.4;
            b.outer_rot_y -= dt * 0.9;
        }

        self.scan_accum += dt;
        if self.scan_accum >= 0.65 {
            self.scan_accum = 0.0;
            let mut found = None;
            for b in self.beams.values() {
                if !b.visible {
                    continue;
                }
                let Some(eff) = b.effect else { continue };
                let tier = compute_beacon_pyramid_tier(&get_block, b.x, b.y, b.z);
                let radius = f64::from(get_beacon_radius(tier));
                if radius <= 0.0 {
                    continue;
                }
                let dist = (player_x - (f64::from(b.x) + 0.5))
                    .hypot(player_z - (f64::from(b.z) + 0.5));
                if dist <= radius {
                    found = Some(eff);
                    break;
                }
            }
            self.active_aura = found;
        }

        if active_play && self.active_aura == Some(BeaconEffectId::Regeneration) && needs_heal {
            self.regen_accum += dt;
            if self.regen_accum >= 2.2 {
                self.regen_accum = 0.0;
                return 1;
            }
        } else {
            self.regen_accum = 0.0;
        }
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_pyramid_and_ticks_regeneration_aura() {
        let world_fn = |x: i32, y: i32, z: i32| {
            if (x, y, z) == (0, 20, 0) {
                BlockId::BEACON
            } else if y == 19 && x.abs() <= 1 && z.abs() <= 1 {
                BlockId::IRON_BLOCK
            } else {
                BlockId::AIR
            }
        };
        let mut sys = BeaconSystem::new();
        sys.sync_at(world_fn, 0, 20, 0, Some(Some(BeaconEffectId::Regeneration)));
        assert!(sys.beams().get(&(0, 20, 0)).unwrap().visible);

        let _ = sys.update(0.7, true, 1.0, 1.0, true, world_fn);
        assert_eq!(sys.active_aura, Some(BeaconEffectId::Regeneration));
        assert_eq!(sys.update(2.2, true, 1.0, 1.0, true, world_fn), 1);
    }
}
