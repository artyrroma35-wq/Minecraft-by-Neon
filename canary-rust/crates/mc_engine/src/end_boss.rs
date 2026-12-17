//! Pure Rust articulated 3D scene-graph & raycast hit-testing for The End Boss encounter
//! (Ender Dragon rig kinematics, 6 floating End Crystals, heal beam, breath orbs, acid clouds,
//! celebration firework rockets, and thrown Eyes of Ender).
//! Ported 1:1 from `src/engine/endBoss.ts`.

use mc_simulation::end_dimension::{EndCrystalState, EnderDragonPhase, EnderDragonState};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DragonBreathOrb {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub ttl: f64,
    pub rot_x: f64,
    pub rot_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DragonAcidCloud {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub radius: f64,
    pub ttl: f64,
    pub opacity: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FireworkRocketEntity {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub fuse: f64,
    pub colors: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ThrownEyeEntity {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub target_x: f64,
    pub target_z: f64,
    pub ttl: f64,
    pub rot_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CrystalRigTransform {
    pub id: usize,
    pub visible: bool,
    pub position: [f64; 3],
    pub outer_frame_rot: [f64; 3],
    pub inner_core_rot: [f64; 3],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HealBeamTransform {
    pub visible: bool,
    pub midpoint: [f64; 3],
    pub direction: [f64; 3],
    pub length: f64,
    pub radial_scale: f64,
    pub opacity: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DragonRigPose {
    pub visible: bool,
    pub position: [f64; 3],
    pub pitch: f64,
    pub yaw: f64,
    pub bank_roll: f64,
    pub left_inner_wing_z: f64,
    pub left_outer_wing_z: f64,
    pub right_inner_wing_z: f64,
    pub right_outer_wing_z: f64,
    pub jaw_pitch_x: f64,
    pub neck_pitch_x: f64,
    pub tail_rot_x: [f64; 5],
    pub tail_rot_y: [f64; 5],
    pub hit_flash_emissive: u32,
    pub hit_flash_intensity: f32,
    pub death_beams_visible: bool,
    pub death_beams_rot_x: f64,
    pub death_beams_rot_y: f64,
}

impl Default for DragonRigPose {
    fn default() -> Self {
        Self {
            visible: false,
            position: [0.0; 3],
            pitch: 0.0,
            yaw: 0.0,
            bank_roll: 0.0,
            left_inner_wing_z: 0.0,
            left_outer_wing_z: 0.0,
            right_inner_wing_z: 0.0,
            right_outer_wing_z: 0.0,
            jaw_pitch_x: 0.0,
            neck_pitch_x: 0.0,
            tail_rot_x: [0.0; 5],
            tail_rot_y: [0.0; 5],
            hit_flash_emissive: 0x000000,
            hit_flash_intensity: 0.0,
            death_beams_visible: false,
            death_beams_rot_x: 0.0,
            death_beams_rot_y: 0.0,
        }
    }
}

#[derive(Debug, Clone)]
pub struct EndBossRenderer {
    pub visible: bool,
    pub dragon_pose: DragonRigPose,
    pub crystals: Vec<CrystalRigTransform>,
    pub heal_beam: HealBeamTransform,
    pub breath_orbs: Vec<DragonBreathOrb>,
    pub acid_clouds: Vec<DragonAcidCloud>,
    pub fireworks: Vec<FireworkRocketEntity>,
    pub thrown_eyes: Vec<ThrownEyeEntity>,
}

impl Default for EndBossRenderer {
    fn default() -> Self {
        Self::new()
    }
}

impl EndBossRenderer {
    #[must_use]
    pub fn new() -> Self {
        Self {
            visible: false,
            dragon_pose: DragonRigPose::default(),
            crystals: Vec::with_capacity(6),
            heal_beam: HealBeamTransform {
                visible: false,
                midpoint: [0.0; 3],
                direction: [0.0, 1.0, 0.0],
                length: 0.0,
                radial_scale: 1.0,
                opacity: 0.78,
            },
            breath_orbs: Vec::new(),
            acid_clouds: Vec::new(),
            fireworks: Vec::new(),
            thrown_eyes: Vec::new(),
        }
    }

    pub fn sync_crystals(&mut self, crystal_states: &[EndCrystalState]) {
        if self.crystals.len() != crystal_states.len() {
            self.crystals = crystal_states
                .iter()
                .map(|c| CrystalRigTransform {
                    id: c.id,
                    visible: c.alive,
                    position: [c.x, c.y, c.z],
                    outer_frame_rot: [0.0; 3],
                    inner_core_rot: [0.0; 3],
                })
                .collect();
        }
        for (rig, st) in self.crystals.iter_mut().zip(crystal_states.iter()) {
            rig.id = st.id;
            rig.visible = st.alive;
            if !st.alive {
                continue;
            }
            let bob = (st.spin_phase * 1.4).sin() * 0.22;
            rig.position = [st.x, st.y + bob, st.z];
            rig.outer_frame_rot = [
                st.spin_phase * 0.85,
                st.spin_phase * 1.1,
                st.spin_phase * 0.45,
            ];
            rig.inner_core_rot = [-st.spin_phase * 1.3, st.spin_phase * 1.7, 0.0];
        }
    }

    pub fn sync_dragon(&mut self, state: &EnderDragonState, visible: bool) {
        self.visible = visible;
        if !visible {
            return;
        }
        self.sync_crystals(&state.crystals);

        if state.phase == EnderDragonPhase::Dead {
            self.dragon_pose.visible = false;
            self.heal_beam.visible = false;
            return;
        }

        self.dragon_pose.visible = true;
        self.dragon_pose.position = [state.x, state.y, state.z];
        self.dragon_pose.pitch = state.pitch;
        self.dragon_pose.yaw = state.yaw;
        self.dragon_pose.bank_roll = state.bank_roll;

        let flap = state.wing_phase.sin();
        let outer_flap = (state.wing_phase - 0.65).sin();
        self.dragon_pose.left_inner_wing_z = -flap * 0.48;
        self.dragon_pose.left_outer_wing_z = -outer_flap * 0.42;
        self.dragon_pose.right_inner_wing_z = flap * 0.48;
        self.dragon_pose.right_outer_wing_z = outer_flap * 0.42;

        let jaw_open = match state.phase {
            EnderDragonPhase::Perch => 0.35 + (state.wing_phase * 2.5).sin() * 0.1,
            EnderDragonPhase::Strafe => 0.24,
            _ => 0.08,
        };
        self.dragon_pose.jaw_pitch_x = -jaw_open;
        self.dragon_pose.neck_pitch_x = (state.wing_phase * 0.8).sin() * 0.08;

        for i in 0..5 {
            let fi = i as f64;
            self.dragon_pose.tail_rot_x[i] = (state.wing_phase - fi * 0.55).sin() * 0.12;
            self.dragon_pose.tail_rot_y[i] = (state.wing_phase * 0.5 - fi * 0.45).cos() * 0.1;
        }

        let flashing = state.hit_flash > 0.0;
        self.dragon_pose.hit_flash_emissive = if flashing { 0xef4444 } else { 0x000000 };
        self.dragon_pose.hit_flash_intensity = if flashing { 0.85 } else { 0.0 };

        self.dragon_pose.death_beams_visible = state.phase == EnderDragonPhase::Dying;
        if state.phase == EnderDragonPhase::Dying {
            self.dragon_pose.death_beams_rot_y += 0.04;
            self.dragon_pose.death_beams_rot_x += 0.02;
        }

        let heal_crystal = state.healing_crystal_id.and_then(|id| {
            state.crystals.iter().find(|c| c.id == id && c.alive)
        });
        if let Some(c) = heal_crystal.filter(|_| state.phase != EnderDragonPhase::Dying) {
            let start = [c.x, c.y + 0.2, c.z];
            let end = [state.x, state.y, state.z];
            let dx = end[0] - start[0];
            let dy = end[1] - start[1];
            let dz = end[2] - start[2];
            let len = (dx * dx + dy * dy + dz * dz).sqrt();
            self.heal_beam.visible = len > 0.5;
            self.heal_beam.midpoint = [
                (start[0] + end[0]) * 0.5,
                (start[1] + end[1]) * 0.5,
                (start[2] + end[2]) * 0.5,
            ];
            self.heal_beam.direction = if len > 1e-6 {
                [dx / len, dy / len, dz / len]
            } else {
                [0.0, 1.0, 0.0]
            };
            self.heal_beam.length = len;
            self.heal_beam.radial_scale = 1.0 + (state.wing_phase * 3.0).sin() * 0.18;
            self.heal_beam.opacity = 0.62 + (state.wing_phase * 4.0).sin() * 0.22;
        } else {
            self.heal_beam.visible = false;
        }
    }

    #[must_use]
    pub fn raycast_crystal(
        state: &EnderDragonState,
        origin: [f64; 3],
        dir: [f64; 3],
        max_dist: f64,
    ) -> Option<usize> {
        let mut best_id = None;
        let mut best_dist = max_dist;
        let hit_radius_sq = 1.45 * 1.45;
        for c in &state.crystals {
            if !c.alive {
                continue;
            }
            let oc_x = c.x - origin[0];
            let oc_y = c.y - origin[1];
            let oc_z = c.z - origin[2];
            let proj = oc_x * dir[0] + oc_y * dir[1] + oc_z * dir[2];
            if proj < 0.0 || proj > best_dist {
                continue;
            }
            let perp_sq = oc_x * oc_x + oc_y * oc_y + oc_z * oc_z - proj * proj;
            if perp_sq <= hit_radius_sq {
                best_dist = proj;
                best_id = Some(c.id);
            }
        }
        best_id
    }

    #[must_use]
    pub fn raycast_dragon(
        state: &EnderDragonState,
        origin: [f64; 3],
        dir: [f64; 3],
        max_dist: f64,
    ) -> bool {
        if state.phase == EnderDragonPhase::Dying || state.phase == EnderDragonPhase::Dead {
            return false;
        }
        let hit_radius_sq = 3.4 * 3.4;
        let oc_x = state.x - origin[0];
        let oc_y = state.y - origin[1];
        let oc_z = state.z - origin[2];
        let proj = oc_x * dir[0] + oc_y * dir[1] + oc_z * dir[2];
        if proj < 0.0 || proj > max_dist {
            return false;
        }
        let perp_sq = oc_x * oc_x + oc_y * oc_y + oc_z * oc_z - proj * proj;
        perp_sq <= hit_radius_sq
    }

    pub fn spawn_breath_orb(&mut self, x: f64, y: f64, z: f64, vx: f64, vy: f64, vz: f64) {
        self.breath_orbs.push(DragonBreathOrb {
            x,
            y,
            z,
            vx,
            vy,
            vz,
            ttl: 5.5,
            rot_x: 0.0,
            rot_y: 0.0,
        });
    }

    pub fn spawn_acid_cloud(&mut self, x: f64, y: f64, z: f64) {
        self.acid_clouds.push(DragonAcidCloud {
            x,
            y,
            z,
            radius: 2.7,
            ttl: 6.5,
            opacity: 0.42,
        });
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn_firework_rocket(
        &mut self,
        x: f64,
        y: f64,
        z: f64,
        vx: f64,
        vy: f64,
        vz: f64,
        fuse: f64,
        colors: Vec<String>,
    ) {
        self.fireworks.push(FireworkRocketEntity {
            x,
            y,
            z,
            vx,
            vy,
            vz,
            fuse,
            colors,
        });
    }

    pub fn spawn_thrown_eye(&mut self, x: f64, y: f64, z: f64, target_x: f64, target_z: f64) {
        self.thrown_eyes.push(ThrownEyeEntity {
            x,
            y,
            z,
            target_x,
            target_z,
            ttl: 3.4,
            rot_y: 0.0,
        });
    }

    pub fn clear_dimension_projectiles(&mut self) {
        self.breath_orbs.clear();
        self.acid_clouds.clear();
    }

    pub fn dispose(&mut self) {
        self.clear_dimension_projectiles();
        self.fireworks.clear();
        self.thrown_eyes.clear();
        self.visible = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_simulation::end_dimension::create_initial_end_dragon_state;

    #[test]
    fn syncs_dragon_pose_and_raycasts_target() {
        let mut renderer = EndBossRenderer::new();
        let state = create_initial_end_dragon_state(24);
        renderer.sync_dragon(&state, true);
        assert!(renderer.visible);
        assert!(renderer.dragon_pose.visible);
        assert_eq!(renderer.crystals.len(), 6);

        let origin = [state.x, state.y, state.z + 10.0];
        let dir = [0.0, 0.0, -1.0];
        assert!(EndBossRenderer::raycast_dragon(&state, origin, dir, 25.0));

        let c = state.crystals[0];
        let hit = EndBossRenderer::raycast_crystal(&state, [c.x, c.y, c.z + 6.0], [0.0, 0.0, -1.0], 15.0);
        assert_eq!(hit, Some(c.id));
    }
}
