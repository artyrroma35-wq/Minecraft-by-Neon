//! Core data structures, world adapter trait, built-in `SparseVoxelWorld`,
//! mob combat/raid bridge, sky & camera state, audio event bus, and full
//! `HudSnapshot` for `MinecraftEngine` (`src/engine/MinecraftEngine.ts`).

use std::collections::{HashMap, HashSet};
use std::f64::consts::TAU;

use mc_audio_core::acoustics::{
    AcousticDimension, AcousticProfile, AcousticZoneId, NearbyWorldEmitters,
    acoustic_zone_label_ru,
};
use mc_audio_core::audio_mixer::AudioSettings;
use mc_gameplay::armor::ArmorLoadout;
use mc_gameplay::beacon::BeaconEffectId;
use mc_gameplay::block_id::{BlockId, InventorySlot, SoundMaterial, is_block_solid};
use mc_gameplay::difficulty::DifficultyId;
use mc_gameplay::gamerules::GameRulesState;
use mc_gameplay::mob_loot::PickupFeedItem;
use mc_gameplay::status_effects::ActiveStatusEffect;
use mc_math::chunk_streaming::CHUNK_SIZE;
use mc_math::distant_horizons::{LodBiome, LodTerrainSampler, LodWorldPreset};
use mc_math::graphics_math::fast_chunk_key;
use mc_math::noise::SeededNoise;
use mc_math::shader_pack::ShaderMode;
use mc_math::waypoint_nav::DimensionId as NavDimensionId;
use mc_simulation::advancements::{AdvancementDef, AdvancementId};
use mc_simulation::dimensions::{DimensionId, GraphicsQuality, PortalWorldAdapter};
use mc_simulation::end_dimension::EndWorldAdapter;
use mc_simulation::fluids::FluidWorldAdapter;
use mc_simulation::multiplayer_protocol::ChatMessage;
use mc_simulation::neo_remaster::ColorGradeId;
use mc_simulation::ultra_assets::UltraAssetPrefs;
use mc_simulation::weather_sim::WeatherType;
use mc_simulation::world_presets::WorldPresetId;
use mc_telemetry::perf_optimizer::pack_block_key;
use mc_telemetry::player_settings::PlayerSettings;
use mc_telemetry::render_perf::RenderBackendKind;
use mc_telemetry::world_stats::PersistedWorldStats;

use crate::chat_command_system::{GameMode, TimeOfDayPreset};
use crate::save_persistence::WorldModification;

