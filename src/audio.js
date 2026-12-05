// Tiny procedural audio engine — all SFX and BGM are synthesised, no assets.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.bgmGain = null;
    this.sfxVol = 0.75;
    this.bgmVol = 0.42;
    this.started = false;
    this.bgmTimer = null;
    this.nextNote = 0;
    this.step = 0;
  }

  ensure() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.master);
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmVol;
      this.bgmGain.connect(this.master);
      // small noise buffer shared by explosions
      const len = this.ctx.sampleRate * 1.2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return true;
    } catch (e) { return false; }
  }

  resume() {
    if (!this.ensure()) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolumes(sfx, bgm) {
    this.sfxVol = sfx; this.bgmVol = bgm;
    if (this.sfxGain) this.sfxGain.gain.value = sfx;
    if (this.bgmGain) this.bgmGain.gain.value = bgm;
  }

  tone({ freq = 440, freq2 = null, type = 'square', dur = 0.1, gain = 0.2, attack = 0.003, delay = 0, sweep = true }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freq2 != null) {
      if (sweep) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t0 + dur);
      else o.frequency.linearRampToValueAtTime(Math.max(20, freq2), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.sfxGain);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  noise({ dur = 0.3, gain = 0.3, filter = 1200, type = 'lowpass', delay = 0, q = 0.8 }) {
    if (!this.ctx || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(filter, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, filter * 0.25), t0 + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxGain);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }

  play(name, opt = {}) {
    if (!this.ctx) return;
    const v = opt.vol == null ? 1 : opt.vol;
    switch (name) {
      case 'shot_ac':
        this.tone({ freq: 720, freq2: 220, type: 'square', dur: 0.07, gain: 0.1 * v });
        this.noise({ dur: 0.05, gain: 0.06 * v, filter: 2600 });
        break;
      case 'shot_sg':
        this.noise({ dur: 0.22, gain: 0.24 * v, filter: 1900 });
        this.tone({ freq: 180, freq2: 60, type: 'triangle', dur: 0.2, gain: 0.16 * v });
        break;
      case 'shot_rg':
        this.tone({ freq: 1500, freq2: 90, type: 'sawtooth', dur: 0.34, gain: 0.14 * v });
        this.tone({ freq: 300, freq2: 70, type: 'sine', dur: 0.4, gain: 0.12 * v });
        this.noise({ dur: 0.28, gain: 0.1 * v, filter: 3200 });
        break;
      case 'hit':
        this.tone({ freq: 900, freq2: 420, type: 'square', dur: 0.05, gain: 0.07 * v });
        break;
      case 'hurt':
        this.tone({ freq: 200, freq2: 70, type: 'sawtooth', dur: 0.2, gain: 0.14 * v });
        this.noise({ dur: 0.16, gain: 0.12 * v, filter: 700 });
        break;
      case 'kill':
        this.noise({ dur: 0.5, gain: 0.22 * v, filter: 900 });
        this.tone({ freq: 160, freq2: 40, type: 'sine', dur: 0.5, gain: 0.16 * v });
        break;
      case 'dash':
        this.noise({ dur: 0.26, gain: 0.14 * v, filter: 2600, type: 'bandpass', q: 1.2 });
        this.tone({ freq: 420, freq2: 1200, type: 'sine', dur: 0.2, gain: 0.06 * v });
        break;
      case 'emp':
        this.tone({ freq: 70, freq2: 1000, type: 'sawtooth', dur: 0.5, gain: 0.16 * v });
        this.tone({ freq: 1000, freq2: 60, type: 'sine', dur: 0.55, gain: 0.12 * v });
        this.noise({ dur: 0.5, gain: 0.14 * v, filter: 2400 });
        break;
      case 'reload':
        this.tone({ freq: 260, freq2: 180, type: 'square', dur: 0.06, gain: 0.07 * v });
        this.tone({ freq: 320, freq2: 240, type: 'square', dur: 0.06, gain: 0.06 * v, delay: 0.12 });
        break;
      case 'reload_done':
        this.tone({ freq: 620, freq2: 900, type: 'square', dur: 0.08, gain: 0.08 * v });
        break;
      case 'pickup':
        this.tone({ freq: 660, freq2: 990, type: 'sine', dur: 0.12, gain: 0.1 * v });
        this.tone({ freq: 990, freq2: 1320, type: 'sine', dur: 0.1, gain: 0.07 * v, delay: 0.08 });
        break;
      case 'search':
        this.noise({ dur: 0.12, gain: 0.06 * v, filter: 1400, type: 'bandpass' });
        break;
      case 'deny':
        this.tone({ freq: 220, freq2: 160, type: 'square', dur: 0.16, gain: 0.1 * v });
        break;
      case 'alert':
        this.tone({ freq: 880, freq2: 660, type: 'sine', dur: 0.18, gain: 0.08 * v });
        this.tone({ freq: 660, freq2: 880, type: 'sine', dur: 0.18, gain: 0.08 * v, delay: 0.16 });
        break;
      case 'escape':
        [0, 0.14, 0.28, 0.46].forEach((d, i) => this.tone({ freq: [523, 659, 784, 1046][i], type: 'triangle', dur: 0.5, gain: 0.11 * v, delay: d }));
        break;
      case 'death':
        this.tone({ freq: 300, freq2: 50, type: 'sawtooth', dur: 1.2, gain: 0.2 * v });
        this.noise({ dur: 1.1, gain: 0.2 * v, filter: 800 });
        break;
      case 'ui':
        this.tone({ freq: 700, freq2: 860, type: 'square', dur: 0.04, gain: 0.05 * v });
        break;
      case 'uiBig':
        this.tone({ freq: 420, freq2: 760, type: 'triangle', dur: 0.14, gain: 0.1 * v });
        break;
      case 'buy':
        this.tone({ freq: 880, freq2: 1320, type: 'sine', dur: 0.12, gain: 0.09 * v });
        this.tone({ freq: 1320, freq2: 1760, type: 'sine', dur: 0.12, gain: 0.06 * v, delay: 0.1 });
        break;
      case 'boss':
        this.tone({ freq: 55, freq2: 40, type: 'sawtooth', dur: 1.6, gain: 0.22 * v });
        this.noise({ dur: 1.4, gain: 0.18 * v, filter: 400 });
        break;
      case 'bossbeam':
        this.tone({ freq: 120, freq2: 60, type: 'sawtooth', dur: 0.9, gain: 0.12 * v });
        break;
      case 'heal':
        this.tone({ freq: 520, freq2: 1040, type: 'sine', dur: 0.4, gain: 0.1 * v });
        break;
      case 'scan':
        this.tone({ freq: 1200, freq2: 1800, type: 'sine', dur: 0.2, gain: 0.07 * v });
        break;
      default: break;
    }
  }

  // ---- ambient BGM ----
  startBgm(intensity = 0) {
    if (!this.ctx) return;
    this.intensity = intensity;
    if (this.bgmTimer) return;
    this.nextNote = this.ctx.currentTime + 0.2;
    this.step = 0;
    this.bgmTimer = setInterval(() => this.scheduleBgm(), 120);
  }

  stopBgm() {
    if (this.bgmTimer) { clearInterval(this.bgmTimer); this.bgmTimer = null; }
  }

  scheduleBgm() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const spb = this.intensity > 0 ? 0.24 : 0.34; // step length
    while (this.nextNote < now + 0.5) {
      const t = this.nextNote;
      const step = this.step % 32;
      const chordRoot = [55, 55, 65.4, 49, 55, 58.3, 65.4, 49][Math.floor(step / 4) % 8];
      // drone
      if (step % 8 === 0) {
        this.bgmTone(chordRoot, 'sine', 2.2, 0.055, t);
        this.bgmTone(chordRoot * 2.005, 'triangle', 2.0, 0.028, t);
        this.bgmTone(chordRoot * 1.5, 'sine', 2.4, 0.03, t);
      }
      // pulse
      if (step % 4 === 2) this.bgmTone(chordRoot * 4, 'square', 0.16, 0.018, t);
      if (this.intensity > 0 && step % 8 === 6) this.bgmTone(chordRoot * 6, 'sawtooth', 0.1, 0.012, t);
      // sparse high motif
      if (step % 16 === 12) this.bgmTone(chordRoot * 8, 'sine', 0.9, 0.014, t);
      this.nextNote = t + spb;
      this.step++;
    }
  }

  bgmTone(freq, type, dur, gain, t) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 900;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.bgmGain);
    o.start(t); o.stop(t + dur + 0.05);
  }
}
