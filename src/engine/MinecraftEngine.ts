import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BlockId,
  computeAttackDamage,
  getCardinalDirection,
  getItemDef,
  getMiningDuration,
  isBlockSolid,
  isGravityBlock,
  settleGravityColumn,
  toggleDoorBlock,
} from '../game/blocks';
import {
  collectUnsupportedColumnBlocks,
  createInitialLavaBurnState,
  type LavaBurnState,
  stepLavaBurnDamage,
} from '../game/blockSupport';
import {
  addItemToInventory,
  consumeSlotItem,
  countItemInInventory,
  createStarterInventory,
  HOTBAR_SIZE,
  InventorySlot,
  removeItemsFromInventory,
  SmeltRecipe,
  smeltRecipeOnce,
} from '../game/crafting';
import {
  blockIntersectsPlayer,
  createInitialPlayerState,
  PLAYER_EYE_HEIGHT,
  PlayerPhysicsState,
  stepPlayerPhysics,
} from '../game/physics';
import { raycastVoxel, raycastVoxelInto, VoxelHit } from '../game/raycast';
import {
  blockOffsetToLatLng,
  buildGeoAerialTourStops,
  buildSyntheticGeoDemoProfile,
  computeGeoPlaceApproachPoint,
  computeGeoTrackingVector,
  computeLiveGeoElevationM,
  findDiscoverableGeoPlace,
  type GeoAerialTourStop,
  type GeoWorldProfile,
  resolveGeoInitialTimeAndWeather,
} from '../game/geoWorld';
import {
  type RenderBackendInfo,
  type RenderBackendKind,
  resolveRenderBackendInfo,
  TruthfulFpsTracker,
} from '../game/renderPerf';
import type { GeoExplorerLocationInfo } from '../components/GeoExplorerModal';
import { AdaptivePerformanceController } from '../game/perfOptimizer';
import { AudioChannel, AudioSettings, getMovementSfxKind } from '../game/audioMixer';
import {
  ACOUSTIC_ZONE_LABELS_RU,
  probeVoxelAcoustics,
  scanNearbyWorldEmitters,
  type AcousticProfile,
  type NearbyWorldEmitters,
} from '../game/acoustics';
import {
  computeEffectiveBaseFov,
  computeMouseLookStep,
  loadPlayerSettings,
  type PlayerSettings,
  savePlayerSettings,
  shouldTriggerAutoJump,
} from '../game/playerSettings';
import {
  createDefaultGameRules,
  GAME_RULES_META,
  type GameRuleId,
  type GameRulesState,
  normalizeGameRules,
} from '../game/gamerules';
import {
  createDefaultPersistedStats,
  normalizePersistedStats,
  type PersistedWorldStats,
} from '../game/worldStats';
import {
  type BlueprintId,
  BuildUndoHistory,
  computeBlueprintWorldBlocks,
  computeFillPlatformBlocks,
  computePyramidBlocks,
  computeSphereBlocks,
  resolvePickBlockAction,
  STRUCTURE_BLUEPRINTS,
  type WorldVoxelEdit,
} from '../game/builderTools';
import { STARTER_KITS, type StarterKitId } from '../game/kits';
import { clampPhotoFov, normalizePhotoTime } from '../game/photoMode';
import { STATUS_EFFECT_META } from '../game/statusEffects';
import {
  getWorldPresetConfig,
  normalizeWorldPreset,
  type WorldPresetId,
} from '../game/worldPresets';
import {
  AdvancementDef,
  AdvancementId,
  computeDropThrowVelocity,
  getBlockInteractionHint,
  isInteractiveBlock,
  TOTAL_ADVANCEMENTS,
  tryUnlockAdvancement,
} from '../game/advancements';
import { computeHeadingDegrees } from '../game/hudPrefs';
import {
  ArmorLoadout,
  ArmorSlot,
  computeArmorTotals,
  computeMitigatedDamage,
  createEmptyArmorLoadout,
  equipArmorPiece,
  getArmorStats,
  isWearingElytra,
  MAX_ARMOR_DEFENSE,
  MAX_ARMOR_TOUGHNESS,
  sanitizeArmorLoadout,
} from '../game/armor';
import {
  ChestStorageRecord,
  chestPosKey,
  deserializeChests,
  getOrCreateChestSlots,
  serializeChests,
} from '../game/chestStorage';
import {
  ActiveStatusEffect,
  applyEnchantmentToStack,
  consumeItemDurability,
  EnchantmentId,
  EnchantOption,
  getEfficiencySpeedMultiplier,
  getSharpnessBonusDamage,
  hasStatusEffect,
  rollFortuneBonusCount,
  type StatusEffectId,
  tickStatusEffects,
  upsertStatusEffect,
} from '../game/enchanting';
import {
  canTillBlock,
  isHoeItem,
  isWheatCropBlock,
  resolveLiquidReaction,
  rollCropHarvest,
  rollFishingCatch,
} from '../game/farming';
import { getBlockEmission } from '../game/lighting';
import {
  isMobLootKind,
  PickupFeedItem,
  rollMobLoot,
} from '../game/mobLoot';
import { fastChunkKey } from '../game/graphicsMath';
import {
  buildArrivalPortal,
  DimensionId,
  getGraphicsPresetConfig,
  GraphicsQuality,
  igniteNetherPortalAt,
} from '../game/dimensions';
import { computeAnvilPreview, getDisplayItemName } from '../game/anvil';
import {
  BeaconEffectId,
  computeBeaconPyramidTier,
  hasBeaconSkyAccess,
  isBeaconEffectUnlocked,
} from '../game/beacon';
import {
  getCampfireCookResult,
  getMusicDiscInfo,
  isMusicDisc,
} from '../game/jukebox';
import { isRailBlock } from '../game/rails';
import {
  DIFFICULTY_STORAGE_KEY,
  type DifficultyId,
  getDifficultyConfig,
  parseStoredDifficulty,
  scaleHungerDrain,
  scaleIncomingDamage,
} from '../game/difficulty';
import { executeTrade, TradeOffer } from '../game/trading';
import { BiomeType, CHUNK_SIZE, SEA_LEVEL, VoxelWorld, WorldModification, worldToChunk } from '../game/world';
import { AudioManager } from './audio';
import {
  buildChunkGeometry,
  type ChunkMeshes,
  type ChunkMeshExtraContext,
  extractChunkMeshSnapshot,
  hydrateChunkMeshes,
} from './mesher';
import { ChunkWorkerManager } from './ChunkWorkerManager';
import { BeaconSystem } from './systems/beaconSystem';
import { CampfireJukeboxSystem } from './systems/campfireJukeboxSystem';
import { ChatCommandSystem } from './systems/chatCommandSystem';
import { DropSystem } from './systems/dropSystem';
import { EndDimensionSystem } from './systems/endDimensionSystem';
import { ExplosionLightSystem } from './systems/explosionLightSystem';
import { GeoPlaceMarkerSystem } from './systems/geoMarkers';
import { UltraModelSystem } from './systems/ultraModels';
import { HorseRidingSystem } from './systems/horseSystem';
import { type MinimapData, MinimapSampler, sampleWorldMapGrid } from './systems/mapSampler';
import { ProjectileSystem } from './systems/projectileSystem';
import {
  hasSavedWorld,
  readSavedWorldFromStorage,
  type SavedWorldData,
  writeSavedWorldToStorage,
} from './systems/savePersistence';
import { createTerrainMaterials } from './systems/terrainMaterials';
import { TntSystem } from './systems/tntSystem';
import { VehicleSystem } from './systems/vehicleSystem';
import { WorldSimulationSystem } from './systems/worldSimulationSystem';
import type { FluidSimulation, FluidTickResult } from '../game/fluids';
import {
  facingFromLook,
  isPistonBlock,
  type RedstoneEngine,
  type RedstoneEvalResult,
} from '../game/redstone';
import {
  applyFireworkBoost,
  computeFireworkBurstColors,
  createInitialEndDragonState,
  damageEnderDragon,
  END_ARRIVAL_Z,
  END_ISLAND_BASE_Y,
  EnderDragonState,
  placeEyeInPortalFrame,
  STRONGHOLD_PORTAL_X,
  STRONGHOLD_PORTAL_Z,
} from '../game/endDimension';
import {
  computeGodRayAlignment,
  computeShaderPackParams,
  cycleShaderMode,
  type ShaderMode,
} from '../game/shaderPack';
import { MAX_RENDER_DISTANCE, MIN_RENDER_DISTANCE } from '../game/distantHorizons';
import {
  createCameraFeelState,
  isSwordItem,
  registerForwardTap,
  releaseForwardKey,
  stepCameraFeel,
  triggerDamageTilt,
  triggerEquipDip,
  type DoubleTapState,
  type TargetMobInfo,
} from '../game/gameplayPolish';
import { computeSurfaceWetness } from '../game/texturePipeline';
import { BiomeAtmosphereSystem } from './atmosphereParticles';
import { DistantHorizonsSystem } from './distantHorizons';
import { EndBossRenderer } from './endBoss';
import { ActiveBossHud, MobKind, MobManager } from './mobs';
import type { MultiplayerClient } from './multiplayerClient';
import { VoxelParticleSystem } from './particles';
import { createPlayerAvatarRig, PlayerAvatarRig } from './playerAvatar';
import { ShaderPostPipeline } from './postProcessing';
import { SkySystem, WeatherType } from './sky';
import {
  applyAtlas4KPbrMode,
  type AtlasBundle,
  createBlockAtlasTextures,
  createCrackTextures,
  getItemIconUrl,
  getTileUVRect,
} from './textures';
import {
  parseUltraAssetPrefs,
  serializeUltraAssetPrefs,
  ULTRA_ASSETS_PREFS_KEY,
  type UltraAssetPrefs,
  type UltraAssetStatus,
} from '../game/ultraAssets';
import { WeatherSystem } from './weather';
import {
  advanceRaidOnMobKilled,
  applyHeroDiscount,
  computeConduitPower,
  computeTridentThrow,
  createRaidState,
  createWardenAcousticState,
  findItemIdByQuery,
  getRaidWaveMobs,
  getSmithingUpgradeResult,
  getVibrationLoudness,
  loadWaypoints,
  RaidState,
  rollPiglinBarter,
  saveWaypoints,
  shouldTriggerChannelingLightning,
  startRaidState,
  stepWardenAcousticAlert,
  tryConsumeTotemOfUndying,
  WardenAcousticState,
  WorldWaypoint,
} from '../game/expansions';
import { tBiome, tItemName, tMob } from '../game/i18n';
import { ChatMessage } from '../game/multiplayerProtocol';
import {
  applyColorGradeToShaderParams,
  type ColorGradeId,
  getColorGradeConfig,
  normalizeColorGrade,
} from '../game/neoRemaster';
import {
  createNeoCombatState,
  evaluateAerialCrit,
  type NeoCombatState,
  registerCombatHit,
  stepNeoCombat,
} from '../game/neoCombat';
import { evaluateNeoJournal } from '../game/neoQuests';

export type GameMode = 'survival' | 'creative';
export type AppState =
  | 'title'
  | 'playing'
  | 'inventory'
  | 'furnace'
  | 'chest'
  | 'enchant'
  | 'trade'
  | 'anvil'
  | 'beacon'
  | 'smithing'
  | 'worldmap'
  | 'advancements'
  | 'multiplayer'
  | 'gdrive'
  | 'gsheets'
  | 'gmail'
  | 'gmaps'
  | 'workspace'
  | 'paused'
  | 'gameover';
export type CameraView = 'first' | 'third';

export interface HudSnapshot {
  appState: AppState;
  mode: GameMode;
  difficulty: DifficultyId;
  worldPreset: WorldPresetId;
  dimension: DimensionId;
  graphicsQuality: GraphicsQuality;
  shaderPackEnabled: boolean;
  shaderMode: ShaderMode;
  colorGrade: ColorGradeId;
  handheldLightLabel: string;
  comboStreak: number;
  comboBestStreak: number;
  comboLastCrit: boolean;
  structuresBuilt: number;
  biomesVisitedCount: number;
  biomeBannerRu: string | null;
  seed: string;
  hp: number;
  maxHp: number;
  hunger: number;
  maxHunger: number;
  oxygen: number;
  maxOxygen: number;
  armor: ArmorLoadout;
  armorDefense: number;
  maxArmorDefense: number;
  armorToughness: number;
  maxArmorToughness: number;
  xpLevel: number;
  xpProgress: number;
  selectedSlot: number;
  inventory: InventorySlot[];
  offhandSlot: InventorySlot;
  x: number;
  y: number;
  z: number;
  facing: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
  headingDeg: number;
  biome: BiomeType;
  timeLabel: 'Dawn' | 'Day' | 'Sunset' | 'Night';
  timeOfDay: number;
  weather: WeatherType;
  cameraView: CameraView;
  dayCount: number;
  flying: boolean;
  gliding: boolean;
  underwater: boolean;
  inLava: boolean;
  blockingWithShield: boolean;
  ridingBoat: boolean;
  ridingHorse: boolean;
  ridingMinecart: boolean;
  horseJumpCharge: number;
  spyglassZooming: boolean;
  quickZooming: boolean;
  nowPlayingDisc: string | null;
  activeBeacon: {
    x: number;
    y: number;
    z: number;
    tier: number;
    skyClear: boolean;
    effect: BeaconEffectId | null;
  } | null;
  beaconEffect: BeaconEffectId | null;
  bowCharge: number;
  attackCharge: number;
  portalOverlay: number;
  activeBoss: ActiveBossHud | null;
  targetMob: TargetMobInfo | null;
  hitMarker: number;
  hitMarkerCrit: boolean;
  statusEffects: ActiveStatusEffect[];
  activeChestSlots: InventorySlot[] | null;
  activeEnchantBookshelves: number;
  damageFlash: number;
  pointerLocked: boolean;
  targetBlockId: BlockId | null;
  targetBlockName: string | null;
  targetBlockPos: { x: number; y: number; z: number } | null;
  targetInteractionHint: string | null;
  arrowCount: number;
  miningProgress: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  gameRules: GameRulesState;
  stats: PersistedWorldStats;
  lastDeathPos: { x: number; y: number; z: number; dimension: DimensionId } | null;
  undoDepth: number;
  usingCraftingTable: boolean;
  hasCustomSpawn: boolean;
  muted: boolean;
  audioSettings: AudioSettings;
  sound2Enabled: boolean;
  acousticZoneLabel: string;
  playerSettings: PlayerSettings;
  renderDistance: number;
  toastMessage: string | null;
  advancementBanner: AdvancementDef | null;
  advancementsUnlocked: number;
  advancementsTotal: number;
  unlockedAdvancementIds: AdvancementId[];
  pickupFeed: PickupFeedItem[];
  hotbarPulseTokens: number[];
  backpackPulseToken: number;
  raid: RaidState;
  totemFlash: number;
  darknessPulse: number;
  conduitActive: boolean;
  heroOfVillage: boolean;
  chatOpen: boolean;
  chatMessages: ChatMessage[];
  waypoints: WorldWaypoint[];
  fps: number;
  frameTimeMs: number;
  renderBackend: RenderBackendKind;
  renderBackendLabel: string;
  isSoftwareRenderer: boolean;
  ultraAssets: UltraAssetStatus;
  geoLocation: (GeoExplorerLocationInfo & {
    realElevationM: number;
    minElevationM: number;
    maxElevationM: number;
    hasRoute: boolean;
    conditionText: string | null;
  }) | null;
  multiplayer: {
    connected: boolean;
    roomId: string;
    roomSeed: string;
    playerName: string;
    errorMessage: string | null;
    players: Array<{ id: string; name: string; color: string; dimension: DimensionId; x: number; y: number; z: number }>;
  };
}

export { hasSavedWorld, type MinimapData, type SavedWorldData };

interface RenderedChunk {
  cx: number;
  cz: number;
  opaqueMesh?: THREE.Mesh;
  cutoutMesh?: THREE.Mesh;
  waterMesh?: THREE.Mesh;
}

// Reusable scratch math objects (zero GC in render loop)
const _camDir = new THREE.Vector3();
const _eyeOriginScratch = new THREE.Vector3();
const _sunDirScratch = new THREE.Vector3();
const _sunProjScratch = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}



