export interface UltraAssetPrefs {
  enable4kTextures: boolean;
  enableUltraModels: boolean;
  enableFlacAudio: boolean;
}

export type PbrAtlasTier = '8K' | '4K' | '2K' | '1K' | '512';

export interface UltraAssetStatus {
  texturesPbrEnabled: boolean;
  texturesPbrReady: boolean;
  texturesPbrResolution: string;
  texturesPbrTier: PbrAtlasTier;
  ktx2BasisReady: boolean;
  ktx2Formats: string[];
  modelsEnabled: boolean;
  modelsLoaded: number;
  modelsTotal: number;
  modelsTriangles: number;
  flacEnabled: boolean;
  flacLoaded: number;
  flacTotal: number;
}

export type MinecraftGlbModelId =
  | 'pig'
  | 'sheep'
  | 'cow'
  | 'chicken'
  | 'wolf'
  | 'horse'
  | 'villager'
  | 'zombie'
  | 'skeleton'
  | 'creeper'
  | 'spider'
  | 'enderman'
  | 'blaze'
  | 'wither_boss'
  | 'warden'
  | 'piglin'
  | 'pillager'
  | 'evoker'
  | 'ravager'
  | 'dolphin'
  | 'guardian'
  | 'prop_campfire'
  | 'prop_enchanting_table'
  | 'prop_anvil'
  | 'prop_jack_o_lantern'
  | 'prop_chest';

/** Backwards-compatible alias for model IDs across engine modules. */
export type VoxelModelId = MinecraftGlbModelId;

export interface UltraModelSpec {
  id: MinecraftGlbModelId;
  label: string;
  url: string;
  kind: 'mob' | 'prop';
  targetHeightBlocks: number;
  animated: boolean;
  source: string;
}

export type UltraFlacId =
  | 'ambient_piano'
  | 'calm_cube'
  | 'cave_ambience'
  | 'forest_birds'
  | 'rain_storm'
  | 'thunder_boom'
  | 'river_water'
  | 'wind_breeze'
  | 'campfire_crackle'
  | 'step_dirt'
  | 'step_stone'
  | 'step_wood'
  | 'step_sand'
  | 'step_snow'
  | 'step_glass'
  | 'step_water'
  | 'dig_dirt'
  | 'dig_stone'
  | 'dig_wood'
  | 'dig_leaves'
  | 'dig_gravel'
  | 'break_glass'
  | 'break_node'
  | 'place_block'
  | 'place_stone'
  | 'place_metal'
  | 'fall_land'
  | 'splash'
  | 'eat'
  | 'hurt'
  | 'pickup'
  | 'bow_shoot'
  | 'tnt_ignite'
  | 'tnt_explode'
  | 'anvil_clang'
  | 'metal_clang'
  | 'door_open'
  | 'door_close'
  | 'chest_open'
  | 'chest_close'
  | 'enchant'
  | 'portal'
  | 'xp_orb'
  | 'level_up';

export interface UltraFlacTrackSpec {
  id: UltraFlacId;
  label: string;
  url: string;
  role: 'music' | 'ambient_loop' | 'wildlife' | 'sfx';
  gainScale: number;
}

export interface UltraWorldPlacement {
  key: string;
  modelId: MinecraftGlbModelId;
  offsetX: number;
  offsetZ: number;
  yawRad: number;
  scaleMul: number;
}

export const ULTRA_ASSETS_PREFS_KEY = 'blockcraft_ultra_assets_v1';

export const DEFAULT_ULTRA_ASSET_PREFS: UltraAssetPrefs = {
  enable4kTextures: true,
  enableUltraModels: true,
  enableFlacAudio: true,
};

export const ULTRA_8K_ATLAS_URLS = {
  diffuse: '/assets/textures/8k/atlas_8k_diffuse.webp',
  normal: '/assets/textures/8k/atlas_8k_normal.webp',
  arm: '/assets/textures/8k/atlas_8k_arm.webp',
  height: '/assets/textures/8k/atlas_8k_height.webp',
  manifest: '/assets/textures/8k/manifest.json',
} as const;

/** Backwards-compatible alias pointing to the 8K PBR+POM atlas pack. */
export const ULTRA_4K_ATLAS_URLS = ULTRA_8K_ATLAS_URLS;

export const KTX2_BASIS_TRANSCODER_PATH = '/basis/' as const;

