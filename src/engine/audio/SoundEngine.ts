/**
 * 100% Procedural Web Audio Synthesizer for vNeon 5.0 (zero external audio files, zero 404s).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoise(duration: number, volume: number, cutoffHz: number): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const samples = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoffHz;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  playStep(): void {
    const pitch = 115 + Math.random() * 35;
    this.playTone(pitch, pitch * 0.6, 0.06, 'triangle', 0.055);
  }

  playJump(): void {
    this.playTone(170, 320, 0.11, 'sine', 0.075);
  }

  playBlockBreak(): void {
    this.playNoise(0.11, 0.14, 720);
    this.playTone(165, 80, 0.09, 'square', 0.06);
  }

  playBlockPlace(): void {
    this.playTone(230, 150, 0.07, 'triangle', 0.09);
  }

  playAttack(isCrit: boolean): void {
    this.playNoise(0.09, 0.12, isCrit ? 1900 : 1200);
    if (isCrit) {
      this.playTone(540, 880, 0.14, 'sawtooth', 0.09);
    } else {
      this.playTone(320, 160, 0.09, 'sawtooth', 0.07);
    }
  }

  playMobKill(): void {
    this.playTone(380, 620, 0.12, 'triangle', 0.1);
    this.playTone(620, 930, 0.16, 'sine', 0.09, 0.08);
  }

  playHurt(): void {
    this.playTone(175, 72, 0.18, 'sawtooth', 0.14);
  }

  playDash(): void {
    this.playNoise(0.18, 0.16, 1500);
    this.playTone(260, 680, 0.17, 'sine', 0.1);
  }

  playBlink(): void {
    this.playTone(640, 1480, 0.15, 'sine', 0.1);
    this.playTone(960, 1920, 0.18, 'triangle', 0.07, 0.04);
  }

  playShockwave(): void {
    this.playTone(135, 34, 0.42, 'sine', 0.22);
    this.playNoise(0.28, 0.18, 420);
  }

  playOverdrive(): void {
    const notes = [261.6, 329.6, 392.0, 523.3, 659.3];
    notes.forEach((f, idx) => {
      this.playTone(f, f * 1.03, 0.45, 'triangle', 0.085, idx * 0.045);
    });
  }

  playWorldEvent(): void {
    this.playTone(196, 293.7, 0.55, 'sawtooth', 0.08);
    this.playTone(293.7, 440, 0.65, 'triangle', 0.09, 0.16);
  }

  playUiClick(): void {
    this.playTone(540, 720, 0.045, 'sine', 0.05);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
