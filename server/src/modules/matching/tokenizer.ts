/**
 * Deterministic text normalisation + BM25 for the matching engine.
 *
 * Everything in this file is pure, self-contained and free of external
 * indexes: the "corpus" for IDF is the pair of reports being scored unless a
 * caller supplies its own document-frequency counts. Nothing here calls an
 * external service or uses randomness.
 */

/* ── Stopwords ──────────────────────────────────────────────────────────── */

const STOPWORD_LIST = [
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are',
  'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but',
  'by', 'can', 'did', 'do', 'does', 'doing', 'don', 'down', 'during', 'each', 'few', 'for',
  'from', 'further', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself',
  'him', 'himself', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just',
  'me', 'more', 'most', 'my', 'myself', 'no', 'nor', 'not', 'now', 'of', 'off', 'on', 'once',
  'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'same', 'she',
  'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves',
  'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under', 'until',
  'up', 'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom',
  'why', 'will', 'with', 'you', 'your', 'yours', 'yourself', 'yourselves',
] as const;

export const ENGLISH_STOPWORDS: ReadonlySet<string> = new Set<string>(STOPWORD_LIST);

/* ── Normalisation ──────────────────────────────────────────────────────── */

/** Remove combining marks so "café" and "cafe" compare equal. */
export function stripDiacritics(input: string): string {
  return input.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Lowercase, strip diacritics, collapse every run of punctuation to a single
 * space, and trim. The result is safe to `.split(' ')`.
 */
export function normalizeText(input: string): string {
  return stripDiacritics(input.normalize('NFKC').toLowerCase())
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* ── Light, safe stemming ───────────────────────────────────────────────── */

const DOUBLE_CONSONANT = /(.)\1$/;

/**
 * Very conservative suffix stripper: English plurals and common verb endings
 * only. It never strips below 4 characters, so short words are left alone
 * rather than mangled ("bus" stays "bus", "box" → "box" via the -es rule).
 */
export function stem(word: string): string {
  if (word.length <= 3) return word;

  // Plurals first.
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`; // cities → city
  if (/(ches|shes|xes|zes|sses)$/.test(word)) return word.slice(0, -2); // watches → watch, boxes → box
  if (
    word.endsWith('s') &&
    !word.endsWith('ss') &&
    !word.endsWith('us') &&
    !word.endsWith('is')
  ) {
    return word.slice(0, -1); // keys → key
  }

  // Verb endings (after plurals so "coming" is not treated as a plural).
  if (word.endsWith('ing') && word.length > 5) {
    const base = word.slice(0, -3);
    return DOUBLE_CONSONANT.test(base) ? base.slice(0, -1) : base; // running → run
  }
  if (word.endsWith('ed') && word.length > 4) {
    const base = word.slice(0, -2);
    return DOUBLE_CONSONANT.test(base) ? base.slice(0, -1) : base; // stopped → stop
  }
  return word;
}

/** Tokenise free text: normalise → split → drop stopwords/short tokens → stem. */
export function tokenize(input: string): string[] {
  const normalized = normalizeText(input);
  if (!normalized) return [];
  const tokens: string[] = [];
  for (const word of normalized.split(' ')) {
    if (word.length < 2) continue;
    if (ENGLISH_STOPWORDS.has(word)) continue;
    tokens.push(stem(word));
  }
  return tokens;
}

/** Tokenise and deduplicate, preserving first-seen order. */
export function tokenSet(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tokenize(input)) {
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

/* ── Colour synonym groups ──────────────────────────────────────────────── */

const COLOR_GROUPS: Record<string, string> = {
  // blue
  navy: 'blue', indigo: 'blue', azure: 'blue', cobalt: 'blue', sapphire: 'blue',
  denim: 'blue', ultramarine: 'blue', royal: 'blue', sky: 'blue',
  // red
  crimson: 'red', maroon: 'red', scarlet: 'red', burgundy: 'red', ruby: 'red',
  cherry: 'red', vermillion: 'red',
  // green
  olive: 'green', lime: 'green', emerald: 'green', mint: 'green', forest: 'green', sage: 'green',
  // yellow
  gold: 'yellow', mustard: 'yellow', lemon: 'yellow',
  // purple
  violet: 'purple', lavender: 'purple', lilac: 'purple', plum: 'purple',
  mauve: 'purple', magenta: 'purple',
  // orange
  coral: 'orange', peach: 'orange', rust: 'orange', tangerine: 'orange',
  // grey / gray
  grey: 'gray', silver: 'gray', charcoal: 'gray', slate: 'gray', graphite: 'gray',
  // white
  ivory: 'white', cream: 'white', snow: 'white',
  // black
  ebony: 'black', onyx: 'black', jet: 'black',
  // brown
  tan: 'brown', beige: 'brown', khaki: 'brown', coffee: 'brown',
  chocolate: 'brown', bronze: 'brown',
  // pink
  rose: 'pink', fuchsia: 'pink', salmon: 'pink',
  // teal family
  cyan: 'teal', turquoise: 'teal', aqua: 'teal', seafoam: 'teal',
};

/**
 * Map a colour phrase onto its synonym group ("navy blue" → "blue").
 * Unknown colours fall back to their normalised self, so two different
 * unknown strings never share a group accidentally.
 */
export function colorGroup(color: string | null | undefined): string | null {
  if (!color) return null;
  const normalized = normalizeText(color);
  if (!normalized) return null;
  const words = normalized.split(' ');
  for (const word of words) {
    const group = COLOR_GROUPS[word];
    if (group) return group;
  }
  return words.join('');
}

/** Normalised brand key: lowercase, punctuation and spaces removed. */
export function normalizeBrand(brand: string | null | undefined): string {
  if (!brand) return '';
  return normalizeText(brand).replace(/ /g, '');
}

/* ── String distance ────────────────────────────────────────────────────── */

/** Classic Levenshtein edit distance (iterative two-row implementation). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[b.length] ?? 0;
}

/** Similarity in [0,1]: 1 − distance / max length. */
export function levenshteinRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

/* ── Token-set F1 ───────────────────────────────────────────────────────── */

/**
 * F1 over two token multisets treated as sets:
 * recall = |A ∩ B| / |A|, precision = |A ∩ B| / |B|.
 * Returns 0 when either side is empty (caller decides availability).
 */
export function tokenSetF1(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection += 1;
  if (intersection === 0) return 0;
  const recall = intersection / setA.size;
  const precision = intersection / setB.size;
  if (recall + precision === 0) return 0;
  return (2 * recall * precision) / (recall + precision);
}

/* ── BM25 (Okapi, implemented from scratch) ─────────────────────────────── */

export const DEFAULT_BM25 = { k1: 1.2, b: 0.75 } as const;

export interface Bm25Corpus {
  /** Number of documents in the corpus, EXCLUDING the pair being scored. */
  size: number;
  /** Per-term document frequency over that same corpus, EXCLUDING the pair. */
  df: Map<string, number>;
}

function termFreq(tokens: readonly string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  return tf;
}

/**
 * Score `query` against `doc` with Okapi BM25.
 *
 * IDF is computed over the pair by default (N = 2 plus whatever corpus the
 * caller provides): idf(t) = ln(1 + (N − df + 0.5) / (df + 0.5)) with
 * df = corpusDf(t) + occurrences of t in the pair. This is honest, local IDF
 * — there is no external search index and no network call.
 */
function bm25Direction(
  queryTokens: readonly string[],
  docTokens: readonly string[],
  corpus: Bm25Corpus | undefined,
  k1: number,
  b: number,
  avgdl: number,
): number {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0;
  const tf = termFreq(docTokens);
  const queryTerms = new Set(queryTokens);

  // Document frequency of each query term across the pair + optional corpus.
  // `corpus.size`/`corpus.df` exclude the pair, so the pair always adds 2
  // documents and at most 2 hits per term.
  const pairDf = (term: string): number =>
    (queryTokens.includes(term) ? 1 : 0) + (docTokens.includes(term) ? 1 : 0);

  const N = (corpus?.size ?? 0) + 2;
  let score = 0;
  for (const term of queryTerms) {
    const df = Math.min((corpus?.df.get(term) ?? 0) + pairDf(term), N);
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    const f = tf.get(term) ?? 0;
    const denom = f + k1 * (1 - b + b * (docTokens.length / (avgdl || 1)));
    score += idf * ((f * (k1 + 1)) / (denom || 1));
  }
  return score;
}

/**
 * Symmetric BM25 similarity in [0,1]:
 * mean of (A as query vs B) normalised by (A vs A), and the reverse.
 * Identical token multisets → 1.0, disjoint → 0.0.
 */
export function bm25Similarity(
  tokensA: readonly string[],
  tokensB: readonly string[],
  opts: { k1?: number; b?: number; corpus?: Bm25Corpus } = {},
): number {
  if (tokensA.length === 0 && tokensB.length === 0) return 0;
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const k1 = opts.k1 ?? DEFAULT_BM25.k1;
  const b = opts.b ?? DEFAULT_BM25.b;
  const avgdl = (tokensA.length + tokensB.length) / 2 || 1;
  const corpus = opts.corpus;

  const ratios: number[] = [];
  const dirAB = bm25Direction(tokensA, tokensB, corpus, k1, b, avgdl);
  const selfA = bm25Direction(tokensA, tokensA, corpus, k1, b, avgdl);
  if (selfA > 0) ratios.push(Math.min(1, dirAB / selfA));

  const dirBA = bm25Direction(tokensB, tokensA, corpus, k1, b, avgdl);
  const selfB = bm25Direction(tokensB, tokensB, corpus, k1, b, avgdl);
  if (selfB > 0) ratios.push(Math.min(1, dirBA / selfB));

  if (ratios.length === 0) return 0;
  const mean = ratios.reduce((sum, r) => sum + r, 0) / ratios.length;
  if (!Number.isFinite(mean)) return 0;
  return Math.min(1, Math.max(0, mean));
}
