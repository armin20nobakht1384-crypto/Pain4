import type { AudioPort, GamePhase, SoundEffect } from './types';

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

/**
 * Maps normalized proximity [0..1] to heartbeat tempo [60..135 BPM].
 */
export function computeHeartbeatBpm(proximity01: number): number {
  const clamped = Math.max(0, Math.min(1, proximity01));
  return 60 + clamped * 75;
}

/**
 * 100% Procedural Dark Cinematic WebAudio Horror Sound Engine.
 * - Zero external audio files (instant mobile load)
 * - Safe mobile auto-unlock on first user touch/click & strict mute/pause sync
 * - Continuous dark sub-bass ambient drone + eerie filtered room-tone air bed
 * - Dynamic proximity-scaled muffled "lub-dub" heartbeat (60–135 BPM) during NIGHT
 * - Cinematic horror SFX (zero arcade/chiptune beeps)
 */
let activeAudioSynth: AudioSynth | null = null;

export function playTelegraphCue(muted = false): void {
  if (!muted) activeAudioSynth?.playTelegraphCue();
}

export function playSirenCue(muted = false): void {
  if (!muted) activeAudioSynth?.playSirenCue();
}

export class AudioSynth implements AudioPort {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private distortCurve: Float32Array<ArrayBuffer> | null = null;

  // Ambient Horror Bed nodes
  private bedStarted = false;
  private bedGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private airGain: GainNode | null = null;

  private muted = false;
  private paused = false;
  private currentPhase: GamePhase = 'PREP';
  private bedActive = false;

  // Heartbeat scheduler state
  private heartbeatTimer = 0;

  unlock(): void {
    if (typeof window === 'undefined') return;
    activeAudioSynth = this;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.setupGraph();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.ensureAmbientBed();
    this.applyMasterGain();
    this.applyAtmosphereTargets();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyMasterGain();
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyMasterGain();
  }

  setPhaseAtmosphere(phase: GamePhase, active: boolean): void {
    const changed = this.currentPhase !== phase || this.bedActive !== active;
    this.currentPhase = phase;
    this.bedActive = active;
    if (changed) {
      this.applyAtmosphereTargets();
    }
  }

