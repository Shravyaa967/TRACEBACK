/**
 * End-to-end smoke test for TraceBack.
 *
 * Exercises the real running API over HTTP exactly as the browser would:
 * register -> post lost -> post found -> secret signals -> image upload ->
 * match -> claim -> verification -> messaging -> realtime SSE -> QR ->
 * decision -> handover OTP -> both confirmations -> RECOVERED -> admin ->
 * rate limiting.
 *
 * Auth is cookie-based (httpOnly `tb_session`), so each simulated user is a
 * cookie jar rather than a Bearer header.
 *
 * Usage: node server/scripts/smoke.mjs
 *   (expects the API on http://127.0.0.1:4000 — override with SMOKE_BASE /
 *    DATABASE_URL env vars; run `npm run dev -w server` first)
 */

import pgPkg from 'pg';
const { Client } = pgPkg;

const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:4000';
const HDR = { 'X-Requested-With': 'traceback' };
const H = { 'Content-Type': 'application/json', ...HDR };

let failures = 0;
let step = 0;

function ok(label, cond, extra = '') {
  step += 1;
  const mark = cond ? 'PASS' : 'FAIL';
  if (!cond) failures += 1;
  console.log(`${String(step).padStart(2, '0')} ${mark}  ${label}${extra ? ` -> ${extra}` : ''}`);
}

function data(json) {
  return json?.data;
}

function errText(json) {
  return JSON.stringify(json?.error ?? json ?? {});
}

/** One simulated browser session: cookie jar + fetch wrapper. */
class Session {
  constructor() {
    this.cookies = new Map();
  }

  get cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  absorb(res) {
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(';');
      const idx = pair.indexOf('=');
      if (idx < 0) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === '' || value.toLowerCase() === 'deleted') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(method, path, { body, headers, raw } = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...HDR,
        ...(this.cookies.size ? { Cookie: this.cookieHeader } : {}),
        ...(body && !raw ? H : {}),
        ...headers,
      },
      body: raw ? body : body ? JSON.stringify(body) : undefined,
    });
    this.absorb(res);
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* not JSON */
    }
    return { status: res.status, json, res };
  }

  async register(email, displayName, password) {
    const r = await this.request('POST', '/api/v1/auth/register', {
      body: { email, password, displayName },
    });
    if (r.status !== 201) return { status: r.status, error: r.json };
    const login = await this.request('POST', '/api/v1/auth/login', {
      body: { email, password },
    });
    return { status: login.status, user: data(login.json)?.user ?? null, error: login.json?.error };
  }
}

async function call(method, path, opts = {}) {
  return new Session().request(method, path, opts);
}

/* ── 1. Health ─────────────────────────────────────────────────────────── */
const health = await call('GET', '/health');
ok('GET /health is 200', health.status === 200, `got ${health.status}`);

/* ── 2. Registration + login ───────────────────────────────────────────── */
const stamp = Date.now().toString(36);
const ownerEmail = `owner_${stamp}@smoke.test`;
const finderEmail = `finder_${stamp}@smoke.test`;
const adminEmail = `admin_${stamp}@smoke.test`;
const strangerEmail = `stranger_${stamp}@smoke.test`;
const PW = 'SmokeTest!2026';

const owner = new Session();
const finder = new Session();
const admin = new Session();
const stranger = new Session();

const ownerReg = await owner.register(ownerEmail, 'Smoke Owner', PW);
ok(
  'register + login owner sets session cookie',
  ownerReg.status === 200 && !!owner.cookies.get('tb_session'),
  `got ${ownerReg.status} ${ownerReg.error ? errText({ error: ownerReg.error }) : ''}`,
);
const finderReg = await finder.register(finderEmail, 'Smoke Finder', PW);
ok('register + login finder', finderReg.status === 200 && !!finder.cookies.get('tb_session'), `got ${finderReg.status}`);
const adminReg = await admin.register(adminEmail, 'Smoke Admin', PW);
ok('register + login admin', adminReg.status === 200 && !!admin.cookies.get('tb_session'), `got ${adminReg.status}`);
const strangerReg = await stranger.register(strangerEmail, 'Smoke Stranger', PW);
ok('register + login stranger', strangerReg.status === 200 && !!stranger.cookies.get('tb_session'), `got ${strangerReg.status}`);

const badLogin = await call('POST', '/api/v1/auth/login', {
  body: { email: ownerEmail, password: 'wrong-password' },
});
ok('wrong password rejected 401', badLogin.status === 401, `got ${badLogin.status}`);

const noHeader = await fetch(BASE + '/api/v1/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: ownerEmail, password: PW }),
});
ok('missing X-Requested-With rejected 403', noHeader.status === 403, `got ${noHeader.status}`);

const weakPw = await call('POST', '/api/v1/auth/register', {
  body: { email: `weak_${stamp}@smoke.test`, password: '123', displayName: 'Weak' },
});
ok('weak password rejected 422', weakPw.status === 422, `got ${weakPw.status}`);

/* Promote the admin directly — the API has no self-promote endpoint. */
const db = new Client({
  connectionString: process.env.DATABASE_URL ?? 'postgresql://traceback:traceback_dev_pw@127.0.0.1:5433/traceback',
});
await db.connect();
await db.query('UPDATE users SET role = $1 WHERE email_normalized = $2', ['admin', adminEmail.toLowerCase()]);
await db.end();

/* The role lives in the JWT, so the promoted admin signs in again. */
const relogin = await admin.request('POST', '/api/v1/auth/login', {
  body: { email: adminEmail, password: PW },
});
ok('promoted admin re-authenticates', relogin.status === 200, `got ${relogin.status}`);

const me = await admin.request('GET', '/api/v1/auth/me');
ok('admin sees role=admin', data(me.json)?.user?.role === 'admin', String(data(me.json)?.user?.role));

/* ── 3. Taxonomy ───────────────────────────────────────────────────────── */
const cats = await call('GET', '/api/v1/categories');
const catList = data(cats.json)?.categories ?? [];
ok('GET /categories returns 16', cats.status === 200 && catList.length === 16, `got ${catList.length}`);
const placesRes = await call('GET', '/api/v1/places');
const placeList = data(placesRes.json)?.places ?? [];
ok('GET /places returns 12', placesRes.status === 200 && placeList.length === 12, `got ${placeList.length}`);

