import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import type {
  ClaimEvidence,
  ClaimStatus,
  ClaimView,
  HandoverView,
  VerificationChallengeView,
} from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  CardSkeleton,
  ClaimBadge,
  ConfirmDialog,
  ErrorState,
  Modal,
  ProgressBar,
  TextArea,
  formatDateTime,
} from '@/components/ui';

interface ClaimDetailResponse {
  claim: ClaimView;
  evidence: ClaimEvidence[];
  challenge: VerificationChallengeView | null;
  handover: HandoverView | null;
}

interface ChallengeAnswerResult {
  /** Server sends `passed: boolean` plus the counts; we show the counts. */
  distinctPassed?: number;
  requiredTotal?: number;
  attemptsLeft?: number;
  status?: VerificationChallengeView['status'];
}

interface AnswerResponse {
  challenge: VerificationChallengeView;
  result: ChallengeAnswerResult;
}

interface EvidenceResponse {
  evidence: ClaimEvidence;
}

interface HandoverResponse {
  handover: HandoverView;
}

/** Fallback used only when the server omits the transition list. */
const HOLDER_FALLBACK: ClaimStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'VERIFICATION_PENDING', 'ESCALATED'];
const CLAIMANT_WITHDRAW_FALLBACK: ClaimStatus[] = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'];
const CLAIMANT_DISPUTE_FALLBACK: ClaimStatus[] = ['UNDER_REVIEW', 'VERIFICATION_PENDING', 'APPROVED', 'REJECTED'];

const TERMINAL_EVIDENCE_STATUSES: ClaimStatus[] = ['APPROVED', 'REJECTED', 'WITHDRAWN', 'CLOSED'];

const HANDOVER_STATUS_TEXT: Record<HandoverView['status'], string> = {
  PENDING: 'Waiting for a confirmation code to be entered',
  AWAITING_CONFIRMATION: 'Confirmed by one side — waiting for the other',
  COMPLETED: 'Completed — the item has been handed over',
  DISPUTED: 'Disputed — a moderator is reviewing it',
  EXPIRED: 'Expired before both sides confirmed',
  CANCELLED: 'Cancelled',
};

function roleLabel(claim: ClaimView): string {
  if (claim.isClaimant) return 'You are the claimant';
  if (claim.isHolder) return 'You are the item holder';
  return 'Administrator view';
}

