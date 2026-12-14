import * as THREE from 'three/webgpu';
import { BlockId } from '../../game/blocks';
import { getBlockEmission, getBlockLightColorHex } from '../../game/lighting';
import { computeHandheldLightSpec } from '../../game/neoRemaster';
import type { VoxelWorld } from '../../game/world';

export interface BlastMobLike {
  x: number;
  y: number;
  z: number;
}

export interface ExplosionDetonateContext<TMob extends BlastMobLike> {
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  world: VoxelWorld;
  mobs: TMob[];
  player: { x: number; y: number; z: number };
  onPlayExplosion: () => void;
  onAddCameraTrauma: (amount: number) => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onEmitSmokeBurst: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onChainIgniteTnt: (bx: number, by: number, bz: number, fuseSeconds: number) => void;
  onSettleGravityColumn: (bx: number, startY: number, bz: number) => void;
  onDamageMob: (mob: TMob, amount: number, fromX: number, fromZ: number) => void;
  onDamagePlayer: (amount: number) => void;
}

export interface DynamicLightUpdateContext {
  dt: number;
  nowMs: number;
  activePlay: boolean;
  heldMainId: BlockId | null;
  heldOffhandId: BlockId | null;
  player: { x: number; y: number; z: number };
  world: VoxelWorld;
  torchLight: THREE.PointLight;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
}

/**
 * Handles TNT/Creeper explosion cratering, chain-reaction TNT ignition, blast damage,
 * and dynamic held/nearby RGB colored point-light tracking (torches, lanterns, sea lanterns,
 * beacons, portals, amethyst, redstone, campfires) with allocation-free vector reuse.
 */
export class ExplosionLightSystem {
  private torchScanTimer = 0;
  private hasNearbyLight = false;
  private nearbyLightBlockId: BlockId = BlockId.Torch;
  private readonly nearbyLightPos = new THREE.Vector3();

  resetLightCache(): void {
    this.torchScanTimer = 0;
    this.hasNearbyLight = false;
    this.nearbyLightBlockId = BlockId.Torch;
  }

  detonate<TMob extends BlastMobLike>(ctx: ExplosionDetonateContext<TMob>): number {
    const { cx, cy, cz, radius, world, mobs, player } = ctx;
    ctx.onPlayExplosion();
    ctx.onAddCameraTrauma(0.72);
    ctx.onSpawnParticles(cx, cy, cz, '#ff9d2e', 28);
    ctx.onEmitSmokeBurst(cx, cy, cz, '#555555', 22);

    const r = Math.ceil(radius);
    const affectedColumns = new Set<string>();
    let blocksDestroyed = 0;

    for (let dy = -r; dy <= r; dy++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.hypot(dx, dy, dz) <= radius) {
            const bx = Math.floor(cx) + dx;
            const by = Math.floor(cy) + dy;
            const bz = Math.floor(cz) + dz;
            const id = world.getBlock(bx, by, bz);
            if (id === BlockId.TNT) {
              ctx.onChainIgniteTnt(bx, by, bz, 0.55 + Math.random() * 0.35);
            } else if (
              id !== BlockId.Air &&
              id !== BlockId.Bedrock &&
              id !== BlockId.Obsidian &&
              id !== BlockId.Water
            ) {
              world.setBlock(bx, by, bz, BlockId.Air);
              affectedColumns.add(`${bx},${bz}`);
              blocksDestroyed++;
            }
          }
        }
      }
    }

    for (const col of affectedColumns) {
      const [bxStr, bzStr] = col.split(',');
      ctx.onSettleGravityColumn(Number(bxStr), Math.max(2, Math.floor(cy) - r), Number(bzStr));
    }

    for (const m of [...mobs]) {
      const d = Math.hypot(m.x - cx, m.y - cy, m.z - cz);
      if (d < radius + 1.8) {
        const dmg = Math.max(4, Math.round((1 - d / (radius + 2.2)) * 18));
        ctx.onDamageMob(m, dmg, cx, cz);
      }
    }

    const pDist = Math.hypot(player.x - cx, player.y - cy, player.z - cz);
    if (pDist < radius + 1.4) {
      ctx.onDamagePlayer(Math.max(2, Math.round((1 - pDist / (radius + 1.8)) * 10)));
    }

    return blocksDestroyed;
  }

  updateDynamicLight(ctx: DynamicLightUpdateContext): string {
    const { dt, nowMs, activePlay, heldMainId, heldOffhandId, player, world, torchLight } = ctx;
    const heldSpec = computeHandheldLightSpec(heldMainId, heldOffhandId, nowMs * 0.001);

    // Periodically scan for the nearest placed emissive block within 6 blocks
    this.torchScanTimer -= dt;
    if (this.torchScanTimer <= 0) {
      this.torchScanTimer = 0.32;
      const px = Math.floor(player.x);
      const py = Math.floor(player.y + 1);
      const pz = Math.floor(player.z);
      let bestDistSq = 64;
      let found = false;
      let bestX = 0;
      let bestY = 0;
      let bestZ = 0;
      let bestId: BlockId = BlockId.Torch;

      for (let dy = -3; dy <= 3; dy++) {
        for (let dz = -6; dz <= 6; dz++) {
          for (let dx = -6; dx <= 6; dx++) {
            const id = world.getBlock(px + dx, py + dy, pz + dz);
            if (getBlockEmission(id) >= 7) {
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < bestDistSq) {
                bestDistSq = d2;
                bestX = px + dx + 0.5;
                bestY = py + dy + 0.72;
                bestZ = pz + dz + 0.5;
                bestId = id;
                found = true;
              }
            }
          }
        }
      }

      this.hasNearbyLight = found;
      if (found) {
        this.nearbyLightPos.set(bestX, bestY, bestZ);
        this.nearbyLightBlockId = bestId;
      }
    }

    const isFlameSource =
      this.nearbyLightBlockId === BlockId.Torch ||
      this.nearbyLightBlockId === BlockId.Campfire ||
      this.nearbyLightBlockId === BlockId.Lava;
    const flicker = isFlameSource ? 1 + Math.sin(nowMs * 0.014) * 0.08 : 1 + Math.sin(nowMs * 0.005) * 0.03;

    if (heldSpec.active && activePlay) {
      torchLight.position.set(player.x, player.y + 1.55, player.z);
      torchLight.color.setHex(heldSpec.colorHex);
      torchLight.distance = heldSpec.distance;
      torchLight.intensity = heldSpec.intensity;
      return heldSpec.labelRu;
    } else if (this.hasNearbyLight) {
      const lightHex = getBlockLightColorHex(this.nearbyLightBlockId);
      const em = getBlockEmission(this.nearbyLightBlockId);
      torchLight.position.copy(this.nearbyLightPos);
      torchLight.color.setHex(lightHex);
      torchLight.distance = Math.max(9, em * 1.12);
      torchLight.intensity = (1.6 + (em / 15) * 1.45) * flicker;
      if (isFlameSource && Math.random() < dt * 4.5) {
        ctx.onSpawnParticles(
          this.nearbyLightPos.x,
          this.nearbyLightPos.y + 0.08,
          this.nearbyLightPos.z,
          Math.random() > 0.35 ? '#ffb838' : '#777777',
          1,
        );
      }
      return '';
    } else {
      torchLight.intensity = THREE.MathUtils.damp(torchLight.intensity, 0, 8, dt);
      return '';
    }
  }
}