  updateProximity(dt: number, proximity01: number, isNight: boolean, active: boolean): void {
    if (!active || !isNight || this.muted || this.paused) {
      this.heartbeatTimer = Math.min(this.heartbeatTimer, 0.15);
      return;
    }
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (proximity01 <= 0.05) {
      this.heartbeatTimer = Math.min(this.heartbeatTimer, 0.15);
      return;
    }

    const bpm = computeHeartbeatBpm(proximity01);
    const interval = 60 / bpm;

    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer <= 0) {
      this.heartbeatTimer = interval;
      this.triggerHeartbeat(proximity01, bpm);
    }
  }

  play(type: SoundEffect, intensity = 1): void {
    if (this.muted || this.paused || !this.ctx || this.ctx.state !== 'running' || !this.masterGain) {
      return;
    }
    const t = this.ctx.currentTime;
    const clampedIntensity = Math.max(0.12, Math.min(1.25, intensity));

    try {
      switch (type) {
        case 'night':
          this.playNightfall(t);
          break;
        case 'day':
          this.playDawnRelief(t);
          break;
        case 'monsterStep':
          this.playMonsterFootstep(t, clampedIntensity);
          break;
        case 'bang':
          this.playDoorImpact(t, clampedIntensity, false);
          break;
        case 'breach':
          this.playDoorImpact(t, 1.15, true);
          break;
        case 'build':
          this.playMechanicalBuild(t);
          break;
        case 'turret':
          this.playTurretShot(t);
          break;
        case 'laser':
          this.playPlasmaShot(t);
          break;
        case 'shotgun':
          this.playShotgunBlast(t);
          break;
        case 'roar':
          this.playMonsterRoar(t);
          break;
        case 'step':
          this.playSurvivorStep(t);
          break;
        case 'cash':
          this.playCashTick(t);
          break;
        case 'click':
          this.playUiClick(t);
          break;
        case 'win':
          this.playVictoryChord(t);
          break;
        case 'lose':
          this.playDefeatChord(t);
          break;
        case 'clawWindup':
          this.playClawWindup(t, clampedIntensity);
          break;
        case 'turretLock':
          this.playTurretLockChirp(t, clampedIntensity);
          break;
        case 'doorGroan':
          this.playDoorStressGroan(t, clampedIntensity);
          break;
        case 'panicGasp':
          this.playPanicGasp(t, clampedIntensity);
          break;
        case 'dodgeWhoosh':
          this.playDodgeWhoosh(t, clampedIntensity);
          break;
        case 'perfectDodge':
          this.playPerfectDodgeChime(t, clampedIntensity);
          break;
        case 'swordWindup':
          this.playSwordWindup(t, clampedIntensity);
          break;
        case 'swordSlash':
          this.playSwordSlash(t, clampedIntensity);
          break;
        case 'clubWindup':
          this.playClubWindup(t, clampedIntensity);
          break;
        case 'clubBonk':
          this.playClubBonk(t, clampedIntensity);
          break;
        case 'gateCreak':
          this.playGateCreak(t, clampedIntensity);
          break;
        case 'shrineIgnite':
          this.playShrineIgnite(t, clampedIntensity);
          break;
        case 'noiseRipple':
          this.playNoiseRippleCue(t, clampedIntensity);
          break;
        case 'distantGrowl':
          this.playDistantGrowl(t, clampedIntensity);
          break;
      }
    } catch {
      // Ignore transient Web Audio scheduling errors on restricted mobile contexts
    }
  }

  playTelegraphCue(): void {
    if (this.muted || this.paused || !this.ctx || this.ctx.state !== 'running' || !this.masterGain) {
      return;
    }
    const t = this.ctx.currentTime;
    try {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.32);
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(420, t);
      lp.Q.setValueAtTime(3.0, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.36);
      this.playFilteredNoise(t, 0.24, 0.08, 'bandpass', 1200, 2.4);
    } catch {
      // Ignore transient Web Audio scheduling errors
    }
  }

  playSirenCue(): void {
    if (this.muted || this.paused || !this.ctx || this.ctx.state !== 'running' || !this.masterGain) {
      return;
    }
    const t = this.ctx.currentTime;
    try {
      for (let i = 0; i < 2; i++) {
        const st = t + i * 0.22;
        const osc = this.ctx.createOscillator();
        const bp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, st);
        osc.frequency.linearRampToValueAtTime(740, st + 0.09);
        osc.frequency.linearRampToValueAtTime(480, st + 0.18);
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(640, st);
        bp.Q.setValueAtTime(2.5, st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(0.14, st + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.19);
        osc.connect(bp);
        bp.connect(g);
        g.connect(this.masterGain);
        osc.start(st);
        osc.stop(st + 0.21);
      }
    } catch {
      // Ignore transient Web Audio scheduling errors
    }
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.005;
    comp.release.value = 0.16;

    const master = this.ctx.createGain();
    master.gain.value = this.muted || this.paused ? 0 : 0.9;

    master.connect(comp);
    comp.connect(this.ctx.destination);

    this.masterGain = master;
    this.compressor = comp;
    this.noiseBuffer = this.createNoiseBuffer(3.0);
    this.distortCurve = this.createSaturationCurve(28);
  }

  private ensureAmbientBed(): void {
    if (this.bedStarted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.bedStarted = true;
    const t = this.ctx.currentTime;

    const bedGain = this.ctx.createGain();
    bedGain.gain.setValueAtTime(0.0001, t);
    bedGain.connect(this.masterGain);

    // Resonant low-pass filter for ominous sub-bass drone
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(160, t);
    droneFilter.Q.setValueAtTime(1.6, t);
    droneFilter.connect(bedGain);

    // Dual detuned sub-bass oscillators (41.2 Hz E1 + 41.65 Hz slow ominous beating)
    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(41.2, t);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.55, t);
    subOsc.connect(subGain);
    subGain.connect(droneFilter);
    subOsc.start(t);

    const gritOsc = this.ctx.createOscillator();
    gritOsc.type = 'sawtooth';
    gritOsc.frequency.setValueAtTime(41.65, t);
    const gritGain = this.ctx.createGain();
    gritGain.gain.setValueAtTime(0.24, t);
    gritOsc.connect(gritGain);
    gritGain.connect(droneFilter);
    gritOsc.start(t);

    const fifthOsc = this.ctx.createOscillator();
    fifthOsc.type = 'triangle';
    fifthOsc.frequency.setValueAtTime(61.74, t); // B1 dark fifth
    const fifthGain = this.ctx.createGain();
    fifthGain.gain.setValueAtTime(0.14, t);
    fifthOsc.connect(fifthGain);
    fifthGain.connect(droneFilter);
    fifthOsc.start(t);

    // Faint eerie air / corridor room-tone noise bed
    const airSrc = this.ctx.createBufferSource();
    airSrc.buffer = this.noiseBuffer;
    airSrc.loop = true;

    const airBand = this.ctx.createBiquadFilter();
    airBand.type = 'bandpass';
    airBand.frequency.setValueAtTime(340, t);
    airBand.Q.setValueAtTime(0.9, t);

    const airLow = this.ctx.createBiquadFilter();
    airLow.type = 'lowpass';
    airLow.frequency.setValueAtTime(680, t);

    const airGain = this.ctx.createGain();
    airGain.gain.setValueAtTime(0.05, t);

    airSrc.connect(airBand);
    airBand.connect(airLow);
    airLow.connect(airGain);
    airGain.connect(bedGain);
    airSrc.start(t);

    this.bedGain = bedGain;
    this.droneFilter = droneFilter;
    this.airGain = airGain;
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const target = this.muted || this.paused ? 0.0001 : 0.92;
    this.masterGain.gain.cancelScheduledValues(t);
    this.masterGain.gain.setTargetAtTime(target, t, 0.04);
  }

  private applyAtmosphereTargets(): void {
    if (!this.ctx || !this.bedGain || !this.droneFilter || !this.airGain) return;
    const t = this.ctx.currentTime;

    if (!this.bedActive) {
      this.bedGain.gain.setTargetAtTime(0.0001, t, 0.35);
      return;
    }

    if (this.currentPhase === 'NIGHT') {
      // Deepen and lower filter cutoff + raise dark resonance smoothly over ~1.2s
      this.droneFilter.frequency.setTargetAtTime(84, t, 0.42);
      this.droneFilter.Q.setTargetAtTime(4.6, t, 0.42);
      this.bedGain.gain.setTargetAtTime(0.24, t, 0.42);
      this.airGain.gain.setTargetAtTime(0.09, t, 0.42);
    } else if (this.currentPhase === 'DAY') {
      this.droneFilter.frequency.setTargetAtTime(210, t, 0.45);
      this.droneFilter.Q.setTargetAtTime(0.9, t, 0.45);
      this.bedGain.gain.setTargetAtTime(0.08, t, 0.45);
      this.airGain.gain.setTargetAtTime(0.035, t, 0.45);
    } else {
      // PREP twilight tension
      this.droneFilter.frequency.setTargetAtTime(160, t, 0.35);
      this.droneFilter.Q.setTargetAtTime(1.6, t, 0.35);
      this.bedGain.gain.setTargetAtTime(0.14, t, 0.35);
      this.airGain.gain.setTargetAtTime(0.055, t, 0.35);
    }
  }

  private triggerHeartbeat(proximity01: number, bpm: number): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const vol = 0.1 + proximity01 * 0.36;
    const secondDelay = Math.max(0.11, Math.min(0.2, 0.17 * (75 / bpm)));

    // "Lub" — deeper primary systolic thump
    this.scheduleHeartThump(t, 68, 32, 0.14, vol);
    // "Dub" — tighter secondary diastolic thump
    this.scheduleHeartThump(t + secondDelay, 58, 29, 0.11, vol * 0.72);
  }

  private scheduleHeartThump(
    startTime: number,
    fStart: number,
    fEnd: number,
    dur: number,
    vol: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, startTime);
    osc.frequency.exponentialRampToValueAtTime(fEnd, startTime + dur);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(115, startTime);

    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(vol, startTime + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0008, startTime + dur);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private playNightfall(t: number): void {
    if (!this.ctx || !this.masterGain) return;

    // 1. Heavy sub-bass cinematic drop
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, t);
    sub.frequency.exponentialRampToValueAtTime(26, t + 1.15);
    subG.gain.setValueAtTime(0.001, t);
    subG.gain.linearRampToValueAtTime(0.45, t + 0.04);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 1.25);
    sub.connect(subG);
    subG.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 1.3);

    // 2. Dark distorted brass/horn swell
    const horn1 = this.ctx.createOscillator();
    const horn2 = this.ctx.createOscillator();
    const shaper = this.ctx.createWaveShaper();
    const hornFilter = this.ctx.createBiquadFilter();
    const hornG = this.ctx.createGain();

    horn1.type = 'sawtooth';
    horn2.type = 'sawtooth';
    horn1.frequency.setValueAtTime(65.4, t); // C2
    horn1.frequency.exponentialRampToValueAtTime(58.3, t + 1.4); // Bb1 ominous bend
    horn2.frequency.setValueAtTime(98.0, t); // G2
    horn2.frequency.exponentialRampToValueAtTime(92.5, t + 1.4); // F#2 tritone dread

    if (this.distortCurve) shaper.curve = this.distortCurve;
    hornFilter.type = 'lowpass';
    hornFilter.frequency.setValueAtTime(160, t);
    hornFilter.frequency.exponentialRampToValueAtTime(520, t + 0.42);
    hornFilter.frequency.exponentialRampToValueAtTime(135, t + 1.45);
    hornFilter.Q.setValueAtTime(3.2, t);

    hornG.gain.setValueAtTime(0.001, t);
    hornG.gain.linearRampToValueAtTime(0.22, t + 0.28);
    hornG.gain.exponentialRampToValueAtTime(0.001, t + 1.5);

    horn1.connect(shaper);
    horn2.connect(shaper);
    shaper.connect(hornFilter);
    hornFilter.connect(hornG);
    hornG.connect(this.masterGain);

    horn1.start(t);
    horn2.start(t);
    horn1.stop(t + 1.55);
    horn2.stop(t + 1.55);

    // 3. Eerie resonant monster roar/screech tail
    this.playMonsterRoar(t + 0.18, 0.8);
  }

  private playMonsterFootstep(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const jitter = 0.92 + Math.random() * 0.16;
    const vol = 0.05 + intensity * 0.24;

    // Deep muffled sub-thud
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(74 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.14);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, t);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.17);

    // Muffled floor weight thump noise
    this.playFilteredNoise(t, 0.11, vol * 0.45, 'lowpass', 200 * jitter, 1.0);
  }

  private playDoorImpact(t: number, intensity: number, breach: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const jitter = 0.92 + Math.random() * 0.16;
    const v = Math.min(1.2, intensity);

    // Violent low-end door slam punch
    const slam = this.ctx.createOscillator();
    const slamG = this.ctx.createGain();
    slam.type = 'sine';
    slam.frequency.setValueAtTime((breach ? 130 : 112) * jitter, t);
    slam.frequency.exponentialRampToValueAtTime(28, t + (breach ? 0.34 : 0.19));
    slamG.gain.setValueAtTime(0.001, t);
    slamG.gain.linearRampToValueAtTime((breach ? 0.48 : 0.34) * v, t + 0.008);
    slamG.gain.exponentialRampToValueAtTime(0.001, t + (breach ? 0.38 : 0.22));
    slam.connect(slamG);
    slamG.connect(this.masterGain);
    slam.start(t);
    slam.stop(t + (breach ? 0.4 : 0.24));

    // Wood / heavy steel body knock resonance
    const body = this.ctx.createOscillator();
    const bodyFilter = this.ctx.createBiquadFilter();
    const bodyG = this.ctx.createGain();
    body.type = 'sawtooth';
    body.frequency.setValueAtTime(215 * jitter, t);
    body.frequency.exponentialRampToValueAtTime(78, t + 0.14);
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.setValueAtTime(310 * jitter, t);
    bodyFilter.Q.setValueAtTime(2.6, t);
    bodyG.gain.setValueAtTime(0.18 * v, t);
    bodyG.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    body.connect(bodyFilter);
    bodyFilter.connect(bodyG);
    bodyG.connect(this.masterGain);
    body.start(t);
    body.stop(t + 0.17);

    // Metallic latch rattle / wood splinter burst
    this.playFilteredNoise(t, breach ? 0.36 : 0.15, (breach ? 0.32 : 0.22) * v, 'bandpass', 620 * jitter, 1.4);
    if (breach) {
      this.playFilteredNoise(t + 0.04, 0.28, 0.25, 'highpass', 950, 0.8);
    } else {
      // Subtle delayed hinge/latch rattle
      this.playFilteredNoise(t + 0.055, 0.075, 0.1 * v, 'bandpass', 1450 * jitter, 3.0);
    }
  }

  private playMechanicalBuild(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const jitter = 0.96 + Math.random() * 0.08;

    // Grounded heavy mechanical thud (seating metal/bolt)
    const thud = this.ctx.createOscillator();
    const thudG = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(145 * jitter, t);
    thud.frequency.exponentialRampToValueAtTime(52, t + 0.085);
    thudG.gain.setValueAtTime(0.001, t);
    thudG.gain.linearRampToValueAtTime(0.22, t + 0.006);
    thudG.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    thud.connect(thudG);
    thudG.connect(this.masterGain);
    thud.start(t);
    thud.stop(t + 0.11);

    // Crisp muted metallic latch clink (delayed 38ms for mechanical two-stage lock feel)
    this.playFilteredNoise(t + 0.038, 0.055, 0.14, 'bandpass', 1950 * jitter, 4.2);
    const clink = this.ctx.createOscillator();
    const clinkFilter = this.ctx.createBiquadFilter();
    const clinkG = this.ctx.createGain();
    clink.type = 'square';
    clink.frequency.setValueAtTime(1180 * jitter, t + 0.038);
    clink.frequency.exponentialRampToValueAtTime(760 * jitter, t + 0.085);
    clinkFilter.type = 'bandpass';
    clinkFilter.frequency.setValueAtTime(1650, t + 0.038);
    clinkFilter.Q.setValueAtTime(3.8, t + 0.038);
    clinkG.gain.setValueAtTime(0.075, t + 0.038);
    clinkG.gain.exponentialRampToValueAtTime(0.001, t + 0.092);
    clink.connect(clinkFilter);
    clinkFilter.connect(clinkG);
    clinkG.connect(this.masterGain);
    clink.start(t + 0.038);
    clink.stop(t + 0.1);
  }

  private playTurretShot(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    // ±8% pitch randomization so rapid fire never sounds robotic
    const pitch = 0.92 + Math.random() * 0.16;

    // Punchy low-mid percussive pop
    const punch = this.ctx.createOscillator();
    const punchG = this.ctx.createGain();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(260 * pitch, t);
    punch.frequency.exponentialRampToValueAtTime(62 * pitch, t + 0.055);
    punchG.gain.setValueAtTime(0.14, t);
    punchG.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    punch.connect(punchG);
    punchG.connect(this.masterGain);
    punch.start(t);
    punch.stop(t + 0.065);

    // Crisp percussive crack
    this.playFilteredNoise(t, 0.048, 0.14, 'bandpass', 1250 * pitch, 1.5);
  }

  private playPlasmaShot(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const pitch = 0.92 + Math.random() * 0.16;

    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(480 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(115 * pitch, t + 0.07);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(980 * pitch, t);
    bp.Q.setValueAtTime(2.2, t);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.08);

    this.playFilteredNoise(t, 0.05, 0.1, 'highpass', 1800 * pitch, 1.0);
  }

  private playShotgunBlast(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const pitch = 0.94 + Math.random() * 0.12;

    const boom = this.ctx.createOscillator();
    const boomG = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(155 * pitch, t);
    boom.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    boomG.gain.setValueAtTime(0.28, t);
    boomG.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    boom.connect(boomG);
    boomG.connect(this.masterGain);
    boom.start(t);
    boom.stop(t + 0.19);

    this.playFilteredNoise(t, 0.17, 0.24, 'lowpass', 950 * pitch, 0.9);
    // Subtle metallic pump clack
    this.playFilteredNoise(t + 0.16, 0.04, 0.06, 'bandpass', 2100, 3.5);
  }

  private playMonsterRoar(t: number, scale = 1): void {
    if (!this.ctx || !this.masterGain) return;

    // Guttural distorted sub-growl
    const growl = this.ctx.createOscillator();
    const shaper = this.ctx.createWaveShaper();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    growl.type = 'sawtooth';
    growl.frequency.setValueAtTime(132, t);
    growl.frequency.exponentialRampToValueAtTime(42, t + 0.68);
    if (this.distortCurve) shaper.curve = this.distortCurve;

    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(420, t);
    flt.frequency.exponentialRampToValueAtTime(160, t + 0.68);
    flt.Q.setValueAtTime(2.8, t);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.26 * scale, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

    growl.connect(shaper);
    shaper.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    growl.start(t);
    growl.stop(t + 0.76);

    // Resonant screech air layer
    this.playFilteredNoise(t, 0.6, 0.18 * scale, 'bandpass', 880, 4.2);
  }

  private playSurvivorStep(t: number): void {
    const jitter = 0.9 + Math.random() * 0.2;
    this.playFilteredNoise(t, 0.042, 0.045, 'lowpass', 290 * jitter, 1.1);
  }

  private playCashTick(t: number): void {
    this.playFilteredNoise(t, 0.032, 0.035, 'bandpass', 2400, 4.5);
  }

  private playUiClick(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const jitter = 0.95 + Math.random() * 0.1;
    this.playFilteredNoise(t, 0.025, 0.08, 'bandpass', 1500 * jitter, 3.0);
    const tick = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(210 * jitter, t);
    tick.frequency.exponentialRampToValueAtTime(95, t + 0.028);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    tick.connect(g);
    g.connect(this.masterGain);
    tick.start(t);
    tick.stop(t + 0.035);
  }

  private playDawnRelief(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const freqs = [146.8, 220.0, 293.7]; // D3 - A3 - D4 solemn dawn swell
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.2);
    }
  }

  private playVictoryChord(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const freqs = [130.8, 196.0, 261.6, 329.6]; // Warm low C major cinematic relief
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + idx * 0.07);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(750, t);
      g.gain.setValueAtTime(0.001, t + idx * 0.07);
      g.gain.linearRampToValueAtTime(0.08, t + idx * 0.07 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t + idx * 0.07);
      osc.stop(t + 1.45);
    });
  }

  private playDefeatChord(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const freqs = [65.4, 92.5, 123.5]; // Grim tritone sub-dread chord
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.88, t + 1.15);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(240, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.25);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.3);
    }
  }

  private playClawWindup(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.0, intensity);
    // Low guttural coil inhale + sharp metallic claw scrape
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(64, t);
    osc.frequency.exponentialRampToValueAtTime(118, t + 0.12);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.11 * v, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.15);

    this.playFilteredNoise(t + 0.02, 0.11, 0.085 * v, 'bandpass', 1650, 3.2);
  }

  private playTurretLockChirp(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(0.85, intensity);
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1440, t + 0.095);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250, t);
    bp.Q.setValueAtTime(3.0, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.08 * v, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private playDoorStressGroan(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.0, intensity);
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.linearRampToValueAtTime(128, t + 0.16);
    osc.frequency.linearRampToValueAtTime(142, t + 0.32);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, t);
    bp.Q.setValueAtTime(6.0, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.13 * v, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.36);
  }

  private playPanicGasp(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(0.85, intensity);
    const jitter = 0.92 + Math.random() * 0.16;
    this.playFilteredNoise(t, 0.11, 0.09 * v, 'bandpass', 1120 * jitter, 2.8);
  }

  private playDodgeWhoosh(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.0, intensity);
    const jitter = 0.94 + Math.random() * 0.12;

    // Snappy air-slice sweep
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(115, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14 * v, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.16);

    this.playFilteredNoise(t, 0.16, 0.19 * v, 'bandpass', 1350 * jitter, 1.5);
  }

  private playPerfectDodgeChime(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.1, intensity);

    // Deep time-dilation sub drop
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, t);
    sub.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    subG.gain.setValueAtTime(0.001, t);
    subG.gain.linearRampToValueAtTime(0.28 * v, t + 0.015);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    sub.connect(subG);
    subG.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 0.32);

    // Crisp crystalline dual-harmonic bell (A5 -> E6 -> A6 shimmer)
    const notes = [880, 1318.5, 1760];
    for (let i = 0; i < notes.length; i++) {
      const st = t + i * 0.032;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(notes[i], st);
      osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.015, st + 0.36);
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime((0.14 - i * 0.025) * v, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, st + 0.42);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.44);
    }

    this.playFilteredNoise(t, 0.18, 0.11 * v, 'highpass', 2600, 1.2);
  }

  private playSwordWindup(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.0, intensity);
    const jitter = 0.95 + Math.random() * 0.1;

    // Metallic blade draw ring rising in tension
    const ring = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    ring.type = 'sawtooth';
    ring.frequency.setValueAtTime(620 * jitter, t);
    ring.frequency.exponentialRampToValueAtTime(1480 * jitter, t + 0.24);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1280 * jitter, t);
    bp.Q.setValueAtTime(7.5, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.095 * v, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    ring.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    ring.start(t);
    ring.stop(t + 0.28);

    this.playFilteredNoise(t + 0.02, 0.2, 0.075 * v, 'highpass', 2400, 1.4);
  }

  private playSwordSlash(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.1, intensity);
    const jitter = 0.92 + Math.random() * 0.16;

    // Sharp steel air-cleave + molten edge hiss
    const cleave = this.ctx.createOscillator();
    const hp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    cleave.type = 'sawtooth';
    cleave.frequency.setValueAtTime(920 * jitter, t);
    cleave.frequency.exponentialRampToValueAtTime(160 * jitter, t + 0.16);
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1550 * jitter, t);
    hp.Q.setValueAtTime(2.6, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.18 * v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    cleave.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    cleave.start(t);
    cleave.stop(t + 0.2);

    // Fiery whoosh body
    this.playFilteredNoise(t, 0.18, 0.22 * v, 'bandpass', 1800 * jitter, 1.6);
    this.playFilteredNoise(t + 0.02, 0.12, 0.14 * v, 'lowpass', 480, 1.0);
  }

  private playClubWindup(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(0.95, intensity);
    const jitter = 0.9 + Math.random() * 0.2;

    // Raspy low zombie heave grunt
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(98 * jitter, t);
    osc.frequency.linearRampToValueAtTime(132 * jitter, t + 0.18);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(320 * jitter, t);
    bp.Q.setValueAtTime(3.2, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.11 * v, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  private playClubBonk(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.1, intensity);
    const jitter = 0.92 + Math.random() * 0.16;

    // Heavy hollow wooden bat knock + low impact thud
    const wood = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    wood.type = 'triangle';
    wood.frequency.setValueAtTime(240 * jitter, t);
    wood.frequency.exponentialRampToValueAtTime(76 * jitter, t + 0.14);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420 * jitter, t);
    bp.Q.setValueAtTime(3.5, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32 * v, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    wood.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    wood.start(t);
    wood.stop(t + 0.18);

    // Crisp wood splinter crack
    this.playFilteredNoise(t, 0.11, 0.2 * v, 'bandpass', 920 * jitter, 2.0);
  }

  private playGateCreak(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(0.9, intensity);
    const jitter = 0.92 + Math.random() * 0.16;
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190 * jitter, t);
    osc.frequency.linearRampToValueAtTime(145 * jitter, t + 0.16);
    osc.frequency.linearRampToValueAtTime(215 * jitter, t + 0.34);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520 * jitter, t);
    bp.Q.setValueAtTime(7.5, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.095 * v, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.38);
    this.playFilteredNoise(t, 0.24, 0.055 * v, 'bandpass', 780, 3.2);
  }

  private playShrineIgnite(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(1.0, intensity);
    // Warm rising sanctuary chord (D4 -> A4 -> D5) + blazing fire whoosh
    const notes = [293.7, 440.0, 587.3];
    for (let i = 0; i < notes.length; i++) {
      const st = t + i * 0.045;
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], st);
      osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.01, st + 0.55);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, st);
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime((0.14 - i * 0.025) * v, st + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0008, st + 0.65);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.68);
    }
    this.playFilteredNoise(t, 0.42, 0.2 * v, 'bandpass', 640, 1.1);
  }

  private playNoiseRippleCue(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(0.85, intensity);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(72, t + 0.16);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.085 * v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  private playDistantGrowl(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const v = Math.min(0.9, intensity);
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(78, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.85);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.exponentialRampToValueAtTime(110, t + 0.85);
    lp.Q.setValueAtTime(2.6, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14 * v, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.9);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.95);
    this.playFilteredNoise(t + 0.05, 0.72, 0.08 * v, 'lowpass', 320, 1.4);
  }

  private playFilteredNoise(
    startTime: number,
    dur: number,
    vol: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const maxOffset = Math.max(0, this.noiseBuffer.duration - dur - 0.05);
    const offset = Math.random() * maxOffset;

    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(Math.max(40, freq), startTime);
    flt.Q.setValueAtTime(q, startTime);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(vol, startTime + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, startTime + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(startTime, offset, dur + 0.02);
  }

  private createNoiseBuffer(seconds: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Blend white + lightly smoothed noise for natural organic body
      lastOut = (lastOut + 0.25 * white) / 1.25;
      data[i] = white * 0.55 + lastOut * 0.45;
    }
    return buf;
  }

  private createSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
    const curve = new Float32Array(buffer);
    const k = amount;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }
}

export class NullAudio implements AudioPort {
  play(): void {}
  unlock(): void {}
  toggleMute(): boolean {
    return true;
  }
  isMuted(): boolean {
    return true;
  }
  setPhaseAtmosphere(): void {}
  updateProximity(): void {}
  setPaused(): void {}
}
