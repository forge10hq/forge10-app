'use client';
/**
 * Minimal Gemini Live client over a raw WebSocket (verified against the live API on 2026-12-19).
 * The server mints a single-use ephemeral token with the whole setup locked in (system instruction,
 * tools, transcription); the browser only connects with it. The API key never reaches the browser.
 */
import { toBase64 } from './audio';

export type ToolCall = { id: string; name: string; args?: Record<string, unknown> };

export type LiveHandlers = {
  onReady?: () => void;
  onAudio?: (base64Pcm24k: string) => void;
  /** What the candidate said (speech-to-text, streamed in fragments). */
  onInputText?: (text: string) => void;
  /** What the interviewer said (streamed in fragments). */
  onOutputText?: (text: string) => void;
  onTurnComplete?: () => void;
  /** The candidate spoke over the interviewer: stop playback now. */
  onInterrupted?: () => void;
  onToolCall?: (calls: ToolCall[]) => void;
  onResumeHandle?: (handle: string) => void;
  /** The server will close the connection soon (ms left). */
  onGoAway?: (msLeft: number) => void;
  onClose?: (code: number, reason: string) => void;
};

export class LiveSession {
  private ws: WebSocket | null = null;
  private closedByUs = false;

  constructor(private h: LiveHandlers) {}

  connect(wsUrl: string, token: string, model: string): void {
    this.ws = new WebSocket(`${wsUrl}?access_token=${encodeURIComponent(token)}`);
    this.ws.onopen = () => {
      // The token's locked setup wins; we only name the model.
      this.send({ setup: { model: `models/${model}` } });
    };
    this.ws.onmessage = async (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text();
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      this.dispatch(m);
    };
    this.ws.onclose = (ev) => this.h.onClose?.(this.closedByUs ? 1000 : ev.code, ev.reason ?? '');
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dispatch(m: any): void {
    if (m.setupComplete) this.h.onReady?.();
    const sc = m.serverContent;
    if (sc) {
      if (sc.interrupted) this.h.onInterrupted?.();
      for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) this.h.onAudio?.(p.inlineData.data);
      if (sc.inputTranscription?.text) this.h.onInputText?.(sc.inputTranscription.text);
      if (sc.outputTranscription?.text) this.h.onOutputText?.(sc.outputTranscription.text);
      if (sc.turnComplete) this.h.onTurnComplete?.();
    }
    if (m.toolCall?.functionCalls?.length) this.h.onToolCall?.(m.toolCall.functionCalls);
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) this.h.onResumeHandle?.(m.sessionResumptionUpdate.newHandle);
    if (m.goAway) this.h.onGoAway?.(parseDuration(m.goAway.timeLeft));
  }

  private send(msg: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendAudio(pcm16k: ArrayBuffer): void {
    this.send({ realtimeInput: { audio: { data: toBase64(pcm16k), mimeType: 'audio/pcm;rate=16000' } } });
  }

  /** An [APP] note for the interviewer (silence, time left). */
  sendNote(text: string): void {
    this.send({ realtimeInput: { text } });
  }

  respond(calls: ToolCall[], response: Record<string, unknown> = { ok: true }): void {
    this.send({ toolResponse: { functionResponses: calls.map((c) => ({ id: c.id, name: c.name, response })) } });
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  close(): void {
    this.closedByUs = true;
    this.ws?.close();
    this.ws = null;
  }
}

function parseDuration(v: unknown): number {
  const m = typeof v === 'string' ? v.match(/^(\d+(?:\.\d+)?)s$/) : null;
  return m ? Math.round(Number(m[1]) * 1000) : 0;
}
