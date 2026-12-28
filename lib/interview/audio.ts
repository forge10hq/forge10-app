'use client';
/** Microphone capture (16 kHz PCM16 via an AudioWorklet) and a 24 kHz PCM16 playback queue. */

export type Mic = { stop: () => void; ctx: AudioContext };

/** Start the microphone. `onChunk` gets ~100 ms of PCM16 at 16 kHz; `onLevel` an RMS level 0–1. */
export async function startMic(onChunk: (pcm: ArrayBuffer) => void, onLevel: (level: number) => void): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule('/pcm-worklet.js');
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'pcm-capture');
  node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
    onLevel(Math.min(1, e.data.level * 4));
    onChunk(e.data.pcm);
  };
  src.connect(node);
  // keep the graph pulling without making the mic audible
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.connect(mute).connect(ctx.destination);
  return {
    ctx,
    stop: () => {
      node.port.onmessage = null;
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => {});
    },
  };
}

/** Plays Gemini's 24 kHz PCM16 audio gaplessly; `stop()` cuts it off at once (barge-in / interrupted). */
export class Player {
  private ctx: AudioContext | null = null;
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private meter: AnalyserNode | null = null;
  private samples = new Float32Array(512);

  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.meter = this.ctx.createAnalyser();
      this.meter.fftSize = 512;
      this.meter.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Call from a click handler so the browser allows audio. */
  async unlock(): Promise<void> {
    await this.context().resume();
  }

  play(base64: string): void {
    const ctx = this.context();
    const bin = atob(base64);
    const n = bin.length >> 1;
    const buf = ctx.createBuffer(1, n, 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      ch[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.meter!);
    const at = Math.max(ctx.currentTime + 0.03, this.next);
    src.start(at);
    this.next = at + buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  /** How loud the interviewer is right now, 0–1 (for the sparks). */
  get level(): number {
    if (!this.meter || !this.playing) return 0;
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 5);
  }

  /** True while queued audio is still playing. */
  get playing(): boolean {
    return !!this.ctx && this.ctx.currentTime < this.next;
  }

  /** Seconds of audio still queued. */
  get remaining(): number {
    return this.ctx ? Math.max(0, this.next - this.ctx.currentTime) : 0;
  }

  stop(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.next = 0;
  }

  close(): void {
    this.stop();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.meter = null;
  }
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