const electronics = catList.find((c) => c.slug === 'electronics');
const northfield = placeList.find((p) => p.slug === 'northfield-campus');
ok('electronics + northfield-campus exist in the seed', !!electronics && !!northfield);

/* ── 4. Owner posts a LOST report ──────────────────────────────────────── */
const lostRes = await owner.request('POST', '/api/v1/reports', {
  body: {
    type: 'lost',
    title: 'Smoke: black Sony WH1000XM4 headphones',
    description:
      'Black over-ear Sony WH-1000XM4 headphones in a hard case, lost after the evening lecture.',
    placeId: northfield?.id,
    placeLabel: 'Northfield Campus',
    occurredAt: new Date(Date.now() - 86400000).toISOString(),
    occurredPrecision: 'hour',
    locationPrecision: 'approx',
    categorySlug: 'electronics',
    brand: 'Sony',
    color: 'black',
    publish: true,
  },
});
const lost = data(lostRes.json)?.report;
ok(
  'POST /reports (lost) 201',
  lostRes.status === 201 && !!lost?.publicId,
  `got ${lostRes.status} ${errText(lostRes.json)}`,
);
ok('published lost report starts ACTIVE', lost?.status === 'ACTIVE', String(lost?.status));
ok('lost report is public', lost?.isPublic === true, String(lost?.isPublic));

/* ── 5. Finder posts a FOUND report ────────────────────────────────────── */
const foundRes = await finder.request('POST', '/api/v1/reports', {
  body: {
    type: 'found',
    title: 'Smoke: found black Sony WH1000XM4 headphones',
    description:
      'Found black Sony WH-1000XM4 over-ear headphones in a hard case near the computing lab.',
    placeId: northfield?.id,
    placeLabel: 'Computing Lab',
    occurredAt: new Date().toISOString(),
    occurredPrecision: 'minute',
    locationPrecision: 'approx',
    categorySlug: 'electronics',
    brand: 'Sony',
    color: 'black',
    publish: true,
  },
});
const found = data(foundRes.json)?.report;
ok(
  'POST /reports (found) 201',
  foundRes.status === 201 && !!found?.publicId,
  `got ${foundRes.status} ${errText(foundRes.json)}`,
);
ok('published found report starts ACTIVE', found?.status === 'ACTIVE', String(found?.status));

const missingField = await owner.request('POST', '/api/v1/reports', {
  body: { type: 'lost', title: 'x' },
});
ok('report validation rejects missing fields 422', missingField.status === 422, `got ${missingField.status}`);

const badPrecision = await owner.request('POST', '/api/v1/reports', {
  body: {
    type: 'lost',
    title: 'bad precision report',
    description: 'This report uses an invalid location precision value.',
    placeLabel: 'Nowhere',
    occurredAt: new Date().toISOString(),
    occurredPrecision: 'hour',
    locationPrecision: 'approximate',
  },
});
ok('invalid locationPrecision rejected 422', badPrecision.status === 422, `got ${badPrecision.status}`);

/* ── 6. Secret signals (ownership questions) on the FOUND report ───────── */
const SIGNALS = [
  {
    question: 'What is written on the small sticker inside the left earcup?',
    kind: 'TEXT',
    answer: 'Property of A. Nandakumar',
    hint: 'Three words, a name.',
    isRequired: true,
  },
  {
    question: 'How many USB-C cables were in the case?',
    kind: 'NUMBER',
    answer: '2',
    hint: 'A small even number.',
    isRequired: true,
  },
];
const sigRes = await finder.request('POST', `/api/v1/reports/${found.publicId}/signals`, {
  body: { signals: SIGNALS },
});
const sigList = data(sigRes.json)?.signals ?? [];
ok(
  'POST /reports/:id/signals stores 2 questions',
  sigRes.status === 200 && sigList.length === 2,
  `got ${sigRes.status} n=${sigList.length} ${errText(sigRes.json)}`,
);
ok(
  'signal responses never carry answer material',
  !/answerHash|answerSalt|correctAnswer|secretAnswer|"answer"/i.test(JSON.stringify(sigRes.json ?? {})),
);

const sigView = await finder.request('GET', `/api/v1/reports/${found.publicId}/signals`);
ok('owner can list their own signals', sigView.status === 200, `got ${sigView.status}`);
const strangerSig = await owner.request('GET', `/api/v1/reports/${found.publicId}/signals`);
ok('non-owner cannot list signals', strangerSig.status === 403, `got ${strangerSig.status}`);

/* ── 7. Image upload ───────────────────────────────────────────────────── */
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const fd = new FormData();
fd.append('image', new Blob([png], { type: 'image/png' }), 'smoke.png');
const upRes = await fetch(`${BASE}/api/v1/reports/${found.publicId}/images`, {
  method: 'POST',
  headers: { ...HDR, Cookie: finder.cookieHeader },
  body: fd,
});
const upBody = await upRes.json().catch(() => null);
const firstImage = data(upBody)?.images?.[0];
ok(
  'POST /reports/:id/images 200 with images[]',
  (upRes.status === 200 || upRes.status === 201) && !!firstImage?.publicUrl,
  `got ${upRes.status} ${errText(upBody)}`,
);
if (firstImage?.publicUrl) {
  const url = /^https?:/i.test(firstImage.publicUrl) ? firstImage.publicUrl : BASE + firstImage.publicUrl;
  const img = await fetch(url);
  ok('uploaded image is served by /uploads', img.status === 200, `got ${img.status}`);
  ok(
    'served image is immutable-cached',
    (img.headers.get('cache-control') ?? '').includes('immutable'),
    img.headers.get('cache-control') ?? 'none',
  );
}

