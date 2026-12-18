import * as THREE from 'three/webgpu';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { KTX2_BASIS_TRANSCODER_PATH } from '../game/ultraAssets';

export interface Ktx2SupportInfo {
  ready: boolean;
  transcoderPath: string;
  formats: string[];
}

/**
 * Shared KTX2 / Basis Universal GPU-compressed texture transcoder manager.
 *
 * Uses the bundled `/basis/basis_transcoder.js` + `/basis/basis_transcoder.wasm`
 * worker pool to decode KTX2/Basis Universal textures directly into native GPU
 * block-compressed VRAM formats (BC7, ASTC, ETC2, DXT/S3TC, PVRTC) for both
 * `.glb` 3D models (`GLTFLoader.setKTX2Loader`) and optional `.ktx2` PBR atlases.
 */
export class Ktx2BasisManager {
  private loader: KTX2Loader | null = null;
  private info: Ktx2SupportInfo = {
    ready: false,
    transcoderPath: KTX2_BASIS_TRANSCODER_PATH,
    formats: [],
  };

  public init(renderer: THREE.WebGPURenderer): Ktx2SupportInfo {
    if (this.loader) return this.info;
    try {
      const ktx2 = new KTX2Loader();
      ktx2.setTranscoderPath(KTX2_BASIS_TRANSCODER_PATH);
      ktx2.setWorkerLimit(2);

      // KTX2Loader.detectSupport works with both WebGLRenderer and WebGPURenderer (Three r170+)
      const detected = ktx2.detectSupport(renderer as unknown as Parameters<KTX2Loader['detectSupport']>[0]);
      const cfg = (detected as unknown as { workerConfig?: Record<string, boolean> }).workerConfig;
      const formats: string[] = [];
      if (cfg) {
        if (cfg.astcSupported) formats.push('ASTC');
        if (cfg.bptcSupported) formats.push('BC7');
        if (cfg.etc2Supported) formats.push('ETC2');
        if (cfg.dxtSupported) formats.push('BC1/3');
        if (cfg.pvrtcSupported) formats.push('PVRTC');
        if (cfg.etc1Supported) formats.push('ETC1');
      }

      this.loader = ktx2;
      this.info = {
        ready: true,
        transcoderPath: KTX2_BASIS_TRANSCODER_PATH,
        formats,
      };
    } catch {
      this.loader = null;
      this.info = {
        ready: false,
        transcoderPath: KTX2_BASIS_TRANSCODER_PATH,
        formats: [],
      };
    }
    return this.info;
  }

  public getLoader(): KTX2Loader | null {
    return this.loader;
  }

  public getInfo(): Ktx2SupportInfo {
    return this.info;
  }

  public async loadTexture(url: string): Promise<THREE.CompressedTexture | null> {
    if (!this.loader) return null;
    try {
      return await this.loader.loadAsync(url);
    } catch {
      return null;
    }
  }

  public dispose(): void {
    try {
      this.loader?.dispose();
    } catch {
      // ignore disposal errors
    }
    this.loader = null;
    this.info = {
      ready: false,
      transcoderPath: KTX2_BASIS_TRANSCODER_PATH,
      formats: [],
    };
  }
}