export class MinecraftEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGPURenderer;
  private rendererReady = false;
  private backendInfo: RenderBackendInfo;
  private readonly fpsTracker = new TruthfulFpsTracker();
  private lastReportedFps = 0;
  private lastReportedFrameMs = 0;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sky: SkySystem;
  private readonly sound = new AudioManager();
  private readonly mobs: MobManager;

  // Sound 2.0 real-time voxel acoustics & living 3D mob voice scheduler
  private acousticProbeAccum = 0.25;
  private cachedAcousticProfile: AcousticProfile = {
    zone: 'outdoor',
    labelRu: ACOUSTIC_ZONE_LABELS_RU.outdoor,
    enclosure: 0,
    avgReflectDist: 14,
    stoneRatio: 0,
    woodRatio: 0,
    foliageRatio: 0,
    outdoorReverbSend: 0.14,
    roomReverbSend: 0.03,
    caveReverbSend: 0.02,
    masterLpfHz: 20000,
    caveAmbienceGain: 0,
    dimensionDroneGain: 0,
  };
  private cachedWorldEmitters: NearbyWorldEmitters = { campfire: null, water: null, lava: null };
  private mobVoiceTimer = 3.6;
  private lastPlayerSheltered = false;

  // Materials & animated water/foliage uniforms (TSL uniform nodes for WebGPU + WebGL2)
  private readonly atlasColorTexture: THREE.CanvasTexture;
  private readonly atlasBumpTexture: THREE.CanvasTexture;
  private readonly atlasNormalTexture: THREE.CanvasTexture;
  private readonly atlasRoughnessTexture: THREE.CanvasTexture;
  private readonly atlasMetalnessTexture: THREE.CanvasTexture;
  private readonly atlasEmissiveTexture: THREE.CanvasTexture;
  private readonly opaqueMaterial: THREE.MeshStandardNodeMaterial;
  private readonly cutoutMaterial: THREE.MeshStandardNodeMaterial;
  private readonly waterMaterial: THREE.MeshStandardNodeMaterial;
  private readonly waterTimeUniform = uniform(0);
  private readonly swayEnabledUniform = uniform(1.0);
  private readonly causticsIntensityUniform = uniform(0.55);
  private readonly waterLevelUniform = uniform(SEA_LEVEL + 0.08);
  private readonly underwaterUniform = uniform(0.0);
  private readonly shaderPackUniform = uniform(1.0);
  private readonly vibrantStrengthUniform = uniform(1.0);
  private readonly v2StrengthUniform = uniform(1.0);
  private readonly pomDepthUniform = uniform(0.036);
  private readonly skyBounceUniform = uniform(0.48);
  private readonly aerialScatterUniform = uniform(0.62);
  private readonly pixelSpecularUniform = uniform(0.88);
  private readonly waterReflectionUniform = uniform(0.94);
  private readonly skyZenithColorUniform = uniform(new THREE.Color('#3b82f6'));
  private readonly skyHorizonColorUniform = uniform(new THREE.Color('#a8d8ff'));
  private readonly sunGlowColorUniform = uniform(new THREE.Color('#fff2cc'));
  private readonly wetnessUniform = uniform(0.0);
  private readonly sunDirUniform = uniform(new THREE.Vector3(0.4, 0.85, 0.35));
  private readonly postPipeline: ShaderPostPipeline;
  private readonly atmosphereParticles: BiomeAtmosphereSystem;
  private readonly distantHorizons: DistantHorizonsSystem;
  private shaderMode: ShaderMode = 'v2';
  private colorGrade: ColorGradeId = 'neo';
  private shaderPackEnabled = true;
  private handheldLightLabel = '';
  private structuresBuilt = 0;
  private readonly biomesVisited = new Set<BiomeType>();
  private lastVisitedBiome: BiomeType | null = null;
  private biomeBannerRu: string | null = null;
  private biomeBannerTimer = 0;
  private neoCombat: NeoCombatState = createNeoCombatState();
  private readonly completedNeoChallenges = new Set<string>();
  private neoJournalCheckAccum = 0;
  private lastShadowUpdateMs = 0;
  private lastShadowX = NaN;
  private lastShadowY = NaN;
  private lastShadowZ = NaN;
  private shadowDirty = true;
  private readonly crackTextures: THREE.CanvasTexture[];
  private readonly crackMesh: THREE.Mesh;
  private readonly highlightBox: THREE.LineSegments;
  private readonly dropSystem: DropSystem;

  // First-person held hand / tool / block / offhand viewmodel
  private readonly viewmodelGroup = new THREE.Group();
  private readonly handMesh: THREE.Mesh;
  private readonly heldBlockMesh: THREE.Mesh;
  private readonly heldToolMesh: THREE.Mesh;
  private readonly offhandMesh: THREE.Mesh;
  private swingTimer = 0;
  private walkBobPhase = 0;
  private lastHeldId: BlockId | null = null;
  private lastOffhandId: BlockId | null | undefined = undefined;
  private readonly heldItemTextures = new Map<BlockId, THREE.Texture>();

  // Dual-layer pooled voxel debris + dust particle system (zero GC)
  private readonly particleSystem: VoxelParticleSystem;

  // Dynamic visual weather particle system (rain streaks, spinning snow crystals, ground splashes)
  private readonly weatherSystem: WeatherSystem;

  // Performance Governor, Spatial Index, Shared Drop Caches & Zero-GC Scratch Buffers
  private readonly perfController = new AdaptivePerformanceController();
  private worldPreset: WorldPresetId = 'default';
  private photoFovOverride: number | null = null;
  private basePixelRatio = 1;
  private appliedDprScale = 1;
  private tabHidden = false;
  private lastStreamChunkX = 999999;
  private lastStreamChunkZ = 999999;
  private readonly pendingChunksScratch: Array<{ cx: number; cz: number; score: number }> = [];
  private readonly rayHitScratch: VoxelHit = {
    x: 0,
    y: 0,
    z: 0,
    nx: 0,
    ny: 0,
    nz: 0,
    blockId: BlockId.Air,
    distance: 0,
  };
  private readonly boundGetBlock = (bx: number, by: number, bz: number): BlockId =>
    this.world.getBlock(bx, by, bz);
  private readonly boundIsSolidAt = (bx: number, by: number, bz: number): boolean =>
    isBlockSolid(this.world.getBlock(bx, by, bz));
  private readonly chunkMeshExtra: ChunkMeshExtraContext = {
    getFluidHeight: (x, y, z) => this.fluids.getVisualHeight(this.world, x, y, z),
    getRedstonePower: (x, y, z) => this.redstone.getPower(x, y, z),
    getPistonFacing: (x, y, z) => this.redstone.getPistonFacing(x, y, z),
    isPistonExtended: (x, y, z) => this.redstone.isPistonExtended(x, y, z),
    isPistonHeadSticky: (x, y, z) => this.redstone.isPistonHeadSticky(x, y, z),
    isSculkSensorActive: (x, y, z) => this.redstone.isSculkSensorActive(x, y, z),
    getRepeaterState: (x, y, z) => this.redstone.getRepeaterState(x, y, z),
  };

  // 7-Expansion State: Deep Caves/Warden, Aquatic Conduit, Raids/Totem, Chat/Commands, Waypoints, Multiplayer
  private readonly chunkWorkers = new ChunkWorkerManager();
  private readonly geoMarkers: GeoPlaceMarkerSystem;
  private readonly ultraModels: UltraModelSystem;
  private readonly atlasBundle: AtlasBundle;
  private ultraAssetPrefs: UltraAssetPrefs;
  private textures4kReady = false;
  private textures4kResolution = '512×512';
  private readonly beaconSystem: BeaconSystem;
  private multiplayer: MultiplayerClient | null = null;
  private remoteBlockApplying = false;
  private raid: RaidState = createRaidState();
  private wardenAcoustic: WardenAcousticState = createWardenAcousticState();
  private totemFlash = 0;
  private darknessPulse = 0;
  private conduitActive = false;
  private conduitCheckAccum = 0;
  private hopperAccum = 0;
  private chatOpen = false;
  private chatHadPointerLock = false;
  private overlayHadPointerLock = false;
  private gdriveOpenedFromTitle = false;
  private gsheetsOpenedFromTitle = false;
  private gmailOpenedFromTitle = false;
  private gmapsOpenedFromTitle = false;
  private workspaceOpenedFromTitle = false;
  private chatMessages: ChatMessage[] = [];
  private waypoints: WorldWaypoint[] = [];
  private geoProfile: GeoWorldProfile | null = null;
  private readonly geoDiscoveredIds = new Set<string>();
  private geoTrackedPlaceId: string | null = null;
  private geoAerialTourActive = false;
  private geoAerialTourStops: GeoAerialTourStop[] = [];
  private geoAerialTourTime = 0;
  private geoAerialTourCaption: string | null = null;
  private mpConnected = false;
  private mpRoomId = 'SURVIVAL-1';
  private mpRoomSeed = 'MINECRAFT-42';
  private mpPlayerName = 'Стив';
  private mpError: string | null = null;
  private mpPlayers: Array<{ id: string; name: string; color: string; dimension: DimensionId; x: number; y: number; z: number }> = [];

  // Cached Minimap sampler (recomputes only when player moves or terrainVersion changes)
  private readonly minimapSampler = new MinimapSampler(21, 2);

  // Dirty-check signature for throttled HUD emission
  private lastHudSignature = '';

  private readonly openedChests = new Set<string>();
  private readonly unlockedAdvancements = new Set<AdvancementId>();
  private advancementBanner: AdvancementDef | null = null;
  private advancementBannerTimer = 0;
  private pickupFeed: PickupFeedItem[] = [];
  private nextPickupUid = 1;
  private hotbarPulseTokens: number[] = new Array(HOTBAR_SIZE).fill(0);
  private backpackPulseToken = 0;
  private readonly projectileSystem: ProjectileSystem;
  private readonly vehicleSystem: VehicleSystem;
  private readonly tntSystem: TntSystem;
  private get ridingBoatId(): number | null {
    return this.vehicleSystem.ridingBoatId;
  }
  private get ridingMinecartId(): number | null {
    return this.vehicleSystem.ridingMinecartId;
  }
  private readonly horseSystem = new HorseRidingSystem();
  private readonly campfireJukebox = new CampfireJukeboxSystem();
  private readonly endDimensionSystem = new EndDimensionSystem();
  private readonly worldSim = new WorldSimulationSystem();
  private get ridingHorseId(): number | null {
    return this.horseSystem.ridingHorseId;
  }
  private get fluids(): FluidSimulation {
    return this.worldSim.fluids;
  }
  private get redstone(): RedstoneEngine {
    return this.worldSim.redstone;
  }
  private spyglassZooming = false;
  private activeBeaconPos: { x: number; y: number; z: number } | null = null;
  private get activeBeaconAura(): BeaconEffectId | null {
    return this.beaconSystem.activeAura;
  }
  private pressurePlateCooldown = 0;

  // Third-person player avatar & dynamic warm torch/glowstone light
  private readonly avatar: PlayerAvatarRig;
  private readonly torchLight: THREE.PointLight;
  private readonly explosionLightSystem = new ExplosionLightSystem();
  private readonly chatCommandSystem = new ChatCommandSystem();
  private cameraView: CameraView = 'first';

  // Tri-dimension worlds (Overworld, The Nether & The End) + chunks (32-bit packed numeric keys)
  private overworldWorld: VoxelWorld;
  private netherWorld: VoxelWorld;
  private endWorld: VoxelWorld;
  private world: VoxelWorld;
  private dimension: DimensionId = 'overworld';
  private netherArrivalBuilt = false;
  private endDragon: EnderDragonState;
  private readonly endBoss: EndBossRenderer;
  private portalTimer = 0;
  private portalCooldown = 0;
  private portalOverlay = 0;
  private readonly chunkMeshes = new Map<number, RenderedChunk>();
  private renderDistance = 3; // Adjustable 2..6 chunks via Pause or Graphics Presets
  private graphicsQuality: GraphicsQuality = 'high';

  // Game state
  private appState: AppState = 'title';
  private mode: GameMode = 'survival';
  private difficulty: DifficultyId = (() => {
    try {
      return parseStoredDifficulty(
        typeof window !== 'undefined' ? window.localStorage.getItem(DIFFICULTY_STORAGE_KEY) : null,
        'normal',
      );
    } catch {
      return 'normal';
    }
  })();
  private player: PlayerPhysicsState;
  private customSpawn: { x: number; y: number; z: number } | null = null;
  private hp = 20;
  private readonly maxHp = 20;
  private hunger = 20;
  private readonly maxHunger = 20;
  private oxygen = 10;
  private readonly maxOxygen = 10;
  private xpLevel = 0;
  private xpProgress = 0;
  private inventory: InventorySlot[] = createStarterInventory(false);
  private offhandSlot: InventorySlot = null;
  private armor: ArmorLoadout = createEmptyArmorLoadout();
  private armorEnchants: Partial<Record<ArmorSlot, Partial<Record<EnchantmentId, number>>>> = {};
  private selectedSlot = 0;
  private usingCraftingTable = false;
  private chestStorages = new Map<string, InventorySlot[]>();
  private activeChestKey: string | null = null;
  private activeEnchantBookshelves = 0;
  private statusEffects: ActiveStatusEffect[] = [];
  private lavaBurnState: LavaBurnState = createInitialLavaBurnState();
  private regenEffectAccum = 0;
  private blockingWithShield = false;
  private bowCharging = false;
  private bowCharge = 0;
  private attackCooldown = 0;
  private activeBoss: ActiveBossHud | null = null;

  // Stats & feedback
  private blocksMined = 0;
  private blocksPlaced = 0;
  private mobsDefeated = 0;
  private gameRules: GameRulesState = createDefaultGameRules();
  private worldStats: PersistedWorldStats = createDefaultPersistedStats();
  private readonly buildUndoHistory = new BuildUndoHistory(20);
  private lastDeathPos: { x: number; y: number; z: number; dimension: DimensionId } | null = null;
  private damageFlash = 0;
  private cameraTrauma = 0;
  private hitstopTimer = 0;
  private cameraFeel = createCameraFeelState();
  private playerSettings: PlayerSettings = loadPlayerSettings();
  private doubleTapSprint: DoubleTapState = { lastTapMs: 0, active: false };
  private quickZooming = false;
  private hitMarkerTimer = 0;
  private hitMarkerCrit = false;
  private targetMobInfo: TargetMobInfo | null = null;
  private lastHitMobId: number | null = null;
  private lastHitMobTimer = 0;
  private regenTimer = 0;
  private hungerDrainDist = 0;
  private footstepDist = 0;
  private swimStrokeDist = 0;
  private wasOnGround = true;
  private wasInWater = false;
  private airPeakY = 0;
  private toastMessage: string | null = null;
  private toastTimer = 0;
  private titleOrbitAngle = 0.25;

  // Mining state
  private currentTarget: VoxelHit | null = null;
  private miningBlockKey: string | null = null;
  private miningElapsed = 0;
  private miningDuration = 1;
  private mineTickAccum = 0;

  // Input state
  private readonly keys = new Set<string>();
  private jumpJustPressed = false;
  private lastSpaceTapTime = 0;
  private leftMouseDown = false;
  private rightMouseHeld = false;
  private rightMouseJustPressed = false;
  private dragLooking = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;

  // Virtual touch controls state (mobile / tablet)
  private touchMode = false;
  private virtualForward = 0;
  private virtualStrafe = 0;
  private virtualJumpHeld = false;
  private virtualSprint = false;
  private virtualSneak = false;
  private virtualMining = false;
  private lookTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;

  // Loop lifecycle
  private frameId = 0;
  private disposed = false;
  private lastFrameTime = performance.now();
  private hudSyncAccum = 0;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void, initialSeed = 'MINECRAFT-42') {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareGl();
    this.backendInfo = resolveRenderBackendInfo({
      isWebGPUBackend: false,
      isSoftware: this.isSoftwareGl,
    });

    // Primary WebGPURenderer with automatic WebGL2 fallback when WebGPU is unavailable
    this.renderer = new THREE.WebGPURenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.35));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    // 760m far plane accommodates full 32-chunk (512m) Distant Horizons terrain + 620m sky dome!
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.08, 760);
    this.scene.add(this.camera);

    // Sky & lighting
    this.sky = new SkySystem(this.scene, !this.isSoftwareGl);
    this.sky.setFogDistance(this.renderDistance);

    // Distant Horizons multi-ring LOD renderer (projects 32-chunk / 512m vistas in 2-6 draw calls!)
    this.distantHorizons = new DistantHorizonsSystem(this.scene, {
      uVibrantStrength: this.vibrantStrengthUniform,
      uSkyBounce: this.skyBounceUniform,
      uAerialScatter: this.aerialScatterUniform,
      uWaterReflection: this.waterReflectionUniform,
      uUnderwater: this.underwaterUniform,
      uWaterLevel: this.waterLevelUniform,
      uWaterTime: this.waterTimeUniform,
      uSunDir: this.sunDirUniform,
      uSkyZenithColor: this.skyZenithColorUniform,
      uSkyHorizonColor: this.skyHorizonColorUniform,
      uSunGlowColor: this.sunGlowColorUniform,
    });

    this.geoMarkers = new GeoPlaceMarkerSystem(this.scene);
    this.ultraModels = new UltraModelSystem(
      this.scene,
      (x, z) => this.overworldWorld.getSurfaceHeightAt(x, z),
      () => {
        if (this.mobs) this.mobs.syncVoxelModels();
        if (this.player) this.emitHud(true);
      },
    );
    this.ultraAssetPrefs = parseUltraAssetPrefs(
      typeof localStorage !== 'undefined' ? localStorage.getItem(ULTRA_ASSETS_PREFS_KEY) : null,
    );
    this.sound.setFlacEnabled(this.ultraAssetPrefs.enableFlacAudio);
    this.sound.setFlacStatusListener(() => {
      if (this.player) this.emitHud(true);
    });
    this.beaconSystem = new BeaconSystem(this.scene);
    this.tntSystem = new TntSystem(this.scene);
    this.projectileSystem = new ProjectileSystem(this.scene);
    this.vehicleSystem = new VehicleSystem(this.scene);

    // Procedural Faithful-32+ 512x512 pixel-art texture atlas + async 4096x4096 Poly Haven 4K PBR upgrade
    const atlas = createBlockAtlasTextures(this.isSoftwareGl ? 2 : 8);
    this.atlasBundle = atlas;
    this.atlasColorTexture = atlas.colorTexture;
    this.atlasBumpTexture = atlas.bumpTexture;
    this.atlasNormalTexture = atlas.normalTexture;
    this.atlasRoughnessTexture = atlas.roughnessTexture;
    this.atlasMetalnessTexture = atlas.metalnessTexture;
    this.atlasEmissiveTexture = atlas.emissiveTexture;

    const terrainMats = createTerrainMaterials(atlas, {
      uWaterTime: this.waterTimeUniform,
      uSwayEnabled: this.swayEnabledUniform,
      uCausticsIntensity: this.causticsIntensityUniform,
      uWaterLevel: this.waterLevelUniform,
      uUnderwater: this.underwaterUniform,
      uShaderPack: this.shaderPackUniform,
      uVibrantStrength: this.vibrantStrengthUniform,
      uV2Strength: this.v2StrengthUniform,
      uPomDepth: this.pomDepthUniform,
      uSkyBounce: this.skyBounceUniform,
      uAerialScatter: this.aerialScatterUniform,
      uPixelSpecular: this.pixelSpecularUniform,
      uWaterReflection: this.waterReflectionUniform,
      uSkyZenithColor: this.skyZenithColorUniform,
      uSkyHorizonColor: this.skyHorizonColorUniform,
      uSunGlowColor: this.sunGlowColorUniform,
      uWetness: this.wetnessUniform,
      uSunDir: this.sunDirUniform,
    });
    this.opaqueMaterial = terrainMats.opaqueMaterial;
    this.cutoutMaterial = terrainMats.cutoutMaterial;
    this.waterMaterial = terrainMats.waterMaterial;
    this.dropSystem = new DropSystem({
      scene: this.scene,
      dropShadowGeo: terrainMats.dropShadowGeo,
      dropShadowMat: terrainMats.dropShadowMat,
      dropBlockOpaqueMat: terrainMats.dropBlockOpaqueMat,
      dropBlockCutoutMat: terrainMats.dropBlockCutoutMat,
      getHeldItemTexture: (id) => this.getHeldItemTexture(id),
    });

    // Block highlight wireframe
    const boxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006));
    this.highlightBox = new THREE.LineSegments(
      boxEdges,
      new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75 }),
    );
    this.highlightBox.visible = false;
    this.scene.add(this.highlightBox);

    // Mining crack overlay mesh
    this.crackTextures = createCrackTextures();
    this.crackMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.008, 1.008, 1.008),
      new THREE.MeshBasicMaterial({
        map: this.crackTextures[0],
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    this.crackMesh.visible = false;
    this.scene.add(this.crackMesh);

    // First-person held hand / block / item viewmodel attached to camera
    this.handMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.52, 0.18),
      new THREE.MeshStandardMaterial({ color: 0xd6a57c, roughness: 0.78 }),
    );
    this.handMesh.position.set(0.36, -0.34, -0.52);
    this.handMesh.rotation.set(0.45, -0.35, 0.18);
    this.viewmodelGroup.add(this.handMesh);

    this.heldBlockMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.27, 0.27, 0.27),
      new THREE.MeshStandardMaterial({
        map: atlas.colorTexture,
        normalMap: atlas.normalTexture,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: atlas.roughnessTexture,
        metalnessMap: atlas.metalnessTexture,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: atlas.emissiveTexture,
        emissiveIntensity: 1.05,
        roughness: 1.0,
        metalness: 1.0,
      }),
    );
    this.heldBlockMesh.position.set(0.38, -0.28, -0.52);
    this.heldBlockMesh.rotation.set(0.22, 0.68, 0.06);
    this.heldBlockMesh.visible = false;
    this.viewmodelGroup.add(this.heldBlockMesh);

    // Crisp pixel-art first-person held tool / item (thickened dual-layer sprite)
    this.heldToolMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.38, 0.028),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        alphaTest: 0.45,
        roughness: 0.5,
        metalness: 0.12,
      }),
    );
    this.heldToolMesh.position.set(0.38, -0.25, -0.5);
    this.heldToolMesh.rotation.set(0.08, -0.52, -0.1);
    this.heldToolMesh.visible = false;
    this.viewmodelGroup.add(this.heldToolMesh);

    // Left-hand Offhand item viewmodel (Shield / Torch / Lantern / Spyglass / Tools)
    this.offhandMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.32, 0.032),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        alphaTest: 0.45,
        roughness: 0.5,
        metalness: 0.14,
      }),
    );
    this.offhandMesh.position.set(-0.37, -0.28, -0.52);
    this.offhandMesh.rotation.set(0.08, 0.48, 0.1);
    this.offhandMesh.visible = false;
    this.viewmodelGroup.add(this.offhandMesh);

    this.viewmodelGroup.visible = false;
    this.camera.add(this.viewmodelGroup);

    // Dual-layer atlas-textured debris + dust puff particle system
    this.particleSystem = new VoxelParticleSystem(this.scene, atlas.colorTexture, 240, 128);

    // Dynamic rain & snow visual weather particle system
    this.weatherSystem = new WeatherSystem(this.scene, 900, 140);

    // BSL / Complementary Shaderpack HDR Post-Processing (Bloom + Volumetric God Rays + Underwater Shafts)
    // and single draw-call Living Biome Atmosphere Particles (Fireflies, Nether Embers, Sun Motes, End Spores)
    this.postPipeline = new ShaderPostPipeline(
      this.renderer,
      this.scene,
      this.camera,
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
      this.isSoftwareGl,
    );
    this.atmosphereParticles = new BiomeAtmosphereSystem(this.scene);

    // Articulated third-person Steve avatar & warm torch/glowstone point light
    this.avatar = createPlayerAvatarRig();
    this.avatar.updateArmor(this.armor);
    this.avatar.updateOffhand(null);
    this.scene.add(this.avatar.group);

    this.torchLight = new THREE.PointLight(0xffb454, 0, 15, 1.5);
    this.torchLight.castShadow = false;
    this.scene.add(this.torchLight);

    // Initialize Overworld, Nether & The End worlds + Ender Dragon boss renderer
    this.overworldWorld = new VoxelWorld(initialSeed, 'overworld');
    this.netherWorld = new VoxelWorld(`${initialSeed}-NETHER`, 'nether');
    this.endWorld = new VoxelWorld(`${initialSeed}-END`, 'end');
    this.endDragon = createInitialEndDragonState(END_ISLAND_BASE_Y);
    this.endBoss = new EndBossRenderer(this.scene);
    this.world = this.overworldWorld;
    this.dimension = 'overworld';
    const spawn = this.world.findSafeSpawn();
    this.player = createInitialPlayerState(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.mobs = new MobManager(this.scene);
    this.mobs.setVoxelProvider(this.ultraModels);
    this.waypoints = loadWaypoints();

    // MultiplayerClient is lazily loaded on first connectMultiplayer() so Firebase SDK stays out of initial boot bundle

    // Apply initial graphics preset (honoring isSoftwareGl safeguard)
    this.applyGraphicsQuality(this.isSoftwareGl ? 'medium' : 'high', false);

    // Pre-generate core visible chunks around spawn so Title panorama is immediately lush
    this.rebuildInitialChunks();
    this.mobs.spawnInitialPassiveMobs(this.world, spawn.x, spawn.z);

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.syncDocumentState();
    this.registerPerfHook();
    this.emitHud(true);
    void this.initRendererAsync();
    this.tick();
  }

  private async initRendererAsync(): Promise<void> {
    try {
      await this.renderer.init();
      if (this.disposed) return;

      const backend = this.renderer.backend as unknown as {
        isWebGPUBackend?: boolean;
        adapter?: { info?: { vendor?: string; architecture?: string; description?: string; device?: string } };
        device?: { lost?: Promise<{ reason?: string; message?: string }> };
      } | null;

      const isWebGPU = Boolean(backend?.isWebGPUBackend);
      const aInfo = backend?.adapter?.info;
      const adapterDescription = aInfo
        ? [aInfo.vendor, aInfo.device || aInfo.description || aInfo.architecture].filter(Boolean).join(' ').trim()
        : undefined;
      this.backendInfo = resolveRenderBackendInfo({
        isWebGPUBackend: isWebGPU,
        isSoftware: this.isSoftwareGl,
        adapterDescription: adapterDescription || null,
      });

      if (isWebGPU && backend?.device?.lost) {
        void backend.device.lost.then((info) => {
          if (this.disposed) return;
          if (info?.reason !== 'destroyed') {
            this.showToast('WebGPU устройство перезагружено — перезапустите при необходимости.');
          }
        });
      }

      // Build PBR environment map once WebGPU/WebGL2 backend is initialized
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        this.scene.environmentIntensity = getGraphicsPresetConfig(this.graphicsQuality).environmentIntensity;
        pmrem.dispose();
      } catch {
        // Non-fatal on limited drivers
      }

      this.postPipeline.initPipeline();
      this.rendererReady = true;
      this.shadowDirty = true;
      this.bootstrapUltraAssets();
      this.syncDocumentState();
      this.emitHud(true);
    } catch {
      if (this.disposed) return;
      this.backendInfo = resolveRenderBackendInfo({
        isWebGPUBackend: false,
        isSoftware: this.isSoftwareGl,
      });
      this.rendererReady = Boolean(this.renderer.initialized);
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  private getNearDetailRadius(): number {
    // Full-detail voxel chunks stay strictly bounded (<= 49 on software GL / <= 81 on GPU)
    // while Distant Horizons projects rings nearR..32 (up to 512m!) in 2-6 draw calls.
    return Math.min(this.renderDistance, this.isSoftwareGl ? 3 : 4);
  }

  private registerPerfHook(): void {
    if (typeof window === 'undefined') return;
    (window as unknown as Record<string, unknown>).__BLOCKCRAFT_PERF__ = {
      getStats: () => {
        const lod = this.distantHorizons.getStats();
        const renderStats = this.postPipeline.getLastRenderStats();
        const workerStats = this.chunkWorkers.getStats();
        const truthful = this.fpsTracker.getSnapshot();
        return {
          avgFrameMs: truthful.frameTimeMs,
          fps: truthful.fps,
          renderBackend: this.backendInfo.kind,
          renderBackendLabel: this.backendInfo.adapterLabel,
          isSoftwareRenderer: this.backendInfo.isSoftware,
          drawCalls: renderStats.calls,
          triangles: renderStats.triangles,
          nearChunks: this.chunkMeshes.size,
          lodRings: lod.ringCount,
          lodDrawCalls: lod.drawCalls,
          lodTriangles: lod.triangles,
          lodPending: lod.pendingRings,
          workerPoolSize: workerStats.poolSize,
          workerPending: workerStats.pending,
          workerQueued: workerStats.queued,
          renderDistance: this.renderDistance,
          nearDetailRadius: this.getNearDetailRadius(),
          graphicsQuality: this.graphicsQuality,
          shaderMode: this.shaderMode,
          pixelRatio: this.renderer.getPixelRatio(),
          isSoftwareGl: this.isSoftwareGl,
          ultraAssets: this.getUltraAssetStatus(),
          sound2Enabled: this.sound.isSound2Enabled(),
          acousticZone: this.cachedAcousticProfile.zone,
          acousticZoneLabel: this.cachedAcousticProfile.labelRu,
        };
      },
    };
  }

  private getUltraAssetStatus(): UltraAssetStatus {
    const m = this.ultraModels.getStats();
    const f = this.sound.getFlacStatus();
    return {
      textures4kEnabled: this.ultraAssetPrefs.enable4kTextures,
      textures4kReady: this.textures4kReady,
      textures4kResolution: this.textures4kResolution,
      modelsEnabled: m.enabled,
      modelsLoaded: m.loaded,
      modelsTotal: m.total,
      flacEnabled: f.enabled,
      flacLoaded: f.loaded,
      flacTotal: f.total,
    };
  }

  private bootstrapUltraAssets(): void {
    if (this.disposed) return;
    this.ultraModels.reanchor(
      this.player.x,
      this.player.z,
      (x, z) => this.overworldWorld.findHighestSolidY(x, z),
    );
    this.ultraModels.setEnabled(this.ultraAssetPrefs.enableUltraModels);
    if (this.ultraAssetPrefs.enable4kTextures) {
      void this.apply4kTexturesAsync(true);
    }
    if (this.ultraAssetPrefs.enableFlacAudio) {
      this.sound.preloadFlacPack();
    }
  }

  private async apply4kTexturesAsync(enabled: boolean): Promise<void> {
    const res = await applyAtlas4KPbrMode(this.atlasBundle, enabled);
    if (this.disposed) return;
    this.textures4kReady = res.active;
    this.textures4kResolution = res.resolution;
    this.emitHud(true);
  }

  setUltraAssetPref(key: keyof UltraAssetPrefs, value: boolean): void {
    this.ultraAssetPrefs = { ...this.ultraAssetPrefs, [key]: Boolean(value) };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ULTRA_ASSETS_PREFS_KEY, serializeUltraAssetPrefs(this.ultraAssetPrefs));
      }
    } catch {
      // ignore storage errors
    }
    if (key === 'enable4kTextures') {
      void this.apply4kTexturesAsync(value);
      this.showToast(value ? 'Включены 4K PBR текстуры (4096×4096)' : 'Включены классические текстуры 32px');
    } else if (key === 'enableUltraModels') {
      this.ultraModels.setEnabled(value);
      this.mobs.syncVoxelModels();
      this.showToast(value ? 'Minecraft 3D GLB модели (100×) включены' : 'Включены базовые модели мобов');
    } else if (key === 'enableFlacAudio') {
      this.sound.setFlacEnabled(value);
      this.showToast(value ? 'Включён Lossless FLAC звук (44 трека)' : 'Включён процедурный звук');
    }
    this.emitHud(true);
  }

  private rebuildInitialChunks(): void {
    const pcx = worldToChunk(Math.floor(this.player.x));
    const pcz = worldToChunk(Math.floor(this.player.z));
    // Build the core 5x5 neighborhood synchronously for near-instant startup;
    // frustum-prioritized streamChunks() seamlessly populates outer rings on subsequent frames.
    const initR = Math.min(this.renderDistance, 2);
    for (let dz = -initR; dz <= initR; dz++) {
      for (let dx = -initR; dx <= initR; dx++) {
        this.world.getChunk(pcx + dx, pcz + dz);
      }
    }
    for (let dz = -initR; dz <= initR; dz++) {
      for (let dx = -initR; dx <= initR; dx++) {
        this.buildAndAttachChunk(pcx + dx, pcz + dz);
      }
    }
  }

  private attachBuiltChunkMeshes(cx: number, cz: number, built: ChunkMeshes): void {
    const key = fastChunkKey(cx, cz);
    const existing = this.chunkMeshes.get(key);
    if (existing) {
      this.disposeChunkMesh(existing);
    }

    const record: RenderedChunk = { cx, cz };
    const cfg = getGraphicsPresetConfig(this.graphicsQuality);
    const allowShadows = cfg.shadows && !this.isSoftwareGl;
    const pcx = worldToChunk(Math.floor(this.player.x));
    const pcz = worldToChunk(Math.floor(this.player.z));
    // Only chunks inside the ±38m shadow frustum (<= 3 chunks away) enter the shadow pass!
    const inShadowRange = allowShadows && Math.abs(cx - pcx) <= 3 && Math.abs(cz - pcz) <= 3;

    if (built.opaque) {
      const m = new THREE.Mesh(built.opaque, this.opaqueMaterial);
      m.castShadow = inShadowRange;
      m.receiveShadow = allowShadows;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.scene.add(m);
      record.opaqueMesh = m;
    }
    if (built.cutout) {
      const m = new THREE.Mesh(built.cutout, this.cutoutMaterial);
      m.castShadow = inShadowRange;
      m.receiveShadow = allowShadows;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.scene.add(m);
      record.cutoutMesh = m;
    }
    if (built.water) {
      const m = new THREE.Mesh(built.water, this.waterMaterial);
      m.renderOrder = 2;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.scene.add(m);
      record.waterMesh = m;
    }

    this.chunkMeshes.set(key, record);
    this.shadowDirty = true;
  }

  private buildAndAttachChunk(cx: number, cz: number): void {
    const chunk = this.world.getChunk(cx, cz);
    chunk.dirty = false;
    const built = buildChunkGeometry(this.world, cx, cz, this.chunkMeshExtra);
    this.attachBuiltChunkMeshes(cx, cz, built);
  }

  private disposeChunkMesh(rec: RenderedChunk): void {
    if (rec.opaqueMesh) {
      this.scene.remove(rec.opaqueMesh);
      rec.opaqueMesh.geometry.dispose();
    }
    if (rec.cutoutMesh) {
      this.scene.remove(rec.cutoutMesh);
      rec.cutoutMesh.geometry.dispose();
    }
    if (rec.waterMesh) {
      this.scene.remove(rec.waterMesh);
      rec.waterMesh.geometry.dispose();
    }
  }

  private streamChunks(): void {
    const pcx = worldToChunk(Math.floor(this.player.x));
    const pcz = worldToChunk(Math.floor(this.player.z));
    const nearR = this.getNearDetailRadius();

    // 1. Drain completed off-thread Web Worker chunk meshes (~0.05ms GPU upload per chunk!)
    const readyJobs = this.chunkWorkers.drainCompleted(4);
    for (let i = 0; i < readyJobs.length; i++) {
      const job = readyJobs[i];
      if (Math.abs(job.cx - pcx) > nearR + 1 || Math.abs(job.cz - pcz) > nearR + 1) continue;
      const loaded = this.world.getChunkIfLoaded(job.cx, job.cz);
      if (loaded) loaded.dirty = false;
      this.attachBuiltChunkMeshes(job.cx, job.cz, hydrateChunkMeshes(job.meshes));
    }

    // Update Distant Horizons multi-ring LOD seamlessly for rings nearR..renderDistance (up to 32 chunks!)
    this.distantHorizons.update(this.world, pcx, pcz, this.renderDistance, nearR);

    // Only scan for distant chunk eviction, shadow-range updates & world-data pruning when crossing a chunk boundary
    if (pcx !== this.lastStreamChunkX || pcz !== this.lastStreamChunkZ) {
      this.lastStreamChunkX = pcx;
      this.lastStreamChunkZ = pcz;
      this.chunkWorkers.pruneOutOfRange(pcx, pcz, nearR + 1);
      this.chunkWorkers.prioritizeNear(pcx, pcz);
      const cfg = getGraphicsPresetConfig(this.graphicsQuality);
      const allowShadows = cfg.shadows && !this.isSoftwareGl;
      for (const [key, rec] of this.chunkMeshes.entries()) {
        const dx = Math.abs(rec.cx - pcx);
        const dz = Math.abs(rec.cz - pcz);
        if (dx > nearR + 1 || dz > nearR + 1) {
          this.disposeChunkMesh(rec);
          this.chunkMeshes.delete(key);
        } else {
          const cast = allowShadows && dx <= 3 && dz <= 3;
          if (rec.opaqueMesh) rec.opaqueMesh.castShadow = cast;
          if (rec.cutoutMesh) rec.cutoutMesh.castShadow = cast;
        }
      }
      // Keep memory tightly bounded (~120 chunks max) even at 32-chunk Distant Horizons render distance!
      this.world.pruneDistantChunks(pcx, pcz, nearR + 2, 120);
      this.shadowDirty = true;
    }

    // Collect pending dirty/missing chunks ONLY inside nearR (<= 81 iterations vs 4,225 at r=32!)
    const pending = this.pendingChunksScratch;
    pending.length = 0;

    let lookX = 0;
    let lookZ = 0;
    let gotLook = false;

    for (let dz = -nearR; dz <= nearR; dz++) {
      for (let dx = -nearR; dx <= nearR; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = fastChunkKey(cx, cz);
        const existing = this.world.getChunkIfLoaded(cx, cz);
        const isDirtyEdit = Boolean(existing && existing.dirty);
        if (!this.chunkMeshes.has(key) || !existing || isDirtyEdit) {
          if (!isDirtyEdit && this.chunkWorkers.hasInFlight(cx, cz)) continue;
          if (!gotLook) {
            this.camera.getWorldDirection(_camDir);
            lookX = _camDir.x;
            lookZ = _camDir.z;
            gotLook = true;
          }
          const dist = Math.sqrt(dx * dx + dz * dz);
          const forwardDot = dist > 0.01 ? (dx * lookX + dz * lookZ) / dist : 0;
          const score = dist - forwardDot * 1.45 - (isDirtyEdit ? 10 : 0);
          pending.push({ cx, cz, score });
        }
      }
    }

    if (pending.length === 0) return;
    if (pending.length > 1) {
      pending.sort((a, b) => a.score - b.score);
    }

    // Adaptive time-budgeted streaming driven by AdaptivePerformanceController + Web Worker pool offload
    const startMs = performance.now();
    const perfBudgets = this.perfController.getBudgets();
    const maxPerFrame = this.isSoftwareGl
      ? Math.min(3, perfBudgets.maxChunksPerFrame)
      : perfBudgets.maxChunksPerFrame;
    const budgetMs = this.isSoftwareGl
      ? Math.min(5.0, perfBudgets.chunkBuildBudgetMs)
      : perfBudgets.chunkBuildBudgetMs;
    const useWorkers = this.chunkWorkers.isAvailable;
    let builtCount = 0;
    let dispatchedCount = 0;

    for (let i = 0; i < pending.length; i++) {
      if (builtCount >= maxPerFrame && dispatchedCount >= 4) break;
      if ((builtCount > 0 || dispatchedCount > 0) && performance.now() - startMs >= budgetMs) break;
      const item = pending[i];
      const cx = item.cx;
      const cz = item.cz;
      const existing = this.world.getChunkIfLoaded(cx, cz);
      const isUrgentDirty = Boolean(existing && existing.dirty);

      this.world.getChunk(cx, cz);
      // Ensure immediate neighbors exist so chunk seam AO & culling are accurate
      this.world.getChunk(cx + 1, cz);
      this.world.getChunk(cx - 1, cz);
      this.world.getChunk(cx, cz + 1);
      this.world.getChunk(cx, cz - 1);

      if (useWorkers && !isUrgentDirty && dispatchedCount < 4) {
        const snapshot = extractChunkMeshSnapshot(this.world, cx, cz);
        if (this.chunkWorkers.enqueue(snapshot)) {
          dispatchedCount++;
          continue;
        }
      }

      if (builtCount < maxPerFrame) {
        this.buildAndAttachChunk(cx, cz);
        builtCount++;
      }
    }
  }

  // --- Public UI Controls ---

  private clearAllInputs(): void {
    this.keys.clear();
    this.leftMouseDown = false;
    this.rightMouseHeld = false;
    this.blockingWithShield = false;
    this.spyglassZooming = false;
    this.horseSystem.resetJumpCharge();
    this.virtualForward = 0;
    this.virtualStrafe = 0;
    this.virtualJumpHeld = false;
    this.virtualMining = false;
    this.lookTouchId = null;
    this.resetMining();
  }

  setVirtualMove(forward: number, strafe: number): void {
    this.virtualForward = THREE.MathUtils.clamp(forward, -1, 1);
    this.virtualStrafe = THREE.MathUtils.clamp(strafe, -1, 1);
  }

  setVirtualJump(held: boolean): void {
    if (held && !this.virtualJumpHeld && this.appState === 'playing') {
      const now = performance.now();
      if (this.mode === 'creative' && now - this.lastSpaceTapTime < 320) {
        this.player.flying = !this.player.flying;
        this.player.vy = 0;
        this.lastSpaceTapTime = 0;
        this.showToast(this.player.flying ? 'Полёт включён' : 'Полёт выключен');
      } else {
        this.lastSpaceTapTime = now;
        this.jumpJustPressed = true;
      }
    }
    this.virtualJumpHeld = held;
  }

  setVirtualSprint(active: boolean): void {
    this.virtualSprint = active;
  }

  setVirtualSneak(active: boolean): void {
    this.virtualSneak = active;
  }

  setVirtualMining(held: boolean): void {
    if (held && !this.virtualMining && this.appState === 'playing') {
      this.swingTimer = 0.24;
      this.sound.playSwing();
      this.tryAttackMob();
    } else if (!held && this.virtualMining) {
      this.resetMining();
    }
    this.virtualMining = held;
  }

  triggerVirtualUse(): void {
    if (this.appState === 'playing') {
      this.rightMouseJustPressed = true;
    }
  }

  startGame(
    mode?: GameMode,
    seed?: string,
    difficulty?: DifficultyId,
    worldPreset?: WorldPresetId,
  ): void {
    if (mode) this.mode = mode;
    if (difficulty) {
      this.setDifficulty(difficulty, false);
    }
    const nextPreset = worldPreset ? normalizeWorldPreset(worldPreset) : this.worldPreset;
    const presetChanged = nextPreset !== this.worldPreset;
    const seedChanged = Boolean(seed && seed !== this.world.seed);
    if (seedChanged || presetChanged) {
      this.resetWorldWithSeed(seed || this.world.seed, this.mode, undefined, nextPreset);
    } else if (this.appState === 'title') {
      this.inventory = createStarterInventory(this.mode === 'creative');
      this.hp = this.maxHp;
      this.hunger = this.maxHunger;
      this.oxygen = this.maxOxygen;
    }

    if (!getDifficultyConfig(this.difficulty).hostilesAllowed) {
      this.mobs.despawnHostiles();
    }

    this.clearAllInputs();
    this.usingCraftingTable = false;
    this.appState = 'playing';
    this.viewmodelGroup.visible = true;
    this.syncDocumentState();
    this.requestPointerLockSafe();
    this.emitHud(true);
  }

  setDifficulty(next: DifficultyId, announce = true): void {
    this.difficulty = next;
    try {
      window.localStorage.setItem(DIFFICULTY_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota restrictions
    }
    const cfg = getDifficultyConfig(next);
    if (!cfg.hostilesAllowed) {
      this.mobs.despawnHostiles();
      this.hunger = this.maxHunger;
    }
    if (announce) {
      this.showToast(`Сложность: ${cfg.labelRu}`);
    }
    this.emitHud(true);
  }

  getGameRule(rule: GameRuleId): boolean {
    return this.gameRules[rule];
  }

  setGameRule(rule: GameRuleId, value: boolean, announce = true): void {
    this.gameRules = { ...this.gameRules, [rule]: value };
    if (announce) {
      const meta = GAME_RULES_META[rule];
      this.showToast(`Правило «${meta.labelRu}»: ${value ? 'ВКЛ' : 'ВЫКЛ'}`);
    }
    this.emitHud(true);
  }

  resumeGame(): void {
    if (this.appState === 'gdrive' && this.gdriveOpenedFromTitle) {
      this.gdriveOpenedFromTitle = false;
      this.returnToTitle();
      return;
    }
    if (this.appState === 'gsheets' && this.gsheetsOpenedFromTitle) {
      this.gsheetsOpenedFromTitle = false;
      this.returnToTitle();
      return;
    }
    if (this.appState === 'gmail' && this.gmailOpenedFromTitle) {
      this.gmailOpenedFromTitle = false;
      this.returnToTitle();
      return;
    }
    if (this.appState === 'gmaps' && this.gmapsOpenedFromTitle) {
      this.gmapsOpenedFromTitle = false;
      this.returnToTitle();
      return;
    }
    if (this.appState === 'workspace' && this.workspaceOpenedFromTitle) {
      this.workspaceOpenedFromTitle = false;
      this.returnToTitle();
      return;
    }
    if (
      this.appState === 'paused' ||
      this.appState === 'inventory' ||
      this.appState === 'furnace' ||
      this.appState === 'chest' ||
      this.appState === 'enchant' ||
      this.appState === 'trade' ||
      this.appState === 'anvil' ||
      this.appState === 'beacon' ||
      this.appState === 'smithing' ||
      this.appState === 'worldmap' ||
      this.appState === 'advancements' ||
      this.appState === 'multiplayer' ||
      this.appState === 'gdrive' ||
      this.appState === 'gsheets' ||
      this.appState === 'gmail' ||
      this.appState === 'gmaps' ||
      this.appState === 'workspace'
    ) {
      this.clearAllInputs();
      this.chatOpen = false;
      this.usingCraftingTable = false;
      this.activeChestKey = null;
      this.activeBeaconPos = null;
      const shouldRelock = this.overlayHadPointerLock;
      this.overlayHadPointerLock = false;
      this.appState = 'playing';
      this.syncDocumentState();
      if (shouldRelock) {
        this.requestPointerLockSafe();
      }
      this.emitHud(true);
    }
  }

  pauseGame(): void {
    if (
      this.appState === 'playing' ||
      this.appState === 'inventory' ||
      this.appState === 'furnace' ||
      this.appState === 'chest' ||
      this.appState === 'enchant' ||
      this.appState === 'trade' ||
      this.appState === 'anvil' ||
      this.appState === 'beacon' ||
      this.appState === 'smithing' ||
      this.appState === 'worldmap' ||
      this.appState === 'multiplayer' ||
      this.appState === 'gdrive' ||
      this.appState === 'gsheets' ||
      this.appState === 'gmail' ||
      this.appState === 'gmaps' ||
      this.appState === 'workspace'
    ) {
      this.clearAllInputs();
      this.chatOpen = false;
      this.usingCraftingTable = false;
      this.activeChestKey = null;
      this.activeBeaconPos = null;
      this.appState = 'paused';
      this.sound.silenceAmbient();
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  openInventory(craftingTable = false): void {
    if (this.appState === 'playing') {
      this.clearAllInputs();
      this.chatOpen = false;
      this.usingCraftingTable = craftingTable;
      this.appState = 'inventory';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    } else if (
      this.appState === 'inventory' ||
      this.appState === 'furnace' ||
      this.appState === 'chest' ||
      this.appState === 'enchant' ||
      this.appState === 'trade' ||
      this.appState === 'anvil' ||
      this.appState === 'beacon' ||
      this.appState === 'smithing' ||
      this.appState === 'worldmap' ||
      this.appState === 'multiplayer' ||
      this.appState === 'gdrive' ||
      this.appState === 'gsheets' ||
      this.appState === 'gmail' ||
      this.appState === 'gmaps' ||
      this.appState === 'workspace'
    ) {
      this.resumeGame();
    }
  }

  openFurnace(): void {
    if (this.appState === 'playing') {
      this.clearAllInputs();
      this.usingCraftingTable = false;
      this.appState = 'furnace';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  openAnvil(): void {
    if (this.appState === 'playing') {
      this.clearAllInputs();
      this.usingCraftingTable = false;
      this.activeChestKey = null;
      this.activeBeaconPos = null;
      this.appState = 'anvil';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  applyAnvilForge(primaryIdx: number, secondaryIdx: number | null, customName: string): boolean {
    const primary = this.inventory[primaryIdx] ?? null;
    const secondary =
      secondaryIdx !== null && secondaryIdx !== primaryIdx ? this.inventory[secondaryIdx] ?? null : null;
    const preview = computeAnvilPreview(primary, secondary, customName);
    if (!preview.valid || !preview.result) {
      this.showToast(preview.summary);
      this.emitHud(true);
      return false;
    }
    if (this.mode !== 'creative' && this.xpLevel < preview.xpCost) {
      this.showToast(`Нужен ${preview.xpCost} ур. опыта для ковки!`);
      this.emitHud(true);
      return false;
    }
    if (this.mode !== 'creative') {
      this.xpLevel = Math.max(0, this.xpLevel - preview.xpCost);
    }
    this.inventory[primaryIdx] = preview.result;
    if (secondaryIdx !== null && secondary && preview.consumeSecondaryCount > 0) {
      const remaining = secondary.count - preview.consumeSecondaryCount;
      this.inventory[secondaryIdx] = remaining > 0 ? { ...secondary, count: remaining } : null;
    }
    this.sound.playAnvilClang();
    this.spawnParticles(this.player.x, this.player.y + 1.1, this.player.z, '#facc15', 14);
    this.updateHeldViewmodel();
    this.showToast(`Выковано: ${getDisplayItemName(preview.result)}!`);
    this.emitHud(true);
    return true;
  }

  openBeacon(x: number, y: number, z: number): void {
    if (this.appState !== 'playing') return;
    this.syncBeaconAt(x, y, z);
    this.clearAllInputs();
    this.usingCraftingTable = false;
    this.activeChestKey = null;
    this.activeBeaconPos = { x, y, z };
    this.appState = 'beacon';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  setBeaconEffect(effect: BeaconEffectId | null): void {
    if (!this.activeBeaconPos) return;
    const { x, y, z } = this.activeBeaconPos;
    const tier = computeBeaconPyramidTier((bx, by, bz) => this.world.getBlock(bx, by, bz), x, y, z);
    const skyClear = hasBeaconSkyAccess((bx, by, bz) => this.world.getBlock(bx, by, bz), x, y, z);
    if (effect !== null && (!skyClear || !isBeaconEffectUnlocked(effect, tier))) {
      this.showToast('Постройте большую пирамиду из драгоценных блоков под маяком!');
      this.emitHud(true);
      return;
    }
    this.syncBeaconAt(x, y, z, effect);
    if (effect !== null) {
      this.sound.playBeaconActivate();
      this.unlockAdvancement('beaconator');
      this.spawnParticles(x + 0.5, y + 1.2, z + 0.5, '#67e8f9', 22);
      const effectLabel =
        effect === 'speed'
          ? 'Скорость'
          : effect === 'haste'
            ? 'Спешка'
            : effect === 'jump_boost'
              ? 'Прыгучесть'
              : 'Регенерация';
      this.showToast(`Маяк активирован: ${effectLabel}!`);
    } else {
      this.showToast('Аура маяка отключена');
    }
    this.emitHud(true);
  }

  openTrade(): void {
    if (this.appState === 'playing') {
      this.clearAllInputs();
      this.usingCraftingTable = false;
      this.activeChestKey = null;
      this.appState = 'trade';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  executeVillagerTrade(offer: TradeOffer): boolean {
    const heroDiscount = hasStatusEffect(this.statusEffects, 'hero_of_village');
    const effectiveOffer: TradeOffer = heroDiscount
      ? { ...offer, costCount: applyHeroDiscount(offer.costCount, true) }
      : offer;
    const nextInv = this.inventory.map((s) => (s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null));
    const res = executeTrade(nextInv, effectiveOffer, this.mode === 'creative');
    if (!res.ok) {
      this.showToast(res.reason ?? 'Недостаточно ресурсов для обмена');
      this.emitHud(true);
      return false;
    }
    this.inventory = nextInv;
    this.addXp(0.32);
    this.unlockAdvancement('villager_trader');
    this.sound.playPickup();
    this.updateHeldViewmodel();
    this.showToast(`Обмен выполнен: ${effectiveOffer.rewardCount}× ${tItemName(effectiveOffer.rewardId)}!`);
    this.emitHud(true);
    return true;
  }

  // --- Expansion Modals & Actions: Smithing, World Map, Waypoints, Chat/Commands, Raids & Multiplayer ---

  openSmithing(): void {
    if (this.appState === 'playing') {
      this.clearAllInputs();
      this.chatOpen = false;
      this.appState = 'smithing';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  applySmithingUpgrade(slotIdx: number): boolean {
    const baseStack = this.inventory[slotIdx] ?? null;
    const hasIngot = this.mode === 'creative' || countItemInInventory(this.inventory, BlockId.NetheriteIngot) >= 1;
    const upgraded = getSmithingUpgradeResult(baseStack, hasIngot ? BlockId.NetheriteIngot : null);
    if (!upgraded) {
      this.showToast(!baseStack ? 'Выберите алмазный инструмент или броню' : 'Нужен Незеритовый слиток');
      this.emitHud(true);
      return false;
    }
    if (this.mode !== 'creative') {
      removeItemsFromInventory(this.inventory, BlockId.NetheriteIngot, 1);
    }
    this.inventory[slotIdx] = upgraded;
    this.sound.playAnvilClang();
    this.unlockAdvancement('netherite_age');
    this.spawnParticles(this.player.x, this.player.y + 1.1, this.player.z, '#a855f7', 16);
    this.updateHeldViewmodel();
    this.showToast(`Выковано: ${tItemName(upgraded.id)} (Незерит)!`);
    this.emitHud(true);
    return true;
  }

  openWorldMap(): void {
    if (this.appState === 'worldmap') {
      this.resumeGame();
      return;
    }
    if (this.appState === 'playing' || this.appState === 'paused') {
      this.clearAllInputs();
      this.chatOpen = false;
      this.appState = 'worldmap';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  openAdvancements(): void {
    if (this.appState === 'advancements') {
      this.resumeGame();
      return;
    }
    if (this.appState === 'playing' || this.appState === 'paused') {
      this.clearAllInputs();
      this.chatOpen = false;
      this.appState = 'advancements';
      this.exitPointerLockSafe();
      this.syncDocumentState();
      this.emitHud(true);
    }
  }

  openMultiplayer(initialRoomId?: string): void {
    if (initialRoomId && initialRoomId.trim()) {
      this.mpRoomId = initialRoomId.trim().toUpperCase();
    }
    if (this.appState === 'multiplayer') {
      this.resumeGame();
      return;
    }
    if (this.appState === 'title') {
      this.startGame();
    }
    this.clearAllInputs();
    this.chatOpen = false;
    this.appState = 'multiplayer';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  openGoogleDrive(): void {
    if (this.appState === 'gdrive') {
      this.resumeGame();
      return;
    }
    this.gdriveOpenedFromTitle = this.appState === 'title';
    this.clearAllInputs();
    this.chatOpen = false;
    this.appState = 'gdrive';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  openGoogleSheets(): void {
    if (this.appState === 'gsheets') {
      this.resumeGame();
      return;
    }
    this.gsheetsOpenedFromTitle =
      this.appState === 'title' ||
      (this.appState === 'workspace' && this.workspaceOpenedFromTitle) ||
      (this.appState === 'gmail' && this.gmailOpenedFromTitle);
    this.workspaceOpenedFromTitle = false;
    this.gmailOpenedFromTitle = false;
    this.clearAllInputs();
    this.chatOpen = false;
    this.appState = 'gsheets';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  openGmail(): void {
    if (this.appState === 'gmail') {
      this.resumeGame();
      return;
    }
    this.gmailOpenedFromTitle =
      this.appState === 'title' ||
      (this.appState === 'workspace' && this.workspaceOpenedFromTitle) ||
      (this.appState === 'gsheets' && this.gsheetsOpenedFromTitle);
    this.workspaceOpenedFromTitle = false;
    this.gsheetsOpenedFromTitle = false;
    this.clearAllInputs();
    this.chatOpen = false;
    this.appState = 'gmail';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  openGoogleMaps(): void {
    if (this.appState === 'gmaps') {
      this.resumeGame();
      return;
    }
    this.gmapsOpenedFromTitle =
      this.appState === 'title' ||
      (this.appState === 'workspace' && this.workspaceOpenedFromTitle) ||
      (this.appState === 'gsheets' && this.gsheetsOpenedFromTitle) ||
      (this.appState === 'gmail' && this.gmailOpenedFromTitle);
    this.workspaceOpenedFromTitle = false;
    this.gsheetsOpenedFromTitle = false;
    this.gmailOpenedFromTitle = false;
    this.clearAllInputs();
    this.chatOpen = false;
    this.appState = 'gmaps';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  openGoogleWorkspace(): void {
    if (this.appState === 'workspace') {
      this.resumeGame();
      return;
    }
    this.workspaceOpenedFromTitle =
      this.appState === 'title' ||
      (this.appState === 'gsheets' && this.gsheetsOpenedFromTitle) ||
      (this.appState === 'gmail' && this.gmailOpenedFromTitle) ||
      (this.appState === 'gmaps' && this.gmapsOpenedFromTitle);
    this.gsheetsOpenedFromTitle = false;
    this.gmailOpenedFromTitle = false;
    this.gmapsOpenedFromTitle = false;
    this.clearAllInputs();
    this.chatOpen = false;
    this.appState = 'workspace';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  private async ensureMultiplayerClient(): Promise<MultiplayerClient> {
    if (this.multiplayer) return this.multiplayer;
    const { MultiplayerClient: MpClient } = await import('./multiplayerClient');
    if (this.multiplayer) return this.multiplayer;
    this.multiplayer = new MpClient(this.scene, {
      onWelcome: (_playerId, roomId, roomSeed, players, blockDeltas, chat) => {
        this.mpConnected = true;
        this.mpRoomId = roomId;
        this.mpRoomSeed = roomSeed;
        this.mpError = null;
        if (roomSeed && roomSeed !== this.overworldWorld.seed) {
          this.resetWorldWithSeed(roomSeed, this.mode);
        }
        this.mpPlayers = players.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          dimension: p.dimension,
          x: Math.round(p.x),
          y: Math.round(p.y),
          z: Math.round(p.z),
        }));
        if (chat.length > 0) {
          this.chatMessages = [...this.chatMessages.slice(-12), ...chat].slice(-40);
        }
        this.remoteBlockApplying = true;
        try {
          for (const d of blockDeltas) {
            const targetWorld =
              d.dimension === 'nether' ? this.netherWorld : d.dimension === 'end' ? this.endWorld : this.overworldWorld;
            targetWorld.setBlock(d.x, d.y, d.z, d.id);
          }
        } finally {
          this.remoteBlockApplying = false;
        }
        this.showToast(`Подключено к облачной комнате «${roomId}» (сид: ${roomSeed})`);
        this.emitHud(true);
      },
      onBlockDelta: (delta) => {
        this.remoteBlockApplying = true;
        try {
          const targetWorld =
            delta.dimension === 'nether'
              ? this.netherWorld
              : delta.dimension === 'end'
                ? this.endWorld
                : this.overworldWorld;
          targetWorld.setBlock(delta.x, delta.y, delta.z, delta.id);
          if (delta.dimension === this.dimension) {
            this.markLightAreaDirty(delta.x, delta.z);
          }
        } finally {
          this.remoteBlockApplying = false;
        }
      },
      onChat: (msg) => {
        if (this.chatMessages.some((m) => m.id === msg.id)) return;
        this.chatMessages = [...this.chatMessages, msg].slice(-40);
        this.emitHud(true);
      },
      onPlayersChanged: (players) => {
        this.mpPlayers = players.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          dimension: p.dimension,
          x: Math.round(p.x),
          y: Math.round(p.y),
          z: Math.round(p.z),
        }));
        this.emitHud(true);
      },
      onStatusChanged: (connected, roomId, playerName, error) => {
        this.mpConnected = connected;
        this.mpRoomId = roomId;
        this.mpPlayerName = playerName;
        this.mpError = error ?? null;
        this.emitHud(true);
      },
    });
    return this.multiplayer;
  }

  async connectMultiplayer(roomId: string, playerName: string, isPublic = true): Promise<void> {
    this.mpRoomId = roomId.trim().toUpperCase() || 'SURVIVAL-1';
    this.mpPlayerName = playerName.trim() || 'Стив';
    this.mpError = null;
    this.emitHud(true);
    const mp = await this.ensureMultiplayerClient();
    await mp.connect(
      this.mpRoomId,
      this.mpPlayerName,
      this.overworldWorld.seed,
      {
        dimension: this.dimension,
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
      },
      isPublic,
    );
    this.emitHud(true);
  }

  disconnectMultiplayer(): void {
    void this.multiplayer?.disconnect();
    this.mpError = null;
    this.showToast('Отключено от облачной комнаты');
    this.emitHud(true);
  }

  teleportToPlayer(x: number, y: number, z: number, dimension: DimensionId): void {
    if (dimension !== this.dimension) {
      this.travelToDimension(dimension);
    }
    this.teleportTo(x, Math.max(2, y + 0.5), z);
  }

  setChatOpen(open: boolean): void {
    if (this.appState !== 'playing' && open) return;
    this.chatOpen = open;
    if (open) {
      this.chatHadPointerLock = Boolean(document.pointerLockElement);
      this.clearAllInputs();
      this.exitPointerLockSafe();
    } else if (this.appState === 'playing' && this.chatHadPointerLock) {
      this.chatHadPointerLock = false;
      this.requestPointerLockSafe();
    } else {
      this.chatHadPointerLock = false;
    }
    this.emitHud(true);
  }

  private pushSystemChat(text: string): void {
    this.chatMessages = [
      ...this.chatMessages,
      {
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'Система',
        color: '#38bdf8',
        text,
        kind: 'system' as const,
        ts: Date.now(),
      },
    ].slice(-40);
  }

  addWaypoint(name: string, color = '#38bdf8'): void {
    const clean = name.trim().slice(0, 24) || `Метка ${this.waypoints.length + 1}`;
    const wp: WorldWaypoint = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      z: Math.round(this.player.z),
      dimension: this.dimension,
      color,
    };
    this.waypoints = [...this.waypoints, wp];
    saveWaypoints(this.waypoints);
    this.showToast(`Метка «${clean}» сохранена (${wp.x}, ${wp.y}, ${wp.z})`);
    this.emitHud(true);
  }

  addWaypointAt(name: string, x: number, z: number, color = '#38bdf8'): WorldWaypoint {
    const clean = name.trim().slice(0, 24) || `Точка (${Math.round(x)}, ${Math.round(z)})`;
    const rx = Math.round(x);
    const rz = Math.round(z);
    const surfY = this.world.findHighestSolidYIfLoaded(rx, rz);
    const ry = surfY > 0 ? surfY + 1 : Math.round(this.player.y);
    const wp: WorldWaypoint = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      x: rx,
      y: ry,
      z: rz,
      dimension: this.dimension,
      color,
    };
    this.waypoints = [...this.waypoints, wp];
    saveWaypoints(this.waypoints);
    this.showToast(`Метка «${clean}» на карте (${rx}, ${ry}, ${rz})`);
    this.emitHud(true);
    return wp;
  }

  removeWaypoint(id: string): void {
    this.waypoints = this.waypoints.filter((w) => w.id !== id);
    saveWaypoints(this.waypoints);
    this.emitHud(true);
  }

  importWaypoints(incoming: WorldWaypoint[]): number {
    const existingKeys = new Set(
      this.waypoints.map((w) => `${w.name.toLowerCase()}|${w.x}|${w.y}|${w.z}|${w.dimension}`),
    );
    const toAdd: WorldWaypoint[] = [];
    for (const wp of incoming) {
      const key = `${wp.name.toLowerCase()}|${wp.x}|${wp.y}|${wp.z}|${wp.dimension}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        toAdd.push(wp);
      }
    }
    if (toAdd.length > 0) {
      this.waypoints = [...this.waypoints, ...toAdd].slice(-60);
      saveWaypoints(this.waypoints);
      this.showToast(`Импортировано меток из Google Таблиц: ${toAdd.length}`);
      this.emitHud(true);
    }
    return toAdd.length;
  }

  teleportTo(x: number, y: number, z: number): void {
    const safeY = Math.max(2, Math.min(60, y));
    this.player.x = x;
    this.player.y = safeY;
    this.player.z = z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.rebuildInitialChunks();
    this.showToast(`Телепортация: ${Math.round(x)}, ${Math.round(safeY)}, ${Math.round(z)}`);
    this.emitHud(true);
  }

  /** Samples a square grid of surface colors around the player for the fullscreen interactive World Map */
  getWorldMapSample(radius = 56): { size: number; centerX: number; centerZ: number; colors: string[] } {
    return sampleWorldMapGrid(this.world, this.player.x, this.player.z, radius);
  }

  startPillagerRaid(): void {
    if (this.dimension !== 'overworld') {
      this.showToast('Рейд разбойников возможен только в Обычном мире!');
      return;
    }
    const started = startRaidState(Math.round(this.player.x), Math.round(this.player.z));
    this.raid = started.state;
    this.sound.playRaidHorn();
    this.spawnRaidWave(1);
    this.pushSystemChat('⚔ Начался Рейд разбойников! Волна 1/3 — защитите деревню!');
    this.showToast('⚔ Рейд разбойников! Волна 1 / 3');
    this.emitHud(true);
  }

  private spawnRaidWave(wave: number): void {
    const kinds = getRaidWaveMobs(wave);
    kinds.forEach((kind, idx) => {
      const ang = (idx / Math.max(1, kinds.length)) * Math.PI * 2;
      const dist = 12 + (idx % 3) * 3;
      const sx = Math.floor(this.player.x + Math.cos(ang) * dist);
      const sz = Math.floor(this.player.z + Math.sin(ang) * dist);
      const sy = Math.max(20, this.world.findHighestSolidY(sx, sz) + 1);
      this.mobs.spawnMob(kind as MobKind, sx + 0.5, sy, sz + 0.5);
    });
  }

  sendChatOrCommand(raw: string): void {
    const handled = this.chatCommandSystem.execute(raw, {
      seed: this.overworldWorld.seed,
      dimension: this.dimension,
      playerName: this.mpPlayerName,
      mpConnected: this.mpConnected,
      sendMultiplayerChat: (text) => {
        this.multiplayer?.sendChat(text);
      },
      pushChatMessage: (msg) => {
        this.chatMessages = [...this.chatMessages, msg].slice(-40);
      },
      pushSystemChat: (text) => {
        this.pushSystemChat(text);
      },
      clearChatMessages: () => {
        this.chatMessages = [];
      },
      teleportTo: (x, y, z) => {
        this.teleportTo(x, y, z);
      },
      teleportToSpawn: () => {
        if (this.dimension !== 'overworld') {
          this.travelToDimension('overworld');
        }
        const spawn = this.customSpawn ?? this.overworldWorld.findSafeSpawn();
        this.teleportTo(spawn.x, spawn.y, spawn.z);
      },
      giveItem: (itemId, count) => {
        addItemToInventory(this.inventory, itemId, count);
        this.updateHeldViewmodel();
        this.sound.playPickup();
      },
      setTimeOfDay: (preset) => {
        this.setTimeOfDay(preset);
      },
      setWeather: (weather) => {
        this.setWeather(weather, true);
      },
      setGameMode: (mode) => {
        this.setGameMode(mode);
      },
      setDifficulty: (diff) => {
        this.setDifficulty(diff, false);
      },
      getGameRule: (rule) => this.getGameRule(rule),
      setGameRule: (rule, value) => {
        this.setGameRule(rule, value, true);
      },
      applyStatusEffect: (effect, durationSec) => {
        this.applyStatusEffect(effect, durationSec);
      },
      buildStructure: (blueprint) => this.buildStructure(blueprint),
      fillRegion: (blockId, radius) => this.fillRegion(blockId, radius),
      buildSphere: (blockId, radius, hollow) => this.buildSphere(blockId, radius, hollow),
      buildPyramid: (blockId, radius, hollow) => this.buildPyramid(blockId, radius, hollow),
      setShaderMode: (mode) => this.setShaderMode(mode, true),
      setColorGrade: (grade) => this.setColorGrade(grade, true),
      grantStarterKit: (kitId) => this.grantStarterKit(kitId),
      getWorldInfoSummary: () => this.getWorldInfoSummary(),
      undoLastBuild: () => this.undoLastBuild(),
      grantXpLevels: (levels) => {
        this.grantXpLevels(levels);
      },
      healPlayer: () => {
        this.hp = this.maxHp;
        this.hunger = this.maxHunger;
        this.oxygen = this.maxOxygen;
        this.sound.playPickup();
      },
      summonMobAhead: (kind) => {
        this.camera.getWorldDirection(_camDir);
        const sx = this.player.x + _camDir.x * 6;
        const sz = this.player.z + _camDir.z * 6;
        const sy = Math.max(this.player.y, this.world.findHighestSolidY(Math.floor(sx), Math.floor(sz)) + 1);
        this.mobs.spawnMob(kind, sx, sy, sz);
      },
      startPillagerRaid: () => {
        this.startPillagerRaid();
      },
      travelToDimension: (dim) => {
        this.travelToDimension(dim);
      },
      addWaypoint: (name) => {
        this.addWaypoint(name);
      },
    });
    if (handled) {
      this.emitHud(true);
    }
  }

  applyStatusEffect(effect: StatusEffectId | 'clear', durationSec?: number): void {
    if (effect === 'clear') {
      this.statusEffects = [];
      this.showToast('Эффекты статуса сняты');
      this.emitHud(true);
      return;
    }
    const meta = STATUS_EFFECT_META[effect];
    const sec = durationSec ?? meta.defaultDurationSec;
    this.statusEffects = upsertStatusEffect(this.statusEffects, effect, sec);
    this.sound.playPickup();
    this.showToast(`Эффект: ${meta.labelRu} (${sec}с)`);
    this.emitHud(true);
  }

  grantXpLevels(levels: number): void {
    const safeLevels = Math.max(1, Math.min(100, Math.round(levels)));
    this.xpLevel += safeLevels;
    this.sound.playPickup();
    this.showToast(`+${safeLevels} ур. опыта (всего ${this.xpLevel})`);
    this.emitHud(true);
  }

  private applyBatchVoxelEdits(edits: readonly WorldVoxelEdit[], label: string): number {
    const previousBlocks: WorldVoxelEdit[] = [];
    let placed = 0;
    for (const edit of edits) {
      const prev = this.world.getBlock(edit.x, edit.y, edit.z);
      if (prev === BlockId.Bedrock) continue;
      if (prev === edit.blockId) continue;
      previousBlocks.push({ x: edit.x, y: edit.y, z: edit.z, blockId: prev });
      if (this.world.setBlock(edit.x, edit.y, edit.z, edit.blockId)) {
        placed++;
        if (getBlockEmission(edit.blockId) > 0 || getBlockEmission(prev) > 0) {
          this.markLightAreaDirty(edit.x, edit.z);
        }
        if (!this.remoteBlockApplying) {
          this.multiplayer?.sendBlockDelta(this.dimension, edit.x, edit.y, edit.z, edit.blockId);
        }
      }
    }
    if (previousBlocks.length > 0) {
      this.buildUndoHistory.push({
        label,
        dimension: this.dimension,
        previousBlocks,
      });
      this.blocksPlaced += placed;
      this.sound.playBlockPlace('wood');
      this.showToast(`${label} (${placed} блоков)`);
      this.emitHud(true);
    }
    return placed;
  }

  buildStructure(blueprintId: BlueprintId): number {
    const edits = computeBlueprintWorldBlocks(
      blueprintId,
      this.player.x,
      this.player.y,
      this.player.z,
      this.player.yaw,
    );
    const meta = STRUCTURE_BLUEPRINTS[blueprintId];
    const placed = this.applyBatchVoxelEdits(edits, `Построено: ${meta.labelRu}`);
    if (placed > 0) {
      this.structuresBuilt++;
      this.checkNeoJournalCompletions();
      this.emitHud(true);
    }
    return placed;
  }

  fillRegion(blockId: BlockId, radius: number): number {
    const edits = computeFillPlatformBlocks(this.player.x, this.player.y, this.player.z, radius, blockId);
    const label = blockId === BlockId.Air ? `Расчистка R=${radius}` : `Площадка R=${radius}`;
    return this.applyBatchVoxelEdits(edits, label);
  }

  buildSphere(blockId: BlockId, radius: number, hollow: boolean): number {
    const edits = computeSphereBlocks(
      this.player.x,
      this.player.y + 1,
      this.player.z,
      radius,
      blockId,
      hollow,
    );
    const label = hollow ? `Купол R=${radius}` : `Сфера R=${radius}`;
    const placed = this.applyBatchVoxelEdits(edits, label);
    if (placed > 0) {
      this.structuresBuilt++;
      this.checkNeoJournalCompletions();
      this.emitHud(true);
    }
    return placed;
  }

  buildPyramid(blockId: BlockId, radius: number, hollow: boolean): number {
    const edits = computePyramidBlocks(
      this.player.x,
      this.player.y,
      this.player.z,
      radius,
      blockId,
      hollow,
    );
    const label = hollow ? `Полая пирамида R=${radius}` : `Пирамида R=${radius}`;
    const placed = this.applyBatchVoxelEdits(edits, label);
    if (placed > 0) {
      this.structuresBuilt++;
      this.checkNeoJournalCompletions();
      this.emitHud(true);
    }
    return placed;
  }

  grantStarterKit(kitId: StarterKitId): number {
    const kit = STARTER_KITS[kitId];
    for (const grant of kit.items) {
      addItemToInventory(this.inventory, grant.itemId, grant.count);
    }
    this.updateHeldViewmodel();
    this.sound.playPickup();
    this.showToast(`Выдан: ${kit.labelRu}`);
    this.emitHud(true);
    return kit.items.length;
  }

  getWorldInfoSummary(): string {
    const presetCfg = getWorldPresetConfig(this.worldPreset);
    const diffCfg = getDifficultyConfig(this.difficulty);
    const dimLabel =
      this.dimension === 'nether' ? 'Незер' : this.dimension === 'end' ? 'Край' : 'Обычный мир';
    return `Мир «${this.world.seed}» · Тип: ${presetCfg.labelRu} · Измерение: ${dimLabel} · Сложность: ${diffCfg.labelRu} · Отмены /undo: ${this.buildUndoHistory.size}`;
  }

  setNormalizedTimeOfDay(timeOfDay: number): void {
    this.sky.timeOfDay = normalizePhotoTime(timeOfDay);
    this.emitHud(true);
  }

  setPhotoFovOverride(fov: number | null): void {
    this.photoFovOverride = fov === null ? null : clampPhotoFov(fov);
    if (this.photoFovOverride !== null) {
      this.camera.fov = this.photoFovOverride;
      this.camera.updateProjectionMatrix();
    }
  }

  undoLastBuild(): { label: string; restored: number } | null {
    const batch = this.buildUndoHistory.pop();
    if (!batch) return null;
    if (batch.dimension !== this.dimension) {
      this.buildUndoHistory.push(batch);
      this.showToast('Последняя постройка находится в другом измерении');
      return null;
    }
    let restored = 0;
    for (let i = batch.previousBlocks.length - 1; i >= 0; i--) {
      const prev = batch.previousBlocks[i];
      const cur = this.world.getBlock(prev.x, prev.y, prev.z);
      if (this.world.setBlock(prev.x, prev.y, prev.z, prev.blockId)) {
        restored++;
        if (getBlockEmission(prev.blockId) > 0 || getBlockEmission(cur) > 0) {
          this.markLightAreaDirty(prev.x, prev.z);
        }
        if (!this.remoteBlockApplying) {
          this.multiplayer?.sendBlockDelta(this.dimension, prev.x, prev.y, prev.z, prev.blockId);
        }
      }
    }
    this.sound.playBlockBreak('wood');
    this.showToast(`Отменено: ${batch.label} (${restored} блоков)`);
    this.emitHud(true);
    return { label: batch.label, restored };
  }

  pickTargetBlock(): boolean {
    if (!this.currentTarget) return false;
    const picked = this.currentTarget.blockId;
    const result = resolvePickBlockAction(this.inventory, this.selectedSlot, picked, this.mode);
    if (result.action === 'none') return false;
    if (result.action === 'select') {
      this.selectHotbarSlot(result.slotIndex);
      this.sound.playPickup();
      return true;
    }
    if (result.action === 'swap') {
      const tmp = this.inventory[result.toHotbarIndex];
      this.inventory[result.toHotbarIndex] = this.inventory[result.fromBackpackIndex];
      this.inventory[result.fromBackpackIndex] = tmp;
      this.selectHotbarSlot(result.toHotbarIndex);
      this.sound.playPickup();
      this.showToast(`Выбран блок: ${tItemName(picked)}`);
      this.emitHud(true);
      return true;
    }
    if (result.action === 'creative_give') {
      this.inventory[result.toHotbarIndex] = { id: result.blockId, count: result.count };
      this.selectHotbarSlot(result.toHotbarIndex);
      this.sound.playPickup();
      this.showToast(`Выдан блок: ${tItemName(picked)}`);
      this.emitHud(true);
      return true;
    }
    return false;
  }

  private triggerAcousticVibration(x: number, y: number, z: number, source: 'step' | 'sprint' | 'mine' | 'place' | 'projectile' | 'explosion'): void {
    const loudness = getVibrationLoudness(source, this.player.sneaking);
    if (loudness <= 0) return;

    // 1. Activate nearby Sculk Sensors -> emit 15-power redstone pulse!
    const sculkRes = this.redstone.triggerSculkSensorsNear(this.world, x, y, z, 8);
    if (sculkRes.triggered.length > 0) {
      this.applyRedstoneResult(sculkRes.evalResult);
      this.sound.playSculkClick();
      this.unlockAdvancement('deep_dark');
    }

    // 2. Deep caves / Ancient City Warden acoustic summon check
    if (this.dimension === 'overworld' && y <= 18) {
      const inDeepDark =
        this.world.getBlock(Math.floor(x), Math.floor(y - 1), Math.floor(z)) === BlockId.SculkBlock ||
        Math.hypot(x + 36, z - 28) < 22;
      if (inDeepDark) {
        this.unlockAdvancement('deep_dark');
        const hasWarden = this.mobs.mobs.some((m) => m.kind === 'warden' && !m.dead);
        const step = stepWardenAcousticAlert(this.wardenAcoustic, { x, y, z }, source, this.player.sneaking, 0);
        if (step.triggeredWardenSummon && !hasWarden) {
          const wy = Math.max(6, Math.floor(y));
          this.mobs.spawnMob('warden', x + 5, wy, z + 5);
          this.darknessPulse = 1.0;
          this.sound.playWardenSonicBoom();
          this.pushSystemChat('⚠ Из глубин Древнего города пробудился Хранитель (Warden)!');
          this.showToast('⚠ Пробудился Хранитель (Warden)! Крадитесь на Shift!');
        }
      }
    }
  }

  private openChest(x: number, y: number, z: number): void {
    if (this.appState !== 'playing') return;
    const key = chestPosKey(x, y, z);
    const isFirstOpen = !this.openedChests.has(key) && !this.chestStorages.has(key);
    const slots = getOrCreateChestSlots(this.chestStorages, x, y, z, isFirstOpen);
    if (isFirstOpen) {
      this.openedChests.add(key);
      this.addXp(0.35);
      this.unlockAdvancement('treasure_hunter');
      if (slots.some((s) => s?.id === BlockId.Diamond)) {
        this.unlockAdvancement('diamonds');
      }
      this.spawnParticles(x + 0.5, y + 1.0, z + 0.5, '#ffdf6b', 14);
    }
    this.sound.playChestOpen();
    this.clearAllInputs();
    this.usingCraftingTable = false;
    this.activeChestKey = key;
    this.appState = 'chest';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  updateActiveChest(nextChest: InventorySlot[], nextInventory: InventorySlot[]): void {
    if (this.activeChestKey) {
      this.chestStorages.set(
        this.activeChestKey,
        nextChest.map((s) => (s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null)),
      );
    }
    this.inventory = nextInventory.map((s) =>
      s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null,
    );
    this.updateHeldViewmodel();
    this.emitHud(true);
  }

  private openEnchantingTable(x: number, y: number, z: number): void {
    if (this.appState !== 'playing') return;
    let shelves = 0;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (this.world.getBlock(x + dx, y + dy, z + dz) === BlockId.Bookshelf) {
            shelves++;
          }
        }
      }
    }
    this.activeEnchantBookshelves = Math.min(15, shelves);
    this.clearAllInputs();
    this.usingCraftingTable = false;
    this.activeChestKey = null;
    this.appState = 'enchant';
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  enchantInventorySlot(slotIndex: number, option: EnchantOption): void {
    const slot = this.inventory[slotIndex];
    if (!slot) return;
    if (this.mode !== 'creative' && this.xpLevel < option.xpCost) {
      this.showToast(`Нужен ${option.xpCost} ур. опыта для зачарования!`);
      this.emitHud(true);
      return;
    }
    if (this.mode !== 'creative') {
      this.xpLevel = Math.max(0, this.xpLevel - option.xpCost);
    }
    this.inventory[slotIndex] = applyEnchantmentToStack(slot, option.id, option.level);
    this.sound.playAdvancement();
    this.showToast(`Зачаровано: ${tItemName(slot.id)} (${option.name})!`);
    this.updateHeldViewmodel();
    this.emitHud(true);
  }

  smeltRecipe(recipe: SmeltRecipe): boolean {
    const nextInv = this.inventory.map((s) => (s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null));
    const res = smeltRecipeOnce(nextInv, recipe);
    if (!res.ok) return false;
    this.inventory = nextInv;
    this.addXp(recipe.xp);
    this.sound.playPickup();
    this.unlockAdvancement('hot_topic');
    this.updateHeldViewmodel();
    this.showToast(`Переплавлено: ${tItemName(recipe.output.id)}!`);
    this.emitHud(true);
    return true;
  }

  returnToTitle(): void {
    this.clearAllInputs();
    this.usingCraftingTable = false;
    this.activeChestKey = null;
    this.appState = 'title';
    this.sound.silenceAmbient();
    this.viewmodelGroup.visible = false;
    this.avatar.group.visible = false;
    this.highlightBox.visible = false;
    this.crackMesh.visible = false;
    this.exitPointerLockSafe();
    this.syncDocumentState();
    this.emitHud(true);
  }

  respawnPlayer(): void {
    if (this.customSpawn) {
      this.player = createInitialPlayerState(this.customSpawn.x, this.customSpawn.y, this.customSpawn.z, 0);
      this.showToast(
        this.gameRules.keepInventory
          ? 'Возрождение у кровати · Инвентарь и опыт сохранены'
          : 'Возрождение у вашей кровати',
      );
    } else {
      const spawn = this.world.findSafeSpawn();
      this.player = createInitialPlayerState(spawn.x, spawn.y, spawn.z, spawn.yaw);
      this.showToast(
        this.gameRules.keepInventory
          ? 'Возрождение · Инвентарь и опыт сохранены'
          : 'Возрождение в точке спавна',
      );
    }
    this.hp = this.maxHp;
    this.hunger = this.maxHunger;
    this.oxygen = this.maxOxygen;
    this.lavaBurnState = createInitialLavaBurnState();
    this.damageFlash = 0;
    this.appState = 'playing';
    this.viewmodelGroup.visible = this.cameraView === 'first';
    this.syncDocumentState();
    this.requestPointerLockSafe();
    this.emitHud(true);
  }

  setGameMode(mode: GameMode): void {
    this.mode = mode;
    if (mode === 'creative') {
      this.hp = this.maxHp;
      this.hunger = this.maxHunger;
      this.oxygen = this.maxOxygen;
    } else {
      this.player.flying = false;
    }
    this.showToast(`Режим: ${mode === 'creative' ? 'Творческий' : 'Выживание'}`);
    this.emitHud(true);
  }

  setTimeOfDay(preset: 'dawn' | 'day' | 'sunset' | 'night'): void {
    this.sky.timeOfDay =
      preset === 'dawn' ? 0.032 : preset === 'day' ? 0.22 : preset === 'sunset' ? 0.468 : 0.75;
    const ruLabel =
      preset === 'dawn' ? 'Рассвет' : preset === 'day' ? 'День' : preset === 'sunset' ? 'Закат' : 'Ночь';
    this.showToast(`Время: ${ruLabel}`);
    this.emitHud(true);
  }

  setShaderMode(mode: ShaderMode, notify = true): void {
    this.shaderMode = mode;
    const enabled = mode !== 'off';
    this.shaderPackEnabled = enabled;
    this.shaderPackUniform.value = enabled ? 1.0 : 0.0;
    this.vibrantStrengthUniform.value = mode === 'vibrant' || mode === 'neo' || mode === 'v2' ? 1.0 : 0.0;
    this.v2StrengthUniform.value = mode === 'v2' ? 1.0 : 0.0;
    this.postPipeline.setEnabled(enabled);
    if (!enabled) {
      this.pomDepthUniform.value = 0;
      this.causticsIntensityUniform.value = 0;
      this.underwaterUniform.value = 0;
      this.skyBounceUniform.value = 0;
      this.aerialScatterUniform.value = 0;
      this.pixelSpecularUniform.value = 0;
      this.waterReflectionUniform.value = 0;
      this.opaqueMaterial.emissiveIntensity = 1.15;
      this.cutoutMaterial.emissiveIntensity = 1.05;
      this.renderer.toneMappingExposure = 1.08;
      this.sky.setShaderPackState(false, 1.0, 0, 0);
    }
    this.syncDocumentState();
    if (notify) {
      const label =
        mode === 'v2'
          ? 'Графика V2 (4K POM + WebGPU) ВКЛ'
          : mode === 'neo'
            ? 'Шейдеры Neo 2.0 ВКЛ'
            : mode === 'vibrant'
              ? 'Шейдеры+: Vibrant Visuals ВКЛ'
              : mode === 'standard'
                ? 'Шейдеры: BSL ВКЛ'
                : 'Шейдеры: ВЫКЛ';
      this.showToast(label);
      this.emitHud(true);
    }
  }

  setColorGrade(grade: ColorGradeId, notify = true): void {
    this.colorGrade = normalizeColorGrade(grade);
    const cfg = getColorGradeConfig(this.colorGrade);
    if (notify) {
      this.showToast(`Цветокоррекция: ${cfg.labelRu}`);
    }
    this.emitHud(true);
  }

  private checkNeoJournalCompletions(): void {
    const summary = evaluateNeoJournal({
      blocksMined: this.blocksMined,
      blocksPlaced: this.blocksPlaced,
      mobsDefeated: this.mobsDefeated,
      distanceMeters: this.worldStats.distanceWalked,
      biomesVisitedCount: this.biomesVisited.size,
      structuresBuilt: this.structuresBuilt,
      bestComboStreak: this.neoCombat.bestStreak,
      advancementsUnlocked: this.unlockedAdvancements.size,
    });
    for (const ch of summary.challenges) {
      if (ch.completed && !this.completedNeoChallenges.has(ch.id)) {
        this.completedNeoChallenges.add(ch.id);
        this.xpLevel += ch.rewardXpLevels;
        this.sound.playAdvancement();
        this.showToast(`Испытание Neo: ${ch.titleRu} (+${ch.rewardXpLevels} ур. опыта)`);
      }
    }
  }

  setShaderPackEnabled(enabled: boolean, notify = true): void {
    this.setShaderMode(enabled ? 'v2' : 'off', notify);
  }

  toggleShaderPack(): void {
    this.setShaderMode(cycleShaderMode(this.shaderMode), true);
  }

  /** Helper to orient camera toward the current Sun azimuth for scenic dawn/sunset showcases. */
  faceSun(): void {
    const angle = this.sky.timeOfDay * Math.PI * 2;
    const sx = Math.cos(angle) * 115;
    const sy = Math.sin(angle) * 115;
    const sz = -28;
    // Camera forward vector is (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
    const horiz = Math.hypot(sx, sz) || 1;
    this.player.yaw = Math.atan2(-sx, -sz);
    this.player.pitch = THREE.MathUtils.clamp(Math.atan2(sy, horiz), -0.45, 0.55);
  }

  setWeather(weather: WeatherType, immediate = false): void {
    this.sky.setWeather(weather, immediate);
    if (weather === 'clear' && immediate) {
      this.weatherSystem.clear();
    }
    const label = weather === 'rain' ? 'Дождь' : weather === 'snow' ? 'Снег' : 'Ясно';
    this.showToast(`Погода: ${label}`);
    this.syncDocumentState();
    this.emitHud(true);
  }

  toggleCameraView(): void {
    this.cameraView = this.cameraView === 'first' ? 'third' : 'first';
    this.showToast(this.cameraView === 'third' ? 'Вид от 3-го лица' : 'Вид от 1-го лица');
    this.emitHud(true);
  }

  setRenderDistance(chunks: number): void {
    this.renderDistance = Math.max(MIN_RENDER_DISTANCE, Math.min(MAX_RENDER_DISTANCE, Math.round(chunks)));
    this.lastStreamChunkX = 999999; // Force boundary eviction & Distant Horizons ring replan
    this.sky.setFogDistance(this.renderDistance);
    this.emitHud(true);
  }

  private applyGraphicsQuality(quality: GraphicsQuality, notify = true): void {
    this.graphicsQuality = quality;
    const cfg = getGraphicsPresetConfig(quality);
    const allowShadows = cfg.shadows && !this.isSoftwareGl;
    // Full 32-chunk render distance works smoothly everywhere thanks to Distant Horizons LOD!
    this.renderDistance = cfg.renderDistance;
    this.lastStreamChunkX = 999999;
    this.basePixelRatio = this.isSoftwareGl
      ? Math.min(1, cfg.pixelRatioCap)
      : Math.min(window.devicePixelRatio, cfg.pixelRatioCap);
    this.appliedDprScale = this.perfController.getBudgets().dprScale;
    const minDpr = Math.min(0.65, this.basePixelRatio);
    this.renderer.setPixelRatio(
      this.isSoftwareGl
        ? this.basePixelRatio
        : Math.max(minDpr, this.basePixelRatio * this.appliedDprScale),
    );
    if (cfg.disableShaders) {
      this.setShaderMode('off', false);
    }
    this.postPipeline.setBloomResolutionScale(
      quality === 'ultra_lite' || quality === 'low' || quality === 'medium' ? 0.22 : 0.28,
    );
    this.postPipeline.setSize(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight,
    );
    const cappedParticleScale = Math.min(this.perfController.getBudgets().particleScale, cfg.particleDensityCap);
    this.particleSystem.setDensityScale(cappedParticleScale);
    this.weatherSystem.setDensityScale(cappedParticleScale);
    this.atmosphereParticles.setDensityScale(cfg.disableAtmosphereParticles ? 0 : cappedParticleScale);
    this.renderer.shadowMap.enabled = allowShadows;
    this.sky.sunLight.shadow.needsUpdate = allowShadows;
    this.shadowDirty = true;
    this.scene.environmentIntensity = cfg.environmentIntensity;
    this.swayEnabledUniform.value = cfg.foliageSway ? 1.0 : 0.0;
    this.sky.setGraphicsQuality(cfg, this.isSoftwareGl);
    this.sky.setFogDistance(this.renderDistance);
    const pcx = worldToChunk(Math.floor(this.player.x));
    const pcz = worldToChunk(Math.floor(this.player.z));
    for (const rec of this.chunkMeshes.values()) {
      const cast = allowShadows && Math.abs(rec.cx - pcx) <= 3 && Math.abs(rec.cz - pcz) <= 3;
      if (rec.opaqueMesh) {
        rec.opaqueMesh.castShadow = cast;
        rec.opaqueMesh.receiveShadow = allowShadows;
      }
      if (rec.cutoutMesh) {
        rec.cutoutMesh.castShadow = cast;
        rec.cutoutMesh.receiveShadow = allowShadows;
      }
    }
    if (notify) {
      const qLabel =
        quality === 'ultra_lite'
          ? 'Ультра лайт'
          : quality === 'low'
            ? 'Низкое'
            : quality === 'medium'
              ? 'Среднее'
              : quality === 'high'
                ? 'Высокое'
                : 'Ультра';
      this.showToast(`Качество графики: ${qLabel}`);
      this.emitHud(true);
    }
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.applyGraphicsQuality(quality, true);
  }

  setPlayerSettings(patch: Partial<PlayerSettings>): void {
    this.playerSettings = savePlayerSettings({ ...this.playerSettings, ...patch });
    const nextBaseFov = computeEffectiveBaseFov(this.playerSettings.fov, this.camera.aspect);
    if (!this.spyglassZooming && !this.quickZooming) {
      this.camera.fov = nextBaseFov;
      this.camera.updateProjectionMatrix();
    }
    this.emitHud(true);
  }

  travelToDimension(target: DimensionId): void {
    if (target === this.dimension) return;
    this.switchDimension(target);
  }

  private switchDimension(target: DimensionId): void {
    // Unload active dimension's meshes, entities, drops, boats
    this.chunkWorkers.invalidateAll();
    for (const rec of this.chunkMeshes.values()) {
      this.disposeChunkMesh(rec);
    }
    this.chunkMeshes.clear();
    this.distantHorizons.clear();
    this.clearDrops();
    this.clearPrimedTnts();
    this.clearArrows();
    this.clearBoats();
    this.clearMinecarts();
    this.clearBeaconBeams();
    this.dismountHorse();
    this.stopActiveJukebox(false);
    this.campfireJukebox.clearCampfires();
    this.fluids.clear();
    this.redstone.clear();
    this.worldSim.resetTimers();
    this.mobs.clearAll();
    this.endBoss.clearDimensionProjectiles();
    this.activeBoss = null;
    this.portalTimer = 0;
    this.portalOverlay = 0;
    this.portalCooldown = 3.5;

    this.dimension = target;
    this.world =
      target === 'nether'
        ? this.netherWorld
        : target === 'end'
          ? this.endWorld
          : this.overworldWorld;

    if (target === 'nether') {
      this.endBoss.syncDragon(this.endDragon, false);
      // Ensure arrival chunks exist and carve guaranteed-safe Obsidian platform & return portal
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          this.world.getChunk(dx, dz);
        }
      }
      const landing = this.netherArrivalBuilt
        ? { x: 4.0, y: 27.1, z: 6.2 }
        : buildArrivalPortal(this.world, 4, 26, 4);
      this.netherArrivalBuilt = true;
      this.player.x = landing.x;
      this.player.y = landing.y;
      this.player.z = landing.z;
      this.player.yaw = -Math.PI * 0.46;
      this.player.pitch = -0.06;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.vz = 0;
      this.player.gliding = false;
      this.mobs.spawnInitialNetherMobs(this.world);
      this.unlockAdvancement('enter_nether');
      this.showToast('Вы вошли в Незер · Ищите Крепость Незера на востоке!');
    } else if (target === 'end') {
      // Preload the entire floating End Stone island + Obsidian spires & Bedrock Exit Fountain
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          this.world.getChunk(dx, dz);
        }
      }
      this.player.x = 0.5;
      this.player.y = END_ISLAND_BASE_Y + 1.15;
      this.player.z = END_ARRIVAL_Z + 0.5;
      this.player.yaw = 0; // Look straight North (-Z) toward the spires, crystals & Ender Dragon!
      this.player.pitch = 0.12;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.vz = 0;
      this.player.gliding = false;
      this.mobs.spawnInitialEndMobs(this.world);
      this.endBoss.syncDragon(this.endDragon, true);
      if (this.endDragon.phase !== 'dead') {
        this.activeBoss = {
          name: 'Дракон Края',
          hp: Math.ceil(this.endDragon.hp),
          maxHp: this.endDragon.maxHp,
        };
      }
      this.unlockAdvancement('enter_end');
      this.sound.playDragonRoar();
      this.showToast('Вы вошли в Край · Уничтожьте Кристаллы Края и победите Дракона!');
    } else {
      this.endBoss.syncDragon(this.endDragon, false);
      const spawn = this.customSpawn ?? this.overworldWorld.findSafeSpawn();
      this.player.x = spawn.x;
      this.player.y = spawn.y;
      this.player.z = spawn.z;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.vz = 0;
      this.player.gliding = false;
      this.mobs.spawnInitialPassiveMobs(this.world, spawn.x, spawn.z);
      this.showToast('Возвращение в Обычный мир!');
    }

    this.geoMarkers.setVisible(target === 'overworld');
    this.ultraModels.setDimensionActive(target === 'overworld');
    this.rebuildInitialChunks();
    this.sound.playAdvancement();
    this.spawnParticles(this.player.x, this.player.y + 1.1, this.player.z, '#c084fc', 24);
    this.syncDocumentState();
    this.emitHud(true);
  }

  toggleMute(): void {
    this.sound.toggleMute();
    this.emitHud(true);
  }

  setAudioVolume(channel: AudioChannel, value: number): void {
    this.sound.setChannelVolume(channel, value);
    this.emitHud(true);
  }

  setSound2Enabled(enabled: boolean): void {
    this.sound.setSound2Enabled(enabled);
    this.showToast(enabled ? 'Звук 2.0 (3D HRTF + Акустика): ВКЛ' : 'Звук 2.0: ВЫКЛ (классика)');
    this.emitHud(true);
  }

  selectHotbarSlot(index: number): void {
    if (index < 0 || index >= HOTBAR_SIZE) return;
    if (index !== this.selectedSlot) {
      triggerEquipDip(this.cameraFeel);
    }
    this.selectedSlot = index;
    this.updateHeldViewmodel();
    this.emitHud(true);
  }

  setInventory(next: InventorySlot[]): void {
    this.inventory = next;
    this.updateHeldViewmodel();
    this.emitHud(true);
  }

  setArmor(next: ArmorLoadout): void {
    this.armor = sanitizeArmorLoadout(next);
    this.avatar.updateArmor(this.armor);
    this.sound.playPickup();
    this.emitHud(true);
  }

  setOffhandSlot(slot: InventorySlot): void {
    this.offhandSlot = slot
      ? { ...slot, enchants: slot.enchants ? { ...slot.enchants } : undefined }
      : null;
    this.updateHeldViewmodel();
    this.sound.playPickup();
    this.emitHud(true);
  }

  swapOffhand(): void {
    triggerEquipDip(this.cameraFeel);
    const main = this.inventory[this.selectedSlot] ?? null;
    this.inventory[this.selectedSlot] = this.offhandSlot;
    this.offhandSlot = main;
    this.swingTimer = 0.16;
    this.sound.playPickup();
    this.updateHeldViewmodel();
    this.emitHud(true);
  }

  giveCreativeItem(id: BlockId): void {
    const def = getItemDef(id);
    this.inventory[this.selectedSlot] = { id, count: def.stackSize };
    this.updateHeldViewmodel();
    this.sound.playPickup();
    this.emitHud(true);
  }

  private clearGeoPlaceMarkers(): void {
    this.geoMarkers.clear();
  }

  private rebuildGeoPlaceMarkers(profile: GeoWorldProfile): void {
    this.geoMarkers.rebuild(profile, this.overworldWorld, this.dimension === 'overworld');
  }

  resetWorldFromGeoProfile(profile: GeoWorldProfile, mode: GameMode = this.mode): void {
    this.resetWorldWithSeed(profile.seed, mode, profile);
    this.gmapsOpenedFromTitle = false;
    this.appState = 'playing';
    this.emitHud(true);
  }

  startSyntheticGeoDemo(mode: GameMode = 'creative'): void {
    const demo = buildSyntheticGeoDemoProfile();
    this.resetWorldFromGeoProfile(demo, mode);
    this.showToast(`3D-мир создан: ${demo.placeName} (${demo.places.length} объектов)`);
  }

  setTrackedGeoPlace(placeId: string | null): void {
    if (!this.geoProfile) return;
    this.geoTrackedPlaceId = placeId;
    this.geoMarkers.setTrackedPlace(placeId);
    if (placeId) {
      const target = this.geoProfile.places.find((p) => p.id === placeId);
      if (target) {
        this.showToast(`GPS-луч наведён: ${target.name}`);
      }
    } else {
      this.showToast('GPS-луч отключён');
    }
    this.emitHud(true);
  }

  teleportToGeoPlace(placeId: string): void {
    if (!this.geoProfile) return;
    const place = this.geoProfile.places.find((p) => p.id === placeId);
    if (!place) return;
    this.geoAerialTourActive = false;
    this.geoAerialTourCaption = null;
    if (this.dimension !== 'overworld') {
      this.switchDimension('overworld');
    }
    const approach = computeGeoPlaceApproachPoint(place);
    const groundY = this.overworldWorld.getSurfaceHeightAt(approach.x, approach.z);
    this.player.x = approach.x + 0.5;
    this.player.y = Math.max(groundY + 1.5, SEA_LEVEL + 2);
    this.player.z = approach.z + 0.5;
    this.player.yaw = approach.yaw;
    this.player.pitch = 0.14;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.geoDiscoveredIds.add(place.id);
    this.geoMarkers.markPlaceDiscovered(place.id);
    this.showToast(`Телепорт: ${place.name}`);
    this.emitHud(true);
  }

  toggleGeoAerialTour(): void {
    if (!this.geoProfile || this.dimension !== 'overworld') return;
    if (this.geoAerialTourActive) {
      this.geoAerialTourActive = false;
      this.geoAerialTourCaption = null;
      this.showToast('3D-облёт района остановлен');
      this.emitHud(true);
      return;
    }
    this.geoAerialTourStops = buildGeoAerialTourStops(this.geoProfile);
    this.geoAerialTourTime = 0;
    this.geoAerialTourActive = this.geoAerialTourStops.length > 0;
    this.geoAerialTourCaption = this.geoAerialTourStops[0]?.caption ?? null;
    if (this.geoAerialTourActive) {
      this.showToast('Запущен 3D-облёт района (нажмите WASD для выхода)');
    }
    this.emitHud(true);
  }

  resetWorldWithSeed(
    seed: string,
    mode: GameMode = this.mode,
    geoProfile?: GeoWorldProfile,
    worldPreset?: WorldPresetId,
  ): void {
    this.chunkWorkers.invalidateAll();
    for (const rec of this.chunkMeshes.values()) {
      this.disposeChunkMesh(rec);
    }
    this.chunkMeshes.clear();
    this.distantHorizons.clear();
    this.clearDrops();
    this.clearPrimedTnts();
    this.clearArrows();
    this.clearBoats();
    this.clearMinecarts();
    this.clearBeaconBeams();
    this.clearGeoPlaceMarkers();
    this.dismountHorse();
    this.stopActiveJukebox(false);
    this.campfireJukebox.clearCampfires();
    this.particleSystem.clear();
    this.openedChests.clear();
    this.chestStorages.clear();
    this.activeChestKey = null;
    this.activeBeaconPos = null;
    this.statusEffects = [];
    this.unlockedAdvancements.clear();
    this.advancementBanner = null;
    this.advancementBannerTimer = 0;
    this.pickupFeed = [];
    this.hotbarPulseTokens = new Array(HOTBAR_SIZE).fill(0);
    this.backpackPulseToken = 0;
    this.mobs.clearAll();
    this.endBoss.clearDimensionProjectiles();
    this.activeBoss = null;
    this.portalTimer = 0;
    this.portalCooldown = 0;
    this.portalOverlay = 0;
    this.netherArrivalBuilt = false;
    this.endDimensionSystem.resetForNewWorld();
    this.worldSim.resetTimers();
    this.buildUndoHistory.clear();
    this.lastDeathPos = null;

    this.mode = mode;
    this.geoProfile = geoProfile ?? null;
    this.geoDiscoveredIds.clear();
    this.geoTrackedPlaceId = null;
    this.geoAerialTourActive = false;
    this.geoAerialTourStops = [];
    this.geoAerialTourTime = 0;
    this.geoAerialTourCaption = null;
    this.worldPreset = geoProfile
      ? 'default'
      : normalizeWorldPreset(worldPreset ?? this.worldPreset);
    this.overworldWorld = new VoxelWorld(seed, 'overworld', geoProfile, this.worldPreset);
    this.netherWorld = new VoxelWorld(`${seed}-NETHER`, 'nether');
    this.endWorld = new VoxelWorld(`${seed}-END`, 'end');
    this.endDragon = createInitialEndDragonState(END_ISLAND_BASE_Y);
    this.endBoss.syncDragon(this.endDragon, false);
    this.world = this.overworldWorld;
    this.dimension = 'overworld';
    const spawn = this.world.findSafeSpawn();
    this.player = createInitialPlayerState(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.customSpawn = null;
    this.inventory = createStarterInventory(mode === 'creative');
    this.offhandSlot = null;
    this.armor = createEmptyArmorLoadout();
    this.armorEnchants = {};
    this.avatar.updateArmor(this.armor);
    this.avatar.updateOffhand(null);
    this.selectedSlot = 0;
    this.hp = this.maxHp;
    this.hunger = this.maxHunger;
    this.oxygen = this.maxOxygen;
    this.xpLevel = 0;
    this.xpProgress = 0;
    this.blocksMined = 0;
    this.blocksPlaced = 0;
    this.mobsDefeated = 0;
    this.structuresBuilt = 0;
    this.biomesVisited.clear();
    this.biomesVisited.add(this.world.getBiomeAt(Math.floor(spawn.x), Math.floor(spawn.z)));
    this.lastVisitedBiome = this.world.getBiomeAt(Math.floor(spawn.x), Math.floor(spawn.z));
    this.biomeBannerRu = null;
    this.biomeBannerTimer = 0;
    this.neoCombat = createNeoCombatState();
    this.completedNeoChallenges.clear();
    this.gameRules = createDefaultGameRules();
    this.worldStats = createDefaultPersistedStats();
    if (geoProfile) {
      const initialEnv = resolveGeoInitialTimeAndWeather(geoProfile);
      this.sky.timeOfDay = initialEnv.timeOfDay;
      this.sky.setWeather(initialEnv.weather, true);
    } else {
      this.sky.timeOfDay = 0.22;
      this.sky.setWeather('clear', true);
    }
    this.sky.dayCount = 1;
    this.weatherSystem.clear();

    this.rebuildInitialChunks();
    this.mobs.spawnInitialPassiveMobs(this.world, spawn.x, spawn.z);
    this.ultraModels.reanchor(
      spawn.x,
      spawn.z,
      (x, z) => this.overworldWorld.findHighestSolidY(x, z),
    );
    this.ultraModels.setDimensionActive(this.dimension === 'overworld');

    if (geoProfile) {
      this.rebuildGeoPlaceMarkers(geoProfile);
      // Tilt spawn view gently upward so the hero landmark tower, glowing beacon & 3D holographic sign frame cleanly
      if (geoProfile.places.length > 0) {
        this.player.pitch = 0.24;
      }

      // Populate named Overworld waypoints for every real Google Maps place built into this world
      const nonGeoWaypoints = this.waypoints.filter((w) => !w.id.startsWith('geo-'));
      const centerNorm = geoProfile.placeName.trim().toLowerCase();
      const hasMatchingPlace = geoProfile.places.some(
        (p) => p.name.trim().toLowerCase() === centerNorm,
      );
      const centerWaypoint: WorldWaypoint[] = hasMatchingPlace
        ? []
        : [
            {
              id: `geo-center-${Date.now()}`,
              name: geoProfile.placeName.slice(0, 24),
              x: 0,
              y: Math.round(spawn.y),
              z: 0,
              dimension: 'overworld',
              color: '#facc15',
            },
          ];
      const geoWaypoints: WorldWaypoint[] = [
        ...centerWaypoint,
        ...geoProfile.places.map((p, idx) => {
          const py = Math.max(SEA_LEVEL + 2, this.overworldWorld.getSurfaceHeightAt(p.x, p.z) + 2);
          return {
            id: `geo-place-${Date.now()}-${idx}`,
            name: p.name.slice(0, 24),
            x: p.x,
            y: py,
            z: p.z,
            dimension: 'overworld' as const,
            color: p.color,
          };
        }),
      ];
      this.waypoints = [...nonGeoWaypoints, ...geoWaypoints].slice(-60);
      saveWaypoints(this.waypoints);

      const elevText = geoProfile.hasRealElevation
        ? `рельеф ${Math.round(geoProfile.minElevationM)}…${Math.round(geoProfile.maxElevationM)} м`
        : 'рельеф местности';
      const routeText = geoProfile.routePoints.length >= 2 ? ', дорога по маршруту проложена' : '';
      const envPart =
        geoProfile.syncEnvironment && geoProfile.environment
          ? `, время ${geoProfile.environment.localTimeLabel}${
              typeof geoProfile.environment.temperatureC === 'number'
                ? ` (${geoProfile.environment.temperatureC > 0 ? '+' : ''}${Math.round(geoProfile.environment.temperatureC)}°C)`
                : ''
            }`
          : '';
      const summary = `Построен 3D-мир «${geoProfile.placeName}»: ${elevText}, объектов рядом: ${geoProfile.places.length}${routeText}${envPart}. Нажмите M для карты объектов!`;
      this.pushSystemChat(summary);
      this.showToast(`3D-мир «${geoProfile.placeName}» построен (${geoProfile.places.length} мест рядом)!`);
    }

    this.updateHeldViewmodel();
    this.emitHud(true);
  }

  exportWorldSnapshot(): SavedWorldData {
    return {
      seed: this.world.seed,
      mode: this.mode,
      difficulty: this.difficulty,
      worldPreset: this.worldPreset,
      colorGrade: this.colorGrade,
      structuresBuilt: this.structuresBuilt,
      biomesVisited: Array.from(this.biomesVisited),
      bestComboStreak: this.neoCombat.bestStreak,
      player: {
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
      },
      spawnPoint: this.customSpawn ?? undefined,
      weather: this.sky.weather,
      openedChests: Array.from(this.openedChests),
      chests: serializeChests(this.chestStorages),
      advancements: Array.from(this.unlockedAdvancements),
      hp: this.hp,
      hunger: this.hunger,
      xpLevel: this.xpLevel,
      xpProgress: this.xpProgress,
      timeOfDay: this.sky.timeOfDay,
      dayCount: this.sky.dayCount,
      inventory: this.inventory,
      offhandSlot: this.offhandSlot,
      beacons: this.beaconSystem.exportAll(),
      armor: { ...this.armor },
      selectedSlot: this.selectedSlot,
      blocksMined: this.blocksMined,
      blocksPlaced: this.blocksPlaced,
      mobsDefeated: this.mobsDefeated,
      gameRules: { ...this.gameRules },
      stats: { ...this.worldStats },
      modifications: this.world.exportModifications(),
    };
  }

  importWorldSnapshot(data: SavedWorldData, toastLabel?: string): boolean {
    try {
      this.gdriveOpenedFromTitle = false;
      this.gsheetsOpenedFromTitle = false;
      this.gmailOpenedFromTitle = false;
      this.gmapsOpenedFromTitle = false;
      this.workspaceOpenedFromTitle = false;
      this.resetWorldWithSeed(
        data.seed || 'MINECRAFT-42',
        data.mode || 'survival',
        undefined,
        normalizeWorldPreset(data.worldPreset),
      );
      this.world.importModifications(data.modifications || []);
      for (const chunk of this.world.getLoadedChunks()) {
        if (chunk.dirty) {
          this.buildAndAttachChunk(chunk.cx, chunk.cz);
        }
      }
      this.player.x = data.player.x;
      this.player.y = data.player.y;
      this.player.z = data.player.z;
      this.player.yaw = data.player.yaw;
      this.player.pitch = data.player.pitch;
      this.customSpawn = data.spawnPoint ?? null;
      this.openedChests.clear();
      if (Array.isArray(data.openedChests)) {
        for (const k of data.openedChests) this.openedChests.add(k);
      }
      this.chestStorages = deserializeChests(data.chests);
      this.unlockedAdvancements.clear();
      if (Array.isArray(data.advancements)) {
        for (const adv of data.advancements) this.unlockedAdvancements.add(adv);
      }
      if (data.weather === 'rain' || data.weather === 'snow' || data.weather === 'clear') {
        this.sky.setWeather(data.weather, true);
      }
      if (data.difficulty) {
        this.setDifficulty(parseStoredDifficulty(data.difficulty, this.difficulty), false);
      }
      this.hp = data.hp ?? 20;
      this.hunger = data.hunger ?? 20;
      this.xpLevel = data.xpLevel ?? 0;
      this.xpProgress = data.xpProgress ?? 0;
      this.sky.timeOfDay = data.timeOfDay ?? 0.22;
      this.sky.dayCount = data.dayCount ?? 1;
      if (Array.isArray(data.inventory) && data.inventory.length === this.inventory.length) {
        this.inventory = data.inventory;
      }
      this.offhandSlot = data.offhandSlot ?? null;
      this.armor = sanitizeArmorLoadout(data.armor);
      this.avatar.updateArmor(this.armor);
      this.selectedSlot = data.selectedSlot ?? 0;
      this.blocksMined = data.blocksMined ?? 0;
      this.blocksPlaced = data.blocksPlaced ?? 0;
      this.mobsDefeated = data.mobsDefeated ?? 0;
      this.structuresBuilt = data.structuresBuilt ?? 0;
      this.colorGrade = normalizeColorGrade(data.colorGrade);
      this.biomesVisited.clear();
      if (Array.isArray(data.biomesVisited)) {
        for (const b of data.biomesVisited) this.biomesVisited.add(b);
      }
      this.neoCombat = createNeoCombatState();
      this.neoCombat.bestStreak = Math.max(0, data.bestComboStreak ?? 0);
      this.gameRules = normalizeGameRules(data.gameRules);
      this.worldStats = normalizePersistedStats(data.stats);
      if (Array.isArray(data.beacons)) {
        for (const b of data.beacons) {
          this.syncBeaconAt(b.x, b.y, b.z, b.effect);
        }
      }
      this.updateHeldViewmodel();
      this.startGame(this.mode);
      this.showToast(toastLabel ? `Загружен мир из Google Диска: «${toastLabel}»!` : 'Сохранённый мир загружен!');
      return true;
    } catch {
      return false;
    }
  }

  captureScreenshotBlob(): Promise<Blob | null> {
    this.postPipeline.render();
    return new Promise((resolve) => {
      try {
        this.renderer.domElement.toBlob((blob) => resolve(blob), 'image/png');
      } catch {
        resolve(null);
      }
    });
  }

  notifyScreenshotSaved(filename: string): void {
    this.sound.playPickup();
    this.pushSystemChat(`Скриншот сохранён: ${filename}`);
    this.showToast(`Скриншот: ${filename}`);
    this.emitHud(true);
  }

  saveWorld(): boolean {
    const data = this.exportWorldSnapshot();
    const ok = writeSavedWorldToStorage(data);
    this.showToast(ok ? 'Мир сохранён!' : 'Не удалось сохранить мир');
    if (ok) this.emitHud(true);
    return ok;
  }

  loadSavedWorld(): boolean {
    const data = readSavedWorldFromStorage();
    if (!data) return false;
    return this.importWorldSnapshot(data);
  }

  private showToast(msg: string): void {
    this.toastMessage = msg;
    this.toastTimer = 2.6;
  }

  setTouchMode(enabled: boolean): void {
    this.touchMode = enabled;
    if (enabled) {
      this.exitPointerLockSafe();
    }
  }

  private requestPointerLockSafe(): void {
    if (this.touchMode) return;
    try {
      if (document.pointerLockElement !== this.renderer.domElement && this.renderer.domElement.requestPointerLock) {
        const res = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {
      // Headless or sandboxed browsers may reject PointerLock; drag-look works seamlessly as fallback
    }
  }

  private exitPointerLockSafe(): void {
    try {
      const wasLocked = Boolean(document.pointerLockElement);
      this.overlayHadPointerLock = wasLocked;
      if (wasLocked) {
        document.exitPointerLock?.();
      }
    } catch {
      // ignore
    }
  }

  private syncDocumentState(): void {
    const isModalInPlay =
      this.appState === 'inventory' ||
      this.appState === 'furnace' ||
      this.appState === 'chest' ||
      this.appState === 'enchant' ||
      this.appState === 'trade' ||
      this.appState === 'anvil' ||
      this.appState === 'beacon';
    document.body.dataset.state = isModalInPlay ? 'playing' : this.appState;
    document.body.dataset.screen = this.appState;
    document.body.dataset.mode = this.mode;
    document.body.dataset.dimension = this.dimension;
    document.body.dataset.weather = this.sky.weather;
    document.body.dataset.shaders = this.shaderMode;
    document.body.dataset.backend = this.backendInfo.kind.toLowerCase();
  }

  // --- Input Events ---

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.sound.unlock();

    if (this.appState === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.startGame();
      }
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      if (this.chatOpen) {
        this.setChatOpen(false);
        return;
      }
      if (
        this.appState === 'inventory' ||
        this.appState === 'furnace' ||
        this.appState === 'chest' ||
        this.appState === 'enchant' ||
        this.appState === 'trade' ||
        this.appState === 'anvil' ||
        this.appState === 'beacon' ||
        this.appState === 'smithing' ||
        this.appState === 'worldmap' ||
        this.appState === 'advancements' ||
        this.appState === 'multiplayer' ||
        this.appState === 'gdrive' ||
        this.appState === 'gsheets' ||
        this.appState === 'gmail' ||
        this.appState === 'gmaps' ||
        this.appState === 'workspace'
      ) {
        this.resumeGame();
      } else if (this.appState === 'playing') {
        this.pauseGame();
      } else if (this.appState === 'paused') {
        this.resumeGame();
      }
      return;
    }

    if (this.chatOpen) return;

    if (e.code === 'KeyP' && (this.appState === 'playing' || this.appState === 'paused')) {
      e.preventDefault();
      if (this.appState === 'playing') this.pauseGame();
      else this.resumeGame();
      return;
    }

    if (
      e.code === 'KeyE' &&
      (this.appState === 'playing' ||
        this.appState === 'inventory' ||
        this.appState === 'furnace' ||
        this.appState === 'chest' ||
        this.appState === 'enchant' ||
        this.appState === 'trade' ||
        this.appState === 'anvil' ||
        this.appState === 'beacon' ||
        this.appState === 'smithing' ||
        this.appState === 'worldmap' ||
        this.appState === 'advancements' ||
        this.appState === 'multiplayer')
    ) {
      e.preventDefault();
      this.openInventory(false);
      return;
    }

    if (e.code === 'KeyM' && (this.appState === 'playing' || this.appState === 'worldmap')) {
      e.preventDefault();
      this.openWorldMap();
      return;
    }

    if (e.code === 'KeyL' && (this.appState === 'playing' || this.appState === 'advancements')) {
      e.preventDefault();
      this.openAdvancements();
      return;
    }

    if ((e.code === 'KeyT' || e.code === 'Slash') && this.appState === 'playing') {
      e.preventDefault();
      this.setChatOpen(true);
      return;
    }

    if (e.code === 'F5' && this.appState === 'playing') {
      e.preventDefault();
      this.toggleCameraView();
      return;
    }

    if (e.code === 'KeyV' && this.appState === 'playing' && !e.repeat) {
      e.preventDefault();
      const next: WeatherType = this.sky.weather === 'clear' ? 'rain' : this.sky.weather === 'rain' ? 'snow' : 'clear';
      this.setWeather(next);
      return;
    }

    if (e.code === 'KeyN') {
      this.toggleMute();
      return;
    }

    if (this.appState !== 'playing') return;

    // Hotbar 1-9
    if (e.code.startsWith('Digit')) {
      const num = parseInt(e.code.slice(5), 10);
      if (num >= 1 && num <= 9) {
        this.selectHotbarSlot(num - 1);
      }
    }

    // Classic Minecraft Offhand swap ('F')
    if (e.code === 'KeyF' && !e.repeat) {
      e.preventDefault();
      this.swapOffhand();
    }

    // Trackpad-friendly place/use key ('G')
    if (e.code === 'KeyG' && !e.repeat) {
      this.rightMouseJustPressed = true;
    }

    // Toss 1 item from active hotbar slot ('Q')
    if (e.code === 'KeyQ' && !e.repeat) {
      e.preventDefault();
      this.dropActiveItem();
    }

    // Quick-toggle BSL Shaderpack mode ('O')
    if (e.code === 'KeyO' && !e.repeat) {
      e.preventDefault();
      this.toggleShaderPack();
    }

    // Pick Block under crosshair ('X' key, complements Middle Mouse Button)
    if (e.code === 'KeyX' && !e.repeat) {
      e.preventDefault();
      this.pickTargetBlock();
    }

    // Undo last /build structure ('Ctrl+Z' / 'Cmd+Z')
    if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey) && !e.repeat) {
      e.preventDefault();
      this.undoLastBuild();
    }

    // Space: charge Horse high-jump when riding, or normal jump / Creative flight toggle
    if (e.code === 'Space' && !e.repeat) {
      if (this.horseSystem.isRiding) {
        this.horseSystem.beginJumpCharge();
      } else {
        const now = performance.now();
        if (this.mode === 'creative' && now - this.lastSpaceTapTime < 280) {
          this.player.flying = !this.player.flying;
          this.player.vy = 0;
          this.lastSpaceTapTime = 0;
          this.showToast(this.player.flying ? 'Полёт включён' : 'Полёт выключен');
        } else {
          this.lastSpaceTapTime = now;
          this.jumpJustPressed = true;
        }
      }
    }

    // Classic Minecraft Double-Tap W to Sprint
    if (e.code === 'KeyW' && !e.repeat) {
      this.doubleTapSprint = registerForwardTap(this.doubleTapSprint, performance.now());
    }

    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'KeyW') {
      this.doubleTapSprint = releaseForwardKey(this.doubleTapSprint);
    }
    if (e.code === 'Space' && this.horseSystem.jumpCharging && this.horseSystem.isRiding) {
      this.releaseHorseJump();
    }
    this.keys.delete(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent) => {
    this.sound.unlock();
    if (this.appState !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;

    if (this.touchMode) {
      if (e.button === 0) {
        this.dragLooking = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
      return;
    }

    if (!this.pointerLocked) {
      this.requestPointerLockSafe();
    }

    if (e.button === 0) {
      this.leftMouseDown = true;
      this.swingTimer = 0.24;
      this.sound.playSwing();
      if (!this.tryBreakMinecart()) {
        this.tryAttackMob();
      }
      // Allow drag-look when PointerLock isn't active (great for sandbox/headless/trackpads)
      if (!this.pointerLocked) {
        this.dragLooking = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    } else if (e.button === 2) {
      e.preventDefault();
      this.rightMouseHeld = true;
      const heldId = this.getHeldItem();
      if (heldId === BlockId.Bow) {
        this.bowCharging = true;
        this.bowCharge = 0.15;
      } else if (heldId === BlockId.Spyglass) {
        // Spyglass zoom is driven by rightMouseHeld in step()
      } else {
        this.rightMouseJustPressed = true;
      }
    } else if (e.button === 1 && this.currentTarget) {
      // Middle-click pick-block (Survival backpack swap + Creative stack give)
      e.preventDefault();
      this.pickTargetBlock();
    }
  };

  private readonly onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.leftMouseDown = false;
      this.dragLooking = false;
      this.resetMining();
    } else if (e.button === 2) {
      this.rightMouseHeld = false;
      if (this.bowCharging && this.appState === 'playing' && this.getHeldItem() === BlockId.Bow) {
        this.shootArrow(Math.max(0.25, this.bowCharge));
      }
      this.bowCharging = false;
      this.bowCharge = 0;
    }
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    if (this.appState !== 'playing') return;
    const zoomMode = this.spyglassZooming ? 'spyglass' : this.quickZooming ? 'quick' : 'none';
    const { yawRadPerPx, pitchRadPerPx } = computeMouseLookStep(this.playerSettings, zoomMode);
    if (this.pointerLocked) {
      if (this.pointerLockGraceMoves > 0) {
        this.pointerLockGraceMoves--;
        return;
      }
      if (Math.abs(e.movementX) > 180 || Math.abs(e.movementY) > 180) {
        return;
      }
      this.player.yaw -= e.movementX * yawRadPerPx;
      this.player.pitch = THREE.MathUtils.clamp(
        this.player.pitch - e.movementY * pitchRadPerPx,
        -Math.PI / 2 + 0.03,
        Math.PI / 2 - 0.03,
      );
    } else if (this.dragLooking) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.player.yaw -= dx * yawRadPerPx * 1.4;
      this.player.pitch = THREE.MathUtils.clamp(
        this.player.pitch - dy * pitchRadPerPx * 1.4,
        -Math.PI / 2 + 0.03,
        Math.PI / 2 - 0.03,
      );
    }
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (this.appState !== 'playing') return;
    const dir = e.deltaY > 0 ? 1 : -1;
    this.selectHotbarSlot((this.selectedSlot + dir + HOTBAR_SIZE) % HOTBAR_SIZE);
  };

  private readonly onContextMenu = (e: MouseEvent) => {
    if (this.appState === 'playing') {
      e.preventDefault();
    }
  };

  private pointerLockGraceMoves = 0;

  private readonly onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked && !this.pointerLocked) {
      this.pointerLockGraceMoves = 2;
    }
    this.pointerLocked = locked;
    this.emitHud(true);
  };

  private readonly onWindowBlur = () => {
    this.clearAllInputs();
    this.doubleTapSprint = { lastTapMs: 0, active: false };
    this.quickZooming = false;
    this.dragLooking = false;
  };

  private readonly onTouchStart = (e: TouchEvent) => {
    this.sound.unlock();
    if (this.appState !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;
    e.preventDefault();
    if (this.lookTouchId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.lookTouchId = t.identifier;
      this.lastTouchX = t.clientX;
      this.lastTouchY = t.clientY;
    }
  };

  private readonly onTouchMove = (e: TouchEvent) => {
    if (this.appState !== 'playing' || this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.lookTouchId) {
        e.preventDefault();
        const dx = t.clientX - this.lastTouchX;
        const dy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
        const sens = 0.0046;
        this.player.yaw -= dx * sens;
        this.player.pitch = THREE.MathUtils.clamp(
          this.player.pitch - dy * sens,
          -Math.PI / 2 + 0.03,
          Math.PI / 2 - 0.03,
        );
        break;
      }
    }
  };

  private readonly onTouchEnd = (e: TouchEvent) => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        break;
      }
    }
  };

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private readonly onVisibilityChange = () => {
    this.tabHidden = document.hidden;
    if (this.tabHidden) {
      this.sound.silenceAmbient();
      if (this.frameId !== 0) {
        cancelAnimationFrame(this.frameId);
        clearTimeout(this.frameId);
        this.frameId = 0;
      }
    } else {
      this.lastFrameTime = performance.now();
      if (!this.disposed && this.frameId === 0) {
        this.frameId = this.isSoftwareGl
          ? window.setTimeout(this.tick, 0)
          : requestAnimationFrame(this.tick);
      }
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('touchstart', this.onTouchStart, { passive: false });
    this.renderer.domElement.addEventListener('touchmove', this.onTouchMove, { passive: false });
    this.renderer.domElement.addEventListener('touchend', this.onTouchEnd);
    this.renderer.domElement.addEventListener('touchcancel', this.onTouchEnd);
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postPipeline.setSize(w, h);
  }

  // --- Gameplay Actions ---

  private getHeldItem(): BlockId | null {
    return this.inventory[this.selectedSlot]?.id ?? null;
  }

  private getHeldItemTexture(id: BlockId): THREE.Texture {
    const existing = this.heldItemTextures.get(id);
    if (existing) return existing;
    const url = getItemIconUrl(id);
    const img = new Image();
    img.src = url;
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    img.onload = () => {
      tex.needsUpdate = true;
    };
    if (img.complete) tex.needsUpdate = true;
    this.heldItemTextures.set(id, tex);
    return tex;
  }

  private updateHeldViewmodel(): void {
    const heldId = this.getHeldItem();
    if (heldId !== this.lastHeldId) {
      this.lastHeldId = heldId;

      if (heldId === null) {
        this.handMesh.visible = true;
        this.heldBlockMesh.visible = false;
        this.heldToolMesh.visible = false;
      } else {
        const def = getItemDef(heldId);
        if (def.isBlock && def.faces && !def.cross && !def.torch) {
          this.handMesh.visible = false;
          this.heldToolMesh.visible = false;
          this.heldBlockMesh.visible = true;
          // BoxGeometry face order: +X, -X, +Y (top), -Y (bottom), +Z (front), -Z
          const faceTiles = [
            def.faces.side,
            def.faces.side,
            def.faces.top,
            def.faces.bottom,
            def.faces.front ?? def.faces.side,
            def.faces.side,
          ];
          const uvAttr = this.heldBlockMesh.geometry.attributes.uv as THREE.BufferAttribute;
          for (let f = 0; f < 6; f++) {
            const uvRect = getTileUVRect(faceTiles[f]);
            const i = f * 4;
            uvAttr.setXY(i, uvRect.u0, uvRect.v1);
            uvAttr.setXY(i + 1, uvRect.u1, uvRect.v1);
            uvAttr.setXY(i + 2, uvRect.u0, uvRect.v0);
            uvAttr.setXY(i + 3, uvRect.u1, uvRect.v0);
          }
          uvAttr.needsUpdate = true;
        } else {
          this.handMesh.visible = false;
          this.heldBlockMesh.visible = false;
          this.heldToolMesh.visible = true;
          const mat = this.heldToolMesh.material as THREE.MeshStandardMaterial;
          mat.map = this.getHeldItemTexture(heldId);
          mat.needsUpdate = true;
        }
      }
    }

    const offId = this.offhandSlot?.id ?? null;
    if (offId !== this.lastOffhandId) {
      this.lastOffhandId = offId;
      this.avatar.updateOffhand(offId);
      if (offId === null) {
        this.offhandMesh.visible = false;
      } else {
        this.offhandMesh.visible = true;
        const mat = this.offhandMesh.material as THREE.MeshStandardMaterial;
        mat.map = this.getHeldItemTexture(offId);
        mat.needsUpdate = true;
        if (offId === BlockId.Shield) {
          this.offhandMesh.scale.set(1.22, 1.38, 1.4);
          this.offhandMesh.position.set(-0.39, -0.26, -0.5);
        } else {
          this.offhandMesh.scale.set(0.95, 0.95, 1.0);
          this.offhandMesh.position.set(-0.37, -0.29, -0.52);
        }
      }
    }
  }

  private markLightAreaDirty(wx: number, wz: number): void {
    const cx = worldToChunk(wx);
    const cz = worldToChunk(wz);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ch = this.world.getChunkIfLoaded(cx + dx, cz + dz);
        if (ch) ch.dirty = true;
      }
    }
  }

  private wearSelectedSlotDurability(amount = 1): void {
    if (this.mode !== 'survival') return;
    const slot = this.inventory[this.selectedSlot];
    if (!slot) return;
    const { nextStack, broke } = consumeItemDurability(slot, amount);
    if (nextStack !== slot) {
      const brokenName = tItemName(slot.id);
      this.inventory[this.selectedSlot] = nextStack;
      if (broke) {
        this.sound.playHurt();
        this.showToast(`Сломано: ${brokenName}!`);
        this.updateHeldViewmodel();
      }
      this.emitHud(true);
    }
  }

  private tryAttackMob(): void {
    const heldStack = this.inventory[this.selectedSlot];
    const heldId = heldStack?.id ?? null;
    const isSword = isSwordItem(heldId);
    const chargeMult = 0.45 + 0.55 * Math.max(0, 1 - this.attackCooldown / 0.55);
    this.attackCooldown = 0.55;

    this.camera.getWorldDirection(_camDir);
    _eyeOriginScratch.set(this.player.x, this.player.y + PLAYER_EYE_HEIGHT, this.player.z);

    // Check Ender Dragon & End Crystal melee strikes in The End
    if (this.dimension === 'end') {
      const crystalId = this.endBoss.raycastCrystal(this.endDragon, _eyeOriginScratch, _camDir, 6.0);
      if (crystalId !== null) {
        this.hitMarkerTimer = 0.24;
        this.hitMarkerCrit = true;
        this.handleEndCrystalDestroyed(crystalId);
        return;
      }
      if (this.endBoss.raycastDragon(this.endDragon, _eyeOriginScratch, _camDir, 7.5)) {
        const sharpnessBonus = getSharpnessBonusDamage(heldStack);
        const { damage: rawDmg } = computeAttackDamage(heldId, false, sharpnessBonus);
        const dmg = Math.max(2, Math.round(rawDmg * chargeMult));
        damageEnderDragon(this.endDragon, dmg);
        this.wearSelectedSlotDurability(1);
        this.sound.playHurt();
        this.hitstopTimer = 0.05;
        this.hitMarkerTimer = 0.24;
        this.hitMarkerCrit = false;
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.24);
        this.spawnParticles(this.endDragon.x, this.endDragon.y, this.endDragon.z, '#e879f9', 16);
        this.emitHud(true);
        return;
      }
    }

    const hitMob = this.mobs.hitTestRay(
      this.player.x,
      this.player.y + PLAYER_EYE_HEIGHT,
      this.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      4.2,
    );
    if (!hitMob) return;

    const aerial = evaluateAerialCrit(
      this.player.vy,
      this.player.onGround,
      this.player.inWater,
      false,
    );
    const isFallingCrit = aerial.isCrit && chargeMult > 0.85;
    const sharpnessBonus = getSharpnessBonusDamage(heldStack);
    const { damage: rawDmg, critical } = computeAttackDamage(heldId, isFallingCrit, sharpnessBonus);
    const baseChargeDmg = Math.max(1, Math.round(rawDmg * chargeMult));
    const comboHit = registerCombatHit(this.neoCombat, baseChargeDmg, critical, hitMob.hp <= baseChargeDmg);
    const dmg = comboHit.finalDamage;
    const killed = this.mobs.damageMob(hitMob, dmg, this.player.x, this.player.z);
    this.wearSelectedSlotDurability(1);
    this.sound.playHurt();
    this.hitstopTimer = Math.max(critical ? 0.055 : 0.04, comboHit.hitstop);
    this.hitMarkerTimer = critical ? 0.30 : 0.22;
    this.hitMarkerCrit = critical;
    this.lastHitMobId = killed ? null : hitMob.id;
    this.lastHitMobTimer = killed ? 0 : 2.6;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + (critical ? 0.24 : 0.16));
    this.spawnParticles(hitMob.x, hitMob.y + 0.9, hitMob.z, critical ? '#ffe066' : '#e04a4a', killed ? 18 : critical ? 12 : 7);
    if (critical) {
      this.showToast(`Критический удар! (-${dmg}${comboHit.streak >= 2 ? ` · ${comboHit.streak}×` : ''})`);
    }
    this.emitHud(true);

    if (killed) {
      this.handleMobKilled(hitMob);
    }

    // Fully charged Sword Sweep Cleave hits nearby secondary enemies!
    if (isSword && chargeMult > 0.85) {
      const cleaveDmg = Math.max(2, Math.round(dmg * 0.6));
      let cleaved = 0;
      for (const other of [...this.mobs.mobs]) {
        if (other.id === hitMob.id || other.dead || other.dyingTimer > 0) continue;
        if (!other.hostile) continue;
        const d = Math.hypot(other.x - hitMob.x, other.y - hitMob.y, other.z - hitMob.z);
        if (d <= 2.4) {
          const okill = this.mobs.damageMob(other, cleaveDmg, this.player.x, this.player.z);
          this.spawnParticles(other.x, other.y + 0.9, other.z, '#bae6fd', okill ? 14 : 6);
          if (okill) this.handleMobKilled(other);
          cleaved++;
        }
      }
      if (cleaved > 0) {
        this.spawnParticles(hitMob.x, hitMob.y + 1.0, hitMob.z, '#e0f2fe', 10);
      }
    }
  }

  private unlockAdvancement(id: AdvancementId): void {
    const def = tryUnlockAdvancement(this.unlockedAdvancements, id);
    if (!def) return;
    this.advancementBanner = def;
    this.advancementBannerTimer = 3.8;
    this.addXp(def.xpReward);
    this.sound.playAdvancement();
    this.emitHud(true);
  }

  private dropActiveItem(): void {
    const slot = this.inventory[this.selectedSlot];
    if (!slot || slot.count <= 0) return;
    const itemId = slot.id;
    if (this.mode === 'survival') {
      consumeSlotItem(this.inventory, this.selectedSlot, 1);
      this.updateHeldViewmodel();
    }
    this.camera.getWorldDirection(_camDir);
    const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const vel = computeDropThrowVelocity(_camDir.x, _camDir.y, _camDir.z);
    this.spawnDrop(
      itemId,
      1,
      this.player.x + _camDir.x * 0.75,
      eyeY - 0.2,
      this.player.z + _camDir.z * 0.75,
      vel.vx,
      vel.vy,
      vel.vz,
      0.55,
    );
    this.swingTimer = 0.2;
    this.sound.playItemDrop();
    this.emitHud(true);
  }

  private handleMobKilled(mob: { kind: string; hostile?: boolean; x: number; y: number; z: number }): void {
    this.mobsDefeated++;
    this.addXp(mob.kind === 'wither_boss' ? 3.5 : mob.kind === 'blaze' ? 0.65 : 0.28);
    if (mob.hostile || mob.kind === 'zombie' || mob.kind === 'skeleton' || mob.kind === 'creeper' || mob.kind === 'blaze') {
      this.unlockAdvancement('monster_hunter');
    }
    if (mob.kind === 'wither_boss') {
      this.unlockAdvancement('nether_slayer');
      this.showToast('Хранитель Незера повержен! Выпала Звезда Незера!');
    } else if (mob.kind === 'warden') {
      this.unlockAdvancement('deep_dark');
      this.showToast('Хранитель (Warden) повержен! Выпали Осколки эха!');
    } else if (mob.kind === 'guardian') {
      this.unlockAdvancement('aquatic_explorer');
      this.showToast('Древний Страж повержен! Получены Сердце моря и Трезубец!');
    }

    // Pillager Raid wave & victory progression
    if (this.raid.active && (mob.kind === 'pillager' || mob.kind === 'evoker' || mob.kind === 'ravager')) {
      const adv = advanceRaidOnMobKilled(this.raid);
      if (adv.nextWaveMobs.length > 0) {
        this.sound.playRaidHorn();
        this.spawnRaidWave(this.raid.wave);
        this.pushSystemChat(`⚔ Рейд: началась Волна ${this.raid.wave} / ${this.raid.maxWaves}!`);
        this.showToast(`⚔ Волна ${this.raid.wave} / ${this.raid.maxWaves}!`);
      } else if (adv.raidVictory) {
        this.statusEffects = upsertStatusEffect(this.statusEffects, 'hero_of_village', 300);
        this.unlockAdvancement('hero_of_the_village');
        this.sound.playAdvancement();
        this.pushSystemChat('🏆 Победа в рейде! Вы получили эффект «Герой деревни» (скидка 35% у торговца)!');
        this.showToast('🏆 Победа в рейде! Герой деревни (-35% цены)');
      }
    }

    const loot = isMobLootKind(mob.kind)
      ? rollMobLoot(mob.kind)
      : [{ id: BlockId.Coal, count: 1 }];

    loot.forEach((entry, idx) => {
      const spreadAngle = (idx / Math.max(1, loot.length)) * Math.PI * 2 + Math.random() * 0.9;
      const spreadSpeed = loot.length > 1 ? 1.55 + Math.random() * 0.65 : 0.9;
      this.spawnDrop(
        entry.id,
        entry.count,
        mob.x,
        mob.y + 0.65,
        mob.z,
        Math.cos(spreadAngle) * spreadSpeed,
        3.5 + Math.random() * 0.7,
        Math.sin(spreadAngle) * spreadSpeed,
        0.24,
      );
      const def = getItemDef(entry.id);
      this.spawnParticles(mob.x, mob.y + 0.7, mob.z, def.particleColor, 5);
    });

    this.emitHud(true);
  }

  private handleRightClickAction(): void {
    const heldStack = this.inventory[this.selectedSlot];
    const heldId = heldStack?.id ?? null;

    // 0. Dismount active vehicle or mount nearby Boat / Minecart
    if (this.ridingHorseId !== null) {
      this.dismountHorse();
      return;
    }
    if (this.ridingMinecartId !== null) {
      this.dismountMinecart();
      return;
    }
    if (this.ridingBoatId !== null) {
      this.dismountBoat();
      return;
    }
    const mountedVehicle = this.vehicleSystem.tryMountNearby(this.player);
    if (mountedVehicle === 'minecart') {
      this.sound.playMinecartClick();
      this.showToast('Вы сели в вагонетку · W/S — ехать, C или Shift — выйти');
      this.emitHud(true);
      return;
    }
    if (mountedVehicle === 'boat') {
      this.showToast('Вы сели в лодку · WASD — грести, Shift/Пробел — выйти');
      this.emitHud(true);
      return;
    }

    // 1. Interact with mobs: Mount Horse, Trade with Villager, Tame Wolf with Bone, heal Wolf, or Breed farm animals
    {
      this.camera.getWorldDirection(_camDir);
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      const hitMob = this.mobs.hitTestRay(
        this.player.x,
        eyeY,
        this.player.z,
        _camDir.x,
        _camDir.y,
        _camDir.z,
        4.4,
      );
      if (hitMob) {
        if (hitMob.kind === 'horse') {
          if (!hitMob.tamed) {
            hitMob.tamed = true;
            if (heldId === BlockId.Saddle && this.mode === 'survival') {
              consumeSlotItem(this.inventory, this.selectedSlot, 1);
              this.updateHeldViewmodel();
            }
          }
          if (hitMob.saddleMesh) hitMob.saddleMesh.visible = true;
          this.horseSystem.mount(hitMob, this.player);
          this.sound.playHorseNeigh();
          this.spawnParticles(hitMob.x, hitMob.y + 1.3, hitMob.z, '#facc15', 10);
          this.unlockAdvancement('saddle_up');
          this.showToast('Вы оседлали лошадь! WASD — скакать · Зажмите Пробел — прыжок · C — слезть');
          this.emitHud(true);
          return;
        }
        if (hitMob.kind === 'villager') {
          this.openTrade();
          return;
        }
        if (hitMob.kind === 'piglin' && heldId === BlockId.GoldIngot) {
          if (this.mode === 'survival') {
            consumeSlotItem(this.inventory, this.selectedSlot, 1);
            this.updateHeldViewmodel();
          }
          const reward = rollPiglinBarter();
          this.spawnDrop(reward.id, reward.count, hitMob.x, hitMob.y + 1.1, hitMob.z);
          this.sound.playPickup();
          this.swingTimer = 0.22;
          this.spawnParticles(hitMob.x, hitMob.y + 1.2, hitMob.z, '#facc15', 14);
          this.showToast(`Пиглин обменял золото на ${reward.count}× ${tItemName(reward.id)}!`);
          this.emitHud(true);
          return;
        }
        if (heldId !== null) {
          const mobAction = this.mobs.tryInteractWithMob(hitMob, heldId);
          if (mobAction) {
            if (mobAction.consumed && this.mode === 'survival') {
              consumeSlotItem(this.inventory, this.selectedSlot, 1);
              this.updateHeldViewmodel();
            }
            this.swingTimer = 0.22;
            this.sound.playPickup();
            this.spawnParticles(hitMob.x, hitMob.y + 1.0, hitMob.z, '#ff66a3', 12);
            if (mobAction.outcome === 'tamed') {
              this.addXp(0.45);
              this.showToast('Волк приручён! Верный спутник будет следовать за вами и защищать.');
            } else if (mobAction.outcome === 'healed') {
              this.showToast('Приручённый волк исцелён!');
            } else {
              this.addXp(0.25);
              this.showToast('Родился детёныш!');
            }
            this.emitHud(true);
            return;
          }
        }
      }
    }

    // 1a. Place Minecart directly onto Rail or Powered Rail
    if (heldId === BlockId.Minecart && this.currentTarget && isRailBlock(this.currentTarget.blockId)) {
      const rx = this.currentTarget.x + 0.5;
      const ry = this.currentTarget.y + 0.08;
      const rz = this.currentTarget.z + 0.5;
      this.spawnMinecart(rx, ry, rz, this.player.yaw);
      if (this.mode === 'survival') {
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.updateHeldViewmodel();
      }
      this.sound.playMinecartClick();
      this.swingTimer = 0.22;
      this.unlockAdvancement('iron_rails');
      this.showToast('Вагонетка установлена на рельсы! ПКМ по вагонетке — сесть.');
      this.emitHud(true);
      return;
    }

    // 1b. Flint & Steel: Ignite TNT or Nether Portal on Obsidian!
    if (heldId === BlockId.FlintAndSteel && this.currentTarget) {
      const tx = this.currentTarget.x;
      const ty = this.currentTarget.y;
      const tz = this.currentTarget.z;
      if (this.currentTarget.blockId === BlockId.TNT) {
        this.igniteTnt(tx, ty, tz);
        this.wearSelectedSlotDurability(1);
        return;
      }
      if (this.currentTarget.blockId === BlockId.Obsidian) {
        const res = igniteNetherPortalAt(this.world, tx, ty, tz);
        if (res.ignited) {
          this.markLightAreaDirty(tx, tz);
          this.wearSelectedSlotDurability(1);
          this.sound.playAdvancement();
          this.spawnParticles(res.center.x, res.center.y, res.center.z, '#c084fc', 24);
          this.swingTimer = 0.24;
          this.showToast(
            res.frameBuilt
              ? 'Портал в Незер построен и зажжён! Войдите внутрь для перехода!'
              : 'Портал в Незер активирован! Войдите внутрь!',
          );
          this.emitHud(true);
          return;
        }
      }
      this.sound.playBlockPlace('stone');
      this.spawnParticles(tx + 0.5, ty + 1.0, tz + 0.5, '#fb923c', 6);
      this.showToast('Используйте огниво на обсидиане для портала в Незер или на динамите!');
      this.emitHud(true);
      return;
    }

    // 1c. Ender Pearl: Throw teleportation orb!
    if (heldId === BlockId.EnderPearl) {
      this.throwEnderPearl();
      return;
    }

    // 1c-aqua. Trident throw (Loyalty return + Channeling lightning strike in rain!)
    if (heldId === BlockId.Trident) {
      this.camera.getWorldDirection(_camDir);
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      const throwSpec = computeTridentThrow(_camDir.x, _camDir.y, _camDir.z, this.player.headInWater);
      this.spawnArrow(
        this.player.x + _camDir.x * 0.7,
        eyeY,
        this.player.z + _camDir.z * 0.7,
        throwSpec.vx,
        throwSpec.vy,
        throwSpec.vz,
        'player',
        'arrow',
        throwSpec.damage,
      );
      this.sound.playTridentThrow();
      this.swingTimer = 0.24;
      this.wearSelectedSlotDurability(1);
      // Channeling lightning strike during rain on targeted block or mob!
      if (shouldTriggerChannelingLightning(this.sky.weather, this.dimension)) {
        const hitMob = this.mobs.hitTestRay(this.player.x, eyeY, this.player.z, _camDir.x, _camDir.y, _camDir.z, 26);
        if (hitMob) {
          this.sound.playLightningThunder();
          this.spawnParticles(hitMob.x, hitMob.y + 1.4, hitMob.z, '#7dd3fc', 26);
          const killed = this.mobs.damageMob(hitMob, 10, this.player.x, this.player.z);
          if (killed) this.handleMobKilled(hitMob);
          this.showToast('⚡ Громовержец! Молния поразила цель!');
        }
      }
      this.unlockAdvancement('aquatic_explorer');
      this.emitHud(true);
      return;
    }

    // 1c-xbow. Crossbow rapid high-velocity bolt
    if (heldId === BlockId.Crossbow) {
      const hasArrow = this.mode === 'creative' || countItemInInventory(this.inventory, BlockId.Arrow) > 0;
      if (!hasArrow) {
        this.showToast('Нужны стрелы для арбалета!');
        this.emitHud(true);
        return;
      }
      if (this.mode === 'survival') {
        removeItemsFromInventory(this.inventory, BlockId.Arrow, 1);
      }
      this.camera.getWorldDirection(_camDir);
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      this.spawnArrow(
        this.player.x + _camDir.x * 0.7,
        eyeY,
        this.player.z + _camDir.z * 0.7,
        _camDir.x * 34,
        _camDir.y * 34 + 0.6,
        _camDir.z * 34,
        'player',
        'arrow',
        9,
      );
      this.sound.playBowShoot();
      this.swingTimer = 0.18;
      this.wearSelectedSlotDurability(1);
      this.emitHud(true);
      return;
    }

    // 1c-raid. Ominous Banner starts Pillager Raid!
    if (heldId === BlockId.OminousBanner) {
      if (this.mode === 'survival') {
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.updateHeldViewmodel();
      }
      this.startPillagerRaid();
      return;
    }

    // 1c2. Eye of Ender: Slot into End Portal Frame (activates End Portal when 12th eye is placed!) or throw to guide toward Stronghold!
    if (heldId === BlockId.EyeOfEnder) {
      if (this.currentTarget && this.currentTarget.blockId === BlockId.EndPortalFrame) {
        const res = placeEyeInPortalFrame(
          this.world,
          this.currentTarget.x,
          this.currentTarget.y,
          this.currentTarget.z,
        );
        if (res.slotted) {
          this.markLightAreaDirty(this.currentTarget.x, this.currentTarget.z);
          if (this.mode === 'survival') {
            consumeSlotItem(this.inventory, this.selectedSlot, 1);
            this.updateHeldViewmodel();
          }
          this.swingTimer = 0.24;
          if (res.portalActivated) {
            this.sound.playEndPortalActivate();
            this.spawnParticles(
              this.currentTarget.x + 0.5,
              this.currentTarget.y + 1.0,
              this.currentTarget.z + 0.5,
              '#34d399',
              28,
            );
            this.showToast('Портал в Край активирован! Прыгайте внутрь, чтобы отправиться в Край!');
          } else {
            this.sound.playAdvancement();
            this.spawnParticles(
              this.currentTarget.x + 0.5,
              this.currentTarget.y + 1.0,
              this.currentTarget.z + 0.5,
              '#34d399',
              12,
            );
            this.showToast('Око Края вставлено в рамку портала!');
          }
          this.emitHud(true);
          return;
        }
      }
      // Throw floating Eye of Ender guiding toward the Overworld Stronghold (or End Island center)
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      const destX = this.dimension === 'overworld' ? STRONGHOLD_PORTAL_X : 0;
      const destZ = this.dimension === 'overworld' ? STRONGHOLD_PORTAL_Z : 0;
      this.endBoss.spawnThrownEye(this.player.x, eyeY + 0.3, this.player.z, destX, destZ);
      if (this.mode === 'survival') {
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.updateHeldViewmodel();
      }
      this.swingTimer = 0.22;
      this.sound.playSwing();
      this.showToast(
        this.dimension === 'overworld'
          ? `Око Края указывает путь к Крепости (${STRONGHOLD_PORTAL_X}, ${STRONGHOLD_PORTAL_Z})!`
          : 'Око Края летит к центральному фонтану Дракона!',
      );
      this.emitHud(true);
      return;
    }

    // 1c3. Firework Rocket: Elytra aerodynamic boost in mid-air OR celebratory colorful sky starburst!
    if (heldId === BlockId.FireworkRocket) {
      this.camera.getWorldDirection(_camDir);
      const colors = computeFireworkBurstColors(Math.floor(performance.now()));
      const canElytraBoost = !this.player.onGround && (this.player.gliding || isWearingElytra(this.armor));
      if (canElytraBoost) {
        this.player.gliding = true;
        this.player.flying = false;
        const boosted = applyFireworkBoost(this.player, this.player.yaw, this.player.pitch);
        this.player.vx = boosted.vx;
        this.player.vy = boosted.vy;
        this.player.vz = boosted.vz;
        this.endBoss.spawnFireworkRocket(
          this.player.x - _camDir.x * 0.8,
          this.player.y + 0.9,
          this.player.z - _camDir.z * 0.8,
          _camDir.x * 8,
          _camDir.y * 8 + 2,
          _camDir.z * 8,
          0.55,
          colors,
        );
        this.unlockAdvancement('sky_is_the_limit');
        this.sound.playFireworkLaunch();
        this.spawnParticles(this.player.x, this.player.y + 0.8, this.player.z, colors[0], 14);
        this.showToast('Ускорение фейерверком! Полёт на элитрах!');
      } else {
        const lx = this.currentTarget ? this.currentTarget.x + 0.5 : this.player.x + _camDir.x * 1.4;
        const ly = this.currentTarget ? this.currentTarget.y + 1.05 : this.player.y + 1.2;
        const lz = this.currentTarget ? this.currentTarget.z + 0.5 : this.player.z + _camDir.z * 1.4;
        this.endBoss.spawnFireworkRocket(
          lx,
          ly,
          lz,
          (Math.random() - 0.5) * 1.8,
          15.5,
          (Math.random() - 0.5) * 1.8,
          0.95,
          colors,
        );
        this.sound.playFireworkLaunch();
        this.spawnParticles(lx, ly, lz, '#fef08a', 8);
      }
      if (this.mode === 'survival') {
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.updateHeldViewmodel();
      }
      this.swingTimer = 0.2;
      this.emitHud(true);
      return;
    }

    // 1d. Oak Boat: Place on water or ground & board!
    if (heldId === BlockId.Boat) {
      this.camera.getWorldDirection(_camDir);
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      const hit = raycastVoxel(
        this.player.x,
        eyeY,
        this.player.z,
        _camDir.x,
        _camDir.y,
        _camDir.z,
        6.0,
        (bx, by, bz) => this.world.getBlock(bx, by, bz),
        true,
      );
      if (hit) {
        const bx = hit.x + 0.5;
        const by = hit.y + (hit.blockId === BlockId.Water ? 0.85 : 1.02);
        const bz = hit.z + 0.5;
        this.spawnBoat(bx, by, bz, this.player.yaw);
        if (this.mode === 'survival') {
          consumeSlotItem(this.inventory, this.selectedSlot, 1);
          this.updateHeldViewmodel();
        }
        this.sound.playWaterSplash(false);
        this.swingTimer = 0.22;
        this.showToast('Дубовая лодка спущена! ПКМ — сесть.');
        this.emitHud(true);
        return;
      }
    }

    // 1e. Golden Apple: Always edible (even at full hunger) with Regeneration + Fire Resistance!
    if (heldId === BlockId.GoldenApple) {
      this.hunger = this.maxHunger;
      this.hp = Math.min(this.maxHp, this.hp + 8);
      this.statusEffects = upsertStatusEffect(this.statusEffects, 'regeneration', 25);
      this.statusEffects = upsertStatusEffect(this.statusEffects, 'fire_resistance', 60);
      if (this.mode === 'survival') {
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.updateHeldViewmodel();
      }
      this.sound.playEat();
      this.swingTimer = 0.24;
      this.spawnParticles(this.player.x, this.player.y + 1.3, this.player.z, '#facc15', 14);
      this.showToast('Съедено Золотое яблоко! (+8 HP, Регенерация и Огнестойкость)');
      this.emitHud(true);
      return;
    }

    // 2. Interact with functional blocks (Door, Lever, Chest, Enchanting Table, Crafting Table, Furnace, Bed, TNT)
    if (this.currentTarget && !this.player.sneaking) {
      const targetId = this.currentTarget.blockId;
      const tx = this.currentTarget.x;
      const ty = this.currentTarget.y;
      const tz = this.currentTarget.z;

      const toggledDoor = toggleDoorBlock(targetId);
      if (toggledDoor !== null) {
        this.world.setBlock(tx, ty, tz, toggledDoor);
        this.sound.playDoorToggle(toggledDoor === BlockId.DoorOpen);
        this.swingTimer = 0.2;
        this.emitHud(true);
        return;
      }

      if (targetId === BlockId.LeverOff || targetId === BlockId.LeverOn) {
        const nextLever = targetId === BlockId.LeverOff ? BlockId.LeverOn : BlockId.LeverOff;
        const powered = nextLever === BlockId.LeverOn;
        this.world.setBlock(tx, ty, tz, nextLever);
        const rsRes = this.redstone.evaluateRegion(this.world, [{ x: tx, y: ty, z: tz }]);
        this.applyRedstoneResult(rsRes);
        this.sound.playRedstoneClick(powered);
        this.spawnParticles(tx + 0.5, ty + 0.5, tz + 0.5, powered ? '#ef4444' : '#94a3b8', 8);
        this.swingTimer = 0.2;
        this.showToast(
          rsRes.pistonEvents.length > 0
            ? `Рычаг ${powered ? 'ВКЛ' : 'ВЫКЛ'} · Поршень ${powered ? 'выдвинут' : 'задвинут'}`
            : `Рычаг ${powered ? 'ВКЛ' : 'ВЫКЛ'}`,
        );
        this.emitHud(true);
        return;
      }

      if (targetId === BlockId.StoneButton || targetId === BlockId.StoneButtonPressed) {
        const rsRes = this.redstone.pressButton(this.world, tx, ty, tz, 1.2);
        this.applyRedstoneResult(rsRes);
        this.sound.playRedstoneClick(true);
        this.spawnParticles(tx + 0.5, ty + 0.2, tz + 0.5, '#ef4444', 6);
        this.swingTimer = 0.18;
        this.emitHud(true);
        return;
      }

      if (targetId === BlockId.Chest) {
        this.openChest(tx, ty, tz);
        return;
      }

      if (targetId === BlockId.EnchantingTable) {
        this.openEnchantingTable(tx, ty, tz);
        return;
      }

      if (targetId === BlockId.CraftingTable) {
        this.unlockAdvancement('benchmarking');
        this.openInventory(true);
        return;
      }
      if (targetId === BlockId.Furnace) {
        this.openFurnace();
        return;
      }
      if (targetId === BlockId.Bed) {
        this.customSpawn = {
          x: tx + 0.5,
          y: ty + 1.05,
          z: tz + 0.5,
        };
        if (this.sky.isNight() || this.sky.getTimeLabel() === 'Sunset') {
          this.sky.timeOfDay = 0.08;
          this.sky.dayCount++;
          this.sky.setWeather('clear');
          this.hp = Math.min(this.maxHp, this.hp + 6);
          for (let i = this.mobs.mobs.length - 1; i >= 0; i--) {
            if (this.mobs.mobs[i].hostile) {
              this.mobs.damageMob(this.mobs.mobs[i], 999, this.player.x, this.player.z);
            }
          }
          this.sound.playPickup();
          this.unlockAdvancement('sweet_dreams');
          this.showToast('Вы проспали до утра · Точка возрождения установлена!');
        } else {
          this.sound.playPickup();
          this.showToast('Точка возрождения установлена! Спать можно на закате или ночью.');
        }
        this.emitHud(true);
        return;
      }
      if (targetId === BlockId.Anvil) {
        this.openAnvil();
        return;
      }
      if (targetId === BlockId.Beacon) {
        this.openBeacon(tx, ty, tz);
        return;
      }
      if (targetId === BlockId.Campfire) {
        const cookedId = getCampfireCookResult(heldId);
        if (cookedId !== null) {
          if (this.mode === 'survival') {
            consumeSlotItem(this.inventory, this.selectedSlot, 1);
            this.updateHeldViewmodel();
          }
          this.campfireJukebox.enqueueCook(tx, ty, tz, cookedId, 3.0);
          this.sound.playCampfireSizzle();
          this.swingTimer = 0.2;
          this.spawnParticles(tx + 0.5, ty + 0.55, tz + 0.5, '#fb923c', 10);
          this.showToast(`Жарка на костре: ${tItemName(cookedId)} (3с)...`);
        } else {
          this.showToast('Возьмите сырое мясо или рыбу, чтобы пожарить на костре!');
        }
        this.emitHud(true);
        return;
      }
      if (targetId === BlockId.Jukebox) {
        if (this.campfireJukebox.isJukeboxAt(tx, ty, tz)) {
          const info = getMusicDiscInfo(this.campfireJukebox.activeJukebox!.discId);
          this.stopActiveJukebox(true);
          this.sound.playPickup();
          this.showToast(`Извлечена пластинка: ${info ? info.title : 'Пластинка'}`);
          this.emitHud(true);
          return;
        }
        if (isMusicDisc(heldId)) {
          if (this.campfireJukebox.activeJukebox) {
            this.stopActiveJukebox(true);
          }
          if (this.mode === 'survival') {
            consumeSlotItem(this.inventory, this.selectedSlot, 1);
            this.updateHeldViewmodel();
          }
          this.campfireJukebox.startJukebox(tx, ty, tz, heldId);
          this.sound.startJukeboxTrack(heldId);
          const info = getMusicDiscInfo(heldId);
          this.swingTimer = 0.22;
          this.unlockAdvancement('music_lover');
          this.spawnParticles(tx + 0.5, ty + 1.15, tz + 0.5, info?.accent ?? '#4ade80', 12);
          this.showToast(`Сейчас играет: ♪ ${info?.title ?? 'Пластинка'}`);
          this.emitHud(true);
          return;
        }
        this.showToast('Возьмите пластинку (Cat, Stal или Pigstep), чтобы включить проигрыватель!');
        this.emitHud(true);
        return;
      }
      if (targetId === BlockId.SmithingTable) {
        this.openSmithing();
        return;
      }
      if (targetId === BlockId.RedstoneRepeater) {
        const nextDelay = this.redstone.cycleRepeaterDelay(tx, ty, tz);
        const rsRes = this.redstone.evaluateRegion(this.world, [{ x: tx, y: ty, z: tz }]);
        this.applyRedstoneResult(rsRes);
        this.sound.playRedstoneClick(true);
        this.showToast(`Повторитель: задержка ${nextDelay} тик.`);
        this.emitHud(true);
        return;
      }
      if (targetId === BlockId.NoteBlock) {
        const pitch = this.redstone.cycleNoteBlockPitch(tx, ty, tz);
        this.sound.playNoteBlock(pitch, 'harp');
        this.spawnParticles(tx + 0.5, ty + 1.1, tz + 0.5, '#f472b6', 8);
        this.showToast(`Нотный блок: тон ${pitch}`);
        this.emitHud(true);
        return;
      }
      if (targetId === BlockId.Conduit) {
        const power = computeConduitPower(this.boundGetBlock, tx, ty, tz);
        if (power.active) {
          this.conduitActive = true;
          this.statusEffects = upsertStatusEffect(this.statusEffects, 'conduit_power', 45);
          this.sound.playBeaconActivate();
          this.unlockAdvancement('aquatic_explorer');
          this.showToast(`Морской проводник активен! (Рамка: ${power.frameBlocks} блоков, радиус ${power.range}м)`);
        } else {
          this.showToast(`Окружите проводник водой и призмарином (${power.frameBlocks}/8)`);
        }
        this.emitHud(true);
        return;
      }
      if (targetId === BlockId.TNT) {
        this.igniteTnt(tx, ty, tz);
        return;
      }
    }

    // 3. Drink Potions (Healing, Swiftness, Regeneration, Fire Resistance)
    if (heldId !== null) {
      const heldDef = getItemDef(heldId);
      if (heldDef.potionEffect) {
        if (heldDef.potionEffect === 'healing') {
          this.hp = Math.min(this.maxHp, this.hp + 8);
          this.showToast('Выпито Зелье исцеления (+8 HP)');
        } else if (heldDef.potionEffect === 'swiftness') {
          this.statusEffects = upsertStatusEffect(this.statusEffects, 'swiftness', 45);
          this.showToast('Эффект Скорости на 45с!');
        } else if (heldDef.potionEffect === 'regeneration') {
          this.statusEffects = upsertStatusEffect(this.statusEffects, 'regeneration', 25);
          this.showToast('Эффект Регенерации на 25с!');
        } else if (heldDef.potionEffect === 'fire_resistance') {
          this.statusEffects = upsertStatusEffect(this.statusEffects, 'fire_resistance', 60);
          this.showToast('Эффект Огнестойкости на 60с!');
        }
        if (this.mode === 'survival') {
          consumeSlotItem(this.inventory, this.selectedSlot, 1);
          this.updateHeldViewmodel();
        }
        this.sound.playEat();
        this.swingTimer = 0.24;
        this.spawnParticles(this.player.x, this.player.y + 1.3, this.player.z, heldDef.particleColor, 10);
        this.emitHud(true);
        return;
      }
    }

    // 4. Cast Fishing Rod into Water
    if (heldId === BlockId.FishingRod) {
      this.camera.getWorldDirection(_camDir);
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      const liquidHit = raycastVoxel(
        this.player.x,
        eyeY,
        this.player.z,
        _camDir.x,
        _camDir.y,
        _camDir.z,
        6.5,
        (bx, by, bz) => this.world.getBlock(bx, by, bz),
        true,
      );
      if (liquidHit && liquidHit.blockId === BlockId.Water) {
        const caught = rollFishingCatch();
        const added = addItemToInventory(this.inventory, caught.id, caught.count);
        if (added < caught.count) {
          this.spawnDrop(caught.id, caught.count - added, this.player.x, this.player.y + 1.1, this.player.z);
        }
        this.wearSelectedSlotDurability(1);
        this.addXp(0.3);
        this.sound.playWaterSplash(true);
        this.spawnParticles(liquidHit.x + 0.5, liquidHit.y + 0.95, liquidHit.z + 0.5, '#60a5fa', 12);
        this.swingTimer = 0.24;
        this.showToast(`Улов: ${tItemName(caught.id)}!`);
        this.emitHud(true);
      } else {
        this.showToast('Наведитесь на воду, чтобы забросить удочку');
        this.emitHud(true);
      }
      return;
    }

    // 5. Buckets: Scoop Water/Lava or Place Liquid with Obsidian/Cobblestone chemistry
    if (heldId === BlockId.BucketEmpty) {
      this.camera.getWorldDirection(_camDir);
      const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
      const liquidHit = raycastVoxel(
        this.player.x,
        eyeY,
        this.player.z,
        _camDir.x,
        _camDir.y,
        _camDir.z,
        5.5,
        (bx, by, bz) => this.world.getBlock(bx, by, bz),
        true,
      );
      if (liquidHit && (liquidHit.blockId === BlockId.Water || liquidHit.blockId === BlockId.Lava)) {
        const scooped = liquidHit.blockId;
        this.world.setBlock(liquidHit.x, liquidHit.y, liquidHit.z, BlockId.Air);
        this.fluids.onBlockChanged(this.world, liquidHit.x, liquidHit.y, liquidHit.z);
        if (scooped === BlockId.Lava) {
          this.markLightAreaDirty(liquidHit.x, liquidHit.z);
        }
        const filledBucket = scooped === BlockId.Lava ? BlockId.LavaBucket : BlockId.WaterBucket;
        if (this.mode === 'survival') {
          if (heldStack && heldStack.count > 1) {
            consumeSlotItem(this.inventory, this.selectedSlot, 1);
            addItemToInventory(this.inventory, filledBucket, 1);
          } else {
            this.inventory[this.selectedSlot] = { id: filledBucket, count: 1 };
          }
          this.updateHeldViewmodel();
        }
        this.sound.playWaterSplash(true);
        this.swingTimer = 0.22;
        this.showToast(scooped === BlockId.Lava ? 'Набрано ведро лавы!' : 'Набрано ведро воды!');
        this.emitHud(true);
      }
      return;
    }

    if ((heldId === BlockId.WaterBucket || heldId === BlockId.LavaBucket) && this.currentTarget) {
      const px = this.currentTarget.x + this.currentTarget.nx;
      const py = this.currentTarget.y + this.currentTarget.ny;
      const pz = this.currentTarget.z + this.currentTarget.nz;
      if (py >= 1 && py < 63) {
        const liquidId = heldId === BlockId.LavaBucket ? BlockId.Lava : BlockId.Water;
        const dirs: readonly [number, number, number][] = [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ];
        let reacted: BlockId | null = null;
        for (const [dx, dy, dz] of dirs) {
          const nid = this.world.getBlock(px + dx, py + dy, pz + dz);
          const rxn = resolveLiquidReaction(liquidId, nid);
          if (rxn !== null) {
            this.world.setBlock(px + dx, py + dy, pz + dz, rxn);
            this.fluids.onBlockChanged(this.world, px + dx, py + dy, pz + dz);
            this.markLightAreaDirty(px + dx, pz + dz);
            reacted = rxn;
          }
        }
        if (reacted !== null) {
          this.spawnParticles(px + 0.5, py + 0.6, pz + 0.5, '#cbd5e1', 16);
          this.sound.playSteamHiss();
          this.unlockAdvancement('hydrodynamics');
          this.showToast(`Реакция жидкостей: получен ${tItemName(reacted)}!`);
        } else {
          this.fluids.placeSource(this.world, px, py, pz, liquidId);
          if (liquidId === BlockId.Lava) {
            this.markLightAreaDirty(px, pz);
          }
          this.sound.playWaterSplash(false);
        }
        if (this.mode === 'survival') {
          this.inventory[this.selectedSlot] = { id: BlockId.BucketEmpty, count: 1 };
          this.updateHeldViewmodel();
        }
        this.swingTimer = 0.22;
        this.emitHud(true);
      }
      return;
    }

    // 6. Till Grass/Dirt into Farmland with a Hoe
    if (heldId !== null && isHoeItem(heldId) && this.currentTarget) {
      const tx = this.currentTarget.x;
      const ty = this.currentTarget.y;
      const tz = this.currentTarget.z;
      const above = this.world.getBlock(tx, ty + 1, tz);
      if (canTillBlock(this.currentTarget.blockId, above)) {
        this.world.setBlock(tx, ty, tz, BlockId.Farmland);
        this.wearSelectedSlotDurability(1);
        this.sound.playBlockPlace('grass');
        this.spawnParticles(tx + 0.5, ty + 1.0, tz + 0.5, '#6b4528', 8);
        this.swingTimer = 0.22;
        this.emitHud(true);
        return;
      }
    }

    // 7. Plant Wheat Seeds on Farmland
    if (heldId === BlockId.WheatSeeds && this.currentTarget) {
      const tx = this.currentTarget.x;
      const ty = this.currentTarget.y;
      const tz = this.currentTarget.z;
      if (this.currentTarget.blockId === BlockId.Farmland && this.world.getBlock(tx, ty + 1, tz) === BlockId.Air) {
        this.world.setBlock(tx, ty + 1, tz, BlockId.WheatStage0);
        if (this.mode === 'survival') {
          consumeSlotItem(this.inventory, this.selectedSlot, 1);
          this.updateHeldViewmodel();
        }
        this.sound.playBlockPlace('grass');
        this.spawnParticles(tx + 0.5, ty + 1.15, tz + 0.5, '#86efac', 6);
        this.swingTimer = 0.2;
        this.emitHud(true);
        return;
      }
    }

    // Shoot Hunter Bow (uses Arrows in Survival, unlimited in Creative)
    if (heldId === BlockId.Bow) {
      this.shootArrow();
      return;
    }

    // Quick-equip held armor piece on right-click (preserving enchantments!)
    if (heldId !== null) {
      const armorStats = getArmorStats(heldId);
      if (armorStats) {
        const equipped = equipArmorPiece(this.armor, heldId);
        if (equipped) {
          const prevEnchants = this.armorEnchants[equipped.slot];
          this.armor = equipped.nextLoadout;
          this.avatar.updateArmor(this.armor);
          this.armorEnchants[equipped.slot] = heldStack?.enchants ? { ...heldStack.enchants } : undefined;
          if (this.mode === 'survival') {
            this.inventory[this.selectedSlot] = equipped.previousId
              ? {
                  id: equipped.previousId,
                  count: 1,
                  enchants: prevEnchants ? { ...prevEnchants } : undefined,
                }
              : null;
            this.updateHeldViewmodel();
          }
          this.swingTimer = 0.2;
          this.sound.playPickup();
          const toughSuffix = armorStats.toughness > 0 ? `, +${armorStats.toughness} прочн.` : '';
          this.showToast(`Надето: ${tItemName(heldId)} (+${armorStats.defense} защ.${toughSuffix})`);
          this.emitHud(true);
          return;
        }
      }
    }

    // Eat food in Survival mode if hungry
    if (heldId !== null && this.mode === 'survival') {
      const def = getItemDef(heldId);
      if (def.foodRestore && this.hunger < this.maxHunger) {
        this.hunger = Math.min(this.maxHunger, this.hunger + def.foodRestore);
        this.hp = Math.min(this.maxHp, this.hp + (def.foodRestore >= 6 ? 4 : 2));
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.sound.playEat();
        this.swingTimer = 0.24;
        this.updateHeldViewmodel();
        this.emitHud(true);
        return;
      }
    }

    // Place block on adjacent face
    if (!this.currentTarget || heldId === null) return;
    const def = getItemDef(heldId);
    if (!def.isBlock) return;

    const px = this.currentTarget.x + this.currentTarget.nx;
    const py = this.currentTarget.y + this.currentTarget.ny;
    const pz = this.currentTarget.z + this.currentTarget.nz;

    if (py < 1 || py >= 63) return;
    if (def.solid && blockIntersectsPlayer(px, py, pz, this.player.x, this.player.y, this.player.z)) {
      return;
    }

    if (this.world.setBlock(px, py, pz, heldId)) {
      if (!this.remoteBlockApplying) {
        this.multiplayer?.sendBlockDelta(this.dimension, px, py, pz, heldId);
      }
      if (isPistonBlock(heldId)) {
        this.camera.getWorldDirection(_camDir);
        this.redstone.registerPiston(px, py, pz, facingFromLook(_camDir.x, _camDir.y, _camDir.z));
      } else if (heldId === BlockId.RedstoneRepeater) {
        this.camera.getWorldDirection(_camDir);
        this.redstone.registerRepeater(px, py, pz, facingFromLook(_camDir.x, 0, _camDir.z));
      } else if (heldId === BlockId.RedstoneObserver) {
        this.camera.getWorldDirection(_camDir);
        this.redstone.registerObserver(px, py, pz, facingFromLook(_camDir.x, _camDir.y, _camDir.z));
        this.unlockAdvancement('redstone_master');
      } else if (heldId === BlockId.Hopper || heldId === BlockId.Dispenser || heldId === BlockId.NoteBlock) {
        this.unlockAdvancement('redstone_master');
      }
      if (getBlockEmission(heldId) > 0) {
        this.markLightAreaDirty(px, pz);
      }
      if (heldId === BlockId.Beacon) {
        this.syncBeaconAt(px, py, pz);
      } else {
        this.refreshBeaconsNear(px, py, pz);
      }
      this.fluids.onBlockChanged(this.world, px, py, pz);
      const rsPlaced = this.redstone.evaluateRegion(this.world, [{ x: px, y: py, z: pz }]);
      this.applyRedstoneResult(rsPlaced);
      const obsPlaced = this.redstone.notifyBlockChanged(this.world, px, py, pz);
      this.applyRedstoneResult(obsPlaced);
      this.triggerAcousticVibration(px + 0.5, py + 0.5, pz + 0.5, 'place');
      this.blocksPlaced++;
      if (this.blocksPlaced >= 10) {
        this.unlockAdvancement('master_builder');
      }
      this.swingTimer = 0.2;
      const placeListener = {
        x: this.player.x,
        y: this.player.y + PLAYER_EYE_HEIGHT,
        z: this.player.z,
        yaw: this.player.yaw,
      };
      this.sound.playSpatial(
        placeListener,
        { x: px + 0.5, y: py + 0.5, z: pz + 0.5 },
        16,
        () => {
          if (heldId === BlockId.AmethystBlock || heldId === BlockId.AmethystCluster) {
            this.sound.playAmethystChime();
          } else {
            this.sound.playBlockPlace(def.sound);
          }
        },
        this.boundGetBlock,
      );
      this.particleSystem.emitBlockPlace(px, py, pz, heldId);
      if (isGravityBlock(heldId)) {
        this.settleGravityAt(px, py, pz);
      }
      if (this.mode === 'survival') {
        consumeSlotItem(this.inventory, this.selectedSlot, 1);
        this.updateHeldViewmodel();
      }
      this.emitHud(true);
    }
  }

  private settleGravityAt(x: number, startY: number, z: number): void {
    const moved = settleGravityColumn(
      x,
      startY,
      z,
      (bx, by, bz) => this.world.getBlock(bx, by, bz),
      (bx, by, bz, id) => this.world.setBlock(bx, by, bz, id),
    );
    for (const m of moved) {
      const def = getItemDef(m.id);
      this.spawnParticles(x + 0.5, m.toY + 0.5, z + 0.5, def.particleColor, 5);
    }
    if (moved.length > 0) {
      const highestMovedFromY = moved.reduce((acc, m) => Math.max(acc, m.fromY), startY);
      this.breakUnsupportedAbove(x, highestMovedFromY + 1, z);
    }
  }

  private breakUnsupportedAbove(x: number, startY: number, z: number): void {
    const unsupported = collectUnsupportedColumnBlocks(x, startY, z, this.boundGetBlock);
    for (let i = 0; i < unsupported.length; i++) {
      const item = unsupported[i];
      const def = getItemDef(item.blockId);
      const wasLight = getBlockEmission(item.blockId) > 0;
      this.world.setBlock(item.x, item.y, item.z, BlockId.Air);
      if (!this.remoteBlockApplying) {
        this.multiplayer?.sendBlockDelta(this.dimension, item.x, item.y, item.z, BlockId.Air);
      }
      if (wasLight) {
        this.markLightAreaDirty(item.x, item.z);
      }
      this.particleSystem.emitBlockBreak(item.x, item.y, item.z, item.blockId);
      this.sound.playBlockBreak(def.sound);
      if (this.mode === 'survival') {
        if (isWheatCropBlock(item.blockId)) {
          const harvest = rollCropHarvest(item.blockId, 0);
          if (harvest.wheatCount > 0) {
            this.spawnDrop(BlockId.Wheat, harvest.wheatCount, item.x + 0.5, item.y + 0.45, item.z + 0.5);
          }
          if (harvest.seedCount > 0) {
            this.spawnDrop(BlockId.WheatSeeds, harvest.seedCount, item.x + 0.5, item.y + 0.5, item.z + 0.5);
          }
        } else if (item.blockId === BlockId.TallGrass) {
          if (Math.random() < 0.35) {
            this.spawnDrop(BlockId.WheatSeeds, 1, item.x + 0.5, item.y + 0.45, item.z + 0.5);
          }
        } else {
          const dropId = def.dropId !== undefined ? def.dropId : item.blockId;
          if (dropId !== BlockId.Air) {
            this.spawnDrop(dropId, def.dropCount ?? 1, item.x + 0.5, item.y + 0.45, item.z + 0.5);
          }
        }
      }
    }
  }

  private igniteTnt(bx: number, by: number, bz: number, fuseSeconds = 2.2): void {
    if (this.world.getBlock(bx, by, bz) === BlockId.TNT) {
      this.world.setBlock(bx, by, bz, BlockId.Air);
    }
    this.tntSystem.ignite(bx, by, bz, fuseSeconds);
    this.sound.playCreeperHiss();
    this.unlockAdvancement('demolitionist');
    this.spawnParticles(bx + 0.5, by + 1.05, bz + 0.5, '#ffcf5c', 8);
    this.showToast('Динамит подожжён! Отойдите!');
    this.emitHud(true);
  }

  private updatePrimedTnts(dt: number): void {
    this.tntSystem.update({
      dt,
      getBlock: this.boundGetBlock,
      onSpawnParticle: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onDetonate: (x, y, z, radius) => this.detonateExplosion(x, y, z, radius),
    });
  }

  private clearPrimedTnts(): void {
    this.tntSystem.clear();
  }

  private spawnArrow(
    sx: number,
    sy: number,
    sz: number,
    vx: number,
    vy: number,
    vz: number,
    owner: 'player' | 'mob',
    kind: 'arrow' | 'fireball' | 'pearl' = 'arrow',
    damage = owner === 'mob' ? 3 : 8,
  ): void {
    this.projectileSystem.spawn(sx, sy, sz, vx, vy, vz, owner, kind, damage);
  }

  private shootArrow(charge = 0.85): void {
    if (this.mode === 'survival') {
      if (countItemInInventory(this.inventory, BlockId.Arrow) <= 0) {
        this.showToast('Нужны стрелы! Скрафтите их или найдите в сундуке.');
        this.emitHud(true);
        return;
      }
      removeItemsFromInventory(this.inventory, BlockId.Arrow, 1);
    }

    const power = THREE.MathUtils.clamp(charge, 0.25, 1.0);
    this.camera.getWorldDirection(_camDir);
    const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const sx = this.player.x + _camDir.x * 0.65;
    const sy = eyeY + _camDir.y * 0.65 - 0.08;
    const sz = this.player.z + _camDir.z * 0.65;
    const speed = 17 + power * 22;
    const damage = 4 + Math.round(power * 7);
    this.spawnArrow(sx, sy, sz, _camDir.x * speed, _camDir.y * speed + 1.4, _camDir.z * speed, 'player', 'arrow', damage);

    this.swingTimer = 0.24;
    this.sound.playBowShoot();
    this.emitHud(true);
  }

  private throwEnderPearl(): void {
    if (this.mode === 'survival') {
      consumeSlotItem(this.inventory, this.selectedSlot, 1);
      this.updateHeldViewmodel();
    }
    this.camera.getWorldDirection(_camDir);
    const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const sx = this.player.x + _camDir.x * 0.7;
    const sy = eyeY + _camDir.y * 0.7;
    const sz = this.player.z + _camDir.z * 0.7;
    const speed = 24;
    this.spawnArrow(sx, sy, sz, _camDir.x * speed, _camDir.y * speed + 2.5, _camDir.z * speed, 'player', 'pearl', 0);
    this.swingTimer = 0.22;
    this.sound.playSwing();
    this.emitHud(true);
  }

  private spawnBoat(x: number, y: number, z: number, yaw: number): void {
    this.vehicleSystem.spawnBoat(x, y, z, yaw);
  }

  private dismountBoat(): void {
    this.vehicleSystem.dismountBoat(this.player);
    this.emitHud(true);
  }

  private clearBoats(): void {
    this.vehicleSystem.clearBoats();
  }

  private updateBoats(dt: number, forward: number, strafe: number, activePlay: boolean): void {
    this.vehicleSystem.updateBoats({
      dt,
      forward,
      strafe,
      activePlay,
      wantsDismount:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.keys.has('Space') ||
        this.virtualJumpHeld,
      waterTime: this.waterTimeUniform.value,
      player: this.player,
      getBlock: this.boundGetBlock,
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onDismounted: () => this.emitHud(true),
    });
  }

  // --- Minecarts, Rideable Horses, Beacons, Campfires & Jukebox ---

  private hasSpyglass(): boolean {
    if (this.getHeldItem() === BlockId.Spyglass) return true;
    if (this.offhandSlot?.id === BlockId.Spyglass) return true;
    return this.inventory.some((s) => s?.id === BlockId.Spyglass);
  }

  private spawnMinecart(x: number, y: number, z: number, yaw: number): void {
    this.vehicleSystem.spawnMinecart(x, y, z, yaw);
  }

  private tryBreakMinecart(): boolean {
    this.camera.getWorldDirection(_camDir);
    const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    return this.vehicleSystem.tryBreakMinecart({
      player: this.player,
      eyeY,
      camDir: _camDir,
      onDismounted: () => this.emitHud(true),
      onBreakEffects: (x, y, z) => {
        this.sound.playBlockBreak('stone');
        this.spawnParticles(x, y, z, '#94a3b8', 10);
        if (this.mode === 'survival') {
          this.spawnDrop(BlockId.Minecart, 1, x, y, z);
        }
      },
    });
  }

  private dismountMinecart(): void {
    this.vehicleSystem.dismountMinecart(this.player);
    this.emitHud(true);
  }

  private clearMinecarts(): void {
    this.vehicleSystem.clearMinecarts();
  }

  private updateMinecarts(dt: number, forward: number, activePlay: boolean): void {
    this.vehicleSystem.updateMinecarts({
      dt,
      forward,
      activePlay,
      wantsDismount:
        this.keys.has('KeyC') ||
        this.keys.has('ControlLeft') ||
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight'),
      player: this.player,
      getBlock: this.boundGetBlock,
      onPlayClick: () => this.sound.playMinecartClick(),
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onDismounted: () => this.emitHud(true),
    });
  }

  private dismountHorse(): void {
    if (this.horseSystem.dismount(this.mobs.mobs, this.player)) {
      this.emitHud(true);
    }
  }

  private releaseHorseJump(): void {
    this.horseSystem.releaseJump({
      mobs: this.mobs.mobs,
      getBlock: this.boundGetBlock,
      onJumpLaunched: (x, y, z) => {
        this.sound.playHorseNeigh();
        this.spawnParticles(x, y, z, '#fde68a', 8);
      },
      onHudDirty: () => this.emitHud(true),
    });
  }

  private updateRidingHorse(dt: number, forward: number, strafe: number, activePlay: boolean): void {
    this.horseSystem.update({
      dt,
      forward,
      strafe,
      activePlay,
      wantsDismount: this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ShiftLeft'),
      mobs: this.mobs.mobs,
      player: this.player,
      getBlock: this.boundGetBlock,
      onDismounted: () => this.emitHud(true),
    });
  }

  private syncBeaconAt(x: number, y: number, z: number, overrideEffect?: BeaconEffectId | null): void {
    this.beaconSystem.syncAt(this.boundGetBlock, x, y, z, overrideEffect);
  }

  private refreshBeaconsNear(px: number, py: number, pz: number): void {
    this.beaconSystem.refreshNear(this.boundGetBlock, px, py, pz);
  }

  private clearBeaconBeams(): void {
    this.beaconSystem.clear();
    this.activeBeaconPos = null;
  }

  private updateBeacons(dt: number, activePlay: boolean): void {
    const heal = this.beaconSystem.update(
      dt,
      activePlay,
      this.player.x,
      this.player.z,
      this.hp < this.maxHp,
      this.boundGetBlock,
    );
    if (heal > 0) {
      this.hp = Math.min(this.maxHp, this.hp + heal);
    }
  }

  private updateCampfires(dt: number): void {
    this.campfireJukebox.updateCampfires({
      dt,
      playerX: this.player.x,
      playerY: this.player.y,
      playerZ: this.player.z,
      getBlock: this.boundGetBlock,
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onEmitSmoke: (x, y, z, hex, count) => this.particleSystem.emitBurst(x, y, z, hex, count, true),
      onSpawnDrop: (id, count, x, y, z, vx, vy, vz, delay) =>
        this.spawnDrop(id, count, x, y, z, vx, vy, vz, delay),
      onPlaySizzle: () => this.sound.playCampfireSizzle(),
    });
  }

  private stopActiveJukebox(returnDisc: boolean): void {
    const jb = this.campfireJukebox.takeActiveJukebox();
    this.sound.stopJukebox();
    if (!jb) return;
    if (returnDisc && this.mode === 'survival') {
      const added = addItemToInventory(this.inventory, jb.discId, 1);
      if (added <= 0) {
        this.spawnDrop(jb.discId, 1, jb.x + 0.5, jb.y + 1.1, jb.z + 0.5);
      }
      this.updateHeldViewmodel();
    }
  }

  private updateJukebox(dt: number): void {
    this.campfireJukebox.updateJukebox({
      dt,
      getBlock: this.boundGetBlock,
      onStepAudio: (stepDt) => this.sound.stepJukebox(stepDt),
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onStopMissing: () => {
        this.stopActiveJukebox(true);
        this.emitHud(true);
      },
    });
  }

  private clearArrows(): void {
    this.projectileSystem.clear();
  }

  private updateArrows(dt: number): void {
    this.projectileSystem.update({
      dt,
      dimension: this.dimension,
      mode: this.mode,
      player: this.player,
      statusEffects: this.statusEffects,
      endDragon: this.endDragon,
      mobs: this.mobs.mobs,
      getBlock: this.boundGetBlock,
      damageMob: (mob, amount, fromX, fromZ) => this.mobs.damageMob(mob, amount, fromX, fromZ),
      onMobKilled: (mob) => this.handleMobKilled(mob),
      onEndCrystalDestroyed: (id) => this.handleEndCrystalDestroyed(id),
      onDamagePlayer: (amount, bypassArmor) => this.damagePlayer(amount, bypassArmor),
      onPlayHurt: () => this.sound.playHurt(),
      onPlayAdvancement: () => this.sound.playAdvancement(),
      onPlayMineTick: (sound) => this.sound.playMineTick(sound),
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onToast: (msg) => this.showToast(msg),
      onHudDirty: () => this.emitHud(true),
    });
  }

  private handleEndCrystalDestroyed(crystalId: number): void {
    this.endDimensionSystem.handleCrystalDestroyed({
      endDragon: this.endDragon,
      crystalId,
      onPlayExplosion: () => this.sound.playExplosion(),
      onAddCameraTrauma: (amount) => {
        this.cameraTrauma = Math.min(1, this.cameraTrauma + amount);
      },
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onToast: (msg) => this.showToast(msg),
      onHudDirty: () => this.emitHud(true),
    });
  }

  private updateEndDimensionAndProjectiles(dt: number, activePlay: boolean): void {
    this.endDimensionSystem.update({
      dt,
      activePlay,
      dimension: this.dimension,
      mode: this.mode,
      scene: this.scene,
      endBoss: this.endBoss,
      endDragon: this.endDragon,
      endWorld: this.endWorld,
      player: this.player,
      getBlock: this.boundGetBlock,
      onSetActiveBoss: (boss) => {
        this.activeBoss = boss;
      },
      onPlayFireworkBurst: () => this.sound.playFireworkBurst(),
      onPlayDragonRoar: () => this.sound.playDragonRoar(),
      onPlayEndPortalActivate: () => this.sound.playEndPortalActivate(),
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onDamagePlayer: (amount, bypassArmor) => this.damagePlayer(amount, bypassArmor),
      onRebuildChunk: (cx, cz) => this.buildAndAttachChunk(cx, cz),
      onGrantDragonVictoryRewards: () => {
        addItemToInventory(this.inventory, BlockId.Elytra, 1);
        addItemToInventory(this.inventory, BlockId.FireworkRocket, 16);
        this.addXp(5.0);
        this.unlockAdvancement('free_the_end');
      },
      onToast: (msg) => this.showToast(msg),
      onHudDirty: () => this.emitHud(true),
    });
  }

  getMinimapData(): MinimapData {
    return this.minimapSampler.sample(
      this.world,
      this.dimension,
      this.player.x,
      this.player.z,
      this.player.yaw,
      this.mobs.mobs,
      this.mpPlayers,
    );
  }

  private detonateExplosion(cx: number, cy: number, cz: number, radius = 3.2): void {
    this.explosionLightSystem.detonate({
      cx,
      cy,
      cz,
      radius,
      world: this.world,
      mobs: this.mobs.mobs,
      player: this.player,
      onPlayExplosion: () => {
        this.sound.playSpatial(
          { x: this.player.x, y: this.player.y + PLAYER_EYE_HEIGHT, z: this.player.z, yaw: this.player.yaw },
          { x: cx, y: cy, z: cz },
          44,
          () => this.sound.playExplosion(),
          this.boundGetBlock,
        );
      },
      onAddCameraTrauma: (amount) => {
        this.cameraTrauma = Math.min(1, this.cameraTrauma + amount);
      },
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
      onEmitSmokeBurst: (x, y, z, hex, count) => this.particleSystem.emitBurst(x, y, z, hex, count, true),
      onChainIgniteTnt: (bx, by, bz, fuse) => this.igniteTnt(bx, by, bz, fuse),
      onSettleGravityColumn: (bx, startY, bz) => this.settleGravityAt(bx, startY, bz),
      onDamageMob: (mob, dmg, fromX, fromZ) => this.mobs.damageMob(mob, dmg, fromX, fromZ),
      onDamagePlayer: (dmg) => this.damagePlayer(dmg),
    });
  }

  private updateDynamicLight(dt: number): void {
    this.handheldLightLabel = this.explosionLightSystem.updateDynamicLight({
      dt,
      nowMs: performance.now(),
      activePlay: this.appState === 'playing',
      heldMainId: this.getHeldItem(),
      heldOffhandId: this.offhandSlot?.id ?? null,
      player: this.player,
      world: this.world,
      torchLight: this.torchLight,
      onSpawnParticles: (x, y, z, hex, count) => this.spawnParticles(x, y, z, hex, count),
    });
  }

  private resetMining(): void {
    this.miningBlockKey = null;
    this.miningElapsed = 0;
    this.crackMesh.visible = false;
  }

  private updateMining(dt: number): void {
    const isMiningHeld = this.leftMouseDown || this.virtualMining;
    if (!isMiningHeld || !this.currentTarget) {
      this.resetMining();
      return;
    }

    const hit = this.currentTarget;
    const key = `${hit.x},${hit.y},${hit.z}`;
    const def = getItemDef(hit.blockId);

    if (key !== this.miningBlockKey) {
      this.miningBlockKey = key;
      this.miningElapsed = 0;
      const heldStack = this.inventory[this.selectedSlot];
      const hasteMult = this.activeBeaconAura === 'haste' ? 1.45 : 1.0;
      const effMult = getEfficiencySpeedMultiplier(heldStack) * hasteMult;
      this.miningDuration = getMiningDuration(hit.blockId, this.getHeldItem(), this.mode === 'creative', effMult);
      this.mineTickAccum = 0;
      if (Number.isFinite(this.miningDuration) && this.mode !== 'creative') {
        this.particleSystem.emitMiningHit(hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz, hit.blockId, 0.12);
      }
    }

    if (!Number.isFinite(this.miningDuration)) {
      this.crackMesh.visible = false;
      return;
    }

    this.miningElapsed += dt;
    this.mineTickAccum += dt;
    if (this.swingTimer <= 0.04) {
      this.swingTimer = 0.22;
    }

    const progress = Math.min(1, this.miningElapsed / this.miningDuration);

    if (this.mineTickAccum >= 0.14) {
      this.mineTickAccum = 0;
      this.sound.playMineTick(def.sound, progress);
      this.particleSystem.emitMiningHit(hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz, hit.blockId, progress);
    }

    const stageIdx = Math.min(this.crackTextures.length - 1, Math.floor(progress * this.crackTextures.length));
    const mat = this.crackMesh.material as THREE.MeshBasicMaterial;
    mat.map = this.crackTextures[stageIdx];
    this.crackMesh.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    this.crackMesh.visible = progress > 0.05 && this.mode !== 'creative';

    if (this.miningElapsed >= this.miningDuration) {
      // Break block!
      if (hit.blockId === BlockId.TNT) {
        this.igniteTnt(hit.x, hit.y, hit.z);
      } else {
        const wasLightSource = getBlockEmission(hit.blockId) > 0;
        this.world.setBlock(hit.x, hit.y, hit.z, BlockId.Air);
        if (!this.remoteBlockApplying) {
          this.multiplayer?.sendBlockDelta(this.dimension, hit.x, hit.y, hit.z, BlockId.Air);
        }
        this.fluids.onBlockChanged(this.world, hit.x, hit.y, hit.z);
        const rsBroken = this.redstone.onBlockBroken(this.world, hit.x, hit.y, hit.z);
        this.applyRedstoneResult(rsBroken);
        const obsBroken = this.redstone.notifyBlockChanged(this.world, hit.x, hit.y, hit.z);
        this.applyRedstoneResult(obsBroken);
        this.triggerAcousticVibration(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, 'mine');
        if (wasLightSource) {
          this.markLightAreaDirty(hit.x, hit.z);
        }
        this.breakUnsupportedAbove(hit.x, hit.y + 1, hit.z);
        this.settleGravityAt(hit.x, hit.y + 1, hit.z);
        const breakListener = {
          x: this.player.x,
          y: this.player.y + PLAYER_EYE_HEIGHT,
          z: this.player.z,
          yaw: this.player.yaw,
        };
        this.sound.playSpatial(
          breakListener,
          { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 },
          16,
          () => {
            if (hit.blockId === BlockId.AmethystBlock || hit.blockId === BlockId.AmethystCluster) {
              this.sound.playAmethystChime();
            } else {
              this.sound.playBlockBreak(def.sound);
            }
          },
          this.boundGetBlock,
        );
        this.particleSystem.emitBlockBreak(hit.x, hit.y, hit.z, hit.blockId);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.075);

        // Spill stored items when breaking a chest
        if (hit.blockId === BlockId.Chest) {
          const ck = chestPosKey(hit.x, hit.y, hit.z);
          const stored = this.chestStorages.get(ck);
          if (stored) {
            for (const s of stored) {
              if (s && s.count > 0) {
                this.spawnDrop(s.id, s.count, hit.x + 0.5, hit.y + 0.55, hit.z + 0.5);
              }
            }
            this.chestStorages.delete(ck);
          }
        }
        if (hit.blockId === BlockId.Beacon) {
          this.beaconSystem.remove(BeaconSystem.key(hit.x, hit.y, hit.z));
        } else {
          this.refreshBeaconsNear(hit.x, hit.y, hit.z);
        }
        if (hit.blockId === BlockId.Jukebox && this.campfireJukebox.isJukeboxAt(hit.x, hit.y, hit.z)) {
          this.stopActiveJukebox(true);
        }

        if (this.mode === 'survival') {
          const heldStack = this.inventory[this.selectedSlot];
          const fortuneBonus = rollFortuneBonusCount(heldStack);

          if (isWheatCropBlock(hit.blockId)) {
            const harvest = rollCropHarvest(hit.blockId, fortuneBonus);
            if (harvest.wheatCount > 0) {
              this.spawnDrop(BlockId.Wheat, harvest.wheatCount, hit.x + 0.5, hit.y + 0.45, hit.z + 0.5);
            }
            if (harvest.seedCount > 0) {
              this.spawnDrop(BlockId.WheatSeeds, harvest.seedCount, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
            }
          } else if (hit.blockId === BlockId.TallGrass) {
            if (Math.random() < 0.35) {
              this.spawnDrop(BlockId.WheatSeeds, 1, hit.x + 0.5, hit.y + 0.45, hit.z + 0.5);
            }
          } else {
            const dropId = def.dropId !== undefined ? def.dropId : hit.blockId;
            if (dropId !== BlockId.Air) {
              const extraOre =
                hit.blockId === BlockId.CoalOre ||
                hit.blockId === BlockId.DiamondOre ||
                hit.blockId === BlockId.EmeraldOre ||
                hit.blockId === BlockId.QuartzOre
                  ? fortuneBonus
                  : 0;
              this.spawnDrop(dropId, (def.dropCount ?? 1) + extraOre, hit.x + 0.5, hit.y + 0.45, hit.z + 0.5);
            }
            if ((hit.blockId === BlockId.OakLeaves || hit.blockId === BlockId.SpruceLeaves) && Math.random() < 0.16) {
              this.spawnDrop(BlockId.Apple, 1, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
            }
          }

          if (def.category === 'ores') {
            this.addXp(0.35);
            this.unlockAdvancement('stone_age');
            if (hit.blockId === BlockId.DiamondOre) {
              this.unlockAdvancement('diamonds');
            }
          } else if (hit.blockId === BlockId.Stone || hit.blockId === BlockId.Cobblestone) {
            this.unlockAdvancement('stone_age');
          } else if (hit.blockId === BlockId.OakLog || hit.blockId === BlockId.BirchLog || hit.blockId === BlockId.SpruceLog) {
            this.unlockAdvancement('getting_wood');
          }

          this.wearSelectedSlotDurability(1);
        }
      }

      this.blocksMined++;
      this.resetMining();
      if (this.mode === 'creative') {
        this.leftMouseDown = false;
        this.virtualMining = false;
      }
      this.emitHud(true);
    }
  }

  private tickNearbyCrops(dt: number): void {
    this.worldSim.tickNearbyCrops(dt, this.world, this.player.x, this.player.y, this.player.z);
  }

  private createFluidCallbacks() {
    return {
      onMarkLightDirty: (x: number, z: number) => this.markLightAreaDirty(x, z),
      onSpawnDrop: (id: BlockId, count: number, x: number, y: number, z: number) =>
        this.spawnDrop(id, count, x, y, z),
      onPlaySteamHiss: () => this.sound.playSteamHiss(),
      onUnlockHydrodynamics: () => this.unlockAdvancement('hydrodynamics'),
      onSpawnParticles: (x: number, y: number, z: number, hex: string, count: number) =>
        this.spawnParticles(x, y, z, hex, count),
    };
  }

  private createRedstoneCallbacks() {
    return {
      world: this.world,
      playerX: this.player.x,
      playerZ: this.player.z,
      onMarkLightDirty: (x: number, z: number) => this.markLightAreaDirty(x, z),
      onIgniteTnt: (x: number, y: number, z: number, fuseSeconds: number) =>
        this.igniteTnt(x, y, z, fuseSeconds),
      onPlayNoteBlock: (pitch: number, instrument: 'harp' | 'bass' | 'snare' | 'bell') =>
        this.sound.playNoteBlock(pitch, instrument),
      onFireDispenserArrow: (x: number, y: number, z: number, vx: number, vy: number, vz: number) =>
        this.spawnArrow(x, y, z, vx, vy, vz, 'player', 'arrow', 6),
      onPlayBowShoot: () => this.sound.playBowShoot(),
      onPlayDoorToggle: (open: boolean) => this.sound.playDoorToggle(open),
      onPlayPiston: (extended: boolean) => this.sound.playPiston(extended),
      onUnlockRedstoneEngineer: () => this.unlockAdvancement('redstone_engineer'),
      onUnlockRedstoneMaster: () => this.unlockAdvancement('redstone_master'),
      onSpawnParticles: (x: number, y: number, z: number, hex: string, count: number) =>
        this.spawnParticles(x, y, z, hex, count),
    };
  }

  private stepFluidsAndRedstone(dt: number): void {
    const pressurePlateEntities: Array<{ x: number; y: number; z: number }> = [
      { x: this.player.x, y: this.player.y, z: this.player.z },
    ];
    for (const m of this.mobs.mobs) {
      if (m.hp > 0) pressurePlateEntities.push({ x: m.x, y: m.y, z: m.z });
    }
    for (const d of this.dropSystem.items) {
      if (!d.pickingUp) pressurePlateEntities.push({ x: d.x, y: d.y, z: d.z });
    }
    this.worldSim.stepFluidsAndRedstone({
      dt,
      world: this.world,
      playerX: this.player.x,
      playerY: this.player.y,
      playerZ: this.player.z,
      pressurePlateEntities,
      onPlayRedstoneClick: (pressed) => this.sound.playRedstoneClick(pressed),
      fluidCallbacks: this.createFluidCallbacks(),
      redstoneCallbacks: this.createRedstoneCallbacks(),
    });
  }

  private applyFluidResult(res: FluidTickResult): void {
    this.worldSim.applyFluidResult(res, this.createFluidCallbacks());
  }

  private applyRedstoneResult(res: RedstoneEvalResult): void {
    this.worldSim.applyRedstoneResult(res, this.createRedstoneCallbacks());
  }

  private addXp(amount: number): void {
    this.xpProgress += amount;
    while (this.xpProgress >= 1) {
      this.xpProgress -= 1;
      this.xpLevel++;
    }
  }

  private damagePlayer(amount: number, bypassArmor = false, isHostileSource = false): void {
    if (this.mode === 'creative' || amount <= 0 || this.appState !== 'playing') return;
    let finalDamage = scaleIncomingDamage(amount, this.difficulty, isHostileSource);
    if (finalDamage <= 0) return;

    // Active Shield blocking (main hand or offhand) reduces non-environmental attacks by 70%
    const hasShield = this.getHeldItem() === BlockId.Shield || this.offhandSlot?.id === BlockId.Shield;
    if (!bypassArmor && this.blockingWithShield && hasShield) {
      finalDamage = Math.max(1, Math.round(finalDamage * 0.3));
      if (this.getHeldItem() === BlockId.Shield) {
        this.wearSelectedSlotDurability(1);
      }
      this.sound.playBlockPlace('stone');
      this.showToast('Блок щитом! (-70% урона)');
    }

    if (!bypassArmor) {
      const totals = computeArmorTotals(this.armor);
      if (totals.defense > 0) {
        finalDamage = computeMitigatedDamage(finalDamage, totals.defense, totals.toughness);
      }
      // Arcane Protection enchantments on equipped armor pieces
      let totalProt = 0;
      for (const ench of Object.values(this.armorEnchants)) {
        if (ench?.protection) totalProt += ench.protection;
      }
      if (totalProt > 0) {
        const protFactor = Math.max(0.35, 1 - totalProt * 0.08);
        finalDamage = Math.max(1, Math.round(finalDamage * protFactor));
      }
    }

    this.hp = Math.max(0, this.hp - finalDamage);
    this.damageFlash = 0.65;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);
    triggerDamageTilt(this.cameraFeel, Math.random() < 0.5 ? 1 : -1);
    this.sound.playHurt();

    if (this.hp <= 0) {
      // Totem of Undying automatic lethal-damage save (main hand, offhand, or hotbar)!
      const totem = tryConsumeTotemOfUndying(this.inventory, this.selectedSlot, this.offhandSlot);
      if (totem.saved) {
        this.offhandSlot = totem.nextOffhand;
        this.hp = Math.min(this.maxHp, 10);
        this.statusEffects = upsertStatusEffect(this.statusEffects, 'regeneration', 30);
        this.statusEffects = upsertStatusEffect(this.statusEffects, 'fire_resistance', 40);
        this.totemFlash = 1.0;
        this.damageFlash = 0;
        this.sound.playTotemResurrect();
        this.unlockAdvancement('post_mortem');
        this.spawnParticles(this.player.x, this.player.y + 1.2, this.player.z, '#facc15', 28);
        this.updateHeldViewmodel();
        this.showToast('✨ Тотем бессмертия спас вас от гибели!');
        this.emitHud(true);
        return;
      }

      this.worldStats.deaths++;
      this.lastDeathPos = {
        x: Math.round(this.player.x),
        y: Math.round(this.player.y),
        z: Math.round(this.player.z),
        dimension: this.dimension,
      };
      if (!this.gameRules.keepInventory && this.mode === 'survival') {
        this.xpLevel = 0;
        this.xpProgress = 0;
        for (let i = HOTBAR_SIZE; i < this.inventory.length; i++) {
          const slot = this.inventory[i];
          if (!slot) continue;
          const angle = Math.random() * Math.PI * 2;
          const spd = 1.6 + Math.random() * 1.6;
          this.dropSystem.spawn(
            slot.id,
            slot.count,
            this.player.x,
            this.player.y + 0.7,
            this.player.z,
            Math.cos(angle) * spd,
            3.2,
            Math.sin(angle) * spd,
            0.9,
          );
          this.inventory[i] = null;
        }
      }
      this.appState = 'gameover';
      this.leftMouseDown = false;
      this.rightMouseHeld = false;
      this.blockingWithShield = false;
      this.keys.clear();
      this.exitPointerLockSafe();
      this.syncDocumentState();
    }
    this.emitHud(true);
  }

  // --- Particles & Dropped Items ---

  private spawnParticles(x: number, y: number, z: number, hexColor: string, count: number): void {
    this.particleSystem.emitBurst(x, y, z, hexColor, count, false);
  }

  private updateParticles(dt: number): void {
    this.particleSystem.update(dt, this.camera, this.boundIsSolidAt);
  }

  /** O(1) roof height query backed by per-chunk heightMap (zero 45-block vertical scans!) */
  private readonly getPrecipitationSurfaceY = (bx: number, bz: number): number => {
    const topY = this.world.findHighestSolidYIfLoaded(bx, bz);
    return topY > 0 ? topY + 1 : 0;
  };

  private spawnDrop(
    id: BlockId,
    count: number,
    x: number,
    y: number,
    z: number,
    vx = (Math.random() - 0.5) * 1.4,
    vy = 3.2,
    vz = (Math.random() - 0.5) * 1.4,
    pickupDelay = 0.2,
  ): void {
    this.dropSystem.spawn(id, count, x, y, z, vx, vy, vz, pickupDelay);
  }

  private updateDrops(dt: number): void {
    this.dropSystem.update({
      dt,
      world: this.world,
      fluids: this.fluids,
      playerX: this.player.x,
      playerY: this.player.y,
      playerZ: this.player.z,
      inventory: this.inventory,
      pickupFeed: this.pickupFeed,
      hotbarPulseTokens: this.hotbarPulseTokens,
      allocatePickupUid: () => this.nextPickupUid++,
      onPickupFeedUpdated: (nextFeed) => {
        this.pickupFeed = nextFeed;
      },
      onBackpackPulse: () => {
        this.backpackPulseToken++;
      },
      onDiamondPickedUp: () => this.unlockAdvancement('diamonds'),
      onPlayPickupSound: () => this.sound.playPickup(),
      onPlaySteamHiss: () => this.sound.playSteamHiss(),
      onSpawnLavaParticles: (x, y, z) => this.spawnParticles(x, y, z, '#ff6a00', 8),
      onHeldViewmodelChanged: () => this.updateHeldViewmodel(),
      onHudDirty: () => this.emitHud(true),
    });
  }

  private removeDropAt(idx: number): void {
    this.dropSystem.removeAt(idx);
  }

  private clearDrops(): void {
    this.dropSystem.clear();
  }

  // --- Main Render & Simulation Loop (with Software-WebGL afterDraw pacing) ---

  private afterDraw(cb: () => void): void {
    if (!this.rendererReady || !this.renderer.initialized || this.backendInfo.kind === 'WebGPU') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    let gl: Partial<WebGL2RenderingContext> | null = null;
    try {
      gl = this.renderer.getContext() as Partial<WebGL2RenderingContext> | null;
    } catch {
      gl = null;
    }
    if (!gl || typeof gl.fenceSync !== 'function' || typeof gl.flush !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE!, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync && typeof gl.deleteSync === 'function') gl.deleteSync(sync);
        return;
      }
      const state =
        sync && typeof gl.getSyncParameter === 'function'
          ? gl.getSyncParameter(sync, gl.SYNC_STATUS!)
          : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync && typeof gl.deleteSync === 'function') gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private readonly tick = () => {
    if (this.disposed) return;

    // Save 100% GPU, CPU & battery while tab is hidden (no polling timer; resumed on visibilitychange)
    if (this.tabHidden) {
      this.frameId = 0;
      return;
    }

    const now = performance.now();
    const frameMs = now - this.lastFrameTime;
    const rawDt = frameMs / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Truthful sliding-window FPS measurement once renderer is actively drawing frames
    if (this.rendererReady && this.renderer.initialized) {
      const fpsSnap = this.fpsTracker.recordFrame(now);
      this.lastReportedFps = fpsSnap.fps;
      this.lastReportedFrameMs = fpsSnap.frameTimeMs;
    }

    // Feed AdaptivePerformanceController & smoothly scale DPR / particles / bloom under sustained load
    const perfBudgets = this.perfController.recordFrame(frameMs);
    const qualityCfg = getGraphicsPresetConfig(this.graphicsQuality);
    const targetParticleScale = Math.min(perfBudgets.particleScale, qualityCfg.particleDensityCap);
    this.particleSystem.setDensityScale(targetParticleScale);
    this.weatherSystem.setDensityScale(targetParticleScale);
    this.atmosphereParticles.setDensityScale(qualityCfg.disableAtmosphereParticles ? 0 : targetParticleScale);
    if (!this.isSoftwareGl && Math.abs(perfBudgets.dprScale - this.appliedDprScale) >= 0.04) {
      this.appliedDprScale = perfBudgets.dprScale;
      const minDpr = Math.min(0.65, this.basePixelRatio);
      this.renderer.setPixelRatio(Math.max(minDpr, this.basePixelRatio * this.appliedDprScale));
      this.postPipeline.setBloomResolutionScale(perfBudgets.isHealthy ? 0.28 : 0.22);
      this.postPipeline.setSize(
        this.container.clientWidth || window.innerWidth,
        this.container.clientHeight || window.innerHeight,
      );
    }

    this.step(dt);

    // Smart Shadow-Map Cadence controlled via sunLight.shadow.needsUpdate (WebGPU-compatible)
    if (this.renderer.shadowMap.enabled && this.sky.sunLight.castShadow) {
      const movedSq =
        (this.player.x - this.lastShadowX) * (this.player.x - this.lastShadowX) +
        (this.player.y - this.lastShadowY) * (this.player.y - this.lastShadowY) +
        (this.player.z - this.lastShadowZ) * (this.player.z - this.lastShadowZ);
      const elapsed = now - this.lastShadowUpdateMs;
      if (this.shadowDirty || (movedSq > 0.015 && elapsed >= 33) || elapsed >= 220) {
        this.sky.sunLight.shadow.needsUpdate = true;
        this.lastShadowUpdateMs = now;
        this.lastShadowX = this.player.x;
        this.lastShadowY = this.player.y;
        this.lastShadowZ = this.player.z;
        this.shadowDirty = false;
      }
    }

    if (this.rendererReady && this.renderer.initialized) {
      this.postPipeline.render();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private step(dt: number): void {
    this.waterTimeUniform.value += dt;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastMessage = null;
        this.emitHud(true);
      }
    }
    if (this.advancementBannerTimer > 0) {
      this.advancementBannerTimer -= dt;
      if (this.advancementBannerTimer <= 0) {
        this.advancementBanner = null;
        this.emitHud(true);
      }
    }

    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
    }
    if (this.cameraTrauma > 0) {
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.4);
    }

    if (this.appState === 'title') {
      // Live World Camera Tour panning gently over the sunlit voxel valley
      this.titleOrbitAngle += dt * 0.09;
      const radius = 22;
      const cx = this.player.x + Math.cos(this.titleOrbitAngle) * radius;
      const cz = this.player.z + Math.sin(this.titleOrbitAngle) * radius;
      const cy = Math.max(this.player.y + 11, 34);
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.player.x - 4, this.player.y + 2, this.player.z - 8);
      const titleBiome = this.world.getBiomeAt(Math.floor(this.player.x), Math.floor(this.player.z));
      this.sky.update(dt * 0.35, this.player.x, this.player.y, this.player.z, false, titleBiome, this.dimension);
      this.updateShaderPackAndAtmosphere(dt, this.player.x, this.player.y, this.player.z, titleBiome, false);
      this.weatherSystem.update(
        dt,
        this.sky.weather,
        this.sky.weatherBlend,
        titleBiome,
        false,
        this.sky.daylight,
        this.player.x,
        this.player.y,
        this.player.z,
        this.camera,
        this.getPrecipitationSurfaceY,
      );
      this.mobs.update(dt, this.world, this.player.x, this.player.y, this.player.z, false, true);
      this.streamChunks();
      return;
    }

    if (this.appState === 'paused' || this.appState === 'gameover') {
      // Keep shader toggle responsive while paused without advancing gameplay simulation
      const pausedBiome = this.world.getBiomeAt(Math.floor(this.player.x), Math.floor(this.player.z));
      this.updateShaderPackAndAtmosphere(0, this.player.x, this.player.y, this.player.z, pausedBiome, this.player.headInWater);
      return;
    }

    // Hitstop pauses sim physics briefly while keeping visual hit feedback alive
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.updateParticles(dt);
      return;
    }

    const activePlay = this.appState === 'playing';
    const keyForward = activePlay
      ? (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0)
      : 0;
    const keyStrafe = activePlay
      ? (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0)
      : 0;
    const forward = activePlay ? THREE.MathUtils.clamp(keyForward + this.virtualForward, -1, 1) : 0;
    const strafe = activePlay ? THREE.MathUtils.clamp(keyStrafe + this.virtualStrafe, -1, 1) : 0;

    const prevX = this.player.x;
    const prevZ = this.player.z;
    const prevOnGround = this.player.onGround;
    const prevInWater = this.player.inWater;
    if (prevOnGround) {
      this.airPeakY = this.player.y;
    } else if (this.player.y > this.airPeakY) {
      this.airPeakY = this.player.y;
    }

    const feetBlockPre = this.world.getBlock(
      Math.floor(this.player.x),
      Math.floor(this.player.y + 0.3),
      Math.floor(this.player.z),
    );
    const headBlockPre = this.world.getBlock(
      Math.floor(this.player.x),
      Math.floor(this.player.y + 1.3),
      Math.floor(this.player.z),
    );
    const inCobweb = feetBlockPre === BlockId.Cobweb || headBlockPre === BlockId.Cobweb;
    const beaconSpeedMult = this.activeBeaconAura === 'speed' ? 1.32 : 1;
    const swiftnessMultiplier =
      (hasStatusEffect(this.statusEffects, 'swiftness') ? 1.38 : 1) * beaconSpeedMult * (inCobweb ? 0.28 : 1);

    // Spyglass telescope zoom (RMB while holding Spyglass, or hold Z when carrying Spyglass)
    // Plus OptiFine-style quick-zoom when holding Z without a Spyglass!
    const wantsSpyglass =
      activePlay &&
      ((this.rightMouseHeld && this.getHeldItem() === BlockId.Spyglass) ||
        (this.keys.has('KeyZ') && this.hasSpyglass()));
    const wantsQuickZoom = activePlay && this.keys.has('KeyZ') && !wantsSpyglass;
    if (wantsSpyglass !== this.spyglassZooming || wantsQuickZoom !== this.quickZooming) {
      if (wantsSpyglass !== this.spyglassZooming) {
        this.spyglassZooming = wantsSpyglass;
        this.sound.playSpyglassClick(wantsSpyglass);
      }
      this.quickZooming = wantsQuickZoom;
      this.emitHud(true);
    }

    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    }
    if (this.lastHitMobTimer > 0) {
      this.lastHitMobTimer = Math.max(0, this.lastHitMobTimer - dt);
      if (this.lastHitMobTimer === 0) this.lastHitMobId = null;
    }

    if (this.attackCooldown > 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    }
    if (this.bowCharging && activePlay && this.getHeldItem() === BlockId.Bow) {
      this.bowCharge = Math.min(1, this.bowCharge + dt / 0.85);
    } else if (this.bowCharging) {
      this.bowCharging = false;
      this.bowCharge = 0;
    }

    const preStepVy = this.player.vy;
    if (this.ridingBoatId === null && this.ridingMinecartId === null && this.ridingHorseId === null) {
      const playerFlow = this.fluids.computeFlowVector(
        this.world,
        this.player.x,
        this.player.y + 0.35,
        this.player.z,
      );
      const sneakInput = activePlay && (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.virtualSneak);
      const autoJumpTrigger =
        activePlay &&
        shouldTriggerAutoJump({
          enabled: this.playerSettings.autoJump,
          onGround: this.player.onGround,
          flying: this.player.flying,
          sneaking: sneakInput,
          inWater: this.player.inWater,
          forwardInput: forward,
          x: this.player.x,
          y: this.player.y,
          z: this.player.z,
          yaw: this.player.yaw,
          isSolidAt: this.boundIsSolidAt,
        });
      stepPlayerPhysics(
        this.player,
        {
          forward,
          strafe,
          jumpHeld: activePlay && (this.keys.has('Space') || this.virtualJumpHeld || autoJumpTrigger),
          jumpJustPressed: activePlay && (this.jumpJustPressed || autoJumpTrigger),
          sprint:
            activePlay &&
            (this.keys.has('ShiftLeft') ||
              this.keys.has('ShiftRight') ||
              this.doubleTapSprint.active ||
              this.virtualSprint),
          sneak: sneakInput,
          creative: this.mode === 'creative',
          wearingElytra: isWearingElytra(this.armor),
          speedMultiplier: swiftnessMultiplier,
          fluidCurrent: playerFlow,
        },
        dt,
        (bx, by, bz) => this.world.getBlock(bx, by, bz),
      );
      if (prevOnGround && !this.player.onGround && this.player.vy > 2.5) {
        this.worldStats.jumps++;
      }
      if (
        (this.activeBeaconAura === 'jump_boost' || hasStatusEffect(this.statusEffects, 'jump_boost')) &&
        prevOnGround &&
        !this.player.onGround &&
        this.player.vy > 4.0
      ) {
        this.player.vy *= hasStatusEffect(this.statusEffects, 'jump_boost') ? 1.36 : 1.24;
      }
    }
    this.updateBoats(dt, forward, strafe, activePlay);
    this.updateMinecarts(dt, forward, activePlay);
    this.updateRidingHorse(dt, forward, strafe, activePlay);
    this.jumpJustPressed = false;
    const shieldEquipped =
      this.getHeldItem() === BlockId.Shield || this.offhandSlot?.id === BlockId.Shield;
    this.blockingWithShield =
      activePlay &&
      shieldEquipped &&
      (this.player.sneaking || (this.rightMouseHeld && !this.spyglassZooming));

    // Nether Portal & End Portal standing detection + seamless dimension warp
    if (this.portalCooldown > 0) {
      this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    }
    const feetBlock = this.world.getBlock(Math.floor(this.player.x), Math.floor(this.player.y + 0.3), Math.floor(this.player.z));
    const headBlock = this.world.getBlock(Math.floor(this.player.x), Math.floor(this.player.y + 1.3), Math.floor(this.player.z));
    const insideNetherPortal =
      activePlay && this.portalCooldown <= 0 && (feetBlock === BlockId.NetherPortal || headBlock === BlockId.NetherPortal);
    const insideEndPortal =
      activePlay && this.portalCooldown <= 0 && (feetBlock === BlockId.EndPortal || headBlock === BlockId.EndPortal);
    if (insideEndPortal) {
      this.portalTimer += dt;
      this.portalOverlay = Math.min(1, this.portalTimer / 0.45);
      if (Math.random() < dt * 22) {
        this.spawnParticles(this.player.x, this.player.y + 1.0, this.player.z, '#34d399', 2);
      }
      if (this.portalTimer >= 0.45) {
        this.switchDimension(this.dimension === 'end' ? 'overworld' : 'end');
        return;
      }
    } else if (insideNetherPortal) {
      this.portalTimer += dt;
      this.portalOverlay = Math.min(1, this.portalTimer / 1.45);
      if (Math.random() < dt * 16) {
        this.spawnParticles(this.player.x, this.player.y + 1.0, this.player.z, '#c084fc', 2);
      }
      if (this.portalTimer >= 1.45) {
        this.switchDimension(this.dimension === 'overworld' ? 'nether' : 'overworld');
        return;
      }
    } else {
      this.portalTimer = Math.max(0, this.portalTimer - dt * 2.5);
      this.portalOverlay = Math.max(0, this.portalOverlay - dt * 2.5);
    }

    const stepDist = Math.hypot(this.player.x - prevX, this.player.z - prevZ);
    if (this.appState === 'playing') {
      this.worldStats.playTimeSeconds += dt;
      if (stepDist > 0 && stepDist < 8) {
        this.worldStats.distanceWalked += stepDist;
      }
    }
    const underBlock = this.world.getBlock(
      Math.floor(this.player.x),
      Math.floor(this.player.y - 0.2),
      Math.floor(this.player.z),
    );
    const underSound = getItemDef(underBlock).sound;

    // Desert Pyramid Stone Pressure Plate TNT trap!
    if (this.pressurePlateCooldown > 0) {
      this.pressurePlateCooldown = Math.max(0, this.pressurePlateCooldown - dt);
    }
    if (
      activePlay &&
      this.pressurePlateCooldown <= 0 &&
      (feetBlock === BlockId.PressurePlate ||
        feetBlock === BlockId.PressurePlatePressed ||
        underBlock === BlockId.PressurePlate ||
        underBlock === BlockId.PressurePlatePressed)
    ) {
      const px = Math.floor(this.player.x);
      const py = Math.floor(this.player.y);
      const pz = Math.floor(this.player.z);
      let triggered = false;
      for (let dy = -2; dy <= 0; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (this.world.getBlock(px + dx, py + dy, pz + dz) === BlockId.TNT) {
              this.igniteTnt(px + dx, py + dy, pz + dz, 1.7 + Math.random() * 0.25);
              triggered = true;
            }
          }
        }
      }
      if (triggered) {
        this.pressurePlateCooldown = 4.0;
        this.unlockAdvancement('dungeon_raider');
        this.showToast('Сработала ловушка в пустынной пирамиде! Бегите!');
        this.emitHud(true);
      }
    }

    // Jump takeoff, landing impact, and water entry/exit audio foley
    if (activePlay) {
      if (prevOnGround && !this.player.onGround && !this.player.inWater && this.player.vy > 4.0) {
        this.sound.playJump(underSound);
      }
      const fallDist = Math.max(0, this.airPeakY - this.player.y);
      const moveSfx = getMovementSfxKind(
        this.wasOnGround,
        this.player.onGround,
        this.wasInWater,
        this.player.inWater,
        fallDist,
      );
      if (moveSfx === 'splash_enter') {
        this.sound.playWaterSplash(true);
      } else if (moveSfx === 'splash_exit') {
        this.sound.playWaterSplash(false);
      } else if (moveSfx === 'land_heavy') {
        this.sound.playLand(underSound, true);
      } else if (moveSfx === 'land_soft') {
        this.sound.playLand(underSound, false);
      }
    }
    this.wasOnGround = this.player.onGround;
    this.wasInWater = this.player.inWater;

    // Fall damage
    if (this.player.lastFallDamage > 0) {
      this.damagePlayer(this.player.lastFallDamage);
    }

    // Footsteps / swimming strokes audio + distance-synced viewmodel bob + sprint surface dust
    if (this.player.inWater && stepDist > 0.001) {
      this.walkBobPhase += stepDist * 1.8;
      this.swimStrokeDist += stepDist;
      if (this.swimStrokeDist >= 2.25) {
        this.swimStrokeDist = 0;
        this.sound.playSwimStroke();
      }
    } else if (this.player.onGround && stepDist > 0.001) {
      this.walkBobPhase += stepDist * 2.8;
      this.footstepDist += stepDist;
      const stride = this.player.sprinting ? 1.65 : this.player.sneaking ? 2.3 : 1.95;
      if (this.footstepDist >= stride) {
        this.footstepDist = 0;
        const isWetSurface =
          this.dimension === 'overworld' &&
          this.sky.weather === 'rain' &&
          this.sky.weatherBlend > 0.25 &&
          !this.lastPlayerSheltered;
        const hasArmorWorn = Boolean(
          this.armor.helmet || this.armor.chestplate || this.armor.leggings || this.armor.boots,
        );
        this.sound.playFootstep(
          underSound,
          this.player.sprinting,
          this.player.sneaking,
          isWetSurface,
          hasArmorWorn,
        );
        this.triggerAcousticVibration(
          this.player.x,
          this.player.y,
          this.player.z,
          this.player.sprinting ? 'sprint' : 'step',
        );
        if (this.player.sprinting && underBlock !== BlockId.Air && underBlock !== BlockId.Water) {
          this.particleSystem.emitFootstepDust(this.player.x, this.player.y, this.player.z, underBlock, 2);
        }
      }
    }

    // Survival hunger, natural regen, and underwater oxygen
    if (this.mode === 'survival' && activePlay) {
      const diffCfg = getDifficultyConfig(this.difficulty);
      if (diffCfg.hungerDrainMultiplier <= 0) {
        this.hunger = this.maxHunger;
        this.hungerDrainDist = 0;
      } else {
        this.hungerDrainDist += scaleHungerDrain(
          stepDist * (this.player.sprinting ? 1.8 : 0.7),
          this.difficulty,
        );
        if (this.hungerDrainDist >= 38) {
          this.hungerDrainDist = 0;
          this.hunger = Math.max(0, this.hunger - 1);
        }
      }

      const regenInterval =
        diffCfg.peacefulRegenIntervalSec > 0
          ? diffCfg.peacefulRegenIntervalSec
          : this.hunger >= 16
            ? 4.0
            : 0;
      if (regenInterval > 0 && this.hp < this.maxHp) {
        this.regenTimer += dt;
        if (this.regenTimer >= regenInterval) {
          this.regenTimer = 0;
          this.hp = Math.min(this.maxHp, this.hp + 1);
        }
      } else {
        this.regenTimer = 0;
      }

      if (this.player.headInWater) {
        if (hasStatusEffect(this.statusEffects, 'conduit_power')) {
          this.oxygen = this.maxOxygen;
        } else {
          this.oxygen = Math.max(0, this.oxygen - dt * 1.25);
          if (this.oxygen <= 0) {
            this.regenTimer += dt;
            if (this.regenTimer >= 1.2) {
              this.regenTimer = 0;
              this.damagePlayer(2, true);
            }
          }
        }
      } else {
        this.oxygen = Math.min(this.maxOxygen, this.oxygen + dt * 3.5);
      }

      // Lava contact & lingering fire afterburn (cannot be bypassed by holding Jump; mitigated by Fire Resistance)
      const lavaRes = stepLavaBurnDamage(this.lavaBurnState, {
        dt,
        inLava: this.player.inLava,
        inWater: this.player.inWater,
        fireResistant: hasStatusEffect(this.statusEffects, 'fire_resistance'),
      });
      if (lavaRes.damage > 0) {
        this.damagePlayer(lavaRes.damage, true);
      }
      if (lavaRes.emitEmbers) {
        this.spawnParticles(this.player.x, this.player.y + 0.85, this.player.z, '#ff6b00', lavaRes.source === 'lava' ? 8 : 4);
      }
    }

    // Active Potion Status Effects & Crop Growth ticks
    if (this.statusEffects.length > 0 && activePlay) {
      this.statusEffects = tickStatusEffects(this.statusEffects, dt);
      if (hasStatusEffect(this.statusEffects, 'regeneration') && this.hp < this.maxHp) {
        this.regenEffectAccum += dt;
        if (this.regenEffectAccum >= 1.6) {
          this.regenEffectAccum = 0;
          this.hp = Math.min(this.maxHp, this.hp + 1);
        }
      } else {
        this.regenEffectAccum = 0;
      }
    }
    if (activePlay) {
      this.tickNearbyCrops(dt);
    }

    // Camera position (1st or 3rd person with collision pull-in), smooth sneak/step-up glide, sprint FOV & trauma shake
    const baseFov =
      this.photoFovOverride !== null
        ? this.photoFovOverride
        : computeEffectiveBaseFov(this.playerSettings.fov, this.camera.aspect);
    const justLandedImpact = !prevOnGround && this.player.onGround && !this.player.inWater;
    const camFeel = stepCameraFeel(this.cameraFeel, {
      dt,
      justLanded: justLandedImpact,
      impactSpeed: Math.max(0, -preStepVy),
      strafe,
      sprinting: this.player.sprinting,
      gliding: this.player.gliding,
      underwater: this.player.headInWater,
      spyglassZooming: this.spyglassZooming,
      quickZooming: this.quickZooming,
      baseFov,
      sneaking: this.player.sneaking,
      stepUpDelta: this.player.lastStepUpDelta ?? 0,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
    });
    const effectiveEyeHeight = PLAYER_EYE_HEIGHT + camFeel.eyeDipOffset;

    const shake = this.cameraTrauma * this.cameraTrauma;
    const shakeX = (Math.random() - 0.5) * shake * 0.16;
    const shakeY = (Math.random() - 0.5) * shake * 0.16;

    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.player.yaw;
    this.camera.rotation.x = this.player.pitch;
    this.camera.rotation.z = this.cameraView === 'first' ? camFeel.cameraRollRad : 0;

    if (this.dimension === 'overworld') {
      this.ultraModels.update(dt);
    }

    if (this.geoProfile && this.dimension === 'overworld') {
      this.geoMarkers.update(dt);
      const discovered = findDiscoverableGeoPlace(
        this.geoProfile.places,
        this.geoDiscoveredIds,
        this.player.x,
        this.player.z,
      );
      if (discovered) {
        this.geoDiscoveredIds.add(discovered.id);
        this.geoMarkers.markPlaceDiscovered(discovered.id);
        this.sound.playAdvancement();
        this.showToast(
          `Открыто место: ${discovered.name} (${this.geoDiscoveredIds.size}/${this.geoProfile.places.length})`,
        );
      }
      if (this.geoAerialTourActive && (Math.abs(forward) > 0.05 || Math.abs(strafe) > 0.05)) {
        this.geoAerialTourActive = false;
        this.geoAerialTourCaption = null;
      }
    }

    if (this.geoAerialTourActive && this.geoAerialTourStops.length > 0 && this.dimension === 'overworld') {
      this.geoAerialTourTime += dt;
      const stopDur = 5.5;
      const total = this.geoAerialTourStops.length;
      const seg = Math.floor(this.geoAerialTourTime / stopDur) % total;
      const nextSeg = (seg + 1) % total;
      const tRaw = (this.geoAerialTourTime % stopDur) / stopDur;
      const tSmooth = tRaw * tRaw * (3 - 2 * tRaw);
      const a = this.geoAerialTourStops[seg];
      const b = this.geoAerialTourStops[nextSeg];
      const camX = THREE.MathUtils.lerp(a.x, b.x, tSmooth);
      const camZ = THREE.MathUtils.lerp(a.z, b.z, tSmooth);
      const groundAtCam = this.overworldWorld.getSurfaceHeightAt(Math.round(camX), Math.round(camZ));
      const camY = Math.max(groundAtCam + 12, SEA_LEVEL + 16) + THREE.MathUtils.lerp(a.yOffset, b.yOffset, tSmooth) * 0.45;
      const lookX = THREE.MathUtils.lerp(a.lookX, b.lookX, tSmooth);
      const lookZ = THREE.MathUtils.lerp(a.lookZ, b.lookZ, tSmooth);
      const lookY = this.overworldWorld.getSurfaceHeightAt(Math.round(lookX), Math.round(lookZ)) + 4;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(lookX, lookY, lookZ);
      this.viewmodelGroup.visible = false;
      this.avatar.group.visible = false;
      this.geoAerialTourCaption = a.caption;
    } else if (this.cameraView === 'third') {
      this.camera.getWorldDirection(_camDir);
      let pullDist = 3.8;
      // Step backward from player's eyes so 3rd-person camera never clips inside solid walls
      for (let d = 0.5; d <= 3.8; d += 0.25) {
        const cx = this.player.x - _camDir.x * d;
        const cy = this.player.y + effectiveEyeHeight - _camDir.y * d + 0.25;
        const cz = this.player.z - _camDir.z * d;
        if (isBlockSolid(this.world.getBlock(Math.floor(cx), Math.floor(cy), Math.floor(cz)))) {
          pullDist = Math.max(0.65, d - 0.35);
          break;
        }
      }
      this.camera.position.set(
        this.player.x - _camDir.x * pullDist + shakeX,
        this.player.y + effectiveEyeHeight - _camDir.y * pullDist + 0.25 + shakeY,
        this.player.z - _camDir.z * pullDist,
      );
      this.viewmodelGroup.visible = false;
      this.avatar.group.visible = true;
    } else {
      this.camera.position.set(this.player.x + shakeX, this.player.y + effectiveEyeHeight + shakeY, this.player.z);
      this.viewmodelGroup.visible =
        !this.spyglassZooming && !this.quickZooming && this.photoFovOverride === null;
      this.avatar.group.visible = false;
    }

    if (Math.abs(this.camera.fov - camFeel.targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, camFeel.targetFov, camFeel.fovDampRate, dt);
      this.camera.updateProjectionMatrix();
    }

    // Animate first-person viewmodel & third-person Steve avatar (with crisp hotbar equip spring dip!)
    this.updateHeldViewmodel();
    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    const swingAngle = Math.sin((this.swingTimer / 0.24) * Math.PI) * 0.72;
    const bobX = Math.cos(this.walkBobPhase) * 0.022;
    const bobY = Math.abs(Math.sin(this.walkBobPhase)) * 0.028;
    const portraitOffsetX = this.camera.aspect < 1 ? -0.26 : 0;
    const portraitOffsetY = this.camera.aspect < 1 ? 0.08 : 0;
    this.viewmodelGroup.position.set(
      portraitOffsetX + bobX + camFeel.viewmodelSwayX,
      portraitOffsetY - bobY + camFeel.viewmodelEquipYOffset + camFeel.viewmodelSwayY,
      -swingAngle * 0.18,
    );
    this.viewmodelGroup.rotation.set(-swingAngle * 0.85, swingAngle * 0.35 + camFeel.viewmodelSwayX * 1.4, 0);

    if (this.avatar.group.visible) {
      this.avatar.group.position.set(this.player.x, this.player.y, this.player.z);
      this.avatar.group.rotation.y = this.player.yaw;
      this.avatar.head.rotation.x = this.player.pitch * 0.75;
      this.avatar.setGliding(this.player.gliding);
      const limbSwing = stepDist > 0.002 ? Math.sin(this.walkBobPhase) * 0.65 : 0;
      this.avatar.leftLeg.rotation.x = limbSwing;
      this.avatar.rightLeg.rotation.x = -limbSwing;
      this.avatar.leftArm.rotation.x = -limbSwing * 0.8;
      this.avatar.rightArm.rotation.x = limbSwing * 0.8 + swingAngle * 1.4;
    }

    // Zero-GC Voxel raycast from player eye line
    const voxelReach = 5.5;
    this.camera.getWorldDirection(_camDir);
    this.currentTarget = raycastVoxelInto(
      this.rayHitScratch,
      this.player.x,
      this.player.y + effectiveEyeHeight,
      this.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      voxelReach,
      this.boundGetBlock,
    )
      ? this.rayHitScratch
      : null;

    // Live Target Mob Inspector (shows aimed or recently struck mob's name & HP bar on HUD)
    if (activePlay) {
      let inspected = this.mobs.hitTestRay(
        this.player.x,
        this.player.y + effectiveEyeHeight,
        this.player.z,
        _camDir.x,
        _camDir.y,
        _camDir.z,
        9.0,
      );
      if (!inspected && this.lastHitMobId !== null && this.lastHitMobTimer > 0) {
        inspected =
          this.mobs.mobs.find((m) => m.id === this.lastHitMobId && !m.dead && m.dyingTimer <= 0) ?? null;
      }
      if (inspected && inspected.kind !== 'wither_boss' && inspected.kind !== 'warden') {
        const dist = Math.hypot(
          inspected.x - this.player.x,
          inspected.y - this.player.y,
          inspected.z - this.player.z,
        );
        this.targetMobInfo = {
          id: inspected.id,
          kind: inspected.kind,
          name: tMob(inspected.kind),
          hp: Math.max(0, Math.ceil(inspected.hp)),
          maxHp: inspected.maxHp,
          hostile: inspected.hostile && !inspected.tamed,
          tamed: inspected.tamed,
          isBaby: inspected.isBaby,
          distance: Math.round(dist * 10) / 10,
        };
      } else {
        this.targetMobInfo = null;
      }
    } else {
      this.targetMobInfo = null;
    }

    if (this.currentTarget && activePlay) {
      this.highlightBox.position.set(this.currentTarget.x + 0.5, this.currentTarget.y + 0.5, this.currentTarget.z + 0.5);
      const boxMat = this.highlightBox.material as THREE.LineBasicMaterial;
      boxMat.color.setHex(isInteractiveBlock(this.currentTarget.blockId) ? 0xffe066 : 0x111111);
      boxMat.opacity = isInteractiveBlock(this.currentTarget.blockId) ? 0.92 : 0.75;
      this.highlightBox.visible = true;
    } else {
      this.highlightBox.visible = false;
    }

    // Handle mining & placement
    if (activePlay) {
      this.updateMining(dt);
      if (this.rightMouseJustPressed) {
        this.rightMouseJustPressed = false;
        this.handleRightClickAction();
      }
    }

    // Update sky/Nether/End atmosphere, Neo 2.0 shaderpack post-processing & biome particles, weather, torch light, etc.
    const currentBiome = this.world.getBiomeAt(Math.floor(this.player.x), Math.floor(this.player.z));
    stepNeoCombat(this.neoCombat, dt);
    if (this.biomeBannerTimer > 0) {
      this.biomeBannerTimer = Math.max(0, this.biomeBannerTimer - dt);
      if (this.biomeBannerTimer === 0) {
        this.biomeBannerRu = null;
      }
    }
    if (activePlay) {
      if (this.lastVisitedBiome === null) {
        this.lastVisitedBiome = currentBiome;
        this.biomesVisited.add(currentBiome);
      } else if (currentBiome !== this.lastVisitedBiome) {
        this.lastVisitedBiome = currentBiome;
        const isNewDiscovery = !this.biomesVisited.has(currentBiome);
        this.biomesVisited.add(currentBiome);
        if (isNewDiscovery) {
          this.biomeBannerRu = tBiome(currentBiome);
          this.biomeBannerTimer = 3.2;
        }
      }
      this.neoJournalCheckAccum += dt;
      if (this.neoJournalCheckAccum >= 1.5) {
        this.neoJournalCheckAccum = 0;
        this.checkNeoJournalCompletions();
      }
    }
    this.sky.update(
      dt,
      this.player.x,
      this.player.y,
      this.player.z,
      this.player.headInWater,
      currentBiome,
      this.dimension,
      this.gameRules.doDaylightCycle,
      this.gameRules.doWeatherCycle,
    );
    if (hasStatusEffect(this.statusEffects, 'night_vision')) {
      this.sky.hemiLight.intensity = Math.max(this.sky.hemiLight.intensity, 1.38);
    }
    this.updateShaderPackAndAtmosphere(dt, this.player.x, this.player.y, this.player.z, currentBiome, this.player.headInWater);
    const weatherResult = this.weatherSystem.update(
      dt,
      this.dimension !== 'overworld' ? 'clear' : this.sky.weather,
      this.dimension !== 'overworld' ? 0 : this.sky.weatherBlend,
      currentBiome,
      this.player.headInWater,
      this.sky.daylight,
      this.player.x,
      this.player.y,
      this.player.z,
      this.camera,
      this.getPrecipitationSurfaceY,
    );
    this.updateDynamicLight(dt);
    this.updatePrimedTnts(dt);
    this.updateArrows(dt);
    this.updateBeacons(dt, activePlay);
    this.updateCampfires(dt);
    this.updateJukebox(dt);
    if (activePlay) {
      const playerRoofY = this.getPrecipitationSurfaceY(Math.floor(this.player.x), Math.floor(this.player.z));
      const sheltered = this.dimension !== 'overworld' || playerRoofY > this.player.y + 1.8;
      this.lastPlayerSheltered = sheltered;
      const headY = this.player.y + PLAYER_EYE_HEIGHT;
      const spatialListener = {
        x: this.player.x,
        y: headY,
        z: this.player.z,
        yaw: this.player.yaw,
      };
      this.sound.updateListenerTransform(
        this.player.x,
        headY,
        this.player.z,
        this.player.yaw,
        this.player.pitch,
      );

      this.acousticProbeAccum += dt;
      if (this.acousticProbeAccum >= 0.25) {
        this.acousticProbeAccum = 0;
        this.cachedAcousticProfile = probeVoxelAcoustics(
          this.player.x,
          headY,
          this.player.z,
          this.dimension,
          this.player.headInWater,
          this.boundGetBlock,
        );
        this.cachedWorldEmitters = scanNearbyWorldEmitters(
          this.player.x,
          this.player.y + 0.5,
          this.player.z,
          this.boundGetBlock,
          7,
        );
      }

      const weatherInt = this.dimension !== 'overworld' ? 0 : this.sky.weatherBlend;
      this.sound.updateEnvironment(dt, {
        biome: currentBiome,
        weather: weatherResult.mode,
        weatherIntensity: weatherInt,
        isNight: this.dimension !== 'overworld' ? true : this.sky.isNight(),
        underwater: this.player.headInWater,
        sheltered,
        altitude: this.player.y,
      });
      this.sound.updateAcoustics(
        dt,
        this.cachedAcousticProfile,
        this.cachedWorldEmitters,
        weatherResult.mode === 'rain' ? weatherInt : 0,
        spatialListener,
        this.boundGetBlock,
      );

      // Periodic 3D HRTF Living Mob Voices from nearby mobs (occluded by walls + live cave/room reverb!)
      if (this.sound.isSound2Enabled() && this.mobs.mobs.length > 0) {
        this.mobVoiceTimer -= dt;
        if (this.mobVoiceTimer <= 0) {
          this.mobVoiceTimer = 3.2 + Math.random() * 3.6;
          const nearby: typeof this.mobs.mobs = [];
          for (let i = 0; i < this.mobs.mobs.length; i++) {
            const m = this.mobs.mobs[i];
            if (m.dead || m.dyingTimer > 0) continue;
            const dSq =
              (m.x - this.player.x) ** 2 +
              (m.y - this.player.y) ** 2 +
              (m.z - this.player.z) ** 2;
            if (dSq <= 18 * 18) nearby.push(m);
          }
          if (nearby.length > 0) {
            const pick = nearby[Math.floor(Math.random() * nearby.length)];
            this.sound.playSpatial(
              spatialListener,
              { x: pick.x, y: pick.y + 1.0, z: pick.z },
              20,
              () => this.sound.playMobVoice(pick.kind),
              this.boundGetBlock,
            );
          }
        }
      }
    } else {
      this.sound.silenceAmbient();
    }
    this.streamChunks();

    this.camera.getWorldDirection(_camDir);
    const peacefulMode = !getDifficultyConfig(this.difficulty).hostilesAllowed;
    const mobResult = this.mobs.update(
      dt,
      this.world,
      this.player.x,
      this.player.y,
      this.player.z,
      this.dimension !== 'overworld' ? true : this.sky.isNight(),
      this.mode === 'creative',
      { x: _camDir.x, y: _camDir.y, z: _camDir.z },
      peacefulMode,
      this.gameRules.doMobSpawning,
    );
    const mobListener = {
      x: this.player.x,
      y: this.player.y + PLAYER_EYE_HEIGHT,
      z: this.player.z,
      yaw: this.player.yaw,
    };
    this.activeBoss = mobResult.activeBoss;
    if (mobResult.creeperHiss) this.sound.playCreeperHiss();
    if (mobResult.endermanScreamed) {
      this.sound.playEndermanScream();
      this.showToast('Вы разозлили Эндермена!');
    }
    if (mobResult.endermanTeleports.length > 0) {
      const firstTp = mobResult.endermanTeleports[0];
      this.sound.playSpatial(
        mobListener,
        { x: firstTp.toX, y: firstTp.toY + 1.4, z: firstTp.toZ },
        28,
        () => this.sound.playEndermanTeleport(),
        this.boundGetBlock,
      );
      for (const tp of mobResult.endermanTeleports) {
        this.spawnParticles(tp.fromX, tp.fromY + 1.4, tp.fromZ, '#c084fc', 12);
        this.spawnParticles(tp.toX, tp.toY + 1.4, tp.toZ, '#e879f9', 14);
      }
    }
    if (mobResult.firedArrows.length > 0) {
      const firstShot = mobResult.firedArrows[0];
      this.sound.playSpatial(
        mobListener,
        { x: firstShot.x, y: firstShot.y, z: firstShot.z },
        28,
        () => this.sound.playBowShoot(),
        this.boundGetBlock,
      );
      for (const shot of mobResult.firedArrows) {
        this.spawnArrow(
          shot.x,
          shot.y,
          shot.z,
          shot.vx,
          shot.vy,
          shot.vz,
          'mob',
          shot.isFireball ? 'fireball' : 'arrow',
          shot.isFireball ? 5 : 3,
        );
      }
    }
    if (mobResult.explosionAt) {
      this.detonateExplosion(mobResult.explosionAt.x, mobResult.explosionAt.y, mobResult.explosionAt.z, 3.2);
    }
    if (mobResult.wardenSonicBoom) {
      this.sound.playSpatial(
        mobListener,
        {
          x: mobResult.wardenSonicBoom.x,
          y: mobResult.wardenSonicBoom.y,
          z: mobResult.wardenSonicBoom.z,
        },
        36,
        () => this.sound.playWardenSonicBoom(),
        this.boundGetBlock,
      );
      this.spawnParticles(mobResult.wardenSonicBoom.x, mobResult.wardenSonicBoom.y, mobResult.wardenSonicBoom.z, '#22d3ee', 20);
      this.spawnParticles(this.player.x, this.player.y + 1.2, this.player.z, '#06b6d4', 18);
      this.darknessPulse = Math.max(this.darknessPulse, 0.88);
    }
    if (mobResult.nearWarden) {
      this.darknessPulse = Math.min(1, this.darknessPulse + dt * 0.85);
    } else if (this.darknessPulse > 0) {
      this.darknessPulse = Math.max(0, this.darknessPulse - dt * 0.45);
    }
    if (mobResult.nearDolphin && this.player.inWater) {
      this.statusEffects = upsertStatusEffect(this.statusEffects, 'swiftness', 6);
    }
    if (this.totemFlash > 0) {
      this.totemFlash = Math.max(0, this.totemFlash - dt * 0.72);
    }
    if (mobResult.playerDamage > 0) {
      this.damagePlayer(mobResult.playerDamage, false, true);
    }
    if (mobResult.slainByEnvironment.length > 0) {
      for (const slain of mobResult.slainByEnvironment) {
        this.handleMobKilled(slain);
      }
    }

    // Periodic Conduit aura scan & Hopper auto-vacuum into chests
    if (activePlay) {
      this.conduitCheckAccum += dt;
      if (this.conduitCheckAccum >= 2.0) {
        this.conduitCheckAccum = 0;
        let foundConduit = false;
        const px = Math.floor(this.player.x);
        const py = Math.floor(this.player.y);
        const pz = Math.floor(this.player.z);
        for (let dy = -6; dy <= 6 && !foundConduit; dy += 2) {
          for (let dz = -8; dz <= 8 && !foundConduit; dz += 2) {
            for (let dx = -8; dx <= 8 && !foundConduit; dx += 2) {
              if (this.world.getBlock(px + dx, py + dy, pz + dz) === BlockId.Conduit) {
                const power = computeConduitPower(this.boundGetBlock, px + dx, py + dy, pz + dz);
                if (power.active) {
                  foundConduit = true;
                  this.statusEffects = upsertStatusEffect(this.statusEffects, 'conduit_power', 12);
                }
              }
            }
          }
        }
        this.conduitActive = foundConduit;
      }

      // Hopper item vacuum: any drop resting on top of a Hopper is sucked into adjacent Chest or player inventory
      this.hopperAccum += dt;
      if (this.hopperAccum >= 0.45 && this.dropSystem.items.length > 0) {
        this.hopperAccum = 0;
        for (let di = this.dropSystem.items.length - 1; di >= 0; di--) {
          const drop = this.dropSystem.items[di];
          if (drop.pickingUp) continue;
          const bx = Math.floor(drop.x);
          const by = Math.floor(drop.y - 0.15);
          const bz = Math.floor(drop.z);
          if (this.world.getBlock(bx, by, bz) === BlockId.Hopper) {
            // Check below or adjacent chest
            const dirs: Array<[number, number, number]> = [
              [0, -1, 0],
              [1, 0, 0],
              [-1, 0, 0],
              [0, 0, 1],
              [0, 0, -1],
            ];
            let stored = false;
            for (const [ox, oy, oz] of dirs) {
              if (this.world.getBlock(bx + ox, by + oy, bz + oz) === BlockId.Chest) {
                const chestSlots = getOrCreateChestSlots(this.chestStorages, bx + ox, by + oy, bz + oz, false);
                const added = addItemToInventory(chestSlots, drop.id, drop.count);
                if (added > 0) {
                  stored = true;
                  break;
                }
              }
            }
            if (stored) {
              this.spawnParticles(bx + 0.5, by + 0.9, bz + 0.5, '#94a3b8', 5);
              this.removeDropAt(di);
            }
          }
        }
      }
    }

    // Real-time Cloud Multiplayer pose sync & smooth 3D remote avatar animation
    if (this.mpConnected && this.multiplayer) {
      this.multiplayer.sendPose(
        dt,
        this.dimension,
        this.player.x,
        this.player.y,
        this.player.z,
        this.player.yaw,
        this.player.pitch,
        this.getHeldItem(),
        this.player.sneaking,
        this.swingTimer > 0,
        this.player.gliding,
      );
      this.multiplayer.updateAvatars(dt, this.dimension);
    }

    this.updateEndDimensionAndProjectiles(dt, activePlay);
    this.updateParticles(dt);
    this.updateDrops(dt);
    this.stepFluidsAndRedstone(dt);

    // Throttle React HUD updates to <= 10Hz
    this.hudSyncAccum += dt;
    if (this.hudSyncAccum >= 0.1) {
      this.hudSyncAccum = 0;
      this.emitHud(false);
    }
  }

  private updateShaderPackAndAtmosphere(
    dt: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    biome: BiomeType,
    underwater: boolean,
  ): void {
    const rawParams = computeShaderPackParams({
      enabled: this.shaderPackEnabled,
      mode: this.shaderMode,
      quality: this.graphicsQuality,
      dimension: this.dimension,
      daylight: this.sky.daylight,
      twilight: this.sky.twilight,
      weatherBlend: this.dimension === 'overworld' ? this.sky.weatherBlend : 0,
      underwater,
    });
    const params = applyColorGradeToShaderParams(rawParams, this.colorGrade);

    this.shaderPackUniform.value = params.enabled ? 1.0 : 0.0;
    this.vibrantStrengthUniform.value = params.vibrantStrength;
    this.v2StrengthUniform.value = params.v2Strength;
    this.pomDepthUniform.value = params.pomDepth * (this.textures4kReady ? 1.0 : 0.42);
    this.skyBounceUniform.value = params.skyBounceStrength;
    this.aerialScatterUniform.value = params.aerialScatter;
    this.pixelSpecularUniform.value = params.pixelSpecularStrength;
    this.waterReflectionUniform.value = params.waterReflectionStrength;
    this.causticsIntensityUniform.value = params.causticsIntensity;
    this.underwaterUniform.value = params.underwaterGrade;

    this.sky.getSkyColors(
      this.skyZenithColorUniform.value,
      this.skyHorizonColorUniform.value,
      this.sunGlowColorUniform.value,
    );
    const effectivePrecip: 'none' | 'rain' | 'snow' =
      this.sky.weather === 'rain'
        ? biome === 'Snowy Peaks'
          ? 'snow'
          : biome === 'Desert'
            ? 'none'
            : 'rain'
        : this.sky.weather === 'snow'
          ? 'snow'
          : 'none';
    this.wetnessUniform.value = computeSurfaceWetness(
      this.dimension === 'overworld' ? this.sky.weatherBlend : 0,
      effectivePrecip,
      this.dimension,
    );
    this.opaqueMaterial.emissiveIntensity = params.emissiveBoost;
    this.cutoutMaterial.emissiveIntensity = params.enabled ? Math.min(2.0, params.emissiveBoost * 0.88) : 1.05;
    this.sky.setShaderPackState(params.enabled, params.sunDiskHdrScale, params.vibrantStrength, params.neoStrength);

    // Project Sun direction into screen UV space for radial Volumetric God Rays & Foliage SSS
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_camDir);
    this.sky.getSunDirection(_sunDirScratch);
    this.sunDirUniform.value.copy(_sunDirScratch);
    const rayAlign = computeGodRayAlignment(_camDir, _sunDirScratch, params.godRaysBaseStrength);

    _sunProjScratch
      .copy(this.camera.position)
      .addScaledVector(_sunDirScratch, 460)
      .project(this.camera);
    const sunScreenX = _sunProjScratch.x * 0.5 + 0.5;
    const sunScreenY = _sunProjScratch.y * 0.5 + 0.5;
    const sunInFront = _sunProjScratch.z < 1.0;

    this.postPipeline.update(
      params,
      sunScreenX,
      sunScreenY,
      sunInFront ? rayAlign.strength : 0,
      this.waterTimeUniform.value,
    );

    const qualityCfg = getGraphicsPresetConfig(this.graphicsQuality);
    this.atmosphereParticles.update(
      dt,
      params.enabled && !qualityCfg.disableAtmosphereParticles,
      this.dimension,
      biome,
      this.sky.daylight,
      this.sky.twilight,
      this.dimension === 'overworld' ? this.sky.weatherBlend : 0,
      underwater,
      anchorX,
      anchorY,
      anchorZ,
      this.renderer.getPixelRatio(),
    );
  }

  private emitHud(immediate: boolean): void {
    const miningProgress =
      this.miningBlockKey && Number.isFinite(this.miningDuration) && this.miningDuration > 0
        ? Math.min(1, this.miningElapsed / this.miningDuration)
        : 0;

    const rx = Math.round(this.player.x);
    const ry = Math.round(this.player.y);
    const rz = Math.round(this.player.z);
    const headingDeg = computeHeadingDegrees(this.player.yaw);
    const facing = getCardinalDirection(this.player.yaw);
    const biome = this.world.getBiomeAt(Math.floor(this.player.x), Math.floor(this.player.z));
    const timeLabel = this.sky.getTimeLabel();
    const hpR = Math.round(this.hp);
    const hungerR = Math.round(this.hunger);
    const oxyR = Math.round(this.oxygen);
    const bowCharge = this.bowCharging ? this.bowCharge : 0;
    const attackCharge = Math.max(0, 1 - this.attackCooldown / 0.55);
    const horseJump = this.horseSystem.activeJumpCharge;
    const targetBlockSig = this.currentTarget
      ? `${this.currentTarget.blockId}@${this.currentTarget.x},${this.currentTarget.y},${this.currentTarget.z}`
      : '0';
    const bossSig = this.activeBoss ? `${this.activeBoss.name}:${this.activeBoss.hp}` : '';
    const targetMobSig = this.targetMobInfo ? `${this.targetMobInfo.id}:${this.targetMobInfo.hp}` : '';
    const hitMarkerSig = this.hitMarkerTimer > 0.01 ? `${Math.round(this.hitMarkerTimer * 25)}:${this.hitMarkerCrit ? 1 : 0}` : '';
    const effectsSig =
      this.statusEffects.length > 0
        ? this.statusEffects.map((e) => `${e.id}:${Math.ceil(e.remainingSec)}`).join(',')
        : '';

    const ultraSnap = this.getUltraAssetStatus();
    const sig = `${this.appState}|${this.mode}|${this.difficulty}|${this.dimension}|${this.shaderMode}|${this.colorGrade}|${this.handheldLightLabel}|${this.neoCombat.streak}:${this.neoCombat.bestStreak}|${this.structuresBuilt}|${this.biomesVisited.size}|${this.biomeBannerRu ?? ''}|${rx},${ry},${rz}|${Math.round(headingDeg)}|${biome}|${timeLabel}|${this.sky.weather}|${this.sky.dayCount}|${hpR}|${hungerR}|${oxyR}|${targetBlockSig}|${Math.round(miningProgress * 50)}|${Math.round(bowCharge * 50)}|${Math.round(attackCharge * 50)}|${Math.round(this.damageFlash * 25)}|${Math.round(this.portalOverlay * 25)}|${Math.round(this.totemFlash * 20)}|${Math.round(this.darknessPulse * 20)}|${this.raid.active ? `${this.raid.wave}:${this.raid.remainingInWave}` : ''}|${this.chatOpen ? 1 : 0}:${this.chatMessages.length}|${this.mpConnected ? 1 : 0}:${this.mpPlayers.length}|${Math.round(horseJump * 50)}|${this.player.flying ? 1 : 0}${this.player.gliding ? 1 : 0}${this.player.headInWater ? 1 : 0}${this.player.inLava ? 1 : 0}${this.blockingWithShield ? 1 : 0}${this.spyglassZooming ? 1 : 0}${this.quickZooming ? 1 : 0}|${this.ridingBoatId ?? ''}:${this.ridingHorseId ?? ''}:${this.ridingMinecartId ?? ''}|${bossSig}|${targetMobSig}|${hitMarkerSig}|${effectsSig}|${this.pickupFeed.length}|${this.toastMessage ?? ''}|${this.activeBeaconAura ?? ''}|${this.unlockedAdvancements.size}|${this.lastReportedFps}|${this.backendInfo.kind}|${this.geoDiscoveredIds.size}|${this.geoTrackedPlaceId ?? ''}|${this.geoAerialTourActive ? this.geoAerialTourCaption ?? '1' : '0'}|${ultraSnap.textures4kEnabled ? 1 : 0}${ultraSnap.textures4kReady ? 1 : 0}${ultraSnap.modelsEnabled ? 1 : 0}:${ultraSnap.modelsLoaded}:${ultraSnap.flacEnabled ? 1 : 0}:${ultraSnap.flacLoaded}`;

    // Skip React re-render completely on periodic 10Hz ticks when zero visible HUD fields changed!
    if (!immediate && sig === this.lastHudSignature) {
      return;
    }
    this.lastHudSignature = sig;

    const targetHint = this.currentTarget
      ? getBlockInteractionHint(
          this.currentTarget.blockId,
          this.sky.isNight() || timeLabel === 'Sunset',
          this.openedChests.has(`${this.currentTarget.x},${this.currentTarget.y},${this.currentTarget.z}`),
        )
      : null;

    const armorTotals = computeArmorTotals(this.armor);

    const activeChestRaw = this.activeChestKey ? this.chestStorages.get(this.activeChestKey) ?? null : null;
    const activeBeaconInfo = this.activeBeaconPos
      ? {
          x: this.activeBeaconPos.x,
          y: this.activeBeaconPos.y,
          z: this.activeBeaconPos.z,
          tier: computeBeaconPyramidTier(
            this.boundGetBlock,
            this.activeBeaconPos.x,
            this.activeBeaconPos.y,
            this.activeBeaconPos.z,
          ),
          skyClear: hasBeaconSkyAccess(
            this.boundGetBlock,
            this.activeBeaconPos.x,
            this.activeBeaconPos.y,
            this.activeBeaconPos.z,
          ),
          effect: this.beaconSystem.getEffectAt(
            this.activeBeaconPos.x,
            this.activeBeaconPos.y,
            this.activeBeaconPos.z,
          ),
        }
      : null;
    const nowPlayingInfo = this.campfireJukebox.activeJukebox
      ? getMusicDiscInfo(this.campfireJukebox.activeJukebox.discId)
      : null;

    this.onHudUpdate({
      appState: this.appState,
      mode: this.mode,
      difficulty: this.difficulty,
      worldPreset: this.worldPreset,
      dimension: this.dimension,
      graphicsQuality: this.graphicsQuality,
      shaderPackEnabled: this.shaderPackEnabled,
      shaderMode: this.shaderMode,
      colorGrade: this.colorGrade,
      handheldLightLabel: this.handheldLightLabel,
      comboStreak: this.neoCombat.streak,
      comboBestStreak: this.neoCombat.bestStreak,
      comboLastCrit: this.neoCombat.lastCrit,
      structuresBuilt: this.structuresBuilt,
      biomesVisitedCount: this.biomesVisited.size,
      biomeBannerRu: this.biomeBannerRu,
      seed: this.world.seed,
      hp: hpR,
      maxHp: this.maxHp,
      hunger: Math.round(this.hunger),
      maxHunger: this.maxHunger,
      oxygen: Math.round(this.oxygen),
      maxOxygen: this.maxOxygen,
      armor: { ...this.armor },
      armorDefense: armorTotals.defense,
      maxArmorDefense: MAX_ARMOR_DEFENSE,
      armorToughness: armorTotals.toughness,
      maxArmorToughness: MAX_ARMOR_TOUGHNESS,
      xpLevel: this.xpLevel,
      xpProgress: this.xpProgress,
      selectedSlot: this.selectedSlot,
      inventory: this.inventory.map((s) =>
        s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null,
      ),
      offhandSlot: this.offhandSlot
        ? {
            ...this.offhandSlot,
            enchants: this.offhandSlot.enchants ? { ...this.offhandSlot.enchants } : undefined,
          }
        : null,
      x: rx,
      y: ry,
      z: rz,
      facing,
      headingDeg,
      biome,
      timeLabel,
      timeOfDay: this.sky.timeOfDay,
      weather: this.sky.weather,
      cameraView: this.cameraView,
      dayCount: this.sky.dayCount,
      flying: this.player.flying,
      gliding: this.player.gliding,
      underwater: this.player.headInWater,
      inLava: this.player.inLava,
      blockingWithShield: this.blockingWithShield,
      ridingBoat: this.ridingBoatId !== null,
      ridingHorse: this.horseSystem.isRiding,
      ridingMinecart: this.ridingMinecartId !== null,
      horseJumpCharge: this.horseSystem.activeJumpCharge,
      spyglassZooming: this.spyglassZooming,
      quickZooming: this.quickZooming,
      nowPlayingDisc: nowPlayingInfo ? `${nowPlayingInfo.title} — ${nowPlayingInfo.subtitle}` : null,
      activeBeacon: activeBeaconInfo,
      beaconEffect: this.activeBeaconAura,
      bowCharge: this.bowCharging ? this.bowCharge : 0,
      attackCharge: Math.max(0, 1 - this.attackCooldown / 0.55),
      portalOverlay: this.portalOverlay,
      activeBoss: this.activeBoss,
      targetMob: this.targetMobInfo ? { ...this.targetMobInfo } : null,
      hitMarker: Math.min(1, this.hitMarkerTimer / 0.24),
      hitMarkerCrit: this.hitMarkerCrit,
      statusEffects: this.statusEffects.map((e) => ({ ...e })),
      activeChestSlots: activeChestRaw
        ? activeChestRaw.map((s) =>
            s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null,
          )
        : null,
      activeEnchantBookshelves: this.activeEnchantBookshelves,
      damageFlash: this.damageFlash,
      pointerLocked: this.pointerLocked,
      targetBlockId: this.currentTarget ? this.currentTarget.blockId : null,
      targetBlockName: this.currentTarget ? tItemName(this.currentTarget.blockId) : null,
      targetBlockPos: this.currentTarget
        ? { x: this.currentTarget.x, y: this.currentTarget.y, z: this.currentTarget.z }
        : null,
      targetInteractionHint: targetHint,
      arrowCount: countItemInInventory(this.inventory, BlockId.Arrow),
      miningProgress,
      blocksMined: this.blocksMined,
      blocksPlaced: this.blocksPlaced,
      mobsDefeated: this.mobsDefeated,
      gameRules: { ...this.gameRules },
      stats: { ...this.worldStats },
      lastDeathPos: this.lastDeathPos ? { ...this.lastDeathPos } : null,
      undoDepth: this.buildUndoHistory.size,
      usingCraftingTable: this.usingCraftingTable,
      hasCustomSpawn: this.customSpawn !== null,
      muted: this.sound.muted,
      audioSettings: this.sound.getSettings(),
      sound2Enabled: this.sound.isSound2Enabled(),
      acousticZoneLabel: this.cachedAcousticProfile.labelRu,
      playerSettings: { ...this.playerSettings },
      renderDistance: this.renderDistance,
      toastMessage: this.toastMessage,
      advancementBanner: this.advancementBanner,
      advancementsUnlocked: this.unlockedAdvancements.size,
      advancementsTotal: TOTAL_ADVANCEMENTS,
      unlockedAdvancementIds: Array.from(this.unlockedAdvancements),
      pickupFeed: this.pickupFeed.map((item) => ({ ...item, targetSlots: [...item.targetSlots] })),
      hotbarPulseTokens: [...this.hotbarPulseTokens],
      backpackPulseToken: this.backpackPulseToken,
      raid: { ...this.raid },
      totemFlash: this.totemFlash,
      darknessPulse: this.darknessPulse,
      conduitActive: this.conduitActive,
      heroOfVillage: hasStatusEffect(this.statusEffects, 'hero_of_village'),
      chatOpen: this.chatOpen,
      chatMessages: [...this.chatMessages],
      waypoints: [...this.waypoints],
      fps: this.lastReportedFps,
      frameTimeMs: this.lastReportedFrameMs,
      renderBackend: this.backendInfo.kind,
      renderBackendLabel: this.backendInfo.adapterLabel,
      isSoftwareRenderer: this.backendInfo.isSoftware,
      ultraAssets: ultraSnap,
      geoLocation:
        this.geoProfile && this.dimension === 'overworld'
          ? (() => {
              const liveLatLng = blockOffsetToLatLng(
                this.geoProfile.centerLat,
                this.geoProfile.centerLng,
                this.player.x,
                this.player.z,
                this.geoProfile.metersPerBlock,
              );
              const liveElev = computeLiveGeoElevationM(
                this.geoProfile,
                this.player.x,
                this.player.y,
                this.player.z,
              );
              const tracked = this.geoTrackedPlaceId
                ? this.geoProfile.places.find((p) => p.id === this.geoTrackedPlaceId) ?? null
                : null;
              const trackedVec = tracked
                ? computeGeoTrackingVector(
                    this.player.x,
                    this.player.z,
                    tracked,
                    this.geoProfile.metersPerBlock,
                  )
                : null;
              return {
                placeName: this.geoProfile.placeName,
                address: this.geoProfile.address,
                lat: liveLatLng.lat,
                lng: liveLatLng.lng,
                elevationM: liveElev,
                realElevationM: liveElev,
                minElevationM: Math.round(this.geoProfile.minElevationM),
                maxElevationM: Math.round(this.geoProfile.maxElevationM),
                metersPerBlock: this.geoProfile.metersPerBlock,
                radiusBlocks: this.geoProfile.radiusBlocks,
                archStyle: this.geoProfile.archStyle,
                urbanDensity: this.geoProfile.urbanDensity,
                placesCount: this.geoProfile.places.length,
                places: this.geoProfile.places,
                discoveredIds: Array.from(this.geoDiscoveredIds),
                trackedPlace: trackedVec,
                aerialTourActive: this.geoAerialTourActive,
                aerialTourCaption: this.geoAerialTourCaption,
                hasRoute: this.geoProfile.routePoints.length >= 2,
                routeSummary: this.geoProfile.routeSummary,
                weatherText: this.geoProfile.environment?.conditionText ?? null,
                temperatureC: this.geoProfile.environment?.temperatureC ?? null,
                localTimeLabel: this.geoProfile.environment?.localTimeLabel ?? null,
                conditionText: this.geoProfile.environment?.conditionText ?? null,
              };
            })()
          : null,
      multiplayer: {
        connected: this.mpConnected,
        roomId: this.mpRoomId,
        roomSeed: this.mpRoomSeed,
        playerName: this.mpPlayerName,
        errorMessage: this.mpError,
        players: [...this.mpPlayers],
      },
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('touchstart', this.onTouchStart);
    this.renderer.domElement.removeEventListener('touchmove', this.onTouchMove);
    this.renderer.domElement.removeEventListener('touchend', this.onTouchEnd);
    this.renderer.domElement.removeEventListener('touchcancel', this.onTouchEnd);

    this.chunkWorkers.dispose();
    for (const rec of this.chunkMeshes.values()) {
      this.disposeChunkMesh(rec);
    }
    this.chunkMeshes.clear();
    this.distantHorizons.dispose();
    this.clearDrops();
    this.clearPrimedTnts();
    this.projectileSystem.dispose();
    this.vehicleSystem.clearAll();
    this.clearBeaconBeams();
    this.clearGeoPlaceMarkers();
    this.ultraModels.dispose();
    this.stopActiveJukebox(false);
    this.mobs.clearAll();
    this.multiplayer?.dispose();
    this.endBoss.dispose();
    this.particleSystem.dispose();
    this.weatherSystem.dispose();
    this.atmosphereParticles.dispose();
    this.postPipeline.dispose();
    this.avatar.dispose();
    this.sky.dispose();
    this.sound.dispose();

    this.scene.environment?.dispose();
    this.atlasColorTexture.dispose();
    this.atlasBumpTexture.dispose();
    this.atlasNormalTexture.dispose();
    this.atlasRoughnessTexture.dispose();
    this.atlasMetalnessTexture.dispose();
    this.atlasEmissiveTexture.dispose();
    this.opaqueMaterial.dispose();
    this.cutoutMaterial.dispose();
    this.waterMaterial.dispose();
    this.crackTextures.forEach((t) => t.dispose());
    this.heldItemTextures.forEach((t) => t.dispose());
    this.heldItemTextures.clear();
    this.dropSystem.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
