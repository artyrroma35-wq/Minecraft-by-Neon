//! Pure Rust Pause Menu & Settings state machine ported 1:1 from
//! `src/components/PauseModal.tsx` (823 lines).
//!
//! Manages General, Graphics (512-chunk distance, 8K/16K textures, 150k/500k models, shaders),
//! Audio (24/192 Canary & 32/655.35 kHz 7.1 Ultra), World Rules, and Save/Export/Quit commands.

use mc_audio_core::audio_engine::AudioQualityProfile;
use mc_engine::texture_pipeline::TextureQualityTier;

/// Active tab inside the Pause menu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PauseTab {
    Resume,
    Graphics,
    Audio,
    WorldRules,
    Export,
}

/// Shader rendering preset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ShaderPreset {
    Classic,
    VibrantPbr,
    CinematicCsmSsr,
    PathTracedUltra,
}

/// Action emitted when the user confirms a button in the Pause menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PauseAction {
    ResumeGame,
    SaveWorld,
    OpenControls,
    OpenPhotoMode,
    ExportSnapshotJson,
    ReturnToTitle,
}

/// Complete Pause Modal settings state.
#[derive(Debug, Clone)]
pub struct PauseModalState {
    pub active_tab: PauseTab,
    pub render_distance_chunks: u16, // 4..=512
    pub fov_degrees: f32,
    pub shader_preset: ShaderPreset,
    pub texture_tier: TextureQualityTier,
    pub ultra_500k_models: bool,
    pub audio_profile: AudioQualityProfile,
    pub master_volume: f32,
    pub music_volume: f32,
    pub sfx_volume: f32,
    pub keep_inventory: bool,
    pub daylight_cycle: bool,
    pub mob_spawning: bool,
    pub weather_cycle: bool,
    pub show_minimap: bool,
    pub show_fps_hud: bool,
    pub unsaved_changes: bool,
}

impl Default for PauseModalState {
    fn default() -> Self {
        Self {
            active_tab: PauseTab::Resume,
            render_distance_chunks: 32,
            fov_degrees: 75.0,
            shader_preset: ShaderPreset::CinematicCsmSsr,
            texture_tier: TextureQualityTier::Ultra4K,
            ultra_500k_models: false,
            audio_profile: AudioQualityProfile::Canary192k24BitStereo,
            master_volume: 0.85,
            music_volume: 0.60,
            sfx_volume: 0.90,
            keep_inventory: false,
            daylight_cycle: true,
            mob_spawning: true,
            weather_cycle: true,
            show_minimap: true,
            show_fps_hud: true,
            unsaved_changes: false,
        }
    }
}

impl PauseModalState {
    pub fn set_render_distance(&mut self, chunks: u16) {
        self.render_distance_chunks = chunks.clamp(4, 512);
        self.unsaved_changes = true;
    }

    pub fn set_fov(&mut self, fov: f32) {
        self.fov_degrees = fov.clamp(50.0, 115.0);
        self.unsaved_changes = true;
    }

    pub fn cycle_shader_preset(&mut self) {
        self.shader_preset = match self.shader_preset {
            ShaderPreset::Classic => ShaderPreset::VibrantPbr,
            ShaderPreset::VibrantPbr => ShaderPreset::CinematicCsmSsr,
            ShaderPreset::CinematicCsmSsr => ShaderPreset::PathTracedUltra,
            ShaderPreset::PathTracedUltra => ShaderPreset::Classic,
        };
        self.unsaved_changes = true;
    }

    pub fn cycle_texture_tier(&mut self) {
        self.texture_tier = match self.texture_tier {
            TextureQualityTier::Standard16 => TextureQualityTier::Hd64,
            TextureQualityTier::Hd64 => TextureQualityTier::Ultra4K,
            TextureQualityTier::Ultra4K => TextureQualityTier::Extreme8K,
            TextureQualityTier::Extreme8K => TextureQualityTier::Hyper16K,
            TextureQualityTier::Hyper16K => TextureQualityTier::Standard16,
        };
        self.unsaved_changes = true;
    }

    pub fn cycle_audio_profile(&mut self) {
        self.audio_profile = match self.audio_profile {
            AudioQualityProfile::Standard48kStereo => AudioQualityProfile::Canary192k24BitStereo,
            AudioQualityProfile::Canary192k24BitStereo => AudioQualityProfile::Ultra655k32Bit71,
            AudioQualityProfile::Ultra655k32Bit71 => AudioQualityProfile::Standard48kStereo,
        };
        self.unsaved_changes = true;
    }

    pub fn mark_saved(&mut self) {
        self.unsaved_changes = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pause_modal_clamps_512_chunks_and_cycles_ultra_presets() {
        let mut p = PauseModalState::default();
        p.set_render_distance(999);
        assert_eq!(p.render_distance_chunks, 512);
        p.cycle_texture_tier();
        assert_eq!(p.texture_tier, TextureQualityTier::Extreme8K);
        p.cycle_texture_tier();
        assert_eq!(p.texture_tier, TextureQualityTier::Hyper16K);
        p.cycle_audio_profile();
        assert_eq!(p.audio_profile, AudioQualityProfile::Ultra655k32Bit71);
        assert!(p.unsaved_changes);
    }
}
