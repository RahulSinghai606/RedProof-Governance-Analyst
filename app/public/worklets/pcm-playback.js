// RedProof Voice — agent audio playback worklet (runs in a 24 kHz AudioContext).
// Queue of Float32 chunks; immediate flush on barge-in/interrupt (6 ms fade to avoid a click);
// smoothed gain for ducking; reports playing/drained state and level.

class PcmPlayback extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0; // read offset into queue[0]
    this.queued = 0; // samples queued
    this.playing = false;
    this.gain = 1;
    this.gainTarget = 1;
    this.fadeOut = 0; // samples left in a flush fade
    this.fadeLen = Math.floor(sampleRate * 0.006);
    this.lastSamples = null;
    this.blocks = 0;
    this.sumSq = 0;
    this.played = 0;
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "push") {
        this.queue.push(m.samples);
        this.queued += m.samples.length;
      } else if (m.type === "flush") {
        if (this.queued > 0) this.fadeOut = this.fadeLen;
        else this.clear();
      } else if (m.type === "gain") {
        this.gainTarget = Math.max(0, Math.min(1, m.value));
      }
    };
  }
  clear() {
    this.queue = [];
    this.offset = 0;
    this.queued = 0;
  }
  process(_inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    let i = 0;
    for (; i < out.length; i++) {
      if (this.queued <= 0) break;
      const head = this.queue[0];
      let s = head[this.offset++];
      this.queued--;
      if (this.offset >= head.length) { this.queue.shift(); this.offset = 0; }
      this.gain += (this.gainTarget - this.gain) * 0.004;
      s *= this.gain;
      if (this.fadeOut > 0) {
        s *= this.fadeOut / this.fadeLen;
        if (--this.fadeOut === 0) { this.clear(); out[i] = s; i++; break; }
      }
      out[i] = s;
      this.sumSq += s * s;
    }
    for (; i < out.length; i++) out[i] = 0;
    this.played += out.length;

    const nowPlaying = this.queued > 0;
    if (nowPlaying !== this.playing) {
      this.playing = nowPlaying;
      this.port.postMessage({ type: nowPlaying ? "playing" : "drained", bufferedMs: (this.queued / sampleRate) * 1000 });
    }
    if (++this.blocks % 4 === 0) {
      this.port.postMessage({ type: "level", rms: Math.sqrt(this.sumSq / (out.length * 4)), bufferedMs: (this.queued / sampleRate) * 1000 });
      this.sumSq = 0;
    }
    return true;
  }
}

registerProcessor("pcm-playback", PcmPlayback);
