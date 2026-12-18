import * as THREE from 'three/webgpu';
import {
  clamp,
  dot,
  exp,
  float,
  fract,
  length,
  max,
  min,
  mix,
  pass,
  pow,
  screenUV,
  sin,
  smoothstep,
  sub,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { ShaderPackRuntimeParams } from '../game/shaderPack';

/**
 * WebGPU / WebGL2 native RenderPipeline post-processing:
 * - Selective HDR Bloom via three/addons/tsl/display/BloomNode
 * - Vibrant Visuals filmic split-toning, selective vibrance, sun corona glow,
 *   underwater turquoise light curtains, and optical vignette
 * - Zero-overhead direct renderer.render() fast path when disabled or on software GPUs
 */
export class ShaderPostPipeline {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;

  private renderPipeline: THREE.RenderPipeline | null = null;
  private bloomNode: ReturnType<typeof bloom> | null = null;
  private pipelineReady = false;
  private pipelineFailed = false;
  private enabled = true;
  private lastExposure = -1;
  private lastSceneCalls = 0;
  private lastSceneTriangles = 0;

  private readonly uSunScreenPos = uniform(new THREE.Vector2(0.5, 0.5));
  private readonly uVibrantStrength = uniform(1.0);
  private readonly uV2Strength = uniform(1.0);
  private readonly uGodRaysStrength = uniform(0.0);
  private readonly uGodRaysColor = uniform(new THREE.Color(1.0, 0.78, 0.45));
  private readonly uWarmthTint = uniform(new THREE.Vector3(1.0, 1.0, 1.0));
  private readonly uShadowTint = uniform(new THREE.Vector3(0.92, 0.96, 1.08));
  private readonly uHighlightTint = uniform(new THREE.Vector3(1.06, 1.02, 0.94));
  private readonly uVibrance = uniform(0.28);
  private readonly uContrast = uniform(1.08);
  private readonly uUnderwater = uniform(0.0);
  private readonly uTime = uniform(0.0);

  constructor(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    _width: number,
    _height: number,
    isSoftwareGl: boolean,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.isSoftwareGl = isSoftwareGl;
  }

  /**
   * Call once after `await renderer.init()` resolves.
   */
  initPipeline(): void {
    if (this.isSoftwareGl || this.pipelineReady || this.pipelineFailed) return;
    try {
      const scenePass = pass(this.scene, this.camera);
      const scenePassColor = scenePass.getTextureNode('output');
      const bloomPass = bloom(scenePassColor, 0.36, 1.06, 0.58);
      this.bloomNode = bloomPass;

      let col = scenePassColor.rgb.add(bloomPass.rgb);

      // Authentic Vibrant Visuals Soft Mie Sun Atmospheric Corona + Subtle Crepuscular Sunbeams
      const sunDelta = sub(screenUV, this.uSunScreenPos);
      const sunDist = length(sunDelta);
      const tightCorona = exp(sunDist.mul(-5.8)).mul(this.uVibrantStrength.mul(0.10).add(0.18));
      const wideScatter = exp(sunDist.mul(-1.95)).mul(this.uVibrantStrength.mul(0.06).add(0.06));
      const rayAngle = sin(sunDelta.x.mul(16.0).sub(sunDelta.y.mul(10.0)).add(this.uTime.mul(0.18)))
        .mul(0.5)
        .add(0.5);
      const rayShafts = exp(sunDist.mul(-2.8)).mul(pow(rayAngle, 2.5)).mul(this.uV2Strength).mul(0.16);
      col = col.add(
        this.uGodRaysColor
          .mul(tightCorona.add(wideScatter).add(rayShafts))
          .mul(this.uGodRaysStrength),
      );

      // Underwater volumetric depth tint & shimmering surface light curtains
      const depthGrad = clamp(float(1.0).sub(screenUV.y), 0.0, 1.0);
      const shaft1 = sin(screenUV.x.mul(16.0).add(screenUV.y.mul(3.8)).add(this.uTime.mul(1.15)))
        .mul(0.5)
        .add(0.5);
      const shaft2 = sin(screenUV.x.mul(27.0).sub(screenUV.y.mul(4.5)).sub(this.uTime.mul(0.85)))
        .mul(0.5)
        .add(0.5);
      const curtains = pow(shaft1.mul(0.6).add(shaft2.mul(0.4)), 2.2).mul(smoothstep(0.05, 0.92, screenUV.y));
      const shaftLight = vec3(0.14, 0.44, 0.56)
        .mul(curtains)
        .mul(this.uVibrantStrength.mul(0.16).add(0.32));
      const deepTint = mix(vec3(0.86, 1.03, 1.08), vec3(0.42, 0.80, 0.94), depthGrad.mul(0.65));
      col = mix(col, col.mul(deepTint).add(shaftLight), this.uUnderwater);

      // Filmic split-toning (cool blue shadows / warm golden highlights)
      const lumaPre = dot(max(col, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      const shadowW = smoothstep(0.55, 0.04, lumaPre);
      const highW = smoothstep(0.36, 0.96, lumaPre);
      const splitTone = mix(vec3(1.0), this.uShadowTint, shadowW.mul(0.76)).mul(
        mix(vec3(1.0), this.uHighlightTint, highW.mul(0.64)),
      );
      col = col.mul(mix(vec3(1.0), splitTone, this.uVibrantStrength));

      // Selective vibrance
      const maxC = max(col.r, max(col.g, col.b));
      const minC = min(col.r, min(col.g, col.b));
      const sat = maxC.sub(minC);
      const lumaV = dot(col, vec3(0.2126, 0.7152, 0.0722));
      const vibFactor = float(1.0).add(this.uVibrance.mul(float(1.0).sub(clamp(sat.mul(1.25), 0.0, 1.0))));
      col = mix(vec3(lumaV), col, vibFactor);

      // Contrast + warmth + subtle optical vignette + 8-bit triangular anti-banding dithering (#097)
      col = max(col, vec3(0.0));
      col = col.sub(vec3(0.38)).mul(this.uContrast).add(vec3(0.38));
      col = col.mul(this.uWarmthTint);
      const centered = screenUV.sub(vec2(0.5, 0.5));
      const vig = clamp(float(1.0).sub(dot(centered, centered).mul(this.uUnderwater.mul(0.30).add(0.16))), 0.80, 1.0);
      const d1 = sin(dot(screenUV.mul(1024.0), vec2(12.9898, 78.233))).mul(43758.5453);
      const d2 = sin(dot(screenUV.mul(1024.0), vec2(39.346, 11.135))).mul(28461.7321);
      const dither = fract(d1).sub(fract(d2)).mul(0.75 / 255.0);
      col = max(col.mul(vig).add(vec3(dither)), vec3(0.0));

      const pipeline = new THREE.RenderPipeline(this.renderer);
      pipeline.outputNode = vec4(col, scenePassColor.a);
      this.renderPipeline = pipeline;
      this.pipelineReady = true;
    } catch {
      this.pipelineFailed = true;
      this.renderPipeline = null;
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setBloomResolutionScale(_scale: number): void {
    // Managed automatically by TSL BloomNode mip chain
  }

  setSize(_width: number, _height: number): void {
    // Managed automatically by WebGPURenderer.setSize + RenderPipeline
  }

  update(
    params: ShaderPackRuntimeParams,
    sunScreenX: number,
    sunScreenY: number,
    godRaysStrength: number,
    elapsedTime: number,
  ): void {
    this.enabled = params.enabled;
    if (Math.abs(params.exposure - this.lastExposure) > 1e-4) {
      this.lastExposure = params.exposure;
      this.renderer.toneMappingExposure = params.exposure;
    }
    if (!params.enabled) return;

    if (this.bloomNode) {
      this.bloomNode.strength.value = params.bloomStrength > 0.002 ? params.bloomStrength : 0;
      this.bloomNode.threshold.value = params.bloomThreshold;
      this.bloomNode.radius.value = params.bloomRadius;
    }

    this.uSunScreenPos.value.set(sunScreenX, sunScreenY);
    this.uVibrantStrength.value = params.vibrantStrength;
    this.uV2Strength.value = params.v2Strength;
    this.uGodRaysStrength.value = godRaysStrength;
    this.uGodRaysColor.value.setRGB(
      params.godRaysColor[0],
      params.godRaysColor[1],
      params.godRaysColor[2],
    );
    this.uWarmthTint.value.set(params.warmthTint[0], params.warmthTint[1], params.warmthTint[2]);
    this.uShadowTint.value.set(params.shadowTint[0], params.shadowTint[1], params.shadowTint[2]);
    this.uHighlightTint.value.set(
      params.highlightTint[0],
      params.highlightTint[1],
      params.highlightTint[2],
    );
    this.uVibrance.value = params.vibrance;
    this.uContrast.value = params.contrast;
    this.uUnderwater.value = params.underwaterGrade;
    this.uTime.value = elapsedTime;
  }

  render(): { ok: boolean; calls: number; triangles: number; error?: unknown } {
    if (!this.enabled || this.isSoftwareGl || !this.pipelineReady || !this.renderPipeline || this.pipelineFailed) {
      try {
        this.renderer.render(this.scene, this.camera);
        this.lastSceneCalls = this.renderer.info.render.drawCalls;
        this.lastSceneTriangles = this.renderer.info.render.triangles;
        return { ok: true, calls: this.lastSceneCalls, triangles: this.lastSceneTriangles };
      } catch (err) {
        this.lastSceneCalls = 0;
        this.lastSceneTriangles = 0;
        return { ok: false, calls: 0, triangles: 0, error: err };
      }
    }
    try {
      this.renderPipeline.render();
      this.lastSceneCalls = this.renderer.info.render.drawCalls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
      return { ok: true, calls: this.lastSceneCalls, triangles: this.lastSceneTriangles };
    } catch (err) {
      this.pipelineFailed = true;
      this.renderPipeline = null;
      try {
        this.renderer.render(this.scene, this.camera);
        this.lastSceneCalls = this.renderer.info.render.drawCalls;
        this.lastSceneTriangles = this.renderer.info.render.triangles;
        return { ok: true, calls: this.lastSceneCalls, triangles: this.lastSceneTriangles, error: err };
      } catch (fallbackErr) {
        this.lastSceneCalls = 0;
        this.lastSceneTriangles = 0;
        return { ok: false, calls: 0, triangles: 0, error: fallbackErr };
      }
    }
  }

  getLastRenderStats(): { calls: number; triangles: number } {
    return {
      calls: this.lastSceneCalls,
      triangles: this.lastSceneTriangles,
    };
  }

  dispose(): void {
    if (this.renderPipeline) {
      this.renderPipeline.dispose();
      this.renderPipeline = null;
    }
    this.pipelineReady = false;
  }
}
