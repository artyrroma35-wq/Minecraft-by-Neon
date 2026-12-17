//! Pure Rust Blender-compatible glTF 2.0 (.glb) Ultra 3D Model registry,
//! articulated mob rig descriptor builder, and starter-clearing animated prop manager
//! (hovering Enchanting Table spellbook & crackling Campfire flames).
//! Ported 1:1 from `src/engine/systems/ultraModels.ts`.

use std::collections::BTreeSet;

use mc_simulation::ultra_assets::{
    ModelKind, ULTRA_3D_MODELS, UltraWorldPlacement, plan_spawn_ultra_props,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArticulatedMobGlbRig {
    pub model_id: &'static str,
    pub leg_count: usize,
    pub arm_count: usize,
    pub has_collar: bool,
    pub has_saddle: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PlacedMinecraftProp {
    pub placement: UltraWorldPlacement,
    pub position: [f64; 3],
    pub yaw_rad: f64,
    pub book_base_y: f64,
    pub book_y: f64,
    pub book_rot_y: f64,
    pub book_rot_z: f64,
    pub campfire_flame_scale_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UltraModelStats {
    pub enabled: bool,
    pub loaded: usize,
    pub total: usize,
    pub active_instances: usize,
}

#[derive(Debug, Clone)]
pub struct UltraModelSystem {
    loaded_templates: BTreeSet<&'static str>,
    pub props: Vec<PlacedMinecraftProp>,
    origin_x: f64,
    origin_z: f64,
    elapsed: f64,
    enabled: bool,
    in_overworld: bool,
}

impl Default for UltraModelSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl UltraModelSystem {
    #[must_use]
    pub fn new() -> Self {
        Self {
            loaded_templates: BTreeSet::new(),
            props: Vec::new(),
            origin_x: 0.0,
            origin_z: 0.0,
            elapsed: 0.0,
            enabled: true,
            in_overworld: true,
        }
    }

    #[must_use]
    pub fn stats(&self) -> UltraModelStats {
        UltraModelStats {
            enabled: self.enabled,
            loaded: self.loaded_templates.len(),
            total: ULTRA_3D_MODELS.len(),
            active_instances: self.props.len(),
        }
    }

    #[must_use]
    pub const fn is_enabled(&self) -> bool {
        self.enabled
    }

    #[must_use]
    pub fn has_template(&self, id: &str) -> bool {
        self.loaded_templates.contains(id)
    }

    pub fn register_loaded_template<F>(&mut self, id: &'static str, sample_ground_y: F)
    where
        F: Fn(i32, i32) -> i32,
    {
        self.loaded_templates.insert(id);
        if let Some(spec) = ULTRA_3D_MODELS.iter().find(|s| s.id == id)
            && spec.kind == ModelKind::Prop
        {
            self.spawn_missing_for_model(id, &sample_ground_y);
        }
    }

    #[must_use]
    pub fn build_articulated_mob_glb(&self, id: &'static str) -> Option<ArticulatedMobGlbRig> {
        if !self.has_template(id) {
            return None;
        }
        let (leg_count, arm_count, has_collar, has_saddle) = match id {
            "spider" => (8, 0, false, false),
            "wolf" => (4, 0, true, false),
            "horse" => (4, 0, false, true),
            "pig" | "sheep" | "cow" => (4, 0, false, false),
            "chicken" => (2, 0, false, false),
            _ => (2, 2, false, false),
        };
        Some(ArticulatedMobGlbRig {
            model_id: id,
            leg_count,
            arm_count,
            has_collar,
            has_saddle,
        })
    }

    pub fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
    }

    pub fn set_dimension_active(&mut self, is_overworld: bool) {
        self.in_overworld = is_overworld;
    }

    pub fn reanchor<F>(&mut self, origin_x: f64, origin_z: f64, sample_ground_y: F)
    where
        F: Fn(i32, i32) -> i32,
    {
        self.origin_x = origin_x;
        self.origin_z = origin_z;
        self.props.clear();
        for spec in ULTRA_3D_MODELS {
            if spec.kind == ModelKind::Prop && self.has_template(spec.id) {
                self.spawn_missing_for_model(spec.id, &sample_ground_y);
            }
        }
    }

    fn spawn_missing_for_model<F>(&mut self, id: &'static str, sample_ground_y: &F)
    where
        F: Fn(i32, i32) -> i32,
    {
        for placement in plan_spawn_ultra_props() {
            if placement.model_id != id {
                continue;
            }
            if self.props.iter().any(|p| p.placement.key == placement.key) {
                continue;
            }
            let ax = self.origin_x + f64::from(placement.offset_x);
            let az = self.origin_z + f64::from(placement.offset_z);
            let gy = f64::from(sample_ground_y(ax.floor() as i32, az.floor() as i32)) + 1.0;
            self.props.push(PlacedMinecraftProp {
                yaw_rad: f64::from(placement.yaw_rad),
                placement,
                position: [ax, gy, az],
                book_base_y: 1.16,
                book_y: 1.16,
                book_rot_y: 0.0,
                book_rot_z: 0.0,
                campfire_flame_scale_y: 1.0,
            });
        }
    }

    pub fn update(&mut self, dt: f64) {
        if !self.enabled || !self.in_overworld || self.props.is_empty() {
            return;
        }
        self.elapsed += dt;
        for prop in &mut self.props {
            if prop.placement.model_id == "prop_enchanting_table" {
                prop.book_y = prop.book_base_y + (self.elapsed * 2.4).sin() * 0.085;
                prop.book_rot_y = self.elapsed * 0.95;
                prop.book_rot_z = (self.elapsed * 1.6).sin() * 0.06;
            }
            if prop.placement.model_id == "prop_campfire" {
                prop.campfire_flame_scale_y = 1.0
                    + (self.elapsed * 11.5).sin() * 0.045
                    + (self.elapsed * 19.0).sin() * 0.025;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spawns_and_animates_ultra_props_and_mob_rigs() {
        let mut sys = UltraModelSystem::new();
        sys.register_loaded_template("prop_enchanting_table", |_, _| 20);
        sys.register_loaded_template("wolf", |_, _| 20);
        assert_eq!(sys.stats().loaded, 2);
        assert!(!sys.props.is_empty());

        sys.update(0.5);
        assert!(sys.props[0].book_rot_y > 0.0);

        let wolf_rig = sys.build_articulated_mob_glb("wolf").unwrap();
        assert_eq!(wolf_rig.leg_count, 4);
        assert!(wolf_rig.has_collar);
    }
}
