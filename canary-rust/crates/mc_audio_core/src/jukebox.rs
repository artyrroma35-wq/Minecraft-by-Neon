//! Port of `src/game/jukebox.ts`.
//!
//! Procedural music disc catalog (`Cat`, `Stal`, `Pigstep`), campfire roasting table,
//! handheld dynamic light strength, and charged horse leap physics.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum MusicDiscId {
    Cat = 197,
    Stal = 198,
    Pigstep = 199,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SynthWave {
    Triangle,
    Sine,
    Sawtooth,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MusicDiscInfo {
    pub id: MusicDiscId,
    pub title: &'static str,
    pub subtitle: &'static str,
    pub accent: &'static str,
    pub tempo_bpm: u16,
    pub wave: SynthWave,
    pub melody: &'static [f32; 16],
    pub bass: &'static [f32; 16],
}

pub const DISC_CAT: MusicDiscInfo = MusicDiscInfo {
    id: MusicDiscId::Cat,
    title: "Meadow Sunrise",
    subtitle: "Chip-Marimba Overworld Theme",
    accent: "#4ade80",
    tempo_bpm: 118,
    wave: SynthWave::Triangle,
    melody: &[
        523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33,
        523.25, 587.33, 659.25, 783.99, 1046.5, 880.0, 783.99, 0.0,
    ],
    bass: &[
        130.81, 0.0, 196.0, 0.0, 174.61, 0.0, 196.0, 0.0,
        130.81, 0.0, 164.81, 0.0, 196.0, 0.0, 146.83, 0.0,
    ],
};

pub const DISC_STAL: MusicDiscInfo = MusicDiscInfo {
    id: MusicDiscId::Stal,
    title: "Midnight Lounge",
    subtitle: "Smoky Lantern Jazz",
    accent: "#60a5fa",
    tempo_bpm: 96,
    wave: SynthWave::Sine,
    melody: &[
        392.0, 466.16, 523.25, 0.0, 587.33, 523.25, 466.16, 392.0,
        349.23, 440.0, 523.25, 0.0, 466.16, 392.0, 349.23, 0.0,
    ],
    bass: &[
        116.54, 146.83, 174.61, 146.83, 130.81, 164.81, 196.0, 164.81,
        116.54, 146.83, 174.61, 196.0, 130.81, 0.0, 146.83, 0.0,
    ],
};

pub const DISC_PIGSTEP: MusicDiscInfo = MusicDiscInfo {
    id: MusicDiscId::Pigstep,
    title: "Pigstep Groove",
    subtitle: "Nether Synth Bassline",
    accent: "#f59e0b",
    tempo_bpm: 132,
    wave: SynthWave::Sawtooth,
    melody: &[
        440.0, 0.0, 523.25, 587.33, 659.25, 0.0, 587.33, 523.25,
        440.0, 392.0, 440.0, 0.0, 659.25, 783.99, 659.25, 523.25,
    ],
    bass: &[
        110.0, 110.0, 0.0, 130.81, 146.83, 0.0, 130.81, 98.0,
        110.0, 110.0, 0.0, 164.81, 146.83, 130.81, 110.0, 98.0,
    ],
};

#[must_use]
#[inline(always)]
pub const fn parse_music_disc(block_id: u16) -> Option<MusicDiscId> {
    match block_id {
        197 => Some(MusicDiscId::Cat),
        198 => Some(MusicDiscId::Stal),
        199 => Some(MusicDiscId::Pigstep),
        _ => None,
    }
}

#[must_use]
#[inline(always)]
pub const fn get_music_disc_info(block_id: u16) -> Option<&'static MusicDiscInfo> {
    match parse_music_disc(block_id) {
        Some(MusicDiscId::Cat) => Some(&DISC_CAT),
        Some(MusicDiscId::Stal) => Some(&DISC_STAL),
        Some(MusicDiscId::Pigstep) => Some(&DISC_PIGSTEP),
        None => None,
    }
}

/// Maps raw food item IDs to their roasted counterparts over a Campfire.
#[must_use]
#[inline(always)]
pub const fn get_campfire_cook_result(block_id: u16) -> Option<u16> {
    match block_id {
        151 => Some(155), // RawBeef -> CookedBeef
        106 => Some(107), // RawPorkchop -> CookedPorkchop
        174 => Some(175), // RawChicken -> CookedChicken
        172 => Some(173), // RawFish -> CookedFish
        _ => None,
    }
}

/// Dynamic handheld light intensity (`0.0..=1.0`) for mainhand/offhand items.
#[must_use]
#[inline(always)]
pub const fn get_dynamic_held_light_strength(block_id: u16) -> f32 {
    match block_id {
        65 | 29 | 72 | 73 | 180 => 1.0, // Lantern, Glowstone, Beacon, Campfire, LavaBucket
        32 | 80 => 0.85,                // Torch, GlowVines
        190 | 192 => 0.65,              // BlazeRod, NetherStar
        _ => 0.0,
    }
}

/// Computes Horse leap vertical velocity (m/s) from normalized jump charge `[0..1]`.
#[must_use]
#[inline(always)]
pub fn compute_horse_jump_velocity(charge_01: f64) -> f64 {
    8.6 + charge_01.clamp(0.0, 1.0) * 6.4
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disc_catalog_roasting_and_horse_jump_work() {
        assert_eq!(get_music_disc_info(199).unwrap().tempo_bpm, 132);
        assert_eq!(get_campfire_cook_result(172), Some(173));
        assert_eq!(get_dynamic_held_light_strength(32), 0.85);
        assert!((compute_horse_jump_velocity(1.0) - 15.0).abs() < 1e-9);
    }
}
