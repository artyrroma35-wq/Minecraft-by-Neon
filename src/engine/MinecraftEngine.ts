import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BLOCK_MINIMAP_ABGR_LUT,
  BLOCK_MINIMAP_HEX_LUT,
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
  addItemToInventory,
  addItemToInventoryDetailed,
  canAcceptItemInInventory,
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
  computeLiveGeoElevationM,
  getGeoArchetypeHeight,
  getGeoArchetypeLabelRu,
  type GeoWorldPlace,
  type GeoWorldProfile,
} from '../game/geoWorld';
import { AdaptivePerformanceController, SpatialHashGrid2D } from '../game/perfOptimizer';
import { AudioChannel, AudioSettings, getMovementSfxKind } from '../game/audioMixer';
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
  tickStatusEffects,
  upsertStatusEffect,
} from '../game/enchanting';
import {
  canTillBlock,
  getNextWheatStage,
  isFarmlandHydrated,
  isHoeItem,
  isWheatCropBlock,
  resolveLiquidReaction,
  rollCropHarvest,
  rollFishingCatch,
} from '../game/farming';
import { getBlockEmission } from '../game/lighting';
import {
  isMobLootKind,
  PICKUP_MAGNET_RADIUS,
  PickupFeedItem,
  recordPickupFeedItem,
  rollMobLoot,
  stepDropPickupAnimation,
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
  getBeaconRadius,
  hasBeaconSkyAccess,
  isBeaconEffectUnlocked,
} from '../game/beacon';
import {
  computeHorseJumpVelocity,
  getCampfireCookResult,
  getDynamicHeldLightStrength,
  getMusicDiscInfo,
  isMusicDisc,
  MusicDiscId,
} from '../game/jukebox';
import { isRailBlock, stepMinecartOnRails } from '../game/rails';
import { executeTrade, TradeOffer } from '../game/trading';
import { BiomeType, CHUNK_SIZE, SEA_LEVEL, VoxelWorld, WorldModification, worldToChunk } from '../game/world';
import { AudioManager } from './audio';
import { buildChunkGeometry, ChunkMeshExtraContext } from './mesher';
import { FluidSimulation, FluidTickResult } from '../game/fluids';
import {
  facingFromLook,
  isPistonBlock,
  RedstoneEngine,
  RedstoneEvalResult,
} from '../game/redstone';
import {
  activateEndReturnPortal,
  applyFireworkBoost,
  computeFireworkBurstColors,
  createInitialEndDragonState,
  damageEnderDragon,
  destroyEndCrystal,
  END_ARRIVAL_Z,
  END_ISLAND_BASE_Y,
  EnderDragonState,
  placeEyeInPortalFrame,
  stepEnderDragonState,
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
  triggerEquipDip,
  type DoubleTapState,
  type TargetMobInfo,
} from '../game/gameplayPolish';
import { computeSurfaceWetness } from '../game/texturePipeline';
import { BiomeAtmosphereSystem } from './atmosphereParticles';
import { DistantHorizonsSystem } from './distantHorizons';
import { EndBossRenderer } from './endBoss';
import { ActiveBossHud, MobKind, MobManager } from './mobs';
import { MultiplayerClient } from './multiplayerClient';
import { VoxelParticleSystem } from './particles';
import { createPlayerAvatarRig, PlayerAvatarRig } from './playerAvatar';
import { ShaderPostPipeline } from './postProcessing';
import { SkySystem, WeatherType } from './sky';
import { createBlockAtlasTextures, createCrackTextures, getItemIconUrl, getTileUVRect } from './textures';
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
  isLavaProofItem,
  loadWaypoints,
  parseChatCommand,
  RaidState,
  rollPiglinBarter,
  saveWaypoints,
  shouldTriggerChannelingLightning,
  startRaidState,
  stepWardenAcousticAlert,
  tryConsumeTotemOfUndying,
  WardenAcousticState,
  WORLD_LANDMARKS,
  WorldWaypoint,
} from '../game/expansions';
import { tItemName, tMob } from '../game/i18n';
import { ChatMessage } from '../game/multiplayerProtocol';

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
  dimension: DimensionId;
  graphicsQuality: GraphicsQuality;
  shaderPackEnabled: boolean;
  shaderMode: ShaderMode;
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
  targetBlockName: string | null;
  targetInteractionHint: string | null;
  arrowCount: number;
  miningProgress: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  usingCraftingTable: boolean;
  hasCustomSpawn: boolean;
  muted: boolean;
  audioSettings: AudioSettings;
  renderDistance: number;
  toastMessage: string | null;
  advancementBanner: AdvancementDef | null;
  advancementsUnlocked: number;
  advancementsTotal: number;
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
  geoLocation: {
    placeName: string;
    lat: number;
    lng: number;
    realElevationM: number;
    minElevationM: number;
    maxElevationM: number;
    placesCount: number;
    hasRoute: boolean;
    temperatureC: number | null;
    localTimeLabel: string | null;
    conditionText: string | null;
  } | null;
  multiplayer: {
    connected: boolean;
    roomId: string;
    roomSeed: string;
    playerName: string;
    errorMessage: string | null;
    players: Array<{ id: string; name: string; color: string; dimension: DimensionId; x: number; y: number; z: number }>;
  };
}

export interface MinimapData {
  gridSize: number;
  step: number;
  colors: string[];
  abgrPixels: Uint32Array;
  terrainVersion: number;
  mobs: Array<{ dx: number; dz: number; hostile: boolean }>;
  players: Array<{ dx: number; dz: number; color: string }>;
  yaw: number;
}

export interface SavedWorldData {
  seed: string;
  mode: GameMode;
  player: { x: number; y: number; z: number; yaw: number; pitch: number };
  spawnPoint?: { x: number; y: number; z: number };
  weather?: WeatherType;
  openedChests?: string[];
  chests?: ChestStorageRecord;
  advancements?: AdvancementId[];
  hp: number;
  hunger: number;
  xpLevel: number;
  xpProgress: number;
  timeOfDay: number;
  dayCount: number;
  inventory: InventorySlot[];
  offhandSlot?: InventorySlot;
  beacons?: Array<{ x: number; y: number; z: number; effect: BeaconEffectId | null }>;
  armor?: ArmorLoadout;
  selectedSlot: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  modifications: WorldModification[];
}

const SAVE_STORAGE_KEY = 'blockcraft_world_save_v1';

interface RenderedChunk {
  cx: number;
  cz: number;
  opaqueMesh?: THREE.Mesh;
  cutoutMesh?: THREE.Mesh;
  waterMesh?: THREE.Mesh;
}

interface DroppedItem {
  id: BlockId;
  count: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  pickupDelay: number;
  pickingUp: boolean;
  pickupProgress: number;
  pickupStartX: number;
  pickupStartY: number;
  pickupStartZ: number;
  spinAngle: number;
  group: THREE.Group;
  itemMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  ownsGeometry: boolean;
  ownsMaterial: boolean;
}

// Reusable scratch math objects (zero GC in render loop)
const _camDir = new THREE.Vector3();
const _sunDirScratch = new THREE.Vector3();
const _sunProjScratch = new THREE.Vector3();

// Shared Projectile GPU Geometries & Materials (zero per-shot WebGL allocations!)
let sharedProjResources: {
  fireballCoreGeo: THREE.BoxGeometry;
  fireballCoreMat: THREE.MeshStandardMaterial;
  fireballAuraGeo: THREE.BoxGeometry;
  fireballAuraMat: THREE.MeshBasicMaterial;
  pearlGeo: THREE.BoxGeometry;
  pearlMat: THREE.MeshStandardMaterial;
  arrowShaftGeo: THREE.BoxGeometry;
  arrowShaftPlayerMat: THREE.MeshStandardMaterial;
  arrowShaftMobMat: THREE.MeshStandardMaterial;
  arrowTipGeo: THREE.BoxGeometry;
  arrowTipPlayerMat: THREE.MeshStandardMaterial;
  arrowTipMobMat: THREE.MeshStandardMaterial;
  arrowFletchGeo: THREE.BoxGeometry;
  arrowFletchMat: THREE.MeshStandardMaterial;
} | null = null;

function getSharedProjectileResources() {
  if (!sharedProjResources) {
    sharedProjResources = {
      fireballCoreGeo: new THREE.BoxGeometry(0.34, 0.34, 0.34),
      fireballCoreMat: new THREE.MeshStandardMaterial({
        color: 0xffb324,
        emissive: 0xff5500,
        emissiveIntensity: 2.55,
        roughness: 0.2,
      }),
      fireballAuraGeo: new THREE.BoxGeometry(0.48, 0.48, 0.48),
      fireballAuraMat: new THREE.MeshBasicMaterial({
        color: 0xff7b10,
        transparent: true,
        opacity: 0.42,
        toneMapped: false,
      }),
      pearlGeo: new THREE.BoxGeometry(0.26, 0.26, 0.26),
      pearlMat: new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        emissive: 0x2dd4bf,
        emissiveIntensity: 1.1,
        roughness: 0.2,
        metalness: 0.4,
      }),
      arrowShaftGeo: new THREE.BoxGeometry(0.045, 0.045, 0.62),
      arrowShaftPlayerMat: new THREE.MeshStandardMaterial({ color: 0x8f663a, roughness: 0.8 }),
      arrowShaftMobMat: new THREE.MeshStandardMaterial({ color: 0x6f5133, roughness: 0.8 }),
      arrowTipGeo: new THREE.BoxGeometry(0.085, 0.085, 0.12),
      arrowTipPlayerMat: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.55 }),
      arrowTipMobMat: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.55 }),
      arrowFletchGeo: new THREE.BoxGeometry(0.14, 0.14, 0.14),
      arrowFletchMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 }),
    };
  }
  return sharedProjResources;
}

const MAX_ACTIVE_DROPS = 48;
const PICKUP_MAGNET_RADIUS_SQ = PICKUP_MAGNET_RADIUS * PICKUP_MAGNET_RADIUS;
const DROP_MERGE_RADIUS = 1.85;
const DROP_MERGE_RADIUS_SQ = DROP_MERGE_RADIUS * DROP_MERGE_RADIUS;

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