export interface PbrAtlasSizeRequest {
  sourceWidth: number;
  gpuMaxTextureSize: number;
  isSoftwareGl: boolean;
}

export interface ResolvedPbrAtlasSize {
  targetSize: number;
  tierLabel: PbrAtlasTier;
  cappedByGpu: boolean;
  resolutionLabel: string;
}

const PBR_ATLAS_POW2_LADDER = [8192, 4096, 2048, 1024, 512, 256] as const;

/**
 * Negotiates the safest power-of-two PBR atlas upload size (8192 -> 4096 -> 2048 -> 1024 -> 512 -> 256)
 * strictly respecting GPU `maxTextureSize` (never overflowing low-limit GPUs) and capping software
 * WebGL (SwiftShader/llvmpipe) to 4096.
 */
export function resolveTargetPbrAtlasSize(req: PbrAtlasSizeRequest): ResolvedPbrAtlasSize {
  const src = Math.max(256, Math.min(8192, Math.floor(req.sourceWidth || 8192)));
  const rawCap =
    Number.isFinite(req.gpuMaxTextureSize) && req.gpuMaxTextureSize > 0
      ? Math.floor(req.gpuMaxTextureSize)
      : 4096;
  // Software WebGL (SwiftShader/llvmpipe) allocates uncompressed textures in CPU RAM; cap at 4096.
  const effectiveCap = req.isSoftwareGl ? Math.min(rawCap, 4096) : Math.min(rawCap, 8192);
  const ceiling = Math.max(256, Math.min(src, effectiveCap));

  let targetSize = 256;
  for (const candidate of PBR_ATLAS_POW2_LADDER) {
    if (candidate <= ceiling) {
      targetSize = candidate;
      break;
    }
  }

  const tierLabel: PbrAtlasTier =
    targetSize >= 8192
      ? '8K'
      : targetSize >= 4096
        ? '4K'
        : targetSize >= 2048
          ? '2K'
          : targetSize >= 1024
            ? '1K'
            : '512';
  const cappedByGpu = targetSize < src;
  const resolutionLabel =
    targetSize >= 8192
      ? '8192×8192 (8K)'
      : req.isSoftwareGl
        ? `${targetSize}×${targetSize} (SW)`
        : cappedByGpu
          ? `${targetSize}×${targetSize} (GPU)`
          : `${targetSize}×${targetSize}`;

  return { targetSize, tierLabel, cappedByGpu, resolutionLabel };
}

export interface PbrToastInput {
  enabled: boolean;
  active: boolean;
  resolution: string;
  tierLabel: PbrAtlasTier;
  cappedByGpu: boolean;
  ktx2BasisReady?: boolean;
}

/**
 * Produces a truthful user-facing toast when toggling PBR textures — never claims "8K"
 * when GPU caps or software rendering negotiated a lower fallback resolution.
 */
export function formatPbrTexturesToast(input: PbrToastInput): string {
  if (!input.enabled || !input.active) {
    return 'Включены классические текстуры 32px';
  }
  const ktxSuffix = input.ktx2BasisReady ? ' · KTX2/Basis' : '';
  if (input.cappedByGpu) {
    return `Включены ${input.tierLabel} PBR текстуры (${input.resolution}, адаптация под GPU${ktxSuffix})`;
  }
  return `Включены ${input.tierLabel} PBR текстуры (${input.resolution}${ktxSuffix})`;
}

export interface AtlasManifestMaps {
  maps?: Partial<Record<'diffuse' | 'normal' | 'arm' | 'height', string>>;
  ktx2Maps?: Partial<Record<'diffuse' | 'normal' | 'arm' | 'height', string>>;
}

/**
 * Selects a `.ktx2` Basis Universal map URL when the KTX2 transcoder is active and the
 * manifest advertises compressed maps, otherwise falls back cleanly to the WebP atlas URL.
 */
export function resolvePbrAtlasMapUrl(
  channel: 'diffuse' | 'normal' | 'arm' | 'height',
  manifest: AtlasManifestMaps | null | undefined,
  ktx2Ready: boolean,
): { url: string; format: 'ktx2' | 'webp' } {
  const ktxUrl = ktx2Ready ? manifest?.ktx2Maps?.[channel] : undefined;
  if (typeof ktxUrl === 'string' && ktxUrl.trim().endsWith('.ktx2')) {
    return { url: ktxUrl.trim(), format: 'ktx2' };
  }
  const manifestWebp = manifest?.maps?.[channel];
  if (typeof manifestWebp === 'string' && manifestWebp.trim().length > 0) {
    return { url: manifestWebp.trim(), format: 'webp' };
  }
  return { url: ULTRA_8K_ATLAS_URLS[channel], format: 'webp' };
}

