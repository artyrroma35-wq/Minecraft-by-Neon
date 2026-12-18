import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import {
  planSpawnUltraProps,
  ULTRA_3D_MODELS,
  type MinecraftGlbModelId,
  type UltraModelSpec,
  type UltraWorldPlacement,
} from '../../game/ultraAssets';

export interface ArticulatedMobGlbRig {
  root: THREE.Group;
  bodyRoot: THREE.Object3D;
  torso: THREE.Object3D | null;
  headPivot: THREE.Object3D | null;
  legs: THREE.Object3D[];
  arms: THREE.Object3D[];
  collar: THREE.Object3D | null;
  saddle: THREE.Object3D | null;
  meshes: THREE.Mesh[];
  baseMaterials: THREE.Material[];
}

interface LoadedGlbTemplate {
  spec: UltraModelSpec;
  scene: THREE.Group;
  triangles: number;
}

function countSceneTriangles(obj: THREE.Object3D): number {
  let tris = 0;
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const idx = mesh.geometry.index;
    if (idx) {
      tris += Math.floor(idx.count / 3);
    } else {
      const pos = mesh.geometry.getAttribute('position');
      if (pos) tris += Math.floor(pos.count / 3);
    }
  });
  return tris;
}

interface PlacedMinecraftProp {
  placement: UltraWorldPlacement;
  spec: UltraModelSpec;
  root: THREE.Group;
  floatingBook: THREE.Object3D | null;
  bookBaseY: number;
  campfireMeshes: THREE.Mesh[];
}

const _box = new THREE.Box3();

function calibrateGlbPbr(obj: THREE.Object3D): void {
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      if (mesh.geometry?.getAttribute('color')) {
        std.vertexColors = true;
      }
      if (typeof std.envMapIntensity === 'number') {
        std.envMapIntensity = 0.55;
      }
      const hasEmissive =
        std.emissive && (std.emissive.r > 0.05 || std.emissive.g > 0.05 || std.emissive.b > 0.05);
      if (hasEmissive) {
        std.emissiveIntensity = Math.max(std.emissiveIntensity ?? 1.0, 1.25);
      } else {
        // Keep organic mob/wood surfaces authentically matte instead of glossy toy plastic
        if (typeof std.metalness === 'number' && std.metalness < 0.25) {
          std.roughness = Math.max(std.roughness ?? 0.85, 0.88);
        }
        // Gently ground overly bright pastel/bubblegum base colors (e.g., neon pink pig)
        if (std.color) {
          const hsl = { h: 0, s: 0, l: 0 };
          std.color.getHSL(hsl);
          if (hsl.s > 0.22 && hsl.l > 0.45) {
            std.color.setHSL(hsl.h, hsl.s * 0.78, hsl.l * 0.88);
          } else {
            std.color.multiplyScalar(0.92);
          }
        }
      }
    }
  });
}

function groundPropAtZero(obj: THREE.Object3D, scaleMul = 1.0): THREE.Group {
  const clone = obj.clone(true);
  clone.scale.setScalar(scaleMul);
  clone.updateMatrixWorld(true);
  _box.setFromObject(clone);
  const holder = new THREE.Group();
  clone.position.y -= _box.min.y;
  holder.add(clone);
  return holder;
}

/**
 * Manages 26 authentic Blender-compatible binary glTF 2.0 (.glb) Minecraft models
 * located in `/assets/models/minecraft/`:
 * - 5 authentic Minecraft 3D props placed around the starter clearing
 *   (Campfire, Enchanting Table with animated hovering FloatingBook, Anvil, Jack-o'-Lantern, Chest)
 * - 21 articulated Minecraft mob rigs with named Blender pivot nodes (`BodyRoot`, `Torso`,
 *   `HeadPivot`, `Leg0..N`, `Arm0..N`, `Collar`, `Saddle`) driving full live mob animations!
 */
export class UltraModelSystem {
  private readonly group = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly templates = new Map<MinecraftGlbModelId, LoadedGlbTemplate>();
  private readonly props: PlacedMinecraftProp[] = [];
  private readonly scene: THREE.Scene;
  private readonly onStatusChange?: () => void;

  private sampleGroundY: (x: number, z: number) => number;
  private originX = 0;
  private originZ = 0;
  private elapsed = 0;
  private enabled = true;
  private inOverworld = true;
  private disposed = false;
  private loadingStarted = false;
  private preloadPromise: Promise<void> | null = null;
  private loadedCount = 0;
  private totalTemplateTriangles = 0;

