/**
 * Readable text from a half-written JSON answer, for showing a challenge while the AI writes it.
 * Pure and unit-tested. The saved challenge always comes from the complete, validated JSON, never from this.
 */
const FIELDS: { key: string; heading: string | null }[] = [
  { key: 'title', heading: null },
  { key: 'brief_md', heading: null },
  { key: 'deliverables_md', heading: 'What to submit' },
  { key: 'starter_notes_md', heading: 'Starter notes' },
];

/** The string value of a top-level-looking key, even if it has no closing quote yet. */
function partialString(json: string, key: string): string | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!m) return null;
  let raw = '';
  for (let i = m.index + m[0].length; i < json.length; i++) {
    const c = json[i];
    if (c === '"') break;
    if (c !== '\\') {
      raw += c;
      continue;
    }
    const len = json[i + 1] === 'u' ? 6 : 2;
    if (i + len > json.length) break; // escape cut in half by the stream
    raw += json.slice(i, i + len);
    i += len - 1;
  }
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return null;
  }
}

export function challengePreview(json: string, max = 20_000): string {
  const out: string[] = [];
  for (const { key, heading } of FIELDS) {
    const v = partialString(json, key)?.replace(/\\n/g, '\n').trim();
    if (v) out.push(heading ? `${heading}\n\n${v}` : v);
  }
  return out.join('\n\n').slice(0, max);
}
