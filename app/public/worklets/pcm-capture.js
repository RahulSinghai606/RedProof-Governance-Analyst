// RedProof Voice — mic capture worklet.
// Input: device-rate float mono. Optional procedural background noise (street / office / call-centre)
// is mixed in BEFORE resampling so Gemini hears exactly what the waveform shows.
// Output: 20 ms PCM16 LE frames @ 16 kHz posted to the main thread (transferable), with the frame RMS.

const OUT_RATE = 16000;
const FRAME = 320; // 20 ms @ 16 kHz
const SPEECH_REF_RMS = 0.06; // typical AGC'd speech level (≈ -24 dBFS) used to set noise for a target SNR

class NoiseGen {
  constructor(sr) {
    this.sr = sr;
    this.kind = "street";
    // pink (Paul Kellet)
    this.b = [0, 0, 0, 0, 0, 0, 0];
    this.brown = 0;
    // babble: 4 voices = band-passed noise × syllable-rate envelopes
    this.voices = Array.from({ length: 4 }, (_, i) => ({ y1: 0, y2: 0, env: 0, target: 0, t: 0, f: 300 + i * 180 }));
    this.honk = { left: 0, f1: 0, f2: 0, ph1: 0, ph2: 0, next: sr * (3 + Math.random() * 5) };
    this.click = { left: 0, next: sr * 0.2, burst: 0 };
    this.ring = { left: 0, next: sr * 6, ph: 0 };
  }
  white() { return Math.random() * 2 - 1; }
  pink() {
    const w = this.white(), b = this.b;
    b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759; b[2] = 0.969 * b[2] + w * 0.153852;
    b[3] = 0.8665 * b[3] + w * 0.3104856; b[4] = 0.55 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.016898;
    const p = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362; b[6] = w * 0.115926;
    return p * 0.11;
  }
  brownN() { this.brown = (this.brown + 0.02 * this.white()) * 0.998; return this.brown * 3.2; }
  babble() {
    let s = 0;
    for (const v of this.voices) {
      if (--v.t <= 0) { v.target = Math.random() < 0.7 ? 0.4 + Math.random() * 0.6 : 0; v.t = this.sr * (0.08 + Math.random() * 0.22); }
      v.env += (v.target - v.env) * 0.002;
      // resonant band-pass around v.f (2-pole)
      const w = 2 * Math.PI * (v.f * (0.9 + 0.2 * Math.random())) / this.sr, r = 0.985;
      const y = this.white() * 0.25 + 2 * r * Math.cos(w) * v.y1 - r * r * v.y2;
      v.y2 = v.y1; v.y1 = y;
      s += y * v.env * 0.09;
    }
    return s;
  }
  sample() {
    const sr = this.sr;
    if (this.kind === "street") {
      let s = this.brownN() * 0.9 + this.pink() * 0.35;
      const h = this.honk;
      if (--h.next <= 0 && h.left <= 0) { h.left = sr * (0.25 + Math.random() * 0.35); h.f1 = 380 + Math.random() * 80; h.f2 = h.f1 * 1.26; h.next = sr * (4 + Math.random() * 7); }
      if (h.left > 0) {
        h.left--; h.ph1 += h.f1 / sr; h.ph2 += h.f2 / sr;
        const sq = (Math.sign(Math.sin(2 * Math.PI * h.ph1)) + Math.sign(Math.sin(2 * Math.PI * h.ph2))) * 0.5;
        s += sq * 0.55 * Math.min(1, h.left / (sr * 0.03));
      }
      return s;
    }
    if (this.kind === "office") {
      let s = this.pink() * 0.35 + this.babble() * 0.9;
      const c = this.click;
      if (--c.next <= 0) { c.left = Math.floor(sr * 0.006); c.next = sr * (c.burst > 0 ? 0.07 + Math.random() * 0.12 : 0.6 + Math.random() * 1.5); c.burst = c.burst > 0 ? c.burst - 1 : Math.floor(Math.random() * 12); }
      if (c.left > 0) { c.left--; s += this.white() * 0.9 * (c.left / (sr * 0.006)); }
      return s;
    }
    // call-centre: dense babble + hum + occasional phone ring
    let s = this.babble() * 1.5 + this.pink() * 0.2 + Math.sin(2 * Math.PI * 100 * (this.ring.ph += 1 / sr)) * 0.02;
    const r = this.ring;
    if (--r.next <= 0 && r.left <= 0) { r.left = sr * 1.2; r.next = sr * (8 + Math.random() * 8); }
    if (r.left > 0) { r.left--; const on = (r.left / sr) % 0.4 < 0.2 ? 1 : 0; s += on * 0.25 * Math.sin(2 * Math.PI * 1200 * r.ph) * Math.sin(2 * Math.PI * 20 * r.ph); }
    return s;
  }
}

class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / OUT_RATE;
    this.pos = 0;
    this.acc = 0;
    this.accN = 0;
    this.out = new Int16Array(FRAME);
    this.outIdx = 0;
    this.sumSq = 0;
    this.noise = new NoiseGen(sampleRate);
    this.noiseOn = false;
    this.noiseGain = 0;
    this.noiseTarget = 0;
    this.muted = false;
    this.calib = { street: 1, office: 1, callcentre: 1 };
    this.calibrate();
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "noise") {
        this.noiseOn = !!m.on;
        if (m.kind) this.noise.kind = m.kind;
        const snr = typeof m.snrDb === "number" ? m.snrDb : 15;
        this.noiseTarget = this.noiseOn ? (SPEECH_REF_RMS * Math.pow(10, -snr / 20)) / (this.calib[this.noise.kind] || 1) : 0;
      } else if (m.type === "mute") {
        this.muted = !!m.muted;
      }
    };
  }
  // Normalise each noise kind to unit RMS so the SNR setting is meaningful.
  calibrate() {
    const keep = this.noise.kind;
    for (const k of ["street", "office", "callcentre"]) {
      this.noise.kind = k;
      let ss = 0;
      const n = Math.floor(sampleRate * 2);
      for (let i = 0; i < n; i++) { const x = this.noise.sample(); ss += x * x; }
      this.calib[k] = Math.sqrt(ss / n) || 1;
    }
    this.noise.kind = keep;
  }
  process(inputs) {
    const input = inputs[0];
    const ch = input && input[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.noiseGain += (this.noiseTarget - this.noiseGain) * 0.0005; // smooth fade in/out
      let x = this.muted ? 0 : ch[i];
      if (this.noiseGain > 1e-5) x += this.noise.sample() * this.noiseGain;
      // box-filter decimation with fractional step (adequate anti-aliasing for speech at 16 kHz)
      this.acc += x;
      this.accN++;
      this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        let y = this.acc / this.accN;
        this.acc = 0;
        this.accN = 0;
        if (y > 1) y = 1; else if (y < -1) y = -1;
        this.sumSq += y * y;
        this.out[this.outIdx++] = y < 0 ? y * 0x8000 : y * 0x7fff;
        if (this.outIdx === FRAME) {
          const buf = this.out.buffer;
          const rms = Math.sqrt(this.sumSq / FRAME);
          this.port.postMessage({ type: "frame", pcm: buf, rms }, [buf]);
          this.out = new Int16Array(FRAME);
          this.outIdx = 0;
          this.sumSq = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
