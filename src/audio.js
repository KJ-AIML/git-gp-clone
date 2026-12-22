// 100% Procedural Web Audio API sound engine (zero external audio files, matching git.gp)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
    this.master = null;
    this.oscMain = null;
    this.oscHarm = null;
    this.oscSub = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.screechGain = null;
    this.screechFilter = null;
    this.boostOsc = null;
    this.boostGain = null;
  }

  init() {
    if (this.started) {
      if (this.ctx?.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.34;
    this.master.connect(this.ctx.destination);

    // F1 V10/V6 multi-oscillator engine voice
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 600;
    this.engineFilter.Q.value = 2.6;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.oscMain = this.ctx.createOscillator();
    this.oscMain.type = 'sawtooth';
    this.oscMain.frequency.value = 85;

    this.oscHarm = this.ctx.createOscillator();
    this.oscHarm.type = 'triangle';
    this.oscHarm.frequency.value = 170;

    this.oscSub = this.ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 42.5;

    const harmGain = this.ctx.createGain();
    harmGain.gain.value = 0.48;
    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.55;

    this.oscMain.connect(this.engineFilter);
    this.oscHarm.connect(harmGain).connect(this.engineFilter);
    this.oscSub.connect(subGain).connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);

    this.oscMain.start();
    this.oscHarm.start();
    this.oscSub.start();

    // Tire drift noise (bandpass filtered noise buffer)
    const bufLen = this.ctx.sampleRate * 1.5;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    this.screechFilter = this.ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1450;
    this.screechFilter.Q.value = 3.2;

    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0;

    noiseSrc.connect(this.screechFilter).connect(this.screechGain).connect(this.master);
    noiseSrc.start();

    // Turbo boost whine oscillator
    this.boostOsc = this.ctx.createOscillator();
    this.boostOsc.type = 'sine';
    this.boostOsc.frequency.value = 520;
    this.boostGain = this.ctx.createGain();
    this.boostGain.gain.value = 0;
    this.boostOsc.connect(this.boostGain).connect(this.master);
    this.boostOsc.start();

    this.started = true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
  }

  update(state, active) {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0, now, 0.05);
      this.boostGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // Map RPM & gear into high-revving F1 pitch
    const baseFreq = 72 + state.rpm * 215 + state.gear * 14 + (state.boost > 0 ? 48 : 0);
    this.oscMain.frequency.setTargetAtTime(baseFreq, now, 0.035);
    this.oscHarm.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.035);
    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);

    const cutoff = 420 + state.rpm * 1950 + (state.boost > 0 ? 900 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.04);
    this.engineGain.gain.setTargetAtTime(0.18 + state.rpm * 0.14, now, 0.05);

    // Tire scrub during drift
    const scrub = state.drifting && state.speed > 20 ? Math.min(0.24, (state.speed / 85) * 0.22) : 0;
    this.screechGain.gain.setTargetAtTime(scrub, now, 0.04);
    this.screechFilter.frequency.setTargetAtTime(1150 + state.charge * 650, now, 0.05);

    // Boost turbo whistle
    const boostVol = state.boost > 0 ? 0.14 : 0;
    this.boostGain.gain.setTargetAtTime(boostVol, now, 0.04);
    this.boostOsc.frequency.setTargetAtTime(620 + state.speed * 7.5, now, 0.04);
  }

  playCountdownBeep(isGo = false) {
    if (!this.started || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.42 : 0.18));
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + (isGo ? 0.45 : 0.2));
  }

  playPortalChime() {
    if (!this.started || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.04);
      g.gain.setValueAtTime(0.14, now + i * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.32);
      osc.connect(g).connect(this.master);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 0.35);
    });
  }

  playRailThud() {
    if (!this.started || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playGearShift(up = true) {
    if (!this.started || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(up ? 190 : 120, now);
    osc.frequency.exponentialRampToValueAtTime(up ? 78 : 65, now + 0.065);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playBoostFire() {
    if (!this.started || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.24);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.36);
  }
}
