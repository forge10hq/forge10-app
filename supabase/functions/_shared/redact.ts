/**
 * Redaction before anything reaches an AI prompt. Two levels:
 *
 * - redactIdentity(): REPO FILES. Removes only the builder's own identity (name parts, GitHub handle,
 *   email, phone, college). URLs and city names in code are left alone: stripping them can change
 *   what the code means and hurt scoring.
 * - redactResume(): RESUME TEXT (and free-text notes). Identity plus every email, phone number, URL and
 *   Indian city/state name.
 *
 * Pure functions, no imports, so Vitest and Deno run the same code.
 */
export type Identity = {
  fullName?: string | null;
  githubUsername?: string | null;
  email?: string | null;
  phone?: string | null;
  college?: string | null;
};

export type Redacted = { text: string; count: number };

const MARK = '[redacted]';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Name parts of 3+ letters ("Ananya R." → ["Ananya"]), longest first. */
export function nameParts(fullName: string | null | undefined): string[] {
  if (!fullName) return [];
  const parts = fullName
    .split(/[\s.,'-]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 3);
  return [...new Set([fullName.trim(), ...parts])].filter(Boolean).sort((a, b) => b.length - a.length);
}

function replaceAll(text: string, re: RegExp, counter: { n: number }): string {
  return text.replace(re, () => {
    counter.n++;
    return MARK;
  });
}

/** Builder's phone as a digit-tolerant pattern: 98765 43210, +91-98765-43210, 9876543210. */
function phonePattern(phone: string): RegExp | null {
  const digits = phone.replace(/\D/g, '');
  const last10 = digits.slice(-10);
  if (last10.length < 8) return null;
  return new RegExp(`(?:\\+?91[\\s-]*)?${last10.split('').map(escapeRe).join('[\\s-]*')}`, 'g');
}

/**
 * Name parts that are also everyday English or code words. In code these are matched only as names
 * (Harsh / HARSH), so "a harsh penalty" or "ram usage" stay intact. Every other name part, and the
 * full name, is matched in any case ("made by sneha kulkarni").
 */
export const COMMON_WORD_NAMES = new Set([
  'harsh', 'dev', 'ram', 'param', 'deep', 'joy', 'rose', 'hope', 'sunny', 'lucky', 'rocky', 'honey', 'prince',
  'jay', 'ray', 'will', 'mark', 'grace', 'faith', 'sky', 'king', 'noble', 'amber', 'ruby', 'lily', 'max', 'rich',
  'bill', 'art', 'pat', 'guy', 'man', 'nav', 'arc', 'sweet', 'neon', 'bal', 'sat', 'son',
]);

const word = (v: string) => `(?<![\\p{L}\\p{N}_])${escapeRe(v)}(?![\\p{L}\\p{N}_])`;

/** Global regexes for the builder's name. codeMode keeps common-word parts case-sensitive. */
function namePatterns(fullName: string | null | undefined, codeMode: boolean, minLen = 3): RegExp[] {
  const out: RegExp[] = [];
  for (const part of nameParts(fullName).filter((p) => p.length >= minLen)) {
    const isFull = /\s/.test(part.trim());
    if (codeMode && !isFull && COMMON_WORD_NAMES.has(part.toLowerCase())) {
      for (const v of new Set([part, part.toUpperCase(), part[0].toUpperCase() + part.slice(1).toLowerCase()])) out.push(new RegExp(word(v), 'gu'));
    } else {
      out.push(new RegExp(word(part), 'giu'));
    }
  }
  return out;
}

function identityPass(text: string, id: Identity, counter: { n: number }, opts: { caseSensitiveNames: boolean }): string {
  let out = text;
  if (id.email) out = replaceAll(out, new RegExp(escapeRe(id.email), 'gi'), counter);
  if (id.phone) {
    const re = phonePattern(id.phone);
    if (re) out = replaceAll(out, re, counter);
  }
  if (id.college && id.college.trim().length >= 3) out = replaceAll(out, new RegExp(escapeRe(id.college.trim()), 'gi'), counter);
  if (id.githubUsername) {
    // whole handle, including inside github.com/<handle> paths
    out = replaceAll(out, new RegExp(`(?<![A-Za-z0-9-])${escapeRe(id.githubUsername)}(?![A-Za-z0-9-])`, 'gi'), counter);
  }
  for (const re of namePatterns(id.fullName, opts.caseSensitiveNames)) out = replaceAll(out, re, counter);
  return out;
}

/** REPO FILES: only the builder's own identity. */
export function redactIdentity(text: string, id: Identity): Redacted {
  const counter = { n: 0 };
  const out = identityPass(text, id, counter, { caseSensitiveNames: true });
  return { text: out, count: counter.n };
}

// Indian cities and states/UTs most likely to appear on a resume. Matched as whole words, any case.
export const INDIAN_PLACES = [
  'Mumbai', 'Bombay', 'Delhi', 'New Delhi', 'Bengaluru', 'Bangalore', 'Hyderabad', 'Ahmedabad', 'Chennai', 'Madras',
  'Kolkata', 'Calcutta', 'Pune', 'Jaipur', 'Lucknow', 'Kanpur', 'Nagpur', 'Indore', 'Thane', 'Bhopal', 'Visakhapatnam',
  'Vizag', 'Patna', 'Vadodara', 'Ghaziabad', 'Ludhiana', 'Agra', 'Nashik', 'Faridabad', 'Meerut', 'Rajkot', 'Varanasi',
  'Srinagar', 'Aurangabad', 'Dhanbad', 'Amritsar', 'Navi Mumbai', 'Allahabad', 'Prayagraj', 'Ranchi', 'Howrah',
  'Coimbatore', 'Jabalpur', 'Gwalior', 'Vijayawada', 'Jodhpur', 'Madurai', 'Raipur', 'Kota', 'Guwahati', 'Chandigarh',
  'Solapur', 'Mysuru', 'Mysore', 'Noida', 'Greater Noida', 'Gurugram', 'Gurgaon', 'Kochi', 'Cochin', 'Thiruvananthapuram',
  'Trivandrum', 'Bhubaneswar', 'Dehradun', 'Mangaluru', 'Mangalore', 'Manipal', 'Vellore', 'Warangal', 'Kozhikode',
  'Surat', 'Udaipur', 'Shimla', 'Pondicherry', 'Puducherry', 'Goa', 'Panaji',
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Orissa', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Jammu and Kashmir', 'Ladakh',
];

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// +91 98765 43210, 098765-43210, (022) 2345 6789 … : 10+ digits with common separators
const PHONE_RE = /(?<!\d)(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}(?!\d)/g;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s)>\]]+|\b(?:linkedin\.com|github\.com|gitlab\.com|twitter\.com|x\.com|instagram\.com|leetcode\.com|medium\.com)\/[^\s)>\]]+/gi;
/**
 * Bare domains in resume text ("rohandas.dev", "name.github.io", or the tail of a URL that PDF
 * extraction wrapped onto the next line). Lowercase only, and a fixed list of endings, so skills
 * like Node.js, ASP.NET, B.Tech and socket.io are left alone.
 */
