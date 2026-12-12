import * as THREE from 'three/webgpu';
import {
  buildChunkMeshBuffersFromWorld,
  type ChunkMeshExtraContext,
  type ChunkMeshSnapshot,
  extractChunkMeshSnapshot,
  type SerializableChunkMeshes,
  type SerializableGeometryBuffers,
} from '../game/chunkMesherCore';
import type { VoxelWorld } from '../game/world';

export {
  extractChunkMeshSnapshot,
  type ChunkMeshExtraContext,
  type ChunkMeshSnapshot,
  type SerializableChunkMeshes,
  type SerializableGeometryBuffers,
};

export interface ChunkMeshes {
  opaque: THREE.BufferGeometry | null;
  cutout: THREE.BufferGeometry | null;
  water: THREE.BufferGeometry | null;
}

/**
 * Hydrates transferable typed-array geometry buffers (from either the Web Worker pool or synchronous mesher)
 * into Three.js BufferGeometries with O(1) analytical bounding boxes & spheres (zero vertex rescan).
 */
export function hydrateGeometryBuffers(buf: SerializableGeometryBuffers | null): THREE.BufferGeometry | null {
  if (!buf || buf.indices.length === 0 || buf.positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  if (buf.tileRects) {
    geo.setAttribute('aTileRect', new THREE.BufferAttribute(buf.tileRects, 4));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(buf.colors, 3));
  if (buf.sways) {
    geo.setAttribute('aSway', new THREE.BufferAttribute(buf.sways, 1));
  }
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));

  if (buf.bounds) {
    const b = buf.bounds;
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(b.minX, b.minY, b.minZ),
      new THREE.Vector3(b.maxX, b.maxY, b.maxZ),
    );
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(b.centerX, b.centerY, b.centerZ),
      b.radius,
    );
  }
  return geo;
}

export function hydrateChunkMeshes(buffers: SerializableChunkMeshes): ChunkMeshes {
  return {
    opaque: hydrateGeometryBuffers(buffers.opaque),
    cutout: hydrateGeometryBuffers(buffers.cutout),
    water: hydrateGeometryBuffers(buffers.water),
  };
}

/**
 * Synchronous greedy chunk meshing path used for urgent player block edits, initial 5x5 spawn,
 * chunks with dynamic redstone/fluid states, and non-worker fallback environments.
 */
export function buildChunkGeometry(
  world: VoxelWorld,
  cx: number,
  cz: number,
  extra?: ChunkMeshExtraContext,
): ChunkMeshes {
  return hydrateChunkMeshes(buildChunkMeshBuffersFromWorld(world, cx, cz, extra));
}
