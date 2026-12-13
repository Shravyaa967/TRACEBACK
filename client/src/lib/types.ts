/** Shared API response types. Mirrors docs/CONTRACT.md exactly. */

export type Role = 'visitor' | 'user' | 'moderator' | 'admin';
export type ReportType = 'lost' | 'found';

export type ReportStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'MATCH_FOUND'
  | 'CLAIM_PENDING'
  | 'UNDER_VERIFICATION'
  | 'CLAIM_APPROVED'
  | 'CLAIM_REJECTED'
  | 'HANDOVER_PENDING'
  | 'RECOVERED'
  | 'EXPIRED'
  | 'ARCHIVED'
  | 'DISPUTED';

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

export interface UserStats {
  lostReports: number;
  foundReports: number;
  recoveries: number;
  claimsFiled: number;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  emailVerified: boolean;
  institution: string | null;
  bio: string | null;
  avatarUrl: string | null;
  reputation: number;
  reputationGrade: string;
  createdAt: string;
  stats: UserStats;
}

export interface ReportOwner {
  id?: string;
  displayName: string;
  reputation?: number;
  reputationGrade?: string;
}

export interface ReportImage {
  id: string;
  publicUrl: string;
  isPrimary: boolean;
  dominantColor: string | null;
}

export interface Report {
  publicId: string;
  type: ReportType;
  title: string;
  description: string;
  categorySlug: string | null;
  categoryLabel: string | null;
  color: string | null;
  brand: string | null;
  distinctive: string | null;
  placeId: string | null;
  placeLabel: string;
  latitude: number | null;
  longitude: number | null;
  latRounded: number | null;
  lngRounded: number | null;
  locationPrecision: 'exact' | 'approx' | 'none';
  locationNote?: string | null;
  occurredAt: string;
  occurredPrecision: string;
  status: ReportStatus;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  expiredAt: string | null;
  recoveredAt: string | null;
  owner: ReportOwner;
  images: ReportImage[];
  claimCount: number;
  viewCount: number;
  hasSecretSignals: boolean;
  saved: boolean;
  isOwner: boolean;
  /** Filed without an account — displayed with an "unverified reporter" flag. */
  isGuest?: boolean;
  allowedNext?: ReportStatus[];
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface Category {
  id: string;
  slug: string;
  label: string;
  icon: string;
  sortOrder: number;
}

export interface Place {
  id: string;
  slug: string;
  name: string;
  kind: string;
  latitude: number | null;
  longitude: number | null;
}

export interface ExplanationItem {
  signal: string;
  weight: number;
  raw: number;
  contribution: number;
  note: string;
}

export interface MatchView {
  id: string;
  score: number;
  status: 'SUGGESTED' | 'ACCEPTED' | 'DISMISSED' | 'CONFIRMED' | 'MISMATCH';
  lost: MatchSide;
  found: MatchSide;
  explanation: ExplanationItem[];
  engineVersion: string;
  createdAt: string;
}

export interface MatchSide {
  publicId: string;
  title: string;
  type: ReportType;
  placeLabel: string;
  occurredAt: string;
  primaryImage: string | null;
}

export interface ClaimEvidence {
  id: string;
  kind: 'TEXT' | 'IMAGE' | 'RECEIPT' | 'SERIAL';
  body: string | null;
  imageId: string | null;
  createdAt: string;
}

export interface VerificationChallengeView {
  id: string;
  questions: Array<{ id: string; question: string; hint: string | null; kind: string }>;
  attemptsLeft: number;
  attemptsAllowed: number;
  status: 'OPEN' | 'PASSED' | 'FAILED' | 'EXPIRED' | 'LOCKED';
  expiresAt: string;
  requiredPassed: number;
  requiredTotal: number;
}

export interface ClaimView {
  publicId: string;
  reportPublicId: string;
  reportTitle: string;
  reportType: ReportType;
  matchId: string | null;
  status: ClaimStatus;
  evidenceText: string | null;
  evidence: ClaimEvidence[];
  riskScore: number;
  riskReasons: Array<{ factor: string; points: number; detail: string }>;
  verificationScore: number;
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isClaimant: boolean;
  isHolder: boolean;
  claimant: ReportOwner;
  allowedNext?: ClaimStatus[];
  challenge?: VerificationChallengeView | null;
  handover?: HandoverView | null;
  allowedTransitions?: ClaimStatus[];
}

export interface HandoverView {
  publicId: string;
  claimPublicId: string;
  status: 'PENDING' | 'AWAITING_CONFIRMATION' | 'COMPLETED' | 'DISPUTED' | 'EXPIRED' | 'CANCELLED';
  code?: string;
  attemptsLeft: number;
  expiresAt: string;
  meetingPlace: string | null;
  meetingAt: string | null;
  claimantConfirmedAt: string | null;
  holderConfirmedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ConversationView {
  id: string;
  reportPublicId: string | null;
  reportTitle: string | null;
  claimPublicId: string | null;
  /** `displayName` is null until the claim is approved or the other side writes. */
  otherParty: { pseudonym: string; displayName: string | null };
  lastMessage: { body: string; createdAt: string; fromMe: boolean } | null;
  unreadCount: number;
  createdAt: string;
}

export interface MessageView {
  id: string;
  body: string;
  isMine: boolean;
  requiresReview: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Analytics {
  totals: Record<string, number>;
  claims: Record<string, number>;
  matches: Record<string, number>;
  rates: Record<string, number>;
  byCategory: Array<{ slug: string; label: string; lost: number; found: number }>;
  byPlace: Array<{ slug: string; label: string; lost: number; found: number }>;
  byStatus: Array<{ status: string; count: number }>;
  overTime: Array<{ date: string; lost: number; found: number; recovered: number }>;
  heatmap: Array<{ lat: number; lng: number; count: number }>;
  queues: Record<string, number>;
  moderation: Record<string, number>;
  reputation: { totalPointsAwarded: number; topUsers: Array<{ displayName: string; reputation: number }> };
}

export interface QrTag {
  publicId: string;
  purpose: 'label' | 'claim' | 'handover';
  status: 'ACTIVE' | 'BOUND' | 'USED' | 'REVOKED' | 'EXPIRED';
  scanCount: number;
  lastScannedAt: string | null;
  reportPublicId: string | null;
  reportTitle: string | null;
  createdAt: string;
  url: string;
}
