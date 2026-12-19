import * as THREE from 'three/webgpu';
import { BlockId, isBlockSolid } from '../game/blocks';
import { canBreedMobWithItem } from '../game/farming';
import {
  WITHER_MAX_HP,
  WITHER_REGEN_PER_SEC,
  computeWitherIncomingDamage,
  evaluateWitherPhase,
  getWitherVolleySpec,
  type WitherDamageSource,
} from '../game/witherBoss';
import { createWitherArmorShieldMesh } from './systems/witherBossSystem';
import { canHostileSpawnAtLight, sampleWorldBlockLight } from '../game/lighting';
import { createMobAnimState, MobAnimState, stepMobAnimation } from '../game/mobAnimation';
import {
  accumulateMobSeparation,
  computeEyeContactPitch,
  computePanicFleeYaw,
  computeRangedStrafeVelocityInto,
  isStepSafeForMob,
  type MobVec2,
} from '../game/mobAi';
import { VoxelWorld } from '../game/world';
import { findEndermanTeleportTarget, isPlayerLookingAtEnderman } from '../game/endDimension';
import { createPixelSkinNormalTexture, createPixelSkinTexture, PixelSkinStyle } from './textures';
import { MOB_GLB_MODEL_MAP, type MinecraftGlbModelId } from '../game/ultraAssets';
import type { ArticulatedMobGlbRig } from './systems/ultraModels';
import {
  isRustLiveWorldReady,
  RUST_MOB_FLAG_CAN_AGGRO,
  RUST_MOB_FLAG_CHICKEN,
  RUST_MOB_FLAG_DOLPHIN,
  RUST_MOB_FLAG_GUARDIAN,
  RUST_MOB_FLAG_HOVERING,
  RUST_MOB_FLAG_SPIDER,
  RUST_MOB_FLAG_WITHER,
  type RustLiveMobInput,
  stepMobsBatchInRust,
} from '../services/rustLiveLogic';

// Zero-GC scratch vectors for per-frame mob AI steering
const _mobStrafeVel: MobVec2 = { x: 0, z: 0 };
const _mobSepVel: MobVec2 = { x: 0, z: 0 };

export interface MobVoxelProvider {
  isEnabled(): boolean;
  buildArticulatedMobGlb(modelId: MinecraftGlbModelId): ArticulatedMobGlbRig | null;
}

export type MobKind =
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
  | 'blaze'
  | 'wither_boss'
  | 'enderman'
  | 'warden'
  | 'dolphin'
  | 'guardian'
  | 'piglin'
  | 'pillager'
  | 'evoker'
  | 'ravager';

export interface MobEntity {
  id: number;
  kind: MobKind;
  hostile: boolean;
  tamed: boolean;
  isBaby: boolean;
  breedCooldown: number;
  burning: boolean;
  burnDamageAccum: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  walkPhase: number;
  anim: MobAnimState;
  wanderTimer: number;
  wanderYaw: number;
  moving: boolean;
  panicTimer: number;
  panicTurnTimer: number;
  panicYaw: number;
  strafeSign: number;
  strafeFlipTimer: number;
  hitFlashTimer: number;
  attackCooldown: number;
  telegraphTimer: number;
  dyingTimer: number;
  dead: boolean;
  mesh: THREE.Group;
  bodyRoot: THREE.Group;
  headPivot: THREE.Group;
  torsoMesh: THREE.Mesh;
  collarMesh?: THREE.Mesh;
  saddleMesh?: THREE.Group;
  riderControlled?: boolean;
  angry?: boolean;
  teleportCooldown?: number;
  legs: THREE.Object3D[];
  arms: THREE.Object3D[];
  bodyMeshes: THREE.Mesh[];
  baseMaterials: THREE.Material[];
  tintState: number;
  shadowDisc: THREE.Mesh;
  glbRig?: ArticulatedMobGlbRig | null;
  armorShieldMesh?: THREE.Mesh;
  witherPhase?: 1 | 2;
}

export interface MobArrowShot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  isFireball?: boolean;
  isWitherSkull?: boolean;
}

export interface ActiveBossHud {
  name: string;
  hp: number;
  maxHp: number;
  phase?: 1 | 2;
  armored?: boolean;
}

export interface MobUpdateResult {
  playerDamage: number;
  explosionAt?: { x: number; y: number; z: number };
  creeperHiss?: boolean;
  endermanScreamed?: boolean;
  endermanTeleports: Array<{ fromX: number; fromY: number; fromZ: number; toX: number; toY: number; toZ: number }>;
  firedArrows: MobArrowShot[];
  slainByEnvironment: Array<{ kind: MobKind; x: number; y: number; z: number }>;
  activeBoss: ActiveBossHud | null;
  wardenSonicBoom?: { x: number; y: number; z: number; damage: number };
  nearWarden: boolean;
  nearDolphin: boolean;
  guardianLaser?: boolean;
}

let nextMobId = 1;
let sharedShadowGeo: THREE.CircleGeometry | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;

// --- Shared Mob Resource Caches (zero duplicate GPU buffers, canvases, or shader programs across mobs!) ---
const BOX_GEO_CACHE = new Map<string, THREE.BoxGeometry>();
const SKIN_TEX_CACHE = new Map<string, THREE.CanvasTexture>();
const PART_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();
const EMISSIVE_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();

// Shared tint overlay materials (material-swap avoids mutating shared materials or cloning per mob!)
let sharedHitFlashMat: THREE.MeshStandardMaterial | null = null;
let sharedBurnFlashMat: THREE.MeshStandardMaterial | null = null;
let sharedTelegraphMat: THREE.MeshStandardMaterial | null = null;

const TINT_NONE = 0;
const TINT_HIT = 1;
const TINT_BURN = 2;
const TINT_TELEGRAPH = 3;

const OVERWORLD_HOSTILE_POOL: readonly MobKind[] = ['zombie', 'skeleton', 'creeper', 'spider', 'enderman'];

function getSharedBoxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${Math.round(w * 1000)}_${Math.round(h * 1000)}_${Math.round(d * 1000)}`;
  let geo = BOX_GEO_CACHE.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    BOX_GEO_CACHE.set(key, geo);
  }
  return geo;
}

function getSharedEmissiveMat(
  color: number,
  emissive: number,
  emissiveIntensity: number,
  roughness = 0.2,
): THREE.MeshStandardMaterial {
  const key = `${color}_${emissive}_${Math.round(emissiveIntensity * 100)}_${Math.round(roughness * 100)}`;
  let mat = EMISSIVE_MAT_CACHE.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity, roughness });
    EMISSIVE_MAT_CACHE.set(key, mat);
  }
  return mat;
}

function getTintOverlayMat(state: number): THREE.MeshStandardMaterial {
  if (state === TINT_HIT) {
    if (!sharedHitFlashMat) {
      sharedHitFlashMat = new THREE.MeshStandardMaterial({
        color: 0xff6b6b,
        emissive: 0xff3333,
        emissiveIntensity: 0.7,
        roughness: 0.75,
      });
    }
    return sharedHitFlashMat;
  }
  if (state === TINT_BURN) {
    if (!sharedBurnFlashMat) {
      sharedBurnFlashMat = new THREE.MeshStandardMaterial({
        color: 0xff9b42,
        emissive: 0xff6b14,
        emissiveIntensity: 0.75,
        roughness: 0.7,
      });
    }
    return sharedBurnFlashMat;
  }
  if (!sharedTelegraphMat) {
    sharedTelegraphMat = new THREE.MeshStandardMaterial({
      color: 0xf4f4f4,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
      roughness: 0.65,
    });
  }
  return sharedTelegraphMat;
}

function getContactShadowResources(): { geo: THREE.CircleGeometry; mat: THREE.MeshBasicMaterial } {
  if (!sharedShadowGeo || !sharedShadowMat) {
    sharedShadowGeo = new THREE.CircleGeometry(0.55, 16);
    sharedShadowGeo.rotateX(-Math.PI / 2);

    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.46)');
    grad.addColorStop(0.65, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    const tex = new THREE.CanvasTexture(canvas);
    sharedShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
  }
  return { geo: sharedShadowGeo, mat: sharedShadowMat };
}

function createPart(
  w: number,
  h: number,
  d: number,
  color: number,
  roughness = 0.85,
  skinStyle?: PixelSkinStyle,
  seed = 1,
): THREE.Mesh {
  const matKey = `${color}_${Math.round(roughness * 100)}_${skinStyle ?? 'flat'}_${skinStyle ? seed : 0}`;
  let mat = PART_MAT_CACHE.get(matKey);
  if (!mat) {
    if (skinStyle) {
      const texKey = `${color}_${skinStyle}_${seed}`;
      let tex = SKIN_TEX_CACHE.get(texKey);
      if (!tex) {
        tex = createPixelSkinTexture(color, skinStyle, seed);
        SKIN_TEX_CACHE.set(texKey, tex);
      }
      const normalTex = createPixelSkinNormalTexture(skinStyle, seed);
      mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: tex,
        normalMap: normalTex,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness,
        metalness: 0.04,
      });
    } else {
      mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });
    }
    PART_MAT_CACHE.set(matKey, mat);
  }
  return new THREE.Mesh(getSharedBoxGeo(w, h, d), mat);
}

/**
 * Builds composite blocky Minecraft mobs pivoted at bottom-center (y = 0)
 * so they sit flush on voxel ground with articulated limbs and clear silhouettes.
 */
function buildMobMesh(kind: MobKind, variantIdx = 0): {
  group: THREE.Group;
  bodyRoot: THREE.Group;
  headPivot: THREE.Group;
  torsoMesh: THREE.Mesh;
  collarMesh?: THREE.Mesh;
  saddleMesh?: THREE.Group;
  legs: THREE.Object3D[];
  arms: THREE.Object3D[];
  bodyMeshes: THREE.Mesh[];
  shadowDisc: THREE.Mesh;
} {
  const group = new THREE.Group();
  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);
  const headPivot = new THREE.Group();
  bodyRoot.add(headPivot);

  const legs: THREE.Object3D[] = [];
  const arms: THREE.Object3D[] = [];
  const bodyMeshes: THREE.Mesh[] = [];
  let torsoMesh!: THREE.Mesh;
  let collarMesh: THREE.Mesh | undefined;
  let saddleMesh: THREE.Group | undefined;

  const register = (m: THREE.Mesh, parent: THREE.Object3D = bodyRoot) => {
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    bodyMeshes.push(m);
    return m;
  };

  if (kind === 'pig' || kind === 'sheep' || kind === 'cow') {
    const bodyColor = kind === 'pig' ? 0xf09da8 : kind === 'sheep' ? 0xf2f0eb : 0x563d2d;
    const headColor = kind === 'pig' ? 0xf4a8b2 : kind === 'sheep' ? 0xd9c2ad : 0x483123;
    const legColor = kind === 'pig' ? 0xe48e99 : kind === 'sheep' ? 0xcab39d : 0x3b281c;
    const bodyY = kind === 'pig' ? 0.56 : 0.72;
    const legH = kind === 'pig' ? 0.36 : 0.5;
    const bodyH = kind === 'pig' ? 0.44 : 0.52;
    const bodyW = kind === 'sheep' ? 0.68 : 0.56;
    const bodyL = 0.96;

    const bodyStyle: PixelSkinStyle = kind === 'sheep' ? 'wool' : kind === 'cow' ? 'hide' : 'mottled';
    const headStyle: PixelSkinStyle = kind === 'cow' ? 'hide' : 'mottled';

    const body = register(createPart(bodyW, bodyH, bodyL, bodyColor, kind === 'sheep' ? 0.95 : 0.82, bodyStyle, 11));
    body.position.set(0, bodyY, 0);
    torsoMesh = body;

    if (kind === 'cow') {
      const patch1 = register(createPart(bodyW + 0.02, 0.24, 0.32, 0xeae6df, 0.86, 'hide', 12), body);
      patch1.position.set(0, 0.05, 0.14);
      const patch2 = register(createPart(bodyW + 0.02, 0.18, 0.26, 0xeae6df, 0.86, 'hide', 13), body);
      patch2.position.set(0, -0.04, -0.24);
    }

    headPivot.position.set(0, bodyY + 0.16, 0.44);
    const head = register(createPart(0.46, 0.44, 0.46, headColor, 0.8, headStyle, 14), headPivot);
    head.position.set(0, 0, 0.14);

    if (kind === 'pig') {
      const snout = register(createPart(0.24, 0.16, 0.12, 0xf7b9c2, 0.68, 'mottled', 15), headPivot);
      snout.position.set(0, -0.08, 0.4);
    } else if (kind === 'cow') {
      const hornL = register(createPart(0.08, 0.18, 0.08, 0xd8cfc0, 0.52, 'bone', 16), headPivot);
      hornL.position.set(-0.24, 0.26, 0.12);
      const hornR = register(createPart(0.08, 0.18, 0.08, 0xd8cfc0, 0.52, 'bone', 16), headPivot);
      hornR.position.set(0.24, 0.26, 0.12);
    } else {
      const woolCap = register(createPart(0.5, 0.14, 0.5, 0xf5f4f0, 0.95, 'wool', 17), headPivot);
      woolCap.position.set(0, 0.24, 0.12);
    }

    const eyeL = register(createPart(0.08, 0.08, 0.05, 0x1a1a1a, 0.2), headPivot);
    eyeL.position.set(-0.14, 0.06, 0.37);
    const eyeR = register(createPart(0.08, 0.08, 0.05, 0x1a1a1a, 0.2), headPivot);
    eyeR.position.set(0.14, 0.06, 0.37);

    const legOffsets = [
      [-0.18, legH, 0.32],
      [0.18, legH, 0.32],
      [-0.18, legH, -0.32],
      [0.18, legH, -0.32],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const legMesh = register(createPart(0.18, legH, 0.18, legColor, 0.86, headStyle, 18), pivot);
      legMesh.position.y = -legH / 2;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
  } else if (kind === 'chicken') {
    const body = register(createPart(0.42, 0.38, 0.52, 0xf5f4ef, 0.86, 'wool', 41));
    body.position.set(0, 0.42, 0);
    torsoMesh = body;

    headPivot.position.set(0, 0.62, 0.24);
    const head = register(createPart(0.26, 0.32, 0.26, 0xfafaf7, 0.82, 'wool', 42), headPivot);
    head.position.set(0, 0.12, 0.04);

    const beak = register(createPart(0.18, 0.09, 0.14, 0xe8a825, 0.6), headPivot);
    beak.position.set(0, 0.1, 0.2);
    const wattle = register(createPart(0.1, 0.1, 0.08, 0xd62828, 0.55), headPivot);
    wattle.position.set(0, 0.01, 0.18);

    const eyeL = register(createPart(0.05, 0.05, 0.04, 0x181818, 0.2), headPivot);
    eyeL.position.set(-0.12, 0.16, 0.14);
    const eyeR = register(createPart(0.05, 0.05, 0.04, 0x181818, 0.2), headPivot);
    eyeR.position.set(0.12, 0.16, 0.14);

    // Flapping wings stored in arms[]
    for (const sx of [-0.25, 0.25]) {
      const wingPivot = new THREE.Group();
      wingPivot.position.set(sx, 0.52, 0);
      const wing = register(createPart(0.08, 0.24, 0.38, 0xe6e4dc, 0.88, 'wool', 43), wingPivot);
      wing.position.y = -0.1;
      bodyRoot.add(wingPivot);
      arms.push(wingPivot);
    }

    // 2 slender yellow legs
    for (const sx of [-0.11, 0.11]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.24, 0);
      const legMesh = register(createPart(0.07, 0.24, 0.07, 0xe0a626, 0.72), pivot);
      legMesh.position.y = -0.12;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
  } else if (kind === 'wolf') {
    const body = register(createPart(0.42, 0.38, 0.84, 0xc9c7c0, 0.88, 'wool', 51));
    body.position.set(0, 0.52, 0);
    torsoMesh = body;

    // Red tame collar (hidden until tamed with Bone!)
    const collar = register(createPart(0.46, 0.12, 0.16, 0xd92b2b, 0.55));
    collar.position.set(0, 0.56, 0.34);
    collar.visible = false;
    collarMesh = collar;

    const tail = register(createPart(0.14, 0.14, 0.42, 0xb8b5ad, 0.88, 'wool', 52), body);
    tail.position.set(0, 0.06, -0.52);
    tail.rotation.x = 0.45;

    headPivot.position.set(0, 0.62, 0.4);
    const head = register(createPart(0.38, 0.36, 0.38, 0xd4d2cb, 0.84, 'wool', 53), headPivot);
    head.position.set(0, 0.02, 0.12);
    const snout = register(createPart(0.2, 0.16, 0.22, 0xbdbab2, 0.78), headPivot);
    snout.position.set(0, -0.06, 0.36);
    const nose = register(createPart(0.08, 0.06, 0.05, 0x1a1a1a, 0.25), headPivot);
    nose.position.set(0, -0.02, 0.47);
    const earL = register(createPart(0.1, 0.16, 0.08, 0xb5b2aa, 0.85), headPivot);
    earL.position.set(-0.13, 0.24, 0.08);
    const earR = register(createPart(0.1, 0.16, 0.08, 0xb5b2aa, 0.85), headPivot);
    earR.position.set(0.13, 0.24, 0.08);
    const eyeL = register(createPart(0.07, 0.07, 0.04, 0x1f1f1f, 0.2), headPivot);
    eyeL.position.set(-0.11, 0.07, 0.32);
    const eyeR = register(createPart(0.07, 0.07, 0.04, 0x1f1f1f, 0.2), headPivot);
    eyeR.position.set(0.11, 0.07, 0.32);

    const legOffsets = [
      [-0.14, 0.36, 0.26],
      [0.14, 0.36, 0.26],
      [-0.14, 0.36, -0.28],
      [0.14, 0.36, -0.28],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const legMesh = register(createPart(0.12, 0.36, 0.12, 0xb8b5ad, 0.88, 'wool', 54), pivot);
      legMesh.position.y = -0.18;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
  } else if (kind === 'spider') {
    // Low wide dark arachnid with glowing red eyes + 8 articulated legs
    const abdomen = register(createPart(0.68, 0.42, 0.72, 0x262126, 0.88, 'hide', 61));
    abdomen.position.set(0, 0.42, -0.28);
    torsoMesh = abdomen;

    const thorax = register(createPart(0.46, 0.32, 0.36, 0x2f2930, 0.86, 'hide', 62));
    thorax.position.set(0, 0.38, 0.2);

    headPivot.position.set(0, 0.38, 0.42);
    const head = register(createPart(0.48, 0.38, 0.42, 0x2b252c, 0.84, 'hide', 63), headPivot);
    head.position.set(0, 0, 0.14);

    // Glowing crimson eyes (shared geometry & material)
    const spiderEyeMat = getSharedEmissiveMat(0xff2222, 0xcc1111, 0.9, 0.2);
    const spiderEyeGeo = getSharedBoxGeo(0.06, 0.06, 0.04);
    for (const [ex, ey] of [[-0.14, 0.06], [0.14, 0.06], [-0.06, 0.02], [0.06, 0.02]]) {
      const eye = new THREE.Mesh(spiderEyeGeo, spiderEyeMat);
      eye.position.set(ex, ey, 0.36);
      headPivot.add(eye);
      bodyMeshes.push(eye);
    }

    // 8 splayed spider legs (4 left, 4 right)
    const zPos = [0.22, 0.06, -0.1, -0.26];
    for (let i = 0; i < 4; i++) {
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.26, 0.36, zPos[i]);
        pivot.rotation.z = side * -0.58;
        const legMesh = register(createPart(0.68, 0.09, 0.09, 0x211d22, 0.9), pivot);
        legMesh.position.x = side * 0.34;
        bodyRoot.add(pivot);
        legs.push(pivot);
      }
    }
  } else if (kind === 'creeper') {
    const body = register(createPart(0.52, 0.84, 0.34, 0x45a33b, 0.88, 'mottled', 21));
    body.position.set(0, 0.82, 0);
    torsoMesh = body;

    headPivot.position.set(0, 1.24, 0);
    const head = register(createPart(0.54, 0.54, 0.54, 0x52b846, 0.84, 'mottled', 22), headPivot);
    head.position.set(0, 0.27, 0);

    const eyeL = register(createPart(0.12, 0.12, 0.04, 0x111111, 0.25), headPivot);
    eyeL.position.set(-0.13, 0.34, 0.27);
    const eyeR = register(createPart(0.12, 0.12, 0.04, 0x111111, 0.25), headPivot);
    eyeR.position.set(0.13, 0.34, 0.27);
    const mouth = register(createPart(0.22, 0.16, 0.04, 0x111111, 0.25), headPivot);
    mouth.position.set(0, 0.16, 0.27);

    const legCoords = [
      [-0.16, 0.42, 0.2],
      [0.16, 0.42, 0.2],
      [-0.16, 0.42, -0.2],
      [0.16, 0.42, -0.2],
    ];
    for (const [lx, ly, lz] of legCoords) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const legMesh = register(createPart(0.22, 0.42, 0.22, 0x3b8f32, 0.9, 'mottled', 23), pivot);
      legMesh.position.y = -0.21;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
  } else {
    // Bipedal hostile mobs: Zombie & Skeleton
    const isSkel = kind === 'skeleton';
    const skin = isSkel ? 0xd8d6cc : 0x4c7c3e;
    const shirt = isSkel ? 0xcac8be : 0x2f8394;
    const pants = isSkel ? 0xc2c0b6 : 0x3b4880;
    const limbW = isSkel ? 0.14 : 0.22;

    const torso = register(createPart(0.5, 0.72, 0.28, shirt, 0.85, isSkel ? 'bone' : 'cloth', 31));
    torso.position.set(0, 1.08, 0);
    torsoMesh = torso;

    headPivot.position.set(0, 1.44, 0);
    const head = register(createPart(0.48, 0.48, 0.48, skin, 0.8, isSkel ? 'bone' : 'mottled', 32), headPivot);
    head.position.set(0, 0.24, 0);

    const eyeL = register(createPart(0.1, 0.07, 0.04, isSkel ? 0x1a1a1a : 0x182b12, 0.2), headPivot);
    eyeL.position.set(-0.11, 0.28, 0.24);
    const eyeR = register(createPart(0.1, 0.07, 0.04, isSkel ? 0x1a1a1a : 0x182b12, 0.2), headPivot);
    eyeR.position.set(0.11, 0.28, 0.24);

    for (const sx of [-0.14, 0.14]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.72, 0);
      const legMesh = register(createPart(limbW, 0.72, limbW, pants, 0.88, isSkel ? 'bone' : 'cloth', 33), pivot);
      legMesh.position.y = -0.36;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }

    for (const sx of [-0.36, 0.36]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.36, 0);
      pivot.rotation.x = isSkel ? -Math.PI * 0.32 : -Math.PI * 0.44;
      const armMesh = register(createPart(limbW, 0.68, limbW, skin, 0.82, isSkel ? 'bone' : 'mottled', 34), pivot);
      armMesh.position.y = -0.32;
      bodyRoot.add(pivot);
      arms.push(pivot);
    }
  }

  if (kind === 'villager') {
    // Clear placeholder parts added by default branch and build Village Trader NPC
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Emerald-trimmed merchant robe
    const robe = register(createPart(0.56, 0.92, 0.36, 0x2f6b47, 0.84, 'cloth', 71));
    robe.position.set(0, 0.92, 0);
    torsoMesh = robe;
    const sash = register(createPart(0.58, 0.14, 0.38, 0xd4a438, 0.52), robe);
    sash.position.set(0, -0.05, 0);

    // Tall iconic villager head + nose + emerald eyes
    headPivot.position.set(0, 1.4, 0);
    const head = register(createPart(0.46, 0.56, 0.46, 0xd29c76, 0.78, 'mottled', 72), headPivot);
    head.position.set(0, 0.28, 0);
    const brow = register(createPart(0.48, 0.08, 0.08, 0x4d3423, 0.8), headPivot);
    brow.position.set(0, 0.38, 0.23);
    const nose = register(createPart(0.12, 0.22, 0.16, 0xc48b66, 0.78), headPivot);
    nose.position.set(0, 0.18, 0.28);
    const eyeL = register(createPart(0.08, 0.07, 0.04, 0x16a34a, 0.2), headPivot);
    eyeL.position.set(-0.11, 0.31, 0.23);
    const eyeR = register(createPart(0.08, 0.07, 0.04, 0x16a34a, 0.2), headPivot);
    eyeR.position.set(0.11, 0.31, 0.23);
    const hat = register(createPart(0.54, 0.12, 0.54, 0x7c5128, 0.86, 'leather', 73), headPivot);
    hat.position.set(0, 0.58, 0);

    // Legs & folded trader sleeves
    for (const sx of [-0.14, 0.14]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.48, 0);
      const legMesh = register(createPart(0.2, 0.48, 0.22, 0x4a3322, 0.9, 'cloth', 74), pivot);
      legMesh.position.y = -0.24;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
    for (const sx of [-0.34, 0.34]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.24, 0.06);
      pivot.rotation.x = -0.68;
      const armMesh = register(createPart(0.18, 0.52, 0.18, 0x3b7d55, 0.84, 'cloth', 75), pivot);
      armMesh.position.y = -0.24;
      bodyRoot.add(pivot);
      arms.push(pivot);
    }
  } else if (kind === 'blaze') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Glowing fiery core column (shared geometry & material)
    const coreMat = getSharedEmissiveMat(0xffb326, 0xff6a00, 0.75, 0.3);
    const core = new THREE.Mesh(getSharedBoxGeo(0.26, 0.85, 0.26), coreMat);
    core.position.set(0, 1.05, 0);
    bodyRoot.add(core);
    bodyMeshes.push(core);
    torsoMesh = core;

    headPivot.position.set(0, 1.56, 0);
    const head = register(createPart(0.46, 0.46, 0.46, 0xf5a623, 0.4, 'mottled', 81), headPivot);
    head.position.set(0, 0.22, 0);
    const eyeL = register(createPart(0.1, 0.08, 0.04, 0xfff8b5, 0.1), headPivot);
    eyeL.position.set(-0.11, 0.24, 0.24);
    const eyeR = register(createPart(0.1, 0.08, 0.04, 0xfff8b5, 0.1), headPivot);
    eyeR.position.set(0.11, 0.24, 0.24);

    // 2 counter-rotating rings of fiery Blaze Rods stored in arms[]
    const rodMat = getSharedEmissiveMat(0xffcf33, 0xe66400, 0.8, 0.28);
    const rodGeo = getSharedBoxGeo(0.11, 0.52, 0.11);
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const ring = new THREE.Group();
      ring.position.set(0, ringIdx === 0 ? 1.28 : 0.78, 0);
      const radius = ringIdx === 0 ? 0.56 : 0.38;
      for (let r = 0; r < 4; r++) {
        const ang = (r / 4) * Math.PI * 2;
        const rod = new THREE.Mesh(rodGeo, rodMat);
        rod.position.set(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
        ring.add(rod);
        bodyMeshes.push(rod);
      }
      bodyRoot.add(ring);
      arms.push(ring);
    }
  } else if (kind === 'wither_boss') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Towering obsidian-armored 3-headed Nether Guardian Titan
    const spine = register(createPart(0.34, 1.35, 0.3, 0x1c1824, 0.45, 'bone', 91));
    spine.position.set(0, 1.35, 0);
    torsoMesh = spine;

    const shoulders = register(createPart(1.68, 0.28, 0.34, 0x261f33, 0.4, 'bone', 92));
    shoulders.position.set(0, 1.92, 0);

    // Glowing crimson rib-cage plates
    for (let r = 0; r < 3; r++) {
      const rib = register(createPart(0.95 - r * 0.16, 0.14, 0.4, 0x3b2c4d, 0.38), spine);
      rib.position.set(0, 0.32 - r * 0.28, 0);
    }

    // Center boss skull + golden Nether crown
    headPivot.position.set(0, 2.15, 0);
    const mainSkull = register(createPart(0.62, 0.62, 0.62, 0x1e1928, 0.42, 'bone', 93), headPivot);
    mainSkull.position.set(0, 0.3, 0);
    const crown = register(createPart(0.68, 0.16, 0.68, 0xf5b82e, 0.24), headPivot);
    crown.position.set(0, 0.66, 0);
    // Side skulls
    const sEyeMat = getSharedEmissiveMat(0xff3b3b, 0xff1e1e, 1.2, 0.2);
    const sEyeGeo = getSharedBoxGeo(0.26, 0.08, 0.05);
    for (const sx of [-0.74, 0.74]) {
      const sideSkull = register(createPart(0.46, 0.46, 0.46, 0x241d30, 0.45, 'bone', 94), headPivot);
      sideSkull.position.set(sx, 0.12, 0.04);
      const se = new THREE.Mesh(sEyeGeo, sEyeMat);
      se.position.set(sx, 0.14, 0.28);
      headPivot.add(se);
      bodyMeshes.push(se);
    }
    // Glowing crimson eyes on center skull
    const mainEyeMat = getSharedEmissiveMat(0xff5252, 0xff1e1e, 1.4, 0.2);
    const mainEyeGeo = getSharedBoxGeo(0.14, 0.1, 0.05);
    for (const ex of [-0.15, 0.15]) {
      const eye = new THREE.Mesh(mainEyeGeo, mainEyeMat);
      eye.position.set(ex, 0.36, 0.32);
      headPivot.add(eye);
      bodyMeshes.push(eye);
    }

    // Orbiting obsidian shield shards in arms[]
    const shieldRing = new THREE.Group();
    shieldRing.position.set(0, 1.35, 0);
    for (let s = 0; s < 4; s++) {
      const ang = (s / 4) * Math.PI * 2;
      const shard = register(createPart(0.18, 0.62, 0.18, 0x7e22ce, 0.28), shieldRing);
      shard.position.set(Math.cos(ang) * 1.05, 0, Math.sin(ang) * 1.05);
    }
    bodyRoot.add(shieldRing);
    arms.push(shieldRing);
  } else if (kind === 'horse') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // 4 distinct natural horse coat palettes (Chestnut, Palomino Cream, Dark Bay, Dappled White)
    const coats: Array<{ body: number; mane: number; hoof: number; blaze: number }> = [
      { body: 0x8f4c28, mane: 0x2e190d, hoof: 0x291c14, blaze: 0xf4eee4 },
      { body: 0xd6b47a, mane: 0xf2e7ce, hoof: 0x543c26, blaze: 0xffffff },
      { body: 0x4b2c1a, mane: 0x1a100a, hoof: 0x1e1612, blaze: 0xe6dccb },
      { body: 0xe5e3dc, mane: 0xc2beb5, hoof: 0x4f4b45, blaze: 0xffffff },
    ];
    const coat = coats[Math.abs(variantIdx) % coats.length];

    // Muscular barrel torso
    const body = register(createPart(0.68, 0.64, 1.48, coat.body, 0.82, 'hide', 96));
    body.position.set(0, 1.08, 0);
    torsoMesh = body;

    // Flowing dark tail angled behind rump
    const tail = register(createPart(0.16, 0.54, 0.16, coat.mane, 0.88, 'hair', 97), body);
    tail.position.set(0, 0.04, -0.78);
    tail.rotation.x = 0.36;

    // Articulated neck + long equine head + muzzle + ears + mane
    headPivot.position.set(0, 1.24, 0.64);
    const neck = register(createPart(0.32, 0.72, 0.36, coat.body, 0.82, 'hide', 98), headPivot);
    neck.position.set(0, 0.28, 0.12);
    neck.rotation.x = 0.44;

    const mane = register(createPart(0.12, 0.68, 0.12, coat.mane, 0.9, 'hair', 99), headPivot);
    mane.position.set(0, 0.34, -0.05);
    mane.rotation.x = 0.44;

    const skull = register(createPart(0.36, 0.34, 0.46, coat.body, 0.8, 'hide', 100), headPivot);
    skull.position.set(0, 0.6, 0.3);
    const muzzle = register(createPart(0.28, 0.24, 0.34, coat.body, 0.82, 'hide', 101), headPivot);
    muzzle.position.set(0, 0.52, 0.64);
    const blaze = register(createPart(0.1, 0.22, 0.04, coat.blaze, 0.75), headPivot);
    blaze.position.set(0, 0.62, 0.54);

    // Pointed ears
    const earL = register(createPart(0.08, 0.18, 0.08, coat.body, 0.85), headPivot);
    earL.position.set(-0.13, 0.84, 0.18);
    const earR = register(createPart(0.08, 0.18, 0.08, coat.body, 0.85), headPivot);
    earR.position.set(0.13, 0.84, 0.18);

    // Expressive dark eyes
    const eyeL = register(createPart(0.05, 0.09, 0.09, 0x161616, 0.2), headPivot);
    eyeL.position.set(-0.18, 0.64, 0.38);
    const eyeR = register(createPart(0.05, 0.09, 0.09, 0x161616, 0.2), headPivot);
    eyeR.position.set(0.18, 0.64, 0.38);

    // Toggleable Leather Saddle + Stirrups (shown when tamed/saddled)
    const saddleGroup = new THREE.Group();
    const saddleSeat = register(createPart(0.74, 0.14, 0.62, 0x7c3e1d, 0.72, 'leather', 102), saddleGroup);
    saddleSeat.position.set(0, 1.42, -0.02);
    const saddleBack = register(createPart(0.72, 0.14, 0.14, 0x5c2c12, 0.75), saddleGroup);
    saddleBack.position.set(0, 1.5, -0.26);
    for (const sx of [-0.38, 0.38]) {
      const strap = register(createPart(0.05, 0.42, 0.08, 0x4d2510, 0.78), saddleGroup);
      strap.position.set(sx, 1.18, 0.04);
      const stirrup = register(createPart(0.07, 0.1, 0.12, 0xcbd5e1, 0.3), saddleGroup);
      stirrup.position.set(sx, 0.94, 0.04);
    }
    saddleGroup.visible = false;
    bodyRoot.add(saddleGroup);
    saddleMesh = saddleGroup;

    // 4 tall galloping legs with dark hooves
    const legOffsets = [
      [-0.22, 0.84, 0.54],
      [0.22, 0.84, 0.54],
      [-0.22, 0.84, -0.54],
      [0.22, 0.84, -0.54],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const upperLeg = register(createPart(0.18, 0.68, 0.18, coat.body, 0.84, 'hide', 103), pivot);
      upperLeg.position.y = -0.34;
      const hoof = register(createPart(0.19, 0.16, 0.2, coat.hoof, 0.65), pivot);
      hoof.position.y = -0.76;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
  } else if (kind === 'enderman') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Towering 2.85-block Enderman: jet-black void-scaled torso, long slender limbs, glowing magenta eyes
    const torso = register(createPart(0.46, 0.72, 0.24, 0x14121c, 0.72, 'scales', 111));
    torso.position.set(0, 1.82, 0);
    torsoMesh = torso;

    headPivot.position.set(0, 2.22, 0);
    const head = register(createPart(0.48, 0.48, 0.48, 0x181522, 0.68, 'scales', 112), headPivot);
    head.position.set(0, 0.24, 0);

    // Glowing purple/magenta Enderman eyes (shared emissive material & geo!)
    const eyeMat = getSharedEmissiveMat(0xf5d0fe, 0xd946ef, 2.1, 0.15);
    const eyeGeo = getSharedBoxGeo(0.14, 0.06, 0.05);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.12, 0.24, 0.24);
    headPivot.add(eyeL);
    bodyMeshes.push(eyeL);

    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.12, 0.24, 0.24);
    headPivot.add(eyeR);
    bodyMeshes.push(eyeR);

    // Long slender legs (1.46 blocks tall!)
    for (const sx of [-0.13, 0.13]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.46, 0);
      const legMesh = register(createPart(0.12, 1.46, 0.12, 0x100e17, 0.78), pivot);
      legMesh.position.y = -0.73;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }

    // Long slender arms (1.44 blocks long!)
    for (const sx of [-0.31, 0.31]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 2.12, 0);
      const armMesh = register(createPart(0.11, 1.44, 0.11, 0x12101a, 0.78), pivot);
      armMesh.position.y = -0.7;
      bodyRoot.add(pivot);
      arms.push(pivot);
    }
  } else if (kind === 'warden') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Towering 2.9m Deep Dark Warden with glowing cyan soul-rib chest & acoustic sculk tendrils
    const torso = register(createPart(0.92, 1.18, 0.54, 0x0b2029, 0.72, 'scales', 121));
    torso.position.set(0, 1.48, 0);
    torsoMesh = torso;

    const heartMat = getSharedEmissiveMat(0x2dd4bf, 0x06b6d4, 1.6, 0.25);
    const heartCore = new THREE.Mesh(getSharedBoxGeo(0.54, 0.44, 0.56), heartMat);
    heartCore.position.set(0, 1.52, 0.01);
    bodyRoot.add(heartCore);
    bodyMeshes.push(heartCore);

    headPivot.position.set(0, 2.1, 0);
    const head = register(createPart(0.76, 0.68, 0.62, 0x112b36, 0.75, 'scales', 122), headPivot);
    head.position.set(0, 0.34, 0);
    const mouth = register(createPart(0.42, 0.18, 0.06, 0x041118, 0.4), headPivot);
    mouth.position.set(0, 0.2, 0.31);

    // Acoustic glowing sculk horns on both sides of head
    const hornMat = getSharedEmissiveMat(0x22d3ee, 0x0891b2, 1.35, 0.3);
    const hornGeo = getSharedBoxGeo(0.14, 0.52, 0.16);
    for (const sx of [-0.46, 0.46]) {
      const horn = new THREE.Mesh(hornGeo, hornMat);
      horn.position.set(sx, 0.62, 0);
      horn.rotation.z = sx < 0 ? 0.38 : -0.38;
      headPivot.add(horn);
      bodyMeshes.push(horn);
    }

    for (const sx of [-0.26, 0.26]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.9, 0);
      const legMesh = register(createPart(0.32, 0.9, 0.34, 0x091820, 0.8), pivot);
      legMesh.position.y = -0.45;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
    for (const sx of [-0.64, 0.64]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 2.02, 0);
      const armMesh = register(createPart(0.34, 1.24, 0.36, 0x0e2732, 0.76, 'scales', 123), pivot);
      armMesh.position.y = -0.58;
      bodyRoot.add(pivot);
      arms.push(pivot);
    }
  } else if (kind === 'dolphin') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    const body = register(createPart(0.48, 0.42, 1.05, 0x6b9ac4, 0.45, 'mottled', 131));
    body.position.set(0, 0.65, 0);
    torsoMesh = body;
    const belly = register(createPart(0.42, 0.16, 0.94, 0xdbeafe, 0.45), body);
    belly.position.set(0, -0.15, 0);
    const dorsal = register(createPart(0.08, 0.26, 0.28, 0x527fa8, 0.5), body);
    dorsal.position.set(0, 0.28, -0.04);
    dorsal.rotation.x = -0.35;

    headPivot.position.set(0, 0.66, 0.54);
    const head = register(createPart(0.42, 0.36, 0.38, 0x71a1cb, 0.45), headPivot);
    head.position.set(0, 0, 0.15);
    const nose = register(createPart(0.18, 0.14, 0.28, 0x5c8ab3, 0.45), headPivot);
    nose.position.set(0, -0.06, 0.44);

    // Side flippers + tail fluke
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.64, -0.56);
    const tailStem = register(createPart(0.24, 0.2, 0.46, 0x5d8cb5, 0.45), tailPivot);
    tailStem.position.set(0, 0, -0.22);
    const fluke = register(createPart(0.68, 0.08, 0.26, 0x4b779e, 0.45), tailPivot);
    fluke.position.set(0, 0, -0.48);
    bodyRoot.add(tailPivot);
    legs.push(tailPivot);
    for (const sx of [-0.32, 0.32]) {
      const fin = register(createPart(0.28, 0.08, 0.22, 0x5c8ab3, 0.45), body);
      fin.position.set(sx, -0.08, 0.12);
      fin.rotation.z = sx < 0 ? 0.32 : -0.32;
    }
  } else if (kind === 'guardian') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Elder Guardian: large pale prismarine cube with glowing amber eye & spikes
    const cube = register(createPart(1.18, 1.18, 1.18, 0x9eb8b2, 0.55, 'scales', 141));
    cube.position.set(0, 1.1, 0);
    torsoMesh = cube;
    headPivot.position.set(0, 1.1, 0.6);

    const eyeMat = getSharedEmissiveMat(0xfef08a, 0xf59e0b, 1.5, 0.15);
    const eye = new THREE.Mesh(getSharedBoxGeo(0.36, 0.36, 0.08), eyeMat);
    eye.position.set(0, 0, 0.02);
    headPivot.add(eye);
    bodyMeshes.push(eye);

    // Prismarine spikes ring in arms[]
    const spikeRing = new THREE.Group();
    spikeRing.position.set(0, 1.1, 0);
    for (let s = 0; s < 6; s++) {
      const ang = (s / 6) * Math.PI * 2;
      const spike = register(createPart(0.14, 0.42, 0.14, 0x3b6e66, 0.5), spikeRing);
      spike.position.set(Math.cos(ang) * 0.72, Math.sin(ang) * 0.45, Math.sin(ang) * 0.55);
      spike.rotation.z = ang;
    }
    bodyRoot.add(spikeRing);
    arms.push(spikeRing);

    const tail = register(createPart(0.28, 0.28, 0.75, 0x7d9e98, 0.55), cube);
    tail.position.set(0, 0, -0.88);
  } else if (kind === 'piglin') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    const torso = register(createPart(0.52, 0.72, 0.3, 0x5c3728, 0.84, 'leather', 151));
    torso.position.set(0, 1.08, 0);
    torsoMesh = torso;
    const goldBelt = register(createPart(0.54, 0.12, 0.32, 0xeab308, 0.35), torso);
    goldBelt.position.set(0, -0.26, 0);

    headPivot.position.set(0, 1.46, 0);
    const head = register(createPart(0.52, 0.48, 0.48, 0xe49d88, 0.78, 'mottled', 152), headPivot);
    head.position.set(0, 0.24, 0);
    const snout = register(createPart(0.24, 0.18, 0.14, 0xd88875, 0.75), headPivot);
    snout.position.set(0, 0.16, 0.28);
    // White ivory tusks + floppy ears
    for (const sx of [-0.12, 0.12]) {
      const tusk = register(createPart(0.06, 0.12, 0.06, 0xf8fafc, 0.4), headPivot);
      tusk.position.set(sx, 0.14, 0.33);
    }
    for (const sx of [-0.31, 0.31]) {
      const ear = register(createPart(0.1, 0.24, 0.22, 0xd48673, 0.8), headPivot);
      ear.position.set(sx, 0.26, 0);
      ear.rotation.z = sx < 0 ? 0.35 : -0.35;
    }

    for (const sx of [-0.14, 0.14]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.72, 0);
      const legMesh = register(createPart(0.22, 0.72, 0.22, 0x45281c, 0.88), pivot);
      legMesh.position.y = -0.36;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
    for (const sx of [-0.37, 0.37]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.36, 0);
      const armMesh = register(createPart(0.2, 0.66, 0.2, 0xe09580, 0.82), pivot);
      armMesh.position.y = -0.32;
      bodyRoot.add(pivot);
      arms.push(pivot);
    }
  } else if (kind === 'pillager' || kind === 'evoker') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    const isEvoker = kind === 'evoker';
    const coatColor = isEvoker ? 0x1e2028 : 0x4b3b34;
    const trimColor = isEvoker ? 0xeab308 : 0x334155;

    const torso = register(createPart(0.56, 0.86, 0.34, coatColor, 0.84, 'cloth', isEvoker ? 161 : 165));
    torso.position.set(0, 1.0, 0);
    torsoMesh = torso;
    const trim = register(createPart(0.58, 0.14, 0.36, trimColor, 0.45), torso);
    trim.position.set(0, -0.34, 0);

    headPivot.position.set(0, 1.44, 0);
    const head = register(createPart(0.46, 0.54, 0.46, 0x949a9e, 0.82, 'mottled', 162), headPivot);
    head.position.set(0, 0.27, 0);
    const brow = register(createPart(0.48, 0.09, 0.08, 0x26292e, 0.85), headPivot);
    brow.position.set(0, 0.38, 0.23);
    const nose = register(createPart(0.12, 0.22, 0.16, 0x858b8f, 0.82), headPivot);
    nose.position.set(0, 0.18, 0.27);
    const eyeCol = isEvoker ? 0x22c55e : 0x0f172a;
    for (const sx of [-0.11, 0.11]) {
      const eye = register(createPart(0.08, 0.07, 0.04, eyeCol, 0.2), headPivot);
      eye.position.set(sx, 0.31, 0.24);
    }

    for (const sx of [-0.14, 0.14]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.58, 0);
      const legMesh = register(createPart(0.2, 0.58, 0.22, 0x2d3238, 0.88), pivot);
      legMesh.position.y = -0.29;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
    for (const sx of [-0.36, 0.36]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.32, 0);
      const armMesh = register(createPart(0.18, 0.62, 0.18, coatColor, 0.84), pivot);
      armMesh.position.y = -0.3;
      bodyRoot.add(pivot);
      arms.push(pivot);
    }
  } else if (kind === 'ravager') {
    bodyRoot.clear();
    bodyRoot.add(headPivot);
    headPivot.clear();
    legs.length = 0;
    arms.length = 0;
    bodyMeshes.length = 0;

    // Massive armored illager war-beast
    const body = register(createPart(1.18, 0.96, 1.68, 0x4b5157, 0.82, 'hide', 171));
    body.position.set(0, 1.24, 0);
    torsoMesh = body;
    const saddlePlate = register(createPart(1.24, 0.22, 0.92, 0x272a30, 0.62), body);
    saddlePlate.position.set(0, 0.42, 0.05);

    headPivot.position.set(0, 1.28, 0.92);
    const head = register(createPart(0.84, 0.82, 0.84, 0x626970, 0.8, 'hide', 172), headPivot);
    head.position.set(0, 0, 0.24);
    for (const sx of [-0.52, 0.52]) {
      const horn = register(createPart(0.18, 0.18, 0.62, 0xe5e0d4, 0.5, 'bone', 173), headPivot);
      horn.position.set(sx, 0.32, 0.32);
      horn.rotation.x = -0.45;
    }

    const legOffsets = [
      [-0.42, 0.84, 0.58],
      [0.42, 0.84, 0.58],
      [-0.42, 0.84, -0.58],
      [0.42, 0.84, -0.58],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const legMesh = register(createPart(0.32, 0.84, 0.32, 0x3b4046, 0.86), pivot);
      legMesh.position.y = -0.42;
      bodyRoot.add(pivot);
      legs.push(pivot);
    }
  }

  const { geo: shadowGeo, mat: shadowMat } = getContactShadowResources();
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  const shadowScale =
    kind === 'wither_boss' || kind === 'ravager'
      ? 1.9
      : kind === 'warden' || kind === 'guardian'
        ? 1.55
        : kind === 'horse'
          ? 1.38
          : kind === 'enderman'
            ? 0.72
            : kind === 'chicken'
              ? 0.65
              : kind === 'spider'
                ? 1.35
                : kind === 'pig' || kind === 'sheep' || kind === 'cow' || kind === 'dolphin'
                  ? 1.15
                  : 0.88;
  shadowDisc.scale.set(
    shadowScale,
    1,
    shadowScale * (kind === 'horse' || kind === 'ravager' ? 1.48 : kind === 'pig' || kind === 'sheep' || kind === 'cow' ? 1.25 : 1),
  );
  shadowDisc.position.y = 0.018;
  shadowDisc.renderOrder = 1;
  group.add(shadowDisc);

  return { group, bodyRoot, headPivot, torsoMesh, collarMesh, saddleMesh, legs, arms, bodyMeshes, shadowDisc };
}

export class MobManager {
  readonly mobs: MobEntity[] = [];
  private readonly scene: THREE.Scene;
  private voxelProvider: MobVoxelProvider | null = null;
  private animFrameTick = 0;
  private readonly updateResult: MobUpdateResult = {
    playerDamage: 0,
    endermanTeleports: [],
    firedArrows: [],
    slainByEnvironment: [],
    activeBoss: null,
    nearWarden: false,
    nearDolphin: false,
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  setVoxelProvider(provider: MobVoxelProvider): void {
    this.voxelProvider = provider;
    this.syncVoxelModels();
  }

  syncVoxelModels(): void {
    for (const mob of this.mobs) {
      this.applyVoxelOverrideToMob(mob);
    }
  }

  private applyVoxelOverrideToMob(mob: MobEntity): void {
    const provider = this.voxelProvider;
    const mappedId = MOB_GLB_MODEL_MAP[mob.kind];
    const shouldUseGlb = Boolean(provider && provider.isEnabled() && mappedId);

    if (!shouldUseGlb) {
      if (mob.glbRig) {
        mob.mesh.remove(mob.glbRig.root);
        mob.glbRig = null;
      }
      mob.bodyRoot.visible = true;
      if (mob.collarMesh) mob.collarMesh.visible = mob.tamed;
      if (mob.saddleMesh) mob.saddleMesh.visible = mob.tamed;
      return;
    }

    if (mob.glbRig || !mappedId || !provider) return;
    const rig = provider.buildArticulatedMobGlb(mappedId);
    if (!rig) return;

    if (rig.collar) rig.collar.visible = mob.tamed;
    if (rig.saddle) rig.saddle.visible = mob.tamed;

    mob.bodyRoot.visible = false;
    mob.mesh.add(rig.root);
    mob.glbRig = rig;
  }

  spawnMob(kind: MobKind, x: number, y: number, z: number, opts?: { isBaby?: boolean; tamed?: boolean }): MobEntity {
    const { group, bodyRoot, headPivot, torsoMesh, collarMesh, saddleMesh, legs, arms, bodyMeshes, shadowDisc } = buildMobMesh(
      kind,
      nextMobId,
    );
    const baseMaterials = bodyMeshes.map((mesh) => mesh.material as THREE.Material);
    group.position.set(x, y, z);
    const isBaby = Boolean(opts?.isBaby);
    const tamed = Boolean(opts?.tamed);
    if (isBaby) {
      group.scale.set(0.56, 0.56, 0.56);
    }
    if (collarMesh && tamed) {
      collarMesh.visible = true;
    }
    if (saddleMesh && tamed) {
      saddleMesh.visible = true;
    }
    this.scene.add(group);

    const hostile =
      kind === 'zombie' ||
      kind === 'skeleton' ||
      kind === 'creeper' ||
      kind === 'spider' ||
      kind === 'blaze' ||
      kind === 'wither_boss' ||
      kind === 'warden' ||
      kind === 'guardian' ||
      kind === 'pillager' ||
      kind === 'evoker' ||
      kind === 'ravager';
    const maxHp =
      kind === 'warden'
        ? 240
        : kind === 'wither_boss'
          ? WITHER_MAX_HP
          : kind === 'ravager'
            ? 80
            : kind === 'guardian'
              ? 65
              : kind === 'enderman'
                ? 40
                : kind === 'evoker'
                  ? 28
                  : kind === 'blaze' || kind === 'pillager' || kind === 'villager'
                    ? 24
                    : kind === 'piglin' || kind === 'horse'
                      ? 22
                      : kind === 'zombie' || kind === 'creeper'
                        ? 18
                        : kind === 'spider' || kind === 'wolf'
                          ? 16
                          : kind === 'skeleton' || kind === 'dolphin'
                            ? 14
                            : kind === 'chicken'
                              ? 6
                              : 10;
    let armorShieldMesh: THREE.Mesh | undefined;
    if (kind === 'wither_boss') {
      group.scale.set(1.26, 1.26, 1.26);
      armorShieldMesh = createWitherArmorShieldMesh();
      group.add(armorShieldMesh);
    } else if (kind === 'warden') {
      group.scale.set(1.16, 1.16, 1.16);
    }
    const initialYaw = Math.random() * Math.PI * 2;
    const anim = createMobAnimState(initialYaw);

    const mob: MobEntity = {
      id: nextMobId++,
      kind,
      hostile,
      tamed,
      isBaby,
      breedCooldown: 0,
      burning: false,
      burnDamageAccum: 0,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: initialYaw,
      hp: maxHp,
      maxHp,
      walkPhase: anim.walkPhase,
      anim,
      wanderTimer: 1 + Math.random() * 4,
      wanderYaw: initialYaw,
      moving: Math.random() > 0.35,
      panicTimer: 0,
      panicTurnTimer: 0,
      panicYaw: initialYaw,
      strafeSign: Math.random() < 0.5 ? 1 : -1,
      strafeFlipTimer: 1.8 + Math.random() * 2.4,
      hitFlashTimer: 0,
      attackCooldown: 0,
      telegraphTimer: 0,
      dyingTimer: 0,
      dead: false,
      mesh: group,
      bodyRoot,
      headPivot,
      torsoMesh,
      collarMesh,
      saddleMesh,
      riderControlled: false,
      angry: false,
      teleportCooldown: 2.0 + Math.random() * 2.5,
      legs,
      arms,
      bodyMeshes,
      baseMaterials,
      tintState: TINT_NONE,
      shadowDisc,
      armorShieldMesh,
      witherPhase: kind === 'wither_boss' ? 1 : undefined,
    };
    this.applyVoxelOverrideToMob(mob);
    this.mobs.push(mob);
    return mob;
  }

  spawnInitialPassiveMobs(world: VoxelWorld, centerX: number, centerZ: number): void {
    // Showcase authentic 100x Minecraft GLB passive mobs right across the sunny spawn meadow ahead (-Z)
    const scenicMeadow: Array<{ kind: MobKind; dx: number; dz: number }> = [
      { kind: 'sheep', dx: -1.8, dz: -8.5 },
      { kind: 'pig', dx: 1.6, dz: -7.8 },
      { kind: 'cow', dx: 4.5, dz: -9.6 },
      { kind: 'horse', dx: -4.8, dz: -10.4 },
      { kind: 'chicken', dx: 0.4, dz: -6.4 },
      { kind: 'wolf', dx: -3.2, dz: -7.6 },
    ];
    for (const spot of scenicMeadow) {
      const mx = Math.floor(centerX + spot.dx);
      const mz = Math.floor(centerZ + spot.dz);
      const topY = world.findHighestSolidY(mx, mz);
      const topBlock = world.getBlock(mx, topY, mz);
      if (topBlock !== BlockId.Water && topBlock !== BlockId.Lava && topY > 12) {
        this.spawnMob(spot.kind, mx + 0.5, topY + 1, mz + 0.5);
      }
    }

    const kinds: MobKind[] = ['horse', 'pig', 'sheep', 'cow', 'chicken', 'wolf', 'sheep', 'cow'];
    for (let i = 0; i < kinds.length; i++) {
      const angle = (i / kinds.length) * Math.PI * 2 + 0.55;
      const dist = kinds[i] === 'horse' ? 12 + (i % 2) * 4 : 13 + (i % 3) * 5;
      const mx = Math.floor(centerX + Math.cos(angle) * dist);
      const mz = Math.floor(centerZ + Math.sin(angle) * dist);
      const topY = world.findHighestSolidY(mx, mz);
      const topBlock = world.getBlock(mx, topY, mz);
      if (topBlock === BlockId.Grass || topBlock === BlockId.Sand || topBlock === BlockId.Snow) {
        this.spawnMob(kinds[i], mx + 0.5, topY + 1, mz + 0.5);
      }
    }
    // Spawn guaranteed Village Trader inside the Village Trading Post (chunk 1, -1 -> wx=23, wz=-9)
    const vx = 23;
    const vz = -9;
    const vTopY = world.findHighestSolidY(vx, vz);
    this.spawnMob('villager', vx + 0.5, Math.max(24, vTopY + 1), vz + 0.5);

    // Spawn Pillager guards at the Pillager Outpost (chunk 2, -3 -> wx=38, wz=-34)
    const ox = 38;
    const oz = -34;
    const oTopY = world.findHighestSolidY(ox, oz);
    this.spawnMob('pillager', ox + 2.5, Math.max(24, oTopY + 1), oz + 2.5);
    this.spawnMob('pillager', ox - 2.5, Math.max(24, oTopY + 1), oz - 2.5);

    // Spawn friendly Dolphins near Sunken Shipwreck (24, 18, 28) & Elder Guardian at Ocean Monument (-38, 15, -36)
    this.spawnMob('dolphin', 20.5, 18.5, 24.5);
    this.spawnMob('dolphin', 28.5, 18.5, 30.5);
    this.spawnMob('guardian', -38.5, 16.0, -36.5);
  }

  spawnInitialNetherMobs(world: VoxelWorld): void {
    // Spawn Blazes + Nether Guardian Boss in the Nether Fortress Citadel (chunk 1, 0 -> wx=24, wz=8)
    world.getChunk(1, 0);
    world.getChunk(1, 1);
    this.spawnMob('wither_boss', 24.5, 25.2, 8.5);
    this.spawnMob('blaze', 20.5, 25.0, 5.5);
    this.spawnMob('blaze', 27.5, 25.0, 11.5);
    this.spawnMob('blaze', 14.5, 24.0, -4.5);
    // Spawn Piglin traders/guards in the Nether Bastion (chunk 1, 1 -> wx=24, wz=24)
    this.spawnMob('piglin', 22.5, 21.2, 22.5);
    this.spawnMob('piglin', 26.5, 21.2, 25.5);
    this.spawnMob('piglin', 10.5, 21.2, 4.5);
  }

  spawnInitialEndMobs(world: VoxelWorld): void {
    // Spawn 6 tall Endermen roaming the floating End Stone island around the Obsidian spires
    const spots: Array<[number, number]> = [
      [-8, 12],
      [9, 11],
      [-13, -4],
      [14, -7],
      [-6, -15],
      [7, 17],
    ];
    for (const [ex, ez] of spots) {
      const topY = world.findHighestSolidY(ex, ez);
      if (topY >= 16) {
        this.spawnMob('enderman', ex + 0.5, topY + 1, ez + 0.5);
      }
    }
  }

  /** Right-click interaction on a passive mob: tame wild Wolf with Bone or breed/feed farm mobs */
  tryInteractWithMob(
    mob: MobEntity,
    heldItemId: BlockId | null,
  ): { outcome: 'tamed' | 'bred' | 'healed'; consumed: boolean; baby?: MobEntity } | null {
    if (!heldItemId || mob.hostile || mob.dead || mob.dyingTimer > 0) return null;

    if (mob.kind === 'wolf') {
      if (!mob.tamed && heldItemId === BlockId.Bone) {
        mob.tamed = true;
        mob.hp = mob.maxHp;
        if (mob.collarMesh) mob.collarMesh.visible = true;
        if (mob.glbRig?.collar) mob.glbRig.collar.visible = true;
        return { outcome: 'tamed', consumed: true };
      }
      if (mob.tamed && (heldItemId === BlockId.RawBeef || heldItemId === BlockId.RawPorkchop || heldItemId === BlockId.RawChicken)) {
        mob.hp = Math.min(mob.maxHp, mob.hp + 6);
        return { outcome: 'healed', consumed: true };
      }
      return null;
    }

    if (!mob.isBaby && mob.breedCooldown <= 0 && canBreedMobWithItem(mob.kind, heldItemId)) {
      mob.breedCooldown = 25;
      const baby = this.spawnMob(mob.kind, mob.x + 0.7, mob.y + 0.1, mob.z + 0.7, { isBaby: true });
      return { outcome: 'bred', consumed: true, baby };
    }

    return null;
  }

  damageMob(
    mob: MobEntity,
    damage: number,
    fromX: number,
    fromZ: number,
    source: WitherDamageSource = 'melee',
  ): boolean {
    if (mob.dyingTimer > 0 || mob.dead) return false;
    if (mob.kind === 'wither_boss') {
      const res = computeWitherIncomingDamage(damage, source, mob.hp, mob.maxHp);
      mob.hp = res.nextHp;
      mob.witherPhase = res.phaseAfter;
      if (mob.armorShieldMesh) {
        mob.armorShieldMesh.visible = res.phaseAfter === 2 && !res.defeated;
      }
    } else {
      mob.hp -= damage;
    }
    mob.hitFlashTimer = 0.22;
    if (mob.kind === 'enderman' || mob.kind === 'piglin') {
      mob.angry = true;
      mob.hostile = true;
    } else if (!mob.hostile && !mob.tamed) {
      // Authentic Minecraft passive mob hurt panic-sprint!
      mob.panicTimer = 3.6;
      mob.panicTurnTimer = 0.7;
      mob.panicYaw = computePanicFleeYaw(mob.x, mob.z, fromX, fromZ, (Math.random() - 0.5) * 0.45);
      mob.moving = true;
    }

    const dx = mob.x - fromX;
    const dz = mob.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const knock = mob.kind === 'wither_boss' ? 2.4 : 6.5;
    mob.vx = (dx / len) * knock;
    mob.vz = (dz / len) * knock;
    mob.vy = mob.kind === 'wither_boss' ? 1.5 : 4.6;

    if (mob.hp <= 0) {
      mob.dyingTimer = 0.35;
      return true;
    }
    return false;
  }

  hitTestRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): MobEntity | null {
    let best: MobEntity | null = null;
    let bestDist = maxDist;
    for (const m of this.mobs) {
      if (m.dyingTimer > 0 || m.dead) continue;
      const cy =
        m.y +
        (m.kind === 'wither_boss'
          ? 1.75
          : m.kind === 'enderman'
            ? 1.45
            : m.kind === 'horse'
              ? 1.05
              : m.kind === 'chicken'
                ? 0.42
                : m.kind === 'spider'
                  ? 0.45
                  : m.hostile || m.kind === 'villager'
                    ? 1.05
                    : 0.65);
      const rx = m.x - ox;
      const ry = cy - oy;
      const rz = m.z - oz;
      const proj = rx * dx + ry * dy + rz * dz;
      if (proj < 0 || proj > bestDist) continue;
      const px = ox + dx * proj - m.x;
      const py = oy + dy * proj - cy;
      const pz = oz + dz * proj - m.z;
      const radius =
        m.kind === 'wither_boss'
          ? 1.35
          : m.kind === 'enderman'
            ? 0.78
            : m.kind === 'horse'
              ? 1.05
              : m.kind === 'chicken'
                ? 0.5
                : m.hostile || m.kind === 'villager'
                  ? 0.72
                  : 0.74;
      if (px * px + py * py + pz * pz <= radius * radius) {
        best = m;
        bestDist = proj;
      }
    }
    return best;
  }

  update(
    dt: number,
    world: VoxelWorld,
    playerX: number,
    playerY: number,
    playerZ: number,
    isNight: boolean,
    creative: boolean,
    playerLook?: { x: number; y: number; z: number },
    peaceful = false,
    allowNaturalSpawn = true,
  ): MobUpdateResult {
    this.animFrameTick = (this.animFrameTick + 1) & 0x3fffffff;
    const result = this.updateResult;
    result.playerDamage = 0;
    result.explosionAt = undefined;
    result.creeperHiss = undefined;
    result.endermanScreamed = undefined;
    result.endermanTeleports.length = 0;
    result.firedArrows.length = 0;
    result.slainByEnvironment.length = 0;
    result.activeBoss = null;
    result.wardenSonicBoom = undefined;
    result.nearWarden = false;
    result.nearDolphin = false;
    result.guardianLaser = undefined;

    if (peaceful) {
      this.despawnHostiles();
    }

    // Nighttime hostile spawning in Overworld (zero-alloc count loop) + End Island Enderman repopulation
    if (allowNaturalSpawn && world.dimension === 'overworld' && isNight && !creative && !peaceful) {
      let hostiles = 0;
      for (let i = 0; i < this.mobs.length; i++) {
        const mob = this.mobs[i];
        if ((mob.hostile || mob.kind === 'enderman') && !mob.dead) hostiles++;
      }
      if (hostiles < 6 && Math.random() < dt * 0.25) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 18 + Math.random() * 14;
        const sx = Math.floor(playerX + Math.cos(angle) * dist);
        const sz = Math.floor(playerZ + Math.sin(angle) * dist);
        const topY = world.findHighestSolidY(sx, sz);
        const topBlock = world.getBlock(sx, topY, sz);
        if (topY > 18 && topBlock !== BlockId.Water && topBlock !== BlockId.Lava) {
          const light = sampleWorldBlockLight(world, sx, topY + 1, sz);
          if (canHostileSpawnAtLight(light)) {
            const kind = OVERWORLD_HOSTILE_POOL[Math.floor(Math.random() * OVERWORLD_HOSTILE_POOL.length)];
            this.spawnMob(kind, sx + 0.5, topY + 1, sz + 0.5);
          }
        }
      }
    } else if (allowNaturalSpawn && world.dimension === 'end') {
      let endermenCount = 0;
      for (let i = 0; i < this.mobs.length; i++) {
        const mob = this.mobs[i];
        if (mob.kind === 'enderman' && !mob.dead) endermenCount++;
      }
      if (endermenCount < 6 && Math.random() < dt * 0.35) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 8 + Math.random() * 18;
        const sx = Math.floor(Math.cos(angle) * dist);
        const sz = Math.floor(Math.sin(angle) * dist);
        const topY = world.findHighestSolidY(sx, sz);
        if (topY >= 18 && world.getBlock(sx, topY, sz) === BlockId.EndStone) {
          this.spawnMob('enderman', sx + 0.5, topY + 1, sz + 0.5);
        }
      }
    }

    const useRustMobBatch = isRustLiveWorldReady();
    const rustMobEntries: Array<{
      mob: MobEntity;
      distSq: number;
      distToPlayer: number;
      isHovering: boolean;
    }> = [];
    const rustMobInputs: RustLiveMobInput[] = [];

    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];

      if (m.breedCooldown > 0) m.breedCooldown = Math.max(0, m.breedCooldown - dt);

      // KO topple transition
      if (m.dyingTimer > 0) {
        m.dyingTimer -= dt;
        const progress = 1 - Math.max(0, m.dyingTimer) / 0.35;
        m.mesh.rotation.z = progress * (Math.PI / 2);
        this.setTintState(m, TINT_HIT);
        if (m.dyingTimer <= 0) {
          this.removeMobAt(i);
        }
        continue;
      }

      if (m.riderControlled) {
        // Engine drives horse position & velocity directly; just animate gallop limbs & sync mesh!
        const horizSpeed = Math.hypot(m.vx, m.vz);
        const pose = stepMobAnimation(
          m.anim,
          m.kind,
          {
            horizSpeed,
            targetYaw: m.yaw,
            distToPlayer: 0,
            angleToPlayer: m.yaw,
            telegraphTimer: 0,
          },
          dt,
        );
        m.walkPhase = m.anim.walkPhase;
        m.mesh.position.set(m.x, m.y, m.z);
        m.mesh.rotation.y = m.yaw;
        m.bodyRoot.position.y = pose.bodyBobY;
        m.bodyRoot.rotation.z = pose.bodyRollZ;
        m.headPivot.rotation.x = Math.max(-0.25, Math.min(0.25, -m.vy * 0.025));
        for (let li = 0; li < m.legs.length; li++) {
          m.legs[li].rotation.x = pose.legAngles[li] ?? 0;
        }
        if (m.glbRig) {
          m.glbRig.bodyRoot.position.y = pose.bodyBobY;
          m.glbRig.bodyRoot.rotation.z = pose.bodyRollZ;
          if (m.glbRig.headPivot) m.glbRig.headPivot.rotation.x = m.headPivot.rotation.x;
          if (m.glbRig.saddle) m.glbRig.saddle.visible = m.tamed;
          for (let li = 0; li < m.glbRig.legs.length; li++) {
            m.glbRig.legs[li].rotation.x = pose.legAngles[li] ?? 0;
          }
        }
        continue;
      }

      const pdx = m.x - playerX;
      const pdz = m.z - playerZ;
      const distSq = pdx * pdx + pdz * pdz;
      if (
        distSq > 76 * 76 &&
        !m.tamed &&
        m.kind !== 'villager' &&
        m.kind !== 'wither_boss' &&
        m.kind !== 'warden' &&
        m.kind !== 'guardian' &&
        m.kind !== 'dolphin' &&
        m.kind !== 'pillager' &&
        m.kind !== 'evoker' &&
        m.kind !== 'ravager' &&
        m.kind !== 'piglin' &&
        m.kind !== 'horse'
      ) {
        this.removeMobAt(i);
        continue;
      }
      const distToPlayer = Math.sqrt(distSq);

      // Distance shadow & contact-shadow LOD (far mobs skip shadow map casters)
      const nearShadow = distSq < 34 * 34;
      if (m.shadowDisc.visible !== nearShadow) {
        m.shadowDisc.visible = nearShadow;
        for (let bi = 0; bi < m.bodyMeshes.length; bi++) {
          m.bodyMeshes[bi].castShadow = nearShadow;
        }
        if (m.glbRig) {
          for (let bi = 0; bi < m.glbRig.meshes.length; bi++) {
            m.glbRig.meshes[bi].castShadow = nearShadow;
          }
        }
      }

      if (m.kind === 'wither_boss' && distSq < 48 * 48) {
        const phase = evaluateWitherPhase(m.hp, m.maxHp);
        m.witherPhase = phase;
        if (m.hp > 0 && m.hp < m.maxHp) {
          m.hp = Math.min(m.maxHp, m.hp + WITHER_REGEN_PER_SEC * dt);
        }
        if (m.armorShieldMesh) {
          m.armorShieldMesh.visible = phase === 2;
          if (phase === 2) {
            m.armorShieldMesh.rotation.y += dt * 1.4;
            m.armorShieldMesh.rotation.x += dt * 0.7;
          }
        }
        result.activeBoss = {
          name: 'Иссушитель (Wither)',
          hp: Math.max(0, Math.ceil(m.hp)),
          maxHp: m.maxHp,
          phase,
          armored: phase === 2,
        };
      } else if (m.kind === 'warden' && distSq < 36 * 36) {
        result.nearWarden = true;
        result.activeBoss = {
          name: 'Хранитель (Warden)',
          hp: Math.max(0, Math.ceil(m.hp)),
          maxHp: m.maxHp,
        };
      } else if (m.kind === 'guardian' && distSq < 32 * 32 && !result.activeBoss) {
        result.activeBoss = {
          name: 'Древний Страж',
          hp: Math.max(0, Math.ceil(m.hp)),
          maxHp: m.maxHp,
        };
      } else if (m.kind === 'dolphin' && distSq < 11 * 11) {
        result.nearDolphin = true;
      }

      // Undead Sunlight Burn (Zombie & Skeleton burn under open daytime sky instead of silently despawning)
      if (!isNight && (m.kind === 'zombie' || m.kind === 'skeleton')) {
        const mx = Math.floor(m.x);
        const mz = Math.floor(m.z);
        const skyCeiling = world.findHighestSolidY(mx, mz);
        const exposedToSky = skyCeiling <= Math.floor(m.y + 1.5);
        const inWater = world.getBlock(mx, Math.floor(m.y + 0.2), mz) === BlockId.Water;
        m.burning = exposedToSky && !inWater;
        if (m.burning) {
          m.burnDamageAccum += dt;
          if (m.burnDamageAccum >= 0.85) {
            m.burnDamageAccum = 0;
            const killed = this.damageMob(m, 3, m.x, m.z);
            if (killed) {
              result.slainByEnvironment.push({ kind: m.kind, x: m.x, y: m.y, z: m.z });
              continue;
            }
          }
        }
      } else {
        m.burning = false;
      }

      if (m.attackCooldown > 0) m.attackCooldown -= dt;

      // Enderman eye-contact gaze aggro + water repulsion & teleportation!
      if (m.kind === 'enderman') {
        m.teleportCooldown = Math.max(0, (m.teleportCooldown ?? 0) - dt);
        const feetWater = world.getBlock(Math.floor(m.x), Math.floor(m.y + 0.2), Math.floor(m.z)) === BlockId.Water;
        if (feetWater && m.teleportCooldown <= 0) {
          const killedByWater = this.damageMob(m, 3, m.x, m.z);
          if (killedByWater) {
            result.slainByEnvironment.push({ kind: m.kind, x: m.x, y: m.y, z: m.z });
            continue;
          }
          const tp = findEndermanTeleportTarget(world, m.x, m.y, m.z, 4, 12, Math.random);
          if (tp) {
            result.endermanTeleports.push({ fromX: m.x, fromY: m.y, fromZ: m.z, toX: tp.x, toY: tp.y, toZ: tp.z });
            m.x = tp.x;
            m.y = tp.y;
            m.z = tp.z;
            m.teleportCooldown = 2.6;
          }
        }
        if (
          !creative &&
          !m.angry &&
          playerLook &&
          isPlayerLookingAtEnderman(
            playerX,
            playerY + 1.62,
            playerZ,
            playerLook.x,
            playerLook.y,
            playerLook.z,
            m.x,
            m.y,
            m.z,
          )
        ) {
          m.angry = true;
          m.hostile = true;
          result.endermanScreamed = true;
        }
      }

      let targetVx = 0;
      let targetVz = 0;
      const canAggro =
        (m.hostile || Boolean(m.angry)) &&
        !creative &&
        distToPlayer < (m.kind === 'enderman' ? 28 : 18) &&
        (m.kind !== 'spider' || isNight || m.hp < m.maxHp);

      if (m.tamed && m.kind === 'wolf') {
        // Tamed wolf companion AI: protect player from hostiles (squared distance), otherwise follow loyally
        let nearestHostile: MobEntity | null = null;
        let nearestDistSq = 11 * 11;
        for (let oi = 0; oi < this.mobs.length; oi++) {
          const other = this.mobs[oi];
          if (!other.hostile || other.dead || other.dyingTimer > 0) continue;
          const hdx = other.x - m.x;
          const hdz = other.z - m.z;
          const hdSq = hdx * hdx + hdz * hdz;
          if (hdSq < nearestDistSq) {
            nearestDistSq = hdSq;
            nearestHostile = other;
          }
        }

        if (nearestHostile) {
          const dx = nearestHostile.x - m.x;
          const dz = nearestHostile.z - m.z;
          const dist = Math.hypot(dx, dz) || 1;
          m.yaw = Math.atan2(dx, dz);
          targetVx = (dx / dist) * 4.2;
          targetVz = (dz / dist) * 4.2;
          if (dist < 1.6 && m.attackCooldown <= 0) {
            m.attackCooldown = 0.9;
            const killed = this.damageMob(nearestHostile, 4, m.x, m.z);
            if (killed) {
              result.slainByEnvironment.push({
                kind: nearestHostile.kind,
                x: nearestHostile.x,
                y: nearestHostile.y,
                z: nearestHostile.z,
              });
            }
          }
        } else if (distToPlayer > 22) {
          // Teleport near owner if left far behind
          m.x = playerX + 2;
          m.z = playerZ + 2;
          m.y = world.findHighestSolidY(Math.floor(m.x), Math.floor(m.z)) + 1;
        } else if (distToPlayer > 4.2) {
          const dx = playerX - m.x;
          const dz = playerZ - m.z;
          const dist = Math.hypot(dx, dz) || 1;
          m.yaw = Math.atan2(dx, dz);
          targetVx = (dx / dist) * 3.8;
          targetVz = (dz / dist) * 3.8;
        }
      } else if (canAggro) {
        const dx = playerX - m.x;
        const dz = playerZ - m.z;
        const dist = Math.hypot(dx, dz) || 1;
        m.yaw = Math.atan2(dx, dz);

        if (m.kind === 'creeper') {
          if (dist < 3.0) {
            if (m.telegraphTimer === 0) {
              result.creeperHiss = true;
            }
            m.telegraphTimer += dt;
            const pulse = 1 + Math.sin(m.telegraphTimer * 28) * 0.12;
            m.mesh.scale.set(pulse, 1 + m.telegraphTimer * 0.12, pulse);
            if (m.telegraphTimer >= 1.15) {
              result.explosionAt = { x: m.x, y: m.y + 0.5, z: m.z };
              if (dist < 4.5) result.playerDamage += 7;
              this.removeMobAt(i);
              continue;
            }
          } else {
            m.telegraphTimer = Math.max(0, m.telegraphTimer - dt * 2);
            m.mesh.scale.set(1, 1, 1);
            targetVx = (dx / dist) * 2.5;
            targetVz = (dz / dist) * 2.5;
          }
        } else if (m.kind === 'skeleton') {
          m.strafeFlipTimer -= dt;
          if (m.strafeFlipTimer <= 0) {
            m.strafeFlipTimer = 1.6 + Math.random() * 2.2;
            m.strafeSign = -m.strafeSign;
          }
          computeRangedStrafeVelocityInto(_mobStrafeVel, dx, dz, dist, 5.2, 9.5, 2.65, 2.15, 1.95, m.strafeSign);
          targetVx = _mobStrafeVel.x;
          targetVz = _mobStrafeVel.z;
          if (dist < 14 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 0.65) {
              m.telegraphTimer = 0;
              m.attackCooldown = 2.6;
              const originY = m.y + 1.45;
              const targetY = playerY + 1.15;
              const arrowSpeed = 20;
              const flightTime = dist / arrowSpeed;
              const aimDx = playerX - m.x;
              const aimDz = playerZ - m.z;
              const aimDy = targetY - originY + 0.5 * 18 * flightTime * flightTime;
              const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
              result.firedArrows.push({
                x: m.x + (aimDx / aimLen) * 0.65,
                y: originY,
                z: m.z + (aimDz / aimLen) * 0.65,
                vx: (aimDx / aimLen) * arrowSpeed,
                vy: (aimDy / aimLen) * arrowSpeed,
                vz: (aimDz / aimLen) * arrowSpeed,
              });
            }
          }
        } else if (m.kind === 'spider') {
          // Fast spider lunge pursuit
          targetVx = (dx / dist) * 3.55;
          targetVz = (dz / dist) * 3.55;
          if (dist < 1.9 && Math.abs(playerY - m.y) < 1.8 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 0.25) {
              m.telegraphTimer = 0;
              m.attackCooldown = 1.15;
              result.playerDamage += 3;
            }
          } else {
            m.telegraphTimer = 0;
          }
        } else if (m.kind === 'blaze' || m.kind === 'wither_boss') {
          const isBoss = m.kind === 'wither_boss';
          const witherPhase = isBoss ? evaluateWitherPhase(m.hp, m.maxHp) : 1;
          const volley = isBoss ? getWitherVolleySpec(witherPhase) : null;
          const idealDist = volley ? volley.idealDistance : 8;
          m.strafeFlipTimer -= dt;
          if (m.strafeFlipTimer <= 0) {
            m.strafeFlipTimer = 2.0 + Math.random() * 2.4;
            m.strafeSign = -m.strafeSign;
          }
          computeRangedStrafeVelocityInto(
            _mobStrafeVel,
            dx,
            dz,
            dist,
            idealDist - 3,
            idealDist + 3,
            isBoss ? (witherPhase === 2 ? 3.8 : 3.2) : 2.6,
            2.0,
            2.2,
            m.strafeSign,
          );
          targetVx = _mobStrafeVel.x;
          targetVz = _mobStrafeVel.z;
          if (dist < (isBoss ? 30 : 18) && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            const telegraphReq = volley ? volley.telegraphSec : 0.7;
            if (m.telegraphTimer >= telegraphReq) {
              m.telegraphTimer = 0;
              m.attackCooldown = volley ? volley.cooldownSec : 2.5;
              const originY = m.y + (isBoss ? 2.2 : 1.5);
              const targetY = playerY + 1.1;
              const speed = volley ? volley.projectileSpeed : 17;
              const aimDx = playerX - m.x;
              const aimDy = targetY - originY;
              const aimDz = playerZ - m.z;
              const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
              const count = volley ? volley.skullCount : 1;
              const spread = volley ? volley.spreadRad : 0;
              const baseYaw = Math.atan2(aimDx, aimDz);
              const horizLen = Math.hypot(aimDx, aimDz) || 1;
              const vyRatio = aimDy / aimLen;
              const horizRatio = horizLen / aimLen;

              for (let s = 0; s < count; s++) {
                const offset = count > 1 ? (s - (count - 1) / 2) * spread : 0;
                const dirX = Math.sin(baseYaw + offset) * horizRatio;
                const dirZ = Math.cos(baseYaw + offset) * horizRatio;
                result.firedArrows.push({
                  x: m.x + dirX * 0.95,
                  y: originY,
                  z: m.z + dirZ * 0.95,
                  vx: dirX * speed,
                  vy: vyRatio * speed + 1.0,
                  vz: dirZ * speed,
                  isFireball: true,
                  isWitherSkull: isBoss,
                });
              }
            }
          }
        } else if (m.kind === 'enderman') {
          // Angry Enderman: sprints aggressively, teleports behind/near player, hits hard!
          targetVx = (dx / dist) * 4.7;
          targetVz = (dz / dist) * 4.7;
          if ((m.teleportCooldown ?? 0) <= 0 && dist > 5.5 && dist < 24) {
            const tp = findEndermanTeleportTarget(world, playerX, playerY, playerZ, 3, 7, Math.random);
            if (tp) {
              result.endermanTeleports.push({ fromX: m.x, fromY: m.y, fromZ: m.z, toX: tp.x, toY: tp.y, toZ: tp.z });
              m.x = tp.x;
              m.y = tp.y;
              m.z = tp.z;
              m.teleportCooldown = 3.2 + Math.random() * 1.8;
            }
          }
          if (dist < 2.2 && Math.abs(playerY - m.y) < 2.3 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 0.28) {
              m.telegraphTimer = 0;
              m.attackCooldown = 1.15;
              result.playerDamage += 5;
            }
          } else {
            m.telegraphTimer = 0;
          }
        } else if (m.kind === 'warden') {
          // Warden: relentless deep-dark titan with ranged Sonic Boom + devastating melee
          targetVx = (dx / dist) * 3.4;
          targetVz = (dz / dist) * 3.4;
          if (dist < 2.6 && Math.abs(playerY - m.y) < 2.8 && m.attackCooldown <= 0) {
            m.attackCooldown = 1.45;
            result.playerDamage += 9;
          } else if (dist >= 4.0 && dist <= 18 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 1.1) {
              m.telegraphTimer = 0;
              m.attackCooldown = 3.6;
              result.wardenSonicBoom = { x: m.x, y: m.y + 1.7, z: m.z, damage: 7 };
              result.playerDamage += 7;
            }
          } else {
            m.telegraphTimer = Math.max(0, m.telegraphTimer - dt);
          }
        } else if (m.kind === 'guardian') {
          // Elder Guardian: orbits underwater and pulses prismarine laser
          targetVx = (-dz / dist) * 2.1 + (dist > 10 ? (dx / dist) * 1.4 : 0);
          targetVz = (dx / dist) * 2.1 + (dist > 10 ? (dz / dist) * 1.4 : 0);
          if (dist < 15 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 1.2) {
              m.telegraphTimer = 0;
              m.attackCooldown = 2.8;
              result.guardianLaser = true;
              result.playerDamage += 4;
            }
          }
        } else if (m.kind === 'pillager' || m.kind === 'evoker') {
          const isEvoker = m.kind === 'evoker';
          m.strafeFlipTimer -= dt;
          if (m.strafeFlipTimer <= 0) {
            m.strafeFlipTimer = 1.8 + Math.random() * 2.2;
            m.strafeSign = -m.strafeSign;
          }
          computeRangedStrafeVelocityInto(_mobStrafeVel, dx, dz, dist, 5.2, 11.0, 2.75, 2.05, 1.9, m.strafeSign);
          targetVx = _mobStrafeVel.x;
          targetVz = _mobStrafeVel.z;
          if (dist < 18 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 0.7) {
              m.telegraphTimer = 0;
              m.attackCooldown = isEvoker ? 2.2 : 2.5;
              const originY = m.y + 1.45;
              const targetY = playerY + 1.15;
              const speed = isEvoker ? 22 : 26;
              const aimDx = playerX - m.x;
              const aimDz = playerZ - m.z;
              const aimDy = targetY - originY + (isEvoker ? 0.4 : 0.9);
              const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
              result.firedArrows.push({
                x: m.x + (aimDx / aimLen) * 0.7,
                y: originY,
                z: m.z + (aimDz / aimLen) * 0.7,
                vx: (aimDx / aimLen) * speed,
                vy: (aimDy / aimLen) * speed,
                vz: (aimDz / aimLen) * speed,
                isFireball: isEvoker,
              });
            }
          }
        } else if (m.kind === 'ravager') {
          targetVx = (dx / dist) * 3.6;
          targetVz = (dz / dist) * 3.6;
          if (dist < 2.5 && Math.abs(playerY - m.y) < 2.2 && m.attackCooldown <= 0) {
            m.attackCooldown = 1.4;
            result.playerDamage += 7;
          }
        } else {
          // Zombie & angry Piglin direct pursuit + melee attack telegraph
          targetVx = (dx / dist) * 2.75;
          targetVz = (dz / dist) * 2.75;
          if (dist < 1.85 && Math.abs(playerY - m.y) < 1.8 && m.attackCooldown <= 0) {
            m.telegraphTimer += dt;
            if (m.telegraphTimer >= 0.35) {
              m.telegraphTimer = 0;
              m.attackCooldown = 1.35;
              result.playerDamage += m.kind === 'piglin' ? 4 : 3;
            }
          } else {
            m.telegraphTimer = 0;
          }
        }
      } else {
        m.telegraphTimer = 0;
        if (!m.isBaby && m.kind !== 'wither_boss' && m.kind !== 'warden') m.mesh.scale.set(1, 1, 1);

        if (m.panicTimer > 0) {
          // Authentic Minecraft passive mob hurt panic-flee with erratic zig-zag evasion!
          m.panicTimer = Math.max(0, m.panicTimer - dt);
          m.panicTurnTimer -= dt;
          if (m.panicTurnTimer <= 0) {
            m.panicTurnTimer = 0.55 + Math.random() * 0.45;
            m.panicYaw += (Math.random() - 0.5) * 1.25;
          }
          m.yaw = m.panicYaw;
          const panicSpeed =
            m.kind === 'horse'
              ? 4.6
              : m.kind === 'chicken'
                ? 3.1
                : m.kind === 'wolf'
                  ? 3.8
                  : 3.35;
          targetVx = Math.sin(m.yaw) * panicSpeed;
          targetVz = Math.cos(m.yaw) * panicSpeed;
        } else {
          m.wanderTimer -= dt;
          if (m.wanderTimer <= 0) {
            m.wanderTimer = 2 + Math.random() * 4.5;
            m.moving = Math.random() > 0.32;
            m.wanderYaw = Math.random() * Math.PI * 2;
          }
          if (m.moving) {
            m.yaw = m.wanderYaw;
            const speed =
              m.kind === 'dolphin'
                ? 3.2
                : m.kind === 'chicken'
                  ? 1.55
                  : m.kind === 'wolf'
                    ? 1.8
                    : m.kind === 'pig'
                      ? 1.45
                      : 1.2;
            targetVx = Math.sin(m.yaw) * speed;
            targetVz = Math.cos(m.yaw) * speed;
          }
        }
      }

      const isHovering = m.kind === 'blaze' || m.kind === 'wither_boss' || m.kind === 'dolphin' || m.kind === 'guardian';
      const maxSafeDrop = m.kind === 'chicken' ? 8 : canAggro ? 4 : 3;

      if (useRustMobBatch) {
        let flags = 0;
        if (isHovering) flags |= RUST_MOB_FLAG_HOVERING;
        if (m.kind === 'dolphin') flags |= RUST_MOB_FLAG_DOLPHIN;
        if (m.kind === 'guardian') flags |= RUST_MOB_FLAG_GUARDIAN;
        if (m.kind === 'wither_boss') flags |= RUST_MOB_FLAG_WITHER;
        if (m.kind === 'chicken') flags |= RUST_MOB_FLAG_CHICKEN;
        if (m.kind === 'spider') flags |= RUST_MOB_FLAG_SPIDER;
        if (canAggro) flags |= RUST_MOB_FLAG_CAN_AGGRO;

        rustMobEntries.push({ mob: m, distSq, distToPlayer, isHovering });
        rustMobInputs.push({
          x: m.x,
          y: m.y,
          z: m.z,
          vx: m.vx,
          vy: m.vy,
          vz: m.vz,
          targetVx,
          targetVz,
          flags,
          maxSafeDrop,
          idleTime: m.anim.idleTime,
          wanderYaw: m.wanderYaw,
          panicYaw: m.panicYaw,
          strafeSign: m.strafeSign,
        });
        continue;
      }

      // Fallback TS path only for the brief millisecond window before mc_canary.wasm finishes loading
      if (!isHovering && this.mobs.length > 1) {
        _mobSepVel.x = 0;
        _mobSepVel.z = 0;
        for (let oi = 0; oi < this.mobs.length; oi++) {
          if (oi === i) continue;
          const other = this.mobs[oi];
          if (other.dead || other.dyingTimer > 0 || Math.abs(other.y - m.y) > 1.5) continue;
          accumulateMobSeparation(_mobSepVel, m.x, m.z, other.x, other.z, 1.05, 1.85);
        }
        targetVx += _mobSepVel.x;
        targetVz += _mobSepVel.z;
      }

      const blend = 1 - Math.exp(-8 * dt);
      m.vx += (targetVx - m.vx) * blend;
      m.vz += (targetVz - m.vz) * blend;
      if (m.kind === 'dolphin' || m.kind === 'guardian') {
        const swimTargetY = m.kind === 'dolphin' ? 18.6 + Math.sin(m.anim.idleTime * 2.4) * 0.8 : 15.8 + Math.sin(m.anim.idleTime * 1.5) * 1.1;
        m.vy = (swimTargetY - m.y) * 2.4;
      } else if (isHovering) {
        const hoverY = Math.max(24.5, playerY + (m.kind === 'wither_boss' ? 2.2 : 1.1));
        m.vy = (hoverY - m.y) * 2.5;
      } else {
        m.vy -= (m.kind === 'chicken' && m.vy < 0 ? 11 : 26) * dt;
      }

      const nx = m.x + m.vx * dt;
      const nz = m.z + m.vz * dt;
      const stepSafe =
        isHovering ||
        isStepSafeForMob(
          nx,
          m.y,
          nz,
          (bx, by, bz) => world.getBlock(bx, by, bz),
          maxSafeDrop,
        );
      const blockedByWall =
        !isHovering && isBlockSolid(world.getBlock(Math.floor(nx), Math.floor(m.y + 0.2), Math.floor(nz)));

      if (stepSafe) {
        m.x = nx;
        m.z = nz;
      } else if (blockedByWall && m.kind === 'spider' && canAggro) {
        m.vy = 4.2;
      } else if (blockedByWall) {
        const canStepUp =
          !isBlockSolid(world.getBlock(Math.floor(nx), Math.floor(m.y + 1.2), Math.floor(nz))) &&
          !isBlockSolid(world.getBlock(Math.floor(nx), Math.floor(m.y + 2.1), Math.floor(nz)));
        if (canStepUp && Math.abs(m.vy) < 0.5) {
          m.vy = 8.4;
        } else {
          m.wanderYaw += Math.PI * 0.72;
          m.panicYaw += Math.PI * 0.65;
          m.vx = 0;
          m.vz = 0;
        }
      } else {
        m.wanderYaw += Math.PI * 0.85;
        m.panicYaw += Math.PI * 0.85;
        m.strafeSign = -m.strafeSign;
        m.vx *= -0.25;
        m.vz *= -0.25;
      }

      const ny = m.y + m.vy * dt;
      if (!isHovering && m.vy <= 0 && isBlockSolid(world.getBlock(Math.floor(m.x), Math.floor(ny), Math.floor(m.z)))) {
        m.y = Math.floor(ny) + 1;
        m.vy = 0;
      } else {
        m.y = Math.max(2, Math.min(44, ny));
      }

      this.syncMobVisuals(m, dt, playerX, playerY, playerZ, distSq, distToPlayer, isHovering);
    }

    // Execute ALL active mob physics, herd separation & hazard collisions in ONE compiled Rust WASM batch call!
    if (rustMobInputs.length > 0) {
      stepMobsBatchInRust(rustMobInputs, dt, playerY);
      for (let ri = 0; ri < rustMobEntries.length; ri++) {
        const entry = rustMobEntries[ri];
        const m = entry.mob;
        const out = rustMobInputs[ri];
        m.x = out.x;
        m.y = out.y;
        m.z = out.z;
        m.vx = out.vx;
        m.vy = out.vy;
        m.vz = out.vz;
        m.wanderYaw = out.wanderYaw;
        m.panicYaw = out.panicYaw;
        m.strafeSign = out.strafeSign;
        this.syncMobVisuals(m, dt, playerX, playerY, playerZ, entry.distSq, entry.distToPlayer, entry.isHovering);
      }
    }

    return result;
  }

  private syncMobVisuals(
    m: MobEntity,
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    distSq: number,
    distToPlayer: number,
    isHovering: boolean,
  ): void {
    m.mesh.position.set(m.x, m.y, m.z);

    // Distance-based Animation LOD: full 60Hz nearby, 30Hz beyond 30m, 15Hz beyond 46m
    const animStride = distSq > 46 * 46 ? 4 : distSq > 30 * 30 ? 2 : 1;
    if (animStride === 1 || ((this.animFrameTick + m.id) % animStride) === 0) {
      const animDt = dt * animStride;
      const horizSpeed = Math.sqrt(m.vx * m.vx + m.vz * m.vz);
      const angleToPlayer = Math.atan2(playerX - m.x, playerZ - m.z);
      const pose = stepMobAnimation(
        m.anim,
        m.kind,
        {
          horizSpeed,
          targetYaw: m.yaw,
          distToPlayer,
          angleToPlayer,
          telegraphTimer: m.telegraphTimer,
        },
        animDt,
      );
      m.walkPhase = m.anim.walkPhase;

      const mobEyeY = m.y + (m.kind === 'enderman' ? 2.5 : m.kind === 'chicken' ? 0.55 : m.hostile || m.kind === 'villager' ? 1.55 : 0.95);
      const eyeContactPitch = computeEyeContactPitch(mobEyeY, playerY + 1.62, distToPlayer, 8.5);
      const finalHeadPitch = pose.headPitch * 0.45 + eyeContactPitch;

      m.mesh.rotation.y = pose.visualYaw;
      m.bodyRoot.position.y = pose.bodyBobY;
      m.bodyRoot.rotation.z = pose.bodyRollZ;
      m.torsoMesh.scale.y = pose.bodyBreathScaleY;
      m.headPivot.rotation.y = pose.headYaw;
      m.headPivot.rotation.x = finalHeadPitch;

      for (let li = 0; li < m.legs.length; li++) {
        if (m.kind === 'spider') {
          m.legs[li].rotation.y = (pose.legAngles[li % 4] ?? 0) * 0.65;
        } else {
          m.legs[li].rotation.x = pose.legAngles[li] ?? 0;
        }
      }
      for (let ai = 0; ai < m.arms.length; ai++) {
        if (m.kind === 'chicken') {
          const sideSign = ai === 0 ? -1 : 1;
          m.arms[ai].rotation.z = sideSign * Math.abs(pose.armAngles[ai] ?? 0);
        } else if (isHovering) {
          m.arms[ai].rotation.y = pose.armAngles[ai] ?? 0;
        } else {
          m.arms[ai].rotation.x = pose.armAngles[ai] ?? 0;
        }
      }

      if (m.glbRig) {
        const rig = m.glbRig;
        rig.bodyRoot.position.y = pose.bodyBobY;
        rig.bodyRoot.rotation.z = pose.bodyRollZ;
        if (rig.torso) rig.torso.scale.y = pose.bodyBreathScaleY;
        if (rig.headPivot) {
          rig.headPivot.rotation.y = pose.headYaw;
          rig.headPivot.rotation.x = finalHeadPitch;
        }
        if (rig.collar) rig.collar.visible = m.tamed;
        if (rig.saddle) rig.saddle.visible = m.tamed;

        for (let li = 0; li < rig.legs.length; li++) {
          if (m.kind === 'spider') {
            rig.legs[li].rotation.y = (pose.legAngles[li % 4] ?? 0) * 0.65;
          } else {
            rig.legs[li].rotation.x = pose.legAngles[li] ?? 0;
          }
        }
        const bakedArmRestX =
          m.kind === 'villager'
            ? -0.68
            : m.kind === 'zombie'
              ? -Math.PI * 0.44
              : m.kind === 'skeleton'
                ? -Math.PI * 0.35
                : 0;
        for (let ai = 0; ai < rig.arms.length; ai++) {
          if (m.kind === 'chicken') {
            const sideSign = ai === 0 ? -1 : 1;
            rig.arms[ai].rotation.z = sideSign * Math.abs(pose.armAngles[ai] ?? 0);
          } else if (isHovering) {
            rig.arms[ai].rotation.y = pose.armAngles[ai] ?? 0;
          } else {
            rig.arms[ai].rotation.x = (pose.armAngles[ai] ?? 0) - bakedArmRestX;
          }
        }
      }
    }

    if (m.hitFlashTimer > 0) {
      m.hitFlashTimer -= dt;
      this.setTintState(m, TINT_HIT);
    } else if (m.burning) {
      this.setTintState(m, TINT_BURN);
    } else if (m.telegraphTimer > 0) {
      const flashOn = Math.sin(m.telegraphTimer * 30) > 0;
      this.setTintState(m, flashOn ? TINT_TELEGRAPH : TINT_NONE);
    } else {
      this.setTintState(m, TINT_NONE);
    }
  }

  private setTintState(m: MobEntity, nextState: number): void {
    if (m.tintState === nextState) return;
    m.tintState = nextState;
    const overlayMat = nextState === TINT_NONE ? null : getTintOverlayMat(nextState);
    const meshes = m.bodyMeshes;
    const base = m.baseMaterials;
    for (let i = 0; i < meshes.length; i++) {
      const orig = base[i] as THREE.MeshStandardMaterial;
      // Preserve bright permanent emissive eyes (Enderman magenta eyes / Spider crimson eyes)
      if (m.kind === 'enderman' && orig.color && orig.color.getHex() === 0xf5d0fe) continue;
      meshes[i].material = overlayMat ?? orig;
    }
    if (m.glbRig) {
      const gMeshes = m.glbRig.meshes;
      const gBase = m.glbRig.baseMaterials;
      for (let i = 0; i < gMeshes.length; i++) {
        gMeshes[i].material = overlayMat ?? gBase[i];
      }
    }
  }

  private removeMobAt(idx: number): void {
    const [m] = this.mobs.splice(idx, 1);
    m.dead = true;
    this.scene.remove(m.mesh);
    // Geometries, textures, and materials are shared across MobResourceCache — never dispose per mob!
  }

  despawnHostiles(): number {
    let removed = 0;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (m.hostile || m.kind === 'warden' || m.kind === 'wither_boss') {
        this.removeMobAt(i);
        removed++;
      }
    }
    return removed;
  }

  clearAll(): void {
    while (this.mobs.length > 0) {
      this.removeMobAt(this.mobs.length - 1);
    }
  }
}
