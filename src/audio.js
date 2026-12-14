// 原创程序化声场：引擎、风噪、雨、合成器铺底与拾取提示。无外部音频素材。
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.muted = false;
    this.master = null;
    this.engineGain = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.windGain = null;
    this.windFilter = null;
    this.rainGain = null;
    this.padGain = null;
    this.padFilter = null;
    this.engineFilter = null;
    this.noiseBuffer = null;
    this.lastPickup = 0;
  }

  async start() {
    if (this.started) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.started = true;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    this.noiseBuffer = makeNoiseBuffer(ctx, 3);

    // 引擎：两枚轻微失谐的锯齿波，经低通滤波，模拟电机的嗡鸣。
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0001;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 380;
    this.engineFilter.Q.value = 2.2;
    this.engineOscA = ctx.createOscillator();
    this.engineOscA.type = 'sawtooth';
    this.engineOscA.frequency.value = 58;
    this.engineOscB = ctx.createOscillator();
    this.engineOscB.type = 'triangle';
    this.engineOscB.frequency.value = 116;
    const engineMix = ctx.createGain();
    engineMix.gain.value = 0.22;
    this.engineOscA.connect(this.engineFilter);
    this.engineOscB.connect(engineMix);
    engineMix.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOscA.start();
    this.engineOscB.start();

    // 风噪：带通白噪声 + 速度联动。
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.45;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0001;
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    wind.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();

    // 雨声：很低的高频噪声，给夜景加一层空气。
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 3100;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.11;
    const rain = ctx.createBufferSource();
    rain.buffer = this.noiseBuffer;
    rain.loop = true;
    rain.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.master);
    rain.start();

    // D 小调合成器铺底，四拍长呼吸。
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.05;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 700;
    this.padGain.connect(this.padFilter);
    this.padFilter.connect(this.master);
    const chord = [73.42, 110.0, 146.83, 174.61];
    chord.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'sine' : 'triangle';
      osc.frequency.value = freq * (i === 3 ? 1.002 : 1);
      const g = ctx.createGain();
      g.gain.value = [0.25, 0.22, 0.13, 0.08][i];
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.05 + i * 0.018;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.08;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      osc.connect(g);
      g.connect(this.padGain);
      osc.start();
      lfo.start();
    });
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.08);
    }
  }

  update(speed, throttle, boundary = 0) {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime;
    const norm = Math.min(1, speed / 31.5);
    if (this.engineOscA) {
      this.engineOscA.frequency.setTargetAtTime(52 + norm * 112 + throttle * 8, t, 0.08);
      this.engineOscB.frequency.setTargetAtTime(104 + norm * 224, t, 0.08);
      this.engineFilter.frequency.setTargetAtTime(320 + norm * 1400, t, 0.1);
      this.engineGain.gain.setTargetAtTime(0.028 + norm * 0.045 + throttle * 0.008, t, 0.08);
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(0.015 + norm * norm * 0.12, t, 0.12);
      this.windFilter.frequency.setTargetAtTime(450 + norm * 900, t, 0.12);
    }
    if (this.rainGain) this.rainGain.gain.setTargetAtTime(0.075 + norm * 0.025, t, 0.2);
    if (boundary > 0) {
      this.engineFilter.frequency.setTargetAtTime(120, t, 0.05);
    }
  }

  pickup(index = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 660 * Math.pow(2, (index % 5) / 12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.4);
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 990 * Math.pow(2, (index % 5) / 12);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.045, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    osc2.connect(g2);
    g2.connect(this.master);
    osc2.start(t + 0.06);
    osc2.stop(t + 0.55);
  }

  checkpoint() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.05, t + i * 0.06 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.55);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.6);
    });
  }

  finish(good = true) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = good ? [293.66, 369.99, 440, 587.33, 880] : [220, 261.63, 311.13];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      const at = t + i * 0.11;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.065, at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 2.4);
      osc.connect(g);
      g.connect(this.master);
      osc.start(at);
      osc.stop(at + 2.5);
    });
  }
}

function makeNoiseBuffer(ctx, seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = last * 0.94 + white * 0.06;
    data[i] = last * 1.8;
  }
  return buffer;
}