export function hasSavedWorld(): boolean {
  try {
    return Boolean(localStorage.getItem(SAVE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export class MinecraftEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sky: SkySystem;
  private readonly sound = new AudioManager();
  private readonly mobs: MobManager;

  // Materials & animated water/foliage uniforms
  private readonly atlasColorTexture: THREE.CanvasTexture;
  private readonly atlasBumpTexture: THREE.CanvasTexture;
  private readonly atlasNormalTexture: THREE.CanvasTexture;
  private readonly atlasRoughnessTexture: THREE.CanvasTexture;
  private readonly atlasMetalnessTexture: THREE.CanvasTexture;
  private readonly atlasEmissiveTexture: THREE.CanvasTexture;
  private readonly opaqueMaterial: THREE.MeshStandardMaterial;
  private readonly cutoutMaterial: THREE.MeshStandardMaterial;
  private readonly waterMaterial: THREE.MeshStandardMaterial;
  private readonly waterTimeUniform = { value: 0 };
  private readonly swayEnabledUniform = { value: 1.0 };
  private readonly causticsIntensityUniform = { value: 0.55 };
  private readonly waterLevelUniform = { value: SEA_LEVEL + 0.08 };
  private readonly underwaterUniform = { value: 0.0 };
  private readonly shaderPackUniform = { value: 1.0 };
  private readonly vibrantStrengthUniform = { value: 1.0 };
  private readonly skyBounceUniform = { value: 0.48 };
  private readonly aerialScatterUniform = { value: 0.62 };
  private readonly pixelSpecularUniform = { value: 0.88 };
  private readonly waterReflectionUniform = { value: 0.94 };
  private readonly skyZenithColorUniform = { value: new THREE.Color('#3b82f6') };
  private readonly skyHorizonColorUniform = { value: new THREE.Color('#a8d8ff') };
  private readonly sunGlowColorUniform = { value: new THREE.Color('#fff2cc') };
  private readonly wetnessUniform = { value: 0.0 };
  private readonly sunDirUniform = { value: new THREE.Vector3(0.4, 0.85, 0.35) };
  private readonly postPipeline: ShaderPostPipeline;
  private readonly atmosphereParticles: BiomeAtmosphereSystem;
  private readonly distantHorizons: DistantHorizonsSystem;
  private shaderMode: ShaderMode = 'vibrant';
  private shaderPackEnabled = true;
  private lastShadowUpdateMs = 0;
  private lastShadowX = NaN;
  private lastShadowY = NaN;
  private lastShadowZ = NaN;
  private shadowDirty = true;
  private readonly crackTextures: THREE.CanvasTexture[];
  private readonly crackMesh: THREE.Mesh;
  private readonly highlightBox: THREE.LineSegments;
  private readonly dropShadowGeo: THREE.CircleGeometry;
  private readonly dropShadowMat: THREE.MeshBasicMaterial;
  private readonly dropBlockOpaqueMat: THREE.MeshStandardMaterial;
  private readonly dropBlockCutoutMat: THREE.MeshStandardMaterial;
  private readonly dropItemGeo = new THREE.BoxGeometry(0.32, 0.32, 0.035);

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
  private multiplayer!: MultiplayerClient;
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
  private chatMessages: ChatMessage[] = [
    {
      id: 'welcome-sys',
      sender: 'Система',
      color: '#4ade80',
      text: 'Добро пожаловать в Minecraft! Нажмите T для чата/команд (/help), M — карта мира.',
      kind: 'system',
      ts: Date.now(),
    },
  ];
  private waypoints: WorldWaypoint[] = [];
  private geoProfile: GeoWorldProfile | null = null;
  private geoMarkerGroup: THREE.Group | null = null;
  private mpConnected = false;
  private mpRoomId = 'SURVIVAL-1';
  private mpRoomSeed = 'MINECRAFT-42';
  private mpPlayerName = 'Стив';
  private mpError: string | null = null;
  private mpPlayers: Array<{ id: string; name: string; color: string; dimension: DimensionId; x: number; y: number; z: number }> = [];

  // Cached Minimap buffers (recomputed only when player moves or terrainVersion changes!)
  private readonly minimapAbgr = new Uint32Array(21 * 21);
  private readonly minimapColors: string[] = new Array(21 * 21).fill('#1d2733');
  private readonly minimapMobsScratch: Array<{ dx: number; dz: number; hostile: boolean }> = [];
  private readonly minimapPlayersScratch: Array<{ dx: number; dz: number; color: string }> = [];
  private minimapLastPx = 999999;
  private minimapLastPz = 999999;
  private minimapLastWorldVer = -1;
  private minimapLastDim: DimensionId | null = null;
  private minimapTerrainVersion = 0;

  // Dirty-check signature for throttled HUD emission
  private lastHudSignature = '';

  // Dropped items, shared drop geometry/material caches & spatial broad-phase index
  private readonly drops: DroppedItem[] = [];
  private readonly dropSpatialGrid = new SpatialHashGrid2D<DroppedItem>(4);
  private readonly dropNearbyScratch: DroppedItem[] = [];
  private readonly dropBlockGeoCache = new Map<BlockId, THREE.BufferGeometry>();
  private readonly dropItemMatCache = new Map<BlockId, THREE.MeshStandardMaterial>();
  private readonly dropGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
  private readonly openedChests = new Set<string>();
  private readonly unlockedAdvancements = new Set<AdvancementId>();
  private advancementBanner: AdvancementDef | null = null;
  private advancementBannerTimer = 0;
  private pickupFeed: PickupFeedItem[] = [];
  private nextPickupUid = 1;
  private hotbarPulseTokens: number[] = new Array(HOTBAR_SIZE).fill(0);
  private backpackPulseToken = 0;
  private readonly flyingArrows: Array<{
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    stuck: boolean;
    owner: 'player' | 'mob';
    kind: 'arrow' | 'fireball' | 'pearl';
    damage: number;
    mesh: THREE.Group;
  }> = [];
  private readonly boats: Array<{
    id: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    vx: number;
    vz: number;
    mesh: THREE.Group;
  }> = [];
  private nextBoatId = 1;
  private ridingBoatId: number | null = null;
  private readonly minecarts: Array<{
    id: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    yaw: number;
    clickAccum: number;
    mesh: THREE.Group;
  }> = [];
  private nextMinecartId = 1;
  private ridingMinecartId: number | null = null;
  private ridingHorseId: number | null = null;
  private horseJumpCharge = 0;
  private horseJumpCharging = false;
  private spyglassZooming = false;
  private readonly beaconBeams = new Map<
    string,
    {
      x: number;
      y: number;
      z: number;
      effect: BeaconEffectId | null;
      group: THREE.Group;
      innerBeam: THREE.Mesh;
      outerBeam: THREE.Mesh;
    }
  >();
  private activeBeaconPos: { x: number; y: number; z: number } | null = null;
  private activeBeaconAura: BeaconEffectId | null = null;
  private beaconScanAccum = 0;
  private beaconRegenAccum = 0;
  private readonly campfireCooks: Array<{
    x: number;
    y: number;
    z: number;
    resultId: BlockId;
    timer: number;
  }> = [];
  private campfireSmokeAccum = 0;
  private activeJukebox: {
    x: number;
    y: number;
    z: number;
    discId: MusicDiscId;
    noteAccum: number;
  } | null = null;
  private pressurePlateCooldown = 0;
  private readonly fluids = new FluidSimulation();
  private readonly redstone = new RedstoneEngine();
  private waterTickAccum = 0;
  private lavaTickAccum = 0;
  private plateCheckAccum = 0;
  private readonly primedTnts: Array<{
    x: number;
    y: number;
    z: number;
    vy: number;
    fuse: number;
    mesh: THREE.Mesh;
  }> = [];

  // Third-person player avatar & dynamic warm torch/glowstone light
  private readonly avatar: PlayerAvatarRig;
  private readonly torchLight: THREE.PointLight;
  private torchScanTimer = 0;
  private nearbyLightPos: THREE.Vector3 | null = null;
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
  private endReturnPortalOpened = false;
  private dragonAcidAccum = 0;
  private voidDamageAccum = 0;
  private portalTimer = 0;
  private portalCooldown = 0;
  private portalOverlay = 0;
  private readonly chunkMeshes = new Map<number, RenderedChunk>();
  private renderDistance = 3; // Adjustable 2..6 chunks via Pause or Graphics Presets
  private graphicsQuality: GraphicsQuality = 'high';

  // Game state
  private appState: AppState = 'title';
  private mode: GameMode = 'survival';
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
  private cropGrowthAccum = 0;
  private lavaDamageAccum = 0;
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
  private damageFlash = 0;
  private cameraTrauma = 0;
  private hitstopTimer = 0;
  private cameraFeel = createCameraFeelState();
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

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.35));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Smart motion/change-driven shadow cadence saves 60-85% shadow GPU time on Ultra!
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = !this.isSoftwareGl;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Studio PBR reflections on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();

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

    // Procedural Faithful-32+ 512x512 pixel-art texture atlas + Sobel normal, PBR roughness, metalness & emissive maps
    const atlas = createBlockAtlasTextures(this.renderer);
    this.atlasColorTexture = atlas.colorTexture;
    this.atlasBumpTexture = atlas.bumpTexture;
    this.atlasNormalTexture = atlas.normalTexture;
    this.atlasRoughnessTexture = atlas.roughnessTexture;
    this.atlasMetalnessTexture = atlas.metalnessTexture;
    this.atlasEmissiveTexture = atlas.emissiveTexture;
    this.opaqueMaterial = new THREE.MeshStandardMaterial({
      map: atlas.colorTexture,
      normalMap: atlas.normalTexture,
      normalScale: new THREE.Vector2(0.84, 0.84),
      roughnessMap: atlas.roughnessTexture,
      metalnessMap: atlas.metalnessTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: atlas.emissiveTexture,
      emissiveIntensity: 1.15,
      vertexColors: true,
      roughness: 1.0,
      metalness: 1.0,
    });
    // Ultra-Texture Greedy PBR + Шейдеры+ (Vibrant Visuals) Shader:
    // WebGL2 zero-bleed textureGrad, 2-step close parallax, world-space anti-tiling, sub-texel micro-detail,
    // packed ORM, dynamic rain puddles + ripples, sky-bounce GI, pixel-locked Bedrock specular & aerial Mie scatter
    this.opaqueMaterial.customProgramCacheKey = () => 'voxel-opaque-vibrant-v5';
    this.opaqueMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = this.waterTimeUniform;
      shader.uniforms.uCausticsIntensity = this.causticsIntensityUniform;
      shader.uniforms.uWaterLevel = this.waterLevelUniform;
      shader.uniforms.uUnderwater = this.underwaterUniform;
      shader.uniforms.uShaderPack = this.shaderPackUniform;
      shader.uniforms.uVibrantStrength = this.vibrantStrengthUniform;
      shader.uniforms.uSkyBounce = this.skyBounceUniform;
      shader.uniforms.uAerialScatter = this.aerialScatterUniform;
      shader.uniforms.uPixelSpecular = this.pixelSpecularUniform;
      shader.uniforms.uSkyZenithColor = this.skyZenithColorUniform;
      shader.uniforms.uSkyHorizonColor = this.skyHorizonColorUniform;
      shader.uniforms.uSunGlowColor = this.sunGlowColorUniform;
      shader.uniforms.uWetness = this.wetnessUniform;
      shader.uniforms.uSunDir = this.sunDirUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aTileRect;
          varying vec4 vTileRect;
          varying vec2 vTileLocalUv;
          varying vec3 vVoxelWorldPos;
          varying vec3 vVoxelWorldNormal;
          varying float vVoxelWorldUp;`,
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          vTileRect = aTileRect;
          vTileLocalUv = uv;
          vVoxelWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          vVoxelWorldNormal = normalize(mat3(modelMatrix) * normal);
          vVoxelWorldUp = vVoxelWorldNormal.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uWaterTime;
          uniform float uCausticsIntensity;
          uniform float uWaterLevel;
          uniform float uUnderwater;
          uniform float uShaderPack;
          uniform float uVibrantStrength;
          uniform float uSkyBounce;
          uniform float uAerialScatter;
          uniform float uPixelSpecular;
          uniform vec3 uSkyZenithColor;
          uniform vec3 uSkyHorizonColor;
          uniform vec3 uSunGlowColor;
          uniform float uWetness;
          uniform vec3 uSunDir;
          varying vec4 vTileRect;
          varying vec2 vTileLocalUv;
          varying vec3 vVoxelWorldPos;
          varying vec3 vVoxelWorldNormal;
          varying float vVoxelWorldUp;
          #if __VERSION__ >= 300
            #define SAMPLE_ATLAS(tex, uvCoord) textureGrad(tex, uvCoord, atlasDdx, atlasDdy)
          #else
            #define SAMPLE_ATLAS(tex, uvCoord) texture2D(tex, uvCoord)
          #endif`,
        )
        .replace(
          '#include <map_fragment>',
          `// Continuous unwrapped atlas gradients + mip-aware half-texel inset eliminate ALL seams across greedy-meshed fract() edges!
          vec2 rawAtlasGradUv = vTileLocalUv * vTileRect.zw;
          vec2 atlasDdx = dFdx(rawAtlasGradUv);
          vec2 atlasDdy = dFdy(rawAtlasGradUv);
          vec2 tileGradFootprint = max(abs(atlasDdx), abs(atlasDdy)) / max(vTileRect.zw, vec2(0.0001));
          vec2 mipHalfInset = clamp(max(vec2(0.016), tileGradFootprint * 0.58), vec2(0.016), vec2(0.48));
          vec2 baseTileUv = clamp(fract(vTileLocalUv), mipHalfInset, vec2(1.0) - mipHalfInset);
          vec2 atlasTileUv = vTileRect.xy + baseTileUv * vTileRect.zw;
          vec3 voxelViewVec = cameraPosition - vVoxelWorldPos;
          float camDist = length(voxelViewVec);
          vec3 voxelViewDir = voxelViewVec / max(camDist, 0.001);

          // Pre-sample packed ORM (R=Cavity AO, G=Roughness, B=Porosity) & Material (R=Subsurface, G=AnimMode, B=Metalness)
          #ifdef USE_ROUGHNESSMAP
            vec4 ormSample = SAMPLE_ATLAS( roughnessMap, atlasTileUv );
          #else
            vec4 ormSample = vec4(1.0, 0.85, 0.65, 1.0);
          #endif

          // Subtle 2-step close-range parallax relief strictly clamped within mip-safe tile boundary (zero bleed)
          if (camDist < 12.0 && uShaderPack > 0.5) {
            float pFade = (1.0 - smoothstep(6.5, 12.0, camDist)) * 0.010;
            float h0 = ormSample.r - 0.82;
            vec2 pDir = vec2(voxelViewDir.x - voxelViewDir.z * 0.45, voxelViewDir.y - voxelViewDir.z * 0.35);
            vec2 pUv1 = clamp(baseTileUv + pDir * (h0 * pFade), mipHalfInset, vec2(1.0) - mipHalfInset);
            vec2 aUv1 = vTileRect.xy + pUv1 * vTileRect.zw;
            #ifdef USE_ROUGHNESSMAP
              float h1 = SAMPLE_ATLAS( roughnessMap, aUv1 ).r - 0.82;
              vec2 pUv2 = clamp(baseTileUv + pDir * ((h0 + h1) * 0.5 * pFade), mipHalfInset, vec2(1.0) - mipHalfInset);
              atlasTileUv = vTileRect.xy + pUv2 * vTileRect.zw;
              ormSample = SAMPLE_ATLAS( roughnessMap, atlasTileUv );
            #else
              atlasTileUv = aUv1;
            #endif
          }

          #ifdef USE_METALNESSMAP
            vec4 matSample = SAMPLE_ATLAS( metalnessMap, atlasTileUv );
          #else
            vec4 matSample = vec4(0.0, 0.0, 0.0, 1.0);
          #endif

          #ifdef USE_MAP
            vec4 sampledDiffuseColor = SAMPLE_ATLAS( map, atlasTileUv );
            diffuseColor *= sampledDiffuseColor;
          #endif

          // World-space macro anti-tiling variation breaks up grid repetition across large terrains
          float macroWave = sin(vVoxelWorldPos.x * 0.21 + cos(vVoxelWorldPos.z * 0.19)) * cos(vVoxelWorldPos.z * 0.24 - sin(vVoxelWorldPos.y * 0.17));
          float macroShade = 1.0 + macroWave * 0.042;
          diffuseColor.rgb *= macroShade;

          // Close-range sub-texel micro-grain adds crisp tactile grit within 8.5m
          if (camDist < 8.5) {
            float microFade = (1.0 - smoothstep(4.5, 8.5, camDist)) * 0.028;
            float microGrain = fract(sin(dot(floor(vVoxelWorldPos * 32.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453) - 0.5;
            diffuseColor.rgb *= (1.0 + microGrain * microFade);
          }

          // Baked Micro-Cavity Ambient Occlusion (ORM.r) deepens mortar joints & bark fissures
          diffuseColor.rgb *= mix(0.76, 1.04, ormSample.r);

          // Dynamic Rain Wetness & Glossy Puddle Pools on upward-facing porous surfaces
          float wetMask = 0.0;
          float puddleMask = 0.0;
          if (uWetness > 0.01) {
            float porosity = ormSample.b;
            float upExposure = smoothstep(0.25, 0.85, vVoxelWorldUp);
            wetMask = uWetness * porosity * (0.42 + upExposure * 0.58);
            // Darken porous wet stone, wood, dirt & sand like real wet masonry
            diffuseColor.rgb *= mix(1.0, 0.67, wetMask * 0.85);
            float pNoise = sin(vVoxelWorldPos.x * 0.55 + cos(vVoxelWorldPos.z * 0.48)) * 0.5 + 0.5;
            float pNoise2 = cos(vVoxelWorldPos.x * 1.12 - vVoxelWorldPos.z * 0.96) * 0.5 + 0.5;
            puddleMask = smoothstep(0.46, 0.72, pNoise * 0.65 + pNoise2 * 0.35) * upExposure * uWetness * smoothstep(0.15, 0.5, porosity);
          }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
          #ifdef USE_ROUGHNESSMAP
            roughnessFactor *= ormSample.g;
          #endif
          // Rain wetness lowers surface roughness; standing puddles become mirror-slick!
          if (wetMask > 0.005) {
            roughnessFactor = mix(roughnessFactor, max(0.24, roughnessFactor * 0.52), wetMask);
          }
          if (puddleMask > 0.01) {
            roughnessFactor = mix(roughnessFactor, 0.09, puddleMask);
          }`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `float metalnessFactor = metalness;
          #ifdef USE_METALNESSMAP
            metalnessFactor *= matSample.b;
          #endif
          // Subtle wet dielectric specular boost on puddles
          if (puddleMask > 0.01) {
            metalnessFactor = max(metalnessFactor, puddleMask * 0.16);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#ifdef USE_EMISSIVEMAP
            vec4 emissiveColor = SAMPLE_ATLAS( emissiveMap, atlasTileUv );
            totalEmissiveRadiance *= emissiveColor.rgb;
          #endif

          // Packed Material Shader Animation Modes (metalnessMap.g: 0.33=Lava, 0.67=Emissive Flicker, 1.0=End Portal)
          float animFlag = matSample.g;
          if (animFlag > 0.2 && animFlag < 0.48) {
            // Animated flowing molten magma crust & pulsing glowing fissures
            vec2 lp = vVoxelWorldPos.xz * 1.15 + vec2(uWaterTime * 0.32, -uWaterTime * 0.24);
            float magma1 = sin(lp.x * 2.4 + cos(lp.y * 2.1 + uWaterTime * 0.9));
            float magma2 = cos(lp.x * 1.8 - lp.y * 2.7 - uWaterTime * 1.15);
            float lavaPulse = 0.78 + 0.42 * (0.5 + 0.5 * sin(magma1 + magma2));
            totalEmissiveRadiance = totalEmissiveRadiance * lavaPulse + vec3(0.45, 0.14, 0.01) * max(0.0, magma1 * magma2);
          } else if (animFlag >= 0.55 && animFlag < 0.84) {
            // Organic per-block thermal breathing shimmer for lanterns, torches, glowstone, campfires, active furnaces
            vec3 blkSeed = floor(vVoxelWorldPos);
            float bPhase = fract(sin(dot(blkSeed, vec3(19.19, 47.31, 83.17))) * 43758.5453) * 6.2831;
            float flicker = 0.88 + 0.16 * sin(uWaterTime * 5.2 + bPhase) + 0.08 * sin(uWaterTime * 11.7 + bPhase * 2.1);
            totalEmissiveRadiance *= flicker;
          } else if (animFlag >= 0.88) {
            // Deep multi-layer parallax cosmic End Portal starfield void
            vec2 ep1 = vVoxelWorldPos.xz * 1.4 + voxelViewDir.xz * 0.65 + vec2(uWaterTime * 0.08, -uWaterTime * 0.06);
            vec2 ep2 = vVoxelWorldPos.xz * 2.7 + voxelViewDir.xz * 1.25 - vec2(uWaterTime * 0.12, uWaterTime * 0.09);
            float star1 = pow(fract(sin(dot(floor(ep1 * 7.0), vec2(127.1, 311.7))) * 43758.5453), 18.0);
            float star2 = pow(fract(sin(dot(floor(ep2 * 9.0), vec2(269.5, 183.3))) * 43758.5453), 20.0);
            float nebula = 0.5 + 0.5 * sin(ep1.x * 2.3 + cos(ep1.y * 2.1 + uWaterTime * 0.5));
            vec3 voidCol = vec3(0.03, 0.08, 0.14) * nebula + vec3(0.32, 0.88, 0.96) * star1 * 2.2 + vec3(0.84, 0.45, 1.0) * star2 * 2.0;
            diffuseColor.rgb = vec3(0.015, 0.025, 0.045);
            totalEmissiveRadiance = voidCol * (1.1 + uShaderPack * 0.55);
          }

          // Crystalline Fresnel Mineral & Gem Specular Glint (diamonds, emeralds, gold, iron, obsidian — gentle & distance-faded)
          if (metalnessFactor > 0.42 && uShaderPack > 0.5) {
            float nDotV = max(dot(vVoxelWorldNormal, voxelViewDir), 0.0);
            float fresnelGem = pow(1.0 - nDotV, 3.6);
            float gemDistFade = 1.0 - smoothstep(14.0, 36.0, camDist);
            float facetGlint = pow(max(0.0, sin(vVoxelWorldPos.x * 6.3 + vVoxelWorldPos.y * 5.7 + vVoxelWorldPos.z * 7.1 + dot(voxelViewDir, uSunDir) * 6.0)), 14.0);
            totalEmissiveRadiance += diffuseColor.rgb * (fresnelGem * 0.09 + facetGlint * 0.14 * gemDistFade) * metalnessFactor;
          }

          // Animated Raindrop Puddle Ripples on sunlit/moonlit standing puddles
          if (puddleMask > 0.12 && camDist < 22.0) {
            vec2 rCell = floor(vVoxelWorldPos.xz * 2.4);
            vec2 rLoc = fract(vVoxelWorldPos.xz * 2.4) - 0.5;
            float rSeed = fract(sin(dot(rCell, vec2(41.1, 289.7))) * 43758.5453);
            float rPhase = fract(uWaterTime * 1.35 + rSeed);
            float rDist = length(rLoc);
            float rRing = smoothstep(0.055, 0.0, abs(rDist - rPhase * 0.44)) * (1.0 - rPhase);
            totalEmissiveRadiance += vec3(0.14, 0.19, 0.25) * rRing * puddleMask * (1.0 - smoothstep(14.0, 22.0, camDist));
          }

          // Vibrant Visuals Sky-Bounce GI: cool azure sky bounce in shadows + subtle warm ground bounce on overhangs
          float sunFaceDot = dot(vVoxelWorldNormal, uSunDir);
          if (uSkyBounce > 0.01 && uUnderwater < 0.5) {
            float shadowZone = clamp(1.0 - max(sunFaceDot, 0.0), 0.0, 1.0);
            float skyUpMask = smoothstep(-0.35, 0.85, vVoxelWorldUp);
            float groundBounceMask = smoothstep(0.15, -0.85, vVoxelWorldUp);
            vec3 skyBounceCol = uSkyZenithColor * skyUpMask * shadowZone * 0.095 * uSkyBounce;
            vec3 earthBounceCol = mix(uSunGlowColor, vec3(0.46, 0.39, 0.28), 0.55) * groundBounceMask * max(0.18, uSunDir.y + 0.14) * 0.065 * uSkyBounce;
            totalEmissiveRadiance += diffuseColor.rgb * (skyBounceCol + earthBounceCol) * (0.45 + 0.55 * ormSample.r);
          }

          // Bedrock Vibrant Visuals Pixel-Locked Specular Highlights (quantized to 16-texel voxel grid)
          if (uPixelSpecular > 0.01 && sunFaceDot > 0.0 && uSunDir.y > -0.02) {
            float pxGloss = clamp(1.0 - roughnessFactor, 0.0, 1.0);
            float pxSpecMask = max(metalnessFactor * 0.92, max(puddleMask * 0.96, smoothstep(0.32, 0.88, pxGloss) * 0.48));
            if (pxSpecMask > 0.02) {
              vec3 pxWorldPos = (floor(vVoxelWorldPos * 16.0) + 0.5) / 16.0;
              vec3 pxViewDir = normalize(cameraPosition - pxWorldPos);
              vec3 pxHalf = normalize(uSunDir + pxViewDir);
              float pxSpecPow = mix(22.0, 72.0, pxGloss);
              float pxSpec = pow(max(dot(vVoxelWorldNormal, pxHalf), 0.0), pxSpecPow);
              float pxSunElev = smoothstep(-0.02, 0.24, uSunDir.y);
              float pxDistFade = 1.0 - smoothstep(22.0, 56.0, camDist);
              vec3 pxSpecTint = mix(uSunGlowColor, diffuseColor.rgb * 1.12, metalnessFactor * 0.6);
              totalEmissiveRadiance += pxSpecTint * pxSpec * pxSpecMask * uPixelSpecular * pxSunElev * pxDistFade * 0.42;
            }
          }

          // Animated shimmering underwater sunlight caustics with subtle RGB prism dispersion
          if (uCausticsIntensity > 0.01 && vVoxelWorldPos.y < uWaterLevel) {
            float wDepth = max(0.0, uWaterLevel - vVoxelWorldPos.y);
            float upMask = smoothstep(-0.15, 0.55, vVoxelWorldUp);
            float depthFade = exp(-wDepth * 0.13) * smoothstep(0.0, 0.12, wDepth);
            vec2 cp = vVoxelWorldPos.xz * 0.72 + vec2(wDepth * 0.11, -wDepth * 0.09);
            float ct = uWaterTime * 1.45;
            float w1 = sin(cp.x * 2.15 + ct + cos(cp.y * 1.95 - ct * 0.82));
            float w2 = cos(cp.x * 1.75 - ct * 0.92 + sin(cp.y * 2.35 + ct * 1.12));
            float w3 = sin((cp.x - cp.y) * 1.55 + ct * 0.76);
            float netR = pow(clamp(1.0 - abs(w1 + w2 * 0.96) * 0.54, 0.0, 1.0), 3.0);
            float netG = pow(clamp(1.0 - abs(w1 + w2) * 0.54, 0.0, 1.0), 3.0);
            float netB = pow(clamp(1.0 - abs(w1 * 0.96 + w2) * 0.54, 0.0, 1.0), 3.0);
            float net2 = pow(clamp(1.0 - abs(w2 - w3) * 0.58, 0.0, 1.0), 4.0) * 0.65;
            vec3 causticRgb = (vec3(netR, netG, netB) + vec3(net2)) * upMask * depthFade * uCausticsIntensity;
            vec3 causticTint = mix(vec3(0.32, 0.78, 0.96), vec3(0.50, 0.96, 1.10), uUnderwater);
            totalEmissiveRadiance += causticTint * causticRgb * (0.42 + uUnderwater * 0.34);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.98, 1.08), uUnderwater * depthFade * 0.45);
          }`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `// Distance-aware normal attenuation eliminates high-frequency aliasing near the horizon
          float distNormalFade = 1.0 - smoothstep(28.0, 62.0, camDist) * 0.62;
          // Wet puddles flatten micro-bump into glass-smooth water film
          float puddleFlat = 1.0 - puddleMask * 0.72;
          #ifdef USE_NORMALMAP_OBJECTSPACE
            normal = SAMPLE_ATLAS( normalMap, atlasTileUv ).xyz * 2.0 - 1.0;
            #ifdef FLIP_SIDED
              normal = - normal;
            #endif
            #ifdef DOUBLE_SIDED
              normal = normal * faceDirection;
            #endif
            normal = normalize( normalMatrix * normal );
          #elif defined( USE_NORMALMAP_TANGENTSPACE )
            vec3 mapN = SAMPLE_ATLAS( normalMap, atlasTileUv ).xyz * 2.0 - 1.0;
            #if defined( USE_PACKED_NORMALMAP )
              mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
            #endif
            mapN.xy *= normalScale * distNormalFade * puddleFlat;
            normal = normalize( tbn * mapN );
          #elif defined( USE_BUMPMAP )
            normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
          #endif`,
        )
        .replace(
          '#include <fog_fragment>',
          `// Volumetric Aerial Perspective & Golden Mie Forward-Scattering Horizon Mist (subtle & non-milky)
          if (uAerialScatter > 0.01 && uUnderwater < 0.5) {
            float aerialDist = smoothstep(24.0, 86.0, camDist);
            float sunFwd = pow(max(dot(-voxelViewDir, uSunDir), 0.0), 4.5) * smoothstep(-0.06, 0.35, uSunDir.y);
            float valleyMist = exp(-max(0.0, vVoxelWorldPos.y - (uWaterLevel - 1.5)) * 0.11) * smoothstep(22.0, 64.0, camDist);
            vec3 skyTint = mix(uSkyHorizonColor, uSkyZenithColor, 0.22);
            vec3 aerialCol = mix(skyTint, uSunGlowColor, clamp(sunFwd * 0.62, 0.0, 0.72));
            float aerialAmt = clamp((aerialDist * 0.18 + valleyMist * 0.07 + sunFwd * aerialDist * 0.15) * uAerialScatter, 0.0, 0.24);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, aerialCol, aerialAmt);
          }
          #include <fog_fragment>`,
        );
    };
    this.cutoutMaterial = new THREE.MeshStandardMaterial({
      map: atlas.colorTexture,
      normalMap: atlas.normalTexture,
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughnessMap: atlas.roughnessTexture,
      metalnessMap: atlas.metalnessTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: atlas.emissiveTexture,
      emissiveIntensity: 1.05,
      vertexColors: true,
      alphaTest: 0.45,
      roughness: 1.0,
      metalness: 1.0,
      side: THREE.DoubleSide,
    });
    // Gentle breeze sway + Vibrant Visuals Backlit Foliage SSS + Rain Leaf Sheen + Aerial Scatter
    this.cutoutMaterial.customProgramCacheKey = () => 'voxel-cutout-vibrant-v5';
    this.cutoutMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = this.waterTimeUniform;
      shader.uniforms.uSwayEnabled = this.swayEnabledUniform;
      shader.uniforms.uShaderPack = this.shaderPackUniform;
      shader.uniforms.uVibrantStrength = this.vibrantStrengthUniform;
      shader.uniforms.uAerialScatter = this.aerialScatterUniform;
      shader.uniforms.uUnderwater = this.underwaterUniform;
      shader.uniforms.uSkyHorizonColor = this.skyHorizonColorUniform;
      shader.uniforms.uSunGlowColor = this.sunGlowColorUniform;
      shader.uniforms.uWetness = this.wetnessUniform;
      shader.uniforms.uSunDir = this.sunDirUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aSway;
          uniform float uWaterTime;
          uniform float uSwayEnabled;
          varying vec3 vCutoutWorldPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float swayAmt = aSway * uSwayEnabled;
          if (swayAmt > 0.01) {
            float swayPhase = position.x * 0.72 + position.z * 0.64 + position.y * 0.35;
            float gustX = sin(uWaterTime * 1.9 + swayPhase) * 0.046 + sin(uWaterTime * 3.1 + swayPhase * 1.7) * 0.014;
            float gustZ = cos(uWaterTime * 1.55 + swayPhase * 0.9) * 0.03;
            transformed.x += gustX * swayAmt;
            transformed.z += gustZ * swayAmt;
          }
          vCutoutWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uShaderPack;
          uniform float uVibrantStrength;
          uniform float uAerialScatter;
          uniform float uUnderwater;
          uniform vec3 uSkyHorizonColor;
          uniform vec3 uSunGlowColor;
          uniform float uWetness;
          uniform vec3 uSunDir;
          varying vec3 vCutoutWorldPos;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
          float cutoutCavityAo = 1.0;
          #ifdef USE_ROUGHNESSMAP
            vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
            cutoutCavityAo = texelRoughness.r;
            roughnessFactor *= texelRoughness.g;
          #endif
          diffuseColor.rgb *= mix(0.82, 1.04, cutoutCavityAo);
          if (uWetness > 0.01) {
            roughnessFactor = mix(roughnessFactor, max(0.24, roughnessFactor * 0.56), uWetness * 0.72);
            diffuseColor.rgb *= mix(1.0, 0.84, uWetness * 0.55);
          }`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `float metalnessFactor = metalness;
          float cutoutSubsurface = 0.0;
          #ifdef USE_METALNESSMAP
            vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
            cutoutSubsurface = texelMetalness.r;
            metalnessFactor *= texelMetalness.b;
          #endif`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          // Vibrant Visuals Backlit Foliage Subsurface Translucency: emerald-gold sunlight glowing through leaves & flora
          if (cutoutSubsurface > 0.05 && uShaderPack > 0.5 && uSunDir.y > -0.05) {
            vec3 cViewDir = normalize(vCutoutWorldPos - cameraPosition);
            float sunBacklit = pow(clamp(dot(cViewDir, uSunDir), 0.0, 1.0), 2.5);
            float sunElev = smoothstep(-0.05, 0.32, uSunDir.y);
            float vibrantBoost = 1.0 + uVibrantStrength * 0.58;
            float sssAmt = cutoutSubsurface * sunElev * (0.10 + sunBacklit * 0.46) * vibrantBoost;
            vec3 sssTint = mix(vec3(1.12, 1.24, 0.72), vec3(1.22, 1.32, 0.66) * mix(vec3(1.0), uSunGlowColor, 0.45), uVibrantStrength);
            totalEmissiveRadiance += diffuseColor.rgb * sssTint * sssAmt;
          }`,
        )
        .replace(
          '#include <fog_fragment>',
          `if (uAerialScatter > 0.01 && uUnderwater < 0.5) {
            vec3 cToFrag = vCutoutWorldPos - cameraPosition;
            float cDist = length(cToFrag);
            float cAerial = smoothstep(24.0, 86.0, cDist);
            float cSunFwd = pow(max(dot(cToFrag / max(cDist, 0.001), uSunDir), 0.0), 4.5) * smoothstep(-0.06, 0.35, uSunDir.y);
            vec3 cAerialCol = mix(uSkyHorizonColor, uSunGlowColor, clamp(cSunFwd * 0.62, 0.0, 0.72));
            float cAmt = clamp((cAerial * 0.17 + cSunFwd * cAerial * 0.14) * uAerialScatter, 0.0, 0.22);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, cAerialCol, cAmt);
          }
          #include <fog_fragment>`,
        );
    };
    this.waterMaterial = new THREE.MeshStandardMaterial({
      map: atlas.colorTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      roughness: 0.08,
      metalness: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // Шейдеры+ (Vibrant Visuals) Water & Portal Material:
    // Dual-wave procedural normals, live reflected sky-dome gradient + drifting cloud wisps, Schlick Fresnel mirror,
    // crystal turquoise refraction, animated golden sun path & HDR Nether Portal vortex
    this.waterMaterial.customProgramCacheKey = () => 'voxel-water-vibrant-v5';
    this.waterMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = this.waterTimeUniform;
      shader.uniforms.uShaderPack = this.shaderPackUniform;
      shader.uniforms.uVibrantStrength = this.vibrantStrengthUniform;
      shader.uniforms.uWaterReflection = this.waterReflectionUniform;
      shader.uniforms.uSkyZenithColor = this.skyZenithColorUniform;
      shader.uniforms.uSkyHorizonColor = this.skyHorizonColorUniform;
      shader.uniforms.uSunGlowColor = this.sunGlowColorUniform;
      shader.uniforms.uSunDir = this.sunDirUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uWaterTime;
          varying vec3 vWaterWorldPos;
          varying float vWaterUp;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float wRipple = sin(position.x * 1.45 + uWaterTime * 2.2) * 0.034 + cos(position.z * 1.65 - uWaterTime * 1.8) * 0.028;
          if (normal.y > 0.5) {
            transformed.y += wRipple;
          }
          vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vWaterUp = normal.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uWaterTime;
          uniform float uShaderPack;
          uniform float uVibrantStrength;
          uniform float uWaterReflection;
          uniform vec3 uSkyZenithColor;
          uniform vec3 uSkyHorizonColor;
          uniform vec3 uSunGlowColor;
          uniform vec3 uSunDir;
          varying vec3 vWaterWorldPos;
          varying float vWaterUp;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          bool isPortalSurf = (diffuseColor.r > 0.32 && diffuseColor.b > 0.42 && diffuseColor.g < 0.42);
          vec3 waveWorldN = vec3(0.0, 1.0, 0.0);
          if (isPortalSurf) {
            float swirl = sin(vWaterWorldPos.y * 5.2 - uWaterTime * 4.2 + sin(vWaterWorldPos.x * 4.1 + vWaterWorldPos.z * 4.1 + uWaterTime * 2.3));
            float glow = 0.5 + 0.5 * swirl;
            diffuseColor.rgb += vec3(0.28, 0.05, 0.42) * glow;
          } else {
            if (vWaterUp > 0.5) {
              float wx1 = cos(vWaterWorldPos.x * 2.8 + uWaterTime * 2.4 + sin(vWaterWorldPos.z * 1.9 - uWaterTime * 1.5)) * 0.11;
              float wz1 = sin(vWaterWorldPos.z * 3.1 - uWaterTime * 2.1 + cos(vWaterWorldPos.x * 2.2 + uWaterTime * 1.7)) * 0.11;
              float wx2 = cos(vWaterWorldPos.x * 6.2 - vWaterWorldPos.z * 5.4 + uWaterTime * 3.6) * 0.045;
              float wz2 = -sin(vWaterWorldPos.x * 5.4 + vWaterWorldPos.z * 6.0 - uWaterTime * 3.2) * 0.045;
              waveWorldN = normalize(vec3(wx1 + wx2, 1.0, wz1 + wz2));
            }
            float c1 = sin(vWaterWorldPos.x * 2.6 + uWaterTime * 2.15) * cos(vWaterWorldPos.z * 2.4 - uWaterTime * 1.75);
            float c2 = sin(vWaterWorldPos.x * 4.4 - uWaterTime * 1.65 + vWaterWorldPos.z * 3.6) * 0.55;
            float caustic = max(0.0, c1 + c2 * 0.52);
            float sparkle = pow(max(0.0, sin(vWaterWorldPos.x * 7.1 + uWaterTime * 3.4) * cos(vWaterWorldPos.z * 6.8 - uWaterTime * 2.9)), 5.0);
            vec3 wViewDir = normalize(cameraPosition - vWaterWorldPos);
            float nDotV = max(abs(dot(waveWorldN, wViewDir)), 0.0);
            float fresnel = pow(1.0 - nDotV, 3.0);
            float spBoost = 1.0 + uShaderPack * 0.38 + uVibrantStrength * 0.16;

            // Crystal turquoise shallow water body (deep, clean & never washed out)
            vec3 turquoiseMult = mix(vec3(0.84, 1.04, 1.12), vec3(0.42, 0.96, 1.14), uVibrantStrength);
            vec3 waterBody = mix(diffuseColor.rgb, diffuseColor.rgb * turquoiseMult, mix(0.32, 0.68, uVibrantStrength));
            waterBody += vec3(0.04, 0.12, 0.16) * caustic * spBoost + vec3(0.18, 0.26, 0.32) * sparkle * spBoost;

            // Energy-conserving Schlick Fresnel Live Sky-Dome + Drifting Cloud Reflection (Vibrant Visuals)
            if (uWaterReflection > 0.02 && vWaterUp > 0.5) {
              vec3 wRefl = reflect(-wViewDir, waveWorldN);
              float reflUp = clamp(wRefl.y, 0.0, 1.0);
              vec3 reflSky = mix(uSkyHorizonColor, uSkyZenithColor * vec3(0.75, 0.92, 1.15), pow(reflUp, 0.55));
              vec2 cloudUv = vWaterWorldPos.xz * 0.036 + wRefl.xz / max(wRefl.y + 0.28, 0.28) * 0.26 + vec2(uWaterTime * 0.018, 0.0);
              float cWisp = smoothstep(0.38, 0.84, sin(cloudUv.x * 2.1 + cos(cloudUv.y * 1.8)) * 0.5 + 0.5);
              reflSky = mix(reflSky, mix(uSunGlowColor, vec3(0.96), 0.55), cWisp * 0.22 * smoothstep(0.05, 0.45, reflUp));
              reflSky = min(reflSky, vec3(0.92));
              float schlick = clamp((0.06 + 0.94 * pow(1.0 - nDotV, 3.4)) * uWaterReflection, 0.0, 0.72);
              diffuseColor.rgb = mix(waterBody, reflSky, schlick);
            } else {
              diffuseColor.rgb = waterBody + vec3(0.12, 0.22, 0.34) * fresnel;
            }
            diffuseColor.a = clamp(diffuseColor.a + fresnel * 0.14 * uVibrantStrength, 0.66, 0.94);
          }`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          // Apply precomputed dual-wave procedural water normal for crisp sky & sun specular ripples
          if (!isPortalSurf && vWaterUp > 0.5) {
            normal = normalize(mix(normal, normalize((viewMatrix * vec4(waveWorldN, 0.0)).xyz), 0.80));
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          if (isPortalSurf && uShaderPack > 0.5) {
            float pSwirl = 0.55 + 0.45 * sin(vWaterWorldPos.y * 4.8 - uWaterTime * 3.8 + vWaterWorldPos.x * 3.0);
            totalEmissiveRadiance += vec3(0.92, 0.22, 1.48) * pSwirl;
          } else if (!isPortalSurf && uShaderPack > 0.5) {
            vec3 wV = normalize(cameraPosition - vWaterWorldPos);
            float sunVis = smoothstep(-0.02, 0.18, uSunDir.y);
            // Crisp narrow animated golden sun glitter path across water waves (no over-bright washout!)
            if (sunVis > 0.01) {
              vec3 wH = normalize(uSunDir + wV);
              float wGlint = pow(max(dot(waveWorldN, wH), 0.0), mix(52.0, 118.0, uVibrantStrength));
              float wWaveMask = 0.45 + 0.55 * sin(vWaterWorldPos.x * 5.6 + uWaterTime * 3.1) * cos(vWaterWorldPos.z * 5.3 - uWaterTime * 2.7);
              totalEmissiveRadiance += uSunGlowColor * wGlint * wWaveMask * mix(0.32, 0.56, uVibrantStrength) * sunVis;
            }
          }`,
        );
    };

    // Soft radial contact shadow shared by dropped items
    this.dropShadowGeo = new THREE.CircleGeometry(0.22, 12);
    this.dropShadowGeo.rotateX(-Math.PI / 2);
    const shCanvas = document.createElement('canvas');
    shCanvas.width = 32;
    shCanvas.height = 32;
    const shCtx = shCanvas.getContext('2d')!;
    const shGrad = shCtx.createRadialGradient(16, 16, 2, 16, 16, 15);
    shGrad.addColorStop(0, 'rgba(0,0,0,0.42)');
    shGrad.addColorStop(1, 'rgba(0,0,0,0)');
    shCtx.fillStyle = shGrad;
    shCtx.fillRect(0, 0, 32, 32);
    this.dropShadowMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(shCanvas),
      transparent: true,
      depthWrite: false,
    });
    this.dropBlockOpaqueMat = new THREE.MeshStandardMaterial({
      map: this.atlasColorTexture,
      normalMap: this.atlasNormalTexture,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: this.atlasRoughnessTexture,
      metalnessMap: this.atlasMetalnessTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.atlasEmissiveTexture,
      emissiveIntensity: 1.05,
      roughness: 1.0,
      metalness: 1.0,
    });
    this.dropBlockCutoutMat = new THREE.MeshStandardMaterial({
      map: this.atlasColorTexture,
      normalMap: this.atlasNormalTexture,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: this.atlasRoughnessTexture,
      metalnessMap: this.atlasMetalnessTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.atlasEmissiveTexture,
      emissiveIntensity: 1.0,
      transparent: true,
      alphaTest: 0.45,
      roughness: 1.0,
      metalness: 1.0,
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
    this.waypoints = loadWaypoints();

    // Real Global Cloud Co-op Multiplayer client (Firebase Firestore onSnapshot)
    this.multiplayer = new MultiplayerClient(this.scene, {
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

    // Apply initial graphics preset (honoring isSoftwareGl safeguard)
    this.applyGraphicsQuality(this.isSoftwareGl ? 'medium' : 'high', false);

    // Pre-generate core visible chunks around spawn so Title panorama is immediately lush
    this.rebuildInitialChunks();
    this.mobs.spawnInitialPassiveMobs(this.world, spawn.x, spawn.z);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.syncDocumentState();
    this.registerPerfHook();
    this.emitHud(true);
    this.tick();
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
        const budgets = this.perfController.getBudgets();
        const lod = this.distantHorizons.getStats();
        const renderStats = this.postPipeline.getLastRenderStats();
        return {
          avgFrameMs: Math.round(budgets.avgFrameMs * 100) / 100,
          fps: Math.round((1000 / Math.max(1, budgets.avgFrameMs)) * 10) / 10,
          drawCalls: renderStats.calls,
          triangles: renderStats.triangles,
          nearChunks: this.chunkMeshes.size,
          lodRings: lod.ringCount,
          lodDrawCalls: lod.drawCalls,
          lodTriangles: lod.triangles,
          lodPending: lod.pendingRings,
          renderDistance: this.renderDistance,
          nearDetailRadius: this.getNearDetailRadius(),
          graphicsQuality: this.graphicsQuality,
          shaderMode: this.shaderMode,
          pixelRatio: this.renderer.getPixelRatio(),
          isSoftwareGl: this.isSoftwareGl,
        };
      },
    };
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

  private buildAndAttachChunk(cx: number, cz: number): void {
    const key = fastChunkKey(cx, cz);
    const chunk = this.world.getChunk(cx, cz);
    chunk.dirty = false;

    const existing = this.chunkMeshes.get(key);
    if (existing) {
      this.disposeChunkMesh(existing);
    }

    const built = buildChunkGeometry(this.world, cx, cz, this.chunkMeshExtra);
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

    // Update Distant Horizons multi-ring LOD seamlessly for rings nearR..renderDistance (up to 32 chunks!)
    this.distantHorizons.update(this.world, pcx, pcz, this.renderDistance, nearR);

    // Only scan for distant chunk eviction, shadow-range updates & world-data pruning when crossing a chunk boundary
    if (pcx !== this.lastStreamChunkX || pcz !== this.lastStreamChunkZ) {
      this.lastStreamChunkX = pcx;
      this.lastStreamChunkZ = pcz;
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
        if (!this.chunkMeshes.has(key) || !existing || existing.dirty) {
          if (!gotLook) {
            this.camera.getWorldDirection(_camDir);
            lookX = _camDir.x;
            lookZ = _camDir.z;
            gotLook = true;
          }
          const dist = Math.sqrt(dx * dx + dz * dz);
          const forwardDot = dist > 0.01 ? (dx * lookX + dz * lookZ) / dist : 0;
          const score = dist - forwardDot * 1.45;
          pending.push({ cx, cz, score });
        }
      }
    }

    if (pending.length === 0) return;
    if (pending.length > 1) {
      pending.sort((a, b) => a.score - b.score);
    }

    // Adaptive time-budgeted streaming driven by AdaptivePerformanceController
    const startMs = performance.now();
    const perfBudgets = this.perfController.getBudgets();
    const maxPerFrame = this.isSoftwareGl
      ? Math.min(3, perfBudgets.maxChunksPerFrame)
      : perfBudgets.maxChunksPerFrame;
    const budgetMs = this.isSoftwareGl
      ? Math.min(5.0, perfBudgets.chunkBuildBudgetMs)
      : perfBudgets.chunkBuildBudgetMs;
    let builtCount = 0;
    for (let i = 0; i < pending.length; i++) {
      if (builtCount >= maxPerFrame) break;
      if (builtCount > 0 && performance.now() - startMs >= budgetMs) break;
      const item = pending[i];
      const cx = item.cx;
      const cz = item.cz;
      this.world.getChunk(cx, cz);
      // Ensure immediate neighbors exist so chunk seam AO & culling are accurate
      this.world.getChunk(cx + 1, cz);
      this.world.getChunk(cx - 1, cz);
      this.world.getChunk(cx, cz + 1);
      this.world.getChunk(cx, cz - 1);
      this.buildAndAttachChunk(cx, cz);
      builtCount++;
    }
  }

  // --- Public UI Controls ---

  private clearAllInputs(): void {
    this.keys.clear();
    this.leftMouseDown = false;
    this.rightMouseHeld = false;
    this.blockingWithShield = false;
    this.spyglassZooming = false;
    this.horseJumpCharging = false;
    this.horseJumpCharge = 0;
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

  startGame(mode?: GameMode, seed?: string): void {
    if (mode) this.mode = mode;
    if (seed && seed !== this.world.seed) {
      this.resetWorldWithSeed(seed, this.mode);
    } else if (this.appState === 'title') {
      this.inventory = createStarterInventory(this.mode === 'creative');
      this.hp = this.maxHp;
      this.hunger = this.maxHunger;
      this.oxygen = this.maxOxygen;
    }

    this.clearAllInputs();
    this.usingCraftingTable = false;
    this.appState = 'playing';
    this.viewmodelGroup.visible = true;
    this.syncDocumentState();
    this.requestPointerLockSafe();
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

  async connectMultiplayer(roomId: string, playerName: string, isPublic = true): Promise<void> {
    this.mpRoomId = roomId.trim().toUpperCase() || 'SURVIVAL-1';
    this.mpPlayerName = playerName.trim() || 'Стив';
    this.mpError = null;
    this.emitHud(true);
    await this.multiplayer.connect(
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
    void this.multiplayer.disconnect();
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
    const step = 2;
    const cells = Math.floor((radius * 2) / step) + 1;
    const cx0 = Math.round(this.player.x);
    const cz0 = Math.round(this.player.z);
    const colors: string[] = new Array(cells * cells);
    let idx = 0;
    for (let gz = 0; gz < cells; gz++) {
      const wz = cz0 - radius + gz * step;
      for (let gx = 0; gx < cells; gx++) {
        const wx = cx0 - radius + gx * step;
        const topY = this.world.findHighestSolidYIfLoaded(wx, wz);
        if (topY > 0) {
          const id = this.world.getBlock(wx, topY, wz);
          colors[idx++] = BLOCK_MINIMAP_HEX_LUT[id] ?? '#475569';
        } else {
          const biome = this.world.getBiomeAt(wx, wz);
          colors[idx++] =
            biome === 'Desert'
              ? '#c2b280'
              : biome === 'Snowy Peaks'
                ? '#cbd5e1'
                : biome === 'Swamp'
                  ? '#3f5e45'
                  : biome === 'Oak Forest' || biome === 'Birch Forest' || biome === 'Taiga'
                    ? '#2f6a39'
                    : '#4b8340';
        }
      }
    }
    return { size: cells, centerX: cx0, centerZ: cz0, colors };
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
    const parsed = parseChatCommand(raw);
    if (!parsed) {
      const trimmed = raw.trim();
      if (!trimmed) return;
      if (this.mpConnected) {
        this.multiplayer.sendChat(trimmed);
      } else {
        this.chatMessages = [
          ...this.chatMessages,
          {
            id: `local-${Date.now()}`,
            sender: this.mpPlayerName,
            color: '#facc15',
            text: trimmed,
            kind: 'player' as const,
            ts: Date.now(),
          },
        ].slice(-40);
      }
      this.emitHud(true);
      return;
    }

    if (parsed.type === 'help') {
      this.pushSystemChat('Команды: /tp x y z | /give предмет кол-во | /time day/night/sunset | /weather clear/rain/snow | /gamemode survival/creative | /summon warden/pillager/ravager/dolphin/piglin | /raid | /dim overworld/nether/end | /waypoint название | /locate');
    } else if (parsed.type === 'tp') {
      this.teleportTo(parsed.x, parsed.y, parsed.z);
      this.pushSystemChat(`Телепортация в ${parsed.x}, ${parsed.y}, ${parsed.z}`);
    } else if (parsed.type === 'give') {
      addItemToInventory(this.inventory, parsed.itemId, parsed.count);
      this.updateHeldViewmodel();
      this.sound.playPickup();
      this.pushSystemChat(`Выдано: ${parsed.count}× ${tItemName(parsed.itemId)}`);
    } else if (parsed.type === 'time') {
      this.setTimeOfDay(parsed.preset);
      const ruTime =
        parsed.preset === 'dawn'
          ? 'Рассвет'
          : parsed.preset === 'day'
            ? 'День'
            : parsed.preset === 'sunset'
              ? 'Закат'
              : 'Ночь';
      this.pushSystemChat(`Время изменено: ${ruTime}`);
    } else if (parsed.type === 'weather') {
      this.setWeather(parsed.weather, true);
      const ruWeather = parsed.weather === 'rain' ? 'Дождь' : parsed.weather === 'snow' ? 'Снег' : 'Ясно';
      this.pushSystemChat(`Погода изменена: ${ruWeather}`);
    } else if (parsed.type === 'gamemode') {
      this.setGameMode(parsed.mode);
      this.pushSystemChat(`Режим игры: ${parsed.mode === 'creative' ? 'Творческий' : 'Выживание'}`);
    } else if (parsed.type === 'summon') {
      const validMobs: MobKind[] = [
        'pig', 'sheep', 'cow', 'chicken', 'wolf', 'horse', 'villager',
        'zombie', 'skeleton', 'creeper', 'spider', 'blaze', 'wither_boss', 'enderman',
        'warden', 'dolphin', 'guardian', 'piglin', 'pillager', 'evoker', 'ravager',
      ];
      const targetKind = validMobs.find((k) => k === parsed.mob || k.includes(parsed.mob));
      if (!targetKind) {
        this.pushSystemChat(`Неизвестный моб: ${parsed.mob}`);
      } else {
        this.camera.getWorldDirection(_camDir);
        const sx = this.player.x + _camDir.x * 6;
        const sz = this.player.z + _camDir.z * 6;
        const sy = Math.max(this.player.y, this.world.findHighestSolidY(Math.floor(sx), Math.floor(sz)) + 1);
        this.mobs.spawnMob(targetKind, sx, sy, sz);
        this.pushSystemChat(`Призван моб: ${tMob(targetKind)}`);
      }
    } else if (parsed.type === 'raid') {
      this.startPillagerRaid();
    } else if (parsed.type === 'dim') {
      this.travelToDimension(parsed.dimension);
      const ruDim = parsed.dimension === 'nether' ? 'Незер' : parsed.dimension === 'end' ? 'Энд' : 'Обычный мир';
      this.pushSystemChat(`Переход в измерение: ${ruDim}`);
    } else if (parsed.type === 'waypoint') {
      this.addWaypoint(parsed.name);
      this.pushSystemChat(`Сохранена метка «${parsed.name}»`);
    } else if (parsed.type === 'locate') {
      const list = WORLD_LANDMARKS.filter((l) => l.dimension === this.dimension)
        .map((l) => `${l.name}: (${l.x}, ${l.y}, ${l.z})`)
        .join(' · ');
      this.pushSystemChat(`Структуры: ${list}`);
    } else if (parsed.type === 'error') {
      this.pushSystemChat(`Ошибка: ${parsed.message}`);
    }
    this.emitHud(true);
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
      this.showToast('Возрождение у вашей кровати');
    } else {
      const spawn = this.world.findSafeSpawn();
      this.player = createInitialPlayerState(spawn.x, spawn.y, spawn.z, spawn.yaw);
      this.showToast('Возрождение в точке спавна');
    }
    this.hp = this.maxHp;
    this.hunger = this.maxHunger;
    this.oxygen = this.maxOxygen;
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
    this.vibrantStrengthUniform.value = mode === 'vibrant' ? 1.0 : 0.0;
    this.postPipeline.setEnabled(enabled);
    if (!enabled) {
      this.causticsIntensityUniform.value = 0;
      this.underwaterUniform.value = 0;
      this.skyBounceUniform.value = 0;
      this.aerialScatterUniform.value = 0;
      this.pixelSpecularUniform.value = 0;
      this.waterReflectionUniform.value = 0;
      this.opaqueMaterial.emissiveIntensity = 1.15;
      this.cutoutMaterial.emissiveIntensity = 1.05;
      this.renderer.toneMappingExposure = 1.08;
      this.sky.setShaderPackState(false, 1.0, 0);
    }
    this.syncDocumentState();
    if (notify) {
      const label =
        mode === 'vibrant'
          ? 'Шейдеры+: Vibrant Visuals ВКЛ'
          : mode === 'standard'
            ? 'Шейдеры: BSL ВКЛ'
            : 'Шейдеры: ВЫКЛ';
      this.showToast(label);
      this.emitHud(true);
    }
  }

  setShaderPackEnabled(enabled: boolean, notify = true): void {
    this.setShaderMode(enabled ? 'vibrant' : 'off', notify);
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

  travelToDimension(target: DimensionId): void {
    if (target === this.dimension) return;
    this.switchDimension(target);
  }

  private switchDimension(target: DimensionId): void {
    // Unload active dimension's meshes, entities, drops, boats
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
    this.campfireCooks.length = 0;
    this.fluids.clear();
    this.redstone.clear();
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

    if (this.geoMarkerGroup) {
      this.geoMarkerGroup.visible = target === 'overworld';
    }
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
    if (!this.geoMarkerGroup) return;
    this.geoMarkerGroup.traverse((obj) => {
      if (obj instanceof THREE.Sprite) {
        const mat = obj.material as THREE.SpriteMaterial;
        mat.map?.dispose();
        mat.dispose();
      } else if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else {
          mat.dispose();
        }
      }
    });
    this.scene.remove(this.geoMarkerGroup);
    this.geoMarkerGroup = null;
  }

  private createGeoPlaceSignSprite(
    title: string,
    subtitle: string,
    accentHex: string,
  ): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Outer shadow frame
      ctx.fillStyle = 'rgba(10, 14, 22, 0.86)';
      ctx.fillRect(8, 10, 496, 104);

      // Accent top bar + crisp voxel border
      ctx.fillStyle = accentHex;
      ctx.fillRect(8, 10, 496, 8);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 12, 492, 100);

      // Subtle inner highlight line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 22, 480, 84);

      // Title
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 31px "Segoe UI", system-ui, -apple-system, sans-serif';
      const clippedTitle = title.length > 26 ? `${title.slice(0, 25)}…` : title;
      ctx.fillStyle = '#020617';
      ctx.fillText(clippedTitle, 258, 56);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(clippedTitle, 256, 54);

      // Subtitle (category / rating / distance)
      ctx.font = '600 21px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(subtitle, 256, 91);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(8.4, 2.1, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  private rebuildGeoPlaceMarkers(profile: GeoWorldProfile): void {
    this.clearGeoPlaceMarkers();
    const group = new THREE.Group();
    group.name = 'GeoPlaceMarkers';

    const addLandmarkBeam = (x: number, baseY: number, z: number, colorHex: string, height = 26) => {
      const geo = new THREE.CylinderGeometry(0.14, 0.24, height, 6, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const beam = new THREE.Mesh(geo, mat);
      beam.position.set(x + 0.5, baseY + height * 0.5, z + 0.5);
      beam.renderOrder = 6;
      group.add(beam);
    };

    const majorTypes = new Set<GeoWorldPlace['archetype']>(['landmark', 'skyscraper', 'worship', 'civic']);

    for (const place of profile.places) {
      const surfY = Math.max(SEA_LEVEL + 1, this.overworldWorld.getSurfaceHeightAt(place.x, place.z));
      const structH = getGeoArchetypeHeight(place.archetype);
      const ratingPart = typeof place.rating === 'number' ? `★ ${place.rating.toFixed(1)} · ` : '';
      const distPart = place.distanceMeters > 0 ? `${place.distanceMeters} м` : 'рядом';
      const subtitle = `${ratingPart}${getGeoArchetypeLabelRu(place.archetype)} · ${distPart}`;

      const sprite = this.createGeoPlaceSignSprite(place.name, subtitle, place.color);
      sprite.position.set(place.x + 0.5, surfY + structH + 2.5, place.z + 0.5);
      group.add(sprite);

      if (majorTypes.has(place.archetype)) {
        addLandmarkBeam(place.x, surfY + Math.max(2, structH - 2), place.z, place.color, 26);
      }
    }

    group.visible = this.dimension === 'overworld';
    this.scene.add(group);
    this.geoMarkerGroup = group;
  }

  resetWorldFromGeoProfile(profile: GeoWorldProfile, mode: GameMode = this.mode): void {
    this.resetWorldWithSeed(profile.seed, mode, profile);
    this.gmapsOpenedFromTitle = false;
    this.appState = 'playing';
    this.emitHud(true);
  }

  resetWorldWithSeed(seed: string, mode: GameMode = this.mode, geoProfile?: GeoWorldProfile): void {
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
    this.campfireCooks.length = 0;
    this.particleSystem.clear();
    this.openedChests.clear();
    this.chestStorages.clear();
    this.activeChestKey = null;
    this.activeBeaconPos = null;
    this.activeBeaconAura = null;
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
    this.endReturnPortalOpened = false;

    this.mode = mode;
    this.geoProfile = geoProfile ?? null;
    this.overworldWorld = new VoxelWorld(seed, 'overworld', geoProfile);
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
    if (geoProfile?.syncEnvironment && geoProfile.environment) {
      this.sky.timeOfDay = geoProfile.environment.minecraftTimeOfDay;
      this.sky.setWeather(geoProfile.environment.minecraftWeather, true);
    } else {
      this.sky.timeOfDay = 0.22;
      this.sky.setWeather('clear', true);
    }
    this.sky.dayCount = 1;
    this.weatherSystem.clear();

    this.rebuildInitialChunks();
    this.mobs.spawnInitialPassiveMobs(this.world, spawn.x, spawn.z);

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
      beacons: Array.from(this.beaconBeams.values()).map((b) => ({
        x: b.x,
        y: b.y,
        z: b.z,
        effect: b.effect,
      })),
      armor: { ...this.armor },
      selectedSlot: this.selectedSlot,
      blocksMined: this.blocksMined,
      blocksPlaced: this.blocksPlaced,
      mobsDefeated: this.mobsDefeated,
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
      this.resetWorldWithSeed(data.seed || 'MINECRAFT-42', data.mode || 'survival');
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

  saveWorld(): boolean {
    try {
      const data = this.exportWorldSnapshot();
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
      this.showToast('Мир сохранён!');
      this.emitHud(true);
      return true;
    } catch {
      this.showToast('Не удалось сохранить мир');
      return false;
    }
  }

  loadSavedWorld(): boolean {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw) as SavedWorldData;
      return this.importWorldSnapshot(data);
    } catch {
      return false;
    }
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

    // Space: charge Horse high-jump when riding, or normal jump / Creative flight toggle
    if (e.code === 'Space' && !e.repeat) {
      if (this.ridingHorseId !== null) {
        this.horseJumpCharging = true;
        this.horseJumpCharge = 0.08;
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
    if (e.code === 'Space' && this.horseJumpCharging && this.ridingHorseId !== null) {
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
      // Middle-click pick-block!
      e.preventDefault();
      const picked = this.currentTarget.blockId;
      if (this.mode === 'creative') {
        this.giveCreativeItem(picked);
      } else {
        const idx = this.inventory.findIndex((s) => s?.id === picked);
        if (idx >= 0 && idx < HOTBAR_SIZE) {
          this.selectHotbarSlot(idx);
        }
      }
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
    const sens = this.spyglassZooming ? 0.0022 * 0.28 : this.quickZooming ? 0.0022 * 0.48 : 0.0022;
    if (this.pointerLocked) {
      if (this.pointerLockGraceMoves > 0) {
        this.pointerLockGraceMoves--;
        return;
      }
      if (Math.abs(e.movementX) > 180 || Math.abs(e.movementY) > 180) {
        return;
      }
      this.player.yaw -= e.movementX * sens;
      this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - e.movementY * sens, -Math.PI / 2 + 0.03, Math.PI / 2 - 0.03);
    } else if (this.dragLooking) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.player.yaw -= dx * sens * 1.4;
      this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - dy * sens * 1.4, -Math.PI / 2 + 0.03, Math.PI / 2 - 0.03);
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
    const eyeOrigin = new THREE.Vector3(this.player.x, this.player.y + PLAYER_EYE_HEIGHT, this.player.z);

    // Check Ender Dragon & End Crystal melee strikes in The End
    if (this.dimension === 'end') {
      const crystalId = this.endBoss.raycastCrystal(this.endDragon, eyeOrigin, _camDir, 6.0);
      if (crystalId !== null) {
        this.hitMarkerTimer = 0.24;
        this.hitMarkerCrit = true;
        this.handleEndCrystalDestroyed(crystalId);
        return;
      }
      if (this.endBoss.raycastDragon(this.endDragon, eyeOrigin, _camDir, 7.5)) {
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

    const isFallingCrit = !this.player.onGround && !this.player.inWater && this.player.vy < -0.6 && chargeMult > 0.85;
    const sharpnessBonus = getSharpnessBonusDamage(heldStack);
    const { damage: rawDmg, critical } = computeAttackDamage(heldId, isFallingCrit, sharpnessBonus);
    const dmg = Math.max(1, Math.round(rawDmg * chargeMult));
    const killed = this.mobs.damageMob(hitMob, dmg, this.player.x, this.player.z);
    this.wearSelectedSlotDurability(1);
    this.sound.playHurt();
    this.hitstopTimer = critical ? 0.055 : 0.04;
    this.hitMarkerTimer = critical ? 0.30 : 0.22;
    this.hitMarkerCrit = critical;
    this.lastHitMobId = killed ? null : hitMob.id;
    this.lastHitMobTimer = killed ? 0 : 2.6;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + (critical ? 0.24 : 0.16));
    this.spawnParticles(hitMob.x, hitMob.y + 0.9, hitMob.z, critical ? '#ffe066' : '#e04a4a', killed ? 18 : critical ? 12 : 7);
    if (critical) {
      this.showToast(`Критический удар! (-${dmg})`);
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
    for (const cart of this.minecarts) {
      const dist = Math.hypot(cart.x - this.player.x, cart.y - this.player.y, cart.z - this.player.z);
      if (dist < 2.8) {
        this.ridingMinecartId = cart.id;
        this.player.x = cart.x;
        this.player.y = cart.y + 0.25;
        this.player.z = cart.z;
        this.sound.playMinecartClick();
        this.showToast('Вы сели в вагонетку · W/S — ехать, C или Shift — выйти');
        this.emitHud(true);
        return;
      }
    }
    for (const boat of this.boats) {
      const dist = Math.hypot(boat.x - this.player.x, boat.y - this.player.y, boat.z - this.player.z);
      if (dist < 2.8) {
        this.ridingBoatId = boat.id;
        this.player.x = boat.x;
        this.player.y = boat.y + 0.35;
        this.player.z = boat.z;
        this.showToast('Вы сели в лодку · WASD — грести, Shift/Пробел — выйти');
        this.emitHud(true);
        return;
      }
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
          hitMob.riderControlled = true;
          this.ridingHorseId = hitMob.id;
          this.horseJumpCharging = false;
          this.horseJumpCharge = 0;
          this.player.x = hitMob.x;
          this.player.y = hitMob.y + 1.02;
          this.player.z = hitMob.z;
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
          this.campfireCooks.push({ x: tx, y: ty, z: tz, resultId: cookedId, timer: 3.0 });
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
        if (this.activeJukebox && this.activeJukebox.x === tx && this.activeJukebox.y === ty && this.activeJukebox.z === tz) {
          const info = getMusicDiscInfo(this.activeJukebox.discId);
          this.stopActiveJukebox(true);
          this.sound.playPickup();
          this.showToast(`Извлечена пластинка: ${info ? info.title : 'Пластинка'}`);
          this.emitHud(true);
          return;
        }
        if (isMusicDisc(heldId)) {
          if (this.activeJukebox) {
            this.stopActiveJukebox(true);
          }
          if (this.mode === 'survival') {
            consumeSlotItem(this.inventory, this.selectedSlot, 1);
            this.updateHeldViewmodel();
          }
          this.activeJukebox = { x: tx, y: ty, z: tz, discId: heldId, noteAccum: 0 };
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
        this.multiplayer.sendBlockDelta(this.dimension, px, py, pz, heldId);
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
      if (heldId === BlockId.AmethystBlock || heldId === BlockId.AmethystCluster) {
        this.sound.playAmethystChime();
      } else {
        this.sound.playBlockPlace(def.sound);
      }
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
  }

  private igniteTnt(bx: number, by: number, bz: number, fuseSeconds = 2.2): void {
    if (this.world.getBlock(bx, by, bz) === BlockId.TNT) {
      this.world.setBlock(bx, by, bz, BlockId.Air);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd93829,
      roughness: 0.7,
      emissive: 0x330800,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.96, 0.96), mat);
    mesh.position.set(bx + 0.5, by + 0.5, bz + 0.5);
    this.scene.add(mesh);

    this.primedTnts.push({
      x: bx + 0.5,
      y: by + 0.5,
      z: bz + 0.5,
      vy: 3.4,
      fuse: fuseSeconds,
      mesh,
    });
    this.sound.playCreeperHiss();
    this.unlockAdvancement('demolitionist');
    this.spawnParticles(bx + 0.5, by + 1.05, bz + 0.5, '#ffcf5c', 8);
    this.showToast('Динамит подожжён! Отойдите!');
    this.emitHud(true);
  }

  private updatePrimedTnts(dt: number): void {
    for (let i = this.primedTnts.length - 1; i >= 0; i--) {
      const t = this.primedTnts[i];
      t.fuse -= dt;
      t.vy -= 22 * dt;
      const ny = t.y + t.vy * dt;
      if (t.vy < 0 && isBlockSolid(this.world.getBlock(Math.floor(t.x), Math.floor(ny - 0.48), Math.floor(t.z)))) {
        t.y = Math.floor(ny - 0.48) + 1.48;
        t.vy = 0;
      } else {
        t.y = Math.max(1.5, ny);
      }

      const pulse = 1 + Math.sin(t.fuse * 26) * 0.08 + Math.max(0, 0.45 - t.fuse) * 0.3;
      t.mesh.position.set(t.x, t.y, t.z);
      t.mesh.scale.set(pulse, pulse, pulse);
      const mat = t.mesh.material as THREE.MeshStandardMaterial;
      const flash = Math.sin(t.fuse * 22) > 0;
      mat.color.setHex(flash ? 0xffffff : 0xd93829);
      mat.emissive.setHex(flash ? 0xffbb66 : 0x330800);

      if (Math.random() < dt * 14) {
        this.spawnParticles(t.x, t.y + 0.55, t.z, flash ? '#ffe082' : '#666666', 1);
      }

      if (t.fuse <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.primedTnts.splice(i, 1);
        this.detonateExplosion(t.x, t.y, t.z, 3.6);
      }
    }
  }

  private clearPrimedTnts(): void {
    for (const t of this.primedTnts) {
      this.scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      (t.mesh.material as THREE.Material).dispose();
    }
    this.primedTnts.length = 0;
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
    const group = new THREE.Group();
    const res = getSharedProjectileResources();
    if (kind === 'fireball') {
      const core = new THREE.Mesh(res.fireballCoreGeo, res.fireballCoreMat);
      const aura = new THREE.Mesh(res.fireballAuraGeo, res.fireballAuraMat);
      group.add(core, aura);
    } else if (kind === 'pearl') {
      const orb = new THREE.Mesh(res.pearlGeo, res.pearlMat);
      group.add(orb);
    } else {
      // 3D blocky arrow group using shared cached geometries & materials (zero per-shot GPU allocs!)
      const shaft = new THREE.Mesh(
        res.arrowShaftGeo,
        owner === 'mob' ? res.arrowShaftMobMat : res.arrowShaftPlayerMat,
      );
      const tip = new THREE.Mesh(
        res.arrowTipGeo,
        owner === 'mob' ? res.arrowTipMobMat : res.arrowTipPlayerMat,
      );
      tip.position.z = 0.34;
      const fletch = new THREE.Mesh(res.arrowFletchGeo, res.arrowFletchMat);
      fletch.position.z = -0.28;
      group.add(shaft, tip, fletch);
    }
    group.position.set(sx, sy, sz);
    group.lookAt(sx + vx, sy + vy, sz + vz);
    this.scene.add(group);

    this.flyingArrows.push({
      x: sx,
      y: sy,
      z: sz,
      vx,
      vy,
      vz,
      life: kind === 'arrow' ? 10 : 6,
      stuck: false,
      owner,
      kind,
      damage,
      mesh: group,
    });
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
    const group = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x9c7240, roughness: 0.78 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x6f4e29, roughness: 0.85 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.56), hullMat);
    base.position.y = 0.08;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 1.56), hullMat);
    leftWall.position.set(-0.52, 0.28, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 1.56), hullMat);
    rightWall.position.set(0.52, 0.28, 0);
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 0.14), trimMat);
    frontWall.position.set(0, 0.28, -0.71);
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 0.14), trimMat);
    backWall.position.set(0, 0.28, 0.71);
    const oarL = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.14), trimMat);
    oarL.position.set(-0.78, 0.38, 0.1);
    const oarR = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.14), trimMat);
    oarR.position.set(0.78, 0.38, 0.1);
    group.add(base, leftWall, rightWall, frontWall, backWall, oarL, oarR);
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.scene.add(group);
    this.boats.push({ id: this.nextBoatId++, x, y, z, yaw, vx: 0, vz: 0, mesh: group });
  }

  private dismountBoat(): void {
    const boat = this.boats.find((b) => b.id === this.ridingBoatId);
    this.ridingBoatId = null;
    if (boat) {
      this.player.y = boat.y + 0.9;
      this.player.vy = 3.2;
    }
    this.emitHud(true);
  }

  private clearBoats(): void {
    this.ridingBoatId = null;
    for (const b of this.boats) {
      this.scene.remove(b.mesh);
      b.mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          (obj.material as THREE.Material).dispose();
        }
      });
    }
    this.boats.length = 0;
  }

  private updateBoats(dt: number, forward: number, strafe: number, activePlay: boolean): void {
    for (const b of this.boats) {
      const inWater = this.world.getBlock(Math.floor(b.x), Math.floor(b.y - 0.1), Math.floor(b.z)) === BlockId.Water;
      const isRidden = this.ridingBoatId === b.id;
      if (isRidden && activePlay) {
        if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('Space') || this.virtualJumpHeld) {
          this.dismountBoat();
          continue;
        }
        b.yaw -= strafe * 2.15 * dt;
        const speed = inWater ? 9.8 : 2.6;
        const fwdX = -Math.sin(b.yaw);
        const fwdZ = -Math.cos(b.yaw);
        b.vx = THREE.MathUtils.damp(b.vx, fwdX * forward * speed, 5.5, dt);
        b.vz = THREE.MathUtils.damp(b.vz, fwdZ * forward * speed, 5.5, dt);
        if (inWater && Math.abs(forward) > 0.2 && Math.random() < dt * 10) {
          this.spawnParticles(b.x - fwdX * 0.7, b.y + 0.15, b.z - fwdZ * 0.7, '#bae6fd', 2);
        }
      } else {
        b.vx *= Math.exp(-4 * dt);
        b.vz *= Math.exp(-4 * dt);
      }

      const nx = b.x + b.vx * dt;
      const nz = b.z + b.vz * dt;
      if (!isBlockSolid(this.world.getBlock(Math.floor(nx), Math.floor(b.y + 0.35), Math.floor(b.z)))) {
        b.x = nx;
      } else {
        b.vx = 0;
      }
      if (!isBlockSolid(this.world.getBlock(Math.floor(b.x), Math.floor(b.y + 0.35), Math.floor(nz)))) {
        b.z = nz;
      } else {
        b.vz = 0;
      }

      const bx = Math.floor(b.x);
      const bz = Math.floor(b.z);
      const curBlock = this.world.getBlock(bx, Math.floor(b.y), bz);
      const belowBlock = this.world.getBlock(bx, Math.floor(b.y - 0.2), bz);
      if (curBlock === BlockId.Water) {
        b.y = THREE.MathUtils.damp(b.y, Math.floor(b.y) + 0.82, 8, dt);
      } else if (belowBlock === BlockId.Water) {
        b.y = THREE.MathUtils.damp(b.y, Math.floor(b.y - 0.2) + 0.82, 8, dt);
      } else if (!isBlockSolid(belowBlock)) {
        b.y = Math.max(2, b.y - 8 * dt);
      }

      const bob = inWater ? Math.sin(this.waterTimeUniform.value * 3.1 + b.id) * 0.045 : 0;
      b.mesh.position.set(b.x, b.y + bob, b.z);
      b.mesh.rotation.y = b.yaw;

      if (isRidden) {
        this.player.x = b.x;
        this.player.y = b.y + 0.35 + bob;
        this.player.z = b.z;
        this.player.vx = b.vx;
        this.player.vy = 0;
        this.player.vz = b.vz;
        this.player.onGround = true;
      }
    }
  }

  // --- Minecarts, Rideable Horses, Beacons, Campfires & Jukebox ---

  private hasSpyglass(): boolean {
    if (this.getHeldItem() === BlockId.Spyglass) return true;
    if (this.offhandSlot?.id === BlockId.Spyglass) return true;
    return this.inventory.some((s) => s?.id === BlockId.Spyglass);
  }

  private spawnMinecart(x: number, y: number, z: number, yaw: number): void {
    const group = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.42, metalness: 0.72 });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x2f343c, roughness: 0.65, metalness: 0.55 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x24282e, roughness: 0.4, metalness: 0.8 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.1, 1.06), innerMat);
    floor.position.y = 0.14;
    const leftW = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 1.08), steelMat);
    leftW.position.set(-0.4, 0.42, 0);
    const rightW = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 1.08), steelMat);
    rightW.position.set(0.4, 0.42, 0);
    const frontW = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.1), steelMat);
    frontW.position.set(0, 0.42, -0.5);
    const backW = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.1), steelMat);
    backW.position.set(0, 0.42, 0.5);
    group.add(floor, leftW, rightW, frontW, backW);

    const wheelCoords: [number, number][] = [
      [-0.36, -0.32],
      [0.36, -0.32],
      [-0.36, 0.32],
      [0.36, 0.32],
    ];
    for (const [wx, wz] of wheelCoords) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.18), wheelMat);
      w.position.set(wx, 0.09, wz);
      group.add(w);
    }

    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.scene.add(group);
    this.minecarts.push({
      id: this.nextMinecartId++,
      x,
      y,
      z,
      vx: 0,
      vz: 0,
      yaw,
      clickAccum: 0,
      mesh: group,
    });
  }

  private tryBreakMinecart(): boolean {
    if (this.minecarts.length === 0) return false;
    this.camera.getWorldDirection(_camDir);
    const eyeY = this.player.y + (this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    for (let i = this.minecarts.length - 1; i >= 0; i--) {
      const cart = this.minecarts[i];
      const dx = cart.x - this.player.x;
      const dy = cart.y + 0.35 - eyeY;
      const dz = cart.z - this.player.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 4.2 || dist < 0.2) continue;
      const dot = (dx * _camDir.x + dy * _camDir.y + dz * _camDir.z) / dist;
      if (dot > 0.92) {
        if (this.ridingMinecartId === cart.id) {
          this.dismountMinecart();
        }
        this.scene.remove(cart.mesh);
        cart.mesh.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            (obj.material as THREE.Material).dispose();
          }
        });
        this.minecarts.splice(i, 1);
        this.sound.playBlockBreak('stone');
        this.spawnParticles(cart.x, cart.y + 0.4, cart.z, '#94a3b8', 10);
        if (this.mode === 'survival') {
          this.spawnDrop(BlockId.Minecart, 1, cart.x, cart.y + 0.4, cart.z);
        }
        return true;
      }
    }
    return false;
  }

  private dismountMinecart(): void {
    const cart = this.minecarts.find((c) => c.id === this.ridingMinecartId);
    this.ridingMinecartId = null;
    if (cart) {
      this.player.y = cart.y + 0.9;
      this.player.vy = 2.8;
    }
    this.emitHud(true);
  }

  private clearMinecarts(): void {
    this.ridingMinecartId = null;
    for (const c of this.minecarts) {
      this.scene.remove(c.mesh);
      c.mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          (obj.material as THREE.Material).dispose();
        }
      });
    }
    this.minecarts.length = 0;
  }

  private updateMinecarts(dt: number, forward: number, activePlay: boolean): void {
    for (const cart of this.minecarts) {
      const isRidden = this.ridingMinecartId === cart.id;
      if (isRidden && activePlay) {
        if (
          this.keys.has('KeyC') ||
          this.keys.has('ControlLeft') ||
          this.keys.has('ShiftLeft') ||
          this.keys.has('ShiftRight')
        ) {
          this.dismountMinecart();
          continue;
        }
      }

      const res = stepMinecartOnRails(
        cart,
        (bx, by, bz) => this.world.getBlock(bx, by, bz),
        isRidden && activePlay ? forward : 0,
        this.player.yaw,
        dt,
      );

      if (res.onRail && res.speed > 1.0) {
        cart.clickAccum += res.speed * dt;
        if (cart.clickAccum >= 2.2) {
          cart.clickAccum = 0;
          if (isRidden) this.sound.playMinecartClick();
        }
        if (res.onPoweredRail && Math.random() < dt * 14) {
          this.spawnParticles(cart.x, cart.y + 0.12, cart.z, '#ef4444', 1);
        }
      }

      cart.mesh.position.set(cart.x, cart.y, cart.z);
      cart.mesh.rotation.y = cart.yaw;

      if (isRidden) {
        this.player.x = cart.x;
        this.player.y = cart.y + 0.28;
        this.player.z = cart.z;
        this.player.vx = cart.vx;
        this.player.vy = 0;
        this.player.vz = cart.vz;
        this.player.onGround = true;
      }
    }
  }

  private dismountHorse(): void {
    if (this.ridingHorseId === null) return;
    const horse = this.mobs.mobs.find((m) => m.id === this.ridingHorseId);
    if (horse) {
      horse.riderControlled = false;
      this.player.x = horse.x + 0.9;
      this.player.y = horse.y + 0.4;
      this.player.z = horse.z;
    }
    this.ridingHorseId = null;
    this.horseJumpCharging = false;
    this.horseJumpCharge = 0;
    this.emitHud(true);
  }

  private releaseHorseJump(): void {
    this.horseJumpCharging = false;
    const charge = this.horseJumpCharge;
    this.horseJumpCharge = 0;
    if (this.ridingHorseId === null) return;
    const horse = this.mobs.mobs.find((m) => m.id === this.ridingHorseId);
    if (!horse || horse.dead) return;
    const onGround = isBlockSolid(
      this.world.getBlock(Math.floor(horse.x), Math.floor(horse.y - 0.12), Math.floor(horse.z)),
    );
    if (onGround) {
      horse.vy = computeHorseJumpVelocity(charge);
      this.sound.playHorseNeigh();
      this.spawnParticles(horse.x, horse.y + 0.15, horse.z, '#fde68a', 8);
    }
    this.emitHud(true);
  }

  private updateRidingHorse(dt: number, forward: number, strafe: number, activePlay: boolean): void {
    if (this.ridingHorseId === null) return;
    const horse = this.mobs.mobs.find((m) => m.id === this.ridingHorseId);
    if (!horse || horse.dead) {
      this.ridingHorseId = null;
      this.horseJumpCharging = false;
      this.horseJumpCharge = 0;
      return;
    }

    if (activePlay && (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ShiftLeft'))) {
      this.dismountHorse();
      return;
    }

    if (this.horseJumpCharging) {
      this.horseJumpCharge = Math.min(1, this.horseJumpCharge + dt / 0.72);
    }

    const gallopSpeed = 9.4;
    const sinY = Math.sin(this.player.yaw);
    const cosY = Math.cos(this.player.yaw);
    const dirX = -sinY * forward + cosY * strafe;
    const dirZ = -cosY * forward - sinY * strafe;
    const len = Math.hypot(dirX, dirZ);
    const targetVx = len > 0.01 ? (dirX / len) * gallopSpeed : 0;
    const targetVz = len > 0.01 ? (dirZ / len) * gallopSpeed : 0;

    horse.vx = THREE.MathUtils.damp(horse.vx, targetVx, 9, dt);
    horse.vz = THREE.MathUtils.damp(horse.vz, targetVz, 9, dt);

    const nx = horse.x + horse.vx * dt;
    const nz = horse.z + horse.vz * dt;
    const curFootY = Math.floor(horse.y + 0.15);

    const blockedX = isBlockSolid(this.world.getBlock(Math.floor(nx), curFootY, Math.floor(horse.z)));
    const headClearX = !isBlockSolid(this.world.getBlock(Math.floor(nx), curFootY + 1, Math.floor(horse.z)));
    if (!blockedX) {
      horse.x = nx;
    } else if (headClearX && !isBlockSolid(this.world.getBlock(Math.floor(nx), curFootY + 2, Math.floor(horse.z)))) {
      // Automatic 1-block horse step-up!
      horse.x = nx;
      horse.y = curFootY + 1.02;
      horse.vy = Math.max(0, horse.vy);
    } else {
      horse.vx = 0;
    }

    const blockedZ = isBlockSolid(this.world.getBlock(Math.floor(horse.x), curFootY, Math.floor(nz)));
    const headClearZ = !isBlockSolid(this.world.getBlock(Math.floor(horse.x), curFootY + 1, Math.floor(nz)));
    if (!blockedZ) {
      horse.z = nz;
    } else if (headClearZ && !isBlockSolid(this.world.getBlock(Math.floor(horse.x), curFootY + 2, Math.floor(nz)))) {
      horse.z = nz;
      horse.y = curFootY + 1.02;
      horse.vy = Math.max(0, horse.vy);
    } else {
      horse.vz = 0;
    }

    // Gravity & floor collision
    horse.vy -= 26 * dt;
    const ny = horse.y + horse.vy * dt;
    const groundBelow = this.world.getBlock(Math.floor(horse.x), Math.floor(ny - 0.05), Math.floor(horse.z));
    if (horse.vy <= 0 && isBlockSolid(groundBelow)) {
      horse.y = Math.floor(ny - 0.05) + 1.0;
      horse.vy = 0;
    } else {
      horse.y = Math.max(2, ny);
    }

    // Smoothly align horse heading toward travel direction or rider view
    const desiredYaw = Math.hypot(horse.vx, horse.vz) > 0.4 ? Math.atan2(-horse.vx, -horse.vz) : this.player.yaw;
    let diff = desiredYaw - horse.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    horse.yaw += diff * Math.min(1, dt * 10);

    // Sync player seated on saddle
    this.player.x = horse.x;
    this.player.y = horse.y + 1.02;
    this.player.z = horse.z;
    this.player.vx = horse.vx;
    this.player.vy = horse.vy;
    this.player.vz = horse.vz;
    this.player.onGround = horse.vy === 0;
  }

  private beaconKey(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  private getBeaconColorHex(effect: BeaconEffectId | null): number {
    switch (effect) {
      case 'speed':
        return 0x38bdf8;
      case 'haste':
        return 0xfacc15;
      case 'jump_boost':
        return 0x4ade80;
      case 'regeneration':
        return 0xf472b6;
      default:
        return 0x99f6e4;
    }
  }

  private syncBeaconAt(x: number, y: number, z: number, overrideEffect?: BeaconEffectId | null): void {
    const key = this.beaconKey(x, y, z);
    const existing = this.beaconBeams.get(key);
    if (this.world.getBlock(x, y, z) !== BlockId.Beacon) {
      if (existing) {
        this.removeBeaconBeam(key);
      }
      return;
    }

    const effect = overrideEffect !== undefined ? overrideEffect : existing?.effect ?? null;
    const tier = computeBeaconPyramidTier((bx, by, bz) => this.world.getBlock(bx, by, bz), x, y, z);
    const skyClear = hasBeaconSkyAccess((bx, by, bz) => this.world.getBlock(bx, by, bz), x, y, z);
    const beamColor = this.getBeaconColorHex(effect);

    if (!existing) {
      const group = new THREE.Group();
      const beamHeight = 72;
      const innerGeo = new THREE.CylinderGeometry(0.15, 0.15, beamHeight, 8, 1, true);
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const innerBeam = new THREE.Mesh(innerGeo, innerMat);
      innerBeam.position.y = beamHeight * 0.5 + 0.5;

      const outerGeo = new THREE.CylinderGeometry(0.32, 0.32, beamHeight, 8, 1, true);
      const outerMat = new THREE.MeshBasicMaterial({
        color: beamColor,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const outerBeam = new THREE.Mesh(outerGeo, outerMat);
      outerBeam.position.y = beamHeight * 0.5 + 0.5;

      group.add(innerBeam, outerBeam);
      group.position.set(x + 0.5, y, z + 0.5);
      group.visible = skyClear && tier >= 1;
      this.scene.add(group);
      this.beaconBeams.set(key, { x, y, z, effect, group, innerBeam, outerBeam });
    } else {
      existing.effect = effect;
      existing.group.visible = skyClear && tier >= 1;
      (existing.outerBeam.material as THREE.MeshBasicMaterial).color.setHex(beamColor);
    }
  }

  private refreshBeaconsNear(px: number, py: number, pz: number): void {
    for (const b of this.beaconBeams.values()) {
      const inColumn = b.x === px && b.z === pz && py > b.y;
      const inPyramid = Math.abs(b.x - px) <= 4 && Math.abs(b.z - pz) <= 4 && py <= b.y && py >= b.y - 4;
      if (inColumn || inPyramid) {
        this.syncBeaconAt(b.x, b.y, b.z);
      }
    }
  }

  private removeBeaconBeam(key: string): void {
    const rec = this.beaconBeams.get(key);
    if (!rec) return;
    this.scene.remove(rec.group);
    rec.innerBeam.geometry.dispose();
    (rec.innerBeam.material as THREE.Material).dispose();
    rec.outerBeam.geometry.dispose();
    (rec.outerBeam.material as THREE.Material).dispose();
    this.beaconBeams.delete(key);
  }

  private clearBeaconBeams(): void {
    for (const key of Array.from(this.beaconBeams.keys())) {
      this.removeBeaconBeam(key);
    }
    this.activeBeaconPos = null;
    this.activeBeaconAura = null;
  }

  private updateBeacons(dt: number, activePlay: boolean): void {
    for (const b of this.beaconBeams.values()) {
      if (!b.group.visible) continue;
      b.innerBeam.rotation.y += dt * 1.4;
      b.outerBeam.rotation.y -= dt * 0.9;
    }

    this.beaconScanAccum += dt;
    if (this.beaconScanAccum >= 0.65) {
      this.beaconScanAccum = 0;
      let foundAura: BeaconEffectId | null = null;
      for (const b of this.beaconBeams.values()) {
        if (!b.group.visible || !b.effect) continue;
        const tier = computeBeaconPyramidTier((bx, by, bz) => this.world.getBlock(bx, by, bz), b.x, b.y, b.z);
        const radius = getBeaconRadius(tier);
        if (radius <= 0) continue;
        const dist = Math.hypot(this.player.x - (b.x + 0.5), this.player.z - (b.z + 0.5));
        if (dist <= radius) {
          foundAura = b.effect;
          break;
        }
      }
      this.activeBeaconAura = foundAura;
    }

    if (activePlay && this.activeBeaconAura === 'regeneration' && this.hp < this.maxHp) {
      this.beaconRegenAccum += dt;
      if (this.beaconRegenAccum >= 2.2) {
        this.beaconRegenAccum = 0;
        this.hp = Math.min(this.maxHp, this.hp + 1);
      }
    } else {
      this.beaconRegenAccum = 0;
    }
  }

  private updateCampfires(dt: number): void {
    for (let i = this.campfireCooks.length - 1; i >= 0; i--) {
      const job = this.campfireCooks[i];
      job.timer -= dt;
      if (Math.random() < dt * 8) {
        this.spawnParticles(job.x + 0.5, job.y + 0.58, job.z + 0.5, '#fb923c', 1);
      }
      if (job.timer <= 0) {
        this.campfireCooks.splice(i, 1);
        if (this.world.getBlock(job.x, job.y, job.z) === BlockId.Campfire) {
          this.spawnDrop(
            job.resultId,
            1,
            job.x + 0.5,
            job.y + 0.62,
            job.z + 0.5,
            (Math.random() - 0.5) * 1.2,
            3.6,
            (Math.random() - 0.5) * 1.2,
            0.2,
          );
          this.sound.playCampfireSizzle();
          this.spawnParticles(job.x + 0.5, job.y + 0.65, job.z + 0.5, '#fde047', 8);
        }
      }
    }

    this.campfireSmokeAccum += dt;
    if (this.campfireSmokeAccum >= 0.42) {
      this.campfireSmokeAccum = 0;
      const px = Math.floor(this.player.x);
      const py = Math.floor(this.player.y);
      const pz = Math.floor(this.player.z);
      let emitted = 0;
      for (let dy = -3; dy <= 3 && emitted < 2; dy++) {
        for (let dz = -10; dz <= 10 && emitted < 2; dz++) {
          for (let dx = -10; dx <= 10 && emitted < 2; dx++) {
            if (this.world.getBlock(px + dx, py + dy, pz + dz) === BlockId.Campfire) {
              this.particleSystem.emitBurst(px + dx + 0.5, py + dy + 0.68, pz + dz + 0.5, '#94a3b8', 2, true);
              if (Math.random() < 0.6) {
                this.spawnParticles(px + dx + 0.5, py + dy + 0.45, pz + dz + 0.5, '#ff8c2e', 1);
              }
              emitted++;
            }
          }
        }
      }
    }
  }

  private stopActiveJukebox(returnDisc: boolean): void {
    if (!this.activeJukebox) {
      this.sound.stopJukebox();
      return;
    }
    const jb = this.activeJukebox;
    this.activeJukebox = null;
    this.sound.stopJukebox();
    if (returnDisc && this.mode === 'survival') {
      const added = addItemToInventory(this.inventory, jb.discId, 1);
      if (added <= 0) {
        this.spawnDrop(jb.discId, 1, jb.x + 0.5, jb.y + 1.1, jb.z + 0.5);
      }
      this.updateHeldViewmodel();
    }
  }

  private updateJukebox(dt: number): void {
    if (!this.activeJukebox) return;
    if (this.world.getBlock(this.activeJukebox.x, this.activeJukebox.y, this.activeJukebox.z) !== BlockId.Jukebox) {
      this.stopActiveJukebox(true);
      this.emitHud(true);
      return;
    }
    this.sound.stepJukebox(dt);
    this.activeJukebox.noteAccum += dt;
    if (this.activeJukebox.noteAccum >= 0.48) {
      this.activeJukebox.noteAccum = 0;
      const palette = ['#4ade80', '#38bdf8', '#facc15', '#f472b6', '#c084fc'];
      const color = palette[Math.floor(Math.random() * palette.length)];
      this.spawnParticles(
        this.activeJukebox.x + 0.5 + (Math.random() - 0.5) * 0.35,
        this.activeJukebox.y + 1.15,
        this.activeJukebox.z + 0.5 + (Math.random() - 0.5) * 0.35,
        color,
        2,
      );
    }
  }

  private removeArrowAt(idx: number): void {
    const [a] = this.flyingArrows.splice(idx, 1);
    this.scene.remove(a.mesh);
    // Projectile geometries & materials are shared via sharedProjResources — never dispose per shot!
  }

  private clearArrows(): void {
    while (this.flyingArrows.length > 0) {
      this.removeArrowAt(this.flyingArrows.length - 1);
    }
  }

  private updateArrows(dt: number): void {
    for (let i = this.flyingArrows.length - 1; i >= 0; i--) {
      const a = this.flyingArrows[i];
      a.life -= dt;
      if (a.life <= 0) {
        this.removeArrowAt(i);
        continue;
      }
      if (a.stuck) continue;

      const grav = a.kind === 'fireball' ? 1.5 : a.kind === 'pearl' ? 19 : 18;
      a.vy -= grav * dt;
      const prevX = a.x;
      const prevY = a.y;
      const prevZ = a.z;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.z += a.vz * dt;
      a.mesh.position.set(a.x, a.y, a.z);
      if (a.kind === 'arrow') {
        a.mesh.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);
      } else {
        a.mesh.rotation.x += dt * 7;
        a.mesh.rotation.y += dt * 9;
        if (Math.random() < dt * 18) {
          this.spawnParticles(a.x, a.y, a.z, a.kind === 'fireball' ? '#ff7b00' : '#a855f7', 1);
        }
      }

      if (a.owner === 'mob') {
        // Skeleton arrow or Blaze/Boss fireball hitting the player
        const pHoriz = Math.hypot(this.player.x - a.x, this.player.z - a.z);
        if (pHoriz < 0.68 && a.y >= this.player.y && a.y <= this.player.y + 1.9) {
          if (a.kind === 'fireball') {
            if (!hasStatusEffect(this.statusEffects, 'fire_resistance')) {
              this.damagePlayer(a.damage);
            }
            this.spawnParticles(a.x, a.y, a.z, '#ff6b00', 14);
          } else {
            this.damagePlayer(a.damage);
          }
          this.removeArrowAt(i);
          continue;
        }
      } else if (a.kind === 'arrow') {
        // Player arrow hitting End Crystals or Ender Dragon in The End!
        if (this.dimension === 'end') {
          let hitEndTarget = false;
          for (const c of this.endDragon.crystals) {
            if (!c.alive) continue;
            if (Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z) < 1.75) {
              this.handleEndCrystalDestroyed(c.id);
              hitEndTarget = true;
              break;
            }
          }
          if (!hitEndTarget && this.endDragon.phase !== 'dying' && this.endDragon.phase !== 'dead') {
            if (Math.hypot(this.endDragon.x - a.x, this.endDragon.y - a.y, this.endDragon.z - a.z) < 3.9) {
              damageEnderDragon(this.endDragon, a.damage);
              this.sound.playHurt();
              this.spawnParticles(a.x, a.y, a.z, '#f0abfc', 16);
              this.emitHud(true);
              hitEndTarget = true;
            }
          }
          if (hitEndTarget) {
            this.removeArrowAt(i);
            continue;
          }
        }

        // Player arrow hitting mobs
        let hitEntity = false;
        for (const m of this.mobs.mobs) {
          if (m.dead || m.dyingTimer > 0) continue;
          const horiz = Math.hypot(m.x - a.x, m.z - a.z);
          if (horiz < 0.9 && a.y >= m.y - 0.1 && a.y <= m.y + 2.2) {
            const killed = this.mobs.damageMob(m, a.damage, a.x - a.vx, a.z - a.vz);
            this.sound.playHurt();
            this.spawnParticles(m.x, m.y + 0.9, m.z, '#ffe066', killed ? 16 : 9);
            if (killed) this.handleMobKilled(m);
            hitEntity = true;
            break;
          }
        }
        if (hitEntity) {
          this.removeArrowAt(i);
          continue;
        }
      }

      // Check solid block impact
      const hitBlock = this.world.getBlock(Math.floor(a.x), Math.floor(a.y), Math.floor(a.z));
      if (isBlockSolid(hitBlock)) {
        if (a.kind === 'pearl') {
          // Teleport player safely to last open spot before impact
          this.player.x = prevX;
          this.player.y = Math.max(2, prevY + 0.15);
          this.player.z = prevZ;
          this.player.vx = 0;
          this.player.vy = 0;
          this.player.vz = 0;
          this.sound.playAdvancement();
          this.spawnParticles(this.player.x, this.player.y + 0.9, this.player.z, '#c084fc', 22);
          if (this.mode === 'survival') {
            this.damagePlayer(2, true);
          }
          this.showToast('Телепортация Жемчугом Края!');
          this.removeArrowAt(i);
          continue;
        }
        if (a.kind === 'fireball') {
          this.spawnParticles(a.x, a.y, a.z, '#ff8c00', 12);
          this.removeArrowAt(i);
          continue;
        }
        a.stuck = true;
        a.life = Math.min(a.life, 6.5);
        this.sound.playMineTick(getItemDef(hitBlock).sound);
        this.spawnParticles(a.x, a.y, a.z, getItemDef(hitBlock).particleColor, 4);
      }
    }
  }

  private handleEndCrystalDestroyed(crystalId: number): void {
    const res = destroyEndCrystal(this.endDragon, crystalId);
    if (!res.destroyed || !res.pos) return;
    const { x, y, z } = res.pos;
    this.sound.playExplosion();
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);
    this.spawnParticles(x, y, z, '#f0abfc', 30);
    this.spawnParticles(x, y + 0.4, z, '#f97316', 18);
    const remaining = this.endDragon.crystals.filter((c) => c.alive).length;
    if (res.feedbackDamage > 0) {
      this.showToast(`Кристалл Края разрушен! Дракон получил урон (-${res.feedbackDamage} HP) · Осталось: ${remaining}`);
    } else {
      this.showToast(`Кристалл Края уничтожен! (Осталось: ${remaining})`);
    }
    this.emitHud(true);
  }

  private updateEndDimensionAndProjectiles(dt: number, activePlay: boolean): void {
    // 1. Step colorful Firework Rockets in all dimensions
    for (let i = this.endBoss.fireworks.length - 1; i >= 0; i--) {
      const f = this.endBoss.fireworks[i];
      f.fuse -= dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      f.mesh.position.set(f.x, f.y, f.z);
      if (Math.random() < dt * 28) {
        this.spawnParticles(f.x, f.y - 0.25, f.z, '#fef08a', 2);
      }
      if (f.fuse <= 0) {
        this.sound.playFireworkBurst();
        for (const col of f.colors) {
          this.spawnParticles(f.x, f.y, f.z, col, 14);
        }
        this.scene.remove(f.mesh);
        this.endBoss.fireworks.splice(i, 1);
      }
    }

    // 2. Step floating Thrown Eyes of Ender guiding toward the Stronghold
    for (let i = this.endBoss.thrownEyes.length - 1; i >= 0; i--) {
      const e = this.endBoss.thrownEyes[i];
      e.ttl -= dt;
      const dx = e.targetX - e.x;
      const dz = e.targetZ - e.z;
      const horiz = Math.hypot(dx, dz) || 1;
      e.x += (dx / horiz) * 7.5 * dt;
      e.z += (dz / horiz) * 7.5 * dt;
      e.y += (e.ttl > 1.2 ? 1.8 : -0.6) * dt;
      e.mesh.position.set(e.x, e.y, e.z);
      e.mesh.rotation.y += dt * 5;
      if (Math.random() < dt * 20) {
        this.spawnParticles(e.x, e.y, e.z, Math.random() > 0.4 ? '#34d399' : '#c084fc', 1);
      }
      if (e.ttl <= 0) {
        this.spawnParticles(e.x, e.y, e.z, '#34d399', 12);
        this.scene.remove(e.mesh);
        this.endBoss.thrownEyes.splice(i, 1);
      }
    }

    if (this.dimension !== 'end') return;

    // 3. Step Ender Dragon Boss AI, Crystal Healing Beam & Fireball Breath Attacks
    const dragonTick = stepEnderDragonState(
      this.endDragon,
      dt,
      this.player.x,
      this.player.y,
      this.player.z,
      END_ISLAND_BASE_Y,
    );
    this.endBoss.syncDragon(this.endDragon, true);

    if (this.endDragon.phase !== 'dead') {
      this.activeBoss = {
        name: 'Ender Dragon',
        hp: Math.max(0, Math.ceil(this.endDragon.hp)),
        maxHp: this.endDragon.maxHp,
      };
    }

    if (dragonTick.roared && activePlay) {
      this.sound.playDragonRoar();
    }

    if (dragonTick.fireBreathOrb && activePlay) {
      const b = dragonTick.fireBreathOrb;
      this.endBoss.spawnBreathOrb(b.x, b.y, b.z, b.vx, b.vy, b.vz);
      this.sound.playDragonRoar();
    }

    // Update Dragon Breath Orbs -> spawn lingering Dragon's Breath acid clouds on impact
    for (let i = this.endBoss.breathOrbs.length - 1; i >= 0; i--) {
      const o = this.endBoss.breathOrbs[i];
      o.ttl -= dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;
      o.mesh.position.set(o.x, o.y, o.z);
      o.mesh.rotation.x += dt * 6;
      o.mesh.rotation.y += dt * 8;
      if (Math.random() < dt * 22) {
        this.spawnParticles(o.x, o.y, o.z, '#d946ef', 1);
      }
      const hitSolid = isBlockSolid(this.world.getBlock(Math.floor(o.x), Math.floor(o.y), Math.floor(o.z)));
      if (hitSolid || o.y <= END_ISLAND_BASE_Y + 0.5 || o.ttl <= 0) {
        this.endBoss.spawnAcidCloud(o.x, Math.max(END_ISLAND_BASE_Y + 1, Math.floor(o.y) + 1), o.z);
        this.spawnParticles(o.x, o.y, o.z, '#e879f9', 16);
        this.scene.remove(o.mesh);
        this.endBoss.breathOrbs.splice(i, 1);
      }
    }

    // Update lingering Acid Clouds
    let inAcid = false;
    for (let i = this.endBoss.acidClouds.length - 1; i >= 0; i--) {
      const c = this.endBoss.acidClouds[i];
      c.ttl -= dt;
      const mat = c.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.45, c.ttl * 0.12);
      if (Math.random() < dt * 10) {
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * c.radius;
        this.spawnParticles(c.x + Math.cos(ang) * r, c.y + 0.25, c.z + Math.sin(ang) * r, '#d946ef', 1);
      }
      if (
        activePlay &&
        this.mode === 'survival' &&
        Math.hypot(this.player.x - c.x, this.player.z - c.z) < c.radius &&
        Math.abs(this.player.y - c.y) < 2.2
      ) {
        inAcid = true;
      }
      if (c.ttl <= 0) {
        this.scene.remove(c.mesh);
        mat.dispose();
        this.endBoss.acidClouds.splice(i, 1);
      }
    }
    if (inAcid) {
      this.dragonAcidAccum += dt;
      if (this.dragonAcidAccum >= 0.7) {
        this.dragonAcidAccum = 0;
        this.damagePlayer(2, true);
      }
    } else {
      this.dragonAcidAccum = 0;
    }

    // Victory Finale: Activate Return Portal + Dragon Egg + Reward Elytra & Firework Rockets!
    if (dragonTick.defeatedJustNow && !this.endReturnPortalOpened) {
      this.endReturnPortalOpened = true;
      activateEndReturnPortal(this.endWorld, END_ISLAND_BASE_Y);
      for (const [cx, cz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        this.buildAndAttachChunk(cx, cz);
      }
      addItemToInventory(this.inventory, BlockId.Elytra, 1);
      addItemToInventory(this.inventory, BlockId.FireworkRocket, 16);
      this.addXp(5.0);
      this.unlockAdvancement('free_the_end');
      this.sound.playEndPortalActivate();
      this.sound.playFireworkBurst();
      const celebColors = computeFireworkBurstColors(777);
      for (let k = -1; k <= 1; k++) {
        this.endBoss.spawnFireworkRocket(
          k * 3.5,
          END_ISLAND_BASE_Y + 4,
          0,
          k * 1.2,
          13,
          0,
          0.85 + Math.abs(k) * 0.2,
          celebColors,
        );
      }
      this.showToast('Дракон Края повержен! Награда: Элитры и 16 фейерверков · Портал возврата открыт!');
      this.emitHud(true);
    }

    // Cosmic Void safety below the floating End island
    if (activePlay && this.player.y < -4) {
      if (this.mode === 'creative') {
        this.player.y = END_ISLAND_BASE_Y + 4;
        this.player.vy = 0;
      } else {
        this.voidDamageAccum += dt;
        if (this.voidDamageAccum >= 0.45) {
          this.voidDamageAccum = 0;
          this.damagePlayer(4, true);
        }
      }
    } else {
      this.voidDamageAccum = 0;
    }
  }

  getMinimapData(): MinimapData {
    const gridSize = 21;
    const step = 2;
    const half = (gridSize - 1) / 2;
    const px = Math.floor(this.player.x);
    const pz = Math.floor(this.player.z);

    // O(1) per-column cached terrain sampling (recomputes ONLY on player move or terrainVersion bump!)
    const worldVer = this.world.terrainVersion;
    if (
      px !== this.minimapLastPx ||
      pz !== this.minimapLastPz ||
      worldVer !== this.minimapLastWorldVer ||
      this.dimension !== this.minimapLastDim
    ) {
      this.minimapLastPx = px;
      this.minimapLastPz = pz;
      this.minimapLastWorldVer = worldVer;
      this.minimapLastDim = this.dimension;
      this.minimapTerrainVersion++;

      let idx = 0;
      for (let gz = -half; gz <= half; gz++) {
        const wz = pz + gz * step;
        for (let gx = -half; gx <= half; gx++) {
          const wx = px + gx * step;
          const id = this.world.getMinimapTopBlock(wx, wz);
          this.minimapAbgr[idx] = BLOCK_MINIMAP_ABGR_LUT[id];
          this.minimapColors[idx] = BLOCK_MINIMAP_HEX_LUT[id];
          idx++;
        }
      }
    }

    const maxRange = half * step;
    const mobs = this.minimapMobsScratch;
    mobs.length = 0;
    const allMobs = this.mobs.mobs;
    for (let i = 0; i < allMobs.length; i++) {
      const m = allMobs[i];
      if (m.dead || m.dyingTimer > 0) continue;
      const dx = m.x - this.player.x;
      const dz = m.z - this.player.z;
      if (dx >= -maxRange && dx <= maxRange && dz >= -maxRange && dz <= maxRange) {
        mobs.push({ dx: dx / maxRange, dz: dz / maxRange, hostile: m.hostile });
      }
    }

    const players = this.minimapPlayersScratch;
    players.length = 0;
    for (let i = 0; i < this.mpPlayers.length; i++) {
      const p = this.mpPlayers[i];
      if (p.dimension !== this.dimension) continue;
      const dx = p.x - this.player.x;
      const dz = p.z - this.player.z;
      if (dx >= -maxRange && dx <= maxRange && dz >= -maxRange && dz <= maxRange) {
        players.push({ dx: dx / maxRange, dz: dz / maxRange, color: p.color });
      }
    }

    return {
      gridSize,
      step,
      colors: this.minimapColors,
      abgrPixels: this.minimapAbgr,
      terrainVersion: this.minimapTerrainVersion,
      mobs,
      players,
      yaw: this.player.yaw,
    };
  }

  private detonateExplosion(cx: number, cy: number, cz: number, radius = 3.2): void {
    this.sound.playExplosion();
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.72);
    this.spawnParticles(cx, cy, cz, '#ff9d2e', 28);
    this.particleSystem.emitBurst(cx, cy, cz, '#555555', 22, true);

    const r = Math.ceil(radius);
    const affectedColumns = new Set<string>();
    for (let dy = -r; dy <= r; dy++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.hypot(dx, dy, dz) <= radius) {
            const bx = Math.floor(cx) + dx;
            const by = Math.floor(cy) + dy;
            const bz = Math.floor(cz) + dz;
            const id = this.world.getBlock(bx, by, bz);
            if (id === BlockId.TNT) {
              // Chain-ignite nearby TNT with a short fuse!
              this.igniteTnt(bx, by, bz, 0.55 + Math.random() * 0.35);
            } else if (id !== BlockId.Air && id !== BlockId.Bedrock && id !== BlockId.Obsidian && id !== BlockId.Water) {
              this.world.setBlock(bx, by, bz, BlockId.Air);
              affectedColumns.add(`${bx},${bz}`);
            }
          }
        }
      }
    }

    // Settle overhanging sand/gravel around blast crater
    for (const col of affectedColumns) {
      const [bxStr, bzStr] = col.split(',');
      this.settleGravityAt(Number(bxStr), Math.max(2, Math.floor(cy) - r), Number(bzStr));
    }

    // Blast damage + knockback to nearby mobs & player
    for (const m of [...this.mobs.mobs]) {
      const d = Math.hypot(m.x - cx, m.y - cy, m.z - cz);
      if (d < radius + 1.8) {
        const dmg = Math.max(4, Math.round((1 - d / (radius + 2.2)) * 18));
        this.mobs.damageMob(m, dmg, cx, cz);
      }
    }
    const pDist = Math.hypot(this.player.x - cx, this.player.y - cy, this.player.z - cz);
    if (pDist < radius + 1.4) {
      this.damagePlayer(Math.max(2, Math.round((1 - pDist / (radius + 1.8)) * 10)));
    }
  }

  private updateDynamicLight(dt: number): void {
    const mainLight = getDynamicHeldLightStrength(this.getHeldItem());
    const offLight = getDynamicHeldLightStrength(this.offhandSlot?.id ?? null);
    const heldStrength = Math.max(mainLight, offLight);

    // Periodically scan for the nearest placed Torch / Glowstone / Campfire within 7 blocks
    this.torchScanTimer -= dt;
    if (this.torchScanTimer <= 0) {
      this.torchScanTimer = 0.32;
      const px = Math.floor(this.player.x);
      const py = Math.floor(this.player.y + 1);
      const pz = Math.floor(this.player.z);
      let bestDistSq = 64;
      let found: THREE.Vector3 | null = null;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dz = -6; dz <= 6; dz++) {
          for (let dx = -6; dx <= 6; dx++) {
            const id = this.world.getBlock(px + dx, py + dy, pz + dz);
            if (getBlockEmission(id) >= 12) {
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < bestDistSq) {
                bestDistSq = d2;
                found = new THREE.Vector3(px + dx + 0.5, py + dy + 0.72, pz + dz + 0.5);
              }
            }
          }
        }
      }
      this.nearbyLightPos = found;
    }

    const flicker = 1 + Math.sin(performance.now() * 0.014) * 0.08;
    if (heldStrength > 0 && this.appState === 'playing') {
      this.torchLight.position.set(this.player.x, this.player.y + 1.55, this.player.z);
      this.torchLight.intensity = (1.6 + heldStrength * 2.0) * flicker;
    } else if (this.nearbyLightPos) {
      this.torchLight.position.copy(this.nearbyLightPos);
      this.torchLight.intensity = 2.8 * flicker;
      // Gentle rising torch ember particles
      if (Math.random() < dt * 4.5) {
        this.spawnParticles(
          this.nearbyLightPos.x,
          this.nearbyLightPos.y + 0.08,
          this.nearbyLightPos.z,
          Math.random() > 0.35 ? '#ffb838' : '#777777',
          1,
        );
      }
    } else {
      this.torchLight.intensity = THREE.MathUtils.damp(this.torchLight.intensity, 0, 8, dt);
    }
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
          this.multiplayer.sendBlockDelta(this.dimension, hit.x, hit.y, hit.z, BlockId.Air);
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
        this.settleGravityAt(hit.x, hit.y + 1, hit.z);
        if (hit.blockId === BlockId.AmethystBlock || hit.blockId === BlockId.AmethystCluster) {
          this.sound.playAmethystChime();
        } else {
          this.sound.playBlockBreak(def.sound);
        }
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
          this.removeBeaconBeam(this.beaconKey(hit.x, hit.y, hit.z));
        } else {
          this.refreshBeaconsNear(hit.x, hit.y, hit.z);
        }
        if (
          hit.blockId === BlockId.Jukebox &&
          this.activeJukebox &&
          this.activeJukebox.x === hit.x &&
          this.activeJukebox.y === hit.y &&
          this.activeJukebox.z === hit.z
        ) {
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
    this.cropGrowthAccum += dt;
    if (this.cropGrowthAccum < 1.5) return;
    this.cropGrowthAccum = 0;

    const px = Math.floor(this.player.x);
    const py = Math.floor(this.player.y);
    const pz = Math.floor(this.player.z);

    // Random-tick 28 nearby surface/farm coordinates around player
    for (let i = 0; i < 28; i++) {
      const wx = px + Math.floor((Math.random() - 0.5) * 24);
      const wz = pz + Math.floor((Math.random() - 0.5) * 24);
      for (let dy = -4; dy <= 5; dy++) {
        const wy = py + dy;
        if (wy < 2 || wy > 60) continue;
        const id = this.world.getBlock(wx, wy, wz);
        const nextStage = getNextWheatStage(id);
        if (nextStage !== null) {
          const hydrated = isFarmlandHydrated(this.world, wx, wy - 1, wz);
          if (Math.random() < (hydrated ? 0.55 : 0.18)) {
            this.world.setBlock(wx, wy, wz, nextStage);
          }
          break;
        }
      }
    }
  }

  private stepFluidsAndRedstone(dt: number): void {
    // 1. Timed Redstone Buttons (1.2s pulse release)
    const timerRes = this.redstone.stepTimers(this.world, dt);
    if (timerRes.changedBlocks.length > 0) {
      this.applyRedstoneResult(timerRes);
      this.sound.playRedstoneClick(false);
    }

    // 2. Entity-triggered Stone Pressure Plates (Player, Mobs, Dropped Items)
    this.plateCheckAccum += dt;
    if (this.plateCheckAccum >= 0.08) {
      this.plateCheckAccum = 0;
      const entities: Array<{ x: number; y: number; z: number }> = [
        { x: this.player.x, y: this.player.y, z: this.player.z },
      ];
      for (const m of this.mobs.mobs) {
        if (m.hp > 0) entities.push({ x: m.x, y: m.y, z: m.z });
      }
      for (const d of this.drops) {
        if (!d.pickingUp) entities.push({ x: d.x, y: d.y, z: d.z });
      }
      const plateRes = this.redstone.updatePressurePlates(this.world, entities);
      if (plateRes.changedBlocks.length > 0) {
        this.applyRedstoneResult(plateRes);
        const pressed = plateRes.changedBlocks.some((b) => b.id === BlockId.PressurePlatePressed);
        this.sound.playRedstoneClick(pressed);
      }
    }

    // 3. Cellular-automata Water spreading, waterfalls, infinite sources & Cobblestone/Obsidian reactions
    this.waterTickAccum += dt;
    if (this.waterTickAccum >= 0.16) {
      this.waterTickAccum = 0;
      const waterRes = this.fluids.stepWater(this.world, 48);
      this.applyFluidResult(waterRes);
    }

    // 4. Cellular-automata Lava spreading, lavafalls & automatic Cobblestone generators
    this.lavaTickAccum += dt;
    if (this.lavaTickAccum >= 0.42) {
      this.lavaTickAccum = 0;
      const lavaRes = this.fluids.stepLava(this.world, 24);
      this.applyFluidResult(lavaRes);
    }
  }

  private applyFluidResult(res: FluidTickResult): void {
    if (res.changed.length === 0 && res.reactions.length === 0 && res.washedDrops.length === 0) return;
    for (const c of res.changed) {
      this.markLightAreaDirty(c.x, c.z);
    }
    for (const drop of res.washedDrops) {
      this.spawnDrop(drop.id, 1, drop.x + 0.5, drop.y + 0.35, drop.z + 0.5);
    }
    if (res.reactions.length > 0) {
      this.sound.playSteamHiss();
      this.unlockAdvancement('hydrodynamics');
      for (const r of res.reactions) {
        this.spawnParticles(r.x + 0.5, r.y + 0.85, r.z + 0.5, '#e2e8f0', 10);
      }
    }
  }

  private applyRedstoneResult(res: RedstoneEvalResult): void {
    const noteEvents = res.noteEvents ?? [];
    const dispensedEvents = res.dispensedEvents ?? [];
    if (
      res.changedBlocks.length === 0 &&
      res.ignitedTnt.length === 0 &&
      res.pistonEvents.length === 0 &&
      noteEvents.length === 0 &&
      dispensedEvents.length === 0
    ) {
      return;
    }

    for (const b of res.changedBlocks) {
      this.markLightAreaDirty(b.x, b.z);
      this.fluids.onBlockChanged(this.world, b.x, b.y, b.z);
    }

    for (const tnt of res.ignitedTnt) {
      if (this.world.getBlock(tnt.x, tnt.y, tnt.z) === BlockId.TNT) {
        this.igniteTnt(tnt.x, tnt.y, tnt.z, 2.2);
      }
    }

    for (const note of noteEvents) {
      this.sound.playNoteBlock(note.pitch, note.instrument);
      this.spawnParticles(note.x + 0.5, note.y + 1.1, note.z + 0.5, '#f472b6', 6);
    }

    for (const disp of dispensedEvents) {
      // Dispenser fires an arrow upward/outward on rising redstone pulse!
      const dx = this.player.x - (disp.x + 0.5);
      const dz = this.player.z - (disp.z + 0.5);
      const len = Math.hypot(dx, dz) || 1;
      this.spawnArrow(
        disp.x + 0.5 + (dx / len) * 0.7,
        disp.y + 0.7,
        disp.z + 0.5 + (dz / len) * 0.7,
        (dx / len) * 18,
        3.2,
        (dz / len) * 18,
        'player',
        'arrow',
        6,
      );
      this.sound.playBowShoot();
      this.spawnParticles(disp.x + 0.5, disp.y + 0.7, disp.z + 0.5, '#e2e8f0', 6);
      this.unlockAdvancement('redstone_master');
    }

    if (res.doorToggled) {
      this.sound.playDoorToggle(true);
    }

    if (res.pistonEvents.length > 0) {
      this.unlockAdvancement('redstone_engineer');
      for (const ev of res.pistonEvents) {
        this.sound.playPiston(ev.extended);
        this.spawnParticles(
          ev.x + 0.5,
          ev.y + 0.65,
          ev.z + 0.5,
          ev.sticky ? '#76c442' : '#d6b37c',
          8,
        );
      }
    } else if (res.lampToggled) {
      this.unlockAdvancement('redstone_engineer');
    }
  }

  private addXp(amount: number): void {
    this.xpProgress += amount;
    while (this.xpProgress >= 1) {
      this.xpProgress -= 1;
      this.xpLevel++;
    }
  }

  private damagePlayer(amount: number, bypassArmor = false): void {
    if (this.mode === 'creative' || amount <= 0 || this.appState !== 'playing') return;
    let finalDamage = amount;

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

  private getOrCreateDropBlockGeo(id: BlockId): THREE.BufferGeometry {
    let geo = this.dropBlockGeoCache.get(id);
    if (!geo) {
      const def = getItemDef(id);
      geo = this.dropGeo.clone();
      const faces = def.faces!;
      const faceTiles = [
        faces.side,
        faces.side,
        faces.top,
        faces.bottom,
        faces.front ?? faces.side,
        faces.side,
      ];
      const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
      for (let f = 0; f < 6; f++) {
        const uvRect = getTileUVRect(faceTiles[f]);
        const i = f * 4;
        uvAttr.setXY(i, uvRect.u0, uvRect.v1);
        uvAttr.setXY(i + 1, uvRect.u1, uvRect.v1);
        uvAttr.setXY(i + 2, uvRect.u0, uvRect.v0);
        uvAttr.setXY(i + 3, uvRect.u1, uvRect.v0);
      }
      uvAttr.needsUpdate = true;
      this.dropBlockGeoCache.set(id, geo);
    }
    return geo;
  }

  private getOrCreateDropItemMat(id: BlockId): THREE.MeshStandardMaterial {
    let mat = this.dropItemMatCache.get(id);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        map: this.getHeldItemTexture(id),
        color: 0xffffff,
        transparent: true,
        alphaTest: 0.45,
        roughness: 0.55,
        metalness: 0.1,
      });
      this.dropItemMatCache.set(id, mat);
    }
    return mat;
  }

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
    const def = getItemDef(id);
    const maxStack = def.stackSize ?? 64;

    // Spatial nearby stack merging: merge identical nearby drops within 1.85m (eliminates drop clutter!)
    if (maxStack > 1 && this.drops.length > 0) {
      this.dropSpatialGrid.clear();
      for (let i = 0; i < this.drops.length; i++) {
        const d = this.drops[i];
        if (!d.pickingUp && d.id === id && d.count < maxStack) {
          this.dropSpatialGrid.insert(d.x, d.z, d);
        }
      }
      this.dropSpatialGrid.queryInto(x, z, DROP_MERGE_RADIUS, this.dropNearbyScratch);
      for (let i = 0; i < this.dropNearbyScratch.length; i++) {
        const other = this.dropNearbyScratch[i];
        const dx = other.x - x;
        const dy = other.y - y;
        const dz = other.z - z;
        if (dx * dx + dy * dy + dz * dz <= DROP_MERGE_RADIUS_SQ && other.count + count <= maxStack) {
          other.count += count;
          other.age = Math.min(other.age, 10);
          return;
        }
      }
    }

    // Cap simultaneous drop entities to keep draw calls bounded during massive TNT blasts
    if (this.drops.length >= MAX_ACTIVE_DROPS) {
      for (let i = 0; i < this.drops.length; i++) {
        if (!this.drops[i].pickingUp) {
          this.removeDropAt(i);
          break;
        }
      }
    }

    const group = new THREE.Group();
    let itemMesh: THREE.Mesh;

    if (def.isBlock && def.faces && !def.cross && !def.torch) {
      // Cached miniature 3D voxel block geometry (zero per-drop geometry clone!)
      const geo = this.getOrCreateDropBlockGeo(id);
      const mat = def.transparent || def.cutout ? this.dropBlockCutoutMat : this.dropBlockOpaqueMat;
      itemMesh = new THREE.Mesh(geo, mat);
    } else {
      // Cached 3D pixel-art item sprite material (zero per-drop material allocation!)
      itemMesh = new THREE.Mesh(this.dropItemGeo, this.getOrCreateDropItemMat(id));
    }

    itemMesh.position.y = 0.22;
    group.add(itemMesh);

    const shadow = new THREE.Mesh(this.dropShadowGeo, this.dropShadowMat);
    shadow.position.y = 0.015;
    shadow.renderOrder = 1;
    shadow.visible = false;
    group.add(shadow);

    group.position.set(x, y, z);
    this.scene.add(group);
    this.drops.push({
      id,
      count,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      age: 0,
      pickupDelay,
      pickingUp: false,
      pickupProgress: 0,
      pickupStartX: x,
      pickupStartY: y,
      pickupStartZ: z,
      spinAngle: Math.random() * Math.PI * 2,
      group,
      itemMesh,
      shadowMesh: shadow,
      ownsGeometry: false,
      ownsMaterial: false,
    });
  }

  private updateDrops(dt: number): void {
    let feedChanged = false;
    if (this.pickupFeed.length > 0) {
      for (let i = this.pickupFeed.length - 1; i >= 0; i--) {
        this.pickupFeed[i].ttl -= dt;
        if (this.pickupFeed[i].ttl <= 0) {
          this.pickupFeed.splice(i, 1);
          feedChanged = true;
        }
      }
    }

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;

      if (d.pickingUp) {
        const arc = stepDropPickupAnimation(
          {
            startX: d.pickupStartX,
            startY: d.pickupStartY,
            startZ: d.pickupStartZ,
            progress: d.pickupProgress,
          },
          this.player.x,
          this.player.y,
          this.player.z,
          dt,
        );
        d.x = arc.x;
        d.y = arc.y;
        d.z = arc.z;
        d.pickupProgress = arc.progress;
        d.spinAngle += arc.spinBoost * dt;

        d.group.position.set(d.x, d.y, d.z);
        d.itemMesh.position.y = 0.14;
        d.itemMesh.scale.setScalar(arc.scale);
        d.itemMesh.rotation.y = d.spinAngle;
        d.shadowMesh.scale.setScalar(arc.shadowScale);
        d.shadowMesh.visible = arc.shadowScale > 0.04;

        if (arc.completed) {
          const result = addItemToInventoryDetailed(this.inventory, d.id, d.count);
          if (result.added > 0) {
            if (d.id === BlockId.Diamond) {
              this.unlockAdvancement('diamonds');
            }
            let touchedHotbar = false;
            for (const slotIdx of result.affectedSlots) {
              if (slotIdx >= 0 && slotIdx < HOTBAR_SIZE) {
                this.hotbarPulseTokens[slotIdx]++;
                touchedHotbar = true;
              }
            }
            if (!touchedHotbar && result.affectedSlots.length > 0) {
              this.backpackPulseToken++;
            }
            this.pickupFeed = recordPickupFeedItem(
              this.pickupFeed,
              d.id,
              result.added,
              result.affectedSlots,
              this.nextPickupUid++,
              HOTBAR_SIZE,
            );
            this.sound.playPickup();
            this.updateHeldViewmodel();
          }
          if (result.added < d.count) {
            // Inventory filled up mid-pickup: leave remainder on the ground
            d.count -= result.added;
            d.pickingUp = false;
            d.pickupProgress = 0;
            d.itemMesh.scale.setScalar(1);
            d.shadowMesh.scale.setScalar(1);
            d.shadowMesh.visible = true;
            this.emitHud(true);
            continue;
          }
          this.removeDropAt(i);
          this.emitHud(true);
        }
        continue;
      }

      const dropBlock = this.world.getBlock(Math.floor(d.x), Math.floor(d.y + 0.14), Math.floor(d.z));
      if (dropBlock === BlockId.Lava) {
        if (isLavaProofItem(d.id)) {
          // Netherite tools, armor, ingots, scrap & Ancient Debris float safely in lava!
          d.vy = Math.max(d.vy, 1.8);
        } else {
          this.spawnParticles(d.x, d.y + 0.25, d.z, '#ff6a00', 8);
          this.sound.playSteamHiss();
          this.removeDropAt(i);
          continue;
        }
      }
      if (dropBlock === BlockId.Water) {
        const dropFlow = this.fluids.computeFlowVector(this.world, d.x, d.y + 0.14, d.z);
        d.vx += (dropFlow.vx - d.vx) * Math.min(1, dt * 6);
        d.vz += (dropFlow.vz - d.vz) * Math.min(1, dt * 6);
        d.vy += (dropFlow.vy * 0.5 + 1.4 - d.vy) * Math.min(1, dt * 5);
      } else {
        d.vy -= 18 * dt;
      }

      // Horizontal toss & water-stream physics with block bounce
      const nx = d.x + d.vx * dt;
      if (!isBlockSolid(this.world.getBlock(Math.floor(nx), Math.floor(d.y + 0.18), Math.floor(d.z)))) {
        d.x = nx;
      } else {
        d.vx *= -0.35;
      }
      const nz = d.z + d.vz * dt;
      if (!isBlockSolid(this.world.getBlock(Math.floor(d.x), Math.floor(d.y + 0.18), Math.floor(nz)))) {
        d.z = nz;
      } else {
        d.vz *= -0.35;
      }

      const ny = d.y + d.vy * dt;
      if (d.vy <= 0 && isBlockSolid(this.world.getBlock(Math.floor(d.x), Math.floor(ny), Math.floor(d.z)))) {
        d.y = Math.floor(ny) + 1.0;
        d.vy = 0;
        const drag = Math.exp(-8 * dt);
        d.vx *= drag;
        d.vz *= drag;
      } else {
        d.y = Math.max(1, ny);
      }

      // Trigger smooth 3D magnetic pickup animation using squared distance (no Math.hypot!)
      const dx = this.player.x - d.x;
      const dy = this.player.y + 0.9 - d.y;
      const dz = this.player.z - d.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (
        distSq < PICKUP_MAGNET_RADIUS_SQ &&
        d.age > d.pickupDelay &&
        canAcceptItemInInventory(this.inventory, d.id)
      ) {
        d.pickingUp = true;
        d.pickupProgress = 0;
        d.pickupStartX = d.x;
        d.pickupStartY = d.y;
        d.pickupStartZ = d.z;
        continue;
      }

      if (d.age > 90) {
        this.removeDropAt(i);
        continue;
      }

      d.spinAngle += 2.4 * dt;
      d.group.position.set(d.x, d.y, d.z);
      d.itemMesh.position.y = 0.24 + Math.sin(d.age * 4) * 0.08;
      d.itemMesh.rotation.y = d.spinAngle;

      // Project contact shadow onto the nearest solid surface below the drop (no mid-air shadow)
      const gx = Math.floor(d.x);
      const gz = Math.floor(d.z);
      const startGy = Math.floor(d.y - 0.01);
      let groundY: number | null = null;
      for (let sy = startGy; sy >= Math.max(0, startGy - 4); sy--) {
        if (isBlockSolid(this.world.getBlock(gx, sy, gz))) {
          groundY = sy + 1;
          break;
        }
      }
      if (groundY !== null) {
        const heightAbove = Math.max(0, d.y - groundY);
        const sScale = Math.max(0, 1 - heightAbove * 0.35);
        d.shadowMesh.position.y = groundY - d.y + 0.015;
        d.shadowMesh.scale.setScalar(sScale);
        d.shadowMesh.visible = sScale > 0.08;
      } else {
        d.shadowMesh.visible = false;
      }
    }

    if (feedChanged) {
      this.emitHud(true);
    }
  }

  private removeDropAt(idx: number): void {
    const [d] = this.drops.splice(idx, 1);
    this.scene.remove(d.group);
    if (d.ownsGeometry) {
      d.itemMesh.geometry.dispose();
    }
    if (d.ownsMaterial) {
      (d.itemMesh.material as THREE.Material).dispose();
    }
  }

  private clearDrops(): void {
    while (this.drops.length > 0) {
      this.removeDropAt(this.drops.length - 1);
    }
  }

  // --- Main Render & Simulation Loop (with Software-WebGL afterDraw pacing) ---

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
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

    // Smart Shadow-Map Cadence: refresh shadow map immediately on chunk/block changes,
    // at 30Hz while moving, and at 4Hz while standing still (saves 60-85% shadow GPU cost!)
    if (this.renderer.shadowMap.enabled) {
      const movedSq =
        (this.player.x - this.lastShadowX) * (this.player.x - this.lastShadowX) +
        (this.player.y - this.lastShadowY) * (this.player.y - this.lastShadowY) +
        (this.player.z - this.lastShadowZ) * (this.player.z - this.lastShadowZ);
      const elapsed = now - this.lastShadowUpdateMs;
      if (this.shadowDirty || (movedSq > 0.015 && elapsed >= 33) || elapsed >= 220) {
        this.renderer.shadowMap.needsUpdate = true;
        this.lastShadowUpdateMs = now;
        this.lastShadowX = this.player.x;
        this.lastShadowY = this.player.y;
        this.lastShadowZ = this.player.z;
        this.shadowDirty = false;
      }
    }

    this.postPipeline.render();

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
      stepPlayerPhysics(
        this.player,
        {
          forward,
          strafe,
          jumpHeld: activePlay && (this.keys.has('Space') || this.virtualJumpHeld),
          jumpJustPressed: activePlay && this.jumpJustPressed,
          sprint:
            activePlay &&
            (this.keys.has('ShiftLeft') ||
              this.keys.has('ShiftRight') ||
              this.doubleTapSprint.active ||
              this.virtualSprint),
          sneak: activePlay && (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.virtualSneak),
          creative: this.mode === 'creative',
          wearingElytra: isWearingElytra(this.armor),
          speedMultiplier: swiftnessMultiplier,
          fluidCurrent: playerFlow,
        },
        dt,
        (bx, by, bz) => this.world.getBlock(bx, by, bz),
      );
      if (
        this.activeBeaconAura === 'jump_boost' &&
        prevOnGround &&
        !this.player.onGround &&
        this.player.vy > 4.0
      ) {
        this.player.vy *= 1.24;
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
        this.sound.playFootstep(underSound, this.player.sprinting, this.player.sneaking);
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
      this.hungerDrainDist += stepDist * (this.player.sprinting ? 1.8 : 0.7);
      if (this.hungerDrainDist >= 38) {
        this.hungerDrainDist = 0;
        this.hunger = Math.max(0, this.hunger - 1);
      }

      if (this.hunger >= 16 && this.hp < this.maxHp) {
        this.regenTimer += dt;
        if (this.regenTimer >= 4.0) {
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

      // Lava burn damage (mitigated completely by Fire Resistance potion)
      if (this.player.inLava && !hasStatusEffect(this.statusEffects, 'fire_resistance')) {
        this.lavaDamageAccum += dt;
        if (this.lavaDamageAccum >= 0.65) {
          this.lavaDamageAccum = 0;
          this.damagePlayer(3, true);
          this.spawnParticles(this.player.x, this.player.y + 0.8, this.player.z, '#ff6b00', 6);
        }
      } else {
        this.lavaDamageAccum = 0;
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

    // Camera position (1st or 3rd person with collision pull-in), sneak dip, sprint FOV & trauma shake
    const eyeHeight = this.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT;
    const baseFov = this.camera.aspect < 1 ? 82 : 72;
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
    });
    const effectiveEyeHeight = eyeHeight + camFeel.eyeDipOffset;

    const shake = this.cameraTrauma * this.cameraTrauma;
    const shakeX = (Math.random() - 0.5) * shake * 0.16;
    const shakeY = (Math.random() - 0.5) * shake * 0.16;

    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.player.yaw;
    this.camera.rotation.x = this.player.pitch;
    this.camera.rotation.z = this.cameraView === 'first' ? camFeel.cameraRollRad : 0;

    if (this.cameraView === 'third') {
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
      this.viewmodelGroup.visible = !this.spyglassZooming && !this.quickZooming;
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
      portraitOffsetX + bobX,
      portraitOffsetY - bobY + camFeel.viewmodelEquipYOffset,
      -swingAngle * 0.18,
    );
    this.viewmodelGroup.rotation.set(-swingAngle * 0.85, swingAngle * 0.35, 0);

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
    this.camera.getWorldDirection(_camDir);
    this.currentTarget = raycastVoxelInto(
      this.rayHitScratch,
      this.player.x,
      this.player.y + eyeHeight,
      this.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      5.5,
      this.boundGetBlock,
    )
      ? this.rayHitScratch
      : null;

    // Live Target Mob Inspector (shows aimed or recently struck mob's name & HP bar on HUD)
    if (activePlay) {
      let inspected = this.mobs.hitTestRay(
        this.player.x,
        this.player.y + eyeHeight,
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

    // Update sky/Nether/End atmosphere, BSL shaderpack post-processing & biome particles, weather, torch light, etc.
    const currentBiome = this.world.getBiomeAt(Math.floor(this.player.x), Math.floor(this.player.z));
    this.sky.update(dt, this.player.x, this.player.y, this.player.z, this.player.headInWater, currentBiome, this.dimension);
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
      this.sound.updateEnvironment(dt, {
        biome: currentBiome,
        weather: weatherResult.mode,
        weatherIntensity: this.dimension !== 'overworld' ? 0 : this.sky.weatherBlend,
        isNight: this.dimension !== 'overworld' ? true : this.sky.isNight(),
        underwater: this.player.headInWater,
        sheltered,
        altitude: this.player.y,
      });
    } else {
      this.sound.silenceAmbient();
    }
    this.streamChunks();

    this.camera.getWorldDirection(_camDir);
    const mobResult = this.mobs.update(
      dt,
      this.world,
      this.player.x,
      this.player.y,
      this.player.z,
      this.dimension !== 'overworld' ? true : this.sky.isNight(),
      this.mode === 'creative',
      { x: _camDir.x, y: _camDir.y, z: _camDir.z },
    );
    this.activeBoss = mobResult.activeBoss;
    if (mobResult.creeperHiss) this.sound.playCreeperHiss();
    if (mobResult.endermanScreamed) {
      this.sound.playEndermanScream();
      this.showToast('Вы разозлили Эндермена!');
    }
    if (mobResult.endermanTeleports.length > 0) {
      this.sound.playEndermanTeleport();
      for (const tp of mobResult.endermanTeleports) {
        this.spawnParticles(tp.fromX, tp.fromY + 1.4, tp.fromZ, '#c084fc', 12);
        this.spawnParticles(tp.toX, tp.toY + 1.4, tp.toZ, '#e879f9', 14);
      }
    }
    if (mobResult.firedArrows.length > 0) {
      this.sound.playBowShoot();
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
      this.sound.playWardenSonicBoom();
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
      this.damagePlayer(mobResult.playerDamage);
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
      if (this.hopperAccum >= 0.45 && this.drops.length > 0) {
        this.hopperAccum = 0;
        for (let di = this.drops.length - 1; di >= 0; di--) {
          const drop = this.drops[di];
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
    if (this.mpConnected) {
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
    const params = computeShaderPackParams({
      enabled: this.shaderPackEnabled,
      mode: this.shaderMode,
      quality: this.graphicsQuality,
      dimension: this.dimension,
      daylight: this.sky.daylight,
      twilight: this.sky.twilight,
      weatherBlend: this.dimension === 'overworld' ? this.sky.weatherBlend : 0,
      underwater,
    });

    this.shaderPackUniform.value = params.enabled ? 1.0 : 0.0;
    this.vibrantStrengthUniform.value = params.vibrantStrength;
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
    this.sky.setShaderPackState(params.enabled, params.sunDiskHdrScale, params.vibrantStrength);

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
    const horseJump = this.horseJumpCharging ? this.horseJumpCharge : 0;
    const targetBlockId = this.currentTarget ? this.currentTarget.blockId : 0;
    const bossSig = this.activeBoss ? `${this.activeBoss.name}:${this.activeBoss.hp}` : '';
    const targetMobSig = this.targetMobInfo ? `${this.targetMobInfo.id}:${this.targetMobInfo.hp}` : '';
    const hitMarkerSig = this.hitMarkerTimer > 0.01 ? `${Math.round(this.hitMarkerTimer * 25)}:${this.hitMarkerCrit ? 1 : 0}` : '';
    const effectsSig =
      this.statusEffects.length > 0
        ? this.statusEffects.map((e) => `${e.id}:${Math.ceil(e.remainingSec)}`).join(',')
        : '';

    const sig = `${this.appState}|${this.mode}|${this.dimension}|${rx},${ry},${rz}|${Math.round(headingDeg)}|${biome}|${timeLabel}|${this.sky.weather}|${this.sky.dayCount}|${hpR}|${hungerR}|${oxyR}|${targetBlockId}|${Math.round(miningProgress * 50)}|${Math.round(bowCharge * 50)}|${Math.round(attackCharge * 50)}|${Math.round(this.damageFlash * 25)}|${Math.round(this.portalOverlay * 25)}|${Math.round(this.totemFlash * 20)}|${Math.round(this.darknessPulse * 20)}|${this.raid.active ? `${this.raid.wave}:${this.raid.remainingInWave}` : ''}|${this.chatOpen ? 1 : 0}:${this.chatMessages.length}|${this.mpConnected ? 1 : 0}:${this.mpPlayers.length}|${Math.round(horseJump * 50)}|${this.player.flying ? 1 : 0}${this.player.gliding ? 1 : 0}${this.player.headInWater ? 1 : 0}${this.player.inLava ? 1 : 0}${this.blockingWithShield ? 1 : 0}${this.spyglassZooming ? 1 : 0}${this.quickZooming ? 1 : 0}|${this.ridingBoatId ?? ''}:${this.ridingHorseId ?? ''}:${this.ridingMinecartId ?? ''}|${bossSig}|${targetMobSig}|${hitMarkerSig}|${effectsSig}|${this.pickupFeed.length}|${this.toastMessage ?? ''}|${this.activeBeaconAura ?? ''}`;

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
          effect:
            this.beaconBeams.get(
              this.beaconKey(this.activeBeaconPos.x, this.activeBeaconPos.y, this.activeBeaconPos.z),
            )?.effect ?? null,
        }
      : null;
    const nowPlayingInfo = this.activeJukebox ? getMusicDiscInfo(this.activeJukebox.discId) : null;

    this.onHudUpdate({
      appState: this.appState,
      mode: this.mode,
      dimension: this.dimension,
      graphicsQuality: this.graphicsQuality,
      shaderPackEnabled: this.shaderPackEnabled,
      shaderMode: this.shaderMode,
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
      weather: this.sky.weather,
      cameraView: this.cameraView,
      dayCount: this.sky.dayCount,
      flying: this.player.flying,
      gliding: this.player.gliding,
      underwater: this.player.headInWater,
      inLava: this.player.inLava,
      blockingWithShield: this.blockingWithShield,
      ridingBoat: this.ridingBoatId !== null,
      ridingHorse: this.ridingHorseId !== null,
      ridingMinecart: this.ridingMinecartId !== null,
      horseJumpCharge: this.horseJumpCharging ? this.horseJumpCharge : 0,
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
      targetBlockName: this.currentTarget ? tItemName(this.currentTarget.blockId) : null,
      targetInteractionHint: targetHint,
      arrowCount: countItemInInventory(this.inventory, BlockId.Arrow),
      miningProgress,
      blocksMined: this.blocksMined,
      blocksPlaced: this.blocksPlaced,
      mobsDefeated: this.mobsDefeated,
      usingCraftingTable: this.usingCraftingTable,
      hasCustomSpawn: this.customSpawn !== null,
      muted: this.sound.muted,
      audioSettings: this.sound.getSettings(),
      renderDistance: this.renderDistance,
      toastMessage: this.toastMessage,
      advancementBanner: this.advancementBanner,
      advancementsUnlocked: this.unlockedAdvancements.size,
      advancementsTotal: TOTAL_ADVANCEMENTS,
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
              return {
                placeName: this.geoProfile.placeName,
                lat: liveLatLng.lat,
                lng: liveLatLng.lng,
                realElevationM: liveElev,
                minElevationM: Math.round(this.geoProfile.minElevationM),
                maxElevationM: Math.round(this.geoProfile.maxElevationM),
                placesCount: this.geoProfile.places.length,
                hasRoute: this.geoProfile.routePoints.length >= 2,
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

    for (const rec of this.chunkMeshes.values()) {
      this.disposeChunkMesh(rec);
    }
    this.chunkMeshes.clear();
    this.distantHorizons.dispose();
    this.clearDrops();
    this.clearPrimedTnts();
    this.clearArrows();
    this.clearBoats();
    this.clearMinecarts();
    this.clearBeaconBeams();
    this.clearGeoPlaceMarkers();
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
    this.dropBlockGeoCache.forEach((g) => g.dispose());
    this.dropBlockGeoCache.clear();
    this.dropItemMatCache.forEach((m) => m.dispose());
    this.dropItemMatCache.clear();
    this.dropGeo.dispose();
    this.dropItemGeo.dispose();
    this.dropShadowGeo.dispose();
    this.dropShadowMat.map?.dispose();
    this.dropShadowMat.dispose();
    this.dropBlockOpaqueMat.dispose();
    this.dropBlockCutoutMat.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
