'use client';
/**
 * Integrity signals: context for the admin, never an automatic verdict. Counted in the browser and saved
 * with each autosave (only known keys are stored server-side).
 */
export type Integrity = {
  blur_count: number;
  blur_ms: number;
  paste_count: number;
  paste_chars: number;
  long_silences: number;
  nudges: number;
  reconnects: number;
  mode_switches: number;
  answer_delays_ms: number[];
  mic_ok: boolean;
};

export function newIntegrity(): Integrity {
  return { blur_count: 0, blur_ms: 0, paste_count: 0, paste_chars: 0, long_silences: 0, nudges: 0, reconnects: 0, mode_switches: 0, answer_delays_ms: [], mic_ok: false };
}

/** Track tab/window switches while the interview runs. Returns a cleanup function. */
export function trackFocus(i: Integrity): () => void {
  let since: number | null = null;
  const away = () => {
    if (since !== null) return;
    since = Date.now();
    i.blur_count++;
  };
  const back = () => {
    if (since === null) return;
    i.blur_ms += Date.now() - since;
    since = null;
  };
  const vis = () => (document.hidden ? away() : back());
  window.addEventListener('blur', away);
  window.addEventListener('focus', back);
  document.addEventListener('visibilitychange', vis);
  return () => {
    back();
    window.removeEventListener('blur', away);
    window.removeEventListener('focus', back);
    document.removeEventListener('visibilitychange', vis);
  };
}

/** Plain-English notes for the admin. */
export function integrityNotes(i: Partial<Integrity> | null | undefined): string[] {
  if (!i) return [];
  const out: string[] = [];
  if (i.blur_count) out.push(`Left the interview tab ${i.blur_count}× (${Math.round((i.blur_ms ?? 0) / 1000)} s in total).`);
  if (i.paste_count) out.push(`Pasted text ${i.paste_count}× (${i.paste_chars ?? 0} characters).`);
  if (i.nudges) out.push(`Silent for 20 s+ ${i.nudges}× (the interviewer rephrased or moved on).`);
  if (i.reconnects) out.push(`Connection dropped and resumed ${i.reconnects}×.`);
  if (i.mode_switches) out.push('Switched from voice to text during the interview.');
  const d = i.answer_delays_ms ?? [];
  if (d.length) {
    const med = [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)];
    out.push(`Typical pause before answering: ${(med / 1000).toFixed(1)} s.`);
  }
  if (i.mic_ok === false && i.mode_switches === 0 && out.length === 0) out.push('No integrity signals recorded.');
  return out;
}
