// AudioWorklet: microphone → 16 kHz mono PCM16 chunks (~100 ms) + an RMS level for the meter.
// Gemini Live expects raw little-endian PCM16 at 16 kHz. Box-filter downsampling is enough for speech.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000; // input samples per output sample
    this.acc = 0;
    this.count = 0;
    this.pos = 0;
    this.out = new Int16Array(1600);
    this.n = 0;
    this.sq = 0;
    this.sqn = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const s = ch[i];
      this.sq += s * s;
      this.sqn++;
      this.acc += s;
      this.count++;
      this.pos += 1;
      if (this.pos >= this.step) {
        this.pos -= this.step;
        const v = Math.max(-1, Math.min(1, this.acc / this.count));
        this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        this.acc = 0;
        this.count = 0;
        if (this.n === this.out.length) {
          const level = Math.sqrt(this.sq / this.sqn);
          this.port.postMessage({ pcm: this.out.buffer, level }, [this.out.buffer]);
          this.out = new Int16Array(1600);
          this.n = 0;
          this.sq = 0;
          this.sqn = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
