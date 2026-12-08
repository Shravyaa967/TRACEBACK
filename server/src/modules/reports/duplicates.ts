import { query } from '../../db/pool.js';
import { contentDigest } from '../../lib/crypto.js';

/**
 * Duplicate detection for the publish step (docs/CONTRACT_CHANGELOG.md CHG-005).
 *
 * Deliberately conservative: it surfaces *possible* duplicates for a human to
 * review and never hides, deletes or accuses. Two signals are used — an exact
 * content digest (same type + normalised title + normalised description) and a
 * looser lexical overlap so near-identical rewordings are also caught.
 *
 * Digests are computed in TypeScript (`lib/crypto.ts` is the single source of
 * truth for that normalisation), so this scans a bounded candidate set rather
 * than pushing the algorithm into SQL.
 */

export interface DuplicateCandidate {
  publicId: string;
  title: string;
  score: number;
  reason: string;
}

interface CandidateRow {
  public_id: string;
  title: string;
  description: string;
  search_text: string;
}

/** How many recent same-type reports are considered per publish. */
const CANDIDATE_LIMIT = 120;

/** Tokenise for the loose-overlap comparison. */
function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3),
  );
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const t of a) if (b.has(t)) shared += 1;
  return shared / Math.min(a.size, b.size);
}

/**
 * Find reports that look like `reportId` and are still live. Returns at most
 * 5 candidates, strongest first; an empty array when nothing is suspicious.
 */
export async function findDuplicates(
  reportId: string,
  type: string,
  title: string,
  description: string,
): Promise<DuplicateCandidate[]> {
  const rows = await query<CandidateRow>(
    `SELECT public_id, title, description, search_text
       FROM item_reports
      WHERE id <> $1
        AND type = $2
        AND status IN ('ACTIVE','MATCH_FOUND','CLAIM_PENDING')
        AND created_at > now() - interval '60 days'
      ORDER BY created_at DESC
      LIMIT $3`,
    [reportId, type, CANDIDATE_LIMIT],
  );
  if (rows.length === 0) return [];

  const myDigest = contentDigest(type, title, description);
  const mine = tokens(title + ' ' + description);

  const out: DuplicateCandidate[] = [];
  const seen = new Set<string>();

  // 1. Exact digest twins — highest confidence.
  for (const row of rows) {
    if (out.length >= 5) break;
    if (contentDigest(type, row.title, row.description) === myDigest) {
      seen.add(row.public_id);
      out.push({
        publicId: row.public_id,
        title: row.title,
        score: 0.95,
        reason: 'Identical type, title and description.',
      });
    }
  }

  // 2. Lexical overlap — catches reworded duplicates.
  for (const row of rows) {
    if (out.length >= 5) break;
    if (seen.has(row.public_id)) continue;
    const score = overlap(mine, tokens(`${row.title} ${row.search_text}`));
    if (score >= 0.6) {
      seen.add(row.public_id);
      out.push({
        publicId: row.public_id,
        title: row.title,
        score: Math.round(score * 100) / 100,
        reason: 'Similar wording on a live report of the same type.',
      });
    }
  }

  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}
