import type { SoundName } from '@/core/events';

/**
 * Prozedurale Soundeffekte mit der Web Audio API – ohne Audiodateien.
 * Der AudioContext darf erst nach einer Benutzeraktion starten (Browser-Vorgabe),
 * daher wird init() beim ersten Klick/Tastendruck aufgerufen.
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private humGain: GainNode | null = null;
  private airGain: GainNode | null = null;
  /** Wohnungsgeräusche (Erweiterung W5): Fernseher-Gemurmel und gedämpfte Musik durch die Wände */
  private tvGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.7;
  private ambienceOn = true;
  private lastPlayed = new Map<SoundName, number>();

  get ready(): boolean {
    return !!this.ctx;
  }

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      console.warn('[Audio] Web Audio wird nicht unterstützt.');
      return;
    }
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(comp);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.ambienceBus = ctx.createGain();
      this.ambienceBus.gain.value = this.ambienceOn ? 1 : 0;
      this.ambienceBus.connect(this.master);
      this.noise = this.makeNoise(2);
      this.startAmbience();
    } catch (err) {
      console.warn('[Audio] Initialisierung fehlgeschlagen:', err);
      this.ctx = null;
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  setAmbienceEnabled(on: boolean): void {
    this.ambienceOn = on;
    if (this.ambienceBus && this.ctx) this.ambienceBus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.2);
  }

  /**
   * Raumklang anpassen. serverProximity: 0 (weit weg) … 1 (im Serverraum).
   * active=false dämpft alles (z. B. im Menü).
   */
  updateAmbience(serverProximity: number, active: boolean): void {
    if (!this.ctx || !this.humGain || !this.airGain) return;
    const t = this.ctx.currentTime;
    const factor = active ? 1 : 0.35;
    this.humGain.gain.setTargetAtTime(0.11 * serverProximity * factor, t, 0.4);
    this.airGain.gain.setTargetAtTime((0.018 + 0.05 * serverProximity) * factor, t, 0.4);
  }

  /** Pegel der Wohnungsgeräusche 0…1 (Fernseher, Musik) – gedämpft, durch Wände */
  setNeighbourhood(tv: number, music: number, active: boolean): void {
    if (!this.ctx || !this.tvGain || !this.musicGain) return;
    const t = this.ctx.currentTime;
    const f = active ? 1 : 0.3;
    this.tvGain.gain.setTargetAtTime(0.07 * Math.max(0, Math.min(1, tv)) * f, t, 0.5);
    this.musicGain.gain.setTargetAtTime(0.05 * Math.max(0, Math.min(1, music)) * f, t, 0.5);
  }

  play(name: SoundName, volume = 1): void {
    const ctx = this.ctx;
    const out = this.sfx;
    if (!ctx || !out || this.volume <= 0) return;
    // Doppelte Auslösung im selben Moment vermeiden
    const now = performance.now();
    if (name !== 'step' && name !== 'typing' && now - (this.lastPlayed.get(name) ?? 0) < 60) return;
    this.lastPlayed.set(name, now);
    const t = ctx.currentTime;
    try {
      switch (name) {
        case 'click':
          this.blip(880, 0.03, 0.12 * volume, 'square', t);
          break;
        case 'pickup':
          this.sweep(320, 620, 0.09, 0.18 * volume, t);
          this.noiseBurst(0.05, 2400, 0.08 * volume, t);
          break;
        case 'place':
          this.thud(150, 0.12, 0.35 * volume, t);
          this.noiseBurst(0.04, 1800, 0.08 * volume, t);
          break;
        case 'drop':
          this.thud(95, 0.2, 0.5 * volume, t);
          this.noiseBurst(0.08, 900, 0.15 * volume, t);
          break;
        case 'door':
          this.noiseSweep(0.55, 400, 1600, 0.09 * volume, t);
          break;
        case 'drawer':
          this.noiseSweep(0.28, 900, 2600, 0.12 * volume, t);
          this.thud(220, 0.06, 0.15 * volume, t + 0.24);
          break;
        case 'beepOk':
          this.blip(1320, 0.08, 0.14 * volume, 'sine', t);
          this.blip(1760, 0.1, 0.14 * volume, 'sine', t + 0.1);
          break;
        case 'beepDeny':
          this.blip(330, 0.18, 0.16 * volume, 'square', t);
          this.blip(260, 0.22, 0.16 * volume, 'square', t + 0.2);
          break;
        case 'print':
          for (let i = 0; i < 10; i++) this.noiseBurst(0.07, 1200 + (i % 3) * 400, 0.06 * volume, t + i * 0.11);
          this.blip(110, 1.1, 0.05 * volume, 'sawtooth', t);
          break;
        case 'coffee':
          this.blip(70, 1.2, 0.08 * volume, 'sawtooth', t);
          this.noiseSweep(1.4, 600, 300, 0.1 * volume, t + 0.2);
          break;
        case 'notify':
          this.blip(988, 0.09, 0.07 * volume, 'sine', t);
          break;
        case 'success':
          this.blip(784, 0.1, 0.09 * volume, 'sine', t);
          this.blip(988, 0.1, 0.09 * volume, 'sine', t + 0.09);
          this.blip(1319, 0.18, 0.09 * volume, 'sine', t + 0.18);
          break;
        case 'doorbell':
          this.blip(659, 0.5, 0.16 * volume, 'sine', t);
          this.blip(523, 0.8, 0.16 * volume, 'sine', t + 0.45);
          break;
        case 'startup':
          [523, 659, 784, 1047].forEach((f, i) => this.blip(f, 0.4, 0.07 * volume, 'sine', t + i * 0.12));
          break;
        case 'step':
          this.noiseBurst(0.06, 500 + Math.random() * 250, 0.1 * volume, t);
          this.thud(80 + Math.random() * 20, 0.07, 0.12 * volume, t);
          break;
        case 'store':
          this.noiseSweep(0.3, 700, 1500, 0.1 * volume, t);
          this.thud(120, 0.15, 0.3 * volume, t + 0.25);
          break;
        case 'alarm':
          // zweitoniger Warnton, dreimal
          for (let i = 0; i < 3; i++) {
            this.blip(880, 0.16, 0.11 * volume, 'square', t + i * 0.38);
            this.blip(660, 0.16, 0.11 * volume, 'square', t + i * 0.38 + 0.19);
          }
          break;
        case 'cash':
          // Kasse: mechanisches Klicken + heller Glockenton
          this.noiseBurst(0.04, 3000, 0.1 * volume, t);
          this.noiseBurst(0.05, 2200, 0.08 * volume, t + 0.07);
          this.blip(2093, 0.35, 0.08 * volume, 'sine', t + 0.12);
          this.blip(2637, 0.4, 0.06 * volume, 'sine', t + 0.16);
          break;
        case 'typing':
          this.noiseBurst(0.025, 2600 + Math.random() * 1600, 0.07 * volume, t);
          this.thud(180 + Math.random() * 60, 0.02, 0.04 * volume, t);
          break;
        case 'error':
          this.blip(220, 0.14, 0.1 * volume, 'sawtooth', t);
          this.blip(185, 0.2, 0.1 * volume, 'sawtooth', t + 0.13);
          break;
        case 'levelup':
          [523, 659, 784, 1047, 1319].forEach((f, i) => this.blip(f, 0.22 + (i === 4 ? 0.4 : 0), 0.08 * volume, 'triangle', t + i * 0.09));
          break;
      }
    } catch (err) {
      console.warn('[Audio] Sound konnte nicht abgespielt werden:', name, err);
    }
  }

  // ------------------------------------------------------------------ Bausteine
  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private env(gain: GainNode, peak: number, start: number, duration: number): void {
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + Math.min(0.01, duration / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  }

  private blip(freq: number, duration: number, peak: number, type: OscillatorType, start: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    this.env(g, peak, start, duration);
    osc.connect(g).connect(this.sfx!);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private sweep(from: number, to: number, duration: number, peak: number, start: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    this.env(g, peak, start, duration);
    osc.connect(g).connect(this.sfx!);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private thud(freq: number, duration: number, peak: number, start: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.5, start + duration);
    this.env(g, peak, start, duration);
    osc.connect(g).connect(this.sfx!);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private noiseBurst(duration: number, freq: number, peak: number, start: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 0.9;
    const g = ctx.createGain();
    this.env(g, peak, start, duration);
    src.connect(filter).connect(g).connect(this.sfx!);
    src.start(start, Math.random());
    src.stop(start + duration + 0.02);
  }

  private noiseSweep(duration: number, from: number, to: number, peak: number, start: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + duration * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filter).connect(g).connect(this.sfx!);
    src.start(start, Math.random());
    src.stop(start + duration + 0.02);
  }

  /** Dauerhafte Geräuschkulisse: Server-Brummen + Lüftungsrauschen */
  private startAmbience(): void {
    const ctx = this.ctx!;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humGain.connect(this.ambienceBus!);
    for (const [f, a] of [[50, 0.6], [100, 0.35], [150, 0.15], [523, 0.03]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = a;
      osc.connect(g).connect(this.humGain);
      osc.start();
    }
    this.airGain = ctx.createGain();
    this.airGain.gain.value = 0;
    this.airGain.connect(this.ambienceBus!);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    src.connect(lp).connect(this.airGain);
    src.start();
    this.startNeighbourhood();
  }

  /** Fernseher: Rauschen im Sprachband mit Silbenrhythmus; Musik: Bass und Akkord mit Takt, tiefpassgefiltert */
  private startNeighbourhood(): void {
    const ctx = this.ctx!;
    this.tvGain = ctx.createGain();
    this.tvGain.gain.value = 0;
    this.tvGain.connect(this.ambienceBus!);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 850;
    band.Q.value = 1.4;
    const wall = ctx.createBiquadFilter();
    wall.type = 'lowpass';
    wall.frequency.value = 1300;
    const syll = ctx.createGain();
    syll.gain.value = 0.45;
    for (const [f, a] of [[3.7, 0.3], [5.3, 0.2], [0.6, 0.15]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = a;
      o.connect(g).connect(syll.gain);
      o.start();
    }
    src.connect(band).connect(syll).connect(wall).connect(this.tvGain);
    src.start();

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.ambienceBus!);
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 420;
    const beat = ctx.createGain();
    beat.gain.value = 0.55;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 2;
    const lg = ctx.createGain();
    lg.gain.value = 0.45;
    lfo.connect(lg).connect(beat.gain);
    lfo.start();
    for (const [f, a, type] of [[55, 0.5, 'square'], [82.4, 0.25, 'square'], [220, 0.12, 'triangle'], [277.2, 0.1, 'triangle'], [329.6, 0.1, 'triangle']] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = a;
      o.connect(g).connect(beat);
      o.start();
    }
    beat.connect(muffle).connect(this.musicGain);
  }
}
