/**
 * Refactored pure chunk streaming & performance budget planner extracted from MinecraftEngine.
 * Balances high-radius WebGPU desktop streaming against responsive software-WebGL2 (SwiftShader) budgets
 * without removing any gameplay content (dungeons, bosses, quests, or brewing stations).
 */

export interface ChunkStreamingProfile {
  maxActiveRadius: number;
  maxNewChunksPerFrame: number;
  maxMeshesPerFrame: number;
  lodEnabled: boolean;
  maxParticlesPerBurst: number;
}

export interface ChunkPriorityEntry {
  cx: number;
  cz: number;
  distSq: number;
  inViewCone: boolean;
}

/**
 * Resolves balanced streaming & rendering budgets for both desktop WebGPU and SwiftShader cloud browsers.
 */
export function resolveChunkStreamingProfile(params: {
  renderDistance: number;
  isSoftwareGl: boolean;
  isWebGpu: boolean;
  lowEndDevice: boolean;
}): ChunkStreamingProfile {
  const clampedDist = Math.max(2, Math.min(32, Math.round(params.renderDistance)));

  if (params.isSoftwareGl) {
    return {
      maxActiveRadius: Math.min(clampedDist, 4),
      maxNewChunksPerFrame: 2,
      maxMeshesPerFrame: 2,
      lodEnabled: false,
      maxParticlesPerBurst: 8,
    };
  }

  if (params.lowEndDevice) {
    return {
      maxActiveRadius: Math.min(clampedDist, 6),
      maxNewChunksPerFrame: 3,
      maxMeshesPerFrame: 4,
      lodEnabled: clampedDist >= 6,
      maxParticlesPerBurst: 12,
    };
  }

  if (params.isWebGpu) {
    return {
      maxActiveRadius: clampedDist,
      maxNewChunksPerFrame: 8,
      maxMeshesPerFrame: 8,
      lodEnabled: true,
      maxParticlesPerBurst: 28,
    };
  }

  return {
    maxActiveRadius: Math.min(clampedDist, 14),
    maxNewChunksPerFrame: 5,
    maxMeshesPerFrame: 6,
    lodEnabled: clampedDist >= 8,
    maxParticlesPerBurst: 20,
  };
}

/**
 * Orders candidate chunk coordinates around the player by proximity and camera look direction,
 * prioritizing immediate nearby chunks (distSq <= 2) first, then frustum-facing chunks.
 */
export function planChunkStreamingOrder(
  centerCx: number,
  centerCz: number,
  radius: number,
  lookDirX: number,
  lookDirZ: number,
): ChunkPriorityEntry[] {
  const safeR = Math.max(1, Math.min(24, Math.floor(radius)));
  const lookLen = Math.hypot(lookDirX, lookDirZ);
  const nx = lookLen > 1e-4 ? lookDirX / lookLen : 0;
  const nz = lookLen > 1e-4 ? lookDirZ / lookLen : -1;
  const rSq = safeR * safeR + 1;
  const list: ChunkPriorityEntry[] = [];

  for (let dz = -safeR; dz <= safeR; dz++) {
    for (let dx = -safeR; dx <= safeR; dx++) {
      const distSq = dx * dx + dz * dz;
      if (distSq > rSq) continue;
      let inViewCone = true;
      if (distSq > 2) {
        const len = Math.sqrt(distSq);
        const dot = (dx / len) * nx + (dz / len) * nz;
        inViewCone = dot >= -0.15;
      }
      list.push({ cx: centerCx + dx, cz: centerCz + dz, distSq, inViewCone });
    }
  }

  list.sort((a, b) => {
    const aImmediate = a.distSq <= 2 ? 0 : 1;
    const bImmediate = b.distSq <= 2 ? 0 : 1;
    if (aImmediate !== bImmediate) return aImmediate - bImmediate;
    if (a.inViewCone !== b.inViewCone) return a.inViewCone ? -1 : 1;
    return a.distSq - b.distSq;
  });

  return list;
}
