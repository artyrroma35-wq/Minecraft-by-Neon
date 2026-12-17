import { BlockId, SoundMaterial } from '../game/blocks';
import { getMusicDiscInfo, MusicDiscInfo } from '../game/jukebox';
import {
  AmbientEnvironmentState,
  AudioChannel,
  AudioSettings,
  clampVolume,
  computeAmbientMix,
  computeBusGain,
  DEFAULT_AUDIO_SETTINGS,
  parseAudioSettings,
  serializeAudioSettings,
} from '../game/audioMixer';
import { CooldownLimiter } from '../game/perfOptimizer';
import {
  computeSpatialAudioParams,
  type SpatialListener,
  type SpatialSource,
} from '../game/spatialAudio';
import { ULTRA_FLAC_SOUNDS, type UltraFlacTrackSpec } from '../game/ultraAssets';
import {
  ACOUSTIC_ZONE_LABELS_RU,
  generateTrueStereoIR,
  resolveAudioEngineCapabilities,
  traceSoundOcclusion,
  type AcousticProfile,
  type AudioQualitySpec,
  type NearbyWorldEmitters,
} from '../game/acoustics';
import { getRustCanaryKernel } from '../services/rustCanaryWasm';

const AUDIO_SETTINGS_KEY = 'blockcraft_audio_settings_v1';
const SOUND2_STORAGE_KEY = 'blockcraft_sound2_v1';