const badFd = new FormData();
badFd.append('image', new Blob([Buffer.from('not an image at all')], { type: 'text/plain' }), 'evil.txt');
const badUpload = await fetch(`${BASE}/api/v1/reports/${found.publicId}/images`, {
  method: 'POST',
  headers: { ...HDR, Cookie: finder.cookieHeader },
  body: badFd,
});
ok('non-image upload rejected', badUpload.status >= 400 && badUpload.status < 500, `got ${badUpload.status}`);

/* Path traversal through the uploads route must not escape the upload root. */
const traversal = await call('GET', '/uploads/..%2F..%2F.env');
ok('uploads path traversal blocked', traversal.status === 404 || traversal.status === 400, `got ${traversal.status}`);

/* ── 8. Search ─────────────────────────────────────────────────────────── */
const search = await finder.request('GET', '/api/v1/search?q=WH1000XM4&type=found');
const hits = data(search.json)?.reports ?? [];
ok('GET /search finds the found report', search.status === 200 && hits.length >= 1, `hits=${hits.length}`);

const searchLost = await finder.request('GET', '/api/v1/search?q=headphones&type=lost');
ok(
  'GET /search (lost) 200',
  searchLost.status === 200 && (data(searchLost.json)?.reports ?? []).length >= 1,
  `hits=${(data(searchLost.json)?.reports ?? []).length}`,
);

const suggest = await finder.request('GET', '/api/v1/search/suggest?q=head');
const suggestions = data(suggest.json)?.suggestions ?? [];
ok('GET /search/suggest returns suggestions', suggest.status === 200 && Array.isArray(suggestions), `n=${suggestions.length}`);

const heatmap = await owner.request('GET', '/api/v1/search/heatmap');
const points = data(heatmap.json)?.points ?? [];
ok('GET /search/heatmap returns points', heatmap.status === 200 && Array.isArray(points), `${points.length} points`);

/* ── 9. Matching ───────────────────────────────────────────────────────── */
const recomputeLost = await owner.request('POST', `/api/v1/matches/recompute/${lost.publicId}`);
ok(
  'POST /matches/recompute (own report)',
  recomputeLost.status === 200 || recomputeLost.status === 201,
  `got ${recomputeLost.status} ${errText(recomputeLost.json)}`,
);
const recomputeFound = await finder.request('POST', `/api/v1/matches/recompute/${found.publicId}`);
ok('POST /matches/recompute (found report)', recomputeFound.status === 200, `got ${recomputeFound.status}`);

const recomputeStranger = await stranger.request('POST', `/api/v1/matches/recompute/${found.publicId}`);
ok('recompute denied for non-owner', recomputeStranger.status === 403, `got ${recomputeStranger.status}`);

const matches = await owner.request('GET', '/api/v1/matches');
const matchList = data(matches.json)?.matches ?? [];
ok('owner sees a match', matches.status === 200 && matchList.length >= 1, `count=${matchList.length}`);
const match = matchList[0];
if (match) {
  ok('match score is 0-100', typeof match.score === 'number' && match.score >= 0 && match.score <= 100, String(match.score));
  const detail = await owner.request('GET', `/api/v1/matches/${match.id}`);
  const detailBody = data(detail.json);
  ok('GET /matches/:id (party only)', detail.status === 200, `got ${detail.status}`);
  ok(
    'match detail carries an explanation array',
    Array.isArray(detailBody?.explanation),
    `${(detailBody?.explanation ?? []).length} signals`,
  );
  const strangerMatch = await stranger.request('GET', `/api/v1/matches/${match.id}`);
  ok('GET /matches/:id denied to non-party', strangerMatch.status === 403 || strangerMatch.status === 404, `got ${strangerMatch.status}`);
}

/* ── 10. Claim filing ──────────────────────────────────────────────────── */
const claimRes = await owner.request('POST', '/api/v1/claims', {
  body: {
    reportPublicId: found.publicId,
    evidenceText:
      'Black Sony WH-1000XM4 in a hard case with a short USB-C cable. The left earcup logo is worn.',
  },
});
const claim = data(claimRes.json)?.claim;
ok(
  'POST /claims 201 on a found report',
  claimRes.status === 201 && !!claim?.publicId,
  `got ${claimRes.status} ${errText(claimRes.json)}`,
);
ok('claim starts DRAFT', claim?.status === 'DRAFT', String(claim?.status));

const dupe = await owner.request('POST', '/api/v1/claims', {
  body: { reportPublicId: found.publicId, evidenceText: 'Second attempt at the same item.' },
});
ok('duplicate claim by the same claimant blocked 409', dupe.status === 409, `got ${dupe.status}`);

const ownReportClaim = await finder.request('POST', '/api/v1/claims', {
  body: { reportPublicId: found.publicId, evidenceText: 'Claiming my own found report.' },
});
ok('report owner cannot claim their own report', ownReportClaim.status >= 400 && ownReportClaim.status < 500, `got ${ownReportClaim.status}`);

const lostClaim = await stranger.request('POST', '/api/v1/claims', {
  body: { reportPublicId: lost.publicId, evidenceText: 'Claiming a lost report.' },
});
ok('claims only exist on found reports', lostClaim.status >= 400 && lostClaim.status < 500, `got ${lostClaim.status}`);

const noEvidence = await stranger.request('POST', '/api/v1/claims', {
  body: { reportPublicId: found.publicId },
});
ok('claim without evidence rejected 422', noEvidence.status === 422, `got ${noEvidence.status}`);

/* A second, competing claimant — used later to prove approval rejects rivals. */
const rivalRes = await stranger.request('POST', '/api/v1/claims', {
  body: { reportPublicId: found.publicId, evidenceText: 'I think these are mine too — mine have a blue sticker.' },
});
const rival = data(rivalRes.json)?.claim;
ok('a second claimant may file a competing claim', rivalRes.status === 201 && !!rival?.publicId, `got ${rivalRes.status}`);

/* ── 11. Submit + secret-signal verification ───────────────────────────── */
const submitted = await owner.request('POST', `/api/v1/claims/${claim.publicId}/submit`);
ok(
  'POST /claims/:id/submit -> SUBMITTED',
  submitted.status === 200 && data(submitted.json)?.claim?.status === 'SUBMITTED',
  `got ${submitted.status} ${data(submitted.json)?.claim?.status ?? ''}`,
);