/**
 * 26 Blender-compatible binary glTF 2.0 (.glb) 100%-authentic Minecraft cubic models:
 * - 5 articulated/emissive Minecraft world props (ordered first for instant spawn showcase)
 * - 21 articulated Minecraft mobs with named Blender pivot nodes (BodyRoot, Torso, HeadPivot, Leg0..N, Arm0..N)
 *   featuring 1/16-block pixel-voxel relief, 3D layered wool/fur/ribcage/armor/ears/horns/weapons & PBR materials.
 */
export const ULTRA_3D_MODELS: readonly UltraModelSpec[] = [
  // --- 5 Authentic Minecraft 3D World Props (loaded first for immediate spawn yard showcase) ---
  {
    id: 'prop_campfire',
    label: 'Майнкрафт костёр (3D GLB)',
    url: '/assets/models/minecraft/prop_campfire.glb',
    kind: 'prop',
    targetHeightBlocks: 0.78,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'prop_enchanting_table',
    label: 'Стол зачарований с книгой (3D GLB)',
    url: '/assets/models/minecraft/prop_enchanting_table.glb',
    kind: 'prop',
    targetHeightBlocks: 1.38,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'prop_anvil',
    label: 'Кованая наковальня (3D GLB)',
    url: '/assets/models/minecraft/prop_anvil.glb',
    kind: 'prop',
    targetHeightBlocks: 0.98,
    animated: false,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'prop_jack_o_lantern',
    label: 'Светильник Джека (3D GLB)',
    url: '/assets/models/minecraft/prop_jack_o_lantern.glb',
    kind: 'prop',
    targetHeightBlocks: 0.96,
    animated: false,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'prop_chest',
    label: 'Сундук с замком (3D GLB)',
    url: '/assets/models/minecraft/prop_chest.glb',
    kind: 'prop',
    targetHeightBlocks: 0.92,
    animated: false,
    source: 'Minecraft 100x Blender GLB',
  },

  // --- 21 Authentic Articulated Minecraft Mobs (100x Cubic Sculpted GLB) ---
  {
    id: 'pig',
    label: 'Свинья (100× GLB)',
    url: '/assets/models/minecraft/pig.glb',
    kind: 'mob',
    targetHeightBlocks: 0.95,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'sheep',
    label: 'Овца (100× GLB)',
    url: '/assets/models/minecraft/sheep.glb',
    kind: 'mob',
    targetHeightBlocks: 1.24,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'cow',
    label: 'Корова (100× GLB)',
    url: '/assets/models/minecraft/cow.glb',
    kind: 'mob',
    targetHeightBlocks: 1.36,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'chicken',
    label: 'Курица (100× GLB)',
    url: '/assets/models/minecraft/chicken.glb',
    kind: 'mob',
    targetHeightBlocks: 0.78,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'wolf',
    label: 'Волк (100× GLB)',
    url: '/assets/models/minecraft/wolf.glb',
    kind: 'mob',
    targetHeightBlocks: 0.96,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'horse',
    label: 'Лошадь (100× GLB)',
    url: '/assets/models/minecraft/horse.glb',
    kind: 'mob',
    targetHeightBlocks: 2.1,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'villager',
    label: 'Житель-торговец (100× GLB)',
    url: '/assets/models/minecraft/villager.glb',
    kind: 'mob',
    targetHeightBlocks: 2.04,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'zombie',
    label: 'Зомби (100× GLB)',
    url: '/assets/models/minecraft/zombie.glb',
    kind: 'mob',
    targetHeightBlocks: 1.94,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'skeleton',
    label: 'Скелет с луком и колчаном (100× GLB)',
    url: '/assets/models/minecraft/skeleton.glb',
    kind: 'mob',
    targetHeightBlocks: 1.94,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'creeper',
    label: 'Крипер (100× GLB)',
    url: '/assets/models/minecraft/creeper.glb',
    kind: 'mob',
    targetHeightBlocks: 1.82,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'spider',
    label: 'Паук (100× GLB)',
    url: '/assets/models/minecraft/spider.glb',
    kind: 'mob',
    targetHeightBlocks: 0.72,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'enderman',
    label: 'Эндермен (100× GLB)',
    url: '/assets/models/minecraft/enderman.glb',
    kind: 'mob',
    targetHeightBlocks: 2.75,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'blaze',
    label: 'Ифрит (100× GLB)',
    url: '/assets/models/minecraft/blaze.glb',
    kind: 'mob',
    targetHeightBlocks: 2.08,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'wither_boss',
    label: 'Хранитель Незера (100× GLB)',
    url: '/assets/models/minecraft/wither_boss.glb',
    kind: 'mob',
    targetHeightBlocks: 2.9,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'warden',
    label: 'Хранитель Глубин (100× GLB)',
    url: '/assets/models/minecraft/warden.glb',
    kind: 'mob',
    targetHeightBlocks: 3.05,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'piglin',
    label: 'Пиглин (100× GLB)',
    url: '/assets/models/minecraft/piglin.glb',
    kind: 'mob',
    targetHeightBlocks: 1.96,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'pillager',
    label: 'Разбойник с арбалетом (100× GLB)',
    url: '/assets/models/minecraft/pillager.glb',
    kind: 'mob',
    targetHeightBlocks: 2.0,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'evoker',
    label: 'Вызыватель (100× GLB)',
    url: '/assets/models/minecraft/evoker.glb',
    kind: 'mob',
    targetHeightBlocks: 2.0,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'ravager',
    label: 'Разоритель (100× GLB)',
    url: '/assets/models/minecraft/ravager.glb',
    kind: 'mob',
    targetHeightBlocks: 2.15,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'dolphin',
    label: 'Дельфин (100× GLB)',
    url: '/assets/models/minecraft/dolphin.glb',
    kind: 'mob',
    targetHeightBlocks: 1.0,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
  {
    id: 'guardian',
    label: 'Древний Страж (100× GLB)',
    url: '/assets/models/minecraft/guardian.glb',
    kind: 'mob',
    targetHeightBlocks: 1.9,
    animated: true,
    source: 'Minecraft 100x Blender GLB',
  },
] as const;

/**
 * 1:1 mapping of ALL 21 live Minecraft mob species to their dedicated Blender-ready .glb rigs.
 */
export const MOB_GLB_MODEL_MAP: Record<string, MinecraftGlbModelId> = {
  pig: 'pig',
  sheep: 'sheep',
  cow: 'cow',
  chicken: 'chicken',
  wolf: 'wolf',
  horse: 'horse',
  villager: 'villager',
  zombie: 'zombie',
  skeleton: 'skeleton',
  creeper: 'creeper',
  spider: 'spider',
  enderman: 'enderman',
  blaze: 'blaze',
  wither_boss: 'wither_boss',
  warden: 'warden',
  piglin: 'piglin',
  pillager: 'pillager',
  evoker: 'evoker',
  ravager: 'ravager',
  dolphin: 'dolphin',
  guardian: 'guardian',
};

/** Backwards-compatible alias for existing imports. */
export const MOB_VOXEL_MODEL_MAP = MOB_GLB_MODEL_MAP;

/**
 * Complete 44-track 24-bit/48kHz lossless FLAC sound bank replacing procedural WebAudio synthesis.
 */
export const ULTRA_FLAC_SOUNDS: readonly UltraFlacTrackSpec[] = [
  { id: 'calm_cube', label: 'Главная тема (24-bit FLAC)', url: '/assets/audio/calm_cube.flac', role: 'music', gainScale: 0.34 },
  { id: 'ambient_piano', label: 'Фортепиано (FLAC)', url: '/assets/audio/ambient_piano.flac', role: 'music', gainScale: 0.34 },
  { id: 'cave_ambience', label: 'Пещерный эмбиент (FLAC)', url: '/assets/audio/cave_ambience.flac', role: 'ambient_loop', gainScale: 0.32 },
  { id: 'forest_birds', label: 'Утренние птицы (FLAC)', url: '/assets/audio/forest_birds.flac', role: 'wildlife', gainScale: 0.32 },
  { id: 'rain_storm', label: 'Дождь и гроза (FLAC)', url: '/assets/audio/rain_storm.flac', role: 'ambient_loop', gainScale: 0.55 },
  { id: 'thunder_boom', label: 'Раскат грома (FLAC)', url: '/assets/audio/thunder_boom.flac', role: 'sfx', gainScale: 0.65 },
  { id: 'river_water', label: 'Поток воды (FLAC)', url: '/assets/audio/river_water.flac', role: 'ambient_loop', gainScale: 0.42 },
  { id: 'wind_breeze', label: 'Лесной ветер (FLAC)', url: '/assets/audio/wind_breeze.flac', role: 'ambient_loop', gainScale: 0.34 },
  { id: 'campfire_crackle', label: 'Треск костра (FLAC)', url: '/assets/audio/campfire_crackle.flac', role: 'sfx', gainScale: 0.46 },
  { id: 'step_dirt', label: 'Шаги по траве/земле (FLAC)', url: '/assets/audio/step_dirt.flac', role: 'sfx', gainScale: 0.34 },
  { id: 'step_stone', label: 'Шаги по камню (FLAC)', url: '/assets/audio/step_stone.flac', role: 'sfx', gainScale: 0.36 },
  { id: 'step_wood', label: 'Шаги по дереву (FLAC)', url: '/assets/audio/step_wood.flac', role: 'sfx', gainScale: 0.38 },
  { id: 'step_sand', label: 'Шаги по песку (FLAC)', url: '/assets/audio/step_sand.flac', role: 'sfx', gainScale: 0.32 },
  { id: 'step_snow', label: 'Шаги по снегу (FLAC)', url: '/assets/audio/step_snow.flac', role: 'sfx', gainScale: 0.34 },
  { id: 'step_glass', label: 'Шаги по стеклу (FLAC)', url: '/assets/audio/step_glass.flac', role: 'sfx', gainScale: 0.32 },
  { id: 'step_water', label: 'Шаги по воде (FLAC)', url: '/assets/audio/step_water.flac', role: 'sfx', gainScale: 0.38 },
  { id: 'dig_dirt', label: 'Копка земли (FLAC)', url: '/assets/audio/dig_dirt.flac', role: 'sfx', gainScale: 0.54 },
  { id: 'dig_stone', label: 'Добыча камня (FLAC)', url: '/assets/audio/dig_stone.flac', role: 'sfx', gainScale: 0.58 },
  { id: 'dig_wood', label: 'Рубка дерева (FLAC)', url: '/assets/audio/dig_wood.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'dig_leaves', label: 'Шуршание листвы (FLAC)', url: '/assets/audio/dig_leaves.flac', role: 'sfx', gainScale: 0.44 },
  { id: 'dig_gravel', label: 'Копка песка/гравия (FLAC)', url: '/assets/audio/dig_gravel.flac', role: 'sfx', gainScale: 0.52 },
  { id: 'break_glass', label: 'Разбитие стекла (FLAC)', url: '/assets/audio/break_glass.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'break_node', label: 'Слом блока (FLAC)', url: '/assets/audio/break_node.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'place_block', label: 'Установка блока (FLAC)', url: '/assets/audio/place_block.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'place_stone', label: 'Установка камня (FLAC)', url: '/assets/audio/place_stone.flac', role: 'sfx', gainScale: 0.58 },
  { id: 'place_metal', label: 'Установка металла (FLAC)', url: '/assets/audio/place_metal.flac', role: 'sfx', gainScale: 0.54 },
  { id: 'fall_land', label: 'Приземление (FLAC)', url: '/assets/audio/fall_land.flac', role: 'sfx', gainScale: 0.58 },
  { id: 'splash', label: 'Всплеск воды (FLAC)', url: '/assets/audio/splash.flac', role: 'sfx', gainScale: 0.52 },
  { id: 'eat', label: 'Еда (FLAC)', url: '/assets/audio/eat.flac', role: 'sfx', gainScale: 0.52 },
  { id: 'hurt', label: 'Получение урона (FLAC)', url: '/assets/audio/hurt.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'pickup', label: 'Подбор предмета (FLAC)', url: '/assets/audio/pickup.flac', role: 'sfx', gainScale: 0.48 },
  { id: 'bow_shoot', label: 'Выстрел из лука (FLAC)', url: '/assets/audio/bow_shoot.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'tnt_ignite', label: 'Поджиг динамита (FLAC)', url: '/assets/audio/tnt_ignite.flac', role: 'sfx', gainScale: 0.52 },
  { id: 'tnt_explode', label: 'Взрыв динамита (FLAC)', url: '/assets/audio/tnt_explode.flac', role: 'sfx', gainScale: 0.72 },
  { id: 'anvil_clang', label: 'Наковальня (FLAC)', url: '/assets/audio/anvil_clang.flac', role: 'sfx', gainScale: 0.58 },
  { id: 'metal_clang', label: 'Звон металла (FLAC)', url: '/assets/audio/metal_clang.flac', role: 'sfx', gainScale: 0.52 },
  { id: 'door_open', label: 'Открытие двери (FLAC)', url: '/assets/audio/door_open.flac', role: 'sfx', gainScale: 0.54 },
  { id: 'door_close', label: 'Закрытие двери (FLAC)', url: '/assets/audio/door_close.flac', role: 'sfx', gainScale: 0.54 },
  { id: 'chest_open', label: 'Открытие сундука (FLAC)', url: '/assets/audio/chest_open.flac', role: 'sfx', gainScale: 0.56 },
  { id: 'chest_close', label: 'Закрытие сундука (FLAC)', url: '/assets/audio/chest_close.flac', role: 'sfx', gainScale: 0.54 },
  { id: 'enchant', label: 'Зачарование (FLAC)', url: '/assets/audio/enchant.flac', role: 'sfx', gainScale: 0.58 },
  { id: 'portal', label: 'Портал Незера (FLAC)', url: '/assets/audio/portal.flac', role: 'sfx', gainScale: 0.48 },
  { id: 'xp_orb', label: 'Сфера опыта (FLAC)', url: '/assets/audio/xp_orb.flac', role: 'sfx', gainScale: 0.48 },
  { id: 'level_up', label: 'Повышение уровня (FLAC)', url: '/assets/audio/level_up.flac', role: 'sfx', gainScale: 0.56 },
] as const;

export function parseUltraAssetPrefs(raw: string | null): UltraAssetPrefs {
  if (!raw) return { ...DEFAULT_ULTRA_ASSET_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<UltraAssetPrefs>;
    return {
      enable4kTextures:
        typeof parsed.enable4kTextures === 'boolean'
          ? parsed.enable4kTextures
          : DEFAULT_ULTRA_ASSET_PREFS.enable4kTextures,
      enableUltraModels:
        typeof parsed.enableUltraModels === 'boolean'
          ? parsed.enableUltraModels
          : DEFAULT_ULTRA_ASSET_PREFS.enableUltraModels,
      enableFlacAudio:
        typeof parsed.enableFlacAudio === 'boolean'
          ? parsed.enableFlacAudio
          : DEFAULT_ULTRA_ASSET_PREFS.enableFlacAudio,
    };
  } catch {
    return { ...DEFAULT_ULTRA_ASSET_PREFS };
  }
}

export function serializeUltraAssetPrefs(prefs: UltraAssetPrefs): string {
  return JSON.stringify({
    enable4kTextures: Boolean(prefs.enable4kTextures),
    enableUltraModels: Boolean(prefs.enableUltraModels),
    enableFlacAudio: Boolean(prefs.enableFlacAudio),
  });
}

/**
 * Places the 5 authentic Minecraft 3D GLB props naturally beside the Explorer Cabin in chunk (-3, 2)
 * instead of cluttering the wild spawn clearing.
 */
export function planSpawnUltraProps(): UltraWorldPlacement[] {
  return [
    {
      key: 'mc_yard_jack_o_lantern',
      modelId: 'prop_jack_o_lantern',
      offsetX: -39.5,
      offsetZ: 43.2,
      yawRad: 0.22,
      scaleMul: 1.0,
    },
    {
      key: 'mc_yard_enchanting_table',
      modelId: 'prop_enchanting_table',
      offsetX: -37.2,
      offsetZ: 42.6,
      yawRad: -0.25,
      scaleMul: 1.0,
    },
    {
      key: 'mc_yard_campfire',
      modelId: 'prop_campfire',
      offsetX: -41.5,
      offsetZ: 44.5,
      yawRad: 0.0,
      scaleMul: 1.0,
    },
    {
      key: 'mc_yard_chest',
      modelId: 'prop_chest',
      offsetX: -38.4,
      offsetZ: 44.0,
      yawRad: -0.32,
      scaleMul: 1.0,
    },
    {
      key: 'mc_yard_anvil',
      modelId: 'prop_anvil',
      offsetX: -36.5,
      offsetZ: 43.8,
      yawRad: -0.52,
      scaleMul: 1.0,
    },
  ];
}
