import * as THREE from 'three/webgpu';
import { BlockId, getItemDef, isBlockSolid } from '../../game/blocks';
import {
  addItemToInventoryDetailed,
  canAcceptItemInInventory,
  HOTBAR_SIZE,
  type InventorySlot,
} from '../../game/crafting';
import { type FluidSimulation } from '../../game/fluids';
import {
  PICKUP_MAGNET_RADIUS,
  type PickupFeedItem,
  recordPickupFeedItem,
  stepDropPickupAnimation,
} from '../../game/mobLoot';
import { SpatialHashGrid2D } from '../../game/perfOptimizer';
import { isLavaProofItem } from '../../game/expansions';
import { type VoxelWorld } from '../../game/world';
import { getTileUVRect } from '../textures';

export interface DroppedItem {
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

export interface DropSystemResources {
  scene: THREE.Scene;
  dropShadowGeo: THREE.CircleGeometry;
  dropShadowMat: THREE.MeshBasicMaterial;
  dropBlockOpaqueMat: THREE.MeshStandardMaterial;
  dropBlockCutoutMat: THREE.MeshStandardMaterial;
  getHeldItemTexture: (id: BlockId) => THREE.Texture;
}

export interface DropUpdateContext {
  dt: number;
  world: VoxelWorld;
  fluids: FluidSimulation;
  playerX: number;
  playerY: number;
  playerZ: number;
  inventory: InventorySlot[];
  pickupFeed: PickupFeedItem[];
  hotbarPulseTokens: number[];
  allocatePickupUid: () => number;
  onPickupFeedUpdated: (nextFeed: PickupFeedItem[]) => void;
  onBackpackPulse: () => void;
  onDiamondPickedUp: () => void;
  onPlayPickupSound: () => void;
  onPlaySteamHiss: () => void;
  onSpawnLavaParticles: (x: number, y: number, z: number) => void;
  onHeldViewmodelChanged: () => void;
  onHudDirty: () => void;
}

const MAX_ACTIVE_DROPS = 48;
const PICKUP_MAGNET_RADIUS_SQ = PICKUP_MAGNET_RADIUS * PICKUP_MAGNET_RADIUS;
const DROP_MERGE_RADIUS = 1.85;
const DROP_MERGE_RADIUS_SQ = DROP_MERGE_RADIUS * DROP_MERGE_RADIUS;

/**
 * Manages 3D dropped item entities: spatial-hash stack merging, cached miniature voxel/sprite
 * geometries & materials, fluid currents, lava-proof Netherite buoyancy, contact shadows,
 * magnetic pickup arcs, and GPU disposal.
 */
export class DropSystem {
  readonly items: DroppedItem[] = [];

  private readonly scene: THREE.Scene;
  private readonly dropShadowGeo: THREE.CircleGeometry;
  private readonly dropShadowMat: THREE.MeshBasicMaterial;
  private readonly dropBlockOpaqueMat: THREE.MeshStandardMaterial;
  private readonly dropBlockCutoutMat: THREE.MeshStandardMaterial;
  private readonly getHeldItemTexture: (id: BlockId) => THREE.Texture;

  private readonly dropGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
  private readonly dropItemGeo = new THREE.BoxGeometry(0.32, 0.32, 0.035);
  private readonly dropSpatialGrid = new SpatialHashGrid2D<DroppedItem>(4);
  private readonly dropNearbyScratch: DroppedItem[] = [];
  private readonly dropBlockGeoCache = new Map<BlockId, THREE.BufferGeometry>();
  private readonly dropItemMatCache = new Map<BlockId, THREE.MeshStandardMaterial>();

  constructor(res: DropSystemResources) {
    this.scene = res.scene;
    this.dropShadowGeo = res.dropShadowGeo;
    this.dropShadowMat = res.dropShadowMat;
    this.dropBlockOpaqueMat = res.dropBlockOpaqueMat;
    this.dropBlockCutoutMat = res.dropBlockCutoutMat;
    this.getHeldItemTexture = res.getHeldItemTexture;
  }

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

