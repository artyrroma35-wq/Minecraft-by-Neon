import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  dot,
  float,
  length,
  max,
  min,
  mix,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  select,
  smoothstep,
  sub,
  uniform,
  vec3,
  vertexColor,
} from 'three/tsl';
import type { DimensionId } from '../game/dimensions';
import {
  buildLodRingBuffers,
  computeLodRingPlan,
  type LodGeometryBufferData,
  type LodRingBufferData,
  type LodRingSpec,
  type LodTerrainSampler,
} from '../game/distantHorizons';
import type { WorldWorkerConfig } from '../game/world';
import type { ChunkWorkerManager } from './ChunkWorkerManager';

interface LodRingMeshes {
  opaqueMesh?: THREE.Mesh;
  waterMesh?: THREE.Mesh;
  triangles: number;
}

export interface DistantHorizonsUniforms {
  uVibrantStrength: ReturnType<typeof uniform<'float'>>;
  uSkyBounce: ReturnType<typeof uniform<'float'>>;
  uAerialScatter: ReturnType<typeof uniform<'float'>>;
  uWaterReflection: ReturnType<typeof uniform<'float'>>;
  uUnderwater: ReturnType<typeof uniform<'float'>>;
  uWaterLevel: ReturnType<typeof uniform<'float'>>;
  uWaterTime: ReturnType<typeof uniform<'float'>>;
  uSunDir: ReturnType<typeof uniform<'vec3'>>;
  uSkyZenithColor: ReturnType<typeof uniform<'color'>>;
  uSkyHorizonColor: ReturnType<typeof uniform<'color'>>;
  uSunGlowColor: ReturnType<typeof uniform<'color'>>;
}

