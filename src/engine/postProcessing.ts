import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { ShaderPackRuntimeParams } from '../game/shaderPack';

/**
 * Screen-space volumetric crepuscular sun shafts (God Rays) + BSL filmic harmony
 * + underwater light-shaft & turquoise volumetric grading pass.
 */
function createBSLAtmosphereShader(sampleCount: number) {
  return {
    uniforms: {
      tDiffuse: { value: null as THREE.Texture | null },
      uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
      uGodRaysStrength: { value: 0.0 },
      uGodRaysDecay: { value: 0.955 },
      uGodRaysDensity: { value: 0.92 },
      uGodRaysWeight: { value: 0.34 },
      uGodRaysColor: { value: new THREE.Color(1.0, 0.78, 0.45) },
      uWarmthTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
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
      uniform float uGodRaysStrength;
      uniform float uGodRaysDecay;
      uniform float uGodRaysDensity;
      uniform float uGodRaysWeight;
      uniform vec3 uGodRaysColor;
      uniform vec3 uWarmthTint;
      uniform float uUnderwater;
      uniform float uTime;
      varying vec2 vUv;

      const int NUM_SAMPLES = ${sampleCount};

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec3 col = base.rgb;

        // 1. Volumetric screen-space sun shafts (God Rays) marching radially toward projected Sun UV
        if (uGodRaysStrength > 0.004) {
          vec2 deltaUv = (vUv - uSunScreenPos) * (uGodRaysDensity / float(NUM_SAMPLES));
          vec2 sampleUv = vUv;
          float illuminationDecay = 1.0;
          vec3 shafts = vec3(0.0);

          for (int i = 0; i < NUM_SAMPLES; i++) {
            sampleUv -= deltaUv;
            vec2 clampedUv = clamp(sampleUv, vec2(0.001), vec2(0.999));
            vec3 s = texture2D(tDiffuse, clampedUv).rgb;
            float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
            // Isolate bright sunlit sky/sun disk while foreground trees & hills naturally occlude rays
            float skyMask = smoothstep(0.58, 1.35, luma);
            shafts += s * skyMask * illuminationDecay * uGodRaysWeight;
            illuminationDecay *= uGodRaysDecay;
          }

          shafts /= float(NUM_SAMPLES) * 0.36;
          // Soft radial solar corona right around the sun screen point
          float sunDist = distance(vUv, uSunScreenPos);
          float corona = exp(-sunDist * 3.1) * 0.42;
          col += (shafts * uGodRaysColor + uGodRaysColor * corona) * uGodRaysStrength;
        }

        // 2. Underwater volumetric depth tint & shimmering surface light-shaft curtains
        if (uUnderwater > 0.01) {
          float depthGrad = clamp(1.0 - vUv.y, 0.0, 1.0);
          float shaft1 = sin(vUv.x * 16.0 + vUv.y * 3.8 + uTime * 1.15) * 0.5 + 0.5;
          float shaft2 = sin(vUv.x * 27.0 - vUv.y * 4.5 - uTime * 0.85) * 0.5 + 0.5;
          float curtains = pow(shaft1 * 0.6 + shaft2 * 0.4, 2.2) * smoothstep(0.05, 0.92, vUv.y);
          vec3 shaftLight = vec3(0.14, 0.42, 0.52) * curtains * 0.36;
          vec3 deepTint = mix(vec3(0.86, 1.02, 1.08), vec3(0.52, 0.82, 0.96), depthGrad * 0.65);
          col = mix(col, col * deepTint + shaftLight, uUnderwater);
        }

        // 3. Subtle BSL filmic color harmony & optical edge vignette
        col *= uWarmthTint;
        vec2 centered = vUv - 0.5;
        float vig = 1.0 - dot(centered, centered) * (0.28 + uUnderwater * 0.34);
        col *= clamp(vig, 0.72, 1.0);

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
    this.bloomScale = isSoftwareGl ? 0.35 : 0.5;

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
    this.composer.addPass(this.renderPass);

    // Adaptive reduced-resolution Bloom keeps frame times silky on integrated GPUs & SwiftShader
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * this.bloomScale)), Math.max(1, Math.floor(h * this.bloomScale))),
      0.5,
      0.58,
      0.85,
    );
    this.composer.addPass(this.bloomPass);

    this.atmospherePass = new ShaderPass(createBSLAtmosphereShader(isSoftwareGl ? 14 : 22));
    this.composer.addPass(this.atmospherePass);

    // OutputPass applies ACESFilmicToneMapping + sRGB encoding cleanly as the final stage
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setBloomResolutionScale(scale: number): void {
    const clamped = this.isSoftwareGl ? Math.min(0.35, scale) : Math.max(0.3, Math.min(0.5, scale));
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
    u.uUnderwater.value = params.underwaterGrade;
    u.uTime.value = elapsedTime;
  }

  render(): void {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.composer.render();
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
