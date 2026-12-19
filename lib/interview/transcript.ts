/**
 * Builds transcript turns from streamed voice transcription fragments. A turn closes when the speaker
 * changes or the interviewer finishes a turn. Pure, unit-tested.
 */
export type Role = 'interviewer' | 'candidate';
export type LiveTurn = { seq: number; role: Role; text: string; q: number | null; t: number };

export class TranscriptBuilder {
  turns: LiveTurn[] = [];
  private open: LiveTurn | null = null;
  private seq: number;

  constructor(startSeq = 0) {
    this.seq = startSeq;
  }

  /** Add a fragment. `t` = ms since the interview started. */
  add(role: Role, fragment: string, q: number | null, t: number): void {
    if (!fragment) return;
    if (this.open && this.open.role !== role) this.close();
    if (!this.open) this.open = { seq: 0, role, text: '', q, t };
    this.open.text += fragment;
  }

  /** A new main question started mid-sentence: the interviewer turn being spoken belongs to it. */
  retag(q: number): void {
    if (this.open?.role === 'interviewer') this.open.q = q;
  }

  /** Close the current turn (e.g. the interviewer finished speaking). */
  close(): void {
    const t = this.open;
    this.open = null;
    if (!t) return;
    const text = t.text.replace(/\s+/g, ' ').trim();
    if (!text) return;
    this.turns.push({ ...t, text, seq: ++this.seq });
  }

  /** Closed turns with seq > `after`, for autosave. */
  since(after: number): LiveTurn[] {
    return this.turns.filter((t) => t.seq > after);
  }

  /** Everything, including the turn still being spoken (for the live captions). */
  get all(): Array<LiveTurn & { live?: boolean }> {
    return this.open ? [...this.turns, { ...this.open, text: this.open.text.trim(), live: true }] : this.turns;
  }

  get openRole(): Role | null {
    return this.open?.role ?? null;
  }
}

/** Share of words by the candidate (0–1). */
export function candidateShare(turns: Array<{ role: Role; text: string }>): number | null {
  let c = 0;
  let all = 0;
  for (const t of turns) {
    const n = t.text.split(/\s+/).filter(Boolean).length;
    all += n;
    if (t.role === 'candidate') c += n;
  }
  return all ? c / all : null;
}

/** Same normalisation as the server's evidence check: lowercase, no punctuation, single spaces. */
export function normaliseForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Does this evidence quote come from this turn? */
export function quoteMatches(quote: string, turnText: string): boolean {
  const q = normaliseForMatch(quote.replace(/\s*(\.\.\.|…)\s*/g, ' '));
  return q.length > 0 && normaliseForMatch(turnText).includes(q);
}
