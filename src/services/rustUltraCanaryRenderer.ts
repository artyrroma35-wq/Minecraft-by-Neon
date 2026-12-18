/**
 * Pure-Rust Direct-GPU WebGL2 Renderer & 32-bit Float Rust DSP Audio Streamer
 * for Rust Ultra Canary v1.1.
 *
 * Reads vertex, index, water, mob, wireframe, MVP matrix, and sky uniform buffers
 * directly from `mc_canary.wasm` linear memory with ZERO Three.js overhead.
 */

import type { RustCanaryKernel } from './rustCanaryWasm';

const GPU_VERTEX_FLOATS = 11; // [x, y, z, nx, ny, nz, r, g, b, ao, block_id]
const GPU_VERTEX_STRIDE = GPU_VERTEX_FLOATS * 4; // 44 bytes

export interface RustWebGlFrameStats {
  fps: number;
  terrainTriangles: number;
  waterTriangles: number;
  mobTriangles: number;
  totalTriangles: number;
  chunksLoaded: number;
  mobsActive: number;
  wasmMemoryMb: number;
  ticks: number;
  blocksMined: number;
  blocksPlaced: number;
  pos: { x: number; y: number; z: number };
  timeOfDay: number;
  selectedSlot: number;
  creative: boolean;
  flying: boolean;
  screen: number;
}

const SKY_VERT_SRC = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = pos;
  gl_Position = vec4(pos * 2.0 - 1.0, 0.9999, 1.0);
}
`;

const SKY_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uSunDir;
uniform float uDaylight;
uniform float uUnderwater;
uniform float uTime;
out vec4 fragColor;

void main() {
  float h = clamp(vUv.y, 0.0, 1.0);
  float curve = pow(h, 0.62);
  vec3 col = mix(uSkyHorizon, uSkyTop, curve);

  // Subtle voxel cloud bands near upper horizon
  float cloudMask = smoothstep(0.42, 0.68, h) * (1.0 - smoothstep(0.75, 0.95, h));
  vec2 cUv = vec2(vUv.x * 10.0 + uTime * 0.015, vUv.y * 14.0);
  vec2 cell = floor(cUv);
  float hash = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  float cloud = step(0.76, hash) * cloudMask * 0.24 * uDaylight;
  col = mix(col, vec3(0.98, 0.97, 0.94), cloud);

  // Crisp Minecraft sun glow near horizon/sky
  vec2 sunUv = vec2(0.5 + uSunDir.x * 0.32, clamp(0.35 + uSunDir.y * 0.5, 0.12, 0.92));
  vec2 d = abs(vUv - sunUv) * vec2(1.75, 1.0);
  float squareSun = step(max(d.x, d.y), 0.042);
  float sunHalo = exp(-length(d) * 7.5) * 0.35 * uDaylight;
  col += vec3(1.0, 0.92, 0.72) * (sunHalo + squareSun * 0.95);

  if (uUnderwater > 0.5) {
    col = mix(col, vec3(0.06, 0.22, 0.38), 0.78);
  }
  fragColor = vec4(col, 1.0);
}
`;

const VOXEL_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aAo;
layout(location = 4) in float aBlockId;

uniform mat4 uMvp;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uIsWater;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vAo;
out float vBlockId;
out float vCamDist;

