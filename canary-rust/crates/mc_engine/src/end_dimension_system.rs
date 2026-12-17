//! Pure Rust End Dimension encounter controller: firework rockets, thrown Eyes of Ender,
//! Ender Dragon boss AI & crystal destruction, Dragon Breath orbs, lingering acid clouds,
//! return portal opening, and Cosmic Void safety.
//! Ported 1:1 from `src/engine/systems/endDimensionSystem.ts`.

use mc_gameplay::block_id::{BlockId, is_block_solid};
use mc_math::waypoint_nav::DimensionId;
use mc_simulation::end_dimension::{
    END_ISLAND_BASE_Y, EndWorldAdapter, EnderDragonPhase, EnderDragonState,
    activate_end_return_portal, compute_firework_burst_colors, destroy_end_crystal,
    step_ender_dragon_state,
};

use crate::end_boss::EndBossRenderer;

#[derive(Debug, Clone, PartialEq)]
pub enum EndDimensionEvent {
    PlayExplosion,
    PlayFireworkBurst,
    PlayDragonRoar,
    PlayEndPortalActivate,
    AddCameraTrauma(f64),
    SpawnParticles {
        x: f64,
        y: f64,
        z: f64,
        color: String,
        count: usize,
    },
    SetActiveBoss {
        name: &'static str,
        hp: u32,
        max_hp: u32,
    },
    DamagePlayer {
        amount: u32,
        bypass_armor: bool,
    },
    RebuildChunk(i32, i32),
    GrantDragonVictoryRewards,
    Toast(String),
    HudDirty,
}

#[derive(Debug, Clone, Default)]
pub struct EndDimensionSystem {
    pub return_portal_opened: bool,
    dragon_acid_accum: f64,
    void_damage_accum: f64,
}

