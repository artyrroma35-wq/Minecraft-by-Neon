//! Pure Rust Ultra Asset pack registry: 26 GLB models, 44 lossless FLAC tracks, 4K/8K/16K atlas URLs,
//! spawn prop placement planner, and preference serialization.
//! Ported 1:1 from `src/game/ultraAssets.ts`.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UltraAssetPrefs {
    pub enable_4k_textures: bool,
    pub enable_ultra_models: bool,
    pub enable_flac_audio: bool,
}

impl Default for UltraAssetPrefs {
    fn default() -> Self {
        Self {
            enable_4k_textures: true,
            enable_ultra_models: true,
            enable_flac_audio: true,
        }
    }
}

pub const ULTRA_ASSETS_PREFS_KEY: &str = "blockcraft_ultra_assets_v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModelKind {
    Mob,
    Prop,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UltraModelSpec {
    pub id: &'static str,
    pub label: &'static str,
    pub url: &'static str,
    pub kind: ModelKind,
    pub target_height_blocks: f32,
    pub animated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlacRole {
    Music,
    AmbientLoop,
    Wildlife,
    Sfx,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UltraFlacTrackSpec {
    pub id: &'static str,
    pub label: &'static str,
    pub url: &'static str,
    pub role: FlacRole,
    pub gain_scale: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UltraWorldPlacement {
    pub key: &'static str,
    pub model_id: &'static str,
    pub offset_x: f32,
    pub offset_z: f32,
    pub yaw_rad: f32,
    pub scale_mul: f32,
}

pub const ULTRA_3D_MODELS: &[UltraModelSpec] = &[
    UltraModelSpec { id: "prop_campfire", label: "Майнкрафт костёр (3D GLB)", url: "/assets/models/minecraft/prop_campfire.glb", kind: ModelKind::Prop, target_height_blocks: 0.78, animated: true },
    UltraModelSpec { id: "prop_enchanting_table", label: "Стол зачарований с книгой (3D GLB)", url: "/assets/models/minecraft/prop_enchanting_table.glb", kind: ModelKind::Prop, target_height_blocks: 1.38, animated: true },
    UltraModelSpec { id: "prop_anvil", label: "Кованая наковальня (3D GLB)", url: "/assets/models/minecraft/prop_anvil.glb", kind: ModelKind::Prop, target_height_blocks: 0.98, animated: false },
    UltraModelSpec { id: "prop_jack_o_lantern", label: "Светильник Джека (3D GLB)", url: "/assets/models/minecraft/prop_jack_o_lantern.glb", kind: ModelKind::Prop, target_height_blocks: 0.96, animated: false },
    UltraModelSpec { id: "prop_chest", label: "Сундук с замком (3D GLB)", url: "/assets/models/minecraft/prop_chest.glb", kind: ModelKind::Prop, target_height_blocks: 0.92, animated: false },
    UltraModelSpec { id: "pig", label: "Свинья (100× GLB)", url: "/assets/models/minecraft/pig.glb", kind: ModelKind::Mob, target_height_blocks: 0.95, animated: true },
    UltraModelSpec { id: "sheep", label: "Овца (100× GLB)", url: "/assets/models/minecraft/sheep.glb", kind: ModelKind::Mob, target_height_blocks: 1.24, animated: true },
    UltraModelSpec { id: "cow", label: "Корова (100× GLB)", url: "/assets/models/minecraft/cow.glb", kind: ModelKind::Mob, target_height_blocks: 1.36, animated: true },
    UltraModelSpec { id: "chicken", label: "Курица (100× GLB)", url: "/assets/models/minecraft/chicken.glb", kind: ModelKind::Mob, target_height_blocks: 0.78, animated: true },
    UltraModelSpec { id: "wolf", label: "Волк (100× GLB)", url: "/assets/models/minecraft/wolf.glb", kind: ModelKind::Mob, target_height_blocks: 0.96, animated: true },
    UltraModelSpec { id: "horse", label: "Лошадь (100× GLB)", url: "/assets/models/minecraft/horse.glb", kind: ModelKind::Mob, target_height_blocks: 2.1, animated: true },
    UltraModelSpec { id: "villager", label: "Житель-торговец (100× GLB)", url: "/assets/models/minecraft/villager.glb", kind: ModelKind::Mob, target_height_blocks: 2.04, animated: true },
    UltraModelSpec { id: "zombie", label: "Зомби (100× GLB)", url: "/assets/models/minecraft/zombie.glb", kind: ModelKind::Mob, target_height_blocks: 1.94, animated: true },
    UltraModelSpec { id: "skeleton", label: "Скелет с луком (100× GLB)", url: "/assets/models/minecraft/skeleton.glb", kind: ModelKind::Mob, target_height_blocks: 1.94, animated: true },
    UltraModelSpec { id: "creeper", label: "Крипер (100× GLB)", url: "/assets/models/minecraft/creeper.glb", kind: ModelKind::Mob, target_height_blocks: 1.82, animated: true },
    UltraModelSpec { id: "spider", label: "Паук (100× GLB)", url: "/assets/models/minecraft/spider.glb", kind: ModelKind::Mob, target_height_blocks: 0.72, animated: true },
    UltraModelSpec { id: "enderman", label: "Эндермен (100× GLB)", url: "/assets/models/minecraft/enderman.glb", kind: ModelKind::Mob, target_height_blocks: 2.75, animated: true },
    UltraModelSpec { id: "blaze", label: "Ифрит (100× GLB)", url: "/assets/models/minecraft/blaze.glb", kind: ModelKind::Mob, target_height_blocks: 2.08, animated: true },
    UltraModelSpec { id: "wither_boss", label: "Хранитель Незера (100× GLB)", url: "/assets/models/minecraft/wither_boss.glb", kind: ModelKind::Mob, target_height_blocks: 2.9, animated: true },
    UltraModelSpec { id: "warden", label: "Хранитель Глубин (100× GLB)", url: "/assets/models/minecraft/warden.glb", kind: ModelKind::Mob, target_height_blocks: 3.05, animated: true },
    UltraModelSpec { id: "piglin", label: "Пиглин (100× GLB)", url: "/assets/models/minecraft/piglin.glb", kind: ModelKind::Mob, target_height_blocks: 1.96, animated: true },
    UltraModelSpec { id: "pillager", label: "Разбойник (100× GLB)", url: "/assets/models/minecraft/pillager.glb", kind: ModelKind::Mob, target_height_blocks: 2.0, animated: true },
    UltraModelSpec { id: "evoker", label: "Вызыватель (100× GLB)", url: "/assets/models/minecraft/evoker.glb", kind: ModelKind::Mob, target_height_blocks: 2.0, animated: true },
    UltraModelSpec { id: "ravager", label: "Разоритель (100× GLB)", url: "/assets/models/minecraft/ravager.glb", kind: ModelKind::Mob, target_height_blocks: 2.15, animated: true },
    UltraModelSpec { id: "dolphin", label: "Дельфин (100× GLB)", url: "/assets/models/minecraft/dolphin.glb", kind: ModelKind::Mob, target_height_blocks: 1.0, animated: true },
    UltraModelSpec { id: "guardian", label: "Древний Страж (100× GLB)", url: "/assets/models/minecraft/guardian.glb", kind: ModelKind::Mob, target_height_blocks: 1.9, animated: true },
];

pub const ULTRA_FLAC_SOUNDS: &[UltraFlacTrackSpec] = &[
    UltraFlacTrackSpec { id: "calm_cube", label: "Главная тема (24-bit FLAC)", url: "/assets/audio/calm_cube.flac", role: FlacRole::Music, gain_scale: 0.34 },
    UltraFlacTrackSpec { id: "ambient_piano", label: "Фортепиано (FLAC)", url: "/assets/audio/ambient_piano.flac", role: FlacRole::Music, gain_scale: 0.34 },
    UltraFlacTrackSpec { id: "cave_ambience", label: "Пещерный эмбиент (FLAC)", url: "/assets/audio/cave_ambience.flac", role: FlacRole::AmbientLoop, gain_scale: 0.32 },
    UltraFlacTrackSpec { id: "forest_birds", label: "Утренние птицы (FLAC)", url: "/assets/audio/forest_birds.flac", role: FlacRole::Wildlife, gain_scale: 0.32 },
    UltraFlacTrackSpec { id: "rain_storm", label: "Дождь и гроза (FLAC)", url: "/assets/audio/rain_storm.flac", role: FlacRole::AmbientLoop, gain_scale: 0.55 },
    UltraFlacTrackSpec { id: "thunder_boom", label: "Раскат грома (FLAC)", url: "/assets/audio/thunder_boom.flac", role: FlacRole::Sfx, gain_scale: 0.65 },
    UltraFlacTrackSpec { id: "river_water", label: "Поток воды (FLAC)", url: "/assets/audio/river_water.flac", role: FlacRole::AmbientLoop, gain_scale: 0.42 },
    UltraFlacTrackSpec { id: "wind_breeze", label: "Лесной ветер (FLAC)", url: "/assets/audio/wind_breeze.flac", role: FlacRole::AmbientLoop, gain_scale: 0.34 },
    UltraFlacTrackSpec { id: "campfire_crackle", label: "Треск костра (FLAC)", url: "/assets/audio/campfire_crackle.flac", role: FlacRole::Sfx, gain_scale: 0.46 },
    UltraFlacTrackSpec { id: "step_dirt", label: "Шаги по траве/земле (FLAC)", url: "/assets/audio/step_dirt.flac", role: FlacRole::Sfx, gain_scale: 0.34 },
    UltraFlacTrackSpec { id: "step_stone", label: "Шаги по камню (FLAC)", url: "/assets/audio/step_stone.flac", role: FlacRole::Sfx, gain_scale: 0.36 },
    UltraFlacTrackSpec { id: "step_wood", label: "Шаги по дереву (FLAC)", url: "/assets/audio/step_wood.flac", role: FlacRole::Sfx, gain_scale: 0.38 },
    UltraFlacTrackSpec { id: "step_sand", label: "Шаги по песку (FLAC)", url: "/assets/audio/step_sand.flac", role: FlacRole::Sfx, gain_scale: 0.32 },
    UltraFlacTrackSpec { id: "step_snow", label: "Шаги по снегу (FLAC)", url: "/assets/audio/step_snow.flac", role: FlacRole::Sfx, gain_scale: 0.34 },
    UltraFlacTrackSpec { id: "step_glass", label: "Шаги по стеклу (FLAC)", url: "/assets/audio/step_glass.flac", role: FlacRole::Sfx, gain_scale: 0.32 },
    UltraFlacTrackSpec { id: "step_water", label: "Шаги по воде (FLAC)", url: "/assets/audio/step_water.flac", role: FlacRole::Sfx, gain_scale: 0.38 },
    UltraFlacTrackSpec { id: "dig_dirt", label: "Копка земли (FLAC)", url: "/assets/audio/dig_dirt.flac", role: FlacRole::Sfx, gain_scale: 0.54 },
    UltraFlacTrackSpec { id: "dig_stone", label: "Добыча камня (FLAC)", url: "/assets/audio/dig_stone.flac", role: FlacRole::Sfx, gain_scale: 0.58 },
    UltraFlacTrackSpec { id: "dig_wood", label: "Рубка дерева (FLAC)", url: "/assets/audio/dig_wood.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "dig_leaves", label: "Шуршание листвы (FLAC)", url: "/assets/audio/dig_leaves.flac", role: FlacRole::Sfx, gain_scale: 0.44 },
    UltraFlacTrackSpec { id: "dig_gravel", label: "Копка песка/гравия (FLAC)", url: "/assets/audio/dig_gravel.flac", role: FlacRole::Sfx, gain_scale: 0.52 },
    UltraFlacTrackSpec { id: "break_glass", label: "Разбитие стекла (FLAC)", url: "/assets/audio/break_glass.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "break_node", label: "Слом блока (FLAC)", url: "/assets/audio/break_node.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "place_block", label: "Установка блока (FLAC)", url: "/assets/audio/place_block.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "place_stone", label: "Установка камня (FLAC)", url: "/assets/audio/place_stone.flac", role: FlacRole::Sfx, gain_scale: 0.58 },
    UltraFlacTrackSpec { id: "place_metal", label: "Установка металла (FLAC)", url: "/assets/audio/place_metal.flac", role: FlacRole::Sfx, gain_scale: 0.54 },
    UltraFlacTrackSpec { id: "fall_land", label: "Приземление (FLAC)", url: "/assets/audio/fall_land.flac", role: FlacRole::Sfx, gain_scale: 0.58 },
    UltraFlacTrackSpec { id: "splash", label: "Всплеск воды (FLAC)", url: "/assets/audio/splash.flac", role: FlacRole::Sfx, gain_scale: 0.52 },
    UltraFlacTrackSpec { id: "eat", label: "Еда (FLAC)", url: "/assets/audio/eat.flac", role: FlacRole::Sfx, gain_scale: 0.52 },
    UltraFlacTrackSpec { id: "hurt", label: "Получение урона (FLAC)", url: "/assets/audio/hurt.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "pickup", label: "Подбор предмета (FLAC)", url: "/assets/audio/pickup.flac", role: FlacRole::Sfx, gain_scale: 0.48 },
    UltraFlacTrackSpec { id: "bow_shoot", label: "Выстрел из лука (FLAC)", url: "/assets/audio/bow_shoot.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "tnt_ignite", label: "Поджиг динамита (FLAC)", url: "/assets/audio/tnt_ignite.flac", role: FlacRole::Sfx, gain_scale: 0.52 },
    UltraFlacTrackSpec { id: "tnt_explode", label: "Взрыв динамита (FLAC)", url: "/assets/audio/tnt_explode.flac", role: FlacRole::Sfx, gain_scale: 0.72 },
    UltraFlacTrackSpec { id: "anvil_clang", label: "Наковальня (FLAC)", url: "/assets/audio/anvil_clang.flac", role: FlacRole::Sfx, gain_scale: 0.58 },
    UltraFlacTrackSpec { id: "metal_clang", label: "Звон металла (FLAC)", url: "/assets/audio/metal_clang.flac", role: FlacRole::Sfx, gain_scale: 0.52 },
    UltraFlacTrackSpec { id: "door_open", label: "Открытие двери (FLAC)", url: "/assets/audio/door_open.flac", role: FlacRole::Sfx, gain_scale: 0.54 },
    UltraFlacTrackSpec { id: "door_close", label: "Закрытие двери (FLAC)", url: "/assets/audio/door_close.flac", role: FlacRole::Sfx, gain_scale: 0.54 },
    UltraFlacTrackSpec { id: "chest_open", label: "Открытие сундука (FLAC)", url: "/assets/audio/chest_open.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
    UltraFlacTrackSpec { id: "chest_close", label: "Закрытие сундука (FLAC)", url: "/assets/audio/chest_close.flac", role: FlacRole::Sfx, gain_scale: 0.54 },
    UltraFlacTrackSpec { id: "enchant", label: "Зачарование (FLAC)", url: "/assets/audio/enchant.flac", role: FlacRole::Sfx, gain_scale: 0.58 },
    UltraFlacTrackSpec { id: "portal", label: "Портал Незера (FLAC)", url: "/assets/audio/portal.flac", role: FlacRole::Sfx, gain_scale: 0.48 },
    UltraFlacTrackSpec { id: "xp_orb", label: "Сфера опыта (FLAC)", url: "/assets/audio/xp_orb.flac", role: FlacRole::Sfx, gain_scale: 0.48 },
    UltraFlacTrackSpec { id: "level_up", label: "Повышение уровня (FLAC)", url: "/assets/audio/level_up.flac", role: FlacRole::Sfx, gain_scale: 0.56 },
];

#[must_use]
pub const fn plan_spawn_ultra_props() -> [UltraWorldPlacement; 5] {
    [
        UltraWorldPlacement { key: "mc_yard_jack_o_lantern", model_id: "prop_jack_o_lantern", offset_x: -39.5, offset_z: 43.2, yaw_rad: 0.22, scale_mul: 1.0 },
        UltraWorldPlacement { key: "mc_yard_enchanting_table", model_id: "prop_enchanting_table", offset_x: -37.2, offset_z: 42.6, yaw_rad: -0.25, scale_mul: 1.0 },
        UltraWorldPlacement { key: "mc_yard_campfire", model_id: "prop_campfire", offset_x: -41.5, offset_z: 44.5, yaw_rad: 0.0, scale_mul: 1.0 },
        UltraWorldPlacement { key: "mc_yard_chest", model_id: "prop_chest", offset_x: -38.4, offset_z: 44.0, yaw_rad: -0.32, scale_mul: 1.0 },
        UltraWorldPlacement { key: "mc_yard_anvil", model_id: "prop_anvil", offset_x: -36.5, offset_z: 43.8, yaw_rad: -0.52, scale_mul: 1.0 },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_counts_match_26_models_and_44_flac_tracks() {
        assert_eq!(ULTRA_3D_MODELS.len(), 26);
        assert_eq!(ULTRA_FLAC_SOUNDS.len(), 44);
        assert_eq!(plan_spawn_ultra_props().len(), 5);
    }
}