const rivalSubmitted = await stranger.request('POST', `/api/v1/claims/${rival.publicId}/submit`);
ok('rival claim submitted', rivalSubmitted.status === 200, `got ${rivalSubmitted.status}`);

const chRes = await owner.request('GET', `/api/v1/claims/${claim.publicId}/challenge`);
const challenge = data(chRes.json)?.challenge;
const questions = challenge?.questions ?? [];
ok('GET /claims/:id/challenge 200', chRes.status === 200, `got ${chRes.status} ${errText(chRes.json)}`);
ok('challenge exposes 2 questions', questions.length === 2, `count=${questions.length}`);
ok('challenge carries attemptsLeft + status', typeof challenge?.attemptsLeft === 'number' && !!challenge?.status, `${challenge?.attemptsLeft}/${challenge?.status}`);
ok(
  'challenge never echoes stored answers',
  !/answerHash|answerSalt|correctAnswer|secretAnswer|"answer"/i.test(JSON.stringify(chRes.json ?? {})),
);

const wrongAnswers = questions.map((q) => ({ signalId: q.id, answer: 'definitely not the right answer' }));
const wrong = await owner.request('POST', `/api/v1/claims/${claim.publicId}/challenge/answer`, {
  body: { answers: wrongAnswers },
});
const wrongResult = data(wrong.json)?.result;
ok('wrong answers are accepted but scored as failed', wrong.status === 200 && wrongResult?.passed === false, `got ${wrong.status} passed=${wrongResult?.passed}`);
ok('a failed attempt consumes one try', wrongResult?.attemptsLeft === 2, `attemptsLeft=${wrongResult?.attemptsLeft}`);
ok('verification error leaks no answer', !/answerHash|answerSalt|correctAnswer/i.test(JSON.stringify(wrong.json ?? {})));

/* The holder may not approve before verification passes. */
const earlyApprove = await finder.request('POST', `/api/v1/claims/${claim.publicId}/decision`, {
  body: { decision: 'APPROVED' },
});
ok('approval blocked before the challenge passes', earlyApprove.status === 400, `got ${earlyApprove.status} ${errText(earlyApprove.json)}`);

const claimantApprove = await owner.request('POST', `/api/v1/claims/${claim.publicId}/decision`, {
  body: { decision: 'APPROVED' },
});
ok('the claimant cannot approve their own claim', claimantApprove.status === 403, `got ${claimantApprove.status}`);

const rightAnswers = questions.map((q) => ({
  signalId: q.id,
  answer: q.id === questions[0].id ? 'Property of A. Nandakumar' : '2',
}));
const right = await owner.request('POST', `/api/v1/claims/${claim.publicId}/challenge/answer`, {
  body: { answers: rightAnswers },
});
const rightResult = data(right.json)?.result;
ok('correct answers pass the challenge', right.status === 200 && rightResult?.passed === true, `got ${right.status} passed=${rightResult?.passed} ${errText(right.json)}`);
ok('challenge status is PASSED', data(right.json)?.challenge?.status === 'PASSED', String(data(right.json)?.challenge?.status));

const claimDetail = await owner.request('GET', `/api/v1/claims/${claim.publicId}`);
const cd = data(claimDetail.json);
ok('GET /claims/:id (claimant) 200', claimDetail.status === 200 && !!cd?.claim, `got ${claimDetail.status}`);
ok('claim detail includes challenge + handover keys', 'challenge' in (cd ?? {}) && 'handover' in (cd ?? {}));

const claimantList = await owner.request('GET', '/api/v1/claims?scope=mine');
ok('claimant lists their claims', claimantList.status === 200 && (data(claimantList.json)?.claims ?? []).length >= 1, `n=${(data(claimantList.json)?.claims ?? []).length}`);

const holderList = await finder.request('GET', '/api/v1/claims?scope=on_reports');
ok('holder lists claims on their reports', holderList.status === 200 && (data(holderList.json)?.claims ?? []).length >= 2, `n=${(data(holderList.json)?.claims ?? []).length}`);

const allList = await stranger.request('GET', '/api/v1/claims?scope=all');
ok('non-staff cannot list every claim', allList.status === 403, `got ${allList.status}`);

/* ── 12. Anonymous masked messaging ────────────────────────────────────── */
const convRes = await finder.request('POST', '/api/v1/conversations', {
  body: { claimPublicId: claim.publicId },
});
const conversation = data(convRes.json)?.conversation;
ok(
  'POST /conversations 201',
  convRes.status === 201 && !!conversation?.id,
  `got ${convRes.status} ${errText(convRes.json)}`,
);

const strangerConv = await stranger.request('POST', '/api/v1/conversations', {
  body: { claimPublicId: claim.publicId },
});
ok('a third party cannot open the conversation', strangerConv.status === 403, `got ${strangerConv.status}`);

if (conversation) {
  const msg = await finder.request('POST', `/api/v1/conversations/${conversation.id}/messages`, {
    body: { body: 'Hi, happy to meet by the library entrance today.' },
  });
  ok('send message 201', msg.status === 201, `got ${msg.status} ${errText(msg.json)}`);
  ok('clean message is not contact-locked', data(msg.json)?.contactSharingLocked === false, String(data(msg.json)?.contactSharingLocked));

  const dirty = await finder.request('POST', `/api/v1/conversations/${conversation.id}/messages`, {
    body: { body: 'Call me any time on +91 98765 43210.' },
  });
  ok('contact-detail message is held', data(dirty.json)?.contactSharingLocked === true, `got ${dirty.status} locked=${data(dirty.json)?.contactSharingLocked}`);

  const thread = await finder.request('GET', `/api/v1/conversations/${conversation.id}/messages`);
  const messages = data(thread.json)?.messages ?? [];
  ok('read thread 200 with both messages', thread.status === 200 && messages.length >= 2, `${messages.length}`);

  const inbox = await owner.request('GET', '/api/v1/conversations');
  ok('owner sees the conversation', inbox.status === 200 && (data(inbox.json)?.conversations ?? []).length >= 1, `n=${(data(inbox.json)?.conversations ?? []).length}`);

  const unread = await owner.request('GET', '/api/v1/conversations/unread-count');
  ok('conversation unread count 200', unread.status === 200 && typeof data(unread.json)?.count === 'number', `count=${data(unread.json)?.count}`);

  const read = await owner.request('POST', `/api/v1/conversations/${conversation.id}/read`);
  ok('mark conversation read 200', read.status === 200 && data(read.json)?.read === true, `got ${read.status}`);

  const afterRead = await owner.request('GET', '/api/v1/conversations/unread-count');
  ok('unread drops to 0 after reading', data(afterRead.json)?.count === 0, `count=${data(afterRead.json)?.count}`);

  const outsider = await stranger.request('GET', `/api/v1/conversations/${conversation.id}/messages`);
  ok('third party cannot read the thread', outsider.status === 403 || outsider.status === 404, `got ${outsider.status}`);
}