void main() {
  vec3 pos = aPos;
  if (uIsWater > 0.5) {
    float wave = sin(pos.x * 0.9 + uTime * 2.4) * 0.045 + cos(pos.z * 1.1 - uTime * 1.9) * 0.035;
    pos.y += wave;
  }
  vWorldPos = pos;
  vNormal = aNormal;
  vColor = aColor;
  vAo = aAo;
  vBlockId = aBlockId;
  vCamDist = length(pos - uCamPos);
  gl_Position = uMvp * vec4(pos, 1.0);
}
`;

const VOXEL_FRAG_SRC = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vAo;
in float vBlockId;
in float vCamDist;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uDaylight;
uniform vec3 uSkyHorizon;
uniform float uFogDist;
uniform float uUnderwater;
uniform float uTime;
uniform float uIsWater;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 l = normalize(uSunDir);

  // Project voxel UV onto dominant face plane for crisp 16x16 Minecraft pixel grain
  vec2 faceUv;
  if (abs(n.y) > 0.5) {
    faceUv = vWorldPos.xz;
  } else if (abs(n.x) > 0.5) {
    faceUv = vWorldPos.zy;
  } else {
    faceUv = vWorldPos.xy;
  }
  vec2 texel = floor(faceUv * 16.0);
  float grain = (hash21(texel) - 0.5) * 0.11;

  vec3 baseCol = vColor;
  int bid = int(floor(vBlockId + 0.5));

  // Procedural grass side overhang & subtle mortar/bark accents for authentic voxel clarity
  if (bid == 1 && abs(n.y) < 0.5) {
    float localY = fract(vWorldPos.y);
    float edge = 0.74 + hash21(vec2(floor(faceUv.x * 16.0), 7.0)) * 0.12;
    if (localY > edge) {
      baseCol = vec3(0.41, 0.70, 0.25);
    }
  } else if (bid == 13 || bid == 14) {
    // Bricks / Planks crisp voxel seam lines
    vec2 cell = fract(faceUv * 4.0);
    float seam = step(0.08, cell.x) * step(0.08, cell.y);
    baseCol *= mix(0.84, 1.0, seam);
  }

  // Apply pixel grain on terrain blocks (skip mobs >= 200 for clean silhouette)
  if (bid < 200) {
    baseCol = clamp(baseCol + grain, 0.0, 1.0);
  }

  // Hemisphere + Directional sun shading + Baked Rust AO
  float ndotl = max(dot(n, l), 0.0);
  float hemi = n.y * 0.5 + 0.5;
  vec3 ambient = mix(vec3(0.24, 0.26, 0.32), vec3(0.56, 0.62, 0.70), hemi) * (0.45 + 0.55 * uDaylight);
  vec3 sunColor = mix(vec3(1.0, 0.62, 0.38), vec3(1.0, 0.97, 0.90), clamp(uSunDir.y * 1.4, 0.0, 1.0));
  vec3 lit = baseCol * (ambient + sunColor * ndotl * 0.82 * uDaylight) * vAo;

  // Emissive glowstone / lava boost
  if (bid == 16 || bid == 7) {
    lit = max(lit, baseCol * 1.15);
  }

  float alpha = 1.0;
  if (uIsWater > 0.5) {
    vec3 viewDir = normalize(uCamPos - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 3.2);
    vec3 halfVec = normalize(viewDir + l);
    float spec = pow(max(dot(vec3(0.0, 1.0, 0.0), halfVec), 0.0), 48.0) * 0.65 * uDaylight;
    float ripple = sin(floor(vWorldPos.x * 8.0) * 0.8 + uTime * 2.6) * cos(floor(vWorldPos.z * 8.0) * 0.8 - uTime * 2.1);
    vec3 waterTint = mix(vec3(0.11, 0.38, 0.68), uSkyHorizon, clamp(fresnel * 0.78 + 0.12, 0.0, 0.92));
    lit = waterTint + vec3(0.06, 0.10, 0.14) * ripple + sunColor * spec;
    alpha = clamp(0.70 + fresnel * 0.24, 0.68, 0.94);
  }

  // Distance fog blending seamlessly into Rust sky horizon
  float fogStart = max(12.0, uFogDist * 0.52);
  float fogEnd = max(fogStart + 10.0, uFogDist * 1.12);
  float fogFactor = clamp((vCamDist - fogStart) / (fogEnd - fogStart), 0.0, 1.0);
  fogFactor = fogFactor * fogFactor;
  vec3 finalCol = mix(lit, uSkyHorizon, fogFactor);

  if (uUnderwater > 0.5) {
    float uwFog = clamp(vCamDist / 24.0, 0.0, 0.88);
    finalCol = mix(finalCol * vec3(0.55, 0.82, 1.0), vec3(0.05, 0.20, 0.35), uwFog);
  }

  // Subtle gamma-crisp tone balance
  finalCol = pow(clamp(finalCol, 0.0, 1.0), vec3(0.95));
  fragColor = vec4(finalCol, alpha);
}
`;

