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

const AUDIO_SETTINGS_KEY = 'blockcraft_audio_settings_v1';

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

  constructor() {
    this.settings = this.loadStoredSettings();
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
   * Executes an SFX callback routed through a 3D distance-attenuated StereoPannerNode.
   * Sounds beyond maxDistance are skipped completely to save WebAudio voices.
   */
  playSpatial(
    listener: SpatialListener,
    source: SpatialSource,
    maxDistance: number,
    playFn: () => void,
  ): boolean {
    if (this.settings.muted || this.settings.sfx <= 0.001) return false;
    const spatial = computeSpatialAudioParams(listener, source, maxDistance);
    if (!spatial.audible) return false;

    const ctx = this.ensureContext();
    const baseSfx = this.sfxGain;
    if (!ctx || !baseSfx) return false;

    const spatialGain = ctx.createGain();
    spatialGain.gain.setValueAtTime(spatial.gainScale, ctx.currentTime);

    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(spatial.pan, ctx.currentTime);
      spatialGain.connect(panner);
      panner.connect(baseSfx);
    } else {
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
          panner?.disconnect();
        } catch {
          // ignore already-disconnected nodes
        }
      }, 2600);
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

      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.ambientGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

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

  playFootstep(material: SoundMaterial, sprinting = false, sneaking = false): void {
    if (!this.canFireSfx('step', 55)) return;
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
    const { ctx, bus } = out;
    const now = ctx.currentTime;
    const volScale = sneaking ? 0.42 : sprinting ? 1.28 : 1.0;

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
    const now = ctx.currentTime;
    const pitchRise = 1 + Math.max(0, Math.min(1, progress)) * 0.24;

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
    const { ctx, bus } = out;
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

  /** Warm 4-note celesta chime when earning a survival advancement */
  playAdvancement(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.45);
      osc.connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  /** Soft wooden/cloth toss pop when dropping an item with Q */
  playItemDrop(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** Metallic forged iron ring when repairing/renaming on an Anvil */
  playAnvilClang(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const partials = [740, 1480, 2240];
    partials.forEach((f, idx) => {
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(this.jitter(f, 0.03), now);
      gain.gain.setValueAtTime(0.14 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + (idx === 0 ? 0.55 : 0.34));
      osc.connect(gain).connect(out.bus);
      osc.start(now);
      osc.stop(now + 0.58);
    });
  }

  /** Radiant harmonic swell when activating a Beacon beam or buff */
  playBeaconActivate(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const chord = [261.63, 392.0, 523.25, 783.99];
    chord.forEach((f, idx) => {
      const t = now + idx * 0.05;
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.015, t + 0.7);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.085, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.85);
      osc.connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.9);
    });
  }

  /** Crisp brass mechanical click when extending/retracting the Spyglass */
  playSpyglassClick(zoomIn: boolean): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(zoomIn ? 580 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(zoomIn ? 980 : 480, now + 0.065);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /** Playful horse whinny when mounting or jumping */
  playHorseNeigh(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.36);
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 920;
    filter.Q.value = 2.4;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(filter).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  /** Warm sizzle pop when placing/finishing meat on a Campfire */
  playCampfireSizzle(): void {
    const out = this.getSfxBus();
    if (!out || !this.whiteNoiseBuffer) return;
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

  /** Clack-clack steel wheel tick while rolling on rails */
  playMinecartClick(): void {
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(this.jitter(290, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.035);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /** Heavy mechanical piston thrust / retract pneumatic thump */
  playPiston(extending: boolean): void {
    if (!this.canFireSfx('piston', 65)) return;
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(extending ? 115 : 195, now);
    osc.frequency.exponentialRampToValueAtTime(extending ? 225 : 88, now + 0.14);
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(filter).connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /** Crisp stone button / pressure plate redstone click */
  playRedstoneClick(high = true): void {
    if (!this.canFireSfx('redstone', 55)) return;
    const out = this.getSfxBus();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(high ? 640 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 420 : 320, now + 0.04);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.05);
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
      filter.frequency.value = disc.wave === 'sawtooth' ? 1850 : 2400;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.02);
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
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.24);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.28);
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
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(180, now);
    osc1.frequency.exponentialRampToValueAtTime(520, now + 0.22);
    osc1.frequency.exponentialRampToValueAtTime(135, now + 0.65);
    osc2.frequency.setValueAtTime(191, now);
    osc2.frequency.exponentialRampToValueAtTime(542, now + 0.24);
    osc2.frequency.exponentialRampToValueAtTime(128, now + 0.65);
    filter.type = 'bandpass';
    filter.frequency.value = 920;
    filter.Q.value = 3.2;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(out.bus);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.7);
    osc2.stop(now + 0.7);
  }

  playDragonRoar(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const sub = out.ctx.createOscillator();
    const filter = out.ctx.createBiquadFilter();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    sub.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.95);
    sub.frequency.setValueAtTime(64, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.95);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(210, now + 0.95);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.08);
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
    filter.frequency.exponentialRampToValueAtTime(4200, now + 0.42);
    filter.Q.value = 1.6;
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + 0.5);
  }

  playFireworkBurst(): void {
    const out = this.sfxOut();
    if (!out || !this.whiteNoiseBuffer) return;
    const now = out.ctx.currentTime;
    // Crisp percussive pop + shimmering crackle chord
    const src = out.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = out.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.45);
    const gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter).connect(gain).connect(out.bus);
    src.start(now, Math.random() * 0.2);
    src.stop(now + 0.5);

    for (const freq of [523.25, 659.25, 783.99, 1046.5]) {
      const osc = out.ctx.createOscillator();
      const og = out.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.03);
      og.gain.setValueAtTime(0.045, now + 0.03);
      og.gain.exponentialRampToValueAtTime(0.0005, now + 0.38);
      osc.connect(og).connect(out.bus);
      osc.start(now + 0.03);
      osc.stop(now + 0.4);
    }
  }

  playEndPortalActivate(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const notes = [146.83, 220, 293.66, 440, 587.33];
    notes.forEach((f, idx) => {
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.09;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.85);
      osc.connect(gain).connect(out.bus);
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
    // F#3 (185 Hz) up 2 octaves in semitones
    const freq = 185 * Math.pow(2, clamped / 12) * (instrument === 'bass' ? 0.5 : instrument === 'bell' ? 2.0 : 1.0);
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = instrument === 'bass' ? 'triangle' : instrument === 'bell' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + (instrument === 'bell' ? 0.72 : 0.42));
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  playAmethystChime(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const freqs = [1174.66, 1567.98, 2093.0];
    freqs.forEach((f, i) => {
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(this.jitter(f, 0.03), t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.52);
      osc.connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  }

  playSculkClick(): void {
    if (!this.canFireSfx('sculk', 140)) return;
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(1280, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playWardenSonicBoom(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const sub = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'sawtooth';
    sub.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.58);
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.65);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.68);
    osc.connect(gain).connect(out.bus);
    sub.connect(gain);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.72);
    sub.stop(now + 0.72);
  }

  playTotemResurrect(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((f, idx) => {
      const osc = out.ctx.createOscillator();
      const gain = out.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0006, t + 0.72);
      osc.connect(gain).connect(out.bus);
      osc.start(t);
      osc.stop(t + 0.76);
    });
  }

  playTridentThrow(): void {
    const out = this.sfxOut();
    if (!out) return;
    const now = out.ctx.currentTime;
    const osc = out.ctx.createOscillator();
    const gain = out.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.22);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(out.bus);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playLightningThunder(): void {
    const out = this.sfxOut();
    if (!out || !this.whiteNoiseBuffer) return;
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
    osc.frequency.linearRampToValueAtTime(196.0, now + 0.25);
    osc.frequency.linearRampToValueAtTime(146.83, now + 1.05);
    osc2.frequency.setValueAtTime(293.66, now);
    osc2.frequency.linearRampToValueAtTime(392.0, now + 0.25);
    osc2.frequency.linearRampToValueAtTime(293.66, now + 1.05);
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(out.bus);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 1.3);
    osc2.stop(now + 1.3);
  }

  dispose(): void {
    this.disposed = true;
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
