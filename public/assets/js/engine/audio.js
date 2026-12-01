export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.6;
    this.lastPlay = 0;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
  }

  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  tone(freq, duration, type = 'square', gain = 0.06, slide = 0) {
    const ctx = this.ensure();
    if (!ctx || this.volume <= 0) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), ctx.currentTime + duration);
    g.gain.setValueAtTime(gain * this.volume, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  }

  noise(duration = 0.08, gain = 0.05) {
    const ctx = this.ensure();
    if (!ctx || this.volume <= 0) return;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = gain * this.volume;
    src.connect(g).connect(ctx.destination);
    src.start();
  }

  play(name) {
    const now = performance.now();
    if (now - this.lastPlay < 35) return;
    this.lastPlay = now;
    switch (name) {
      case 'break': this.noise(0.09, 0.08); break;
      case 'place': this.tone(180, 0.06, 'square', 0.05, -60); break;
      case 'hit': this.tone(120, 0.09, 'sawtooth', 0.05, -40); break;
      case 'hurt': this.tone(210, 0.18, 'sawtooth', 0.07, -120); break;
      case 'jump': this.tone(320, 0.08, 'square', 0.03, 80); break;
      case 'craft': this.tone(520, 0.07, 'square', 0.04, 120); break;
      case 'eat': this.tone(260, 0.12, 'triangle', 0.05, -60); break;
      case 'click': this.tone(600, 0.03, 'square', 0.02); break;
      default: break;
    }
  }
}