const WIRE_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uMvp;
void main() {
  gl_Position = uMvp * vec4(aPos, 1.0);
}
`;

const WIRE_FRAG_SRC = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.98, 0.28, 0.22, 0.95);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 failed to create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown GLSL compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function linkProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('WebGL2 failed to create program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Unknown GLSL link error';
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

function configureVoxelVao(gl: WebGL2RenderingContext, vao: WebGLVertexArrayObject, vbo: WebGLBuffer): void {
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, GPU_VERTEX_STRIDE, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, GPU_VERTEX_STRIDE, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, GPU_VERTEX_STRIDE, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, GPU_VERTEX_STRIDE, 36);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4, 1, gl.FLOAT, false, GPU_VERTEX_STRIDE, 40);
  gl.bindVertexArray(null);
}

export class RustUltraCanaryRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly kernel: RustCanaryKernel;

  private readonly skyProg: WebGLProgram;
  private readonly skyVao: WebGLVertexArrayObject;
  private readonly skyLocs: {
    skyTop: WebGLUniformLocation | null;
    skyHorizon: WebGLUniformLocation | null;
    sunDir: WebGLUniformLocation | null;
    daylight: WebGLUniformLocation | null;
    underwater: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
  };

  private readonly voxelProg: WebGLProgram;
  private readonly voxelLocs: {
    mvp: WebGLUniformLocation | null;
    camPos: WebGLUniformLocation | null;
    sunDir: WebGLUniformLocation | null;
    daylight: WebGLUniformLocation | null;
    skyHorizon: WebGLUniformLocation | null;
    fogDist: WebGLUniformLocation | null;
    underwater: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    isWater: WebGLUniformLocation | null;
  };

  private readonly wireProg: WebGLProgram;
  private readonly wireMvpLoc: WebGLUniformLocation | null;

  private readonly terrainVao: WebGLVertexArrayObject;
  private readonly terrainVbo: WebGLBuffer;
  private readonly terrainIbo: WebGLBuffer;
  private terrainIndexCount = 0;

  private readonly waterVao: WebGLVertexArrayObject;
  private readonly waterVbo: WebGLBuffer;
  private readonly waterIbo: WebGLBuffer;
  private waterIndexCount = 0;

  private readonly mobVao: WebGLVertexArrayObject;
  private readonly mobVbo: WebGLBuffer;
  private mobVertexCount = 0;

  private readonly wireVao: WebGLVertexArrayObject;
  private readonly wireVbo: WebGLBuffer;
  private wireVertexCount = 0;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private smoothedFps = 60;
  private flyingState = false;
  private disposed = false;

  // Optional live 32-bit float Rust DSP audio streamer
  private audioCtx: AudioContext | null = null;
  private audioNode: ScriptProcessorNode | null = null;
  private audioEnabled = false;

  private onStats?: (stats: RustWebGlFrameStats) => void;
  private lastStatsEmitMs = 0;

  constructor(
    canvas: HTMLCanvasElement,
    kernel: RustCanaryKernel,
    onStats?: (stats: RustWebGlFrameStats) => void,
  ) {
    this.canvas = canvas;
    this.kernel = kernel;
    this.onStats = onStats;

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2 недоступен в этом браузере.');
    }
    this.gl = gl;

    this.skyProg = linkProgram(gl, SKY_VERT_SRC, SKY_FRAG_SRC);
    this.skyVao = gl.createVertexArray()!;
    this.skyLocs = {
      skyTop: gl.getUniformLocation(this.skyProg, 'uSkyTop'),
      skyHorizon: gl.getUniformLocation(this.skyProg, 'uSkyHorizon'),
      sunDir: gl.getUniformLocation(this.skyProg, 'uSunDir'),
      daylight: gl.getUniformLocation(this.skyProg, 'uDaylight'),
      underwater: gl.getUniformLocation(this.skyProg, 'uUnderwater'),
      time: gl.getUniformLocation(this.skyProg, 'uTime'),
    };

    this.voxelProg = linkProgram(gl, VOXEL_VERT_SRC, VOXEL_FRAG_SRC);
    this.voxelLocs = {
      mvp: gl.getUniformLocation(this.voxelProg, 'uMvp'),
      camPos: gl.getUniformLocation(this.voxelProg, 'uCamPos'),
      sunDir: gl.getUniformLocation(this.voxelProg, 'uSunDir'),
      daylight: gl.getUniformLocation(this.voxelProg, 'uDaylight'),
      skyHorizon: gl.getUniformLocation(this.voxelProg, 'uSkyHorizon'),
      fogDist: gl.getUniformLocation(this.voxelProg, 'uFogDist'),
      underwater: gl.getUniformLocation(this.voxelProg, 'uUnderwater'),
      time: gl.getUniformLocation(this.voxelProg, 'uTime'),
      isWater: gl.getUniformLocation(this.voxelProg, 'uIsWater'),
    };

    this.wireProg = linkProgram(gl, WIRE_VERT_SRC, WIRE_FRAG_SRC);
    this.wireMvpLoc = gl.getUniformLocation(this.wireProg, 'uMvp');

    this.terrainVao = gl.createVertexArray()!;
    this.terrainVbo = gl.createBuffer()!;
    this.terrainIbo = gl.createBuffer()!;
    configureVoxelVao(gl, this.terrainVao, this.terrainVbo);
    gl.bindVertexArray(this.terrainVao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.terrainIbo);
    gl.bindVertexArray(null);

    this.waterVao = gl.createVertexArray()!;
    this.waterVbo = gl.createBuffer()!;
    this.waterIbo = gl.createBuffer()!;
    configureVoxelVao(gl, this.waterVao, this.waterVbo);
    gl.bindVertexArray(this.waterVao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.waterIbo);
    gl.bindVertexArray(null);

    this.mobVao = gl.createVertexArray()!;
    this.mobVbo = gl.createBuffer()!;
    configureVoxelVao(gl, this.mobVao, this.mobVbo);

    this.wireVao = gl.createVertexArray()!;
    this.wireVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.wireVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wireVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    this.uploadTerrainAndWater(true);
  }

  public start(): void {
    if (this.rafId !== null || this.disposed) return;
    this.lastTimeMs = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
      this.lastTimeMs = now;

      this.fpsAccum += dt;
      this.fpsFrames += 1;
      if (this.fpsAccum >= 0.4) {
        this.smoothedFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      this.renderFrame(dt, now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setFlyingTracked(flying: boolean): void {
    this.flyingState = flying;
  }

  public toggleRustAudio(): boolean {
    if (this.audioEnabled) {
      this.stopRustAudio();
      return false;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 48000 });
      const node = ctx.createScriptProcessor(1024, 0, 2);
      const raw = this.kernel.raw;
      node.onaudioprocess = (ev) => {
        const outL = ev.outputBuffer.getChannelData(0);
        const outR = ev.outputBuffer.getChannelData(1);
        const frames = outL.length;
        const pulled = raw.canary_audio_pull_stereo(frames) >>> 0;
        const ptr = raw.canary_audio_pcm_ptr() >>> 0;
        if (pulled >= frames * 2 && ptr > 0) {
          const pcm = new Float32Array(raw.memory.buffer, ptr, frames * 2);
          for (let i = 0; i < frames; i += 1) {
            outL[i] = pcm[i * 2] * 0.65;
            outR[i] = pcm[i * 2 + 1] * 0.65;
          }
        } else {
          outL.fill(0);
          outR.fill(0);
        }
      };
      node.connect(ctx.destination);
      this.audioCtx = ctx;
      this.audioNode = node;
      this.audioEnabled = true;
      return true;
    } catch {
      this.audioEnabled = false;
      return false;
    }
  }

  public stopRustAudio(): void {
    this.audioEnabled = false;
    try {
      this.audioNode?.disconnect();
      void this.audioCtx?.close();
    } catch {
      // ignore teardown errors
    }
    this.audioNode = null;
    this.audioCtx = null;
  }

  public captureSnapshotDataUrl(): string | null {
    try {
      const targetW = 640;
      const ratio = this.canvas.height / Math.max(1, this.canvas.width);
      const targetH = Math.max(180, Math.round(targetW * ratio));
      const tmp = document.createElement('canvas');
      tmp.width = targetW;
      tmp.height = targetH;
      const ctx = tmp.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(this.canvas, 0, 0, targetW, targetH);
      return tmp.toDataURL('image/jpeg', 0.78);
    } catch {
      return null;
    }
  }

  private resizeCanvasIfNeeded(): { w: number; h: number } {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cssW = Math.max(320, Math.floor(this.canvas.clientWidth || 640));
    const cssH = Math.max(200, Math.floor(this.canvas.clientHeight || 360));
    const targetW = Math.floor(cssW * dpr);
    const targetH = Math.floor(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    return { w: targetW, h: targetH };
  }

  private uploadTerrainAndWater(force = false): void {
    const raw = this.kernel.raw;
    if (!force && raw.canary_gpu_mesh_dirty() === 0) return;
    const gl = this.gl;
    const mem = raw.memory.buffer;

    const vFloats = raw.canary_gpu_vertex_floats() >>> 0;
    const iCount = raw.canary_gpu_index_count() >>> 0;
    if (vFloats > 0 && iCount > 0) {
      const vPtr = raw.canary_gpu_vertex_ptr() >>> 0;
      const iPtr = raw.canary_gpu_index_ptr() >>> 0;
      const verts = new Float32Array(mem, vPtr, vFloats);
      const indices = new Uint32Array(mem, iPtr, iCount);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainVbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.terrainIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      this.terrainIndexCount = iCount;
    } else {
      this.terrainIndexCount = 0;
    }

    const wFloats = raw.canary_water_vertex_floats() >>> 0;
    const wIndices = raw.canary_water_index_count() >>> 0;
    if (wFloats > 0 && wIndices > 0) {
      const wvPtr = raw.canary_water_vertex_ptr() >>> 0;
      const wiPtr = raw.canary_water_index_ptr() >>> 0;
      const wVerts = new Float32Array(mem, wvPtr, wFloats);
      const wIdx = new Uint32Array(mem, wiPtr, wIndices);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.waterVbo);
      gl.bufferData(gl.ARRAY_BUFFER, wVerts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.waterIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wIdx, gl.STATIC_DRAW);
      this.waterIndexCount = wIndices;
    } else {
      this.waterIndexCount = 0;
    }

    raw.canary_gpu_clear_dirty();
  }

  private uploadDynamicMobsAndWireframe(): void {
    const raw = this.kernel.raw;
    const gl = this.gl;
    const mem = raw.memory.buffer;

    const mobFloats = raw.canary_mob_vertex_floats() >>> 0;
    if (mobFloats >= GPU_VERTEX_FLOATS) {
      const ptr = raw.canary_mob_vertex_ptr() >>> 0;
      const view = new Float32Array(mem, ptr, mobFloats);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.mobVbo);
      gl.bufferData(gl.ARRAY_BUFFER, view, gl.DYNAMIC_DRAW);
      this.mobVertexCount = Math.floor(mobFloats / GPU_VERTEX_FLOATS);
    } else {
      this.mobVertexCount = 0;
    }

    const wireFloats = raw.canary_wireframe_vertex_floats() >>> 0;
    if (wireFloats >= 6) {
      const ptr = raw.canary_wireframe_vertex_ptr() >>> 0;
      const view = new Float32Array(mem, ptr, wireFloats);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.wireVbo);
      gl.bufferData(gl.ARRAY_BUFFER, view, gl.DYNAMIC_DRAW);
      this.wireVertexCount = Math.floor(wireFloats / 3);
    } else {
      this.wireVertexCount = 0;
    }
  }

  public renderFrame(dt: number, nowMs = performance.now()): void {
    const { w, h } = this.resizeCanvasIfNeeded();
    const raw = this.kernel.raw;
    const gl = this.gl;

    // Step 100% Pure-Rust simulation frame (physics, SoA mobs, sky, raycast, MVP, HUD)
    raw.canary_frame(dt, w, h);

    this.uploadTerrainAndWater(false);
    this.uploadDynamicMobsAndWireframe();

    const mem = raw.memory.buffer;
    const mvp = new Float32Array(mem, raw.canary_camera_mvp_ptr() >>> 0, 16);
    const u = new Float32Array(mem, raw.canary_uniforms_ptr() >>> 0, 16);

    gl.viewport(0, 0, w, h);
    gl.clearColor(u[12], u[13], u[14], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Pass 1: Atmospheric Sky Dome driven by Rust DynamicSkySystem
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.skyProg);
    gl.uniform3f(this.skyLocs.skyTop, u[8], u[9], u[10]);
    gl.uniform3f(this.skyLocs.skyHorizon, u[12], u[13], u[14]);
    gl.uniform3f(this.skyLocs.sunDir, u[4], u[5], u[6]);
    gl.uniform1f(this.skyLocs.daylight, u[7]);
    gl.uniform1f(this.skyLocs.underwater, u[15]);
    gl.uniform1f(this.skyLocs.time, u[3]);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);

    // Pass 2: Opaque Terrain + SoA Mobs
    gl.useProgram(this.voxelProg);
    gl.uniformMatrix4fv(this.voxelLocs.mvp, false, mvp);
    gl.uniform3f(this.voxelLocs.camPos, u[0], u[1], u[2]);
    gl.uniform3f(this.voxelLocs.sunDir, u[4], u[5], u[6]);
    gl.uniform1f(this.voxelLocs.daylight, u[7]);
    gl.uniform3f(this.voxelLocs.skyHorizon, u[12], u[13], u[14]);
    gl.uniform1f(this.voxelLocs.fogDist, u[11]);
    gl.uniform1f(this.voxelLocs.underwater, u[15]);
    gl.uniform1f(this.voxelLocs.time, u[3]);
    gl.uniform1f(this.voxelLocs.isWater, 0.0);

    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    if (this.terrainIndexCount > 0) {
      gl.bindVertexArray(this.terrainVao);
      gl.drawElements(gl.TRIANGLES, this.terrainIndexCount, gl.UNSIGNED_INT, 0);
    }

    if (this.mobVertexCount > 0) {
      gl.bindVertexArray(this.mobVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.mobVertexCount);
    }

    // Pass 3: Translucent Animated Water
    if (this.waterIndexCount > 0) {
      gl.uniform1f(this.voxelLocs.isWater, 1.0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.bindVertexArray(this.waterVao);
      gl.drawElements(gl.TRIANGLES, this.waterIndexCount, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }

    // Pass 4: Rust Raycast Target Wireframe
    if (this.wireVertexCount > 0) {
      gl.useProgram(this.wireProg);
      gl.uniformMatrix4fv(this.wireMvpLoc, false, mvp);
      gl.bindVertexArray(this.wireVao);
      gl.drawArrays(gl.LINES, 0, this.wireVertexCount);
    }

    gl.bindVertexArray(null);

    if (this.onStats && nowMs - this.lastStatsEmitMs >= 160) {
      this.lastStatsEmitMs = nowMs;
      const terrainTriangles = Math.floor(this.terrainIndexCount / 3);
      const waterTriangles = Math.floor(this.waterIndexCount / 3);
      const mobTriangles = Math.floor(this.mobVertexCount / 3);
      this.onStats({
        fps: this.smoothedFps,
        terrainTriangles,
        waterTriangles,
        mobTriangles,
        totalTriangles: terrainTriangles + waterTriangles + mobTriangles,
        chunksLoaded: raw.canary_rendered_chunks() >>> 0,
        mobsActive: raw.canary_mob_count() >>> 0,
        wasmMemoryMb: Math.round((raw.memory.buffer.byteLength / (1024 * 1024)) * 10) / 10,
        ticks: raw.canary_ticks() >>> 0,
        blocksMined: raw.canary_blocks_mined() >>> 0,
        blocksPlaced: raw.canary_blocks_placed() >>> 0,
        pos: {
          x: raw.canary_player_x(),
          y: raw.canary_player_y(),
          z: raw.canary_player_z(),
        },
        timeOfDay: raw.canary_time_of_day(),
        selectedSlot: raw.canary_selected_slot() >>> 0,
        creative: raw.canary_is_creative() === 1,
        flying: this.flyingState,
        screen: raw.canary_get_screen() >>> 0,
      });
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.stop();
    this.stopRustAudio();
    const gl = this.gl;
    gl.deleteProgram(this.skyProg);
    gl.deleteProgram(this.voxelProg);
    gl.deleteProgram(this.wireProg);
    gl.deleteVertexArray(this.skyVao);
    gl.deleteVertexArray(this.terrainVao);
    gl.deleteVertexArray(this.waterVao);
    gl.deleteVertexArray(this.mobVao);
    gl.deleteVertexArray(this.wireVao);
    gl.deleteBuffer(this.terrainVbo);
    gl.deleteBuffer(this.terrainIbo);
    gl.deleteBuffer(this.waterVbo);
    gl.deleteBuffer(this.waterIbo);
    gl.deleteBuffer(this.mobVbo);
    gl.deleteBuffer(this.wireVbo);
  }
}
