// Procedural Web Audio Synthesizer for Steel Ball Bearings on Acrylic
// Creates subtle, tactile high-frequency micro-clinks without any external audio assets.

export class BeadAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.lastPingTime = 0;
    this.noiseBuffer = null;
  }

  async toggle() {
    if (!this.enabled) {
      await this.enable();
    } else {
      this.enabled = false;
    }
    return this.enabled;
  }

  async enable() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this._createNoiseBuffer();
    }
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
    this.enabled = true;
    return true;
  }

  _createNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 0.04);
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.006));
    }
    this.noiseBuffer = buf;
  }

  // Triggered once per animation frame with aggregated collision energy
  triggerFrameImpacts(energy, pegHits) {
    if (!this.enabled || !this.ctx || energy < 0.08) return;

    const now = this.ctx.currentTime;
    // Rate-limit to ~24 subtle acoustic events/sec max so cascades sound crisp and airy
    if (now - this.lastPingTime < 0.036) return;
    this.lastPingTime = now;

    const intensity = Math.min(1, energy * 0.22);

    // 1. Tiny metallic harmonic ping (steel ball striking acrylic hex peg)
    if (pegHits > 0) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const freq = 2600 + Math.random() * 2100;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.018);

      const vol = 0.014 + intensity * 0.032;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.024);
    }

    // 2. Soft acrylic tap burst for multi-bead cascade texture
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 3400 + Math.random() * 1800;
      filter.Q.value = 2.4;

      const gain = this.ctx.createGain();
      const vol = 0.01 + intensity * 0.04;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);
    }
  }
}