const BARE_DOMAIN_RE = /(?<![\w@.-])(?!socket\.io\b)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:com|in|co|io|dev|app|me|ai|org|net|xyz|site|page|online|blog)(?![\w-])(?:\/[^\s)>\]]*)?/g;
const PLACES_RE = new RegExp(
  `(?<![\\p{L}])(?:${[...INDIAN_PLACES].sort((a, b) => b.length - a.length).map((p) => escapeRe(p).replace(/\s+/g, '\\s+')).join('|')})(?![\\p{L}])`,
  'giu',
);

/** RESUME TEXT: identity + all emails, phones, URLs and Indian places. */
export function redactResume(text: string, id: Identity): Redacted {
  const counter = { n: 0 };
  // Links first: a name inside a link ("qureshi-demo.dev") must not break the link pattern.
  let out = replaceAll(text, EMAIL_RE, counter);
  out = replaceAll(out, URL_RE, counter);
  out = replaceAll(out, BARE_DOMAIN_RE, counter);
  out = identityPass(out, id, counter, { caseSensitiveNames: false });
  out = out.replace(PHONE_RE, (m) => {
    if (m.replace(/\D/g, '').length < 10) return m; // years, scores, short numbers stay
    counter.n++;
    return MARK;
  });
  out = replaceAll(out, PLACES_RE, counter);
  return { text: out, count: counter.n };
}

/**
 * Last-line guard: returns the identity token that survived redaction, or null.
 * Use { caseSensitiveNames: true } for code (same matching as redactIdentity), so ordinary words
 * like "harsh" in a comment don't block a builder named Harsh (see COMMON_WORD_NAMES).
 */
export function leaksIdentity(text: string, id: Identity, opts: { caseSensitiveNames?: boolean } = {}): string | null {
  const exact = [id.githubUsername, id.email, id.college].filter((p): p is string => !!p && p.trim().length >= 3);
  for (const p of exact) {
    if (new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRe(p.trim())}(?![\\p{L}\\p{N}_-])`, 'iu').test(text)) return p;
  }
  for (const re of namePatterns(id.fullName, !!opts.caseSensitiveNames, 4)) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}