  constructor(
    scene: THREE.Scene,
    sampleGroundY: (x: number, z: number) => number,
    onStatusChange?: () => void,
  ) {
    this.scene = scene;
    this.sampleGroundY = sampleGroundY;
    this.onStatusChange = onStatusChange;
    this.group.name = 'MinecraftGlbModelsGroup';
    this.scene.add(this.group);
  }

  setKtx2Loader(ktx2Loader: KTX2Loader | null): void {
    if (ktx2Loader) {
      this.loader.setKTX2Loader(ktx2Loader);
    }
  }

  getStats(): { enabled: boolean; loaded: number; total: number; triangles: number; activeInstances: number } {
    return {
      enabled: this.enabled,
      loaded: this.loadedCount,
      total: ULTRA_3D_MODELS.length,
      triangles: this.totalTemplateTriangles,
      activeInstances: this.props.length,
    };
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  hasTemplate(id: MinecraftGlbModelId): boolean {
    return this.templates.has(id);
  }

  /**
   * Instantiates a cloned, fully articulated Blender `.glb` rig for a live Minecraft mob,
   * preserving exact 1:1 Minecraft block proportions and exposing all named pivot nodes.
   */
  buildArticulatedMobGlb(id: MinecraftGlbModelId): ArticulatedMobGlbRig | null {
    const tpl = this.templates.get(id);
    if (!tpl) return null;

    const root = new THREE.Group();
    root.name = `MobGlb_${id}`;
    const cloned = tpl.scene.clone(true);
    root.add(cloned);

    const bodyRoot = cloned.getObjectByName('BodyRoot') ?? cloned;
    const torso = cloned.getObjectByName('Torso') ?? null;
    const headPivot = cloned.getObjectByName('HeadPivot') ?? null;
    const collar = cloned.getObjectByName('Collar') ?? null;
    const saddle = cloned.getObjectByName('Saddle') ?? null;

    const legs: THREE.Object3D[] = [];
    for (let i = 0; i < 8; i++) {
      const leg = cloned.getObjectByName(`Leg${i}`);
      if (!leg) break;
      legs.push(leg);
    }

    const arms: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const arm = cloned.getObjectByName(`Arm${i}`);
      if (!arm) break;
      arms.push(arm);
    }

    const meshes: THREE.Mesh[] = [];
    const baseMaterials: THREE.Material[] = [];
    cloned.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (mesh.material && !Array.isArray(mesh.material)) {
          meshes.push(mesh);
          baseMaterials.push(mesh.material);
        }
      }
    });

    return {
      root,
      bodyRoot,
      torso,
      headPivot,
      legs,
      arms,
      collar,
      saddle,
      meshes,
      baseMaterials,
    };
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = this.enabled && this.inOverworld;
    if (this.enabled && !this.loadingStarted) {
      this.startLoading();
    }
    this.onStatusChange?.();
  }

  setDimensionActive(isOverworld: boolean): void {
    this.inOverworld = isOverworld;
    this.group.visible = this.enabled && this.inOverworld;
  }

  reanchor(originX: number, originZ: number, sampleGroundY: (x: number, z: number) => number): void {
    this.originX = originX;
    this.originZ = originZ;
    this.sampleGroundY = sampleGroundY;
    this.clearProps();
    if (this.templates.size > 0) {
      this.spawnFromLoadedTemplates();
    }
    if (this.enabled && !this.loadingStarted) {
      this.startLoading();
    }
  }

  private loadSingleGlb(spec: UltraModelSpec): Promise<void> {
    if (this.templates.has(spec.id) || this.disposed) return Promise.resolve();
    return new Promise((resolve) => {
      this.loader.load(
        spec.url,
        (gltf) => {
          if (this.disposed) {
            resolve();
            return;
          }
          calibrateGlbPbr(gltf.scene);
          const triangles = countSceneTriangles(gltf.scene);
          this.templates.set(spec.id, { spec, scene: gltf.scene, triangles });
          this.loadedCount = this.templates.size;
          let sum = 0;
          for (const tpl of this.templates.values()) sum += tpl.triangles;
          this.totalTemplateTriangles = sum;
          if (spec.kind === 'prop') {
            this.spawnMissingForSpec(spec);
          }
          this.onStatusChange?.();
          resolve();
        },
        undefined,
        () => {
          // Graceful resilience if a single .glb fails to fetch
          resolve();
        },
      );
    });
  }

  /**
   * Loads all 26 Blender `.glb` models in smooth 4-model batches with frame yields between batches
   * so startup preloading stays responsive without a multi-second parsing freeze.
   */
  preloadAll(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.preloadPromise) {
      return this.preloadPromise.then(() => {
        onProgress?.(this.loadedCount, ULTRA_3D_MODELS.length);
      });
    }
    this.loadingStarted = true;
    const total = ULTRA_3D_MODELS.length;
    const BATCH_SIZE = 4;

    this.preloadPromise = (async () => {
      onProgress?.(this.loadedCount, total);
      for (let i = 0; i < total; i += BATCH_SIZE) {
        if (this.disposed) return;
        const batch = ULTRA_3D_MODELS.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (spec) => {
            await this.loadSingleGlb(spec);
            onProgress?.(this.loadedCount, total);
          }),
        );
        // Yield one animation frame between batches so progress bar paints smoothly at 60 FPS
        await new Promise<void>((r) => {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => r());
          } else {
            setTimeout(r, 0);
          }
        });
      }
      onProgress?.(this.loadedCount, total);
    })();

    return this.preloadPromise;
  }

  startLoading(): void {
    if (this.loadingStarted || this.disposed) return;
    void this.preloadAll();
  }

  private spawnFromLoadedTemplates(): void {
    for (const tpl of this.templates.values()) {
      if (tpl.spec.kind === 'prop') {
        this.spawnMissingForSpec(tpl.spec);
      }
    }
  }

  private spawnMissingForSpec(spec: UltraModelSpec): void {
    const tpl = this.templates.get(spec.id);
    if (!tpl) return;
    const placements = planSpawnUltraProps().filter((p) => p.modelId === spec.id);
    for (const placement of placements) {
      if (this.props.some((a) => a.placement.key === placement.key)) continue;
      this.instantiateProp(tpl, placement);
    }
  }

  private instantiateProp(tpl: LoadedGlbTemplate, placement: UltraWorldPlacement): void {
    const pivot = new THREE.Group();
    pivot.name = `McPropGlb_${placement.key}`;

    const holder = groundPropAtZero(tpl.scene, placement.scaleMul);
    pivot.add(holder);

    const floatingBook = holder.getObjectByName('FloatingBook') ?? null;
    const bookBaseY = floatingBook ? floatingBook.position.y : 1.16;

    const campfireMeshes: THREE.Mesh[] = [];
    if (tpl.spec.id === 'prop_campfire') {
      holder.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const std = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (std?.emissive && std.emissive.r > 0.4) {
          campfireMeshes.push(mesh);
        }
      });
    }

    const anchorX = this.originX + placement.offsetX;
    const anchorZ = this.originZ + placement.offsetZ;
    const groundY = this.sampleGroundY(Math.floor(anchorX), Math.floor(anchorZ)) + 1.0;

    pivot.position.set(anchorX, groundY, anchorZ);
    pivot.rotation.y = placement.yawRad;
    this.group.add(pivot);

    this.props.push({
      placement,
      spec: tpl.spec,
      root: pivot,
      floatingBook,
      bookBaseY,
      campfireMeshes,
    });
  }

  update(dt: number): void {
    if (!this.enabled || !this.inOverworld || this.props.length === 0) return;
    this.elapsed += dt;

    for (const prop of this.props) {
      if (prop.floatingBook) {
        // Classic Minecraft Enchanting Table hovering & slowly spinning open spellbook
        prop.floatingBook.position.y = prop.bookBaseY + Math.sin(this.elapsed * 2.4) * 0.085;
        prop.floatingBook.rotation.y = this.elapsed * 0.95;
        prop.floatingBook.rotation.z = Math.sin(this.elapsed * 1.6) * 0.06;
      }
      if (prop.campfireMeshes.length > 0) {
        // Subtle crackling flame scale pulse on the 3D Minecraft campfire
        const flicker = 1.0 + Math.sin(this.elapsed * 11.5) * 0.045 + Math.sin(this.elapsed * 19.0) * 0.025;
        for (const fm of prop.campfireMeshes) {
          fm.scale.y = flicker;
        }
      }
    }
  }

  private clearProps(): void {
    for (const prop of this.props) {
      this.group.remove(prop.root);
    }
    this.props.length = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.clearProps();
    for (const tpl of this.templates.values()) {
      tpl.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose();
      });
    }
    this.templates.clear();
    this.scene.remove(this.group);
  }
}
