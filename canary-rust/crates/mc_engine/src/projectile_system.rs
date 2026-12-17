//! Pure Rust flying projectile manager (arrows, fireballs, Ender Pearls):
//! ballistic gravity, mob/player/End Dragon/End Crystal hit detection,
//! pearl teleportation, and stuck-arrow retention.
//! Ported 1:1 from `src/engine/systems/projectileSystem.ts`.

use mc_gameplay::block_id::{BlockId, SoundMaterial, block_particle_color, block_sound_material, is_block_solid};
use mc_gameplay::status_effects::{ActiveStatusEffect, StatusEffectId};
use mc_math::waypoint_nav::DimensionId;
use mc_simulation::end_dimension::{EnderDragonPhase, EnderDragonState, damage_ender_dragon};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectileOwner {
    Player,
    Mob,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectileKind {
    Arrow,
    Fireball,
    Pearl,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FlyingProjectile {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub life: f64,
    pub stuck: bool,
    pub owner: ProjectileOwner,
    pub kind: ProjectileKind,
    pub damage: u32,
    pub rot_x: f64,
    pub rot_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ProjectileMobTarget {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub dead: bool,
    pub dying_timer: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ProjectileEvent {
    DamagePlayer { amount: u32, bypass_armor: bool },
    HitMob { mob_index: usize, damage: u32, from_x: f64, from_z: f64 },
    DestroyEndCrystal(usize),
    HitEnderDragon { damage: u32, x: f64, y: f64, z: f64 },
    PearlTeleport { x: f64, y: f64, z: f64 },
    ArrowStuck { x: f64, y: f64, z: f64, sound: SoundMaterial, color: &'static str },
    SpawnParticles { x: f64, y: f64, z: f64, color: &'static str, count: usize },
}

#[derive(Debug, Clone, Default)]
pub struct ProjectileSystem {
    pub projectiles: Vec<FlyingProjectile>,
}

impl ProjectileSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            projectiles: Vec::new(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn(
        &mut self,
        sx: f64,
        sy: f64,
        sz: f64,
        vx: f64,
        vy: f64,
        vz: f64,
        owner: ProjectileOwner,
        kind: ProjectileKind,
        damage: u32,
    ) {
        self.projectiles.push(FlyingProjectile {
            x: sx,
            y: sy,
            z: sz,
            vx,
            vy,
            vz,
            life: if kind == ProjectileKind::Arrow { 10.0 } else { 6.0 },
            stuck: false,
            owner,
            kind,
            damage,
            rot_x: 0.0,
            rot_y: 0.0,
        });
    }

    pub fn clear(&mut self) {
        self.projectiles.clear();
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update<F>(
        &mut self,
        dt: f64,
        dimension: DimensionId,
        is_survival: bool,
        player_pos: &mut [f64; 3],
        player_vel: &mut [f64; 3],
        status_effects: &[ActiveStatusEffect],
        end_dragon: &mut EnderDragonState,
        mobs: &[ProjectileMobTarget],
        get_block: F,
    ) -> Vec<ProjectileEvent>
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut events = Vec::new();
        let mut i = self.projectiles.len();
        while i > 0 {
            i -= 1;
            let a = &mut self.projectiles[i];
            a.life -= dt;
            if a.life <= 0.0 {
                self.projectiles.remove(i);
                continue;
            }
            if a.stuck {
                continue;
            }

            let grav = match a.kind {
                ProjectileKind::Fireball => 1.5,
                ProjectileKind::Pearl => 19.0,
                ProjectileKind::Arrow => 18.0,
            };
            a.vy -= grav * dt;
            let prev_x = a.x;
            let prev_y = a.y;
            let prev_z = a.z;
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            a.z += a.vz * dt;
            if a.kind != ProjectileKind::Arrow {
                a.rot_x += dt * 7.0;
                a.rot_y += dt * 9.0;
            }

            let cur = *a;
            if cur.owner == ProjectileOwner::Mob {
                let p_horiz = (player_pos[0] - cur.x).hypot(player_pos[2] - cur.z);
                if p_horiz < 0.68 && cur.y >= player_pos[1] && cur.y <= player_pos[1] + 1.9 {
                    if cur.kind == ProjectileKind::Fireball {
                        let has_fire_res = status_effects
                            .iter()
                            .any(|e| e.id == StatusEffectId::FireResistance && e.remaining_sec > 0.0);
                        if !has_fire_res {
                            events.push(ProjectileEvent::DamagePlayer {
                                amount: cur.damage,
                                bypass_armor: false,
                            });
                        }
                        events.push(ProjectileEvent::SpawnParticles {
                            x: cur.x,
                            y: cur.y,
                            z: cur.z,
                            color: "#ff6b00",
                            count: 14,
                        });
                    } else {
                        events.push(ProjectileEvent::DamagePlayer {
                            amount: cur.damage,
                            bypass_armor: false,
                        });
                    }
                    self.projectiles.remove(i);
                    continue;
                }
            } else if cur.kind == ProjectileKind::Arrow {
                if dimension == DimensionId::TheEnd {
                    let mut hit_end = false;
                    for c in &end_dragon.crystals {
                        if !c.alive {
                            continue;
                        }
                        let dist = ((c.x - cur.x).powi(2)
                            + (c.y - cur.y).powi(2)
                            + (c.z - cur.z).powi(2))
                        .sqrt();
                        if dist < 1.75 {
                            events.push(ProjectileEvent::DestroyEndCrystal(c.id));
                            hit_end = true;
                            break;
                        }
                    }
                    if !hit_end
                        && end_dragon.phase != EnderDragonPhase::Dying
                        && end_dragon.phase != EnderDragonPhase::Dead
                    {
                        let dist = ((end_dragon.x - cur.x).powi(2)
                            + (end_dragon.y - cur.y).powi(2)
                            + (end_dragon.z - cur.z).powi(2))
                        .sqrt();
                        if dist < 3.9 {
                            damage_ender_dragon(end_dragon, f64::from(cur.damage));
                            events.push(ProjectileEvent::HitEnderDragon {
                                damage: cur.damage,
                                x: cur.x,
                                y: cur.y,
                                z: cur.z,
                            });
                            hit_end = true;
                        }
                    }
                    if hit_end {
                        self.projectiles.remove(i);
                        continue;
                    }
                }

                let mut hit_mob = false;
                for (m_idx, m) in mobs.iter().enumerate() {
                    if m.dead || m.dying_timer > 0.0 {
                        continue;
                    }
                    let horiz = (m.x - cur.x).hypot(m.z - cur.z);
                    if horiz < 0.9 && cur.y >= m.y - 0.1 && cur.y <= m.y + 2.2 {
                        events.push(ProjectileEvent::HitMob {
                            mob_index: m_idx,
                            damage: cur.damage,
                            from_x: cur.x - cur.vx,
                            from_z: cur.z - cur.vz,
                        });
                        hit_mob = true;
                        break;
                    }
                }
                if hit_mob {
                    self.projectiles.remove(i);
                    continue;
                }
            }

            let hit_block = get_block(
                cur.x.floor() as i32,
                cur.y.floor() as i32,
                cur.z.floor() as i32,
            );
            if is_block_solid(hit_block) {
                if cur.kind == ProjectileKind::Pearl {
                    player_pos[0] = prev_x;
                    player_pos[1] = (prev_y + 0.15).max(2.0);
                    player_pos[2] = prev_z;
                    *player_vel = [0.0; 3];
                    events.push(ProjectileEvent::PearlTeleport {
                        x: player_pos[0],
                        y: player_pos[1],
                        z: player_pos[2],
                    });
                    if is_survival {
                        events.push(ProjectileEvent::DamagePlayer {
                            amount: 2,
                            bypass_armor: true,
                        });
                    }
                    self.projectiles.remove(i);
                    continue;
                }
                if cur.kind == ProjectileKind::Fireball {
                    events.push(ProjectileEvent::SpawnParticles {
                        x: cur.x,
                        y: cur.y,
                        z: cur.z,
                        color: "#ff8c00",
                        count: 12,
                    });
                    self.projectiles.remove(i);
                    continue;
                }
                let p = &mut self.projectiles[i];
                p.stuck = true;
                p.life = p.life.min(6.5);
                events.push(ProjectileEvent::ArrowStuck {
                    x: cur.x,
                    y: cur.y,
                    z: cur.z,
                    sound: block_sound_material(hit_block),
                    color: block_particle_color(hit_block),
                });
            }
        }
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_simulation::end_dimension::create_initial_end_dragon_state;

    #[test]
    fn teleports_player_on_ender_pearl_impact() {
        let mut sys = ProjectileSystem::new();
        sys.spawn(0.0, 22.0, 0.0, 10.0, 0.0, 0.0, ProjectileOwner::Player, ProjectileKind::Pearl, 0);
        let mut p_pos = [0.0, 22.0, 0.0];
        let mut p_vel = [0.0; 3];
        let mut dragon = create_initial_end_dragon_state(24);
        let events = sys.update(
            0.2,
            DimensionId::Overworld,
            true,
            &mut p_pos,
            &mut p_vel,
            &[],
            &mut dragon,
            &[],
            |x, _, _| if x >= 2 { BlockId::STONE } else { BlockId::AIR },
        );
        assert!(events.iter().any(|e| matches!(e, ProjectileEvent::PearlTeleport { .. })));
        assert!(events.iter().any(|e| matches!(e, ProjectileEvent::DamagePlayer { amount: 2, bypass_armor: true })));
        assert!(sys.projectiles.is_empty());
    }
}
