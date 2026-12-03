import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  createAbilityState,
  registerCombatHit,
  stepAbilityState,
  tryActivateOverdrive,
  tryCastBlink,
  tryCastDash,
  tryCastShockwave,
  type AbilityState,
} from '../core/abilities';
import {
  BlockId,
  computeBreakTime,
  getBlockDef,
  isLiquidBlock,
  isSolidBlock,
  parseBlockToken,
} from '../core/blocks';
import {
  BLUEPRINTS,
  generateBlueprintEdits,
  generateFillEdits,
  generateRingEdits,
  generateSphereEdits,
  type BlueprintId,
  type UndoRecord,
  type VoxelEdit,
} from '../core/blueprints';
import {
  HERO_CLASSES,
  normalizeHeroClass,
  parseHeroClassToken,
  type HeroClassId,
} from '../core/classes';
import { SLASH_COMMANDS } from '../core/commands';
import {
  addItemToInventory,
  CRAFT_RECIPES,
  craftRecipe,
  createEmptyInventory,
  HOTBAR_SIZE,
  sortBackpack,
  type InventoryArray,
} from '../core/crafting';
import {
  buildChunkMesh,
  type ChunkMeshResult,
  type MeshGeometryBuffers,
} from '../core/mesher';
import {
  sanitizePlayerName,
  sanitizeRoomCode,
  type ClientPacket,
  type RemotePlayerState,
  type ServerPacket,
} from '../core/protocol';
import {
  evaluateMastery,
  getWorldEventConfig,
  parseWorldEventToken,
  TRIGGERABLE_EVENTS,
  type MasteryStatsInput,
  type MasterySummary,
  type WorldEventId,
} from '../core/worldEvents';
import {
  BIOME_LABELS_RU,
  CHUNK_HEIGHT,
  CHUNK_SIZE,
  chunkIndex,
  chunkKey,
  normalizeArchetype,
  SEA_LEVEL,
  VoxelWorldGenerator,
  WORLD_ARCHETYPES,
  type WorldArchetypeId,
} from '../core/worldGen';
import { SoundEngine } from './audio/SoundEngine';
import { MobSystem, type MobKind } from './entities/MobSystem';
import {
  exportWorldJson,
  loadWorldFromLocal,
  saveWorldToLocal,
  type SavedWorldPayload,
} from './storage/worldStorage';
import { createPbrVoxelAtlas, type PbrAtlasBundle } from './textures/pbrAtlas';
import { SkyAtmosphere, type WeatherId } from './world/SkyAtmosphere';
import { createTerrainMaterials, type TerrainMaterialSet } from './world/TerrainMaterials';
import { VfxSystem } from './world/VfxSystem';

export type EngineState = 'title' | 'playing' | 'paused' | 'gameover';
export type GameMode = 'survival' | 'creative';

export interface ChatEntry {
  id: number;
  sender: string;
  text: string;
  system?: boolean;
  accentHex?: string;
}

export interface CombatPopup {
  id: number;
  text: string;
  color: string;
  createdAt: number;
}

export interface TargetBlockHud {
  id: BlockId;
  nameRu: string;
  progress: number;
  x: number;
  y: number;
  z: number;
}

export interface BossHudState {
  nameRu: string;
  hp: number;
  maxHp: number;
}

export interface MultiplayerHudState {
  connected: boolean;
  roomId: string;
  playerName: string;
  peerCount: number;
  statusText: string;
}

export interface HudSnapshot {
  state: EngineState;
  mode: GameMode;
  seed: string;
  archetype: WorldArchetypeId;
  archetypeLabelRu: string;
  heroClass: HeroClassId;
  biomeRu: string;
  dayCount: number;
  timeClock: string;
  weather: WeatherId;
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  hp: number;
  maxHp: number;
  food: number;
  maxFood: number;
  xpLevel: number;
  xpProgress: number;
  flying: boolean;
  sprinting: boolean;
  cameraMode: 'fpv' | 'tpv';
  pointerLocked: boolean;
  muted: boolean;
  fps: number;
  loadedChunks: number;
  mobCount: number;
  isSoftwareGl: boolean;
  selectedSlot: number;
  inventory: InventoryArray;
  abilities: AbilityState;
  worldEvent: WorldEventId;
  worldEventRemaining: number;
  targetBlock: TargetBlockHud | null;
  boss: BossHudState | null;
  mastery: MasterySummary;
  stats: MasteryStatsInput;
  chat: ChatEntry[];
  popups: CombatPopup[];
  multiplayer: MultiplayerHudState;
  undoCount: number;
  deathReason: string;
}

export interface StartWorldOptions {
  seed: string;
  archetype: WorldArchetypeId;
  mode: GameMode;
  heroClass: HeroClassId;
  initialEvent?: WorldEventId;
}

interface ChunkRecord {
  cx: number;
  cz: number;
  blocks: Uint8Array;
  group: THREE.Group;
}

interface RemoteAvatar {
  id: string;
  name: string;
  heroClass: string;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  group: THREE.Group;
}

interface RaycastHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  id: BlockId;
  dist: number;
}

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(raw);
  } catch {
    return false;
  }
}

