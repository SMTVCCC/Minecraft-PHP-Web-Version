/**
 * WebAudio 程序化音效（无音频资源文件）。
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.volume = 0.6;
    this.enabled = true;
  }

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 1.2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  noise(duration = 0.12, freq = 800, q = 1, gain = 0.5, type = 'lowpass') {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  tone(freq = 440, duration = 0.1, gain = 0.15, type = 'square', slide = 0) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  uiClick() { this.tone(520, 0.05, 0.08, 'square'); }
  uiHover() { this.tone(760, 0.03, 0.03, 'sine'); }
  uiBack() { this.tone(320, 0.07, 0.07, 'square'); }

  step(inWater = false) {
    if (inWater) this.noise(0.12, 700, 1, 0.12, 'bandpass');
    else this.noise(0.06, 380 + Math.random() * 220, 1.2, 0.16, 'lowpass');
  }

  breakBlock(sound = 'stone') {
    const map = {
      stone: [0.16, 900, 'lowpass', 0.3],
      wood: [0.14, 500, 'bandpass', 0.28],
      grass: [0.12, 1200, 'lowpass', 0.2],
      sand: [0.16, 1500, 'highpass', 0.16],
      gravel: [0.16, 800, 'bandpass', 0.24],
      glass: [0.2, 2600, 'highpass', 0.24],
      water: [0.2, 500, 'bandpass', 0.16],
      lava: [0.25, 300, 'lowpass', 0.16],
      snow: [0.12, 1600, 'lowpass', 0.14],
    };
    const [d, f, type, g] = map[sound] || map.stone;
    this.noise(d, f, 1, g, type);
  }

  placeBlock(sound = 'stone') {
    this.noise(0.07, sound === 'wood' ? 420 : 700, 1, 0.22, 'lowpass');
    this.tone(180, 0.05, 0.06, 'sine');
  }

  jump() { this.tone(220, 0.08, 0.04, 'sine', 80); }
  hurt() { this.noise(0.18, 260, 0.8, 0.3, 'lowpass'); this.tone(140, 0.16, 0.1, 'sawtooth', -60); }
  eat() { this.noise(0.1, 600, 1, 0.14, 'bandpass'); }
  craft() { this.tone(440, 0.08, 0.1, 'square'); setTimeout(() => this.tone(660, 0.1, 0.1, 'square'), 70); }
  hitMob() { this.noise(0.08, 600, 1, 0.22, 'lowpass'); this.tone(300, 0.06, 0.08, 'triangle', -100); }
  mobDie() { this.tone(260, 0.3, 0.12, 'sawtooth', -180); }
  splash() { this.noise(0.25, 900, 0.7, 0.24, 'bandpass'); }
  toast() { this.tone(880, 0.06, 0.06, 'sine'); }
  levelUp() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 0.1, 'square'), i * 90)); }
  ambient() { /* 预留环境音 */ }
}

export const audio = new AudioEngine();