function createThreeGeometryFromLodBuffer(
  data: LodGeometryBufferData,
  alreadyOwned = false,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(alreadyOwned ? data.positions : data.positions.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(alreadyOwned ? data.normals : data.normals.slice(), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(alreadyOwned ? data.colors : data.colors.slice(), 3));
  geo.setIndex(new THREE.BufferAttribute(alreadyOwned ? data.indices : data.indices.slice(), 1));

  const minV = new THREE.Vector3(data.minX, data.minY, data.minZ);
  const maxV = new THREE.Vector3(data.maxX, data.maxY, data.maxZ);
  geo.boundingBox = new THREE.Box3(minV, maxV);
  const center = minV.clone().add(maxV).multiplyScalar(0.5);
  const radius = center.distanceTo(maxV);
  geo.boundingSphere = new THREE.Sphere(center, radius);
  return geo;
}

/**
 * WebGPU/WebGL2 TSL Distant Horizons Multi-Ring LOD Terrain Renderer.
 */
export class DistantHorizonsSystem {
  readonly group = new THREE.Group();
  private readonly opaqueMat: THREE.MeshLambertNodeMaterial;
  private readonly waterMat: THREE.MeshLambertNodeMaterial;
  private readonly rings = new Map<number, LodRingMeshes>();
  private readonly pendingSpecs: LodRingSpec[] = [];

  private anchorChunkX = 999999;
  private anchorChunkZ = 999999;
  private lastRenderDistance = -1;
  private lastNearRadius = -1;
  private lastDimension: DimensionId | null = null;
  private lastSeed = '';
  private lastPreset = '';
  private activeWorkerLodGen = 0;
  private workerPendingRings = 0;
  private readonly uLodFadeStart = uniform(128.0);
  private readonly uLodFadeEnd = uniform(320.0);

  constructor(scene: THREE.Scene, uniforms: DistantHorizonsUniforms) {
    // 1. Lightweight Lambert LOD terrain with TSL Sky-Bounce GI + Aerial Mie perspective
    this.opaqueMat = new THREE.MeshLambertNodeMaterial({
      vertexColors: false,
    });
    const baseCol = vertexColor().rgb;
    const sunDot = dot(normalWorld, uniforms.uSunDir);
    const shadowZone = clamp(float(1.0).sub(max(sunDot, 0.0)), 0.0, 1.0);
    const upMask = smoothstep(-0.2, 0.85, normalWorld.y);
    const aboveWater = select(uniforms.uUnderwater.lessThan(0.5), float(1.0), float(0.0));
    const skyBounceEmissive = baseCol
      .mul(uniforms.uSkyZenithColor)
      .mul(upMask)
      .mul(shadowZone)
      .mul(0.09)
      .mul(uniforms.uSkyBounce)
      .mul(aboveWater);

    const toFrag = sub(positionWorld, cameraPosition);
    const dist = length(toFrag);
    const aerialDist = smoothstep(this.uLodFadeStart, this.uLodFadeEnd, dist);
    const sunFwd = pow(max(dot(toFrag.div(max(dist, 0.001)), uniforms.uSunDir), 0.0), 4.0).mul(
      smoothstep(-0.06, 0.35, uniforms.uSunDir.y),
    );
    const skyTint = mix(uniforms.uSkyHorizonColor.rgb, uniforms.uSkyZenithColor.rgb, 0.12);
    const aerialCol = mix(skyTint, uniforms.uSunGlowColor.rgb, clamp(sunFwd.mul(0.42), 0.0, 0.52));
    const aerialAmt = clamp(
      aerialDist.mul(0.68).add(sunFwd.mul(aerialDist).mul(0.14)).mul(max(uniforms.uAerialScatter, float(0.75))),
      0.0,
      0.86,
    ).mul(aboveWater);

    // Subtle cool sky-tinted cliff lift keeps far mountain silhouettes clean and natural
    const cliffLift = baseCol.mul(shadowZone).mul(mix(vec3(0.18), uniforms.uSkyZenithColor.rgb.mul(0.38), 0.42)).mul(aboveWater);
    this.opaqueMat.colorNode = mix(baseCol, aerialCol, aerialAmt);
    this.opaqueMat.emissiveNode = skyBounceEmissive.add(cliffLift).add(aerialCol.mul(aerialAmt).mul(0.28));

    // 2. Lightweight Reflective Horizon Water / Nether Lava
    this.waterMat = new THREE.MeshLambertNodeMaterial({
      vertexColors: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const waterBase = vertexColor().rgb;
    const isLavaLod = waterBase.r.greaterThan(0.6).and(waterBase.b.lessThan(0.12));
    const waterToCam = sub(cameraPosition, positionWorld);
    const waterDist = length(waterToCam);
    const viewV = normalize(waterToCam);
    const nDotV = clamp(abs(viewV.y), 0.0, 1.0);
    const schlick = clamp(
      float(0.02).add(pow(float(1.0).sub(nDotV), 5.0).mul(0.96)).mul(max(uniforms.uWaterReflection, float(0.65))),
      0.05,
      0.78,
    );
    const reflSky = min(
      mix(
        uniforms.uSkyHorizonColor.rgb,
        uniforms.uSkyZenithColor.rgb,
        pow(nDotV, 0.56),
      ),
      vec3(0.95),
    );
    const waterHorizonFade = smoothstep(this.uLodFadeStart, this.uLodFadeEnd, waterDist).mul(0.7).mul(aboveWater);
    const reflectedWater = mix(mix(waterBase, reflSky, schlick), uniforms.uSkyHorizonColor.rgb, waterHorizonFade);
    this.waterMat.colorNode = select(isLavaLod, waterBase, reflectedWater);
    this.waterMat.emissiveNode = select(isLavaLod, waterBase.mul(1.15), uniforms.uSkyHorizonColor.rgb.mul(waterHorizonFade).mul(0.22));

    scene.add(this.group);
  }

  update(
    world: LodTerrainSampler & { seed: string; getWorkerConfig?: () => WorldWorkerConfig },
    playerChunkX: number,
    playerChunkZ: number,
    renderDistanceChunks: number,
    nearDetailRadius: number,
    workers?: ChunkWorkerManager,
  ): void {
    const currentPreset = world.worldPreset ?? 'default';
    // Keep atmospheric horizon haze synced cleanly from near honest chunks out to 512 chunks (8,192m)
    const horizonBlocks = renderDistanceChunks * 16;
    const nearEdgeBlocks = Math.max(48, (nearDetailRadius - 1.5) * 16);
    this.uLodFadeStart.value = Math.max(nearEdgeBlocks, horizonBlocks * 0.22);
    this.uLodFadeEnd.value = Math.max(this.uLodFadeStart.value + 96, horizonBlocks * 0.98);

    // Always drain any completed off-thread LOD rings first (<0.2ms per ring)
    if (workers?.isAvailable) {
      this.drainWorkerRings(workers);
    }

    const movedChunks = Math.max(
      Math.abs(playerChunkX - this.anchorChunkX),
      Math.abs(playerChunkZ - this.anchorChunkZ),
    );
    const moveThreshold = renderDistanceChunks > 64 ? 2 : 1;
    const needsReplan =
      world.dimension !== this.lastDimension ||
      world.seed !== this.lastSeed ||
      currentPreset !== this.lastPreset ||
      renderDistanceChunks !== this.lastRenderDistance ||
      nearDetailRadius !== this.lastNearRadius ||
      movedChunks >= moveThreshold;

    if (needsReplan) {
      this.lastDimension = world.dimension;
      this.lastSeed = world.seed;
      this.lastPreset = currentPreset;
      this.lastRenderDistance = renderDistanceChunks;
      this.lastNearRadius = nearDetailRadius;
      this.anchorChunkX = playerChunkX;
      this.anchorChunkZ = playerChunkZ;

      const plan =
        world.dimension === 'overworld' && currentPreset === 'skyblock'
          ? []
          : computeLodRingPlan(renderDistanceChunks, nearDetailRadius);
      this.pendingSpecs.length = 0;

      for (const [ringIdx, rec] of this.rings.entries()) {
        if (ringIdx >= plan.length) {
          this.disposeRing(rec);
          this.rings.delete(ringIdx);
        }
      }

      const workerCfg = workers?.isAvailable && world.getWorkerConfig ? world.getWorkerConfig() : null;
      if (workerCfg && workers) {
        const gen = workers.invalidateLodJobs();
        this.activeWorkerLodGen = gen;
        this.workerPendingRings = plan.length;
        // Dispatch ALL Ultra-Horizon rings simultaneously across all CPU cores!
        for (let i = 0; i < plan.length; i++) {
          workers.enqueueLodRing(workerCfg, this.anchorChunkX, this.anchorChunkZ, plan[i], gen);
        }
        return;
      }

      this.workerPendingRings = 0;
      for (let i = 0; i < plan.length; i++) {
        this.pendingSpecs.push(plan[i]);
      }
    }

    if (this.pendingSpecs.length === 0) return;

    // Sync fallback only when Web Workers are unavailable (e.g. Node unit tests)
    const nextSpec = this.pendingSpecs.shift()!;
    const built = buildLodRingBuffers(world, this.anchorChunkX, this.anchorChunkZ, nextSpec, {
      circularInnerMask: true,
    });
    this.attachBuiltRing(nextSpec.ringIndex, built, false);
  }

  /**
   * Attaches any finished off-thread LOD rings (safe to call even while paused so background updates live).
   */
  drainWorkerRings(workers: ChunkWorkerManager): number {
    const ready = workers.drainCompletedLodRings();
    let attached = 0;
    for (let i = 0; i < ready.length; i++) {
      const job = ready[i];
      if (job.generation !== this.activeWorkerLodGen) continue;
      this.attachBuiltRing(job.ringIndex, job.built, true);
      if (this.workerPendingRings > 0) this.workerPendingRings--;
      attached++;
    }
    return attached;
  }

  private attachBuiltRing(ringIndex: number, built: LodRingBufferData, alreadyOwned: boolean): void {
    const old = this.rings.get(ringIndex);
    if (old) {
      this.disposeRing(old);
    }

    const rec: LodRingMeshes = { triangles: 0 };
    if (built.opaque) {
      const geo = createThreeGeometryFromLodBuffer(built.opaque, alreadyOwned);
      const mesh = new THREE.Mesh(geo, this.opaqueMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
      rec.opaqueMesh = mesh;
      rec.triangles += built.opaque.indexCount / 3;
    }
    if (built.water) {
      const geo = createThreeGeometryFromLodBuffer(built.water, alreadyOwned);
      const mesh = new THREE.Mesh(geo, this.waterMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 1;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
      rec.waterMesh = mesh;
      rec.triangles += built.water.indexCount / 3;
    }
    this.rings.set(ringIndex, rec);
  }

  getStats(): { ringCount: number; drawCalls: number; triangles: number; pendingRings: number } {
    let drawCalls = 0;
    let triangles = 0;
    for (const rec of this.rings.values()) {
      if (rec.opaqueMesh) drawCalls++;
      if (rec.waterMesh) drawCalls++;
      triangles += rec.triangles;
    }
    return {
      ringCount: this.rings.size,
      drawCalls,
      triangles,
      pendingRings: this.pendingSpecs.length + this.workerPendingRings,
    };
  }

  clear(): void {
    for (const rec of this.rings.values()) {
      this.disposeRing(rec);
    }
    this.rings.clear();
    this.pendingSpecs.length = 0;
    this.workerPendingRings = 0;
    this.anchorChunkX = 999999;
    this.anchorChunkZ = 999999;
    this.lastRenderDistance = -1;
  }

  private disposeRing(rec: LodRingMeshes): void {
    if (rec.opaqueMesh) {
      this.group.remove(rec.opaqueMesh);
      rec.opaqueMesh.geometry.dispose();
    }
    if (rec.waterMesh) {
      this.group.remove(rec.waterMesh);
      rec.waterMesh.geometry.dispose();
    }
  }

  dispose(): void {
    this.clear();
    this.opaqueMat.dispose();
    this.waterMat.dispose();
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