function buildThreeGeometry(buf: MeshGeometryBuffers): THREE.BufferGeometry | null {
  if (buf.indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  geo.setAttribute('aTileRect', new THREE.BufferAttribute(buf.tileRects, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(buf.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

function formatClock(timeOfDay: number): string {
  // 0.0 = 06:00 sunrise, 0.25 = 12:00 noon, 0.5 = 18:00 sunset, 0.75 = 00:00 midnight
  const totalMinutes = Math.floor(((timeOfDay + 0.25) % 1) * 24 * 60);
  const hh = Math.floor(totalMinutes / 60) % 24;
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export class VNeonEngine {
  private readonly container: HTMLElement;
  private readonly onSnapshot: (snap: HudSnapshot) => void;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly isSoftwareGl: boolean;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pmremEnv: THREE.Texture;
  private readonly atlas: PbrAtlasBundle;
  private readonly materials: TerrainMaterialSet;
  private readonly sky: SkyAtmosphere;
  private readonly vfx: VfxSystem;
  private readonly mobs: MobSystem;
  readonly sound = new SoundEngine();

  private readonly worldGroup = new THREE.Group();
  private readonly highlightBox: THREE.LineSegments;
  private readonly beaconBeam: THREE.Mesh;
  private readonly viewmodelGroup = new THREE.Group();
  private readonly vmCube: THREE.Mesh;
  private readonly vmToolGroup = new THREE.Group();
  private readonly vmHandle: THREE.Mesh;
  private readonly vmHead: THREE.Mesh;
  private readonly vmBlade: THREE.Mesh;
  private readonly vmGuard: THREE.Mesh;
  private readonly playerAvatar: THREE.Group;

  private worker: Worker | null = null;
  private workerJobId = 1;
  private readonly pendingWorkerChunks = new Set<string>();
  private readonly chunks = new Map<string, ChunkRecord>();
  private readonly modifiedBlocks = new Map<string, BlockId>();
  private readonly undoStack: UndoRecord[] = [];

  private generator: VoxelWorldGenerator;
  private state: EngineState = 'title';
  private mode: GameMode = 'survival';
  private seed = 'VNEON-500';
  private archetype: WorldArchetypeId = 'aether_archipelago';
  private heroClass: HeroClassId = 'vanguard';

  // Player kinematic & RPG state
  private readonly playerPos = new THREE.Vector3(0.5, 23, 2.2);
  private readonly playerVel = new THREE.Vector3();
  private yaw = 0; // 0 looks toward -Z (straight at the Aether Crystal Spire!)
  private pitch = 0.05;
  private onGround = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private flying = false;
  private sprinting = false;
  private cameraMode: 'fpv' | 'tpv' = 'fpv';
  private lastSpaceTap = 0;
  private lastWTap = 0;
  private stepDistAccum = 0;

  private hp = 20;
  private readonly maxHp = 20;
  private food = 20;
  private readonly maxFood = 20;
  private xpLevel = 1;
  private xpProgress = 0.15;
  private hurtCooldown = 0;
  private deathReason = '';

  private selectedSlot = 0;
  private inventory: InventoryArray = createEmptyInventory();
  private abilities: AbilityState = createAbilityState();
  private stats: MasteryStatsInput = {
    blocksMined: 0,
    blocksPlaced: 0,
    mobsDefeated: 0,
    distanceMeters: 0,
    structuresBuilt: 0,
    bestCombo: 0,
    dashesUsed: 0,
    blinksUsed: 0,
    overdrivesUsed: 0,
    eventsTriggered: 0,
  };

  // World time, weather & events
  private timeOfDay = 0.2; // crisp sunlit late morning
  private dayCount = 1;
  private weather: WeatherId = 'clear';
  private worldEvent: WorldEventId = 'none';
  private worldEventRemaining = 0;
  private nextAutoEventTimer = 75;

  // Input & combat feel
  private readonly keys = new Set<string>();
  private pointerLocked = false;
  private dragLooking = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private mouseLeftDown = false;
  private mineTargetKey = '';
  private mineProgress = 0;
  private attackCooldown = 0;
  private swingAnim = 0;
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private fovPulse = 0;
  private currentTarget: TargetBlockHud | null = null;
  private modalOpen = false;

  // UI feedback feeds
  private chat: ChatEntry[] = [];
  private chatSeq = 1;
  private popups: CombatPopup[] = [];
  private popupSeq = 1;

  // Multiplayer WebSocket state
  private ws: WebSocket | null = null;
  private readonly remotePlayers = new Map<string, RemoteAvatar>();
  private mpState: MultiplayerHudState = {
    connected: false,
    roomId: '',
    playerName: 'Игрок',
    peerCount: 0,
    statusText: 'Офлайн',
  };
  private mpMoveTimer = 0;

  // Loop & performance tracking
  private rafId = 0;
  private disposed = false;
  private lastFrameMs = 0;
  private elapsed = 0;
  private fps = 60;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private hudEmitAccum = 0;
  private mobSpawnAccum = 0;

  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();

  constructor(container: HTMLElement, onSnapshot: (snap: HudSnapshot) => void) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.generator = new VoxelWorldGenerator(this.seed, this.archetype);

    // 1. Renderer setup with Software WebGL detection
    const probeCanvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: probeCanvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.isSoftwareGl = detectSoftwareWebGL(this.renderer);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'block h-full w-full select-none outline-none';
    this.renderer.domElement.tabIndex = 0;
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Camera & PMREM Studio Reflection Environment
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b172a);
    this.camera = new THREE.PerspectiveCamera(
      74,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      360,
    );
    this.scene.add(this.camera);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.pmremEnv;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    // 3. Procedural PBR Atlas, Terrain Materials, Sky, VFX, Mobs
    this.atlas = createPbrVoxelAtlas(this.renderer.capabilities.getMaxAnisotropy());
    this.materials = createTerrainMaterials(this.atlas);
    this.sky = new SkyAtmosphere(this.scene, this.isSoftwareGl);
    this.vfx = new VfxSystem(this.scene);
    this.mobs = new MobSystem(this.scene);
    this.scene.add(this.worldGroup);

    // 4. Target block crisp cyan wireframe highlight
    const boxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.014, 1.014, 1.014));
    this.highlightBox = new THREE.LineSegments(
      boxEdges,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 }),
    );
    this.highlightBox.visible = false;
    this.scene.add(this.highlightBox);

    // 5. Monumental translucent vertical Aether Spire energy beacon beam
    const beamGeo = new THREE.CylinderGeometry(0.32, 0.52, 72, 12, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beaconBeam = new THREE.Mesh(beamGeo, beamMat);
    this.beaconBeam.position.set(0.5, 58, -23.5);
    this.scene.add(this.beaconBeam);

    // 6. Composite first-person 3D held-item viewmodel (mounted to camera)
    const vmCubeMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      roughness: 0.32,
      metalness: 0.35,
    });
    this.vmCube = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), vmCubeMat);
    this.vmCube.rotation.set(0.2, 0.55, 0.12);
    this.viewmodelGroup.add(this.vmCube);

    // Composite angled tool/weapon rig (wood handle + metallic/crystal head or blade + guard)
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x7c4f2b, roughness: 0.82, metalness: 0.05 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.72 });
    const guardMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.65 });
    this.vmHandle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.42, 0.055), handleMat);
    this.vmHead = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.075), headMat);
    this.vmHead.position.set(0, 0.19, 0);
    this.vmBlade = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.46, 0.032), headMat);
    this.vmBlade.position.set(0, 0.34, 0);
    this.vmGuard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.06), guardMat);
    this.vmGuard.position.set(0, 0.1, 0);
    this.vmToolGroup.add(this.vmHandle, this.vmHead, this.vmBlade, this.vmGuard);
    this.vmToolGroup.rotation.set(-0.42, 0.32, 0.38);
    this.viewmodelGroup.add(this.vmToolGroup);

    this.viewmodelGroup.position.set(0.44, -0.34, -0.62);
    this.viewmodelGroup.visible = false;
    this.camera.add(this.viewmodelGroup);

    // 7. Third-person player avatar (visible in F5 TPV mode)
    this.playerAvatar = this.buildPlayerAvatarMesh(0x22d3ee);
    this.playerAvatar.visible = false;
    this.scene.add(this.playerAvatar);

    // 8. Start background Chunk Web Worker
    this.initWorker();

    // 9. Attach events & build initial title vista chunks synchronously
    this.bindEvents();
    this.initStarterInventory();
    this.rebuildWorldSyncCenter();
    this.spawnInitialFauna();
    this.setState('title');
    this.syncViewmodel();

    // Support URL params for instant automated/deep-link entry
    this.applyUrlParamsIfPresent();

    this.lastFrameMs = performance.now();
    this.emitSnapshot(true);
    this.rafId = requestAnimationFrame(this.loop);
  }

  private buildPlayerAvatarMesh(accentHex: number): THREE.Group {
    const g = new THREE.Group();
    const add = (w: number, h: number, d: number, col: number, x: number, y: number, z: number, glow = false) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({
          color: col,
          roughness: glow ? 0.2 : 0.65,
          metalness: glow ? 0.5 : 0.15,
          emissive: glow ? col : 0x000000,
          emissiveIntensity: glow ? 0.7 : 0,
        }),
      );
      m.position.set(x, y, z);
      g.add(m);
    };
    add(0.52, 0.72, 0.3, 0x1e293b, 0, 1.05, 0); // Torso
    add(0.32, 0.18, 0.34, accentHex, 0, 1.15, 0, true); // Chest crystal core
    add(0.46, 0.46, 0.46, 0xe2c7a8, 0, 1.66, 0); // Head
    add(0.48, 0.14, 0.48, accentHex, 0, 1.88, 0, true); // Visor crown
    add(0.22, 0.68, 0.24, 0x0f172a, -0.14, 0.34, 0); // Leg L
    add(0.22, 0.68, 0.24, 0x0f172a, 0.14, 0.34, 0); // Leg R
    add(0.2, 0.64, 0.22, 0x334155, -0.37, 1.05, 0); // Arm L
    add(0.2, 0.64, 0.22, 0x334155, 0.37, 1.05, 0); // Arm R
    return g;
  }

  private initWorker(): void {
    try {
      this.worker = new Worker(new URL('./worker/chunkWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent) => {
        if (this.disposed) return;
        const msg = ev.data as {
          type: 'generated' | 'meshed';
          cx: number;
          cz: number;
          blocks?: Uint8Array;
          mesh: ChunkMeshResult;
        };
        const key = chunkKey(msg.cx, msg.cz);
        this.pendingWorkerChunks.delete(key);
        if (msg.type === 'generated' && msg.blocks) {
          this.applyStoredModificationsToChunk(msg.cx, msg.cz, msg.blocks);
          this.mountChunk(msg.cx, msg.cz, msg.blocks, msg.mesh);
        } else if (msg.type === 'meshed') {
          const rec = this.chunks.get(key);
          if (rec) this.replaceChunkGroupMeshes(rec, msg.mesh);
        }
      };
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  private applyUrlParamsIfPresent(): void {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const preset = normalizeArchetype(params.get('preset'));
      const cls = normalizeHeroClass(params.get('class'));
      const seed = params.get('seed') || this.seed;
      const mode: GameMode = params.get('mode') === 'creative' ? 'creative' : 'survival';
      const evt = parseWorldEventToken(params.get('event') ?? undefined) ?? 'none';
      this.startNewWorld({ seed, archetype: preset, mode, heroClass: cls, initialEvent: evt });
    }
  }

  private setState(next: EngineState): void {
    this.state = next;
    if (typeof document !== 'undefined') {
      document.body.dataset.state = next;
    }
    this.viewmodelGroup.visible = next === 'playing' && this.cameraMode === 'fpv';
    this.playerAvatar.visible = next === 'playing' && this.cameraMode === 'tpv';
    if (next !== 'playing') {
      this.keys.clear();
      this.mouseLeftDown = false;
      this.dragLooking = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.emitSnapshot(true);
  }

  // =========================================================================
  // PUBLIC API FOR REACT SHELL
  // =========================================================================

  startNewWorld(opts: StartWorldOptions): void {
    const nextSeed = opts.seed.trim() || 'VNEON-500';
    const nextArch = normalizeArchetype(opts.archetype);
    const canReuseChunks =
      nextSeed === this.seed &&
      nextArch === this.archetype &&
      this.chunks.size > 0 &&
      this.modifiedBlocks.size === 0;

    this.seed = nextSeed;
    this.archetype = nextArch;
    this.mode = opts.mode;
    this.heroClass = normalizeHeroClass(opts.heroClass);
    this.generator = new VoxelWorldGenerator(this.seed, this.archetype);

    this.modifiedBlocks.clear();
    this.undoStack.length = 0;
    if (!canReuseChunks) {
      this.clearAllChunks();
    }
    this.mobs.clearAll();

    this.hp = this.maxHp;
    this.food = this.maxFood;
    this.xpLevel = 1;
    this.xpProgress = 0.15;
    this.flying = this.mode === 'creative';
    this.timeOfDay = 0.2;
    this.dayCount = 1;
    this.weather = 'clear';
    this.sky.setWeather('clear');
    this.abilities = createAbilityState();
    this.stats = {
      blocksMined: 0,
      blocksPlaced: 0,
      mobsDefeated: 0,
      distanceMeters: 0,
      structuresBuilt: 0,
      bestCombo: 0,
      dashesUsed: 0,
      blinksUsed: 0,
      overdrivesUsed: 0,
      eventsTriggered: 0,
    };

    this.initStarterInventory();
    if (!canReuseChunks) {
      this.rebuildWorldSyncCenter();
    }
    this.placePlayerAtSpawn();
    this.spawnInitialFauna();

    this.worldEvent = 'none';
    this.worldEventRemaining = 0;
    if (opts.initialEvent && opts.initialEvent !== 'none') {
      this.triggerWorldEvent(opts.initialEvent);
    } else {
      this.sky.setWorldEvent('none');
    }

    this.pushChat(
      'vNeon',
      `Добро пожаловать в «${WORLD_ARCHETYPES[this.archetype].labelRu}» · Класс: ${HERO_CLASSES[this.heroClass].nameRu}. Введите /help для списка команд.`,
      true,
      HERO_CLASSES[this.heroClass].accentHex,
    );
    this.sound.playUiClick();
    this.setState('playing');
  }

  continueSavedWorld(): boolean {
    const saved = loadWorldFromLocal();
    if (!saved) return false;

    this.seed = saved.seed;
    this.archetype = normalizeArchetype(saved.archetype);
    this.mode = saved.mode;
    this.heroClass = normalizeHeroClass(saved.heroClass);
    this.generator = new VoxelWorldGenerator(this.seed, this.archetype);

    this.modifiedBlocks.clear();
    for (const [x, y, z, id] of saved.modifiedBlocks ?? []) {
      this.modifiedBlocks.set(`${x},${y},${z}`, id as BlockId);
    }

    this.clearAllChunks();
    this.mobs.clearAll();
    this.inventory = saved.inventory?.length === 36 ? saved.inventory : createEmptyInventory();
    this.hp = saved.player.hp ?? this.maxHp;
    this.food = saved.player.food ?? this.maxFood;
    this.xpLevel = saved.player.xpLevel ?? 1;
    this.timeOfDay = saved.timeOfDay ?? 0.2;
    this.dayCount = saved.dayCount ?? 1;
    this.playerPos.set(saved.player.x, saved.player.y, saved.player.z);
    this.yaw = saved.player.yaw ?? 0;
    this.pitch = saved.player.pitch ?? 0;
    this.playerVel.set(0, 0, 0);

    this.rebuildWorldSyncCenter();
    this.spawnInitialFauna();
    this.syncViewmodel();
    this.pushChat('vNeon', `Сохранённый мир «${this.seed}» загружен.`, true, '#22d3ee');
    this.setState('playing');
    return true;
  }

  saveCurrentWorld(downloadFile = false): boolean {
    const payload: SavedWorldPayload = {
      version: 5,
      savedAt: Date.now(),
      seed: this.seed,
      archetype: this.archetype,
      mode: this.mode,
      heroClass: this.heroClass,
      player: {
        x: this.playerPos.x,
        y: this.playerPos.y,
        z: this.playerPos.z,
        yaw: this.yaw,
        pitch: this.pitch,
        hp: this.hp,
        food: this.food,
        xpLevel: this.xpLevel,
      },
      timeOfDay: this.timeOfDay,
      dayCount: this.dayCount,
      inventory: this.inventory,
      modifiedBlocks: [...this.modifiedBlocks.entries()].map(([k, id]) => {
        const [x, y, z] = k.split(',').map(Number);
        return [x, y, z, id];
      }),
    };
    const ok = saveWorldToLocal(payload);
    if (downloadFile) exportWorldJson(payload);
    this.pushPopup(downloadFile ? 'Экспорт .vneon.json' : 'Мир сохранён', '#34d399');
    this.sound.playUiClick();
    return ok;
  }

  pauseGame(): void {
    if (this.state === 'playing') this.setState('paused');
  }

  resumeGame(): void {
    if (this.state === 'paused') this.setState('playing');
  }

  returnToTitle(): void {
    this.disconnectRoom();
    this.setState('title');
  }

  respawnPlayer(): void {
    this.hp = this.maxHp;
    this.food = this.maxFood;
    this.abilities.energy = this.abilities.maxEnergy;
    this.placePlayerAtSpawn();
    this.pushPopup('Возрождение на площади', '#22d3ee');
    this.setState('playing');
  }

  setModalOpen(open: boolean): void {
    this.modalOpen = open;
    if (open) {
      this.keys.clear();
      this.mouseLeftDown = false;
      this.dragLooking = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  selectHotbarSlot(index: number): void {
    this.selectedSlot = Math.max(0, Math.min(HOTBAR_SIZE - 1, index));
    this.syncViewmodel();
    this.emitSnapshot(true);
  }

  swapInventorySlots(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.inventory.length || to >= this.inventory.length) return;
    const tmp = this.inventory[from];
    this.inventory[from] = this.inventory[to];
    this.inventory[to] = tmp;
    this.syncViewmodel();
    this.sound.playUiClick();
    this.emitSnapshot(true);
  }

  sortPlayerBackpack(): void {
    sortBackpack(this.inventory);
    this.sound.playUiClick();
    this.pushPopup('Рюкзак отсортирован', '#38bdf8');
    this.emitSnapshot(true);
  }

  craftItemById(recipeId: string): boolean {
    const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return false;
    const ok = craftRecipe(this.inventory, recipe, 1);
    if (ok) {
      this.sound.playBlockPlace();
      const out = getBlockDef(recipe.output.id);
      this.pushPopup(`+${recipe.output.count} ${out.nameRu}`, '#34d399');
      this.syncViewmodel();
      this.emitSnapshot(true);
    }
    return ok;
  }

  giveCreativeItem(id: BlockId, count = 64): void {
    const def = getBlockDef(id);
    addItemToInventory(this.inventory, id, Math.min(def.maxStack, count));
    this.sound.playUiClick();
    this.syncViewmodel();
    this.emitSnapshot(true);
  }

  setHeroClass(cls: HeroClassId): void {
    const normalized = normalizeHeroClass(cls);
    this.heroClass = normalized;
    const spec = HERO_CLASSES[normalized];
    for (const st of spec.starterItems) {
      addItemToInventory(this.inventory, st.id, st.count);
    }
    this.sound.playOverdrive();
    this.pushPopup(`Класс: ${spec.nameRu}`, spec.accentHex);
    this.pushChat('vNeon', `Выбран RPG-класс «${spec.nameRu}»: ${spec.summaryRu}.`, true, spec.accentHex);
    this.emitSnapshot(true);
  }

  triggerWorldEvent(eventId: WorldEventId): void {
    this.worldEvent = eventId;
    const cfg = getWorldEventConfig(eventId);
    this.worldEventRemaining = cfg.durationSec;
    this.sky.setWorldEvent(eventId);
    if (eventId !== 'none') {
      this.stats.eventsTriggered++;
      this.sound.playWorldEvent();
      this.pushPopup(`Событие: ${cfg.labelRu}`, cfg.accentHex);
      this.pushChat('Мир', `${cfg.labelRu} — ${cfg.descriptionRu}.`, true, cfg.accentHex);
    } else {
      this.pushChat('Мир', 'Событие мира завершено. Небо очистилось.', true, '#94a3b8');
    }
    this.emitSnapshot(true);
  }

  setGameMode(mode: GameMode): void {
    this.mode = mode;
    if (mode === 'creative') this.flying = true;
    this.pushPopup(mode === 'creative' ? 'Творческий режим' : 'Режим выживания', '#fbbf24');
    this.emitSnapshot(true);
  }

  setWeather(weather: WeatherId): void {
    this.weather = weather;
    this.sky.setWeather(weather);
    this.emitSnapshot(true);
  }

  setTimePreset(preset: 'dawn' | 'day' | 'sunset' | 'night'): void {
    const map = { dawn: 0.03, day: 0.22, sunset: 0.48, night: 0.75 };
    this.timeOfDay = map[preset];
    this.emitSnapshot(true);
  }

  toggleMute(): void {
    this.sound.setMuted(!this.sound.isMuted());
    this.emitSnapshot(true);
  }

  toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'fpv' ? 'tpv' : 'fpv';
    this.viewmodelGroup.visible = this.state === 'playing' && this.cameraMode === 'fpv';
    this.playerAvatar.visible = this.state === 'playing' && this.cameraMode === 'tpv';
    this.emitSnapshot(true);
  }

  castDash(): void {
    if (this.state !== 'playing') return;
    if (!tryCastDash(this.abilities, this.mode === 'creative')) {
      this.pushPopup('Недостаточно энергии', '#94a3b8');
      return;
    }
    this.stats.dashesUsed = this.abilities.dashesUsed;
    this.getHorizontalForward(this._forward);
    this.playerVel.x = this._forward.x * 16.5;
    this.playerVel.z = this._forward.z * 16.5;
    this.playerVel.y = Math.max(this.playerVel.y, 4.2);
    this.fovPulse = 10;
    this.vfx.burst(this.playerPos.x, this.playerPos.y + 0.9, this.playerPos.z, '#22d3ee', 16, 4.8, 1.0);
    this.sound.playDash();
    this.pushPopup('Рывок [V]', '#22d3ee');
    this.emitSnapshot(true);
  }

  castBlink(): void {
    if (this.state !== 'playing') return;
    if (!tryCastBlink(this.abilities, this.mode === 'creative')) {
      this.pushPopup('Фазовый блинк перезаряжается', '#94a3b8');
      return;
    }
    this.stats.blinksUsed = this.abilities.blinksUsed;
    const from = this.playerPos.clone();
    this.getCameraLookDir(this._rayDir);
    let bestX = this.playerPos.x;
    let bestY = this.playerPos.y;
    let bestZ = this.playerPos.z;
    for (let dist = 1; dist <= 10.5; dist += 0.5) {
      const tx = this.playerPos.x + this._rayDir.x * dist;
      const ty = this.playerPos.y + 1.1 + this._rayDir.y * dist;
      const tz = this.playerPos.z + this._rayDir.z * dist;
      if (isSolidBlock(this.getBlockWorld(Math.floor(tx), Math.floor(ty), Math.floor(tz)))) {
        break;
      }
      bestX = tx;
      bestY = Math.max(2, Math.min(CHUNK_HEIGHT - 3, ty - 0.5));
      bestZ = tz;
    }
    this.playerPos.set(bestX, bestY, bestZ);
    this.playerVel.y = Math.max(0, this.playerVel.y);
    this.vfx.spawnBlinkTrail(from, this.playerPos);
    this.sound.playBlink();
    this.fovPulse = 12;
    this.pushPopup('Фазовый блинк [C]', '#38bdf8');
    this.emitSnapshot(true);
  }

  castShockwave(): void {
    if (this.state !== 'playing') return;
    if (!tryCastShockwave(this.abilities, this.mode === 'creative')) {
      this.pushPopup('Сейсмический импульс на откате', '#94a3b8');
      return;
    }
    const cls = HERO_CLASSES[this.heroClass];
    const radius = 8.0 * cls.shockwaveRadiusMult;
    this.vfx.spawnShockwave(this.playerPos.x, this.playerPos.y, this.playerPos.z, radius, '#38bdf8');
    this.sound.playShockwave();
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);

    let hitCount = 0;
    const dmgBase = 14 * cls.damageMult * (this.abilities.overdriveRemaining > 0 ? 1.45 : 1);
    for (const mob of this.mobs.mobs) {
      if (mob.dyingTimer > 0) continue;
      const dx = mob.x - this.playerPos.x;
      const dz = mob.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius) {
        hitCount++;
        const nx = dist > 0.01 ? dx / dist : 1;
        const nz = dist > 0.01 ? dz / dist : 0;
        const res = this.mobs.damageMob(mob, Math.round(dmgBase), nx * 13, nz * 13, 7.2);
        this.vfx.burst(mob.x, mob.y + 1, mob.z, '#38bdf8', 14, 5.5, 1.1);
        if (res.killed) this.onMobKilled(mob.nameRu, res.dropItem);
      }
    }
    if (hitCount > 0) this.hitstopTimer = 0.045;
    this.pushPopup(hitCount > 0 ? `Импульс · ${hitCount} цели!` : 'Сейсмический импульс [X]', '#38bdf8');
    this.emitSnapshot(true);
  }

  castOverdrive(force = false): void {
    if (this.state !== 'playing') return;
    if (!tryActivateOverdrive(this.abilities, force || this.mode === 'creative')) {
      this.pushPopup(`Перегрузка заряжена на ${Math.round(this.abilities.overdriveCharge)}%`, '#94a3b8');
      return;
    }
    this.stats.overdrivesUsed = this.abilities.overdrivesUsed;
    this.sound.playOverdrive();
    this.vfx.spawnShockwave(this.playerPos.x, this.playerPos.y, this.playerPos.z, 6.5, '#10b981');
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.4);
    this.fovPulse = 14;
    this.pushPopup('ПЕРЕГРУЗКА vNEON [R]', '#10b981');
    this.pushChat('vNeon', 'Перегрузка Эфира активна на 10 секунд (+45% урон, 2× реген энергии)!', true, '#10b981');
    this.emitSnapshot(true);
  }

  teleportToSurface(wx: number, wz: number): void {
    const sy = Math.max(SEA_LEVEL + 1, this.getSurfaceHeightWorld(wx, wz));
    this.playerPos.set(wx + 0.5, sy + 1.2, wz + 0.5);
    this.playerVel.set(0, 0, 0);
    this.vfx.burst(this.playerPos.x, this.playerPos.y + 1, this.playerPos.z, '#22d3ee', 18, 4, 1);
    this.sound.playBlink();
    this.pushPopup(`Телепорт → ${Math.round(wx)}, ${Math.round(wz)}`, '#22d3ee');
    this.emitSnapshot(true);
  }

  buildBlueprintInFront(id: BlueprintId): void {
    this.getHorizontalForward(this._forward);
    const ox = Math.floor(this.playerPos.x + this._forward.x * 8);
    const oz = Math.floor(this.playerPos.z + this._forward.z * 8);
    const oy = Math.max(SEA_LEVEL, this.getSurfaceHeightWorld(ox, oz));
    const edits = generateBlueprintEdits(id, ox, oy, oz);
    this.applyBatchEdits(edits, `/build ${id}`);
    this.stats.structuresBuilt++;
    const meta = BLUEPRINTS.find((b) => b.id === id);
    this.sound.playOverdrive();
    this.vfx.burst(ox, oy + 4, oz, '#fbbf24', 24, 6.5, 1.3);
    this.pushPopup(`Построено: ${meta?.nameRu ?? id}`, '#fbbf24');
    this.pushChat('Зодчий', `Построена структура «${meta?.nameRu ?? id}» (${edits.length} блоков). Используйте /undo для отмены.`, true, '#fbbf24');
    this.emitSnapshot(true);
  }

  undoLastBuild(): boolean {
    const rec = this.undoStack.pop();
    if (!rec) {
      this.pushChat('vNeon', 'Нет действий для отмены.', true, '#94a3b8');
      return false;
    }
    this.applyBatchEdits(rec.previous, '', false);
    this.sound.playUiClick();
    this.pushPopup(`Отменено: ${rec.label}`, '#38bdf8');
    this.emitSnapshot(true);
    return true;
  }

  submitChatOrCommand(rawInput: string): void {
    const text = rawInput.trim();
    if (!text) return;

    if (!text.startsWith('/')) {
      this.pushChat(this.mpState.playerName, text);
      this.sendPacket({ type: 'chat', text });
      return;
    }

    const parts = text.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg1 = parts[1];
    const arg2 = parts[2];
    const arg3 = parts[3];

    switch (cmd) {
      case '/help': {
        const list = SLASH_COMMANDS.map((c) => c.command).join(', ');
        this.pushChat('Команды (20)', list, true, '#38bdf8');
        break;
      }
      case '/gamemode': {
        const m: GameMode = arg1 === 'creative' || arg1 === 'c' || arg1 === '1' ? 'creative' : 'survival';
        this.setGameMode(m);
        this.pushChat('vNeon', `Режим игры: ${m === 'creative' ? 'Творческий' : 'Выживание'}.`, true, '#fbbf24');
        break;
      }
      case '/time': {
        const p = arg1 === 'dawn' || arg1 === 'day' || arg1 === 'sunset' || arg1 === 'night' ? arg1 : 'day';
        this.setTimePreset(p);
        this.pushChat('vNeon', `Время суток установлено: ${p}.`, true, '#fbbf24');
        break;
      }
      case '/weather': {
        const w: WeatherId =
          arg1 === 'rain' || arg1 === 'snow' || arg1 === 'storm' || arg1 === 'clear' ? arg1 : 'clear';
        this.setWeather(w);
        this.pushChat('vNeon', `Погода изменена: ${w}.`, true, '#38bdf8');
        break;
      }
      case '/class': {
        const cls = parseHeroClassToken(arg1);
        if (!cls) {
          this.pushChat('vNeon', 'Укажите класс: vanguard | architect | striker | explorer', true, '#f43f5e');
        } else {
          this.setHeroClass(cls);
        }
        break;
      }
      case '/event': {
        const evt = parseWorldEventToken(arg1);
        if (evt === null) {
          this.pushChat('vNeon', 'События: meteor_shower | blood_moon | aether_aurora | golden_harvest | clear', true, '#f43f5e');
        } else {
          this.triggerWorldEvent(evt);
        }
        break;
      }
      case '/overdrive': {
        this.castOverdrive(true);
        break;
      }
      case '/build': {
        const valid = BLUEPRINTS.find((b) => b.id === arg1);
        if (!valid) {
          this.pushChat('vNeon', `Чертежи: ${BLUEPRINTS.map((b) => b.id).join(', ')}`, true, '#fbbf24');
        } else {
          this.buildBlueprintInFront(valid.id);
        }
        break;
      }
      case '/fill': {
        const blk = parseBlockToken(arg1) ?? BlockId.StoneBricks;
        const rad = Math.max(1, Math.min(10, Number(arg2) || 4));
        const edits = generateFillEdits(
          Math.floor(this.playerPos.x),
          Math.max(1, Math.floor(this.playerPos.y) - 1),
          Math.floor(this.playerPos.z),
          rad,
          blk,
        );
        this.applyBatchEdits(edits, `/fill ${arg1 ?? 'stone_bricks'}`);
        this.pushChat('Зодчий', `Залита площадка (${edits.length} блоков).`, true, '#34d399');
        break;
      }
      case '/sphere': {
        const blk = parseBlockToken(arg1) ?? BlockId.Glass;
        const rad = Math.max(2, Math.min(9, Number(arg2) || 4));
        const hollow = arg3 === 'hollow' || arg3 === 'true';
        this.getHorizontalForward(this._forward);
        const cx = Math.floor(this.playerPos.x + this._forward.x * (rad + 4));
        const cy = Math.floor(this.playerPos.y + rad + 1);
        const cz = Math.floor(this.playerPos.z + this._forward.z * (rad + 4));
        const edits = generateSphereEdits(cx, cy, cz, rad, blk, hollow);
        this.applyBatchEdits(edits, `/sphere ${arg1 ?? 'glass'}`);
        this.pushChat('Зодчий', `Создана ${hollow ? 'полая ' : ''}сфера (${edits.length} блоков).`, true, '#38bdf8');
        break;
      }
      case '/ring': {
        const blk = parseBlockToken(arg1) ?? BlockId.Obsidian;
        const rad = Math.max(3, Math.min(12, Number(arg2) || 6));
        const h = Math.max(1, Math.min(8, Number(arg3) || 3));
        const edits = generateRingEdits(
          Math.floor(this.playerPos.x),
          Math.max(1, Math.floor(this.playerPos.y)),
          Math.floor(this.playerPos.z),
          rad,
          h,
          blk,
        );
        this.applyBatchEdits(edits, `/ring ${arg1 ?? 'obsidian'}`);
        this.pushChat('Зодчий', `Создано кольцо радиусом ${rad} (${edits.length} блоков).`, true, '#c084fc');
        break;
      }
      case '/undo': {
        this.undoLastBuild();
        break;
      }
      case '/give': {
        const id = parseBlockToken(arg1);
        if (id === null) {
          this.pushChat('vNeon', 'Неизвестный предмет. Пример: /give neon_blade 1 или /give diamond 16', true, '#f43f5e');
        } else {
          const amt = Math.max(1, Math.min(64, Number(arg2) || 16));
          addItemToInventory(this.inventory, id, amt);
          this.syncViewmodel();
          this.pushChat('vNeon', `Выдано: ${getBlockDef(id).nameRu} ×${amt}.`, true, '#34d399');
        }
        break;
      }
      case '/summon': {
        const kind: MobKind =
          arg1 === 'slime' || arg1 === 'archer' || arg1 === 'golem' || arg1 === 'boss' || arg1 === 'sheep'
            ? arg1
            : 'slime';
        this.getHorizontalForward(this._forward);
        const sx = this.playerPos.x + this._forward.x * 9;
        const sz = this.playerPos.z + this._forward.z * 9;
        const sy = Math.max(SEA_LEVEL + 1, this.getSurfaceHeightWorld(sx, sz)) + 0.5;
        const mob = this.mobs.spawn(kind, sx, sy, sz);
        this.vfx.burst(sx, sy + 1, sz, mob.isBoss ? '#f43f5e' : '#38bdf8', 20, 5.5, 1.2);
        this.sound.playWorldEvent();
        this.pushPopup(`Призван: ${mob.nameRu}`, mob.isBoss ? '#f43f5e' : '#38bdf8');
        this.pushChat('Мир', `Призвано существо: ${mob.nameRu}.`, true, mob.isBoss ? '#f43f5e' : '#38bdf8');
        break;
      }
      case '/tp': {
        const tx = Number(arg1);
        const ty = Number(arg2);
        const tz = Number(arg3);
        if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) {
          this.pushChat('vNeon', 'Использование: /tp <x> <y> <z>', true, '#f43f5e');
        } else {
          this.playerPos.set(tx, Math.max(2, Math.min(CHUNK_HEIGHT - 2, ty)), tz);
          this.playerVel.set(0, 0, 0);
          this.pushChat('vNeon', `Телепорт в (${Math.round(tx)}, ${Math.round(ty)}, ${Math.round(tz)}).`, true, '#22d3ee');
        }
        break;
      }
      case '/spawn': {
        this.placePlayerAtSpawn();
        this.pushChat('vNeon', 'Возвращение на стартовую площадь.', true, '#22d3ee');
        break;
      }
      case '/heal': {
        this.hp = this.maxHp;
        this.food = this.maxFood;
        this.abilities.energy = this.abilities.maxEnergy;
        this.pushPopup('Полное исцеление', '#34d399');
        this.pushChat('vNeon', 'Здоровье, сытость и энергия полностью восстановлены.', true, '#34d399');
        break;
      }
      case '/xp': {
        const lvls = Math.max(1, Math.min(50, Number(arg1) || 5));
        this.xpLevel += lvls;
        this.pushPopup(`+${lvls} ур. опыта`, '#a3e635');
        this.pushChat('vNeon', `Начислено +${lvls} уровней опыта (всего: ${this.xpLevel}).`, true, '#a3e635');
        break;
      }
      case '/seed': {
        this.pushChat('Мир', `Сид: ${this.seed} · Архетип: ${WORLD_ARCHETYPES[this.archetype].labelRu}.`, true, '#38bdf8');
        break;
      }
      case '/clear': {
        this.chat = [];
        break;
      }
      default: {
        this.pushChat('vNeon', `Неизвестная команда ${cmd}. Введите /help.`, true, '#f43f5e');
        break;
      }
    }
    this.emitSnapshot(true);
  }

  /**
   * Samples live top-down terrain color grid around player for Canvas Minimap & World Map modal.
   */
  sampleMapGrid(radiusBlocks: number, gridSize: number): { colors: string[]; size: number } {
    const colors: string[] = new Array(gridSize * gridSize);
    const step = (radiusBlocks * 2) / gridSize;
    const cx = this.playerPos.x;
    const cz = this.playerPos.z;
    for (let gy = 0; gy < gridSize; gy++) {
      const wz = Math.floor(cz - radiusBlocks + gy * step);
      for (let gx = 0; gx < gridSize; gx++) {
        const wx = Math.floor(cx - radiusBlocks + gx * step);
        const topId = this.getTopVisibleBlockWorld(wx, wz);
        colors[gy * gridSize + gx] = getBlockDef(topId).colorHex;
      }
    }
    return { colors, size: gridSize };
  }

  // =========================================================================
  // MULTIPLAYER CO-OP CLIENT
  // =========================================================================

  connectRoom(roomCodeRaw: string, playerNameRaw: string): void {
    this.disconnectRoom();
    const roomId = sanitizeRoomCode(roomCodeRaw);
    const playerName = sanitizePlayerName(playerNameRaw);
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${window.location.host}/ws`;

    this.mpState = { connected: false, roomId, playerName, peerCount: 0, statusText: 'Подключение...' };
    this.emitSnapshot(true);

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        this.sendPacket({ type: 'join', roomId, name: playerName, heroClass: this.heroClass });
      };
      ws.onmessage = (ev) => {
        try {
          const pkt = JSON.parse(String(ev.data)) as ServerPacket;
          this.handleServerPacket(pkt);
        } catch {
          // ignore malformed packet
        }
      };
      ws.onclose = () => {
        this.mpState = { ...this.mpState, connected: false, peerCount: 0, statusText: 'Отключено' };
        this.clearRemotePlayers();
        this.emitSnapshot(true);
      };
      ws.onerror = () => {
        this.mpState = { ...this.mpState, connected: false, statusText: 'Ошибка сети' };
        this.emitSnapshot(true);
      };
    } catch {
      this.mpState = { ...this.mpState, connected: false, statusText: 'WS недоступен' };
      this.emitSnapshot(true);
    }
  }

  disconnectRoom(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.clearRemotePlayers();
    this.mpState = { ...this.mpState, connected: false, peerCount: 0, statusText: 'Офлайн' };
    this.emitSnapshot(true);
  }

  private sendPacket(pkt: ClientPacket): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(pkt));
    }
  }

  private handleServerPacket(pkt: ServerPacket): void {
    if (pkt.type === 'welcome') {
      this.mpState = {
        ...this.mpState,
        connected: true,
        roomId: pkt.roomId,
        peerCount: pkt.players.length,
        statusText: `Комната ${pkt.roomId}`,
      };
      for (const p of pkt.players) this.upsertRemotePlayer(p);
      this.pushChat('Кооп', `Подключено к комнате ${pkt.roomId} (игроков рядом: ${pkt.players.length}).`, true, '#22d3ee');
    } else if (pkt.type === 'player_join') {
      this.upsertRemotePlayer(pkt.player);
      this.mpState.peerCount = this.remotePlayers.size;
      this.pushChat('Кооп', `${pkt.player.name} присоединился к миру.`, true, '#34d399');
    } else if (pkt.type === 'player_leave') {
      const rem = this.remotePlayers.get(pkt.playerId);
      if (rem) {
        this.scene.remove(rem.group);
        this.remotePlayers.delete(pkt.playerId);
      }
      this.mpState.peerCount = this.remotePlayers.size;
      this.pushChat('Кооп', `${pkt.name} покинул комнату.`, true, '#94a3b8');
    } else if (pkt.type === 'player_move') {
      const rem = this.remotePlayers.get(pkt.playerId);
      if (rem) {
        rem.targetX = pkt.x;
        rem.targetY = pkt.y;
        rem.targetZ = pkt.z;
        rem.targetYaw = pkt.yaw;
      }
    } else if (pkt.type === 'block_sync') {
      this.setBlockWorld(pkt.x, pkt.y, pkt.z, pkt.id as BlockId, false);
    } else if (pkt.type === 'chat_msg') {
      this.pushChat(pkt.sender, pkt.text, pkt.system, '#38bdf8');
    }
    this.emitSnapshot(true);
  }

  private upsertRemotePlayer(p: RemotePlayerState): void {
    const existing = this.remotePlayers.get(p.id);
    if (existing) {
      existing.targetX = p.x;
      existing.targetY = p.y;
      existing.targetZ = p.z;
      existing.targetYaw = p.yaw;
      return;
    }
    const accent = Number(HERO_CLASSES[normalizeHeroClass(p.heroClass)].accentHex.replace('#', '0x'));
    const group = this.buildPlayerAvatarMesh(accent);
    group.position.set(p.x, p.y, p.z);
    this.scene.add(group);
    this.remotePlayers.set(p.id, {
      id: p.id,
      name: p.name,
      heroClass: p.heroClass,
      targetX: p.x,
      targetY: p.y,
      targetZ: p.z,
      targetYaw: p.yaw,
      group,
    });
  }

  private clearRemotePlayers(): void {
    for (const rem of this.remotePlayers.values()) {
      this.scene.remove(rem.group);
    }
    this.remotePlayers.clear();
  }

  // =========================================================================
  // WORLD CHUNK MANAGEMENT
  // =========================================================================

  private initStarterInventory(): void {
    this.inventory = createEmptyInventory();
    addItemToInventory(this.inventory, BlockId.IronPickaxe, 1);
    addItemToInventory(this.inventory, BlockId.IronSword, 1);
    addItemToInventory(this.inventory, BlockId.StoneBricks, 32);
    addItemToInventory(this.inventory, BlockId.PrismarineCore, 16);
    addItemToInventory(this.inventory, BlockId.AmethystCrystal, 16);
    addItemToInventory(this.inventory, BlockId.Lantern, 12);
    addItemToInventory(this.inventory, BlockId.Glass, 24);
    addItemToInventory(this.inventory, BlockId.OakPlanks, 32);
    addItemToInventory(this.inventory, BlockId.CrystalSteak, 6);

    const cls = HERO_CLASSES[this.heroClass];
    for (const item of cls.starterItems) {
      addItemToInventory(this.inventory, item.id, item.count);
    }
    this.selectedSlot = 0;
  }

  private placePlayerAtSpawn(): void {
    const sy = Math.max(SEA_LEVEL + 1, this.generator.getSurfaceHeightAt(0, 0));
    this.playerPos.set(0.5, sy + 1.08, 2.2);
    this.playerVel.set(0, 0, 0);
    this.yaw = 0; // Face directly north toward the glowing Aether Crystal Spire!
    this.pitch = 0.06;
  }

  private spawnInitialFauna(): void {
    const spawns: [MobKind, number, number][] = [
      ['sheep', -14, -6],
      ['sheep', 15, -8],
      ['slime', 18, -18],
      ['archer', -20, -24],
      ['golem', 22, -32],
    ];
    for (const [kind, sx, sz] of spawns) {
      const gy = this.generator.getSurfaceHeightAt(sx, sz);
      if (gy > SEA_LEVEL) {
        this.mobs.spawn(kind, sx + 0.5, gy + 1.0, sz + 0.5);
      }
    }
  }

  private rebuildWorldSyncCenter(): void {
    // Synchronously generate core 5×5 chunks around (0,0) and the Spire (0,-24) so first frame is 100% rich!
    for (let cz = -3; cz <= 1; cz++) {
      for (let cx = -2; cx <= 2; cx++) {
        const blocks = this.generator.generateChunk(cx, cz);
        this.applyStoredModificationsToChunk(cx, cz, blocks);
        this.chunks.set(chunkKey(cx, cz), { cx, cz, blocks, group: new THREE.Group() });
      }
    }
    for (const rec of this.chunks.values()) {
      const mesh = buildChunkMesh(rec.blocks, this.getChunkNeighbors(rec.cx, rec.cz));
      this.mountChunk(rec.cx, rec.cz, rec.blocks, mesh);
    }
    const spireBase = this.generator.getSurfaceHeightAt(0, -24);
    this.beaconBeam.position.set(0.5, Math.max(36, spireBase + 23) + 34, -23.5);
  }

  private getChunkNeighbors(cx: number, cz: number) {
    return {
      px: this.chunks.get(chunkKey(cx + 1, cz))?.blocks ?? null,
      nx: this.chunks.get(chunkKey(cx - 1, cz))?.blocks ?? null,
      pz: this.chunks.get(chunkKey(cx, cz + 1))?.blocks ?? null,
      nz: this.chunks.get(chunkKey(cx, cz - 1))?.blocks ?? null,
    };
  }

  private applyStoredModificationsToChunk(cx: number, cz: number, blocks: Uint8Array): void {
    if (this.modifiedBlocks.size === 0) return;
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    for (const [key, id] of this.modifiedBlocks.entries()) {
      const [wx, wy, wz] = key.split(',').map(Number);
      const lx = wx - x0;
      const lz = wz - z0;
      if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE && wy >= 0 && wy < CHUNK_HEIGHT) {
        blocks[chunkIndex(lx, wy, lz)] = id;
      }
    }
  }

  private mountChunk(cx: number, cz: number, blocks: Uint8Array, meshData: ChunkMeshResult): void {
    const key = chunkKey(cx, cz);
    let rec = this.chunks.get(key);
    if (!rec) {
      rec = { cx, cz, blocks, group: new THREE.Group() };
      this.chunks.set(key, rec);
    } else {
      rec.blocks = blocks;
    }
    rec.group.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    if (!rec.group.parent) this.worldGroup.add(rec.group);
    this.replaceChunkGroupMeshes(rec, meshData);
  }

  private replaceChunkGroupMeshes(rec: ChunkRecord, meshData: ChunkMeshResult): void {
    while (rec.group.children.length > 0) {
      const child = rec.group.children.pop()!;
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }

    const opGeo = buildThreeGeometry(meshData.opaque);
    if (opGeo) {
      const m = new THREE.Mesh(opGeo, this.materials.opaque);
      m.castShadow = !this.isSoftwareGl;
      m.receiveShadow = !this.isSoftwareGl;
      rec.group.add(m);
    }

    const emGeo = buildThreeGeometry(meshData.emissive);
    if (emGeo) {
      const m = new THREE.Mesh(emGeo, this.materials.emissive);
      rec.group.add(m);
    }

    const wGeo = buildThreeGeometry(meshData.water);
    if (wGeo) {
      const m = new THREE.Mesh(wGeo, this.materials.water);
      m.renderOrder = 2;
      rec.group.add(m);
    }
  }

  private clearAllChunks(): void {
    for (const rec of this.chunks.values()) {
      while (rec.group.children.length > 0) {
        const c = rec.group.children.pop()!;
        if (c instanceof THREE.Mesh) c.geometry.dispose();
      }
      this.worldGroup.remove(rec.group);
    }
    this.chunks.clear();
    this.pendingWorkerChunks.clear();
  }

  private streamChunksAroundPlayer(): void {
    const pcx = Math.floor(this.playerPos.x / CHUNK_SIZE);
    const pcz = Math.floor(this.playerPos.z / CHUNK_SIZE);
    const radius = this.isSoftwareGl ? 2 : 4;

    // Unload far chunks
    for (const [key, rec] of this.chunks.entries()) {
      if (Math.abs(rec.cx - pcx) > radius + 2 || Math.abs(rec.cz - pcz) > radius + 2) {
        while (rec.group.children.length > 0) {
          const c = rec.group.children.pop()!;
          if (c instanceof THREE.Mesh) c.geometry.dispose();
        }
        this.worldGroup.remove(rec.group);
        this.chunks.delete(key);
      }
    }

    // Queue up to 2 missing chunks per frame (nearest first)
    let dispatched = 0;
    for (let r = 0; r <= radius && dispatched < 2; r++) {
      for (let dz = -r; dz <= r && dispatched < 2; dz++) {
        for (let dx = -r; dx <= r && dispatched < 2; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const key = chunkKey(cx, cz);
          if (this.chunks.has(key) || this.pendingWorkerChunks.has(key)) continue;

          if (this.worker) {
            this.pendingWorkerChunks.add(key);
            this.worker.postMessage({
              type: 'generate',
              jobId: this.workerJobId++,
              cx,
              cz,
              seed: this.seed,
              archetype: this.archetype,
            });
          } else {
            const blocks = this.generator.generateChunk(cx, cz);
            this.applyStoredModificationsToChunk(cx, cz, blocks);
            const mesh = buildChunkMesh(blocks, this.getChunkNeighbors(cx, cz));
            this.mountChunk(cx, cz, blocks, mesh);
          }
          dispatched++;
        }
      }
    }
  }

  getBlockWorld(wx: number, wy: number, wz: number): BlockId {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return BlockId.Air;
    const cx = Math.floor(wx / CHUNK_SIZE);
    const cz = Math.floor(wz / CHUNK_SIZE);
    const rec = this.chunks.get(chunkKey(cx, cz));
    if (!rec) return BlockId.Air;
    const lx = ((wx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((wz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    return rec.blocks[chunkIndex(lx, wy, lz)] as BlockId;
  }

  private getSurfaceHeightWorld(wx: number, wz: number): number {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const rec = this.chunks.get(chunkKey(cx, cz));
    if (!rec) return this.generator.getSurfaceHeightAt(ix, iz);
    const lx = ((ix % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((iz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    for (let y = CHUNK_HEIGHT - 1; y >= 1; y--) {
      const id = rec.blocks[chunkIndex(lx, y, lz)] as BlockId;
      if (isSolidBlock(id)) return y;
    }
    return this.generator.getSurfaceHeightAt(ix, iz);
  }

  private getTopVisibleBlockWorld(wx: number, wz: number): BlockId {
    const cx = Math.floor(wx / CHUNK_SIZE);
    const cz = Math.floor(wz / CHUNK_SIZE);
    const rec = this.chunks.get(chunkKey(cx, cz));
    if (!rec) {
      const h = this.generator.getSurfaceHeightAt(wx, wz);
      if (h < SEA_LEVEL) return BlockId.Water;
      const b = this.generator.getBiomeAt(wx, wz);
      if (b === 'alpine_ridge' && h >= 30) return BlockId.Snow;
      if (b === 'amber_mesa') return BlockId.Terracotta;
      if (b === 'crystal_spire') return BlockId.Basalt;
      return BlockId.Grass;
    }
    const lx = ((wx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((wz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    for (let y = CHUNK_HEIGHT - 1; y >= 1; y--) {
      const id = rec.blocks[chunkIndex(lx, y, lz)] as BlockId;
      if (id !== BlockId.Air && id !== BlockId.TallGrass) return id;
    }
    return BlockId.Water;
  }

  private setBlockWorld(wx: number, wy: number, wz: number, id: BlockId, broadcast = true): boolean {
    if (wy <= 0 || wy >= CHUNK_HEIGHT - 1) return false;
    const cx = Math.floor(wx / CHUNK_SIZE);
    const cz = Math.floor(wz / CHUNK_SIZE);
    const rec = this.chunks.get(chunkKey(cx, cz));
    if (!rec) return false;

    const lx = ((wx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((wz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    rec.blocks[chunkIndex(lx, wy, lz)] = id;
    this.modifiedBlocks.set(`${wx},${wy},${wz}`, id);

    const dirty = new Set<string>([chunkKey(cx, cz)]);
    if (lx === 0) dirty.add(chunkKey(cx - 1, cz));
    if (lx === CHUNK_SIZE - 1) dirty.add(chunkKey(cx + 1, cz));
    if (lz === 0) dirty.add(chunkKey(cx, cz - 1));
    if (lz === CHUNK_SIZE - 1) dirty.add(chunkKey(cx, cz + 1));

    for (const dk of dirty) {
      const target = this.chunks.get(dk);
      if (target) {
        const mesh = buildChunkMesh(target.blocks, this.getChunkNeighbors(target.cx, target.cz));
        this.replaceChunkGroupMeshes(target, mesh);
      }
    }

    if (broadcast) {
      this.sendPacket({ type: 'block', x: wx, y: wy, z: wz, id });
    }
    return true;
  }

  private applyBatchEdits(edits: VoxelEdit[], label: string, pushUndo = true): void {
    const previous: VoxelEdit[] = [];
    const dirtyChunks = new Set<string>();

    for (const e of edits) {
      if (e.y <= 0 || e.y >= CHUNK_HEIGHT - 1) continue;
      const cx = Math.floor(e.x / CHUNK_SIZE);
      const cz = Math.floor(e.z / CHUNK_SIZE);
      let rec = this.chunks.get(chunkKey(cx, cz));
      if (!rec) {
        const blocks = this.generator.generateChunk(cx, cz);
        rec = { cx, cz, blocks, group: new THREE.Group() };
        rec.group.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
        this.worldGroup.add(rec.group);
        this.chunks.set(chunkKey(cx, cz), rec);
      }
      const lx = ((e.x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
      const lz = ((e.z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
      const idx = chunkIndex(lx, e.y, lz);
      const prev = rec.blocks[idx] as BlockId;
      if (prev === e.id) continue;

      if (pushUndo) previous.push({ x: e.x, y: e.y, z: e.z, id: prev });
      rec.blocks[idx] = e.id;
      this.modifiedBlocks.set(`${e.x},${e.y},${e.z}`, e.id);
      dirtyChunks.add(chunkKey(cx, cz));
      if (lx === 0) dirtyChunks.add(chunkKey(cx - 1, cz));
      if (lx === CHUNK_SIZE - 1) dirtyChunks.add(chunkKey(cx + 1, cz));
      if (lz === 0) dirtyChunks.add(chunkKey(cx, cz - 1));
      if (lz === CHUNK_SIZE - 1) dirtyChunks.add(chunkKey(cx, cz + 1));
    }

    if (pushUndo && previous.length > 0) {
      this.undoStack.push({ label, previous });
      if (this.undoStack.length > 20) this.undoStack.shift();
    }

    for (const dk of dirtyChunks) {
      const rec = this.chunks.get(dk);
      if (rec) {
        const mesh = buildChunkMesh(rec.blocks, this.getChunkNeighbors(rec.cx, rec.cz));
        this.replaceChunkGroupMeshes(rec, mesh);
      }
    }
  }

  // =========================================================================
  // INTERACTION: RAYCAST, MINING, BUILDING & COMBAT
  // =========================================================================

  private getCameraLookDir(out: THREE.Vector3): THREE.Vector3 {
    const cosP = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cosP, Math.sin(this.pitch), -Math.cos(this.yaw) * cosP).normalize();
  }

  private getHorizontalForward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  private raycastVoxel(maxDist: number): RaycastHit | null {
    this._rayOrigin.set(this.playerPos.x, this.playerPos.y + 1.62, this.playerPos.z);
    this.getCameraLookDir(this._rayDir);

    let prevX = Math.floor(this._rayOrigin.x);
    let prevY = Math.floor(this._rayOrigin.y);
    let prevZ = Math.floor(this._rayOrigin.z);

    const step = 0.08;
    for (let d = 0.16; d <= maxDist; d += step) {
      const rx = this._rayOrigin.x + this._rayDir.x * d;
      const ry = this._rayOrigin.y + this._rayDir.y * d;
      const rz = this._rayOrigin.z + this._rayDir.z * d;
      const bx = Math.floor(rx);
      const by = Math.floor(ry);
      const bz = Math.floor(rz);
      if (bx === prevX && by === prevY && bz === prevZ) continue;

      const id = this.getBlockWorld(bx, by, bz);
      if (id !== BlockId.Air && !isLiquidBlock(id)) {
        return {
          x: bx,
          y: by,
          z: bz,
          nx: prevX - bx,
          ny: prevY - by,
          nz: prevZ - bz,
          id,
          dist: d,
        };
      }
      prevX = bx;
      prevY = by;
      prevZ = bz;
    }
    return null;
  }

  private tryMeleeAttack(): boolean {
    if (this.attackCooldown > 0) return false;
    this._rayOrigin.set(this.playerPos.x, this.playerPos.y + 1.5, this.playerPos.z);
    this.getCameraLookDir(this._rayDir);

    const cls = HERO_CLASSES[this.heroClass];
    const maxRange = Math.max(4.4, cls.reachMeters * 0.8);
    let bestMob = null;
    let bestDist = maxRange;

    for (const m of this.mobs.mobs) {
      if (m.dyingTimer > 0) continue;
      const toX = m.x - this._rayOrigin.x;
      const toY = m.y + m.height * 0.55 - this._rayOrigin.y;
      const toZ = m.z - this._rayOrigin.z;
      const dist = Math.hypot(toX, toY, toZ);
      if (dist > bestDist) continue;
      const dot = (toX * this._rayDir.x + toY * this._rayDir.y + toZ * this._rayDir.z) / Math.max(0.01, dist);
      if (dot > 0.72) {
        bestDist = dist;
        bestMob = m;
      }
    }

    if (!bestMob) return false;

    const held = this.inventory[this.selectedSlot];
    const heldDef = held ? getBlockDef(held.id) : null;
    const baseDmg = heldDef?.attackDamage ?? 4;
    const isAirCrit = !this.onGround && this.playerVel.y < -0.5;
    const evtMult = getWorldEventConfig(this.worldEvent).damageMult;
    const hit = registerCombatHit(this.abilities, baseDmg, isAirCrit, cls.damageMult * evtMult);
    this.stats.bestCombo = this.abilities.bestCombo;

    const res = this.mobs.damageMob(bestMob, hit.finalDamage, this._rayDir.x * 8.5, this._rayDir.z * 8.5, 5.2);
    this.attackCooldown = 0.28;
    this.swingAnim = 1.0;
    this.hitstopTimer = hit.isCrit ? 0.045 : 0.025;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + (hit.isCrit ? 0.35 : 0.16));
    this.sound.playAttack(hit.isCrit);
    this.vfx.burst(bestMob.x, bestMob.y + 1.0, bestMob.z, hit.isCrit ? '#fbbf24' : '#f43f5e', hit.isCrit ? 18 : 11, 5.2, 1.0);
    this.pushPopup(
      hit.isCrit ? `КРИТ -${hit.finalDamage}! (${hit.combo}×)` : `-${hit.finalDamage} (${hit.combo}×)`,
      hit.isCrit ? '#fbbf24' : '#f43f5e',
    );
    if (res.killed) {
      this.onMobKilled(bestMob.nameRu, res.dropItem);
    }
    this.emitSnapshot(true);
    return true;
  }

  private onMobKilled(nameRu: string, dropItem: BlockId): void {
    this.stats.mobsDefeated++;
    const evt = getWorldEventConfig(this.worldEvent);
    this.addXp(0.35 * evt.xpMult);
    addItemToInventory(this.inventory, dropItem, 1);
    this.sound.playMobKill();
    this.pushPopup(`Побеждён: ${nameRu}`, '#34d399');
  }

  private addXp(delta: number): void {
    this.xpProgress += delta;
    while (this.xpProgress >= 1) {
      this.xpProgress -= 1;
      this.xpLevel++;
      this.pushPopup(`Уровень ${this.xpLevel}!`, '#a3e635');
    }
  }

  private handlePrimaryRightClick(): void {
    if (this.state !== 'playing' || this.modalOpen) return;
    const held = this.inventory[this.selectedSlot];
    if (!held) return;
    const def = getBlockDef(held.id);

    // 1. Food consumption
    if (def.category === 'food' && def.foodRestore) {
      this.food = Math.min(this.maxFood, this.food + def.foodRestore);
      this.hp = Math.min(this.maxHp, this.hp + Math.max(2, Math.floor(def.foodRestore / 2)));
      if (this.mode !== 'creative') {
        held.count--;
        if (held.count <= 0) this.inventory[this.selectedSlot] = null;
      }
      this.sound.playUiClick();
      this.pushPopup(`+${def.foodRestore} сытость`, '#34d399');
      this.syncViewmodel();
      this.emitSnapshot(true);
      return;
    }

    // 2. Aether Bow ranged shot
    if (held.id === BlockId.AetherBow) {
      this.swingAnim = 1;
      this.sound.playBlink();
      this.getCameraLookDir(this._rayDir);
      let hitAny = false;
      for (const m of this.mobs.mobs) {
        if (m.dyingTimer > 0) continue;
        const toX = m.x - this.playerPos.x;
        const toY = m.y + m.height * 0.5 - (this.playerPos.y + 1.5);
        const toZ = m.z - this.playerPos.z;
        const dist = Math.hypot(toX, toY, toZ);
        if (dist < 26) {
          const dot = (toX * this._rayDir.x + toY * this._rayDir.y + toZ * this._rayDir.z) / Math.max(0.01, dist);
          if (dot > 0.92) {
            const cls = HERO_CLASSES[this.heroClass];
            const hit = registerCombatHit(this.abilities, 11, false, cls.damageMult);
            const res = this.mobs.damageMob(m, hit.finalDamage, this._rayDir.x * 7, this._rayDir.z * 7, 4.5);
            this.vfx.burst(m.x, m.y + 1, m.z, '#38bdf8', 16, 5, 1.1);
            this.pushPopup(`Стрела -${hit.finalDamage}`, '#38bdf8');
            if (res.killed) this.onMobKilled(m.nameRu, res.dropItem);
            hitAny = true;
            break;
          }
        }
      }
      if (!hitAny) {
        this.vfx.burst(
          this.playerPos.x + this._rayDir.x * 4,
          this.playerPos.y + 1.5 + this._rayDir.y * 4,
          this.playerPos.z + this._rayDir.z * 4,
          '#38bdf8',
          8,
          3.5,
          0.8,
        );
      }
      return;
    }

    // 3. Place voxel block
    if (!def.placeable) return;
    const hit = this.raycastVoxel(HERO_CLASSES[this.heroClass].reachMeters);
    if (!hit) return;

    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    // Prevent placing block directly inside player's body
    const dx = Math.abs(px + 0.5 - this.playerPos.x);
    const dz = Math.abs(pz + 0.5 - this.playerPos.z);
    if (dx < 0.72 && dz < 0.72 && py >= Math.floor(this.playerPos.y) && py <= Math.floor(this.playerPos.y + 1.7)) {
      return;
    }

    if (this.setBlockWorld(px, py, pz, held.id, true)) {
      this.stats.blocksPlaced++;
      this.swingAnim = 1;
      this.sound.playBlockPlace();
      this.vfx.burst(px + 0.5, py + 0.5, pz + 0.5, def.colorHex, 8, 2.8, 0.75);
      if (this.mode !== 'creative') {
        held.count--;
        if (held.count <= 0) this.inventory[this.selectedSlot] = null;
      }
      this.syncViewmodel();
      this.emitSnapshot(true);
    }
  }

  private breakVoxelAt(hit: RaycastHit): void {
    const def = getBlockDef(hit.id);
    if (def.hardness < 0 && this.mode !== 'creative') return;

    // TNT explosive chain!
    if (hit.id === BlockId.TNT) {
      const edits: VoxelEdit[] = [];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (Math.hypot(dx, dy, dz) <= 2.6 && hit.y + dy > 1) {
              edits.push({ x: hit.x + dx, y: hit.y + dy, z: hit.z + dz, id: BlockId.Air });
            }
          }
        }
      }
      this.applyBatchEdits(edits, 'Взрыв TNT');
      this.vfx.spawnShockwave(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, 5.5, '#f97316');
      this.sound.playShockwave();
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.6);
      this.pushPopup('БАБАХ · TNT!', '#f97316');
      return;
    }

    this.setBlockWorld(hit.x, hit.y, hit.z, BlockId.Air, true);
    this.stats.blocksMined++;
    this.sound.playBlockBreak();
    this.vfx.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, def.colorHex, 12, 3.8, 0.85);
    if (this.mode === 'survival') {
      const drop = def.dropId ?? hit.id;
      addItemToInventory(this.inventory, drop, 1);
      this.addXp(0.06 * getWorldEventConfig(this.worldEvent).xpMult);
    }
    this.emitSnapshot(true);
  }

  private syncViewmodel(): void {
    const held = this.inventory[this.selectedSlot];
    const cubeMat = this.vmCube.material as THREE.MeshStandardMaterial;
    const headMat = this.vmHead.material as THREE.MeshStandardMaterial;

    if (!held) {
      this.vmCube.visible = true;
      this.vmToolGroup.visible = false;
      this.vmCube.scale.set(0.6, 0.6, 1.2);
      cubeMat.color.set('#e2c7a8');
      cubeMat.emissive.set('#000000');
      cubeMat.emissiveIntensity = 0;
      return;
    }

    const def = getBlockDef(held.id);
    const isSword = def.toolKind === 'sword';
    const isPickOrAxe = def.toolKind === 'pickaxe' || def.toolKind === 'axe';

    if (isSword || isPickOrAxe) {
      this.vmCube.visible = false;
      this.vmToolGroup.visible = true;
      this.vmHead.visible = isPickOrAxe;
      this.vmBlade.visible = isSword;
      this.vmGuard.visible = isSword;
      headMat.color.set(def.colorHex);
      if (def.emissiveHex) {
        headMat.emissive.set(def.emissiveHex);
        headMat.emissiveIntensity = 0.7;
      } else {
        headMat.emissive.set('#000000');
        headMat.emissiveIntensity = 0;
      }
    } else {
      this.vmCube.visible = true;
      this.vmToolGroup.visible = false;
      this.vmCube.scale.set(1, 1, 1);
      cubeMat.color.set(def.colorHex);
      if (def.emissiveHex) {
        cubeMat.emissive.set(def.emissiveHex);
        cubeMat.emissiveIntensity = 0.65;
      } else {
        cubeMat.emissive.set('#000000');
        cubeMat.emissiveIntensity = 0;
      }
    }
  }

  // =========================================================================
  // MAIN SIMULATION LOOP
  // =========================================================================

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;

    const rawDt = Math.max(0.001, Math.min(0.05, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    // FPS counter
    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    // Brief combat hitstop freeze for crunchy impact feel
    let dt = rawDt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      dt = rawDt * 0.15;
    }

    this.elapsed += dt;
    this.materials.update(this.elapsed);

    // Subtle beacon beam rotation
    this.beaconBeam.rotation.y += dt * 0.6;

    if (this.state === 'title') {
      this.updateTitleFlyover(dt);
    } else if (this.state === 'playing') {
      this.updatePlaying(dt);
    }

    this.renderer.render(this.scene, this.camera);

    // Throttled HUD snapshot emit (~10Hz on hardware GPU, ~4Hz on software GL)
    this.hudEmitAccum += rawDt;
    const emitInterval = this.isSoftwareGl ? 0.25 : 0.1;
    if (this.hudEmitAccum >= emitInterval) {
      this.hudEmitAccum = 0;
      this.emitSnapshot(false);
    }

    // Pace next frame safely on software WebGL so headless Chrome stays crisp & responsive
    if (this.isSoftwareGl) {
      this.renderer.getContext().finish();
      window.setTimeout(() => {
        if (!this.disposed) this.rafId = requestAnimationFrame(this.loop);
      }, 48);
    } else {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private updateTitleFlyover(dt: number): void {
    const orbitAngle = this.elapsed * 0.18 + 0.65;
    const spireBase = this.generator.getSurfaceHeightAt(0, -24);
    const lookX = 0.5;
    const lookY = spireBase + 10.5;
    const lookZ = -21.5;

    const camX = lookX + Math.sin(orbitAngle) * 28;
    const camY = spireBase + 16.5 + Math.sin(this.elapsed * 0.4) * 1.8;
    const camZ = lookZ + Math.cos(orbitAngle) * 28;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(lookX, lookY, lookZ);
    this.highlightBox.visible = false;

    this.sky.update(dt, this.elapsed, 0.21, this.camera.position);
    this.vfx.update(dt, this.elapsed, this.playerPos, false);
  }

  private updatePlaying(dt: number): void {
    const cls = HERO_CLASSES[this.heroClass];
    const evtCfg = getWorldEventConfig(this.worldEvent);

    // Advance day-night clock (1 full cycle = 8 real minutes)
    this.timeOfDay += dt / 480;
    if (this.timeOfDay >= 1) {
      this.timeOfDay -= 1;
      this.dayCount++;
    }

    // World event timer & autonomous director
    if (this.worldEvent !== 'none') {
      this.worldEventRemaining = Math.max(0, this.worldEventRemaining - dt);
      if (evtCfg.healPerSec > 0 && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + evtCfg.healPerSec * dt);
      }
      if (this.worldEventRemaining <= 0) {
        this.triggerWorldEvent('none');
      }
    } else {
      this.nextAutoEventTimer -= dt;
      if (this.nextAutoEventTimer <= 0) {
        this.nextAutoEventTimer = 110;
        const pick = TRIGGERABLE_EVENTS[Math.floor(Math.random() * TRIGGERABLE_EVENTS.length)];
        this.triggerWorldEvent(pick);
      }
    }

    // Step RPG abilities
    stepAbilityState(this.abilities, dt, cls.energyRegenMult * evtCfg.energyRegenMult);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.hurtCooldown = Math.max(0, this.hurtCooldown - dt);

    // Player physics & movement
    this.updatePlayerPhysics(dt, cls.speedMult);

    // Stream chunks dynamically around player
    this.streamChunksAroundPlayer();

    // Target block raycast & progressive mining
    const hit = this.raycastVoxel(cls.reachMeters);
    if (hit && !this.modalOpen) {
      this.highlightBox.visible = true;
      this.highlightBox.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      const key = `${hit.x},${hit.y},${hit.z}`;

      if (this.mouseLeftDown) {
        if (key !== this.mineTargetKey) {
          this.mineTargetKey = key;
          this.mineProgress = 0;
        }
        const held = this.inventory[this.selectedSlot];
        const breakTime =
          this.mode === 'creative'
            ? 0.04
            : computeBreakTime(hit.id, held?.id ?? null) / (cls.miningMult * evtCfg.miningSpeedMult);
        if (Number.isFinite(breakTime)) {
          this.mineProgress += dt / Math.max(0.04, breakTime);
          this.swingAnim = Math.max(this.swingAnim, 0.5);
          if (this.mineProgress >= 1) {
            this.breakVoxelAt(hit);
            this.mineProgress = 0;
            this.mineTargetKey = '';
          }
        }
      } else {
        this.mineProgress = 0;
      }

      this.currentTarget = {
        id: hit.id,
        nameRu: getBlockDef(hit.id).nameRu,
        progress: Math.min(1, this.mineProgress),
        x: hit.x,
        y: hit.y,
        z: hit.z,
      };
    } else {
      this.highlightBox.visible = false;
      this.currentTarget = null;
      this.mineProgress = 0;
    }

    // Camera positioning (FPV or TPV + trauma shake + FOV sprint/dash kick)
    this.updateCameraRig(dt);

    // Update Sky, VFX, Mobs & Remote Players
    this.sky.update(dt, this.elapsed, this.timeOfDay, this.playerPos);
    this.vfx.update(dt, this.elapsed, this.playerPos, this.abilities.overdriveRemaining > 0);

    const bloodMoonMult = this.worldEvent === 'blood_moon' ? 1.35 : 1.0;
    this.mobs.update(
      dt,
      this.playerPos,
      this.mode === 'creative',
      bloodMoonMult,
      (mx, mz) => this.getSurfaceHeightWorld(mx, mz) + 1.0,
      (damage, sourceName, pushX, pushZ) => this.damagePlayer(damage, sourceName, pushX, pushZ),
    );

    // Periodic ambient mob maintenance (cap at 10 active mobs for smooth performance)
    this.mobSpawnAccum += dt;
    if (this.mobSpawnAccum >= 18 && this.mobs.mobs.length < 8) {
      this.mobSpawnAccum = 0;
      const angle = Math.random() * Math.PI * 2;
      const dist = 18 + Math.random() * 14;
      const sx = this.playerPos.x + Math.cos(angle) * dist;
      const sz = this.playerPos.z + Math.sin(angle) * dist;
      const gy = this.getSurfaceHeightWorld(sx, sz);
      if (gy > SEA_LEVEL) {
        const isNight = this.timeOfDay > 0.52 || this.worldEvent === 'blood_moon';
        const pool: MobKind[] = isNight ? ['slime', 'archer', 'golem'] : ['sheep', 'slime', 'archer'];
        const pick = pool[Math.floor(Math.random() * pool.length)];
        this.mobs.spawn(pick, sx, gy + 1.0, sz);
      }
    }

    // Interpolate remote multiplayer avatars & broadcast local pose at 12Hz
    for (const rem of this.remotePlayers.values()) {
      rem.group.position.x = THREE.MathUtils.damp(rem.group.position.x, rem.targetX, 10, dt);
      rem.group.position.y = THREE.MathUtils.damp(rem.group.position.y, rem.targetY, 10, dt);
      rem.group.position.z = THREE.MathUtils.damp(rem.group.position.z, rem.targetZ, 10, dt);
      rem.group.rotation.y = rem.targetYaw;
    }
    this.mpMoveTimer += dt;
    if (this.mpState.connected && this.mpMoveTimer >= 0.085) {
      this.mpMoveTimer = 0;
      this.sendPacket({
        type: 'move',
        x: Number(this.playerPos.x.toFixed(2)),
        y: Number(this.playerPos.y.toFixed(2)),
        z: Number(this.playerPos.z.toFixed(2)),
        yaw: Number(this.yaw.toFixed(2)),
      });
    }

    // Expire combat popups after 1.6s
    const now = performance.now();
    if (this.popups.length > 0) {
      this.popups = this.popups.filter((p) => now - p.createdAt < 1650);
    }
  }

  private updatePlayerPhysics(dt: number, classSpeedMult: number): void {
    const moveF = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveR = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    if (moveF <= 0) this.sprinting = false;
    if (this.keys.has('ShiftLeft') && moveF > 0 && !this.flying) this.sprinting = true;

    this.getHorizontalForward(this._forward);
    this._right.set(-this._forward.z, 0, this._forward.x);

    let wishX = this._forward.x * moveF + this._right.x * moveR;
    let wishZ = this._forward.z * moveF + this._right.z * moveR;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.01) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const overdriveSpeed = this.abilities.overdriveRemaining > 0 ? 1.24 : 1.0;
    const baseSpeed = (this.flying ? 11.5 : this.sprinting ? 8.2 : 5.6) * classSpeedMult * overdriveSpeed;
    const accel = this.onGround || this.flying ? 14 : 4.5;

    this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, wishX * baseSpeed, accel, dt);
    this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, wishZ * baseSpeed, accel, dt);

    const feetBlock = this.getBlockWorld(
      Math.floor(this.playerPos.x),
      Math.floor(this.playerPos.y + 0.2),
      Math.floor(this.playerPos.z),
    );
    const inWater = isLiquidBlock(feetBlock);

    this.coyoteTimer = this.onGround ? 0.11 : Math.max(0, this.coyoteTimer - dt);
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    if (this.flying) {
      const up = (this.keys.has('Space') ? 1 : 0) - (this.keys.has('ShiftLeft') || this.keys.has('KeyQ') ? 1 : 0);
      this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, up * 9.5, 10, dt);
    } else if (inWater) {
      this.playerVel.y = Math.max(-3.5, this.playerVel.y - 7.5 * dt);
      if (this.keys.has('Space')) this.playerVel.y = 4.6;
    } else {
      this.playerVel.y = Math.max(-32, this.playerVel.y - 24 * dt);
      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
        this.playerVel.y = 8.9;
        this.onGround = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.sound.playJump();
      }
    }

    // Separate-axis AABB voxel collision
    const prevX = this.playerPos.x;
    const prevZ = this.playerPos.z;
    this.moveWithCollision(this.playerVel.x * dt, 0, 0);
    this.moveWithCollision(0, 0, this.playerVel.z * dt);
    const hitGround = this.moveWithCollision(0, this.playerVel.y * dt, 0);
    this.onGround = hitGround && this.playerVel.y <= 0;
    if (hitGround) this.playerVel.y = 0;

    // Void safety catch
    if (this.playerPos.y < 1.5) {
      if (this.archetype === 'sky_citadels') {
        this.placePlayerAtSpawn();
        this.pushPopup('Возвращение на Небесный остров', '#a855f7');
      } else {
        this.playerPos.y = 2.5;
        this.playerVel.y = 0;
      }
    }

    const horizStep = Math.hypot(this.playerPos.x - prevX, this.playerPos.z - prevZ);
    this.stats.distanceMeters += horizStep;
    if (this.onGround && horizStep > 0.005) {
      this.stepDistAccum += horizStep;
      if (this.stepDistAccum >= 2.2) {
        this.stepDistAccum = 0;
        this.sound.playStep();
      }
    }
  }

  private collidesAt(x: number, y: number, z: number): boolean {
    const r = 0.28;
    const h = 1.72;
    const minX = Math.floor(x - r);
    const maxX = Math.floor(x + r);
    const minY = Math.floor(y);
    const maxY = Math.floor(y + h);
    const minZ = Math.floor(z - r);
    const maxZ = Math.floor(z + r);
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        for (let bx = minX; bx <= maxX; bx++) {
          if (isSolidBlock(this.getBlockWorld(bx, by, bz))) return true;
        }
      }
    }
    return false;
  }

  private moveWithCollision(dx: number, dy: number, dz: number): boolean {
    const nx = this.playerPos.x + dx;
    const ny = this.playerPos.y + dy;
    const nz = this.playerPos.z + dz;
    if (!this.collidesAt(nx, ny, nz)) {
      this.playerPos.set(nx, ny, nz);
      return false;
    }
    if (dx !== 0) this.playerVel.x = 0;
    if (dz !== 0) this.playerVel.z = 0;
    return dy !== 0;
  }

  private updateCameraRig(dt: number): void {
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.2);
    this.fovPulse = THREE.MathUtils.damp(this.fovPulse, 0, 7, dt);
    const targetFov = 74 + (this.sprinting ? 6 : 0) + (this.abilities.overdriveRemaining > 0 ? 5 : 0) + this.fovPulse;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10, dt);
      this.camera.updateProjectionMatrix();
    }

    const shake = this.cameraTrauma * this.cameraTrauma * 0.14;
    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;

    const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const bob = this.onGround && speed > 0.5 ? Math.sin(this.elapsed * 10.5) * 0.045 : 0;

    if (this.cameraMode === 'fpv') {
      this.camera.position.set(this.playerPos.x + sx, this.playerPos.y + 1.62 + bob + sy, this.playerPos.z);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.yaw;
      this.camera.rotation.x = this.pitch;
      this.camera.rotation.z = 0;

      // Animate held-item viewmodel swing & breathing bob
      this.swingAnim = Math.max(0, this.swingAnim - dt * 4.8);
      const swingArc = Math.sin(this.swingAnim * Math.PI);
      this.viewmodelGroup.position.set(0.46 - swingArc * 0.12, -0.34 + bob * 0.45 - swingArc * 0.08, -0.62 - swingArc * 0.15);
      this.viewmodelGroup.rotation.set(-swingArc * 0.95, 0.35 + swingArc * 0.3, swingArc * 0.25);
    } else {
      // Third-person chase camera behind player avatar
      this.playerAvatar.position.copy(this.playerPos);
      this.playerAvatar.rotation.y = this.yaw + Math.PI;
      this.getCameraLookDir(this._rayDir);
      const camDist = 5.2;
      this.camera.position.set(
        this.playerPos.x - this._rayDir.x * camDist + sx,
        this.playerPos.y + 2.4 - this._rayDir.y * camDist * 0.5 + sy,
        this.playerPos.z - this._rayDir.z * camDist,
      );
      this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.4, this.playerPos.z);
    }
  }

  private damagePlayer(amount: number, sourceName: string, pushX: number, pushZ: number): void {
    if (this.mode === 'creative' || this.hurtCooldown > 0 || this.state !== 'playing') return;
    const held = this.inventory[this.selectedSlot];
    const shieldMult = held?.id === BlockId.NeonShield ? 0.5 : 1.0;
    const finalDmg = Math.max(1, Math.round(amount * shieldMult));
    this.hp = Math.max(0, this.hp - finalDmg);
    this.hurtCooldown = 0.65;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);
    this.playerVel.x += pushX;
    this.playerVel.z += pushZ;
    this.playerVel.y = Math.max(this.playerVel.y, 4.0);
    this.sound.playHurt();
    this.pushPopup(`-${finalDmg} HP (${sourceName})`, '#f43f5e');

    if (this.hp <= 0) {
      this.deathReason = `Повержен: ${sourceName}`;
      this.setState('gameover');
    } else {
      this.emitSnapshot(true);
    }
  }

  // =========================================================================
  // DOM & INPUT LISTENERS
  // =========================================================================

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.onCanvasMouseDown);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  private readonly onResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitSnapshot(true);
  };

  private readonly onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.state !== 'playing' || this.modalOpen) return;

    if (!this.pointerLocked && document.pointerLockElement !== this.renderer.domElement) {
      try {
        void this.renderer.domElement.requestPointerLock?.();
      } catch {
        // Fallback to drag look
      }
      this.dragLooking = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }

    if (e.button === 0) {
      this.mouseLeftDown = true;
      if (!this.tryMeleeAttack()) {
        this.swingAnim = 0.7;
      }
    } else if (e.button === 2) {
      this.handlePrimaryRightClick();
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseLeftDown = false;
    this.dragLooking = false;
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.state !== 'playing' || this.modalOpen) return;
    const sens = 0.0022;
    if (this.pointerLocked) {
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens, -1.48, 1.48);
    } else if (this.dragLooking) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.yaw -= dx * sens * 1.4;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens * 1.4, -1.48, 1.48);
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.state !== 'playing' || this.modalOpen) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    this.selectedSlot = (this.selectedSlot + dir + HOTBAR_SIZE) % HOTBAR_SIZE;
    this.syncViewmodel();
    this.emitSnapshot(true);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.state !== 'playing' || this.modalOpen) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    if (!e.repeat) {
      if (e.code === 'Space') {
        const now = performance.now();
        if (this.mode === 'creative' && now - this.lastSpaceTap < 280) {
          this.flying = !this.flying;
          this.pushPopup(this.flying ? 'Полёт включён' : 'Полёт выключен', '#38bdf8');
          this.emitSnapshot(true);
        }
        this.lastSpaceTap = now;
        this.jumpBufferTimer = 0.12;
      } else if (e.code === 'KeyW') {
        const now = performance.now();
        if (now - this.lastWTap < 260) this.sprinting = true;
        this.lastWTap = now;
      } else if (e.code.startsWith('Digit')) {
        const digit = Number(e.code.replace('Digit', ''));
        if (digit >= 1 && digit <= 9) this.selectHotbarSlot(digit - 1);
      } else if (e.code === 'KeyV') {
        this.castDash();
      } else if (e.code === 'KeyC') {
        this.castBlink();
      } else if (e.code === 'KeyX') {
        this.castShockwave();
      } else if (e.code === 'KeyR') {
        this.castOverdrive();
      } else if (e.code === 'KeyF') {
        if (this.mode === 'creative') {
          this.flying = !this.flying;
          this.emitSnapshot(true);
        }
      } else if (e.code === 'F5') {
        e.preventDefault();
        this.toggleCameraMode();
      } else if (e.code === 'KeyN') {
        this.toggleMute();
      }
    }

    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  // =========================================================================
  // SNAPSHOT & CLEANUP
  // =========================================================================

  private pushChat(sender: string, text: string, system = false, accentHex?: string): void {
    this.chat = [...this.chat.slice(-45), { id: this.chatSeq++, sender, text, system, accentHex }];
  }

  private pushPopup(text: string, color: string): void {
    this.popups = [...this.popups.slice(-4), { id: this.popupSeq++, text, color, createdAt: performance.now() }];
  }

  private emitSnapshot(immediate: boolean): void {
    if (this.disposed) return;
    if (immediate) this.hudEmitAccum = 0;

    const biome = this.generator.getBiomeAt(Math.floor(this.playerPos.x), Math.floor(this.playerPos.z));
    const bossActor = this.mobs.getActiveBoss();
    const yawDeg = (((-this.yaw * 180) / Math.PI) % 360 + 360) % 360;

    this.onSnapshot({
      state: this.state,
      mode: this.mode,
      seed: this.seed,
      archetype: this.archetype,
      archetypeLabelRu: WORLD_ARCHETYPES[this.archetype].labelRu,
      heroClass: this.heroClass,
      biomeRu: BIOME_LABELS_RU[biome],
      dayCount: this.dayCount,
      timeClock: formatClock(this.timeOfDay),
      weather: this.weather,
      x: Math.floor(this.playerPos.x),
      y: Math.floor(this.playerPos.y),
      z: Math.floor(this.playerPos.z),
      yawDeg,
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      food: Math.round(this.food),
      maxFood: this.maxFood,
      xpLevel: this.xpLevel,
      xpProgress: this.xpProgress,
      flying: this.flying,
      sprinting: this.sprinting,
      cameraMode: this.cameraMode,
      pointerLocked: this.pointerLocked,
      muted: this.sound.isMuted(),
      fps: this.fps,
      loadedChunks: this.chunks.size,
      mobCount: this.mobs.mobs.length,
      isSoftwareGl: this.isSoftwareGl,
      selectedSlot: this.selectedSlot,
      inventory: this.inventory.map((s) => (s ? { ...s } : null)),
      abilities: { ...this.abilities },
      worldEvent: this.worldEvent,
      worldEventRemaining: Math.ceil(this.worldEventRemaining),
      targetBlock: this.currentTarget ? { ...this.currentTarget } : null,
      boss: bossActor ? { nameRu: bossActor.nameRu, hp: Math.ceil(bossActor.hp), maxHp: bossActor.maxHp } : null,
      mastery: evaluateMastery(this.stats),
      stats: { ...this.stats },
      chat: this.chat,
      popups: this.popups,
      multiplayer: { ...this.mpState },
      undoCount: this.undoStack.length,
      deathReason: this.deathReason,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('mousedown', this.onCanvasMouseDown);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('webglcontextlost', this.onContextLost);

    this.disconnectRoom();
    this.worker?.terminate();
    this.worker = null;
    this.clearAllChunks();
    this.mobs.dispose();
    this.vfx.dispose();
    this.sky.dispose();
    this.materials.dispose();
    this.atlas.dispose();
    this.sound.dispose();
    this.pmremEnv.dispose();
    this.highlightBox.geometry.dispose();
    (this.highlightBox.material as THREE.Material).dispose();
    this.beaconBeam.geometry.dispose();
    (this.beaconBeam.material as THREE.Material).dispose();
    this.renderer.dispose();
  }
}