/* ── 13. Notifications ─────────────────────────────────────────────────── */
const notifs = await owner.request('GET', '/api/v1/notifications');
const notifList = data(notifs.json)?.notifications ?? [];
ok('GET /notifications 200', notifs.status === 200, `got ${notifs.status}`);
ok('notifications exist after claim activity', notifList.length >= 1, `${notifList.length}`);
ok('unread counter is a number', typeof data(notifs.json)?.unread === 'number', String(data(notifs.json)?.unread));

if (notifList.length) {
  const marked = await owner.request('POST', '/api/v1/notifications/read', {
    body: { ids: [notifList[0].id] },
  });
  ok('mark notification read 200', marked.status === 200 && (data(marked.json)?.updated ?? 0) >= 1, `got ${marked.status} updated=${data(marked.json)?.updated}`);

  const afterMark = await owner.request('GET', '/api/v1/notifications');
  ok('unread counter decreases', (data(afterMark.json)?.unread ?? 0) < (data(notifs.json)?.unread ?? 0), `${data(notifs.json)?.unread} -> ${data(afterMark.json)?.unread}`);

  const badMark = await owner.request('POST', '/api/v1/notifications/read', {
    body: { ids: ['not-a-uuid'] },
  });
  badMark.status === 422 || badMark.status === 400
    ? ok('malformed notification id rejected', true, `got ${badMark.status}`)
    : ok('malformed notification id rejected', false, `got ${badMark.status}`);
}

/* ── 14. Realtime (Server-Sent Events) ──────────────────────────────────── */
// Anonymous access must be refused before a single frame is written.
const anonSse = await fetch(`${BASE}/api/v1/events/stream`, { headers: HDR });
ok('SSE stream rejects anonymous 401', anonSse.status === 401, `got ${anonSse.status}`);
await anonSse.text().catch(() => '');

// Open a real stream as the owner exactly as EventSource would (cookie auth).
const sseCtl = new AbortController();
const sseRes = await fetch(`${BASE}/api/v1/events/stream`, {
  headers: { ...HDR, Cookie: owner.cookieHeader },
  signal: sseCtl.signal,
});
const sseContentType = sseRes.headers.get('content-type') ?? '';
const sseReader = sseRes.body?.getReader();
let sseBuffer = '';
const sseFrames = [];

/** Read frames off the open stream until `predicate` holds or time runs out. */
async function sseReadUntil(predicate, timeoutMs = 5000) {
  const decoder = new TextDecoder();
  const deadline = Date.now() + timeoutMs;
  while (!predicate(sseFrames)) {
    if (Date.now() >= deadline || !sseReader) break;
    // The race resolves at the deadline, so the loop breaks before a second
    // concurrent read() could ever be issued on the same reader.
    const chunk = await Promise.race([
      sseReader.read(),
      new Promise((resolve) =>
        setTimeout(() => resolve({ done: false, value: undefined }), Math.max(1, deadline - Date.now())),
      ),
    ]);
    if (chunk.done) break;
    if (!chunk.value) continue;
    sseBuffer += decoder.decode(chunk.value, { stream: true });
    let sep = sseBuffer.indexOf('\n\n');
    while (sep !== -1) {
      const raw = sseBuffer.slice(0, sep);
      sseBuffer = sseBuffer.slice(sep + 2);
      const frame = {};
      for (const line of raw.split('\n')) {
        if (line.startsWith('event: ')) frame.event = line.slice(7);
        else if (line.startsWith('data: ')) frame.data = line.slice(6);
      }
      if (frame.event || frame.data) sseFrames.push(frame);
      sep = sseBuffer.indexOf('\n\n');
    }
  }
  return sseFrames;
}

ok(
  'SSE stream opens as text/event-stream',
  sseRes.status === 200 && sseContentType.includes('text/event-stream') && !!sseReader,
  `got ${sseRes.status} ${sseContentType}`,
);

await sseReadUntil((f) => f.some((x) => x.event === 'ready'));
const readyFrame = sseFrames.find((f) => f.event === 'ready');
let readyPayload = {};
try {
  readyPayload = JSON.parse(readyFrame?.data ?? '{}');
} catch {
  /* counted as a failure below */
}
ok(
  'SSE sends an immediate ready frame for this user',
  readyPayload.type === 'ready' && readyPayload.userId === ownerReg.user?.id,
  `userId=${readyPayload.userId ?? 'none'} expected=${ownerReg.user?.id ?? 'none'}`,
);

// A real message must wake the open stream — the production publish path.
const liveBody = 'Live update: I can meet at the library entrance at 5 pm.';
const liveMsg = await finder.request('POST', `/api/v1/conversations/${conversation.id}/messages`, {
  body: { body: liveBody },
});
ok('live message sent while the stream is open', liveMsg.status === 201, `got ${liveMsg.status}`);

