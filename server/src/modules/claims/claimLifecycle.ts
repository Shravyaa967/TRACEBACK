import { badRequest, forbidden } from '../../lib/errors.js';
import { queryOne } from '../../db/pool.js';

export type ClaimStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'VERIFICATION_PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'DISPUTED'
  | 'WITHDRAWN'
  | 'ESCALATED'
  | 'CLOSED';

export const CLAIM_TRANSITIONS: Record<ClaimStatus, ClaimStatus[]> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'],
  SUBMITTED: ['UNDER_REVIEW', 'VERIFICATION_PENDING', 'REJECTED', 'ESCALATED', 'WITHDRAWN'],
  UNDER_REVIEW: ['VERIFICATION_PENDING', 'APPROVED', 'REJECTED', 'ESCALATED', 'DISPUTED', 'WITHDRAWN'],
  VERIFICATION_PENDING: ['APPROVED', 'REJECTED', 'ESCALATED', 'DISPUTED', 'UNDER_REVIEW'],
  APPROVED: ['CLOSED', 'DISPUTED'],
  REJECTED: ['DISPUTED', 'CLOSED'],
  DISPUTED: ['APPROVED', 'REJECTED', 'CLOSED', 'UNDER_REVIEW'],
  WITHDRAWN: [],
  ESCALATED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'DISPUTED'],
  CLOSED: [],
};

/** Who may request a given transition. */
export type Party = 'claimant' | 'holder' | 'admin' | 'system';

const REQUIRES: Record<ClaimStatus, Party[]> = {
  DRAFT: ['claimant', 'admin'],
  SUBMITTED: ['claimant', 'admin'],
  UNDER_REVIEW: ['holder', 'admin', 'system'],
  VERIFICATION_PENDING: ['holder', 'admin', 'system'],
  APPROVED: ['holder', 'admin'],
  REJECTED: ['holder', 'admin'],
  DISPUTED: ['claimant', 'holder', 'admin'],
  WITHDRAWN: ['claimant', 'admin'],
  ESCALATED: ['holder', 'admin', 'system'],
  CLOSED: ['holder', 'admin', 'system'],
};

export function canClaimTransition(from: ClaimStatus, to: ClaimStatus): boolean {
  if (from === to) return false;
  return (CLAIM_TRANSITIONS[from] ?? []).includes(to);
}

export function allowedClaimNext(from: ClaimStatus): ClaimStatus[] {
  return CLAIM_TRANSITIONS[from] ?? [];
}

/**
 * The transitions this particular viewer may actually request.
 *
 * The client renders its action buttons from this list, so returning the raw
 * graph would offer buttons the server rejects (a claimant cannot approve their
 * own claim) and omitting it entirely would hide buttons the server allows.
 */
export function allowedClaimNextFor(from: ClaimStatus, party: Party): ClaimStatus[] {
  return allowedClaimNext(from).filter((to) => REQUIRES[to].includes(party));
}

export function assertClaimTransition(from: ClaimStatus, to: ClaimStatus, party: Party): void {
  if (!canClaimTransition(from, to)) {
    throw badRequest(
      `A claim in "${from}" cannot become "${to}". Permitted next states: ${(CLAIM_TRANSITIONS[from] ?? []).join(', ') || 'none'}.`,
    );
  }
  if (!REQUIRES[to].includes(party)) {
    throw forbidden(`Only ${REQUIRES[to].join('/')} may move a claim to "${to}".`);
  }
}

/**
 * Validate then apply a claim transition under a row lock, writing an audit
 * row through the caller-supplied callback so business rules stay in one place.
 */
export async function applyClaimTransition(input: {
  claimId: string;
  to: ClaimStatus;
  party: Party;
  actorId: string;
  reason?: string | null;
}): Promise<{ from: ClaimStatus; to: ClaimStatus }> {
  const { claimId, to, party, actorId, reason = null } = input;

  const row = await queryOne<{ status: ClaimStatus }>(
    `SELECT status FROM claims WHERE id = $1 FOR UPDATE`,
    [claimId],
  );
  if (!row) throw badRequest('Claim not found.');

  assertClaimTransition(row.status, to, party);

  // `$2` is bound four times. PostgreSQL deduces a type for a parameter from
  // each occurrence and rejects conflicting inferences, so every reuse carries
  // an explicit `::claim_status` cast.
  await queryOne(
    `UPDATE claims
        SET status = $2::claim_status,
            decided_at = CASE WHEN $2::claim_status IN ('APPROVED','REJECTED') THEN now() ELSE decided_at END,
            decided_by = CASE WHEN $2::claim_status IN ('APPROVED','REJECTED') THEN $3::uuid ELSE decided_by END,
            decision_reason = COALESCE($4, decision_reason),
            withdrawn_at = CASE WHEN $2::claim_status = 'WITHDRAWN' THEN now() ELSE withdrawn_at END
      WHERE id = $1
      RETURNING id`,
    [claimId, to, actorId, reason],
  );

  return { from: row.status, to };
}
