/** Shortlist maths for the "your weights" view. Pure and unit-tested; the official rank never changes. */
import { SCORE_FIELDS, type RankingEntry } from './report';
import { WEIGHTS, type ScoreParts } from './scoring';

export type Weights = Record<keyof ScoreParts, number>;
export const OFFICIAL_WEIGHTS: Weights = { ...WEIGHTS };

/** Set one weight (0–100); the others share the rest in their current proportions. Whole percents, always 100 in total. */
export function setWeight(w: Weights, key: keyof ScoreParts, value: number): Weights {
  const v = Math.min(100, Math.max(0, Math.round(value)));
  const others = SCORE_FIELDS.filter((k) => k !== key);
  const rest = 100 - v;
  const sum = others.reduce((a, k) => a + w[k], 0);
  // All others at 0: fall back to the official proportions.
  const base = sum > 0 ? w : OFFICIAL_WEIGHTS;
  const total = others.reduce((a, k) => a + base[k], 0);
  const parts = others.map((k) => ({ k, exact: (base[k] * rest) / total }));
  const out: Weights = { ...w, [key]: v };
  let left = rest;
  for (const p of parts) {
    out[p.k] = Math.floor(p.exact);
    left -= out[p.k];
  }
  // Largest remainders first, so the total is exactly 100.
  parts.sort((a, b) => (b.exact % 1) - (a.exact % 1));
  for (let i = 0; i < left; i++) out[parts[i % parts.length].k] += 1;
  return out;
}

export const isOfficial = (w: Weights) => SCORE_FIELDS.every((k) => w[k] === OFFICIAL_WEIGHTS[k]);

export type Reranked = RankingEntry & { yourScore: number; yourRank: number };

/** Re-rank by the given weights. Ties keep the official order. */
export function rerank(ranking: RankingEntry[], w: Weights): Reranked[] {
  const official = isOfficial(w);
  return ranking
    .map((e) => {
      const raw = SCORE_FIELDS.reduce((a, k) => a + w[k] * e.scores[k], 0);
      return { e, raw: official ? -e.rank : raw, yourScore: official ? e.overall : Math.floor((raw + 50) / 100) };
    })
    .sort((a, b) => b.raw - a.raw || a.e.rank - b.e.rank)
    .map((x, i) => ({ ...x.e, yourScore: x.yourScore, yourRank: i + 1 }));
}