pub const SEA_LEVEL: i32 = 20;
pub const HOTBAR_SIZE: usize = 9;
pub const INVENTORY_SIZE: usize = 36;
pub const CANARY_MAX_RENDER_DISTANCE: i32 = 512;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorldWaypoint {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub dimension: NavDimensionId,
    pub color: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AppState {
    Title,
    Playing,
    Inventory,
    Furnace,
    Chest,
    Enchant,
    Trade,
    Anvil,
    Beacon,
    Smithing,
    WorldMap,
    Advancements,
    Multiplayer,
    GDrive,
    GSheets,
    Gmail,
    GMaps,
    Workspace,
    Paused,
    GameOver,
}

impl AppState {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Title => "title",
            Self::Playing => "playing",
            Self::Inventory => "inventory",
            Self::Furnace => "furnace",
            Self::Chest => "chest",
            Self::Enchant => "enchant",
            Self::Trade => "trade",
            Self::Anvil => "anvil",
            Self::Beacon => "beacon",
            Self::Smithing => "smithing",
            Self::WorldMap => "worldmap",
            Self::Advancements => "advancements",
            Self::Multiplayer => "multiplayer",
            Self::GDrive => "gdrive",
            Self::GSheets => "gsheets",
            Self::Gmail => "gmail",
            Self::GMaps => "gmaps",
            Self::Workspace => "workspace",
            Self::Paused => "paused",
            Self::GameOver => "gameover",
        }
    }

    #[must_use]
    pub const fn is_resumable_overlay(self) -> bool {
        matches!(
            self,
            Self::Paused
                | Self::Inventory
                | Self::Furnace
                | Self::Chest
                | Self::Enchant
                | Self::Trade
                | Self::Anvil
                | Self::Beacon
                | Self::Smithing
                | Self::WorldMap
                | Self::Advancements
                | Self::Multiplayer
                | Self::GDrive
                | Self::GSheets
                | Self::Gmail
                | Self::GMaps
                | Self::Workspace
        )
    }

    #[must_use]
    pub const fn is_modal_in_play(self) -> bool {
        matches!(
            self,
            Self::Inventory
                | Self::Furnace
                | Self::Chest
                | Self::Enchant
                | Self::Trade
                | Self::Anvil
                | Self::Beacon
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CameraView {
    First,
    Third,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TimeLabel {
    Dawn,
    Day,
    Sunset,
    Night,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CardinalDirection {
    N,
    NE,
    E,
    SE,
    S,
    SW,
    W,
    NW,
}

impl CardinalDirection {
    #[must_use]
    pub fn from_yaw(yaw: f64) -> Self {
        let deg = ((-yaw.to_degrees()) % 360.0 + 360.0) % 360.0;
        let idx = (((deg + 22.5) / 45.0).floor() as usize) % 8;
        match idx {
            0 => Self::N,
            1 => Self::NE,
            2 => Self::E,
            3 => Self::SE,
            4 => Self::S,
            5 => Self::SW,
            6 => Self::W,
            _ => Self::NW,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ActiveBeaconHud {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub tier: u8,
    pub sky_clear: bool,
    pub effect: Option<BeaconEffectId>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ActiveBossHud {
    pub name: String,
    pub hp: u32,
    pub max_hp: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct InspectedMobHud {
    pub id: u32,
    pub kind: String,
    pub name: String,
    pub hp: u32,
    pub max_hp: u32,
    pub hostile: bool,
    pub tamed: bool,
    pub is_baby: bool,
    pub distance: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DeathLocation {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub dimension: DimensionId,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MultiplayerPlayerHud {
    pub id: String,
    pub name: String,
    pub color: String,
    pub dimension: DimensionId,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MultiplayerHudSnapshot {
    pub connected: bool,
    pub room_id: String,
    pub room_seed: String,
    pub player_name: String,
    pub error_message: Option<String>,
    pub players: Vec<MultiplayerPlayerHud>,
}

impl Default for MultiplayerHudSnapshot {
    fn default() -> Self {
        Self {
            connected: false,
            room_id: "SURVIVAL-1".to_string(),
            room_seed: "MINECRAFT-42".to_string(),
            player_name: "Стив".to_string(),
            error_message: None,
            players: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RaidHudState {
    pub active: bool,
    pub wave: u8,
    pub max_waves: u8,
    pub remaining_mobs: u32,
}

impl Default for RaidHudState {
    fn default() -> Self {
        Self {
            active: false,
            wave: 0,
            max_waves: 3,
            remaining_mobs: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct UltraAssetsHudStatus {
    pub prefs: UltraAssetPrefs,
    pub textures_4k_ready: bool,
    pub textures_4k_resolution: String,
    pub models_loaded: usize,
    pub models_total: usize,
    pub flac_enabled: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CameraState {
    pub position: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub fov: f64,
    pub aspect: f64,
    pub forward: [f64; 3],
}

impl Default for CameraState {
    fn default() -> Self {
        Self {
            position: [0.5, 28.0, 0.5],
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            fov: 72.0,
            aspect: 16.0 / 9.0,
            forward: [0.0, 0.0, -1.0],
        }
    }
}

impl CameraState {
    #[inline]
    pub fn recompute_forward(&mut self) {
        let cp = self.pitch.cos();
        self.forward = [-self.yaw.sin() * cp, self.pitch.sin(), -self.yaw.cos() * cp];
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ViewmodelState {
    pub visible: bool,
    pub position: [f64; 3],
    pub rotation: [f64; 3],
    pub held_item: Option<BlockId>,
    pub offhand_item: Option<BlockId>,
    pub crack_visible: bool,
    pub crack_stage: u8,
    pub highlight_visible: bool,
    pub highlight_pos: [i32; 3],
    pub highlight_interactive: bool,
}

impl Default for ViewmodelState {
    fn default() -> Self {
        Self {
            visible: false,
            position: [0.0; 3],
            rotation: [0.0; 3],
            held_item: None,
            offhand_item: None,
            crack_visible: false,
            crack_stage: 0,
            highlight_visible: false,
            highlight_pos: [0; 3],
            highlight_interactive: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SkyState {
    pub time_of_day: f64,
    pub day_count: u32,
    pub weather: WeatherType,
    pub weather_blend: f64,
    pub daylight: f64,
    pub sun_dir: [f64; 3],
    pub sky_zenith_rgb: [f32; 3],
    pub sky_horizon_rgb: [f32; 3],
    pub sun_glow_rgb: [f32; 3],
    weather_cycle_timer: f64,
}

impl Default for SkyState {
    fn default() -> Self {
        Self {
            time_of_day: 0.22,
            day_count: 1,
            weather: WeatherType::Clear,
            weather_blend: 0.0,
            daylight: 0.95,
            sun_dir: [0.4, 0.85, 0.35],
            sky_zenith_rgb: [0.23, 0.51, 0.96],
            sky_horizon_rgb: [0.66, 0.85, 1.0],
            sun_glow_rgb: [1.0, 0.95, 0.8],
            weather_cycle_timer: 180.0,
        }
    }
}

impl SkyState {
    #[must_use]
    pub fn is_night(&self) -> bool {
        self.time_of_day >= 0.54 && self.time_of_day <= 0.96
    }

    #[must_use]
    pub fn time_label(&self) -> TimeLabel {
        if self.time_of_day < 0.08 || self.time_of_day >= 0.94 {
            TimeLabel::Dawn
        } else if self.time_of_day < 0.44 {
            TimeLabel::Day
        } else if self.time_of_day < 0.55 {
            TimeLabel::Sunset
        } else {
            TimeLabel::Night
        }
    }

    pub fn set_preset(&mut self, preset: TimeOfDayPreset) {
        self.time_of_day = match preset {
            TimeOfDayPreset::Dawn => 0.026,
            TimeOfDayPreset::Day => 0.22,
            TimeOfDayPreset::Sunset => 0.48,
            TimeOfDayPreset::Night => 0.75,
        };
    }

    pub fn set_weather(&mut self, weather: WeatherType, immediate: bool) {
        self.weather = weather;
        if immediate {
            self.weather_blend = if weather == WeatherType::Clear {
                0.0
            } else {
                1.0
            };
        }
    }

    pub fn update(
        &mut self,
        dt: f64,
        dimension: DimensionId,
        do_daylight_cycle: bool,
        do_weather_cycle: bool,
    ) {
        if do_daylight_cycle && dimension == DimensionId::Overworld {
            self.time_of_day += dt / 600.0;
            if self.time_of_day >= 1.0 {
                self.time_of_day -= 1.0;
                self.day_count = self.day_count.saturating_add(1);
            }
        }
        if do_weather_cycle && dimension == DimensionId::Overworld {
            self.weather_cycle_timer -= dt;
            if self.weather_cycle_timer <= 0.0 {
                self.weather_cycle_timer = 180.0;
                self.weather = match self.weather {
                    WeatherType::Clear => WeatherType::Rain,
                    WeatherType::Rain => WeatherType::Clear,
                    WeatherType::Snow => WeatherType::Clear,
                };
            }
        }
        let target_blend = if self.weather == WeatherType::Clear || dimension != DimensionId::Overworld
        {
            0.0
        } else {
            1.0
        };
        self.weather_blend += (target_blend - self.weather_blend) * (dt * 1.4).min(1.0);

        let angle = self.time_of_day * TAU;
        let sx = angle.cos();
        let sy = angle.sin();
        let sz = -0.24;
        let len = (sx * sx + sy * sy + sz * sz).sqrt().max(1e-6);
        self.sun_dir = [sx / len, sy / len, sz / len];
        self.daylight = (sy * 1.2 + 0.25).clamp(0.06, 1.0);
    }
}

/// Typed audio events emitted by `MinecraftEngine` for the WebAudio / cpal / FLAC backend.
#[derive(Debug, Clone, PartialEq)]
pub enum EngineAudioEvent {
    Swing,
    Pickup,
    ItemDrop,
    Hurt,
    Advancement,
    AnvilClang,
    BeaconActivate,
    ChestOpen,
    DragonRoar,
    EndermanScream,
    EndermanTeleport,
    CreeperHiss,
    BowShoot,
    TotemResurrect,
    RaidHorn,
    WardenSonicBoom,
    SculkClick,
    SteamHiss,
    AmethystChime,
    SpyglassClick(bool),
    WaterSplash(bool),
    SwimStroke,
    Jump(SoundMaterial),
    Land { material: SoundMaterial, heavy: bool },
    Footstep {
        material: SoundMaterial,
        sprinting: bool,
        sneaking: bool,
        wet: bool,
        armored: bool,
    },
    MineTick { material: SoundMaterial, progress: f64 },
    BlockBreak(SoundMaterial),
    BlockPlace(SoundMaterial),
    DoorToggle(bool),
    SilenceAmbient,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VoxelEdit {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub block_id: BlockId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UndoBatch {
    pub label: String,
    pub dimension: DimensionId,
    pub previous_blocks: Vec<VoxelEdit>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlueprintId {
    OakCabin,
    WatchTower,
    StoneBridge,
    NetherShrine,
}

impl BlueprintId {
    #[must_use]
    pub const fn label_ru(self) -> &'static str {
        match self {
            Self::OakCabin => "Дубовая хижина",
            Self::WatchTower => "Сторожевая башня",
            Self::StoneBridge => "Каменный мост",
            Self::NetherShrine => "Святилище Незера",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "cabin" | "house" | "oak_cabin" | "хижина" | "дом" => Some(Self::OakCabin),
            "tower" | "watch_tower" | "башня" => Some(Self::WatchTower),
            "bridge" | "stone_bridge" | "мост" => Some(Self::StoneBridge),
            "shrine" | "nether_shrine" | "святилище" => Some(Self::NetherShrine),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VibrationSource {
    Step,
    Sprint,
    Mine,
    Place,
    Projectile,
    Explosion,
}

impl VibrationSource {
    #[must_use]
    pub const fn loudness(self, sneaking: bool) -> u8 {
        if sneaking && matches!(self, Self::Step | Self::Sprint) {
            return 0;
        }
        match self {
            Self::Step => 4,
            Self::Sprint => 8,
            Self::Mine | Self::Place => 10,
            Self::Projectile => 12,
            Self::Explosion => 15,
        }
    }
}

/// Lightweight mob entity representation bridged to `MobManager`.
#[derive(Debug, Clone, PartialEq)]
pub struct EngineMob {
    pub id: u32,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub hp: f64,
    pub max_hp: u32,
    pub hostile: bool,
    pub tamed: bool,
    pub is_baby: bool,
    pub dead: bool,
    pub dying_timer: f64,
}

#[derive(Debug, Clone, Default)]
pub struct EngineMobSim {
    pub mobs: Vec<EngineMob>,
    next_id: u32,
}

impl EngineMobSim {
    #[must_use]
    pub fn new() -> Self {
        Self {
            mobs: Vec::new(),
            next_id: 1,
        }
    }

    pub fn spawn_mob(&mut self, kind: &str, x: f64, y: f64, z: f64) -> u32 {
        let id = self.next_id;
        self.next_id = self.next_id.saturating_add(1);
        let (max_hp, hostile) = match kind {
            "wither_boss" => (300, true),
            "warden" => (200, true),
            "ravager" => (80, true),
            "guardian" => (40, true),
            "zombie" | "skeleton" | "creeper" | "blaze" | "enderman" | "pillager" | "evoker" => {
                (20, true)
            }
            "iron_golem" => (100, false),
            "horse" => (24, false),
            _ => (10, false),
        };
        self.mobs.push(EngineMob {
            id,
            kind: kind.to_string(),
            x,
            y,
            z,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            hp: f64::from(max_hp),
            max_hp,
            hostile,
            tamed: false,
            is_baby: false,
            dead: false,
            dying_timer: 0.0,
        });
        id
    }

    pub fn despawn_hostiles(&mut self) {
        self.mobs.retain(|m| !m.hostile);
    }

    pub fn clear_all(&mut self) {
        self.mobs.clear();
    }

    #[must_use]
    pub fn hit_test_ray(
        &self,
        origin: [f64; 3],
        dir: [f64; 3],
        max_dist: f64,
    ) -> Option<usize> {
        let mut best_idx = None;
        let mut best_t = max_dist;
        for (idx, mob) in self.mobs.iter().enumerate() {
            if mob.dead || mob.dying_timer > 0.0 {
                continue;
            }
            let cx = mob.x - origin[0];
            let cy = (mob.y + 0.9) - origin[1];
            let cz = mob.z - origin[2];
            let proj = cx * dir[0] + cy * dir[1] + cz * dir[2];
            if proj < 0.0 || proj > best_t {
                continue;
            }
            let px = cx - dir[0] * proj;
            let py = cy - dir[1] * proj;
            let pz = cz - dir[2] * proj;
            if px * px + py * py + pz * pz <= 0.85 * 0.85 {
                best_t = proj;
                best_idx = Some(idx);
            }
        }
        best_idx
    }

    pub fn damage_mob_at(&mut self, idx: usize, damage: f64, from_x: f64, from_z: f64) -> bool {
        let Some(mob) = self.mobs.get_mut(idx) else {
            return false;
        };
        if mob.dead {
            return false;
        }
        mob.hp = (mob.hp - damage).max(0.0);
        let dx = mob.x - from_x;
        let dz = mob.z - from_z;
        let len = dx.hypot(dz).max(0.001);
        mob.vx += (dx / len) * 5.2;
        mob.vz += (dz / len) * 5.2;
        mob.vy = 3.4;
        if mob.hp <= 0.0 {
            mob.dead = true;
            mob.dying_timer = 0.6;
            true
        } else {
            false
        }
    }

    pub fn step(&mut self, dt: f64) {
        for mob in &mut self.mobs {
            if mob.dying_timer > 0.0 {
                mob.dying_timer = (mob.dying_timer - dt).max(0.0);
                continue;
            }
            mob.x += mob.vx * dt;
            mob.z += mob.vz * dt;
            let damp = (-6.0 * dt).exp();
            mob.vx *= damp;
            mob.vz *= damp;
            mob.vy = (mob.vy - 18.0 * dt).max(-16.0);
        }
        self.mobs.retain(|m| !m.dead || m.dying_timer > 0.0);
    }
}

/// Abstract voxel world interface so `MinecraftEngine` works with both the built-in
/// `SparseVoxelWorld` and the full chunked `VoxelWorld` once `world.ts` is ported.
pub trait EngineWorld: LodTerrainSampler {
    fn seed(&self) -> &str;
    fn dimension_id(&self) -> DimensionId;
    fn preset_id(&self) -> WorldPresetId;
    fn terrain_version(&self) -> u64;
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId;
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool;
    fn get_biome_at(&self, x: i32, z: i32) -> LodBiome;
    fn get_surface_height_at(&self, x: i32, z: i32) -> i32;
    fn find_highest_solid_y(&self, x: i32, z: i32) -> i32;
    fn find_safe_spawn(&self) -> [f64; 3];
    fn mark_chunk_dirty(&mut self, cx: i32, cz: i32);
    fn is_chunk_dirty(&self, cx: i32, cz: i32) -> bool;
    fn clear_chunk_dirty(&mut self, cx: i32, cz: i32);
    fn prune_distant_chunks(&mut self, pcx: i32, pcz: i32, max_radius: i32, cache_limit: usize);
    fn export_modifications(&self) -> Vec<WorldModification>;
    fn import_modifications(&mut self, mods: &[WorldModification]);
}

/// Zero-cost mutable adapter bridging any `EngineWorld` into `PortalWorldAdapter`,
/// `EndWorldAdapter`, and `FluidWorldAdapter` without method-name ambiguity on `W`.
#[derive(Debug)]
pub struct EngineWorldBridge<'a, W: EngineWorld>(pub &'a mut W);

impl<W: EngineWorld> PortalWorldAdapter for EngineWorldBridge<'_, W> {
    #[inline]
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
        self.0.get_block(x, y, z)
    }

    #[inline]
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
        self.0.set_block(x, y, z, id)
    }
}

impl<W: EngineWorld> EndWorldAdapter for EngineWorldBridge<'_, W> {
    #[inline]
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
        self.0.get_block(x, y, z)
    }

    #[inline]
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
        self.0.set_block(x, y, z, id)
    }
}

impl<W: EngineWorld> FluidWorldAdapter for EngineWorldBridge<'_, W> {
    #[inline]
    fn dimension(&self) -> DimensionId {
        self.0.dimension_id()
    }

    #[inline]
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
        self.0.get_block(x, y, z)
    }

    #[inline]
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
        self.0.set_block(x, y, z, id)
    }
}

/// Zero-cost read-only adapter bridging `&W` into `FluidWorldAdapter` for flow queries.
#[derive(Debug)]
pub struct EngineWorldRefBridge<'a, W: EngineWorld>(pub &'a W);

impl<W: EngineWorld> FluidWorldAdapter for EngineWorldRefBridge<'_, W> {
    #[inline]
    fn dimension(&self) -> DimensionId {
        self.0.dimension_id()
    }

    #[inline]
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
        self.0.get_block(x, y, z)
    }

    #[inline]
    fn set_block(&mut self, _x: i32, _y: i32, _z: i32, _id: BlockId) -> bool {
        false
    }
}

/// Zero-dependency deterministic seeded voxel world backed by sparse `u64`-packed overrides.
#[derive(Debug, Clone)]
pub struct SparseVoxelWorld {
    seed: String,
    dimension: DimensionId,
    preset: WorldPresetId,
    noise: SeededNoise,
    overrides: HashMap<u64, BlockId>,
    modifications: HashMap<(i32, i32, i32), BlockId>,
    dirty_chunks: HashSet<u32>,
    loaded_chunks: HashSet<u32>,
    terrain_version: u64,
}

impl SparseVoxelWorld {
    #[must_use]
    pub fn new(seed: &str, dimension: DimensionId, preset: WorldPresetId) -> Self {
        let salt = match dimension {
            DimensionId::Overworld => seed.to_string(),
            DimensionId::Nether => format!("{seed}:nether"),
            DimensionId::End => format!("{seed}:end"),
        };
        Self {
            seed: seed.to_string(),
            dimension,
            preset,
            noise: SeededNoise::from_seed_str(&salt),
            overrides: HashMap::with_capacity(2048),
            modifications: HashMap::with_capacity(1024),
            dirty_chunks: HashSet::with_capacity(64),
            loaded_chunks: HashSet::with_capacity(256),
            terrain_version: 1,
        }
    }

    #[inline]
    fn procedural_block(&self, x: i32, y: i32, z: i32) -> BlockId {
        if y < 0 || y >= 64 {
            return BlockId::AIR;
        }
        if y == 0 && self.preset != WorldPresetId::Skyblock && self.dimension != DimensionId::End {
            return BlockId::BEDROCK;
        }
        match self.dimension {
            DimensionId::End => {
                let dist_sq = x * x + z * z;
                if dist_sq <= 34 * 34 && (18..=24).contains(&y) {
                    BlockId::END_STONE
                } else {
                    BlockId::AIR
                }
            }
            DimensionId::Nether => {
                if y >= 58 || y <= 4 {
                    BlockId::NETHERRACK
                } else if y <= 16 {
                    BlockId::LAVA
                } else {
                    let h = self.surface_height_raw(x, z);
                    if y <= h { BlockId::NETHERRACK } else { BlockId::AIR }
                }
            }
            DimensionId::Overworld => {
                if self.preset == WorldPresetId::Skyblock {
                    if (-4..=4).contains(&x) && (-4..=4).contains(&z) && (18..=22).contains(&y) {
                        return if y == 22 { BlockId::GRASS } else { BlockId::DIRT };
                    }
                    return BlockId::AIR;
                }
                let h = self.surface_height_raw(x, z);
                if y > h {
                    if y <= SEA_LEVEL && self.preset != WorldPresetId::Superflat {
                        BlockId::WATER
                    } else {
                        BlockId::AIR
                    }
                } else if y == h {
                    match self.biome_raw(x, z) {
                        LodBiome::Desert => BlockId::SAND,
                        LodBiome::SnowyPeaks => BlockId::SNOW,
                        _ => BlockId::GRASS,
                    }
                } else if y >= h - 3 {
                    if self.biome_raw(x, z) == LodBiome::Desert {
                        BlockId::SAND
                    } else {
                        BlockId::DIRT
                    }
                } else {
                    BlockId::STONE
                }
            }
        }
    }

    #[inline]
    fn biome_raw(&self, x: i32, z: i32) -> LodBiome {
        match self.dimension {
            DimensionId::Nether => LodBiome::NetherWastes,
            DimensionId::End => LodBiome::TheEnd,
            DimensionId::Overworld => {
                if self.preset == WorldPresetId::Superflat {
                    return LodBiome::Plains;
                }
                let n = self.noise.noise_2d(f64::from(x) * 0.004, f64::from(z) * 0.004);
                if n < -0.3 {
                    LodBiome::SnowyPeaks
                } else if n < -0.05 {
                    LodBiome::OakForest
                } else if n < 0.25 {
                    LodBiome::Plains
                } else {
                    LodBiome::Desert
                }
            }
        }
    }

    #[inline]
    fn surface_height_raw(&self, x: i32, z: i32) -> i32 {
        match self.dimension {
            DimensionId::End => 24,
            DimensionId::Nether => {
                let h = self.noise.fbm_2d(f64::from(x) * 0.02, f64::from(z) * 0.02, 3, 2.0, 0.5);
                (26.0 + h * 8.0).round() as i32
            }
            DimensionId::Overworld => {
                if self.preset == WorldPresetId::Superflat {
                    return 22;
                }
                if self.preset == WorldPresetId::Skyblock {
                    return 22;
                }
                let amp = if self.preset == WorldPresetId::Amplified {
                    18.0
                } else {
                    9.0
                };
                let h = self.noise.fbm_2d(f64::from(x) * 0.012, f64::from(z) * 0.012, 3, 2.0, 0.5);
                (24.0 + h * amp).round().clamp(12.0, 54.0) as i32
            }
        }
    }
}

impl LodTerrainSampler for SparseVoxelWorld {
    fn dimension(&self) -> NavDimensionId {
        to_nav_dimension(self.dimension)
    }

    fn world_preset(&self) -> LodWorldPreset {
        match self.preset {
            WorldPresetId::Default => LodWorldPreset::Default,
            WorldPresetId::Superflat => LodWorldPreset::Superflat,
            WorldPresetId::Skyblock => LodWorldPreset::Skyblock,
            WorldPresetId::Amplified => LodWorldPreset::Amplified,
            WorldPresetId::NeoArchipelago => LodWorldPreset::Islands,
        }
    }

    fn biome_at(&self, x: i32, z: i32) -> LodBiome {
        self.biome_raw(x, z)
    }

    fn surface_height_at(&self, x: i32, z: i32, _known_biome: Option<LodBiome>) -> i32 {
        self.surface_height_raw(x, z)
    }
}

impl EngineWorld for SparseVoxelWorld {
    fn seed(&self) -> &str {
        &self.seed
    }

    fn dimension_id(&self) -> DimensionId {
        self.dimension
    }

    fn preset_id(&self) -> WorldPresetId {
        self.preset
    }

    fn terrain_version(&self) -> u64 {
        self.terrain_version
    }

    #[inline]
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
        if let Some(&id) = self.overrides.get(&pack_block_key(x, y, z)) {
            id
        } else {
            self.procedural_block(x, y, z)
        }
    }

    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
        if !(0..64).contains(&y) {
            return false;
        }
        let key = pack_block_key(x, y, z);
        self.overrides.insert(key, id);
        self.modifications.insert((x, y, z), id);
        let cx = x.div_euclid(CHUNK_SIZE);
        let cz = z.div_euclid(CHUNK_SIZE);
        let ckey = fast_chunk_key(cx, cz);
        self.dirty_chunks.insert(ckey);
        self.loaded_chunks.insert(ckey);
        self.terrain_version = self.terrain_version.wrapping_add(1);
        true
    }

    fn get_biome_at(&self, x: i32, z: i32) -> LodBiome {
        self.biome_raw(x, z)
    }

    fn get_surface_height_at(&self, x: i32, z: i32) -> i32 {
        self.surface_height_raw(x, z)
    }

    fn find_highest_solid_y(&self, x: i32, z: i32) -> i32 {
        for y in (0..64).rev() {
            if is_block_solid(self.get_block(x, y, z)) {
                return y;
            }
        }
        0
    }

    fn find_safe_spawn(&self) -> [f64; 3] {
        let y = self.find_highest_solid_y(0, 0);
        [0.5, f64::from((y + 1).max(22)), 0.5]
    }

    fn mark_chunk_dirty(&mut self, cx: i32, cz: i32) {
        self.dirty_chunks.insert(fast_chunk_key(cx, cz));
    }

    fn is_chunk_dirty(&self, cx: i32, cz: i32) -> bool {
        self.dirty_chunks.contains(&fast_chunk_key(cx, cz))
    }

    fn clear_chunk_dirty(&mut self, cx: i32, cz: i32) {
        self.dirty_chunks.remove(&fast_chunk_key(cx, cz));
    }

    fn prune_distant_chunks(&mut self, _pcx: i32, _pcz: i32, _max_radius: i32, cache_limit: usize) {
        if self.loaded_chunks.len() > cache_limit {
            self.loaded_chunks.clear();
        }
    }

    fn export_modifications(&self) -> Vec<WorldModification> {
        self.modifications
            .iter()
            .map(|(&(x, y, z), &id)| WorldModification { x, y, z, id })
            .collect()
    }

    fn import_modifications(&mut self, mods: &[WorldModification]) {
        for m in mods {
            self.set_block(m.x, m.y, m.z, m.id);
        }
    }
}

#[must_use]
pub const fn to_nav_dimension(dim: DimensionId) -> NavDimensionId {
    match dim {
        DimensionId::Overworld => NavDimensionId::Overworld,
        DimensionId::Nether => NavDimensionId::Nether,
        DimensionId::End => NavDimensionId::TheEnd,
    }
}

#[must_use]
pub const fn from_nav_dimension(dim: NavDimensionId) -> DimensionId {
    match dim {
        NavDimensionId::Overworld => DimensionId::Overworld,
        NavDimensionId::Nether => DimensionId::Nether,
        NavDimensionId::TheEnd => DimensionId::End,
    }
}

#[must_use]
pub const fn to_acoustic_dimension(dim: DimensionId) -> AcousticDimension {
    match dim {
        DimensionId::Overworld => AcousticDimension::Overworld,
        DimensionId::Nether => AcousticDimension::Nether,
        DimensionId::End => AcousticDimension::TheEnd,
    }
}

#[must_use]
pub const fn default_acoustic_profile() -> AcousticProfile {
    AcousticProfile {
        zone: AcousticZoneId::Outdoor,
        label_ru: acoustic_zone_label_ru(AcousticZoneId::Outdoor),
        enclosure: 0.0,
        avg_reflect_dist: 14.0,
        stone_ratio: 0.0,
        wood_ratio: 0.0,
        foliage_ratio: 0.0,
        outdoor_reverb_send: 0.14,
        room_reverb_send: 0.03,
        cave_reverb_send: 0.02,
        master_lpf_hz: 20_000.0,
        cave_ambience_gain: 0.0,
        dimension_drone_gain: 0.0,
    }
}

/// Complete immutable HUD snapshot emitted to the UI layer (1:1 parity with `HudSnapshot` in TS).
#[derive(Debug, Clone, PartialEq)]
pub struct HudSnapshot {
    pub app_state: AppState,
    pub mode: GameMode,
    pub difficulty: DifficultyId,
    pub world_preset: WorldPresetId,
    pub dimension: DimensionId,
    pub graphics_quality: GraphicsQuality,
    pub shader_pack_enabled: bool,
    pub shader_mode: ShaderMode,
    pub color_grade: ColorGradeId,
    pub handheld_light_label: String,
    pub combo_streak: u32,
    pub combo_best_streak: u32,
    pub combo_last_crit: bool,
    pub structures_built: u32,
    pub biomes_visited_count: usize,
    pub biome_banner_ru: Option<String>,
    pub seed: String,
    pub hp: u32,
    pub max_hp: u32,
    pub hunger: u32,
    pub max_hunger: u32,
    pub oxygen: f64,
    pub max_oxygen: f64,
    pub armor: ArmorLoadout,
    pub armor_defense: u32,
    pub max_armor_defense: u32,
    pub armor_toughness: u32,
    pub max_armor_toughness: u32,
    pub xp_level: u32,
    pub xp_progress: f64,
    pub selected_slot: usize,
    pub inventory: Vec<Option<InventorySlot>>,
    pub offhand_slot: Option<InventorySlot>,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub facing: CardinalDirection,
    pub heading_deg: u16,
    pub biome: LodBiome,
    pub time_label: TimeLabel,
    pub time_of_day: f64,
    pub weather: WeatherType,
    pub camera_view: CameraView,
    pub day_count: u32,
    pub flying: bool,
    pub gliding: bool,
    pub underwater: bool,
    pub in_lava: bool,
    pub blocking_with_shield: bool,
    pub riding_boat: bool,
    pub riding_horse: bool,
    pub riding_minecart: bool,
    pub horse_jump_charge: f64,
    pub spyglass_zooming: bool,
    pub quick_zooming: bool,
    pub now_playing_disc: Option<String>,
    pub active_beacon: Option<ActiveBeaconHud>,
    pub beacon_effect: Option<BeaconEffectId>,
    pub bow_charge: f64,
    pub attack_charge: f64,
    pub portal_overlay: f64,
    pub active_boss: Option<ActiveBossHud>,
    pub target_mob: Option<InspectedMobHud>,
    pub hit_marker: f64,
    pub hit_marker_crit: bool,
    pub status_effects: Vec<ActiveStatusEffect>,
    pub active_chest_slots: Option<Vec<Option<InventorySlot>>>,
    pub active_enchant_bookshelves: u32,
    pub damage_flash: f64,
    pub pointer_locked: bool,
    pub target_block_id: Option<BlockId>,
    pub target_block_name: Option<String>,
    pub target_block_pos: Option<[i32; 3]>,
    pub arrow_count: u32,
    pub mining_progress: f64,
    pub blocks_mined: u32,
    pub blocks_placed: u32,
    pub mobs_defeated: u32,
    pub game_rules: GameRulesState,
    pub stats: PersistedWorldStats,
    pub last_death_pos: Option<DeathLocation>,
    pub undo_depth: usize,
    pub using_crafting_table: bool,
    pub has_custom_spawn: bool,
    pub muted: bool,
    pub audio_settings: AudioSettings,
    pub sound2_enabled: bool,
    pub acoustic_zone_label: &'static str,
    pub nearby_emitters: NearbyWorldEmitters,
    pub player_settings: PlayerSettings,
    pub render_distance: i32,
    pub toast_message: Option<String>,
    pub advancement_banner: Option<AdvancementDef>,
    pub advancements_unlocked: usize,
    pub advancements_total: usize,
    pub unlocked_advancement_ids: Vec<AdvancementId>,
    pub pickup_feed: Vec<PickupFeedItem>,
    pub hotbar_pulse_tokens: [u32; HOTBAR_SIZE],
    pub backpack_pulse_token: u32,
    pub raid: RaidHudState,
    pub totem_flash: f64,
    pub darkness_pulse: f64,
    pub conduit_active: bool,
    pub hero_of_village: bool,
    pub chat_open: bool,
    pub chat_messages: Vec<ChatMessage>,
    pub waypoints: Vec<WorldWaypoint>,
    pub fps: u32,
    pub frame_time_ms: f64,
    pub render_backend: RenderBackendKind,
    pub render_backend_label: String,
    pub is_software_renderer: bool,
    pub ultra_assets: UltraAssetsHudStatus,
    pub multiplayer: MultiplayerHudSnapshot,
}
