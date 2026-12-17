//! Pure Rust campfire food cooking queue, ambient smoke/ember plume emitter,
//! and active jukebox playback state with musical note particle cues.
//! Ported 1:1 from `src/engine/systems/campfireJukeboxSystem.ts`.

use mc_audio_core::jukebox::MusicDiscId;
use mc_gameplay::block_id::BlockId;

pub const NOTE_PALETTE: [&str; 5] = ["#4ade80", "#38bdf8", "#facc15", "#f472b6", "#c084fc"];

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CampfireCookJob {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub result_id: BlockId,
    pub timer: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ActiveJukeboxState {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub disc_id: MusicDiscId,
    pub note_accum: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum CampfireEvent {
    Particle {
        x: f64,
        y: f64,
        z: f64,
        color: &'static str,
        count: usize,
    },
    Smoke {
        x: f64,
        y: f64,
        z: f64,
        color: &'static str,
        count: usize,
    },
    CookedDrop {
        id: BlockId,
        x: f64,
        y: f64,
        z: f64,
        vx: f64,
        vy: f64,
        vz: f64,
        pickup_delay: f64,
    },
    PlaySizzle,
}

#[derive(Debug, Clone, PartialEq)]
pub enum JukeboxEvent {
    StopMissing,
    StepAudio(f64),
    NoteParticle {
        x: f64,
        y: f64,
        z: f64,
        color: &'static str,
        count: usize,
    },
}

#[derive(Debug, Clone)]
pub struct CampfireJukeboxSystem {
    pub campfire_cooks: Vec<CampfireCookJob>,
    pub active_jukebox: Option<ActiveJukeboxState>,
    campfire_smoke_accum: f64,
    rng_state: u32,
}

impl Default for CampfireJukeboxSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl CampfireJukeboxSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            campfire_cooks: Vec::new(),
            active_jukebox: None,
            campfire_smoke_accum: 0.0,
            rng_state: 0xC00C_CAFE,
        }
    }

    fn next_rand(&mut self) -> f64 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        f64::from(x) / f64::from(u32::MAX)
    }

    pub fn enqueue_cook(&mut self, x: i32, y: i32, z: i32, result_id: BlockId, timer: f64) {
        self.campfire_cooks.push(CampfireCookJob {
            x,
            y,
            z,
            result_id,
            timer,
        });
    }

    pub fn clear_campfires(&mut self) {
        self.campfire_cooks.clear();
        self.campfire_smoke_accum = 0.0;
    }

    pub fn start_jukebox(&mut self, x: i32, y: i32, z: i32, disc_id: MusicDiscId) {
        self.active_jukebox = Some(ActiveJukeboxState {
            x,
            y,
            z,
            disc_id,
            note_accum: 0.0,
        });
    }

    #[must_use]
    pub const fn is_jukebox_at(&self, x: i32, y: i32, z: i32) -> bool {
        matches!(
            self.active_jukebox,
            Some(jb) if jb.x == x && jb.y == y && jb.z == z
        )
    }

    pub fn take_active_jukebox(&mut self) -> Option<ActiveJukeboxState> {
        self.active_jukebox.take()
    }

    pub fn update_campfires<F>(
        &mut self,
        dt: f64,
        player_pos: [f64; 3],
        get_block: F,
    ) -> Vec<CampfireEvent>
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut events = Vec::new();
        let mut i = self.campfire_cooks.len();
        while i > 0 {
            i -= 1;
            self.campfire_cooks[i].timer -= dt;
            let job = self.campfire_cooks[i];
            if self.next_rand() < dt * 8.0 {
                events.push(CampfireEvent::Particle {
                    x: f64::from(job.x) + 0.5,
                    y: f64::from(job.y) + 0.58,
                    z: f64::from(job.z) + 0.5,
                    color: "#fb923c",
                    count: 1,
                });
            }
            if job.timer <= 0.0 {
                self.campfire_cooks.remove(i);
                if get_block(job.x, job.y, job.z) == BlockId::CAMPFIRE {
                    let vx = (self.next_rand() - 0.5) * 1.2;
                    let vz = (self.next_rand() - 0.5) * 1.2;
                    events.push(CampfireEvent::CookedDrop {
                        id: job.result_id,
                        x: f64::from(job.x) + 0.5,
                        y: f64::from(job.y) + 0.62,
                        z: f64::from(job.z) + 0.5,
                        vx,
                        vy: 3.6,
                        vz,
                        pickup_delay: 0.2,
                    });
                    events.push(CampfireEvent::PlaySizzle);
                    events.push(CampfireEvent::Particle {
                        x: f64::from(job.x) + 0.5,
                        y: f64::from(job.y) + 0.65,
                        z: f64::from(job.z) + 0.5,
                        color: "#fde047",
                        count: 8,
                    });
                }
            }
        }

        self.campfire_smoke_accum += dt;
        if self.campfire_smoke_accum >= 0.42 {
            self.campfire_smoke_accum = 0.0;
            let px = player_pos[0].floor() as i32;
            let py = player_pos[1].floor() as i32;
            let pz = player_pos[2].floor() as i32;
            let mut emitted = 0usize;
            'scan: for dy in -3..=3 {
                for dz in -10..=10 {
                    for dx in -10..=10 {
                        if emitted >= 2 {
                            break 'scan;
                        }
                        if get_block(px + dx, py + dy, pz + dz) == BlockId::CAMPFIRE {
                            events.push(CampfireEvent::Smoke {
                                x: f64::from(px + dx) + 0.5,
                                y: f64::from(py + dy) + 0.68,
                                z: f64::from(pz + dz) + 0.5,
                                color: "#94a3b8",
                                count: 2,
                            });
                            if self.next_rand() < 0.6 {
                                events.push(CampfireEvent::Particle {
                                    x: f64::from(px + dx) + 0.5,
                                    y: f64::from(py + dy) + 0.45,
                                    z: f64::from(pz + dz) + 0.5,
                                    color: "#ff8c2e",
                                    count: 1,
                                });
                            }
                            emitted += 1;
                        }
                    }
                }
            }
        }
        events
    }

    pub fn update_jukebox<F>(&mut self, dt: f64, get_block: F) -> Vec<JukeboxEvent>
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut events = Vec::new();
        let Some(jb) = self.active_jukebox else {
            return events;
        };
        if get_block(jb.x, jb.y, jb.z) != BlockId::JUKEBOX {
            self.active_jukebox = None;
            events.push(JukeboxEvent::StopMissing);
            return events;
        }
        events.push(JukeboxEvent::StepAudio(dt));
        let mut next_accum = jb.note_accum + dt;
        if next_accum >= 0.48 {
            next_accum = 0.0;
            let color_idx = ((self.next_rand() * NOTE_PALETTE.len() as f64) as usize)
                .min(NOTE_PALETTE.len() - 1);
            let ox = (self.next_rand() - 0.5) * 0.35;
            let oz = (self.next_rand() - 0.5) * 0.35;
            events.push(JukeboxEvent::NoteParticle {
                x: f64::from(jb.x) + 0.5 + ox,
                y: f64::from(jb.y) + 1.15,
                z: f64::from(jb.z) + 0.5 + oz,
                color: NOTE_PALETTE[color_idx],
                count: 2,
            });
        }
        if let Some(ref mut active) = self.active_jukebox {
            active.note_accum = next_accum;
        }
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cooks_food_and_emits_jukebox_notes() {
        let mut sys = CampfireJukeboxSystem::new();
        sys.enqueue_cook(2, 20, 2, BlockId::COOKED_BEEF, 0.5);
        let events = sys.update_campfires(0.6, [2.0, 20.0, 2.0], |x, y, z| {
            if (x, y, z) == (2, 20, 2) {
                BlockId::CAMPFIRE
            } else {
                BlockId::AIR
            }
        });
        assert!(events.iter().any(|e| matches!(e, CampfireEvent::CookedDrop { id: BlockId::COOKED_BEEF, .. })));

        sys.start_jukebox(5, 20, 5, MusicDiscId::Cat);
        let jb_events = sys.update_jukebox(0.5, |x, y, z| {
            if (x, y, z) == (5, 20, 5) {
                BlockId::JUKEBOX
            } else {
                BlockId::AIR
            }
        });
        assert!(jb_events.iter().any(|e| matches!(e, JukeboxEvent::NoteParticle { .. })));
    }
}