  spawn(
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

    // Spatial nearby stack merging: merge identical nearby drops within 1.85m
    if (maxStack > 1 && this.items.length > 0) {
      this.dropSpatialGrid.clear();
      for (let i = 0; i < this.items.length; i++) {
        const d = this.items[i];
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
    if (this.items.length >= MAX_ACTIVE_DROPS) {
      for (let i = 0; i < this.items.length; i++) {
        if (!this.items[i].pickingUp) {
          this.removeAt(i);
          break;
        }
      }
    }

    const group = new THREE.Group();
    let itemMesh: THREE.Mesh;

    if (def.isBlock && def.faces && !def.cross && !def.torch) {
      const geo = this.getOrCreateDropBlockGeo(id);
      const mat = def.transparent || def.cutout ? this.dropBlockCutoutMat : this.dropBlockOpaqueMat;
      itemMesh = new THREE.Mesh(geo, mat);
    } else {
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
    this.items.push({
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

  update(ctx: DropUpdateContext): void {
    const { dt, world, fluids, playerX, playerY, playerZ, inventory } = ctx;
    let feed = ctx.pickupFeed;
    let feedChanged = false;

    if (feed.length > 0) {
      for (let i = feed.length - 1; i >= 0; i--) {
        feed[i].ttl -= dt;
        if (feed[i].ttl <= 0) {
          feed.splice(i, 1);
          feedChanged = true;
        }
      }
    }

    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      d.age += dt;

      if (d.pickingUp) {
        const arc = stepDropPickupAnimation(
          {
            startX: d.pickupStartX,
            startY: d.pickupStartY,
            startZ: d.pickupStartZ,
            progress: d.pickupProgress,
          },
          playerX,
          playerY,
          playerZ,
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
          const result = addItemToInventoryDetailed(inventory, d.id, d.count);
          if (result.added > 0) {
            if (d.id === BlockId.Diamond) {
              ctx.onDiamondPickedUp();
            }
            let touchedHotbar = false;
            for (const slotIdx of result.affectedSlots) {
              if (slotIdx >= 0 && slotIdx < HOTBAR_SIZE) {
                ctx.hotbarPulseTokens[slotIdx]++;
                touchedHotbar = true;
              }
            }
            if (!touchedHotbar && result.affectedSlots.length > 0) {
              ctx.onBackpackPulse();
            }
            feed = recordPickupFeedItem(
              feed,
              d.id,
              result.added,
              result.affectedSlots,
              ctx.allocatePickupUid(),
              HOTBAR_SIZE,
            );
            ctx.onPickupFeedUpdated(feed);
            ctx.onPlayPickupSound();
            ctx.onHeldViewmodelChanged();
          }
          if (result.added < d.count) {
            // Inventory filled up mid-pickup: leave remainder on the ground
            d.count -= result.added;
            d.pickingUp = false;
            d.pickupProgress = 0;
            d.itemMesh.scale.setScalar(1);
            d.shadowMesh.scale.setScalar(1);
            d.shadowMesh.visible = true;
            ctx.onHudDirty();
            continue;
          }
          this.removeAt(i);
          ctx.onHudDirty();
        }
        continue;
      }

      const dropBlock = world.getBlock(Math.floor(d.x), Math.floor(d.y + 0.14), Math.floor(d.z));
      if (dropBlock === BlockId.Lava) {
        if (isLavaProofItem(d.id)) {
          // Netherite tools, armor, ingots, scrap & Ancient Debris float safely in lava
          d.vy = Math.max(d.vy, 1.8);
        } else {
          ctx.onSpawnLavaParticles(d.x, d.y + 0.25, d.z);
          ctx.onPlaySteamHiss();
          this.removeAt(i);
          continue;
        }
      }
      if (dropBlock === BlockId.Water) {
        const dropFlow = fluids.computeFlowVector(world, d.x, d.y + 0.14, d.z);
        d.vx += (dropFlow.vx - d.vx) * Math.min(1, dt * 6);
        d.vz += (dropFlow.vz - d.vz) * Math.min(1, dt * 6);
        d.vy += (dropFlow.vy * 0.5 + 1.4 - d.vy) * Math.min(1, dt * 5);
      } else {
        d.vy -= 18 * dt;
      }

      // Horizontal toss & water-stream physics with block bounce
      const nx = d.x + d.vx * dt;
      if (!isBlockSolid(world.getBlock(Math.floor(nx), Math.floor(d.y + 0.18), Math.floor(d.z)))) {
        d.x = nx;
      } else {
        d.vx *= -0.35;
      }
      const nz = d.z + d.vz * dt;
      if (!isBlockSolid(world.getBlock(Math.floor(d.x), Math.floor(d.y + 0.18), Math.floor(nz)))) {
        d.z = nz;
      } else {
        d.vz *= -0.35;
      }

      const ny = d.y + d.vy * dt;
      if (d.vy <= 0 && isBlockSolid(world.getBlock(Math.floor(d.x), Math.floor(ny), Math.floor(d.z)))) {
        d.y = Math.floor(ny) + 1.0;
        d.vy = 0;
        const drag = Math.exp(-8 * dt);
        d.vx *= drag;
        d.vz *= drag;
      } else {
        d.y = Math.max(1, ny);
      }

      // Trigger smooth 3D magnetic pickup animation using squared distance
      const dx = playerX - d.x;
      const dy = playerY + 0.9 - d.y;
      const dz = playerZ - d.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (
        distSq < PICKUP_MAGNET_RADIUS_SQ &&
        d.age > d.pickupDelay &&
        canAcceptItemInInventory(inventory, d.id)
      ) {
        d.pickingUp = true;
        d.pickupProgress = 0;
        d.pickupStartX = d.x;
        d.pickupStartY = d.y;
        d.pickupStartZ = d.z;
        continue;
      }

      if (d.age > 90) {
        this.removeAt(i);
        continue;
      }

      d.spinAngle += 2.4 * dt;
      d.group.position.set(d.x, d.y, d.z);
      d.itemMesh.position.y = 0.24 + Math.sin(d.age * 4) * 0.08;
      d.itemMesh.rotation.y = d.spinAngle;

      // Project contact shadow onto the nearest solid surface below the drop
      const gx = Math.floor(d.x);
      const gz = Math.floor(d.z);
      const startGy = Math.floor(d.y - 0.01);
      let groundY: number | null = null;
      for (let sy = startGy; sy >= Math.max(0, startGy - 4); sy--) {
        if (isBlockSolid(world.getBlock(gx, sy, gz))) {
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
      ctx.onHudDirty();
    }
  }

  removeAt(idx: number): void {
    const [d] = this.items.splice(idx, 1);
    if (!d) return;
    this.scene.remove(d.group);
    if (d.ownsGeometry) {
      d.itemMesh.geometry.dispose();
    }
    if (d.ownsMaterial) {
      (d.itemMesh.material as THREE.Material).dispose();
    }
  }

  clear(): void {
    while (this.items.length > 0) {
      this.removeAt(this.items.length - 1);
    }
  }

  dispose(): void {
    this.clear();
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
  }
}