export default function ClaimDetailPage() {
  const { publicId } = useParams<{ publicId: string }>();
  const { user } = useAuth();
  const toast = useToast();
  useTitle('Claim');

  const query = useAsync<ClaimDetailResponse>(
    (signal) => api.get<ClaimDetailResponse>(`/api/v1/claims/${publicId}`, { signal }),
    [publicId],
  );

  /* Evidence */
  const [evidenceDraft, setEvidenceDraft] = useState('');
  const [evidencePending, setEvidencePending] = useState(false);

  /* Challenge */
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [answerPending, setAnswerPending] = useState(false);
  const [answerResult, setAnswerResult] = useState<ChallengeAnswerResult | null>(null);

  /* Decisions */
  const [decision, setDecision] = useState<ClaimStatus | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionPending, setDecisionPending] = useState(false);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [mismatchNote, setMismatchNote] = useState('');

  /* Claimant */
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawPending, setWithdrawPending] = useState(false);
  const [submitPending, setSubmitPending] = useState(false);

  /* Handover */
  const [codeInput, setCodeInput] = useState('');
  const [meetingPlace, setMeetingPlace] = useState('');
  const [handoverPending, setHandoverPending] = useState(false);
  const [createdCode, setCreatedCode] = useState<string | null>(null);

  const claim = query.data?.claim ?? null;
  const evidence = query.data?.evidence ?? claim?.evidence ?? [];
  const challenge = query.data?.challenge ?? claim?.challenge ?? null;
  const handover = query.data?.handover ?? claim?.handover ?? null;

  async function reload() {
    query.reload();
  }

  /* ── Evidence ─────────────────────────────────────────────────────── */

  const canAddEvidence =
    claim !== null &&
    claim.isClaimant &&
    claim.decidedAt === null &&
    !TERMINAL_EVIDENCE_STATUSES.includes(claim.status);

  async function addEvidence() {
    if (!claim || !evidenceDraft.trim()) return;
    setEvidencePending(true);
    try {
      await api.post<EvidenceResponse>(`/api/v1/claims/${claim.publicId}/evidence`, {
        kind: 'TEXT',
        body: evidenceDraft.trim().slice(0, 2000),
      });
      setEvidenceDraft('');
      toast.success('Evidence added.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setEvidencePending(false);
    }
  }

  /* ── Challenge ────────────────────────────────────────────────────── */

  const challengeAnswerable =
    challenge !== null &&
    claim !== null &&
    claim.isClaimant &&
    challenge.status === 'OPEN' &&
    challenge.attemptsLeft > 0;

  const answeredCount = challenge
    ? challenge.questions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length
    : 0;

  async function submitAnswers() {
    if (!claim || !challenge) return;
    const payload = challenge.questions
      .map((q) => ({ signalId: q.id, answer: (answers[q.id] ?? '').trim() }))
      .filter((a) => a.answer.length > 0);
    if (payload.length === 0) {
      toast.error('Answer at least one question before submitting.');
      return;
    }
    setAnswerPending(true);
    try {
      const res = await api.post<AnswerResponse>(`/api/v1/claims/${claim.publicId}/challenge/answer`, {
        answers: payload,
      });
      setAnswerResult(res.result ?? null);
      if (res.challenge) {
        query.setData((prev) => (prev ? { ...prev, challenge: res.challenge } : prev));
      }
      const result = res.result;
      if (result?.status === 'PASSED') {
        toast.success('Ownership questions passed — the item holder has been notified.');
      } else if (typeof result?.distinctPassed === 'number') {
        toast.success(
          `Submitted — ${result.distinctPassed} of ${
            result.requiredTotal ?? challenge.questions.length
          } questions answered correctly.`,
        );
      } else {
        toast.success('Answers submitted.');
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAnswerPending(false);
    }
  }

  /* ── Holder decision ──────────────────────────────────────────────── */

  const allowed = claim ? (claim.allowedNext ?? claim.allowedTransitions ?? null) : null;
  const isAdmin = user?.role === 'admin';
  const decisionPool = allowed ?? HOLDER_FALLBACK;
  const mayDecide = (claim?.isHolder ?? false) || isAdmin;
  const challengePassed = challenge?.status === 'PASSED';

  const canDecide = (to: ClaimStatus) => mayDecide && decisionPool.includes(to);

  async function sendDecision(to: ClaimStatus) {
    if (!claim) return;
    setDecision(to);
    setDecisionPending(true);
    try {
      await api.post(`/api/v1/claims/${claim.publicId}/decision`, {
        decision: to,
        ...(decisionReason.trim() ? { reason: decisionReason.trim().slice(0, 1000) } : {}),
      });
      toast.success(
        to === 'APPROVED'
          ? 'Claim approved — the handover can now start.'
          : to === 'REJECTED'
            ? 'Claim declined.'
            : to === 'ESCALATED'
              ? 'Claim escalated to the moderators.'
              : 'Claim sent for verification review.',
      );
      setDecisionReason('');
      setDecision(null);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDecisionPending(false);
    }
  }

  /* ── Claimant actions ─────────────────────────────────────────────── */

  const mayActAsClaimant = claim?.isClaimant ?? false;
  const claimantPool = allowed ?? [];
  const canSubmit =
    mayActAsClaimant &&
    claim?.status === 'DRAFT' &&
    (allowed ? claimantPool.includes('SUBMITTED') : true);
  const canWithdraw =
    mayActAsClaimant &&
    (allowed ? claimantPool.includes('WITHDRAWN') : CLAIMANT_WITHDRAW_FALLBACK.includes(claim?.status ?? 'DRAFT'));
  const canDispute =
    mayActAsClaimant &&
    (allowed ? claimantPool.includes('DISPUTED') : CLAIMANT_DISPUTE_FALLBACK.includes(claim?.status ?? 'DRAFT'));

  /** A DRAFT claim tells nobody anything until the claimant submits it. */
  async function submitClaim() {
    if (!claim) return;
    setSubmitPending(true);
    try {
      await api.post(`/api/v1/claims/${claim.publicId}/submit`, {});
      toast.success('Claim submitted — the item holder has been notified.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSubmitPending(false);
    }
  }

  async function withdrawClaim() {
    if (!claim) return;
    setWithdrawPending(true);
    try {
      await api.post(`/api/v1/claims/${claim.publicId}/withdraw`, {});
      toast.success('Claim withdrawn.');
      setWithdrawOpen(false);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setWithdrawPending(false);
    }
  }

  async function disputeClaim() {
    if (!claim) return;
    setDecisionPending(true);
    try {
      await api.post(`/api/v1/claims/${claim.publicId}/dispute`, {
        ...(mismatchNote.trim() ? { reason: mismatchNote.trim().slice(0, 1000) } : {}),
      });
      toast.success('Dispute opened — a moderator will review it.');
      setMismatchOpen(false);
      setMismatchNote('');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDecisionPending(false);
    }
  }

  /* ── Handover ─────────────────────────────────────────────────────── */

  const isParty = (claim?.isClaimant ?? false) || (claim?.isHolder ?? false);
  const handoverOpen =
    handover !== null && (handover.status === 'PENDING' || handover.status === 'AWAITING_CONFIRMATION');

  async function startHandover() {
    if (!claim) return;
    setHandoverPending(true);
    try {
      const res = await api.post<HandoverResponse>('/api/v1/handovers', {
        claimPublicId: claim.publicId,
      });
      if (res.handover?.code) setCreatedCode(res.handover.code);
      toast.success('Handover started — confirm it with the other party.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setHandoverPending(false);
    }
  }

  async function confirmHandover() {
    if (!claim || !handover) return;
    const code = codeInput.trim();
    if (code.length !== 8) {
      toast.error('The code is 8 characters long.');
      return;
    }
    setHandoverPending(true);
    try {
      const res = await api.post<HandoverResponse>(`/api/v1/handovers/${handover.publicId}/confirm`, {
        code,
        ...(meetingPlace.trim() ? { meetingPlace: meetingPlace.trim().slice(0, 200) } : {}),
      });
      setCodeInput('');
      if (res.handover?.status === 'COMPLETED') {
        toast.success('Both sides confirmed — the item is recovered.');
      } else {
        toast.success('Confirmation recorded — waiting for the other party.');
      }
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setHandoverPending(false);
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code copied to clipboard.');
    } catch {
      toast.push(`Copy this code: ${code}`, 'info');
    }
  }

  /* ── Render ───────────────────────────────────────────────────────── */

  if (query.loading && !query.data) {
    return (
      <div className="space-y-4" aria-busy="true">
        <CardSkeleton rows={3} />
        <CardSkeleton rows={5} />
        <CardSkeleton rows={4} />
      </div>
    );
  }

  if (query.error || !claim) {
    return (
      <ErrorState
        message={query.error || 'This claim could not be found, or you are not a party to it.'}
        onRetry={query.reload}
        title="Claim could not load"
      />
    );
  }

  const attemptsLeft = challenge?.attemptsLeft ?? 0;
  const attemptsAllowed = challenge?.attemptsAllowed ?? 0;
  const lowAttempts = challenge !== null && challenge.status === 'OPEN' && attemptsLeft <= 1;

  return (
    <div className="space-y-5">
      {/* 1 · Header */}
      <header className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">{roleLabel(claim)}</p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              <Link to={`/reports/${claim.reportPublicId}`} className="hover:text-signal-600">
                {claim.reportTitle}
              </Link>
            </h1>
            <p className="mt-1 text-sm text-haze-600">
              {claim.reportType === 'lost' ? 'Lost item' : 'Found item'} · filed {formatDateTime(claim.createdAt)}
              {claim.decidedAt ? ` · decided ${formatDateTime(claim.decidedAt)}` : ' · no decision yet'}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <ClaimBadge status={claim.status} />
            <Link to="/claims" className="text-xs font-semibold text-signal-600 hover:text-signal-700">
              All claims
            </Link>
          </div>
        </div>

        {claim.decisionReason ? (
          <p className="mt-3 rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-2.5 text-sm text-haze-700">
            <span className="font-semibold text-ink-800">Decision note:</span> {claim.decisionReason}
          </p>
        ) : null}
      </header>

      {/* 2 · Evidence */}
      <section aria-labelledby="evidence-heading" className="card p-4 sm:p-5">
        <h2 id="evidence-heading" className="panel-title">
          Evidence
        </h2>
        <p className="mt-1 text-sm text-haze-600">
          What the claimant knows about the item. Contact details are never required — and never shown here.
        </p>

        {claim.evidenceText ? (
          <p className="mt-3 whitespace-pre-wrap rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-3 text-sm text-ink-800">
            {claim.evidenceText}
          </p>
        ) : null}

        {evidence.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {evidence.map((item) => (
              <li key={item.id} className="rounded-xl border border-haze-200 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="badge badge-neutral">{item.kind}</span>
                  <span className="text-[11px] text-haze-500">{formatDateTime(item.createdAt)}</span>
                </div>
                {item.body ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-800">{item.body}</p>
                ) : item.imageId ? (
                  <p className="mt-1.5 text-sm text-haze-600">Image evidence attached.</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : !claim.evidenceText ? (
          <p className="mt-3 rounded-xl border border-dashed border-haze-300 bg-white/60 px-4 py-4 text-sm text-haze-600">
            No evidence has been added yet.
          </p>
        ) : null}

        {canAddEvidence ? (
          <div className="mt-3.5 border-t border-haze-200 pt-3.5">
            <TextArea
              label="Add evidence"
              required
              rows={3}
              maxLength={2000}
              value={evidenceDraft}
              onChange={(e) => setEvidenceDraft(e.target.value)}
              placeholder="Receipt, serial number, photos of scratches — anything only the owner would know."
              hint="Up to 2000 characters. You can add more until a decision is made."
            />
            <div className="mt-2">
              <Button
                variant="primary"
                size="sm"
                loading={evidencePending}
                disabled={evidenceDraft.trim().length === 0}
                onClick={() => void addEvidence()}
              >
                Add evidence
              </Button>
            </div>
          </div>
        ) : claim.isClaimant ? (
          <p className="mt-3 text-xs text-haze-500">
            Evidence can no longer be added — a decision has already been made on this claim.
          </p>
        ) : null}
      </section>

      {/* 3 · Verification challenge */}
      {challenge ? (
        <section aria-labelledby="challenge-heading" className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="challenge-heading" className="panel-title">
              Ownership questions
            </h2>
            <span
              className={
                challenge.status === 'PASSED'
                  ? 'badge badge-good'
                  : challenge.status === 'OPEN'
                    ? 'badge badge-signal'
                    : 'badge badge-alert'
              }
            >
              {challenge.status}
            </span>
          </div>
          <p className="mt-1 text-sm text-haze-600">
            Only the real owner can answer these. Answers are hashed on the server and are{' '}
            <strong className="font-semibold text-ink-800">never shown or recoverable</strong> — by anyone,
            including administrators.
          </p>

          {/* Attempts meter */}
          <div className="mt-3 rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-ink-800">
                Attempts remaining:{' '}
                <span className={`font-bold ${lowAttempts ? 'text-flag-600' : 'text-ink-900'}`}>
                  {attemptsLeft} of {attemptsAllowed}
                </span>
              </span>
              <span className="text-xs text-haze-500">
                {challenge.requiredPassed}/{challenge.requiredTotal} required to pass · expires{' '}
                {formatDateTime(challenge.expiresAt)}
              </span>
            </div>
            {lowAttempts ? (
              <p className="mt-2 text-xs font-semibold text-flag-600" role="alert">
                {attemptsLeft === 1
                  ? 'One attempt left — after this the challenge locks and the holder reviews your claim manually.'
                  : 'No attempts left — the challenge is locked and the holder reviews your claim manually.'}
              </p>
            ) : null}
          </div>

          {challenge.status === 'PASSED' ? (
            <div className="mt-3 rounded-xl border border-recover-100 bg-recover-50 px-4 py-3 text-sm text-recover-700" role="status">
              <strong className="font-semibold">Ownership questions passed</strong> — the item holder now reviews
              your claim.
            </div>
          ) : challenge.status === 'LOCKED' ? (
            <div className="mt-3 rounded-xl border border-flag-100 bg-flag-50 px-4 py-3 text-sm text-flag-600" role="status">
              This challenge is locked because all attempts were used. The item holder can still review your
              claim and evidence manually.
            </div>
          ) : challenge.status === 'EXPIRED' ? (
            <div className="mt-3 rounded-xl border border-flag-100 bg-flag-50 px-4 py-3 text-sm text-flag-600" role="status">
              The verification window expired on {formatDateTime(challenge.expiresAt)}. The item holder will
              review your claim with the evidence provided.
            </div>
          ) : challenge.status === 'FAILED' ? (
            <div className="mt-3 rounded-xl border border-flag-100 bg-flag-50 px-4 py-3 text-sm text-flag-600" role="status">
              Not enough answers passed this time. The item holder has been notified and can still decide
              manually.
            </div>
          ) : null}

          {/* Result of the last submission */}
          {answerResult ? (
            <div className="mt-3 rounded-xl border border-signal-200 bg-signal-50 px-4 py-3 text-sm text-signal-800" role="status">
              {typeof answerResult.distinctPassed === 'number' ? (
                <p className="font-semibold">
                  {answerResult.distinctPassed} of{' '}
                  {answerResult.requiredTotal || challenge.requiredTotal || challenge.questions.length}{' '}
                  ownership questions answered correctly.
                </p>
              ) : null}
              <p className="mt-0.5 text-xs">
                {typeof answerResult.attemptsLeft === 'number'
                  ? `${answerResult.attemptsLeft} attempt${answerResult.attemptsLeft === 1 ? '' : 's'} remaining.`
                  : `${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} remaining.`}
                {answerResult.status ? ` Challenge status: ${answerResult.status}.` : ''}
              </p>
            </div>
          ) : null}

          {/* Questions */}
          {claim.isClaimant ? (
            <div className="mt-4 space-y-3">
              {challenge.questions.map((q, i) => (
                <div key={q.id} className="rounded-xl border border-haze-200 p-3.5">
                  <p className="text-sm font-semibold text-ink-900">
                    <span className="mr-1.5 text-haze-400">{i + 1}.</span>
                    {q.question}
                  </p>
                  {q.hint ? (
                    <div className="mt-1.5">
                      {revealed[q.id] ? (
                        <p className="text-xs text-haze-600">
                          <span className="font-medium text-ink-800">Hint:</span> {q.hint}
                        </p>
                      ) : (
                        <button
                          type="button"
                          className="text-xs font-semibold text-signal-600 hover:text-signal-700"
                          onClick={() => setRevealed((prev) => ({ ...prev, [q.id]: true }))}
                        >
                          Show hint
                        </button>
                      )}
                    </div>
                  ) : null}
                  <div className="mt-2">
                    <label className="label" htmlFor={`answer-${q.id}`}>
                      Your answer
                    </label>
                    <input
                      id={`answer-${q.id}`}
                      className="input mt-1"
                      value={answers[q.id] ?? ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      disabled={!challengeAnswerable || answerPending}
                      autoComplete="off"
                      aria-invalid={false}
                      placeholder="Type the answer only you would know"
                    />
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  loading={answerPending}
                  disabled={!challengeAnswerable || answeredCount === 0}
                  onClick={() => void submitAnswers()}
                >
                  Submit answers
                </Button>
                <p className="text-xs text-haze-500">
                  {answeredCount} of {challenge.questions.length} answered
                  {!challengeAnswerable ? ' · submitting is closed for this challenge' : ''}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-haze-600">
              Only the claimant can see and answer these questions. You can follow the attempt count above; the
              answers themselves are never transmitted to anyone.
            </p>
          )}
        </section>
      ) : null}

      {/* 4 · Holder decision panel */}
      {mayDecide ? (
        <section aria-labelledby="decision-heading" className="card p-4 sm:p-5">
          <h2 id="decision-heading" className="panel-title">
            Your decision
          </h2>
          <p className="mt-1 text-sm text-haze-600">
            A claim is never approved automatically. Read the evidence, check the ownership questions, then
            decide.
          </p>

          {!challengePassed ? (
            <p className="mt-3 rounded-xl border border-signal-200 bg-signal-50 px-3.5 py-3 text-sm text-signal-800" role="alert">
              Ownership questions have not been passed. Ask an administrator to override, or request
              verification.
            </p>
          ) : null}

          <div className="mt-3">
            <TextArea
              label="Reason"
              rows={2}
              maxLength={1000}
              value={decisionReason}
              onChange={(e) => setDecisionReason(e.target.value)}
              placeholder="Required when declining. Optional otherwise — a short note helps both sides."
              hint="Shown to the claimant with your decision."
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {canDecide('APPROVED') ? (
              <Button
                variant="primary"
                loading={decisionPending && decision === 'APPROVED'}
                disabled={!challengePassed || (decisionPending && decision !== 'APPROVED')}
                onClick={() => void sendDecision('APPROVED')}
              >
                Approve claim
              </Button>
            ) : null}
            {canDecide('REJECTED') ? (
              <Button
                variant="danger"
                loading={decisionPending && decision === 'REJECTED'}
                disabled={decisionReason.trim().length === 0 || (decisionPending && decision !== 'REJECTED')}
                onClick={() => void sendDecision('REJECTED')}
              >
                Reject claim
              </Button>
            ) : null}
            {canDecide('ESCALATED') ? (
              <Button
                loading={decisionPending && decision === 'ESCALATED'}
                disabled={decisionPending && decision !== 'ESCALATED'}
                onClick={() => void sendDecision('ESCALATED')}
              >
                Escalate to moderators
              </Button>
            ) : null}
            {canDecide('UNDER_REVIEW') ? (
              <Button
                loading={decisionPending && decision === 'UNDER_REVIEW'}
                disabled={decisionPending && decision !== 'UNDER_REVIEW'}
                onClick={() => void sendDecision('UNDER_REVIEW')}
                title="Moves the claim to Under review so verification can continue."
              >
                Request verification
              </Button>
            ) : null}
            {!canDecide('APPROVED') &&
            !canDecide('REJECTED') &&
            !canDecide('ESCALATED') &&
            !canDecide('UNDER_REVIEW') ? (
              <p className="text-sm text-haze-600">
                No decisions are available while the claim is <strong className="font-semibold">{claim.status}</strong>.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 5 · Claimant actions */}
      {mayActAsClaimant && (canSubmit || canWithdraw || canDispute) ? (
        <section aria-labelledby="claimant-heading" className="card p-4 sm:p-5">
          <h2 id="claimant-heading" className="panel-title">
            Your options
          </h2>
          <p className="mt-1 text-sm text-haze-600">
            {canSubmit
              ? 'Your claim is still a draft — nobody has been notified yet. Submit it to send it to the item holder.'
              : 'You can withdraw before approval, or dispute a decision you believe is wrong — a moderator will look at it.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {canSubmit ? (
              <Button
                variant="primary"
                loading={submitPending}
                onClick={() => void submitClaim()}
              >
                Submit claim to the item holder
              </Button>
            ) : null}
            {canWithdraw ? (
              <Button variant="danger" onClick={() => setWithdrawOpen(true)}>
                Withdraw claim
              </Button>
            ) : null}
            {canDispute ? (
              <Button variant="danger" onClick={() => setMismatchOpen(true)}>
                Dispute this decision
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 6 · Risk & verification scores */}
      <section aria-labelledby="risk-heading" className="card p-4 sm:p-5">
        <h2 id="risk-heading" className="panel-title">
          Risk &amp; verification scores
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-haze-600">
          These indicators only order the review queue — they never cause an automatic rejection. A human
          decides every claim.
        </p>

        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-haze-200 bg-haze-50 p-3.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-ink-800">Risk indicators</span>
              <span className="font-bold tabular-nums text-ink-900">{claim.riskScore}/100</span>
            </div>
            <div className="mt-1.5">
              <ProgressBar value={claim.riskScore} tone={claim.riskScore >= 60 ? 'alert' : 'signal'} />
            </div>
            <p className="mt-1.5 text-[11px] text-haze-500">
              Risk indicators (review ordering only — never an automatic rejection).
            </p>
            {claim.riskReasons.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {claim.riskReasons.map((reason) => (
                  <li key={reason.factor} className="rounded-lg border border-haze-200 bg-white px-2.5 py-2 text-xs">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold capitalize text-ink-800">{reason.factor}</span>
                      <span className="tabular-nums text-haze-500">
                        {reason.points > 0 ? `+${reason.points}` : reason.points} pts
                      </span>
                    </span>
                    <span className="mt-0.5 block text-haze-600">{reason.detail}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-haze-500">No risk factors recorded for this claim.</p>
            )}
          </div>

          <div className="rounded-xl border border-haze-200 bg-haze-50 p-3.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-ink-800">Verification score</span>
              <span className="font-bold tabular-nums text-ink-900">{claim.verificationScore}/100</span>
            </div>
            <div className="mt-1.5">
              <ProgressBar value={claim.verificationScore} tone="good" />
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-haze-500">
              Built from the evidence supplied, ownership questions passed and account history. Like the risk
              score, it orders the queue — it never decides the outcome.
            </p>
          </div>
        </div>
      </section>

      {/* 7 · Handover */}
      {isParty ? (
        <section aria-labelledby="handover-heading" className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="handover-heading" className="panel-title">
              Handover
            </h2>
            {handover ? (
              <span
                className={
                  handover.status === 'COMPLETED'
                    ? 'badge badge-good'
                    : handover.status === 'EXPIRED' || handover.status === 'CANCELLED' || handover.status === 'DISPUTED'
                      ? 'badge badge-alert'
                      : 'badge badge-signal'
                }
              >
                {HANDOVER_STATUS_TEXT[handover.status]}
              </span>
            ) : null}
          </div>

          {handover ? (
            <div className="mt-3 space-y-3">
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-2.5">
                  <dt className="text-xs text-haze-500">Expires</dt>
                  <dd className="font-medium text-ink-900">{formatDateTime(handover.expiresAt)}</dd>
                </div>
                <div className="rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-2.5">
                  <dt className="text-xs text-haze-500">Code attempts left</dt>
                  <dd className="font-medium tabular-nums text-ink-900">{handover.attemptsLeft}</dd>
                </div>
                <div className="rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-2.5">
                  <dt className="text-xs text-haze-500">{claim.isClaimant ? 'You' : 'Claimant'}</dt>
                  <dd className="font-medium text-ink-900">
                    {handover.claimantConfirmedAt ? `Confirmed ${formatDateTime(handover.claimantConfirmedAt)}` : 'Not confirmed yet'}
                  </dd>
                </div>
                <div className="rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-2.5">
                  <dt className="text-xs text-haze-500">{claim.isHolder ? 'You' : 'Item holder'}</dt>
                  <dd className="font-medium text-ink-900">
                    {handover.holderConfirmedAt ? `Confirmed ${formatDateTime(handover.holderConfirmedAt)}` : 'Not confirmed yet'}
                  </dd>
                </div>
              </dl>

              {createdCode && handoverOpen ? (
                <div className="rounded-xl border border-recover-100 bg-recover-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-recover-700">
                    One-time handover code
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3">
                    <code className="rounded-lg bg-white px-3 py-2 font-display text-xl font-bold tracking-[0.2em] text-ink-900 shadow-card">
                      {createdCode}
                    </code>
                    <Button size="sm" onClick={() => void copyCode(createdCode)}>
                      Copy code
                    </Button>
                  </div>
                  <p className="mt-2 text-xs font-medium text-recover-700">
                    Share this code with the other party in person. It expires in 24 hours. It is shown only
                    once — write it down now.
                  </p>
                </div>
              ) : null}

              {handover.status === 'COMPLETED' ? (
                <div className="rounded-xl border border-recover-100 bg-recover-50 px-4 py-3 text-sm text-recover-700" role="status">
                  <strong className="font-semibold">Handover completed</strong>
                  {handover.completedAt ? ` on ${formatDateTime(handover.completedAt)}` : ''} — the report is
                  marked recovered and both parties' reputation records are updated.
                </div>
              ) : handoverOpen ? (
                <div className="rounded-xl border border-haze-200 p-3.5">
                  <p className="text-sm font-medium text-ink-900">Confirm the handover</p>
                  <p className="mt-0.5 text-xs text-haze-500">
                    Both parties must enter the same 8-character code. Confirm only when you are physically
                    with the other party and the item has changed hands.
                  </p>
                  <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                    <div className="field">
                      <label className="label" htmlFor="handover-code">
                        8-character code<span className="ml-0.5 text-flag-500">*</span>
                      </label>
                      <input
                        id="handover-code"
                        className="input font-mono uppercase tracking-[0.15em]"
                        maxLength={8}
                        value={codeInput}
                        onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                        placeholder="AB12CD34"
                        autoComplete="off"
                        disabled={handoverPending}
                      />
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="handover-place">
                        Meeting place<span className="ml-1 text-haze-400">(optional)</span>
                      </label>
                      <input
                        id="handover-place"
                        className="input"
                        maxLength={200}
                        value={meetingPlace}
                        onChange={(e) => setMeetingPlace(e.target.value)}
                        placeholder="e.g. Library front desk"
                        disabled={handoverPending}
                      />
                    </div>
                  </div>
                  <div className="mt-3">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={handoverPending}
                      disabled={codeInput.trim().length !== 8}
                      onClick={() => void confirmHandover()}
                    >
                      Confirm handover
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-haze-600">
                  This handover is {HANDOVER_STATUS_TEXT[handover.status].toLowerCase()} — no further action is
                  possible here.
                </p>
              )}
            </div>
          ) : claim.status === 'APPROVED' ? (
            <div className="mt-3">
              <p className="text-sm text-haze-600">
                The claim is approved. Start a handover to generate the one-time code both sides confirm.
              </p>
              <div className="mt-2.5">
                <Button variant="primary" loading={handoverPending} onClick={() => void startHandover()}>
                  Start handover
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-haze-600">
              A handover can be started once this claim is approved.
            </p>
          )}
        </section>
      ) : null}

      {/* 8 · Allowed transitions summary (server-provided) */}
      {allowed && allowed.length > 0 ? (
        <p className="text-center text-xs text-haze-500">
          The server currently permits this claim to move to:{' '}
          <span className="font-medium text-haze-600">{allowed.join(', ')}</span>. Only those actions are shown
          above.
        </p>
      ) : null}

      {/* Modals */}
      <ConfirmDialog
        open={withdrawOpen}
        title="Withdraw this claim?"
        message="Withdrawing closes your claim for good. The item stays with the holder, and a moderator is not involved."
        confirmLabel="Withdraw claim"
        tone="danger"
        loading={withdrawPending}
        onConfirm={() => void withdrawClaim()}
        onCancel={() => setWithdrawOpen(false)}
      />

      <Modal
        open={mismatchOpen}
        onClose={() => setMismatchOpen(false)}
        title="Dispute this claim"
        footer={
          <>
            <Button onClick={() => setMismatchOpen(false)} disabled={decisionPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={decisionPending}
              onClick={() => void disputeClaim()}
            >
              Open dispute
            </Button>
          </>
        }
      >
        <p className="text-sm text-haze-600">
          Tell us why this decision is wrong. A moderator reviews disputes — the outcome is never decided by a
          score.
        </p>
        <TextArea
          label="Reason"
          rows={4}
          maxLength={1000}
          value={mismatchNote}
          onChange={(e) => setMismatchNote(e.target.value)}
          placeholder="e.g. The holder declined before I could answer the questions."
          className="mt-3"
        />
      </Modal>
    </div>
  );
}