await sseReadUntil(
  (f) => f.some((x) => x.event === 'message') && f.some((x) => x.event === 'notification'),
);
const msgFrame = sseFrames.find((f) => f.event === 'message');
const notifFrame = sseFrames.find((f) => f.event === 'notification');
let msgPayload = {};
let notifPayload = {};
try {
  msgPayload = JSON.parse(msgFrame?.data ?? '{}');
} catch {
  /* failure surfaces below */
}
try {
  notifPayload = JSON.parse(notifFrame?.data ?? '{}');
} catch {
  /* failure surfaces below */
}
ok(
  'SSE message event carries the conversation id',
  msgPayload?.data?.conversationId === conversation.id,
  `conversationId=${msgPayload?.data?.conversationId ?? 'none'}`,
);
ok(
  'SSE notification event carries kind and link only',
  notifPayload?.data?.kind === 'message_received' &&
    notifPayload?.data?.link === `/messages/${conversation.id}`,
  `kind=${notifPayload?.data?.kind ?? 'none'}`,
);
ok(
  'SSE frames never carry the message body',
  !(msgFrame?.data ?? '').includes(liveBody) && !(notifFrame?.data ?? '').includes(liveBody),
  'body absent from both frames',
);

sseCtl.abort();

/* ── 15. QR return tags ────────────────────────────────────────────────── */
const tagRes = await finder.request('POST', '/api/v1/qr/tags', {
  body: { purpose: 'label', reportPublicId: found.publicId },
});
const created = data(tagRes.json);
const tag = created?.tag;
ok('POST /qr/tags 201', tagRes.status === 201 && !!tag?.publicId, `got ${tagRes.status} ${errText(tagRes.json)}`);
ok(
  'QR creation returns a PNG data URL',
  typeof created?.pngDataUrl === 'string' && created.pngDataUrl.startsWith('data:image/png'),
  String(created?.pngDataUrl ?? '').slice(0, 32),
);
ok('QR creation returns a scannable url', typeof created?.url === 'string' && created.url.includes(tag?.publicId ?? '@@'), String(created?.url));

const badTag = await finder.request('POST', '/api/v1/qr/tags', { body: { purpose: 'banana' } });
ok('invalid QR purpose rejected 422', badTag.status === 422, `got ${badTag.status}`);

if (tag) {
  const scan = await owner.request('POST', `/api/v1/qr/${tag.publicId}/scan`);
  ok('POST /qr/:id/scan 200', scan.status === 200, `got ${scan.status} ${errText(scan.json)}`);
  ok('scan response carries a message for the finder', typeof data(scan.json)?.message === 'string', String(data(scan.json)?.message ?? '').slice(0, 60));

  const tags = await finder.request('GET', '/api/v1/qr/tags');
  const mine = (data(tags.json)?.tags ?? []).find((t) => t.publicId === tag.publicId);
  ok('scan count incremented', (mine?.scanCount ?? 0) >= 1, String(mine?.scanCount));

  const landing = await call('GET', `/api/v1/qr/${tag.publicId}`);
  ok('public QR landing 200', landing.status === 200, `got ${landing.status} ${errText(landing.json)}`);

  const strangerTags = await stranger.request('GET', '/api/v1/qr/tags');
  ok('users only see their own tags', strangerTags.status === 200 && (data(strangerTags.json)?.tags ?? []).every((t) => t.publicId !== tag.publicId), `n=${(data(strangerTags.json)?.tags ?? []).length}`);

  const revoke = await stranger.request('POST', `/api/v1/qr/tags/${tag.publicId}/revoke`);
  ok('a stranger cannot revoke someone else tag', revoke.status >= 400 && revoke.status < 500, `got ${revoke.status}`);

  const revokeMine = await finder.request('POST', `/api/v1/qr/tags/${tag.publicId}/revoke`);
  ok('revoke tag 200 REVOKED', revokeMine.status === 200 && data(revokeMine.json)?.tag?.status === 'REVOKED', `got ${revokeMine.status} ${data(revokeMine.json)?.tag?.status}`);

  const scanAfter = await owner.request('POST', `/api/v1/qr/${tag.publicId}/scan`);
  ok('revoked tag refuses scans', scanAfter.status >= 400, `got ${scanAfter.status}`);

  const landingAfter = await call('GET', `/api/v1/qr/${tag.publicId}`);
  ok('revoked tag landing is gone', landingAfter.status === 404, `got ${landingAfter.status}`);
}

/* ── 16. Decision + OTP handover ───────────────────────────────────────── */
const approve = await finder.request('POST', `/api/v1/claims/${claim.publicId}/decision`, {
  body: { decision: 'APPROVED', reason: 'Secret signals matched, evidence is consistent.' },
});
const approved = data(approve.json);
ok(
  'report holder approves the claim',
  approve.status === 200 && approved?.claim?.status === 'APPROVED',
  `got ${approve.status} status=${approved?.claim?.status ?? ''} ${errText(approve.json)}`,
);
ok('approving rejects the competing claim', approved?.otherClaimsRejected === 1, String(approved?.otherClaimsRejected));

const rivalAfter = await stranger.request('GET', `/api/v1/claims/${rival.publicId}`);
ok('competing claim is now REJECTED', data(rivalAfter.json)?.claim?.status === 'REJECTED', String(data(rivalAfter.json)?.claim?.status));

const reportAfterApprove = await finder.request('GET', `/api/v1/reports/${found.publicId}`);
ok('report moves to CLAIM_APPROVED', data(reportAfterApprove.json)?.report?.status === 'CLAIM_APPROVED', String(data(reportAfterApprove.json)?.report?.status));

const hRes = await finder.request('POST', '/api/v1/handovers', {
  body: { claimPublicId: claim.publicId },
});
const handover = data(hRes.json)?.handover;
const code = handover?.code;
ok('POST /handovers 201', hRes.status === 201 && !!handover?.publicId, `got ${hRes.status} ${errText(hRes.json)}`);
ok('code returned only on creation', typeof code === 'string' && code.length === 8, String(code));

const secondHandover = await owner.request('POST', '/api/v1/handovers', {
  body: { claimPublicId: claim.publicId },
});
ok('only one open handover at a time', secondHandover.status >= 400 && secondHandover.status < 500, `got ${secondHandover.status}`);

