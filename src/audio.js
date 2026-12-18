// Fully synthesized audio (WebAudio): engine, wind, pickups, impacts.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('rr_muted') === '1';
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Engine: two detuned saws + sub sine through a resonant low-pass.
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.Q.value = 6;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter.connect(this.engGain).connect(this.master);
    this.oscs = [];
    for (const [type, det, vol] of [['sawtooth', 0, 0.22], ['sawtooth', 9, 0.18], ['sine', -1200, 0.5]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = det;
      const g = ctx.createGain();
      g.gain.value = vol;
      o.connect(g).connect(this.engFilter);
      o.start();
      this.oscs.push(o);
    }

    // Wind / nitro roar: looping noise.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const n = ctx.createBufferSource();
    n.buffer = buf;
    n.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    n.connect(this.windFilter).connect(this.windGain).connect(this.master);
    n.start();
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('rr_muted', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  engine(speed, on, nitro) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Fake gearbox: rpm climbs and drops within speed bands.
    const gear = Math.min(5, Math.floor(speed / 16));
    const rpm = 0.35 + ((speed - gear * 16) / 16) * 0.65;
    const f = 48 + gear * 8 + rpm * 70 + (nitro ? 25 : 0);
    for (const o of this.oscs) o.frequency.setTargetAtTime(f, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(500 + rpm * 1400 + (nitro ? 1200 : 0), t, 0.05);
    this.engGain.gain.setTargetAtTime(on ? 0.16 : 0, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(400 + speed * 25 + (nitro ? 1500 : 0), t, 0.1);
    this.windGain.gain.setTargetAtTime(on ? Math.min(0.25, speed / 300) + (nitro ? 0.22 : 0) : 0, t, 0.15);
  }

  tone(freq, dur, type = 'sine', vol = 0.25, slide = 0, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(dur, freq, vol = 0.4, type = 'lowpass', sweep = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq + sweep), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  coin(combo) {
    const base = 880 * Math.pow(2, (combo % 8) / 12);
    this.tone(base, 0.12, 'triangle', 0.18);
    this.tone(base * 1.5, 0.18, 'sine', 0.12, 0, 0.05);
  }
  nitroPickup() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.15, 0, i * 0.05)); }
  jump() { this.noise(0.35, 600, 0.25, 'bandpass', 1800); this.tone(220, 0.2, 'sine', 0.12, 200); }
  land() { this.noise(0.18, 300, 0.35, 'lowpass', -200); }
  lane() { this.noise(0.12, 1800, 0.12, 'bandpass', 900); }
  turn() { this.noise(0.4, 1200, 0.2, 'bandpass', -600); this.tone(660, 0.1, 'triangle', 0.1); }
  boost() { this.noise(1.0, 200, 0.5, 'lowpass', 3000); this.tone(110, 0.6, 'sawtooth', 0.2, 330); }
  smash() { this.noise(0.5, 900, 0.6, 'lowpass', -700); this.tone(90, 0.3, 'square', 0.15, -40); }
  crash() {
    this.noise(1.4, 2500, 0.9, 'lowpass', -2300);
    this.tone(70, 0.8, 'sine', 0.6, -40);
    this.tone(140, 0.4, 'square', 0.15, -100);
  }
  fall() { this.tone(500, 1.4, 'sine', 0.25, -440); this.noise(1.2, 800, 0.3, 'bandpass', -600); }
}