/**
 * 100% procedural Web Audio API AudioManager for BlockCraft (zero external audio files).
 * Features dedicated Master / SFX / Ambient / Music gain buses, material-specific
 * block mining & placement foley, player locomotion SFX, and continuous layered
 * environmental soundscapes (rain, wind, underwater drone, birdsong, crickets, and piano).
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;

  // Continuous looping environmental beds
  private ambientLoopsStarted = false;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGainNode: GainNode | null = null;

  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGainNode: GainNode | null = null;

  private waterSource: AudioBufferSourceNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private waterGainNode: GainNode | null = null;

  // Periodic environmental & music schedulers
  private wildlifeTimer = 4.0;
  private bubbleTimer = 1.6;
  private musicTimer = 3.5;
  private musicStep = 0;

  // Jukebox music disc sequencer state
  private jukeboxDisc: MusicDiscInfo | null = null;
  private jukeboxStep = 0;
  private jukeboxTimer = 0;

  private settings: AudioSettings;
  private disposed = false;

  // Per-SFX cooldown rate limiter (prevents WebAudio node overload during TNT chains / waterfalls / rapid mining)
  private readonly sfxLimiter = new CooldownLimiter();
  private ambientParamAccum = 0;
  private lastRainGain = -1;
  private lastRainHz = -1;
  private lastWindGain = -1;
  private lastWindHz = -1;
  private lastWaterGain = -1;

  // Lossless FLAC audio pack bank (decoded asynchronously via AudioContext.decodeAudioData)
  private flacEnabled = true;
  private flacLoadStarted = false;
  private readonly flacBuffers = new Map<UltraFlacTrackSpec['id'], AudioBuffer>();
  private flacRainLoop: AudioBufferSourceNode | null = null;
  private flacWindLoop: AudioBufferSourceNode | null = null;
  private flacWaterLoop: AudioBufferSourceNode | null = null;
  private flacMusicSource: AudioBufferSourceNode | null = null;
  private flacMusicBusyUntil = 0;
  private onFlacStatusChange?: () => void;

  // --- Sound 2.0 v1 Beta DSP: 24-bit/192 kHz Mastering Rack, 7.1 LFE Sub-Bass, Triple 192 kHz Convolution Reverb & 3D World Emitters ---
  private sound2Enabled = true;
  private masterLpf: BiquadFilterNode | null = null;
  private lfeSubShelf: BiquadFilterNode | null = null;
  private masterLowShelf: BiquadFilterNode | null = null;
  private masterPresence: BiquadFilterNode | null = null;
  private masterAir: BiquadFilterNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private musicReverbSend: GainNode | null = null;

  private reverbInput: GainNode | null = null;
  private outdoorConvolver: ConvolverNode | null = null;
  private roomConvolver: ConvolverNode | null = null;
  private caveConvolver: ConvolverNode | null = null;
  private outdoorReverbGain: GainNode | null = null;
  private roomReverbGain: GainNode | null = null;
  private caveReverbGain: GainNode | null = null;

  // Continuous 3D HRTF World Emitters (Campfire Crackle, River Shore, Subterranean Cave Bed)
  private caveAmbienceSource: AudioBufferSourceNode | null = null;
  private caveAmbienceGainNode: GainNode | null = null;
  private caveAmbienceUsingFlac = false;

  private campfireSource: AudioBufferSourceNode | null = null;
  private campfireGainNode: GainNode | null = null;
  private campfirePanner: PannerNode | null = null;

  private riverSource: AudioBufferSourceNode | null = null;
  private riverGainNode: GainNode | null = null;
  private riverPanner: PannerNode | null = null;

  private currentAcousticProfile: AcousticProfile = {
    zone: 'outdoor',
    labelRu: ACOUSTIC_ZONE_LABELS_RU.outdoor,
    enclosure: 0,
    avgReflectDist: 14,
    stoneRatio: 0,
    woodRatio: 0,
    foliageRatio: 0,
    outdoorReverbSend: 0.14,
    roomReverbSend: 0.03,
    caveReverbSend: 0.02,
    masterLpfHz: 20000,
    caveAmbienceGain: 0,
    dimensionDroneGain: 0,
  };
  private lastMasterLpfHz = 20000;
  private lastOutdoorRev = -1;
  private lastRoomRev = -1;
  private lastCaveRev = -1;
  private lastCaveAmbGain = -1;
  private lastCampfireGain = -1;
  private lastRiverGain = -1;
  private caveDripTimer = 4.2;
  private lavaPopTimer = 1.8;
  private stormThunderTimer = 11.0;

  constructor() {
    this.settings = this.loadStoredSettings();
    this.sound2Enabled = this.loadSound2Enabled();
  }

  private loadSound2Enabled(): boolean {
    try {
      if (typeof localStorage === 'undefined') return true;
      const raw = localStorage.getItem(SOUND2_STORAGE_KEY);
      if (raw === '0' || raw === 'false') return false;
      return true;
    } catch {
      return true;
    }
  }

  isSound2Enabled(): boolean {
    return this.sound2Enabled;
  }

  setSound2Enabled(enabled: boolean): void {
    this.sound2Enabled = enabled;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SOUND2_STORAGE_KEY, enabled ? '1' : '0');
      }
    } catch {
      // ignore storage restrictions
    }
    this.syncSound2DspBypass();
    if (!enabled) {
      this.silenceSound2Emitters();
    } else if (this.ctx && this.ambientLoopsStarted) {
      this.syncSound2EmitterLoops();
    }
    this.onFlacStatusChange?.();
  }

  getAcousticProfile(): AcousticProfile {
    return this.currentAcousticProfile;
  }

  getAudioQualitySpec(): AudioQualitySpec {
    const rustKernel = getRustCanaryKernel();
    return resolveAudioEngineCapabilities({
      hardwareSampleRate: this.ctx?.sampleRate ?? null,
      maxChannelCount: this.ctx?.destination?.maxChannelCount ?? null,
      sound2Enabled: this.sound2Enabled,
      rustWasmReady: Boolean(rustKernel),
    });
  }

  setFlacStatusListener(cb: () => void): void {
    this.onFlacStatusChange = cb;
  }

  getFlacStatus(): { enabled: boolean; loaded: number; total: number } {
    return {
      enabled: this.flacEnabled,
      loaded: this.flacBuffers.size,
      total: ULTRA_FLAC_SOUNDS.length,
    };
  }

  setFlacEnabled(enabled: boolean): void {
    this.flacEnabled = enabled;
    if (!enabled) {
      this.stopFlacLoops();
      try {
        this.flacMusicSource?.stop();
        this.flacMusicSource?.disconnect();
      } catch {
        // ignore
      }
      this.flacMusicSource = null;
      this.flacMusicBusyUntil = 0;
    } else {
      this.preloadFlacPack();
      if (this.ctx) {
        this.syncFlacAmbientLoops();
      }
    }
    this.onFlacStatusChange?.();
  }

  preloadFlacPack(): void {
    if (this.disposed || this.flacLoadStarted || typeof window === 'undefined') return;

    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    let decoder: BaseAudioContext | null = null;
    if (OfflineCtx) {
      try {
        decoder = new OfflineCtx(2, 1, 44100);
      } catch {
        decoder = null;
      }
    }
    if (!decoder) {
      decoder = this.ensureContext();
    }
    if (!decoder) return;

    this.flacLoadStarted = true;
    const decodeTarget = decoder;
    const queue = [...ULTRA_FLAC_SOUNDS];
    const concurrency = 6;
    let completedCount = 0;

    const runWorker = async (): Promise<void> => {
      while (queue.length > 0 && !this.disposed) {
        const track = queue.shift();
        if (!track) break;
        try {
          const res = await fetch(track.url);
          if (!res.ok) continue;
          const buf = await res.arrayBuffer();
          const decoded = await decodeTarget.decodeAudioData(buf);
          if (this.disposed) return;
          this.flacBuffers.set(track.id, decoded);
          if (this.flacEnabled && this.ambientLoopsStarted) {
            this.syncFlacAmbientLoops();
          }
          completedCount++;
          if (completedCount % 4 === 0 || this.flacBuffers.size === ULTRA_FLAC_SOUNDS.length) {
            this.onFlacStatusChange?.();
          }
        } catch {
          // Graceful fallback if an individual track fails to decode
        }
      }
    };

    void Promise.all(Array.from({ length: concurrency }, () => runWorker())).then(() => {
      if (!this.disposed) {
        this.onFlacStatusChange?.();
      }
    });
  }

  private playFlacOneShot(
    id: UltraFlacTrackSpec['id'],
    bus: GainNode,
    gainScale = 1.0,
    rateJitter = 0.08,
    maxDurationSec?: number,
    baseRate = 1.0,
  ): boolean {
    if (!this.flacEnabled || !this.ctx) return false;
    const buffer = this.flacBuffers.get(id);
    if (!buffer) return false;
    const spec = ULTRA_FLAC_SOUNDS.find((t) => t.id === id);
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const rate = rateJitter > 0 ? this.jitter(baseRate, rateJitter) : baseRate;
    src.playbackRate.setValueAtTime(Math.max(0.45, Math.min(2.2, rate)), now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime((spec?.gainScale ?? 0.45) * gainScale, now);
    src.connect(g).connect(bus);
    src.start(now);
    if (maxDurationSec && maxDurationSec > 0 && maxDurationSec < buffer.duration) {
      g.gain.setTargetAtTime(0.0005, now + Math.max(0.05, maxDurationSec - 0.16), 0.08);
      src.stop(now + maxDurationSec);
    }
    return true;
  }

  private syncFlacAmbientLoops(): void {
    if (!this.flacEnabled || !this.ctx || !this.ambientLoopsStarted) return;
    const now = this.ctx.currentTime;

    const attachLoop = (
      id: UltraFlacTrackSpec['id'],
      current: AudioBufferSourceNode | null,
      targetFilter: BiquadFilterNode | null,
    ): AudioBufferSourceNode | null => {
      if (current || !targetFilter || !this.ctx) return current;
      const buf = this.flacBuffers.get(id);
      if (!buf) return null;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(targetFilter);
      src.start(now);
      return src;
    };

    const rainLoop = attachLoop('rain_storm', this.flacRainLoop, this.rainFilter);
    if (rainLoop && !this.flacRainLoop) {
      this.flacRainLoop = rainLoop;
      try {
        this.rainSource?.stop();
        this.rainSource?.disconnect();
      } catch {
        // ignore
      }
      this.rainSource = null;
    }

    const windLoop = attachLoop('wind_breeze', this.flacWindLoop, this.windFilter);
    if (windLoop && !this.flacWindLoop) {
      this.flacWindLoop = windLoop;
      try {
        this.windSource?.stop();
        this.windSource?.disconnect();
      } catch {
        // ignore
      }
      this.windSource = null;
    }

    const waterLoop = attachLoop('river_water', this.flacWaterLoop, this.waterFilter);
    if (waterLoop && !this.flacWaterLoop) {
      this.flacWaterLoop = waterLoop;
      try {
        this.waterSource?.stop();
        this.waterSource?.disconnect();
      } catch {
        // ignore
      }
      this.waterSource = null;
    }

    this.syncSound2EmitterLoops();
  }

  private stopFlacLoops(): void {
    for (const node of [this.flacRainLoop, this.flacWindLoop, this.flacWaterLoop]) {
      try {
        node?.stop();
        node?.disconnect();
      } catch {
        // ignore
      }
    }
    this.flacRainLoop = null;
    this.flacWindLoop = null;
    this.flacWaterLoop = null;
    this.stopSound2EmitterLoops();
  }

  get muted(): boolean {
    return this.settings.muted;
  }

  set muted(val: boolean) {
    this.settings.muted = val;
    this.persistSettings();
    this.syncBusGains();
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setChannelVolume(channel: AudioChannel, volume: number): void {
    this.settings[channel] = clampVolume(volume);
    if (channel === 'master' && this.settings.master > 0 && this.settings.muted) {
      this.settings.muted = false;
    }
    this.persistSettings();
    this.syncBusGains();
  }

  toggleMute(): boolean {
    this.muted = !this.settings.muted;
    return this.settings.muted;
  }

  /** Safely initializes or resumes AudioContext on the first user gesture */
  unlock(): void {
    if (this.disposed) return;
    this.ensureContext();
  }

  /**
   * Synchronizes the WebAudio 3D HRTF AudioListener with the player's camera head position & orientation.
   * Call once per rendered frame for pinpoint binaural left/right/front/back/above/below localization.
   */
  updateListenerTransform(x: number, y: number, z: number, yaw: number, pitch: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const listener = this.ctx.listener;
    if (!listener) return;
    const now = this.ctx.currentTime;

    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const fx = -sy * cp;
    const fy = sp;
    const fz = -cy * cp;
    const ux = sy * sp;
    const uy = cp;
    const uz = cy * sp;

    if (typeof listener.positionX !== 'undefined') {
      listener.positionX.setTargetAtTime(x, now, 0.015);
      listener.positionY.setTargetAtTime(y, now, 0.015);
      listener.positionZ.setTargetAtTime(z, now, 0.015);
      listener.forwardX.setTargetAtTime(fx, now, 0.015);
      listener.forwardY.setTargetAtTime(fy, now, 0.015);
      listener.forwardZ.setTargetAtTime(fz, now, 0.015);
      listener.upX.setTargetAtTime(ux, now, 0.015);
      listener.upY.setTargetAtTime(uy, now, 0.015);
      listener.upZ.setTargetAtTime(uz, now, 0.015);
    } else if (typeof listener.setPosition === 'function' && typeof listener.setOrientation === 'function') {
      listener.setPosition(x, y, z);
      listener.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  /**
   * Executes an SFX callback routed through Sound 2.0 3D Binaural HRTF PannerNode +
   * real-time voxel wall occlusion & distance air-absorption low-pass filter (with StereoPanner fallback).
   * Sounds beyond maxDistance are skipped completely to save WebAudio voices.
   */
  playSpatial(
    listener: SpatialListener,
    source: SpatialSource,
    maxDistance: number,
    playFn: () => void,
    getBlock?: (x: number, y: number, z: number) => BlockId,
  ): boolean {
    if (this.settings.muted || this.settings.sfx <= 0.001) return false;
    const spatial = computeSpatialAudioParams(listener, source, maxDistance);
    if (!spatial.audible) return false;

    const ctx = this.ensureContext();
    const baseSfx = this.sfxGain;
    if (!ctx || !baseSfx) return false;

    const now = ctx.currentTime;
    const occ = this.sound2Enabled
      ? traceSoundOcclusion(listener, source, getBlock, maxDistance)
      : { occlusionFactor: 0, filterHz: 20000, gainMul: 1, barrierWeight: 0 };

    const spatialGain = ctx.createGain();
    let occFilter: BiquadFilterNode | null = null;
    let panner3d: PannerNode | null = null;
    let stereoPanner: StereoPannerNode | null = null;

    if (this.sound2Enabled && typeof ctx.createPanner === 'function') {
      panner3d = ctx.createPanner();
      panner3d.panningModel = 'HRTF';
      panner3d.distanceModel = 'inverse';
      panner3d.refDistance = 2.6;
      panner3d.maxDistance = Math.max(6, maxDistance);
      panner3d.rolloffFactor = 1.15;
      panner3d.coneInnerAngle = 360;
      panner3d.coneOuterAngle = 360;
      if (typeof panner3d.positionX !== 'undefined') {
        panner3d.positionX.setValueAtTime(source.x, now);
        panner3d.positionY.setValueAtTime(source.y, now);
        panner3d.positionZ.setValueAtTime(source.z, now);
      } else if (typeof panner3d.setPosition === 'function') {
        panner3d.setPosition(source.x, source.y, source.z);
      }

      occFilter = ctx.createBiquadFilter();
      occFilter.type = 'lowpass';
      occFilter.frequency.setValueAtTime(occ.filterHz, now);
      occFilter.Q.setValueAtTime(0.65, now);

      spatialGain.gain.setValueAtTime(occ.gainMul, now);
      spatialGain.connect(occFilter);
      occFilter.connect(panner3d);
      panner3d.connect(baseSfx);
    } else if (typeof ctx.createStereoPanner === 'function') {
      spatialGain.gain.setValueAtTime(spatial.gainScale * occ.gainMul, now);
      stereoPanner = ctx.createStereoPanner();
      stereoPanner.pan.setValueAtTime(spatial.pan, now);
      spatialGain.connect(stereoPanner);
      stereoPanner.connect(baseSfx);
    } else {
      spatialGain.gain.setValueAtTime(spatial.gainScale * occ.gainMul, now);
      spatialGain.connect(baseSfx);
    }

    this.sfxGain = spatialGain;
    try {
      playFn();
    } finally {
      this.sfxGain = baseSfx;
      window.setTimeout(() => {
        try {
          spatialGain.disconnect();
          occFilter?.disconnect();
          panner3d?.disconnect();
          stereoPanner?.disconnect();
        } catch {
          // ignore already-disconnected nodes
        }
      }, 2800);
    }
    return true;
  }

  private loadStoredSettings(): AudioSettings {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_AUDIO_SETTINGS };
      return parseAudioSettings(localStorage.getItem(AUDIO_SETTINGS_KEY));
    } catch {
      return { ...DEFAULT_AUDIO_SETTINGS };
    }
  }

  private persistSettings(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AUDIO_SETTINGS_KEY, serializeAudioSettings(this.settings));
      }
    } catch {
      // ignore storage quota / privacy restrictions
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      // v1 Beta Studio Hi-Res Audio: prefer true 192 kHz -> 96 kHz -> native hardware rate
      const tryCreateContext = (): AudioContext | null => {
        for (const opts of [
          { sampleRate: 192000, latencyHint: 'interactive' as const },
          { sampleRate: 96000, latencyHint: 'interactive' as const },
          undefined,
        ]) {
          try {
            return opts ? new AudioCtx(opts) : new AudioCtx();
          } catch {
            // Platform DAC rejected requested rate; try next fallback
          }
        }
        return null;
      };

      this.ctx = tryCreateContext();
      if (!this.ctx) return null;

      // Enable discrete 8-channel 7.1 Surround output automatically on 7.1-capable hardware DACs
      if (this.ctx.destination && this.ctx.destination.maxChannelCount >= 8) {
        try {
          this.ctx.destination.channelCount = 8;
          this.ctx.destination.channelCountMode = 'explicit';
          this.ctx.destination.channelInterpretation = 'discrete';
        } catch {
          // Graceful fallback to 7.1 HRTF binaural stereo output
        }
      }

      // Warm up Rust WASM 32-bit float / 655.35 kHz 7.1 DSP core if loaded
      try {
        getRustCanaryKernel()?.audioRender71(64);
      } catch {
        // Non-fatal if WASM module is still loading asynchronously
      }

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      // --- Sound 2.0 v1 Beta Studio Mastering Chain ---
      // 1. Global Underwater Submersion Low-Pass Filter (20kHz open air -> ~420Hz underwater)
      this.masterLpf = this.ctx.createBiquadFilter();
      this.masterLpf.type = 'lowpass';
      this.masterLpf.frequency.value = 20000;
      this.masterLpf.Q.value = 0.72;

      // 1b. Dedicated 7.1 LFE Sub-Bass Crossover Shelf (58 Hz deep cinematic weight for thunder/TNT/Warden)
      this.lfeSubShelf = this.ctx.createBiquadFilter();
      this.lfeSubShelf.type = 'lowshelf';
      this.lfeSubShelf.frequency.value = 58;
      this.lfeSubShelf.gain.value = this.sound2Enabled ? 2.4 : 0;

      // 2. Warm Studio Mastering 3-Band EQ (sub-punch, crisp wood/stone presence, silky air)
      this.masterLowShelf = this.ctx.createBiquadFilter();
      this.masterLowShelf.type = 'lowshelf';
      this.masterLowShelf.frequency.value = 85;
      this.masterLowShelf.gain.value = this.sound2Enabled ? 2.2 : 0;

      this.masterPresence = this.ctx.createBiquadFilter();
      this.masterPresence.type = 'peaking';
      this.masterPresence.frequency.value = 3200;
      this.masterPresence.Q.value = 0.9;
      this.masterPresence.gain.value = this.sound2Enabled ? 1.4 : 0;

      this.masterAir = this.ctx.createBiquadFilter();
      this.masterAir.type = 'highshelf';
      this.masterAir.frequency.value = 10500;
      this.masterAir.gain.value = this.sound2Enabled ? 1.2 : 0;

      // 3. Mastering Bus Glue Compressor + Brickwall Safety Limiter (zero clipping!)
      this.masterCompressor = this.ctx.createDynamicsCompressor();
      this.masterCompressor.threshold.value = -14;
      this.masterCompressor.knee.value = 18;
      this.masterCompressor.ratio.value = 3.5;
      this.masterCompressor.attack.value = 0.008;
      this.masterCompressor.release.value = 0.18;

      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1.5;
      this.masterLimiter.knee.value = 3;
      this.masterLimiter.ratio.value = 20;
      this.masterLimiter.attack.value = 0.002;
      this.masterLimiter.release.value = 0.06;

      // 4. Dynamic Music Ducking Gain (ducks piano gracefully on TNT/thunder/boss roars)
      this.musicDuckGain = this.ctx.createGain();
      this.musicDuckGain.gain.value = 1.0;

      // 5. Triple True-Stereo Convolution Reverb Send Bus (Outdoor / Wooden Room / Stone Cave)
      this.reverbInput = this.ctx.createGain();
      this.reverbInput.gain.value = 1.0;
      this.outdoorReverbGain = this.ctx.createGain();
      this.roomReverbGain = this.ctx.createGain();
      this.caveReverbGain = this.ctx.createGain();
      this.outdoorReverbGain.gain.value = this.sound2Enabled ? 0.12 : 0;
      this.roomReverbGain.gain.value = 0;
      this.caveReverbGain.gain.value = 0;

      const buildConvolver = (preset: 'outdoor' | 'room' | 'cave'): ConvolverNode | null => {
        if (!this.ctx || typeof this.ctx.createConvolver !== 'function') return null;
        try {
          const irData = generateTrueStereoIR(this.ctx.sampleRate, preset);
          const buf = this.ctx.createBuffer(2, irData.length, this.ctx.sampleRate);
          buf.getChannelData(0).set(irData.left);
          buf.getChannelData(1).set(irData.right);
          const conv = this.ctx.createConvolver();
          conv.normalize = true;
          conv.buffer = buf;
          return conv;
        } catch {
          return null;
        }
      };

      this.outdoorConvolver = buildConvolver('outdoor');
      this.roomConvolver = buildConvolver('room');
      this.caveConvolver = buildConvolver('cave');

      if (this.outdoorConvolver) {
        this.reverbInput.connect(this.outdoorConvolver);
        this.outdoorConvolver.connect(this.outdoorReverbGain);
        this.outdoorReverbGain.connect(this.masterLpf);
      }
      if (this.roomConvolver) {
        this.reverbInput.connect(this.roomConvolver);
        this.roomConvolver.connect(this.roomReverbGain);
        this.roomReverbGain.connect(this.masterLpf);
      }
      if (this.caveConvolver) {
        this.reverbInput.connect(this.caveConvolver);
        this.caveConvolver.connect(this.caveReverbGain);
        this.caveReverbGain.connect(this.masterLpf);
      }

      this.musicReverbSend = this.ctx.createGain();
      this.musicReverbSend.gain.value = this.sound2Enabled ? 0.14 : 0;

      // Wire signal routing:
      this.sfxGain.connect(this.masterLpf);
      this.sfxGain.connect(this.reverbInput);
      this.ambientGain.connect(this.masterLpf);
      this.musicGain.connect(this.musicDuckGain);
      this.musicDuckGain.connect(this.masterLpf);
      this.musicDuckGain.connect(this.musicReverbSend);
      this.musicReverbSend.connect(this.reverbInput);

      this.masterLpf
        .connect(this.lfeSubShelf)
        .connect(this.masterLowShelf)
        .connect(this.masterPresence)
        .connect(this.masterAir)
        .connect(this.masterCompressor)
        .connect(this.masterLimiter)
        .connect(this.masterGain)
        .connect(this.ctx.destination);

      this.whiteNoiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 1.5);
      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(this.ctx, 3.0);
      this.syncBusGains(true);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.ambientLoopsStarted && this.ctx.state === 'running') {
      this.startAmbientLoops();
    }

    if (this.flacEnabled && !this.flacLoadStarted) {
      this.preloadFlacPack();
    }

    return this.ctx;
  }

  private syncBusGains(immediate = false): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.ambientGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const masterVal = this.settings.muted ? 0 : this.settings.master;

    if (immediate) {
      this.masterGain.gain.setValueAtTime(masterVal, now);
      this.sfxGain.gain.setValueAtTime(this.settings.sfx, now);
      this.ambientGain.gain.setValueAtTime(this.settings.ambient, now);
      this.musicGain.gain.setValueAtTime(this.settings.music, now);
    } else {
      this.masterGain.gain.setTargetAtTime(masterVal, now, 0.03);
      this.sfxGain.gain.setTargetAtTime(this.settings.sfx, now, 0.03);
      this.ambientGain.gain.setTargetAtTime(this.settings.ambient, now, 0.05);
      this.musicGain.gain.setTargetAtTime(this.settings.music, now, 0.05);
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /** Paul Kellet's filtered pink noise for natural rain, wind, and underwater ambience */
  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private startAmbientLoops(): void {
    if (this.ambientLoopsStarted || !this.ctx || !this.ambientGain || !this.pinkNoiseBuffer) return;
    this.ambientLoopsStarted = true;
    const now = this.ctx.currentTime;

    // 1. Continuous rain noise bed
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.pinkNoiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.setValueAtTime(1600, now);
    rainFilter.Q.setValueAtTime(0.65, now);
    const rainGain = this.ctx.createGain();
    rainGain.gain.setValueAtTime(0.0001, now);
    rainSrc.connect(rainFilter).connect(rainGain).connect(this.ambientGain);
    rainSrc.start(now);
    this.rainSource = rainSrc;
    this.rainFilter = rainFilter;
    this.rainGainNode = rainGain;

    // 2. Continuous wind breeze / snowstorm howl bed
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.pinkNoiseBuffer;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(480, now);
    windFilter.Q.setValueAtTime(1.8, now);
    const windGain = this.ctx.createGain();
    windGain.gain.setValueAtTime(0.0001, now);
    windSrc.connect(windFilter).connect(windGain).connect(this.ambientGain);
    windSrc.start(now, 0.9);
    this.windSource = windSrc;
    this.windFilter = windFilter;
    this.windGainNode = windGain;

    // 3. Continuous underwater muffled sub-drone
    const waterSrc = this.ctx.createBufferSource();
    waterSrc.buffer = this.pinkNoiseBuffer;
    waterSrc.loop = true;
    const waterFilter = this.ctx.createBiquadFilter();
    waterFilter.type = 'lowpass';
    waterFilter.frequency.setValueAtTime(220, now);
    waterFilter.Q.setValueAtTime(1.2, now);
    const waterGain = this.ctx.createGain();
    waterGain.gain.setValueAtTime(0.0001, now);
    waterSrc.connect(waterFilter).connect(waterGain).connect(this.ambientGain);
    waterSrc.start(now, 1.8);
    this.waterSource = waterSrc;
    this.waterFilter = waterFilter;
    this.waterGainNode = waterGain;

    if (this.flacEnabled) {
      this.syncFlacAmbientLoops();
    }
  }

  private getSfxBus(): { ctx: AudioContext; bus: GainNode } | null {
    if (computeBusGain(this.settings.master, this.settings.sfx, this.settings.muted) <= 0.001) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return null;
    return { ctx, bus: this.sfxGain };
  }

  private jitter(base: number, amount = 0.08): number {
    return base * (1 + (Math.random() * 2 - 1) * amount);
  }

  private canFireSfx(key: string, minIntervalMs: number): boolean {
    const nowMs = this.ctx ? this.ctx.currentTime * 1000 : performance.now();
    return this.sfxLimiter.canTrigger(key, nowMs, minIntervalMs);
  }

  // --- Player Movement SFX ---

  playFootstep(
    material: SoundMaterial,
    sprinting = false,
    sneaking = false,
    wet = false,
    armored = false,
  ): void {
    if (!this.canFireSfx('step', 55)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    const now = ctx.currentTime;
    const volScale = sneaking ? 0.42 : sprinting ? 1.24 : 1.0;

    // Sound 2.0 Presence Footsteps: rain-wet surface splash + subtle stride gear weight
    if (this.sound2Enabled && !sneaking) {
      if (wet && material !== 'water') {
        this.playFlacOneShot('step_water', bus, sprinting ? 0.28 : 0.18, 0.15, 0.22, 1.24);
      }
      if (armored) {
        const gearSrc = ctx.createBufferSource();
        gearSrc.buffer = this.whiteNoiseBuffer;
        const gearFilter = ctx.createBiquadFilter();
        gearFilter.type = 'bandpass';
        gearFilter.frequency.setValueAtTime(this.jitter(2900, 0.16), now);
        gearFilter.Q.setValueAtTime(5.2, now);
        const gearGain = ctx.createGain();
        gearGain.gain.setValueAtTime(sprinting ? 0.026 : 0.015, now);
        gearGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.045);
        gearSrc.connect(gearFilter).connect(gearGain).connect(bus);
        gearSrc.start(now, Math.random() * 0.4);
        gearSrc.stop(now + 0.055);
      }
    }

    const flacStepId: UltraFlacTrackSpec['id'] =
      material === 'stone'
        ? 'step_stone'
        : material === 'wood'
          ? 'step_wood'
          : material === 'water'
            ? 'step_water'
            : material === 'snow'
              ? 'step_snow'
              : material === 'sand'
                ? 'step_sand'
                : material === 'glass'
                  ? 'step_glass'
                  : material === 'leaves'
                    ? 'dig_leaves'
                    : 'step_dirt';
    if (
      this.playFlacOneShot(
        flacStepId,
        bus,
        (material === 'leaves' ? 0.55 : 0.92) * volScale,
        0.11,
        0.4,
        sprinting ? 1.08 : 1.0,
      )
    ) {
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (material === 'stone') {
      filter.type = 'bandpass';
      filter.frequency.value = this.jitter(sprinting ? 1020 : 880, 0.14);
      filter.Q.value = 2.6;
      gain.gain.setValueAtTime(0.085 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    } else if (material === 'wood') {
      filter.type = 'bandpass';
      filter.frequency.value = this.jitter(410, 0.12);
      filter.Q.value = 3.2;
      gain.gain.setValueAtTime(0.095 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    } else if (material === 'water') {
      filter.type = 'lowpass';
      filter.frequency.value = this.jitter(720, 0.2);
      gain.gain.setValueAtTime(0.115 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    } else if (material === 'leaves') {
      filter.type = 'highpass';
      filter.frequency.value = this.jitter(1900, 0.16);
      gain.gain.setValueAtTime(0.055 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    } else if (material === 'snow') {
      filter.type = 'bandpass';
      filter.frequency.value = this.jitter(1950, 0.14);
      filter.Q.value = 1.1;
      gain.gain.setValueAtTime(0.07 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    } else if (material === 'sand') {
      filter.type = 'bandpass';
      filter.frequency.value = this.jitter(1550, 0.15);
      filter.Q.value = 1.0;
      gain.gain.setValueAtTime(0.065 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    } else {
      // grass / dirt
      filter.type = 'bandpass';
      filter.frequency.value = this.jitter(1080, 0.15);
      filter.Q.value = 1.3;
      gain.gain.setValueAtTime(0.068 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    }

    src.connect(filter).connect(gain).connect(bus);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.16);
  }

  playJump(material: SoundMaterial): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot(material === 'stone' ? 'step_stone' : 'step_dirt', bus, 0.52, 0.1, 0.25, 1.18)) {
      return;
    }
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(material === 'stone' ? 680 : 480, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + 0.075);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.042, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    src.connect(filter).connect(gain).connect(bus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + 0.085);
  }

  playLand(material: SoundMaterial, heavy: boolean): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('fall_land', bus, heavy ? 1.15 : 0.7, 0.1, 0.45, heavy ? 0.92 : 1.08)) {
      return;
    }
    const now = ctx.currentTime;

    // Surface crunch/thud
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = material === 'stone' ? 950 : material === 'snow' ? 1400 : 720;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(heavy ? 0.19 : 0.095, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.14 : 0.085));
    src.connect(filter).connect(nGain).connect(bus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + 0.15);

    // Low impact body thump
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 115 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (heavy ? 0.13 : 0.08));
    oGain.gain.setValueAtTime(heavy ? 0.18 : 0.08, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.14 : 0.09));
    osc.connect(oGain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playWaterSplash(entering: boolean): void {
    if (!this.canFireSfx('splash', 90)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('splash', bus, entering ? 1.05 : 0.72, 0.1, 0.9, entering ? 0.96 : 1.12)) {
      return;
    }
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(entering ? 1200 : 750, now);
    filter.frequency.exponentialRampToValueAtTime(entering ? 320 : 1350, now + 0.24);
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(entering ? 0.18 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(filter).connect(gain).connect(bus);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.28);
  }

  playSwimStroke(): void {
    const out = this.getSfxBus();
    if (!out || !this.pinkNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('step_water', bus, 0.78, 0.12, 0.42, 0.88)) {
      return;
    }
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.18);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(filter).connect(gain).connect(bus);
    src.start(now, Math.random() * 1.2);
    src.stop(now + 0.22);
  }

  // --- Block Mining & Placement SFX ---

  playMineTick(material: SoundMaterial, progress = 0): void {
    if (!this.canFireSfx('mine', 45)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    const pitchRise = 1 + Math.max(0, Math.min(1, progress)) * 0.22;

    const flacDigId: UltraFlacTrackSpec['id'] =
      material === 'stone' || material === 'glass'
        ? 'dig_stone'
        : material === 'wood'
          ? 'dig_wood'
          : material === 'leaves'
            ? 'dig_leaves'
            : material === 'sand' || material === 'snow'
              ? 'dig_gravel'
              : 'dig_dirt';
    if (this.playFlacOneShot(flacDigId, bus, 0.72, 0.08, 0.24, pitchRise)) {
      return;
    }

    const now = ctx.currentTime;
    // Tonal strike
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = material === 'stone' || material === 'glass' ? 'triangle' : 'square';
    const baseFreq =
      material === 'glass'
        ? 860
        : material === 'stone'
          ? 340
          : material === 'wood'
            ? 205
            : material === 'snow' || material === 'sand'
              ? 165
              : 145;
    osc.frequency.setValueAtTime(this.jitter(baseFreq * pitchRise, 0.1), now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.52 * pitchRise, now + 0.048);
    gain.gain.setValueAtTime(material === 'leaves' ? 0.025 : 0.058, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.054);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.06);

    // Subtle grit/surface scrape
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = this.jitter(
      material === 'leaves' || material === 'snow' ? 2100 : material === 'stone' ? 1250 : 840,
      0.14,
    );
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(material === 'leaves' ? 0.065 : 0.04, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(filter).connect(nGain).connect(bus);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.06);
  }

  playBlockBreak(material: SoundMaterial): void {
    if (!this.canFireSfx('break', 35)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    const flacBreakId: UltraFlacTrackSpec['id'] =
      material === 'glass'
        ? 'break_glass'
        : material === 'stone'
          ? 'dig_stone'
          : material === 'wood'
            ? 'dig_wood'
            : material === 'leaves'
              ? 'dig_leaves'
              : material === 'sand' || material === 'snow'
                ? 'dig_gravel'
                : 'break_node';
    if (this.playFlacOneShot(flacBreakId, bus, 1.05, 0.1, 0.55, 0.94)) {
      return;
    }

    const now = ctx.currentTime;
    // Textured shatter / crunch noise burst
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = material === 'leaves' ? 'highpass' : 'bandpass';
    filter.frequency.value = this.jitter(
      material === 'glass'
        ? 3100
        : material === 'snow' || material === 'sand'
          ? 1750
          : material === 'stone'
            ? 740
            : material === 'wood'
              ? 460
              : 1020,
      0.12,
    );
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.165, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter).connect(nGain).connect(bus);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.15);

    if (material === 'glass') {
      // Sparkling crystalline glass shards
      const freqs = [1820, 2340, 2890];
      freqs.forEach((f, idx) => {
        const t = now + idx * 0.025;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(this.jitter(f, 0.1), t);
        g.gain.setValueAtTime(0.075, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        osc.connect(g).connect(bus);
        osc.start(t);
        osc.stop(t + 0.12);
      });
      return;
    }

    // Tactile low-mid break pop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.jitter(material === 'stone' ? 225 : material === 'wood' ? 195 : 155, 0.1), now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.11);
    gain.gain.setValueAtTime(0.125, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playBlockPlace(material: SoundMaterial): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    const flacPlaceId: UltraFlacTrackSpec['id'] =
      material === 'stone' || material === 'glass'
        ? 'place_stone'
        : 'place_block';
    if (this.playFlacOneShot(flacPlaceId, bus, 0.96, 0.09, 0.38, material === 'wood' ? 1.06 : 0.98)) {
      return;
    }

    const now = ctx.currentTime;
    // Grounded tonal thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = material === 'wood' ? 'triangle' : 'sine';
    const f =
      material === 'glass'
        ? 540
        : material === 'stone'
          ? 255
          : material === 'wood'
            ? 195
            : material === 'snow' || material === 'sand'
              ? 135
              : 155;
    osc.frequency.setValueAtTime(this.jitter(f, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.54, now + 0.085);
    gain.gain.setValueAtTime(0.145, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.1);

    // Subtle material contact snap
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = material === 'stone' ? 1150 : material === 'wood' ? 680 : 1450;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.055, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(filter).connect(nGain).connect(bus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + 0.06);
  }

  // --- Interaction, Combat & World SFX ---

  playPickup(): void {
    if (!this.canFireSfx('pickup', 40)) return;
    const out = this.getSfxBus();
    if (!out) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('pickup', bus, 0.95, 0.12, 0.35)) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(520, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.085);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playSwing(): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('bow_shoot', bus, 0.4, 0.12, 0.2, 1.35)) {
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.07);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    src.connect(filter).connect(gain).connect(bus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + 0.085);
  }

  playHurt(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('hurt', bus, 1.0, 0.1, 0.45)) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(78, now + 0.16);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playEat(): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('eat', bus, 1.0, 0.1, 0.65)) {
      return;
    }
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.08;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = this.jitter(1400, 0.2);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      src.connect(filter).connect(gain).connect(bus);
      src.start(t, Math.random() * 0.3);
      src.stop(t + 0.065);
    }
  }

  playExplosion(): void {
    if (!this.canFireSfx('explosion', 75)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    this.duckMusic(0.45, 2.2);
    const { ctx, bus } = out;
    const playedBlast = this.playFlacOneShot('tnt_explode', bus, 1.05, 0.08, 2.0);
    if (playedBlast) {
      this.playFlacOneShot('thunder_boom', bus, 0.45, 0.12, 2.2);
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter).connect(gain).connect(bus);
    src.start(now);
    src.stop(now + 0.5);
  }

  playCreeperHiss(): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('tnt_ignite', bus, 0.95, 0.06, 0.95)) {
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2400;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    src.connect(filter).connect(gain).connect(bus);
    src.start(now);
    src.stop(now + 0.52);
  }

  playBowShoot(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('bow_shoot', bus, 1.0, 0.08, 0.55)) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.jitter(380, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.14);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playDoorToggle(opening: boolean): void {
    const out = this.getSfxBus();
    if (!out) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot(opening ? 'door_open' : 'door_close', bus, 1.0, 0.06, 0.5)) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(opening ? 145 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 230 : 120, now + 0.11);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playChestOpen(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const { ctx, bus } = out;
    if (this.playFlacOneShot('chest_open', bus, 1.0, 0.05, 0.75)) {
      return;
    }
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain).connect(bus);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  // --- Environmental Ambient Soundscape & Procedural Piano Music ---

  /** Quiet continuous ambient loops smoothly (e.g., on pause or title screen) */
  silenceAmbient(): void {
    if (!this.ctx || !this.ambientLoopsStarted) return;
    const now = this.ctx.currentTime;
    this.rainGainNode?.gain.setTargetAtTime(0.0001, now, 0.12);
    this.windGainNode?.gain.setTargetAtTime(0.0001, now, 0.12);
    this.waterGainNode?.gain.setTargetAtTime(0.0001, now, 0.12);
    this.lastRainGain = 0.0001;
    this.lastWindGain = 0.0001;
    this.lastWaterGain = 0.0001;
    this.silenceSound2Emitters();
  }

  updateEnvironment(dt: number, env: AmbientEnvironmentState): void {
    if (this.disposed || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.ambientLoopsStarted) {
      this.startAmbientLoops();
    }

    const mix = computeAmbientMix(env);
    const now = this.ctx.currentTime;

    // Throttle continuous AudioParam automation to ~10Hz + epsilon-guard to eliminate redundant scheduling
    this.ambientParamAccum += dt;
    if (this.ambientParamAccum >= 0.1) {
      this.ambientParamAccum = 0;
      const ambBusActive = computeBusGain(this.settings.master, this.settings.ambient, this.settings.muted) > 0.002;
      if (ambBusActive) {
        if (this.rainGainNode && this.rainFilter) {
          const targetGain = Math.max(0.0001, mix.rainGain);
          if (Math.abs(targetGain - this.lastRainGain) > 0.004) {
            this.lastRainGain = targetGain;
            this.rainGainNode.gain.setTargetAtTime(targetGain, now, 0.22);
          }
          if (Math.abs(mix.rainFilterHz - this.lastRainHz) > 15) {
            this.lastRainHz = mix.rainFilterHz;
            this.rainFilter.frequency.setTargetAtTime(mix.rainFilterHz, now, 0.2);
          }
        }
        if (this.windGainNode && this.windFilter) {
          const swell = 0.85 + Math.sin(now * 0.42) * 0.2;
          const targetWindGain = Math.max(0.0001, mix.windGain * swell);
          const targetWindHz = mix.windFilterHz * (0.92 + Math.sin(now * 0.28) * 0.12);
          if (Math.abs(targetWindGain - this.lastWindGain) > 0.004) {
            this.lastWindGain = targetWindGain;
            this.windGainNode.gain.setTargetAtTime(targetWindGain, now, 0.28);
          }
          if (Math.abs(targetWindHz - this.lastWindHz) > 12) {
            this.lastWindHz = targetWindHz;
            this.windFilter.frequency.setTargetAtTime(targetWindHz, now, 0.25);
          }
        }
        if (this.waterGainNode) {
          const targetWater = Math.max(0.0001, mix.underwaterGain);
          if (Math.abs(targetWater - this.lastWaterGain) > 0.004) {
            this.lastWaterGain = targetWater;
            this.waterGainNode.gain.setTargetAtTime(targetWater, now, 0.14);
          }
        }
      }
    }

    // Periodic underwater bubbles
    if (env.underwater && computeBusGain(this.settings.master, this.settings.ambient, this.settings.muted) > 0.01) {
      this.bubbleTimer -= dt;
      if (this.bubbleTimer <= 0) {
        this.bubbleTimer = 1.2 + Math.random() * 1.8;
        this.playUnderwaterBubble();
      }
    }

    // Periodic biome wildlife (daytime birdsong or nighttime crickets)
    if (
      mix.wildlifeMode !== 'none' &&
      computeBusGain(this.settings.master, this.settings.ambient, this.settings.muted) > 0.01
    ) {
      this.wildlifeTimer -= dt;
      if (this.wildlifeTimer <= 0) {
        if (mix.wildlifeMode === 'birds') {
          this.wildlifeTimer = 4.5 + Math.random() * 6.5;
          this.playBirdChirp();
        } else {
          this.wildlifeTimer = 2.6 + Math.random() * 3.8;
          this.playCricketChirp();
        }
      }
    }

    // Play active Jukebox music disc or calm procedural exploration piano music
    if (this.jukeboxDisc) {
      this.stepJukebox(dt);
    } else {
      this.stepAmbientMusic(dt, env.isNight);
    }
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.ambientGain) return;
    if (this.playFlacOneShot('forest_birds', this.ambientGain, 0.78, 0.05, 5.2)) {
      this.wildlifeTimer = 11.5 + Math.random() * 8.0;
      return;
    }
    const now = this.ctx.currentTime;
    const base = 2400 + Math.random() * 950;
    const notes = Math.random() > 0.45 ? [base, base * 1.18, base * 1.06] : [base, base * 1.24];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.ambientGain) return;
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t + 0.08);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.022, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0002, t + 0.095);
      osc.connect(gain).connect(this.ambientGain);
      osc.start(t);
      osc.stop(t + 0.1);
    });
  }

  private playCricketChirp(): void {
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const freq = 4150 + Math.random() * 280;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.011, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0002, t + 0.042);
      osc.connect(gain).connect(this.ambientGain);
      osc.start(t);
      osc.stop(t + 0.048);
    }
  }

  private playUnderwaterBubble(): void {
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const startF = 240 + Math.random() * 180;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(startF * 2.1, now + 0.12);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0002, now + 0.13);
    osc.connect(gain).connect(this.ambientGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  stepAmbientMusic(dt: number, isNight: boolean): void {
    if (
      computeBusGain(this.settings.master, this.settings.music, this.settings.muted) <= 0.005 ||
      !this.ctx ||
      !this.musicGain ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;

    // Prefer lossless 24-bit FLAC calm piano soundtrack (alternating calm_cube & ambient_piano)
    const musicCandidates: UltraFlacTrackSpec['id'][] =
      this.musicStep % 2 === 0 ? ['calm_cube', 'ambient_piano'] : ['ambient_piano', 'calm_cube'];
    const chosenMusicId = this.flacEnabled
      ? musicCandidates.find((id) => this.flacBuffers.has(id))
      : undefined;
    if (chosenMusicId) {
      const nowSec = this.ctx.currentTime;
      if (nowSec >= this.flacMusicBusyUntil) {
        const buf = this.flacBuffers.get(chosenMusicId)!;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(isNight ? 0.95 : 1.0, nowSec);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, nowSec);
        g.gain.linearRampToValueAtTime(0.36, nowSec + 1.4);
        src.connect(g).connect(this.musicGain);
        src.start(nowSec);
        this.flacMusicSource = src;
        this.musicStep++;
        this.flacMusicBusyUntil = nowSec + buf.duration + 6.0;
        this.musicTimer = buf.duration + 6.0 + Math.random() * 6.0;
        return;
      }
    }

    this.musicTimer = 2.8 + Math.random() * 2.7;
    const dayScale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    const nightScale = [220.0, 246.94, 261.63, 329.63, 392.0, 440.0, 493.88];
    const scale = isNight ? nightScale : dayScale;

    const now = this.ctx.currentTime;
    const rootIdx = (this.musicStep * 3 + Math.floor(Math.random() * 2)) % scale.length;
    this.musicStep++;
    const notes = [scale[rootIdx]];
    if (Math.random() > 0.35) {
      notes.push(scale[(rootIdx + 2) % scale.length]);
    }

    for (const freq of notes) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0004, now + 2.6);
      osc.connect(filter).connect(gain).connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 2.7);
    }
  }

  /** Warm acoustic wooden-harp / marimba advancement toast chime (matches serious Minecraft tone) */
  playAdvancement(): void {
    const out = this.getSfxBus();
    if (!out) return;
    if (this.playFlacOneShot('level_up', out.bus, 0.88, 0.015)) return;
    const now = out.ctx.currentTime;
    const notes: Array<[number, number, number]> = [
      [0.0, 392.0, 0.11],
      [0.0, 196.0, 0.06],
      [0.09, 493.88, 0.10],
      [0.18, 587.33, 0.11],
      [0.27, 783.99, 0.12],
    ];
    notes.forEach(([delay, freq, peak]) => {
      const t = now + delay;
      const osc = out.ctx.createOscillator();
      const overtone = out.ctx.createOscillator();
      const lpf = out.ctx.createBiquadFilter();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      overtone.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      overtone.frequency.setValueAtTime(freq * 2.0, t);
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(2100, t);
      lpf.frequency.exponentialRampToValueAtTime(900, t + 0.55);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.62);
      const ovGain = out.ctx.createGain();
      ovGain.gain.setValueAtTime(0.18, t);
      osc.connect(lpf);
      overtone.connect(ovGain).connect(lpf);
      lpf.connect(gain).connect(out.bus);
      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.65);
      overtone.stop(t + 0.65);
    });
  }

  /** Soft cloth/wooden toss foley when dropping an item with Q */
  playItemDrop(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(this.jitter(1150, 0.12), now);
      bp.Q.value = 1.4;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.065, now + 0.012);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.4);
      src.stop(now + 0.095);
    }
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(250, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.075);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /** Metallic forged iron ring when repairing/renaming on an Anvil */
  playAnvilClang(): void {
    const out = this.getSfxBus();
    if (!out) return;
    if (this.playFlacOneShot('anvil_clang', out.bus, 1.0, 0.05)) return;
    const now = out.ctx.currentTime;
    const partials = [462, 895, 1340, 2110];
    partials.forEach((f, idx) => {
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(this.jitter(f, 0.03), now);
      gain.gain.setValueAtTime(0.14 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.0006, now + (idx === 0 ? 0.58 : 0.34));
      osc.connect(gain).connect(out.bus);
      osc.start(now);
      osc.stop(now + 0.62);
    });
  }

  /** Warm harmonic resonance when activating a Beacon beam or buff */
  playBeaconActivate(): void {
    const out = this.getSfxBus();
    if (!out) return;
    if (this.playFlacOneShot('enchant', out.bus, 0.95, 0.03)) return;
    const now = out.ctx.currentTime;
    const chord = [220.0, 329.63, 440.0, 659.25];
    chord.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = out.ctx.createOscillator();
      const lpf = out.ctx.createBiquadFilter();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      lpf.type = 'lowpass';
      lpf.frequency.value = 1800;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.85);
      osc.connect(lpf).connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.9);
    });
  }

  /** Crisp mechanical brass slide click when extending/retracting the Spyglass */
  playSpyglassClick(zoomIn: boolean): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(zoomIn ? 1800 : 1400, now);
      bp.frequency.exponentialRampToValueAtTime(zoomIn ? 2600 : 950, now + 0.055);
      bp.Q.value = 3.2;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.075, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.06);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.4);
      src.stop(now + 0.065);
    }
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(zoomIn ? 480 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(zoomIn ? 660 : 390, now + 0.045);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Natural warm horse whinny when mounting or jumping */
  playHorseNeigh(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(245, now + 0.34);
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 760;
    filter.Q.value = 2.8;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(filter).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  /** Warm sizzle pop when placing/finishing meat on a Campfire */
  playCampfireSizzle(): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    if (this.playFlacOneShot('campfire_crackle', out.bus, 0.65, 0.08, 1.4)) return;
    const now = out.ctx.currentTime;
    const src = out.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2800;
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.26);
  }

  /** Damped iron-rail wheel clack while rolling in a minecart */
  playMinecartClick(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = this.jitter(1180, 0.14);
      bp.Q.value = 2.6;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.055, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.4);
      src.stop(now + 0.048);
    }
    const osc = out.ctx.createOscillator();
    const lpf = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.jitter(220, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.035);
    lpf.type = 'lowpass';
    lpf.frequency.value = 540;
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);
    osc.connect(lpf).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.048);
  }

  /** Heavy mechanical stone-and-wood piston thrust / retract thump */
  playPiston(extending: boolean): void {
    if (!this.canFireSfx('piston', 65)) return;
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(extending ? 420 : 620, now);
      bp.frequency.exponentialRampToValueAtTime(extending ? 760 : 320, now + 0.13);
      bp.Q.value = 1.6;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.12, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.3);
      src.stop(now + 0.16);
    }
    const osc = out.ctx.createOscillator();
    const lpf = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(extending ? 110 : 155, now);
    osc.frequency.exponentialRampToValueAtTime(extending ? 155 : 78, now + 0.12);
    lpf.type = 'lowpass';
    lpf.frequency.value = 380;
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(lpf).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** Crisp stone button / wooden lever redstone click */
  playRedstoneClick(high = true): void {
    if (!this.canFireSfx('redstone', 55)) return;
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = high ? 1750 : 1280;
      bp.Q.value = 3.5;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.09, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.3);
      src.stop(now + 0.036);
    }
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(high ? 460 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 240 : 190, now + 0.028);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.034);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  /** Hissing steam burst when flowing Water meets Lava to forge Cobblestone / Obsidian */
  playSteamHiss(): void {
    if (!this.canFireSfx('steam', 110)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const now = out.ctx.currentTime;
    const src = out.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3400;
    filter.Q.value = 1.2;
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.38);
  }

  // --- Procedural Jukebox Music Disc Sequencer ---

  startJukeboxTrack(discId: BlockId): boolean {
    const info = getMusicDiscInfo(discId);
    if (!info) return false;
    this.ensureContext();
    this.jukeboxDisc = info;
    this.jukeboxStep = 0;
    this.jukeboxTimer = 0.05;
    return true;
  }

  stopJukebox(): void {
    this.jukeboxDisc = null;
    this.jukeboxStep = 0;
    this.jukeboxTimer = 0;
  }

  getActiveJukeboxDisc(): MusicDiscInfo | null {
    return this.jukeboxDisc;
  }

  stepJukebox(dt: number): void {
    const disc = this.jukeboxDisc;
    if (!disc || !this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
    if (computeBusGain(this.settings.master, this.settings.music, this.settings.muted) <= 0.005) return;

    this.jukeboxTimer -= dt;
    if (this.jukeboxTimer > 0) return;

    const stepSec = 60 / disc.tempoBpm / 2; // eighth-note pulse
    this.jukeboxTimer = stepSec;
    const now = this.ctx.currentTime;

    const leadFreq = disc.melody[this.jukeboxStep % disc.melody.length];
    const bassFreq = disc.bass[this.jukeboxStep % disc.bass.length];
    this.jukeboxStep++;

    if (leadFreq > 0) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = disc.wave;
      osc.frequency.setValueAtTime(leadFreq, now);
      filter.type = 'lowpass';
      filter.frequency.value = disc.wave === 'sawtooth' ? 1450 : 1950;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + stepSec * 1.45);
      osc.connect(filter).connect(gain).connect(this.musicGain);
      osc.start(now);
      osc.stop(now + stepSec * 1.5);
    }

    if (bassFreq > 0) {
      const bOsc = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bOsc.type = 'triangle';
      bOsc.frequency.setValueAtTime(bassFreq, now);
      bGain.gain.setValueAtTime(0.0001, now);
      bGain.gain.linearRampToValueAtTime(0.075, now + 0.015);
      bGain.gain.exponentialRampToValueAtTime(0.0005, now + stepSec * 1.8);
      bOsc.connect(bGain).connect(this.musicGain);
      bOsc.start(now);
      bOsc.stop(now + stepSec * 1.85);
    }
  }

  // --- Pack 2: The End, Ender Dragon, Enderman & Firework Rocket SFX ---

  private sfxOut(): { ctx: AudioContext; bus: GainNode } | null {
    if (this.muted || !this.ctx || !this.sfxGain) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return { ctx: this.ctx, bus: this.sfxGain };
  }

  playEndermanTeleport(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1600, now + 0.16);
      bp.Q.value = 1.8;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.11, now + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.3);
      src.stop(now + 0.24);
    }
    const osc = out.ctx.createOscillator();
    const lpf = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.21);
    lpf.type = 'lowpass';
    lpf.frequency.value = 950;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    osc.connect(lpf).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playEndermanScream(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc1 = out.ctx.createOscillator();
    const osc2 = out.ctx.createOscillator();
    const filter = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(145, now);
    osc1.frequency.exponentialRampToValueAtTime(340, now + 0.22);
    osc1.frequency.exponentialRampToValueAtTime(110, now + 0.62);
    osc2.frequency.setValueAtTime(153, now);
    osc2.frequency.exponentialRampToValueAtTime(358, now + 0.24);
    osc2.frequency.exponentialRampToValueAtTime(104, now + 0.62);
    filter.type = 'bandpass';
    filter.frequency.value = 640;
    filter.Q.value = 2.6;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.66);
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(out.bus);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.68);
    osc2.stop(now + 0.68);
  }

  playDragonRoar(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.pinkNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      const lp = out.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(480, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 0.95);
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.22, now + 0.08);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      src.connect(lp).connect(ng).connect(out.bus);
      src.start(now);
      src.stop(now + 1.08);
    }
    const osc = out.ctx.createOscillator();
    const sub = out.ctx.createOscillator();
    const filter = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    sub.type = 'sine';
    osc.frequency.setValueAtTime(112, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.95);
    sub.frequency.setValueAtTime(58, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.95);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.95);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain).connect(out.bus);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 1.08);
    sub.stop(now + 1.08);
  }

  playFireworkLaunch(): void {
    const out = this.sfxOut();
    if (!out || !this.whiteNoiseBuffer) return;
    const now = out.ctx.currentTime;
    const src = out.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(3400, now + 0.42);
    filter.Q.value = 1.6;
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + 0.5);
  }

  playFireworkBurst(): void {
    const out = this.sfxOut();
    if (!out || !this.whiteNoiseBuffer) return;
    const now = out.ctx.currentTime;
    const src = out.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.45);
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now, Math.random() * 0.2);
    src.stop(now + 0.5);
  }

  playEndPortalActivate(): void {
    const out = this.sfxOut();
    if (!out) return;
    if (this.playFlacOneShot('portal', out.bus, 1.0, 0.03)) return;
    const now = out.ctx.currentTime;
    const notes = [146.83, 220, 293.66, 440];
    notes.forEach((f, idx) => {
      const osc = out.ctx.createOscillator();
      const lpf = out.ctx.createBiquadFilter();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.09;
      osc.frequency.setValueAtTime(f, t);
      lpf.type = 'lowpass';
      lpf.frequency.value = 1200;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.85);
      osc.connect(lpf).connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.9);
    });
  }

  // --- Expansion Audio Synthesizers (Note Block, Amethyst, Sculk, Warden, Totem, Trident, Thunder, Raid Horn) ---

  playNoteBlock(pitch: number, instrument: 'harp' | 'bass' | 'bell' | 'snare' = 'harp'): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const clamped = Math.max(0, Math.min(24, pitch));
    const freq = 185 * Math.pow(2, clamped / 12) * (instrument === 'bass' ? 0.5 : instrument === 'bell' ? 2.0 : 1.0);
    const osc = out.ctx.createOscillator();
    const lpf = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = instrument === 'bell' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    lpf.type = 'lowpass';
    lpf.frequency.value = instrument === 'bell' ? 3200 : 1800;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + (instrument === 'bell' ? 0.72 : 0.42));
    osc.connect(lpf).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  playAmethystChime(): void {
    const out = this.sfxOut();
    if (!out) return;
    if (this.playFlacOneShot('xp_orb', out.bus, 0.78, 0.08, 0.45, 1.08)) return;
    const now = out.ctx.currentTime;
    const freqs = [880.0, 1174.66, 1567.98];
    freqs.forEach((f, i) => {
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(this.jitter(f, 0.03), t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.48);
      osc.connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  playSculkClick(): void {
    if (!this.canFireSfx('sculk', 140)) return;
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const lpf = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.075);
    lpf.type = 'lowpass';
    lpf.frequency.value = 1100;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
    osc.connect(lpf).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playWardenSonicBoom(): void {
    const out = this.sfxOut();
    if (!out) return;
    this.duckMusic(0.42, 2.0);
    const now = out.ctx.currentTime;
    if (this.pinkNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      const lp = out.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.65);
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.24, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      src.connect(lp).connect(ng).connect(out.bus);
      src.start(now);
      src.stop(now + 0.72);
    }
    const osc = out.ctx.createOscillator();
    const sub = out.ctx.createOscillator();
    const lpf = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    sub.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.58);
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.65);
    lpf.type = 'lowpass';
    lpf.frequency.value = 620;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.25, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.68);
    osc.connect(lpf);
    sub.connect(lpf);
    lpf.connect(gain).connect(out.bus);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.72);
    sub.stop(now + 0.72);
  }

  playTotemResurrect(): void {
    const out = this.sfxOut();
    if (!out) return;
    if (this.playFlacOneShot('enchant', out.bus, 1.05, 0.02)) {
      this.playFlacOneShot('level_up', out.bus, 0.65, 0.02);
      return;
    }
    const now = out.ctx.currentTime;
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((f, idx) => {
      const osc = out.ctx.createOscillator();
      const lpf = out.ctx.createBiquadFilter();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.06;
      osc.frequency.setValueAtTime(f, t);
      lpf.type = 'lowpass';
      lpf.frequency.value = 2000;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0006, t + 0.72);
      osc.connect(lpf).connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.76);
    });
  }

  playTridentThrow(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    if (this.whiteNoiseBuffer) {
      const src = out.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = out.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.2);
      bp.Q.value = 1.6;
      const ng = out.ctx.createGain();
      ng.gain.setValueAtTime(0.12, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(bp).connect(ng).connect(out.bus);
      src.start(now, Math.random() * 0.3);
      src.stop(now + 0.24);
    }
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.2);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playLightningThunder(): void {
    const out = this.sfxOut();
    if (!out || !this.whiteNoiseBuffer) return;
    this.duckMusic(0.55, 2.2);
    if (this.playFlacOneShot('thunder_boom', out.bus, 1.0, 0.08)) return;
    const now = out.ctx.currentTime;
    const src = out.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + 0.9);
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now);
    src.stop(now + 1.0);
  }

  playRaidHorn(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const osc2 = out.ctx.createOscillator();
    const filter = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(146.83, now);
    osc.frequency.linearRampToValueAtTime(196.0, now + 0.28);
    osc.frequency.linearRampToValueAtTime(146.83, now + 1.05);
    osc2.frequency.setValueAtTime(220.0, now);
    osc2.frequency.linearRampToValueAtTime(293.66, now + 0.28);
    osc2.frequency.linearRampToValueAtTime(220.0, now + 1.05);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    filter.Q.value = 1.4;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(out.bus);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 1.3);
    osc2.stop(now + 1.3);
  }

  // --- Sound 2.0: Dynamic Ducking, Real-Time Acoustics, 3D World Emitters & Living Mob Voices ---

  private syncSound2DspBypass(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.lfeSubShelf?.gain.setTargetAtTime(this.sound2Enabled ? 2.4 : 0, now, 0.08);
    this.masterLowShelf?.gain.setTargetAtTime(this.sound2Enabled ? 2.2 : 0, now, 0.08);
    this.masterPresence?.gain.setTargetAtTime(this.sound2Enabled ? 1.4 : 0, now, 0.08);
    this.masterAir?.gain.setTargetAtTime(this.sound2Enabled ? 1.2 : 0, now, 0.08);
    this.musicReverbSend?.gain.setTargetAtTime(this.sound2Enabled ? 0.14 : 0, now, 0.1);
    if (!this.sound2Enabled) {
      this.masterLpf?.frequency.setTargetAtTime(20000, now, 0.12);
      this.outdoorReverbGain?.gain.setTargetAtTime(0, now, 0.12);
      this.roomReverbGain?.gain.setTargetAtTime(0, now, 0.12);
      this.caveReverbGain?.gain.setTargetAtTime(0, now, 0.12);
      this.lastMasterLpfHz = 20000;
      this.lastOutdoorRev = 0;
      this.lastRoomRev = 0;
      this.lastCaveRev = 0;
    }
  }

  /** Smoothly ducks background music on dramatic SFX (explosions, thunder, boss roars, advancements) */
  duckMusic(depth = 0.56, holdSec = 1.6): void {
    if (!this.sound2Enabled || !this.ctx || !this.musicDuckGain) return;
    const now = this.ctx.currentTime;
    const target = Math.max(0.22, Math.min(1, depth));
    this.musicDuckGain.gain.cancelScheduledValues(now);
    this.musicDuckGain.gain.setTargetAtTime(target, now, 0.045);
    this.musicDuckGain.gain.setTargetAtTime(1.0, now + holdSec, 0.55);
  }

  private createEmitterPanner(ctx: AudioContext, refDist: number, maxDist: number): PannerNode | null {
    if (typeof ctx.createPanner !== 'function') return null;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.2;
    return panner;
  }

  private setPannerPosition(panner: PannerNode | null, x: number, y: number, z: number, now: number): void {
    if (!panner) return;
    if (typeof panner.positionX !== 'undefined') {
      panner.positionX.setTargetAtTime(x, now, 0.08);
      panner.positionY.setTargetAtTime(y, now, 0.08);
      panner.positionZ.setTargetAtTime(z, now, 0.08);
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(x, y, z);
    }
  }

  private syncSound2EmitterLoops(): void {
    if (!this.sound2Enabled || !this.ctx || !this.ambientGain || !this.ambientLoopsStarted) return;
    const now = this.ctx.currentTime;

    // 1. Subterranean Cave / Dimension Ambience Bed (24-bit FLAC cave_ambience.flac)
    const caveBuf = this.flacEnabled ? this.flacBuffers.get('cave_ambience') : undefined;
    if (!this.caveAmbienceGainNode) {
      this.caveAmbienceGainNode = this.ctx.createGain();
      this.caveAmbienceGainNode.gain.setValueAtTime(0.0001, now);
      this.caveAmbienceGainNode.connect(this.ambientGain);
    }
    if (caveBuf && !this.caveAmbienceUsingFlac) {
      try {
        this.caveAmbienceSource?.stop();
        this.caveAmbienceSource?.disconnect();
      } catch {
        // ignore
      }
      const src = this.ctx.createBufferSource();
      src.buffer = caveBuf;
      src.loop = true;
      src.connect(this.caveAmbienceGainNode);
      src.start(now);
      this.caveAmbienceSource = src;
      this.caveAmbienceUsingFlac = true;
    }

    // 2. 3D HRTF Campfire Crackle Emitter (campfire_crackle.flac)
    const campfireBuf = this.flacEnabled ? this.flacBuffers.get('campfire_crackle') : undefined;
    if (campfireBuf && !this.campfireSource) {
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      const panner = this.createEmitterPanner(this.ctx, 1.8, 12);
      const src = this.ctx.createBufferSource();
      src.buffer = campfireBuf;
      src.loop = true;
      if (panner) {
        src.connect(gain).connect(panner).connect(this.ambientGain);
      } else {
        src.connect(gain).connect(this.ambientGain);
      }
      src.start(now);
      this.campfireSource = src;
      this.campfireGainNode = gain;
      this.campfirePanner = panner;
    }

    // 3. 3D HRTF River / Shoreline Water Emitter (river_water.flac)
    const riverBuf = this.flacEnabled ? this.flacBuffers.get('river_water') : undefined;
    if (riverBuf && !this.riverSource) {
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      const panner = this.createEmitterPanner(this.ctx, 2.2, 13);
      const src = this.ctx.createBufferSource();
      src.buffer = riverBuf;
      src.loop = true;
      if (panner) {
        src.connect(gain).connect(panner).connect(this.ambientGain);
      } else {
        src.connect(gain).connect(this.ambientGain);
      }
      src.start(now, 1.3);
      this.riverSource = src;
      this.riverGainNode = gain;
      this.riverPanner = panner;
    }
  }

  private silenceSound2Emitters(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.caveAmbienceGainNode?.gain.setTargetAtTime(0.0001, now, 0.14);
    this.campfireGainNode?.gain.setTargetAtTime(0.0001, now, 0.14);
    this.riverGainNode?.gain.setTargetAtTime(0.0001, now, 0.14);
    this.lastCaveAmbGain = 0.0001;
    this.lastCampfireGain = 0.0001;
    this.lastRiverGain = 0.0001;
  }

  private stopSound2EmitterLoops(): void {
    for (const node of [this.caveAmbienceSource, this.campfireSource, this.riverSource]) {
      try {
        node?.stop();
        node?.disconnect();
      } catch {
        // ignore
      }
    }
    this.caveAmbienceSource = null;
    this.caveAmbienceUsingFlac = false;
    this.campfireSource = null;
    this.riverSource = null;
  }

  /**
   * Drives Sound 2.0 real-time acoustics, triple convolution reverb crossfading,
   * underwater global muffling, 3D campfire/river/cave beds, and atmospheric micro-events.
   */
  updateAcoustics(
    dt: number,
    profile: AcousticProfile,
    emitters: NearbyWorldEmitters,
    weatherIntensity: number,
    listener?: SpatialListener,
    getBlock?: (x: number, y: number, z: number) => BlockId,
  ): void {
    this.currentAcousticProfile = profile;
    if (this.disposed || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.sound2Enabled) return;

    if (this.ambientLoopsStarted) {
      this.syncSound2EmitterLoops();
    }

    const now = this.ctx.currentTime;

    // 1. Global underwater LPF (smoothly dives to ~420 Hz underwater, crisp 20 kHz on land)
    if (this.masterLpf && Math.abs(profile.masterLpfHz - this.lastMasterLpfHz) > 25) {
      this.lastMasterLpfHz = profile.masterLpfHz;
      this.masterLpf.frequency.setTargetAtTime(profile.masterLpfHz, now, 0.11);
    }

    // 2. Triple True-Stereo Convolution Reverb real-time crossfade
    if (this.outdoorReverbGain && Math.abs(profile.outdoorReverbSend - this.lastOutdoorRev) > 0.01) {
      this.lastOutdoorRev = profile.outdoorReverbSend;
      this.outdoorReverbGain.gain.setTargetAtTime(profile.outdoorReverbSend, now, 0.24);
    }
    if (this.roomReverbGain && Math.abs(profile.roomReverbSend - this.lastRoomRev) > 0.01) {
      this.lastRoomRev = profile.roomReverbSend;
      this.roomReverbGain.gain.setTargetAtTime(profile.roomReverbSend, now, 0.24);
    }
    if (this.caveReverbGain && Math.abs(profile.caveReverbSend - this.lastCaveRev) > 0.01) {
      this.lastCaveRev = profile.caveReverbSend;
      this.caveReverbGain.gain.setTargetAtTime(profile.caveReverbSend, now, 0.24);
    }

    const ambActive = computeBusGain(this.settings.master, this.settings.ambient, this.settings.muted) > 0.003;

    // 3. Subterranean Cave / Dimension Ambience Bed
    if (this.caveAmbienceGainNode) {
      const targetCave = ambActive ? Math.max(0.0001, profile.caveAmbienceGain) : 0.0001;
      if (Math.abs(targetCave - this.lastCaveAmbGain) > 0.006) {
        this.lastCaveAmbGain = targetCave;
        this.caveAmbienceGainNode.gain.setTargetAtTime(targetCave, now, 0.4);
      }
    }

    // 4. Continuous 3D Campfire Crackle Emitter
    if (this.campfireGainNode) {
      const cf = emitters.campfire;
      const targetCf =
        ambActive && cf && profile.zone !== 'underwater'
          ? Math.max(0.0001, Math.min(0.42, (1 - cf.dist / 12) * 0.45))
          : 0.0001;
      if (cf) {
        this.setPannerPosition(this.campfirePanner, cf.x, cf.y, cf.z, now);
      }
      if (Math.abs(targetCf - this.lastCampfireGain) > 0.008) {
        this.lastCampfireGain = targetCf;
        this.campfireGainNode.gain.setTargetAtTime(targetCf, now, 0.18);
      }
    }

    // 5. Continuous 3D River / Shoreline Water Emitter (when on land beside water)
    if (this.riverGainNode) {
      const wt = emitters.water;
      const targetWt =
        ambActive && wt && profile.zone !== 'underwater'
          ? Math.max(0.0001, Math.min(0.22, (1 - wt.dist / 12) * 0.24))
          : 0.0001;
      if (wt) {
        this.setPannerPosition(this.riverPanner, wt.x, wt.y, wt.z, now);
      }
      if (Math.abs(targetWt - this.lastRiverGain) > 0.008) {
        this.lastRiverGain = targetWt;
        this.riverGainNode.gain.setTargetAtTime(targetWt, now, 0.22);
      }
    }

    if (!ambActive || !listener) return;

    // 6. Subterranean 3D echoing water drips in stone caves & deep caverns
    if (profile.zone === 'stone_cave' || profile.zone === 'deep_cavern') {
      this.caveDripTimer -= dt;
      if (this.caveDripTimer <= 0) {
        this.caveDripTimer = 3.2 + Math.random() * 5.8;
        const angle = Math.random() * Math.PI * 2;
        const radius = 3 + Math.random() * 7;
        this.playSpatial(
          listener,
          { x: listener.x + Math.cos(angle) * radius, y: listener.y + (Math.random() - 0.3) * 3, z: listener.z + Math.sin(angle) * radius },
          14,
          () => this.playCaveWaterDrip(),
          getBlock,
        );
      }
    }

    // 7. 3D Lava bubble pops when standing near molten lava
    if (emitters.lava && profile.zone !== 'underwater') {
      this.lavaPopTimer -= dt;
      if (this.lavaPopTimer <= 0) {
        this.lavaPopTimer = 1.4 + Math.random() * 2.4;
        this.playSpatial(listener, emitters.lava, 12, () => this.playLavaBubblePop(), getBlock);
      }
    }

    // 8. Distant rolling storm thunder during intense rainstorms
    if (weatherIntensity > 0.65 && profile.zone !== 'underwater') {
      this.stormThunderTimer -= dt;
      if (this.stormThunderTimer <= 0) {
        this.stormThunderTimer = 14 + Math.random() * 18;
        const angle = Math.random() * Math.PI * 2;
        this.playSpatial(
          listener,
          { x: listener.x + Math.cos(angle) * 26, y: listener.y + 18, z: listener.z + Math.sin(angle) * 26 },
          44,
          () => this.playLightningThunder(),
        );
      }
    }
  }

  private playCaveWaterDrip(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    const baseFreq = this.jitter(1180, 0.25);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.85, now + 0.055);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.075);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  private playLavaBubblePop(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const filter = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    const startFreq = this.jitter(95, 0.22);
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 2.9, now + 0.09);
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);
    osc.connect(filter).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /**
   * 3D Living Minecraft Mob Voices — designed to be invoked inside `playSpatial(..., getBlock)`
   * so every pig oink, sheep baa, cow moo, villager hrmm, zombie groan, skeleton rattle, and wolf pant
   * inherits pinpoint HRTF direction, wall occlusion, and live cave/room/outdoor convolution reverb.
   */
  playMobVoice(kind: string): void {
    if (!this.canFireSfx(`mob_voice_${kind}`, 900)) return;
    const out = this.getSfxBus();
    if (!out) return;
    const { ctx, bus } = out;
    const now = ctx.currentTime;

    const formantTone = (
      type: OscillatorType,
      fStart: number,
      fEnd: number,
      dur: number,
      bandHz: number,
      q: number,
      peakGain: number,
      delay = 0,
    ): void => {
      const t = now + delay;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(this.jitter(fStart, 0.08), t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, this.jitter(fEnd, 0.08)), t + dur);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(bandHz, t);
      filter.Q.setValueAtTime(q, t);
      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(peakGain, t + Math.min(0.04, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0006, t + dur);
      osc.connect(filter).connect(gain).connect(bus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };

    switch (kind) {
      case 'pig':
        // Double snort/oink
        formantTone('sawtooth', 165, 118, 0.13, 620, 2.8, 0.11, 0);
        formantTone('sawtooth', 180, 128, 0.11, 720, 3.0, 0.085, 0.15);
        break;
      case 'sheep':
        // Warm vibrato baa
        formantTone('sawtooth', 265, 228, 0.34, 980, 3.2, 0.095, 0);
        formantTone('triangle', 530, 456, 0.32, 1450, 2.2, 0.04, 0.01);
        break;
      case 'cow':
        // Deep resonant moo
        formantTone('sawtooth', 124, 96, 0.56, 440, 2.4, 0.125, 0);
        formantTone('triangle', 248, 192, 0.5, 760, 2.0, 0.045, 0.02);
        break;
      case 'chicken':
        // Crisp cluck-cluck
        formantTone('triangle', 740, 520, 0.07, 1650, 3.6, 0.08, 0);
        formantTone('triangle', 820, 610, 0.06, 1850, 3.6, 0.065, 0.095);
        break;
      case 'wolf':
        // Friendly wolf bark/woof
        formantTone('sawtooth', 290, 175, 0.14, 780, 2.1, 0.1, 0);
        break;
      case 'horse':
        // Soft whinny breath
        formantTone('sawtooth', 390, 260, 0.26, 1180, 2.5, 0.085, 0);
        break;
      case 'villager':
        // Classic nasal "hrmmm"
        formantTone('sawtooth', 188, 172, 0.28, 860, 4.2, 0.105, 0);
        break;
      case 'zombie':
      case 'drowned':
      case 'husk':
        // Low guttural undead groan
        formantTone('sawtooth', 108, 76, 0.52, 410, 3.0, 0.11, 0);
        break;
      case 'skeleton':
        // Dry bone clatter
        if (this.whiteNoiseBuffer) {
          for (let i = 0; i < 2; i++) {
            const t = now + i * 0.085;
            const src = ctx.createBufferSource();
            src.buffer = this.whiteNoiseBuffer;
            const flt = ctx.createBiquadFilter();
            flt.type = 'bandpass';
            flt.frequency.setValueAtTime(this.jitter(2200, 0.18), t);
            flt.Q.setValueAtTime(4.5, t);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.085, t);
            g.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
            src.connect(flt).connect(g).connect(bus);
            src.start(t, Math.random() * 0.3);
            src.stop(t + 0.065);
          }
        }
        break;
      case 'spider':
        // Chittering hiss
        formantTone('square', 680, 440, 0.09, 2600, 3.2, 0.055, 0);
        formantTone('square', 740, 490, 0.08, 2900, 3.2, 0.045, 0.1);
        break;
      case 'enderman':
        // Eerie warped vwoop whisper
        formantTone('sine', 160, 340, 0.32, 680, 2.2, 0.09, 0);
        formantTone('triangle', 95, 58, 0.38, 320, 1.8, 0.08, 0.04);
        break;
      case 'blaze':
        // Fiery metallic breathe
        formantTone('sawtooth', 142, 195, 0.24, 1100, 2.5, 0.085, 0);
        break;
      default:
        break;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopFlacLoops();
    this.stopSound2EmitterLoops();
    try {
      this.flacMusicSource?.stop();
      this.flacMusicSource?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.rainSource?.stop();
      this.windSource?.stop();
      this.waterSource?.stop();
    } catch {
      // ignore if already stopped
    }
    this.rainSource?.disconnect();
    this.windSource?.disconnect();
    this.waterSource?.disconnect();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}

export { AudioManager as SoundEngine };