if (handover && code) {
  const get = await owner.request('GET', `/api/v1/handovers/${handover.publicId}`);
  ok(
    'GET /handovers/:id hides the code',
    get.status === 200 && !JSON.stringify(get.json).includes(code),
    `got ${get.status}`,
  );
  ok('handover reports remaining attempts', typeof data(get.json)?.handover?.attemptsLeft === 'number', String(data(get.json)?.handover?.attemptsLeft));

  const badConfirm = await owner.request('POST', `/api/v1/handovers/${handover.publicId}/confirm`, {
    body: { code: 'ZZZZZZZZ' },
  });
  ok('wrong OTP rejected', badConfirm.status >= 400 && badConfirm.status < 500, `got ${badConfirm.status} ${errText(badConfirm.json)}`);

  const shortCode = await owner.request('POST', `/api/v1/handovers/${handover.publicId}/confirm`, {
    body: { code: 'ABC' },
  });
  ok('malformed OTP rejected 422', shortCode.status === 422, `got ${shortCode.status}`);

  const h1 = await finder.request('POST', `/api/v1/handovers/${handover.publicId}/confirm`, {
    body: { code, meetingPlace: 'Central Library entrance' },
  });
  ok('holder confirms handover', h1.status === 200 && data(h1.json)?.completed === false, `got ${h1.status} completed=${data(h1.json)?.completed}`);
  ok('handover awaits the second party', data(h1.json)?.handover?.status === 'AWAITING_CONFIRMATION', String(data(h1.json)?.handover?.status));

  const h1again = await finder.request('POST', `/api/v1/handovers/${handover.publicId}/confirm`, {
    body: { code },
  });
  ok('the same party cannot confirm twice', h1again.status >= 400 && h1again.status < 500, `got ${h1again.status}`);

  const h2 = await owner.request('POST', `/api/v1/handovers/${handover.publicId}/confirm`, {
    body: { code },
  });
  ok('claimant confirms handover', h2.status === 200, `got ${h2.status} ${errText(h2.json)}`);
  ok('both confirmations complete it', data(h2.json)?.completed === true && data(h2.json)?.handover?.status === 'COMPLETED', `completed=${data(h2.json)?.completed} status=${data(h2.json)?.handover?.status}`);

  const after = await owner.request('GET', `/api/v1/claims/${claim.publicId}`);
  ok('claim closed after handover', data(after.json)?.claim?.status === 'CLOSED', String(data(after.json)?.claim?.status));

  const reportAfter = await owner.request('GET', `/api/v1/reports/${found.publicId}`);
  ok('report marked RECOVERED', data(reportAfter.json)?.report?.status === 'RECOVERED', String(data(reportAfter.json)?.report?.status));
  ok('recovered timestamp is set', !!data(reportAfter.json)?.report?.recoveredAt, String(data(reportAfter.json)?.report?.recoveredAt));

  const replay = await finder.request('POST', `/api/v1/handovers/${handover.publicId}/confirm`, {
    body: { code },
  });
  ok('completed handover is idempotent (no state change)', replay.status === 200 && data(replay.json)?.handover?.status === 'COMPLETED', `got ${replay.status}`);

  const history = await finder.request('GET', `/api/v1/reports/${found.publicId}/history`);
  const hist = data(history.json)?.history ?? [];
  ok('report history records the whole journey', history.status === 200 && hist.length >= 4, `entries=${hist.length}`);
}

/* ── 17. Report lifecycle + authorisation ──────────────────────────────── */
const mineReports = await owner.request('GET', '/api/v1/reports?mine=true');
ok(
  'my reports list',
  mineReports.status === 200 && (data(mineReports.json)?.reports ?? []).length >= 1,
  `${(data(mineReports.json)?.reports ?? []).length}`,
);

const detail = await owner.request('GET', `/api/v1/reports/${lost.publicId}`);
const dv = data(detail.json);
ok('GET /reports/:id 200', detail.status === 200 && !!dv?.report, `got ${detail.status}`);
ok('report detail carries isOwner/saved/allowedNext', dv?.isOwner === true && typeof dv?.saved === 'boolean' && Array.isArray(dv?.allowedNext), `allowedNext=${(dv?.allowedNext ?? []).join(',')}`);

const patch = await owner.request('PATCH', `/api/v1/reports/${lost.publicId}`, {
  body: { description: 'Updated: the case also contains a short USB-C cable and a bus ticket.' },
});
ok('PATCH /reports/:id 200', patch.status === 200, `got ${patch.status} ${errText(patch.json)}`);

const historyLost = await owner.request('GET', `/api/v1/reports/${lost.publicId}/history`);
ok('report history 200', historyLost.status === 200, `got ${historyLost.status}`);

const save = await stranger.request('POST', `/api/v1/reports/${lost.publicId}/save`);
ok('save a report 200', save.status === 200, `got ${save.status} ${errText(save.json)}`);
const savedList = await stranger.request('GET', '/api/v1/reports?saved=true');
ok('saved list contains the report', savedList.status === 200 && (data(savedList.json)?.reports ?? []).some((r) => r.publicId === lost.publicId), `n=${(data(savedList.json)?.reports ?? []).length}`);
const unsave = await stranger.request('DELETE', `/api/v1/reports/${lost.publicId}/save`);
ok('unsave a report 200', unsave.status === 200, `got ${unsave.status}`);

const anon = await call('GET', `/api/v1/reports/${lost.publicId}`);
ok('anonymous report view works', anon.status === 200, `got ${anon.status}`);

const anonList = await call('GET', '/api/v1/reports');
ok('anonymous report list works', anonList.status === 200, `got ${anonList.status}`);

const strangerPatch = await stranger.request('PATCH', `/api/v1/reports/${lost.publicId}`, {
  body: { title: 'hijacked title attempt' },
});
ok('stranger cannot edit report', strangerPatch.status === 403, `got ${strangerPatch.status}`);

const csrfless = await fetch(BASE + `/api/v1/reports/${lost.publicId}`, {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json', Cookie: owner.cookieHeader },
  body: JSON.stringify({ title: 'no csrf header' }),
});
ok('PATCH without X-Requested-With rejected', csrfless.status === 403, `got ${csrfless.status}`);

const notFound = await owner.request('GET', '/api/v1/reports/rep_doesnotexist');
ok('unknown report 404', notFound.status === 404, `got ${notFound.status}`);

