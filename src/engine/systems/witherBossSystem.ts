import * as THREE from 'three/webgpu';
import { BlockId } from '../../game/blocks';
import {
  WITHER_DEFEAT_REWARDS,
  WITHER_EFFECT_DURATION_SEC,
  detectWitherSummonStructure,
  type WitherSummonMatch,
} from '../../game/witherBoss';

let sharedArmorGeo: THREE.IcosahedronGeometry | null = null;
let sharedArmorMat: THREE.MeshBasicMaterial | null = null;

/**
 * Creates a lightweight shared wireframe/aura armor shell for Wither Boss Phase 2 (<50% HP).
 * Uses MeshBasicMaterial so it renders crisply on both WebGPU and SwiftShader WebGL2
 * with zero extra texture allocations or per-frame GC.
 */
export function createWitherArmorShieldMesh(): THREE.Mesh {
  if (!sharedArmorGeo) {
    sharedArmorGeo = new THREE.IcosahedronGeometry(1.55, 1);
  }
  if (!sharedArmorMat) {
    sharedArmorMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      wireframe: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
  }
  const mesh = new THREE.Mesh(sharedArmorGeo, sharedArmorMat);
  mesh.position.set(0, 1.55, 0);
  mesh.visible = false;
  return mesh;
}

/**
 * Checks whether placing a Wither Skeleton Skull at (x, y, z) completes a valid Wither summoning ritual.
 */
export function tryConsumeWitherSummonRitual(
  getBlock: (x: number, y: number, z: number) => BlockId,
  setBlock: (x: number, y: number, z: number, id: BlockId) => boolean,
  x: number,
  y: number,
  z: number,
): WitherSummonMatch | null {
  const match = detectWitherSummonStructure(getBlock, x, y, z);
  if (!match) return null;
  for (const pos of match.blocksToClear) {
    setBlock(pos.x, pos.y, pos.z, BlockId.Air);
  }
  return match;
}

export { WITHER_DEFEAT_REWARDS, WITHER_EFFECT_DURATION_SEC };
