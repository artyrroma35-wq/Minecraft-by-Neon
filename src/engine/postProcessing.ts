import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { ShaderPackRuntimeParams } from '../game/shaderPack';

/**
 * Screen-space volumetric crepuscular sun shafts (dithered God Rays) +
 * Шейдеры+ (Vibrant Visuals) color science: selective Vibrance, warm-sun/cool-shadow
 * filmic split-toning, local pixel-crisp clarity, and underwater turquoise light curtains.
 */
function createVibrantAtmosphereShader(sampleCount: number) {
  return {
    uniforms: {
      tDiffuse: { value: null as THREE.Texture | null },
      uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
      uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uVibrantStrength: { value: 1.0 },
      uGodRaysStrength: { value: 0.0 },
      uGodRaysDecay: { value: 0.955 },
      uGodRaysDensity: { value: 0.92 },
      uGodRaysWeight: { value: 0.34 },
      uGodRaysColor: { value: new THREE.Color(1.0, 0.78, 0.45) },
      uWarmthTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
      uShadowTint: { value: new THREE.Vector3(0.92, 0.96, 1.08) },
      uHighlightTint: { value: new THREE.Vector3(1.06, 1.02, 0.94) },
      uVibrance: { value: 0.28 },
      uContrast: { value: 1.08 },
      uClarity: { value: 0.22 },
      uUnderwater: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uSunScreenPos;
      uniform vec2 uTexelSize;
      uniform float uVibrantStrength;
      uniform float uGodRaysStrength;
      uniform float uGodRaysDecay;
      uniform float uGodRaysDensity;
      uniform float uGodRaysWeight;
      uniform vec3 uGodRaysColor;
      uniform vec3 uWarmthTint;
      uniform vec3 uShadowTint;
      uniform vec3 uHighlightTint;
      uniform float uVibrance;
      uniform float uContrast;
      uniform float uClarity;
      uniform float uUnderwater;
      uniform float uTime;
      varying vec2 vUv;

      const int NUM_SAMPLES = ${sampleCount};

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec3 col = base.rgb;

        // 1. Pixel-crisp local micro-contrast (Clarity) keeps Minecraft voxel textures razor-sharp under Bloom
        if (uClarity > 0.01) {
          vec3 n1 = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
          vec3 n2 = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
          vec3 n3 = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
          vec3 n4 = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
          vec3 blur = (n1 + n2 + n3 + n4) * 0.25;
          vec3 highPass = col - blur;
          // Clamp high-pass impulse so specular pixels never ring
          col += clamp(highPass, vec3(-0.12), vec3(0.12)) * uClarity;
        }

        // 2. Jimenez IGN dithered volumetric sun shafts (12/8 taps = 2x faster, cleaner than 24-tap sin dither)
        if (uGodRaysStrength > 0.004) {
          vec2 deltaUv = (vUv - uSunScreenPos) * (uGodRaysDensity / float(NUM_SAMPLES));
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 sampleUv = vUv - deltaUv * ign;
          float illuminationDecay = 1.0;
          vec3 shafts = vec3(0.0);

          for (int i = 0; i < NUM_SAMPLES; i++) {
            sampleUv -= deltaUv;
            vec2 clampedUv = clamp(sampleUv, vec2(0.001), vec2(0.999));
            vec3 s = texture2D(tDiffuse, clampedUv).rgb;
            float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
            float skyMask = smoothstep(0.96, 1.95, luma);
            shafts += min(s, vec3(2.2)) * skyMask * illuminationDecay * uGodRaysWeight;
            illuminationDecay *= uGodRaysDecay;
          }

          shafts = min(shafts / (float(NUM_SAMPLES) * 0.82), vec3(0.55));
          float sunDist = distance(vUv, uSunScreenPos);
          float tightCorona = exp(-sunDist * 6.2) * (0.20 + uVibrantStrength * 0.10);
          float wideScatter = exp(-sunDist * 2.3) * (0.05 + uVibrantStrength * 0.05);
          col += (shafts * uGodRaysColor + uGodRaysColor * (tightCorona + wideScatter)) * uGodRaysStrength;
        }

        // 3. Underwater volumetric depth tint & shimmering surface light-shaft curtains
        if (uUnderwater > 0.01) {
          float depthGrad = clamp(1.0 - vUv.y, 0.0, 1.0);
          float shaft1 = sin(vUv.x * 16.0 + vUv.y * 3.8 + uTime * 1.15) * 0.5 + 0.5;
          float shaft2 = sin(vUv.x * 27.0 - vUv.y * 4.5 - uTime * 0.85) * 0.5 + 0.5;
          float curtains = pow(shaft1 * 0.6 + shaft2 * 0.4, 2.2) * smoothstep(0.05, 0.92, vUv.y);
          vec3 shaftLight = vec3(0.16, 0.48, 0.58) * curtains * (0.36 + uVibrantStrength * 0.18);
          vec3 deepTint = mix(vec3(0.84, 1.04, 1.10), vec3(0.46, 0.84, 0.98), depthGrad * 0.68);
          col = mix(col, col * deepTint + shaftLight, uUnderwater);
        }

        // 4. Vibrant Visuals Filmic Split-Toning (cool azure shadows + warm golden highlights)
        float lumaPre = dot(max(col, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
        if (uVibrantStrength > 0.01) {
          float shadowW = smoothstep(0.55, 0.04, lumaPre);
          float highW = smoothstep(0.36, 0.96, lumaPre);
          vec3 splitTone = mix(vec3(1.0), uShadowTint, shadowW * 0.82) * mix(vec3(1.0), uHighlightTint, highW * 0.68);
          col *= mix(vec3(1.0), splitTone, uVibrantStrength);
        }

        // 5. True Selective Vibrance (enriches grass, foliage, wood, sky & sandstone without clipping saturated hues)
        if (uVibrance > 0.005) {
          float maxC = max(col.r, max(col.g, col.b));
          float minC = min(col.r, min(col.g, col.b));
          float sat = maxC - minC;
          float lumaV = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float vibFactor = 1.0 + uVibrance * (1.0 - clamp(sat * 1.25, 0.0, 1.0));
          col = mix(vec3(lumaV), col, vibFactor);
        }

        // 6. Gentle Filmic S-Curve Contrast + Warmth Harmony + Soft Optical Vignette
        if (uContrast > 1.001) {
          col = max(col, vec3(0.0));
          col = (col - vec3(0.38)) * uContrast + vec3(0.38);
        }
        col *= uWarmthTint;
        vec2 centered = vUv - 0.5;
        float vig = 1.0 - dot(centered, centered) * (0.24 + uUnderwater * 0.32);
        col *= clamp(vig, 0.74, 1.0);

        gl_FragColor = vec4(max(col, vec3(0.0)), base.a);
      }
    `,
  };
}

export class ShaderPostPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly atmospherePass: ShaderPass;
  private readonly outputPass: OutputPass;
  private readonly isSoftwareGl: boolean;
  private enabled = true;
  private bloomScale: number;
  private lastWidth = 0;
  private lastHeight = 0;
  private lastPixelRatio = 0;
  private lastExposure = -1;
  private lastSceneCalls = 0;
  private lastSceneTriangles = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    isSoftwareGl: boolean,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.isSoftwareGl = isSoftwareGl;
    this.bloomScale = isSoftwareGl ? 0.22 : 0.28;

    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const pr = isSoftwareGl ? 1 : renderer.getPixelRatio();
    this.lastWidth = w;
    this.lastHeight = h;
    this.lastPixelRatio = pr;

    // HalfFloat HDR render target preserves > 1.0 luminance for true selective Bloom & God Rays
    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(scene, camera);
    const baseRender = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (r, writeBuffer, readBuffer, deltaTime, maskActive) => {
      baseRender(r, writeBuffer, readBuffer, deltaTime, maskActive);
      this.lastSceneCalls = r.info.render.calls;
      this.lastSceneTriangles = r.info.render.triangles;
    };
    this.composer.addPass(this.renderPass);

    // Quarter-resolution Bloom cuts 11-pass blur fill-rate by ~75% with identical silky soft halos!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * this.bloomScale)), Math.max(1, Math.floor(h * this.bloomScale))),
      0.38,
      0.56,
      1.06,
    );
    this.composer.addPass(this.bloomPass);

    this.atmospherePass = new ShaderPass(createVibrantAtmosphereShader(isSoftwareGl ? 8 : 12));
    (this.atmospherePass.uniforms.uTexelSize.value as THREE.Vector2).set(1 / (w * pr), 1 / (h * pr));
    this.composer.addPass(this.atmospherePass);

    // OutputPass applies ACESFilmicToneMapping + sRGB encoding cleanly as the final stage
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setBloomResolutionScale(scale: number): void {
    const clamped = this.isSoftwareGl ? Math.min(0.22, scale) : Math.max(0.22, Math.min(0.32, scale));
    if (Math.abs(clamped - this.bloomScale) < 0.02) return;
    this.bloomScale = clamped;
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(this.lastWidth * this.bloomScale)),
      Math.max(1, Math.floor(this.lastHeight * this.bloomScale)),
    );
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const pr = this.isSoftwareGl ? 1 : this.renderer.getPixelRatio();
    if (w === this.lastWidth && h === this.lastHeight && Math.abs(pr - this.lastPixelRatio) < 0.005) {
      return;
    }
    this.lastWidth = w;
    this.lastHeight = h;
    this.lastPixelRatio = pr;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(w * this.bloomScale)),
      Math.max(1, Math.floor(h * this.bloomScale)),
    );
    (this.atmospherePass.uniforms.uTexelSize.value as THREE.Vector2).set(1 / (w * pr), 1 / (h * pr));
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

    const bloomActive = params.bloomStrength > 0.002;
    this.bloomPass.enabled = bloomActive;
    if (bloomActive) {
      this.bloomPass.strength = params.bloomStrength;
      this.bloomPass.threshold = params.bloomThreshold;
      this.bloomPass.radius = params.bloomRadius;
    }

    const u = this.atmospherePass.uniforms;
    (u.uSunScreenPos.value as THREE.Vector2).set(sunScreenX, sunScreenY);
    u.uVibrantStrength.value = params.vibrantStrength;
    u.uGodRaysStrength.value = godRaysStrength;
    u.uGodRaysDecay.value = params.godRaysDecay;
    u.uGodRaysDensity.value = params.godRaysDensity;
    u.uGodRaysWeight.value = params.godRaysWeight;
    (u.uGodRaysColor.value as THREE.Color).setRGB(
      params.godRaysColor[0],
      params.godRaysColor[1],
      params.godRaysColor[2],
    );
    (u.uWarmthTint.value as THREE.Vector3).set(
      params.warmthTint[0],
      params.warmthTint[1],
      params.warmthTint[2],
    );
    (u.uShadowTint.value as THREE.Vector3).set(
      params.shadowTint[0],
      params.shadowTint[1],
      params.shadowTint[2],
    );
    (u.uHighlightTint.value as THREE.Vector3).set(
      params.highlightTint[0],
      params.highlightTint[1],
      params.highlightTint[2],
    );
    u.uVibrance.value = params.vibrance;
    u.uContrast.value = params.contrast;
    u.uClarity.value = params.clarityStrength;
    u.uUnderwater.value = params.underwaterGrade;
    u.uTime.value = elapsedTime;
  }

  render(): void {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      this.lastSceneCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
      return;
    }
    this.composer.render();
  }

  getLastRenderStats(): { calls: number; triangles: number } {
    return {
      calls: this.lastSceneCalls,
      triangles: this.lastSceneTriangles,
    };
  }

  dispose(): void {
    this.renderPass.dispose();
    this.bloomPass.dispose();
    this.atmospherePass.dispose();
    this.outputPass.dispose();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}