impl EndDimensionSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            return_portal_opened: false,
            dragon_acid_accum: 0.0,
            void_damage_accum: 0.0,
        }
    }

    pub fn reset_for_new_world(&mut self) {
        self.return_portal_opened = false;
        self.dragon_acid_accum = 0.0;
        self.void_damage_accum = 0.0;
    }

    pub fn handle_crystal_destroyed(
        &mut self,
        end_dragon: &mut EnderDragonState,
        crystal_id: usize,
    ) -> (bool, Vec<EndDimensionEvent>) {
        let mut events = Vec::new();
        let (destroyed, feedback_damage, maybe_pos) = destroy_end_crystal(end_dragon, crystal_id);
        let Some([x, y, z]) = maybe_pos else {
            return (false, events);
        };
        if !destroyed {
            return (false, events);
        }
        events.push(EndDimensionEvent::PlayExplosion);
        events.push(EndDimensionEvent::AddCameraTrauma(0.45));
        events.push(EndDimensionEvent::SpawnParticles {
            x,
            y,
            z,
            color: "#f0abfc".to_string(),
            count: 30,
        });
        events.push(EndDimensionEvent::SpawnParticles {
            x,
            y: y + 0.4,
            z,
            color: "#f97316".to_string(),
            count: 18,
        });
        let remaining = end_dragon.crystals.iter().filter(|c| c.alive).count();
        let toast = if feedback_damage > 0.0 {
            format!(
                "Кристалл Края разрушен! Дракон получил урон (-{} HP) · Осталось: {remaining}",
                feedback_damage as u32
            )
        } else {
            format!("Кристалл Края уничтожен! (Осталось: {remaining})")
        };
        events.push(EndDimensionEvent::Toast(toast));
        events.push(EndDimensionEvent::HudDirty);
        (true, events)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update<W: EndWorldAdapter, F>(
        &mut self,
        dt: f64,
        active_play: bool,
        dimension: DimensionId,
        is_creative: bool,
        end_boss: &mut EndBossRenderer,
        end_dragon: &mut EnderDragonState,
        end_world: &mut W,
        player_pos: &mut [f64; 3],
        player_vy: &mut f64,
        get_block: F,
    ) -> Vec<EndDimensionEvent>
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut events = Vec::new();

        // 1. Firework Rockets
        let mut i = end_boss.fireworks.len();
        while i > 0 {
            i -= 1;
            let f = &mut end_boss.fireworks[i];
            f.fuse -= dt;
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.z += f.vz * dt;
            if f.fuse <= 0.0 {
                let removed = end_boss.fireworks.remove(i);
                events.push(EndDimensionEvent::PlayFireworkBurst);
                for col in removed.colors {
                    events.push(EndDimensionEvent::SpawnParticles {
                        x: removed.x,
                        y: removed.y,
                        z: removed.z,
                        color: col,
                        count: 14,
                    });
                }
            }
        }

        // 2. Thrown Eyes of Ender
        let mut i = end_boss.thrown_eyes.len();
        while i > 0 {
            i -= 1;
            let e = &mut end_boss.thrown_eyes[i];
            e.ttl -= dt;
            let dx = e.target_x - e.x;
            let dz = e.target_z - e.z;
            let horiz = dx.hypot(dz).max(1e-6);
            e.x += (dx / horiz) * 7.5 * dt;
            e.z += (dz / horiz) * 7.5 * dt;
            e.y += if e.ttl > 1.2 { 1.8 } else { -0.6 } * dt;
            e.rot_y += dt * 5.0;
            if e.ttl <= 0.0 {
                let removed = end_boss.thrown_eyes.remove(i);
                events.push(EndDimensionEvent::SpawnParticles {
                    x: removed.x,
                    y: removed.y,
                    z: removed.z,
                    color: "#34d399".to_string(),
                    count: 12,
                });
            }
        }

        if dimension != DimensionId::TheEnd {
            return events;
        }

        // 3. Ender Dragon Boss AI
        let tick = step_ender_dragon_state(
            end_dragon,
            dt,
            player_pos[0],
            player_pos[1],
            player_pos[2],
            END_ISLAND_BASE_Y,
        );
        end_boss.sync_dragon(end_dragon, true);

        if end_dragon.phase != EnderDragonPhase::Dead {
            events.push(EndDimensionEvent::SetActiveBoss {
                name: "Ender Dragon",
                hp: end_dragon.hp.max(0.0).ceil() as u32,
                max_hp: end_dragon.max_hp as u32,
            });
        }
        if tick.roared && active_play {
            events.push(EndDimensionEvent::PlayDragonRoar);
        }
        if let Some(b) = tick.fire_breath_orb
            && active_play
        {
            end_boss.spawn_breath_orb(b.x, b.y, b.z, b.vx, b.vy, b.vz);
            events.push(EndDimensionEvent::PlayDragonRoar);
        }

        // 4. Dragon Breath Orbs
        let mut i = end_boss.breath_orbs.len();
        while i > 0 {
            i -= 1;
            let o = &mut end_boss.breath_orbs[i];
            o.ttl -= dt;
            o.x += o.vx * dt;
            o.y += o.vy * dt;
            o.z += o.vz * dt;
            o.rot_x += dt * 6.0;
            o.rot_y += dt * 8.0;
            let hit_solid = is_block_solid(get_block(
                o.x.floor() as i32,
                o.y.floor() as i32,
                o.z.floor() as i32,
            ));
            if hit_solid || o.y <= f64::from(END_ISLAND_BASE_Y) + 0.5 || o.ttl <= 0.0 {
                let removed = end_boss.breath_orbs.remove(i);
                let cloud_y = (removed.y.floor() + 1.0).max(f64::from(END_ISLAND_BASE_Y + 1));
                end_boss.spawn_acid_cloud(removed.x, cloud_y, removed.z);
                events.push(EndDimensionEvent::SpawnParticles {
                    x: removed.x,
                    y: removed.y,
                    z: removed.z,
                    color: "#e879f9".to_string(),
                    count: 16,
                });
            }
        }

        // 5. Lingering Acid Clouds
        let mut in_acid = false;
        let mut i = end_boss.acid_clouds.len();
        while i > 0 {
            i -= 1;
            let c = &mut end_boss.acid_clouds[i];
            c.ttl -= dt;
            c.opacity = (c.ttl * 0.12).min(0.45);
            if active_play
                && !is_creative
                && (player_pos[0] - c.x).hypot(player_pos[2] - c.z) < c.radius
                && (player_pos[1] - c.y).abs() < 2.2
            {
                in_acid = true;
            }
            if c.ttl <= 0.0 {
                end_boss.acid_clouds.remove(i);
            }
        }
        if in_acid {
            self.dragon_acid_accum += dt;
            if self.dragon_acid_accum >= 0.7 {
                self.dragon_acid_accum = 0.0;
                events.push(EndDimensionEvent::DamagePlayer {
                    amount: 2,
                    bypass_armor: true,
                });
            }
        } else {
            self.dragon_acid_accum = 0.0;
        }

        // 6. Victory Finale
        if tick.defeated_just_now && !self.return_portal_opened {
            self.return_portal_opened = true;
            activate_end_return_portal(end_world, END_ISLAND_BASE_Y);
            for (cx, cz) in [(0, 0), (-1, 0), (0, -1), (-1, -1)] {
                events.push(EndDimensionEvent::RebuildChunk(cx, cz));
            }
            events.push(EndDimensionEvent::GrantDragonVictoryRewards);
            events.push(EndDimensionEvent::PlayEndPortalActivate);
            events.push(EndDimensionEvent::PlayFireworkBurst);
            let celeb_colors: Vec<String> = compute_firework_burst_colors(777)
                .into_iter()
                .map(String::from)
                .collect();
            for k in -1..=1_i32 {
                end_boss.spawn_firework_rocket(
                    f64::from(k) * 3.5,
                    f64::from(END_ISLAND_BASE_Y + 4),
                    0.0,
                    f64::from(k) * 1.2,
                    13.0,
                    0.0,
                    0.85 + f64::from(k.abs()) * 0.2,
                    celeb_colors.clone(),
                );
            }
            events.push(EndDimensionEvent::Toast(
                "Дракон Края повержен! Награда: Элитры и 16 фейерверков · Портал возврата открыт!"
                    .to_string(),
            ));
            events.push(EndDimensionEvent::HudDirty);
        }

        // 7. Cosmic Void safety
        if active_play && player_pos[1] < -4.0 {
            if is_creative {
                player_pos[1] = f64::from(END_ISLAND_BASE_Y + 4);
                *player_vy = 0.0;
            } else {
                self.void_damage_accum += dt;
                if self.void_damage_accum >= 0.45 {
                    self.void_damage_accum = 0.0;
                    events.push(EndDimensionEvent::DamagePlayer {
                        amount: 4,
                        bypass_armor: true,
                    });
                }
            }
        } else {
            self.void_damage_accum = 0.0;
        }

        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_simulation::end_dimension::create_initial_end_dragon_state;

    struct DummyEndWorld;
    impl EndWorldAdapter for DummyEndWorld {
        fn get_block(&self, _: i32, _: i32, _: i32) -> BlockId {
            BlockId::AIR
        }
        fn set_block(&mut self, _: i32, _: i32, _: i32, _: BlockId) -> bool {
            true
        }
    }

    #[test]
    fn handles_void_rescue_in_creative_and_crystal_blast() {
        let mut sys = EndDimensionSystem::new();
        let mut dragon = create_initial_end_dragon_state(END_ISLAND_BASE_Y);
        let mut boss = EndBossRenderer::new();
        let mut world = DummyEndWorld;
        let mut pos = [0.0, -6.0, 0.0];
        let mut vy = -12.0;

        let (destroyed, events) = sys.handle_crystal_destroyed(&mut dragon, 0);
        assert!(destroyed);
        assert!(events.iter().any(|e| matches!(e, EndDimensionEvent::PlayExplosion)));

        let _ = sys.update(
            0.05,
            true,
            DimensionId::TheEnd,
            true,
            &mut boss,
            &mut dragon,
            &mut world,
            &mut pos,
            &mut vy,
            |_, _, _| BlockId::AIR,
        );
        assert_eq!(pos[1], f64::from(END_ISLAND_BASE_Y + 4));
        assert_eq!(vy, 0.0);
    }
}