const malformed = await fetch(BASE + '/api/v1/reports', {
  method: 'POST',
  headers: { ...HDR, 'Content-Type': 'application/json', Cookie: owner.cookieHeader },
  body: '{ this is not json',
});
ok('malformed JSON 400 not 500', malformed.status === 400, `got ${malformed.status}`);

/* ── 18. Admin ─────────────────────────────────────────────────────────── */
const overview = await admin.request('GET', '/api/v1/admin/overview');
ok('admin overview 200', overview.status === 200 && !!data(overview.json), `got ${overview.status}`);

const analytics = await admin.request('GET', '/api/v1/admin/analytics');
ok('admin analytics 200', analytics.status === 200 && !!data(analytics.json), `got ${analytics.status}`);

const nonAdmin = await owner.request('GET', '/api/v1/admin/overview');
ok('non-admin blocked from admin 403', nonAdmin.status === 403, `got ${nonAdmin.status}`);

const settings = await admin.request('GET', '/api/v1/admin/settings');
const settingMap = data(settings.json)?.settings ?? {};
ok('admin settings 200 with 5 keys', settings.status === 200 && Object.keys(settingMap).length === 5, `got ${settings.status} n=${Object.keys(settingMap).length}`);

const upd = await admin.request('PUT', '/api/v1/admin/settings', {
  body: { key: 'match_threshold', value: 60 },
});
ok('update setting 200', upd.status === 200 && data(upd.json)?.setting?.value === 60, `got ${upd.status} value=${data(upd.json)?.setting?.value} ${errText(upd.json)}`);

const bad = await admin.request('PUT', '/api/v1/admin/settings', {
  body: { key: 'match_threshold', value: 999 },
});
ok('out-of-range setting rejected', bad.status === 422, `got ${bad.status}`);

const badKey = await admin.request('PUT', '/api/v1/admin/settings', {
  body: { key: 'not_a_real_key', value: 'x' },
});
ok('unknown setting key rejected', badKey.status === 422, `got ${badKey.status}`);

const restore = await admin.request('PUT', '/api/v1/admin/settings', {
  body: { key: 'match_threshold', value: 55 },
});
ok('setting restored', restore.status === 200, `got ${restore.status}`);

const users = await admin.request('GET', '/api/v1/admin/users');
ok('admin users list 200', users.status === 200, `got ${users.status}`);

const audit = await admin.request('GET', '/api/v1/admin/audit');
ok('admin audit log 200', audit.status === 200, `got ${audit.status}`);

const adminReports = await admin.request('GET', '/api/v1/admin/reports');
ok('admin reports list 200', adminReports.status === 200, `got ${adminReports.status}`);

const adminClaims = await admin.request('GET', '/api/v1/admin/claims');
ok('admin claims list 200', adminClaims.status === 200, `got ${adminClaims.status}`);

const disputes = await admin.request('GET', '/api/v1/admin/disputes');
ok('admin disputes list 200', disputes.status === 200, `got ${disputes.status}`);

const flags = await admin.request('GET', '/api/v1/admin/flags');
ok('admin flags list 200', flags.status === 200, `got ${flags.status}`);

const abuse = await admin.request('GET', '/api/v1/admin/abuse');
ok('admin abuse list 200', abuse.status === 200, `got ${abuse.status}`);

/* Chain of custody (campus custody log). */
const custodyRes = await admin.request('POST', '/api/v1/admin/custody', {
  body: {
    reportPublicId: lost.publicId,
    holderLabel: 'Northfield Campus security desk',
    state: 'RECEIVED',
    conditionNote: 'Sealed bag, contents listed on intake sheet 4471.',
  },
});
const custody = data(custodyRes.json)?.record;
ok('POST /admin/custody 201', custodyRes.status === 201 && !!custody?.id, `got ${custodyRes.status} ${errText(custodyRes.json)}`);

const custodyList = await admin.request('GET', '/api/v1/admin/custody');
ok(
  'custody log lists the record',
  custodyList.status === 200 && (data(custodyList.json)?.records ?? []).some((r) => r.id === custody?.id),
  `n=${(data(custodyList.json)?.records ?? []).length}`,
);

if (custody?.id) {
  const patchCustody = await admin.request('PATCH', `/api/v1/admin/custody/${custody.id}`, {
    body: { state: 'TRANSFERRED', holderLabel: 'Campus lost-property office' },
  });
  ok('PATCH /admin/custody/:id 200', patchCustody.status === 200 && data(patchCustody.json)?.record?.state === 'TRANSFERRED', `got ${patchCustody.status} ${errText(patchCustody.json)}`);
}

/* Moderation (last: `hide` would change the report's state). */
const moderation = await admin.request('POST', `/api/v1/admin/reports/${lost.publicId}/moderate`, {
  body: { action: 'feature', reason: 'well described listing' },
});
ok('moderation action 200', moderation.status === 200, `got ${moderation.status} ${errText(moderation.json)}`);

const badModeration = await admin.request('POST', `/api/v1/admin/reports/${lost.publicId}/moderate`, {
  body: { action: 'hide' },
});
ok('hide without reason rejected', badModeration.status >= 400 && badModeration.status < 500, `got ${badModeration.status}`);

const strangerModeration = await owner.request('POST', `/api/v1/admin/reports/${lost.publicId}/moderate`, {
  body: { action: 'hide', reason: 'not allowed' },
});
ok('non-admin cannot moderate', strangerModeration.status === 403, `got ${strangerModeration.status}`);

/* ── 19. Rate limiting is armed ────────────────────────────────────────── */
let limited = false;
for (let i = 0; i < 60; i += 1) {
  const r = await call('POST', '/api/v1/auth/login', {
    body: { email: 'nobody@nowhere.test', password: 'x' },
  });
  if (r.status === 429) {
    limited = true;
    break;
  }
}
ok('auth rate limiter returns 429', limited);

/* ── Summary ───────────────────────────────────────────────────────────── */
console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`} — ${step} checks`);
process.exit(failures === 0 ? 0 : 1);
