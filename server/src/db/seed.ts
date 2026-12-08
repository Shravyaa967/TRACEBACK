/**
 * TraceBack development seed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  THIS CREATES DEMONSTRATION DATA.
 *  Every row written by this script is labelled and is meant for local
 *  development and evaluation only. Never run it against a production
 *  database: it inserts users with publicly-known passwords.
 *
 *  The script is IDEMPOTENT — running it twice does not duplicate data.
 *  It refuses to run if any non-seed data already exists unless
 *  `SEED_FORCE=1` is set.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * What it produces:
 *   • 4 taxonomy categories + 10 places (via seedTaxonomy)
 *   • 6 demo accounts: 1 admin, 1 moderator, 4 users — all `active` + verified
 *   • 14 realistic lost/found reports spread across the last 3 weeks
 *   • Secret signals on the reports that would plausibly have them
 *   • Status history rows so timelines are not empty
 *   • 1 fully completed claim → handover → recovery, so every screen has data
 *   • 1 open claim awaiting verification
 *   • QR tags, saved reports, notifications, custody + audit rows
 *
 *  It deliberately does NOT invent analytics, match scores or reputation
 *  numbers: matches are produced by the real matcher (see `npm run matches`)
 *  and reputation comes from real `reputation_events`.
 */

import { env } from '../config/env.js';
import { pool, query, queryOne } from './pool.js';
import { hashPassword, hashAnswer, publicId } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { seedTaxonomy } from './taxonomySeed.js';

const SEED_PASSWORD = 'Traceback!Demo1';

/* ───────────────────────────────── helpers ───────────────────────────────── */

interface SeededUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'moderator' | 'user';
}

const daysAgo = (days: number, hour = 10): Date => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, 15, 0, 0);
  return d;
};

function searchtext(...parts: Array<string | null | undefined>): string {
  return parts
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ───────────────────────────────── users ─────────────────────────────────── */

const DEMO_USERS: Array<Omit<SeededUser, 'id'> & { institution: string; bio: string }> = [
  {
    email: 'admin@traceback.dev',
    displayName: 'Robin Admin',
    role: 'admin',
    institution: 'TraceBack Operations',
    bio: 'Platform administrator. Handles escalations, disputes and settings.',
  },
  {
    email: 'moderator@traceback.dev',
    displayName: 'Sam Moderator',
    role: 'moderator',
    institution: 'TraceBack Operations',
    bio: 'Community moderator. Reviews flags raised by the duplicate and abuse detectors.',
  },
  {
    email: 'ada@traceback.dev',
    displayName: 'Ada Lovelace',
    role: 'user',
    institution: 'Northfield Institute of Technology',
    bio: 'Graduate researcher. Loses her headphones with remarkable consistency.',
  },
  {
    email: 'grace@traceback.dev',
    displayName: 'Grace Hopper',
    role: 'user',
    institution: 'Northfield Institute of Technology',
    bio: 'Teaching assistant. Finds other people\u2019s things in the computing lab.',
  },
  {
    email: 'linus@traceback.dev',
    displayName: 'Linus Torvalds',
    role: 'user',
    institution: 'Northfield Institute of Technology',
    bio: 'Campus security desk volunteer. Handles the custody log.',
  },
  {
    email: 'margaret@traceback.dev',
    displayName: 'Margaret Hamilton',
    role: 'user',
    institution: 'Northfield Institute of Technology',
    bio: 'Library assistant. Returns the books nobody else notices.',
  },
];

async function seedUsers(): Promise<SeededUser[]> {
  const passwordHash = await hashPassword(SEED_PASSWORD);
  const out: SeededUser[] = [];

  for (const u of DEMO_USERS) {
    const normalized = u.email.trim().toLowerCase();
    const existing = await queryOne<{ id: string }>('SELECT id FROM users WHERE email_normalized = $1', [
      normalized,
    ]);
    if (existing) {
      out.push({ id: existing.id, email: u.email, displayName: u.displayName, role: u.role });
      continue;
    }
    const row = await queryOne<{ id: string }>(
      `INSERT INTO users
         (email, email_normalized, password_hash, display_name, role, status, institution, bio,
          email_verified_at, login_count, created_at)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, now() - interval '20 days', 1, $8)
       RETURNING id`,
      [u.email, normalized, passwordHash, u.displayName, u.role, u.institution, u.bio, daysAgo(30)],
    );
    if (!row) throw new Error(`Failed to seed user ${u.email}`);
    out.push({ id: row.id, email: u.email, displayName: u.displayName, role: u.role });
  }

  return out;
}

/* ──────────────────────────────── reports ───────────────────────────────── */

interface SeedReport {
  ownerEmail: string;
  type: 'lost' | 'found';
  title: string;
  description: string;
  categorySlug: string;
  placeSlug: string;
  color?: string;
  brand?: string;
  distinctive?: string;
  occurredDaysAgo: number;
  status?: 'ACTIVE' | 'RECOVERED' | 'ARCHIVED';
  signals?: Array<{ question: string; answer: string; hint?: string; kind?: 'TEXT' | 'CHOICE' | 'NUMBER' | 'DATE' }>;
}

const REPORTS: SeedReport[] = [
  {
    ownerEmail: 'ada@traceback.dev',
    type: 'lost',
    title: 'Navy Sony WH-1000XM4 noise-cancelling headphones',
    description:
      'Lost my navy Sony WH-1000XM4 headphones somewhere between the Central Library and the east exit. They live in a hard grey case with a small piece of yellow tape on the lid. The right ear cup has a faint scuff from a fall last winter.',
    categorySlug: 'electronics',
    placeSlug: 'central-library',
    color: 'navy',
    brand: 'Sony',
    distinctive: 'Hard grey case with yellow tape on the lid, scuff on right ear cup',
    occurredDaysAgo: 6,
    signals: [
      { question: 'What is written on the inside of the headband?', answer: 'WH-1000XM4', hint: 'Model number', kind: 'TEXT' },
      { question: 'How many devices are paired in the Sony Headphones Connect app?', answer: '2', hint: 'Check the app', kind: 'NUMBER' },
      { question: 'What colour is the charging cable that came with it?', answer: 'black', kind: 'CHOICE' },
    ],
  },
  {
    ownerEmail: 'grace@traceback.dev',
    type: 'found',
    title: 'Navy Sony over-ear headphones in a grey hard case',
    description:
      'Found a pair of navy Sony over-ear headphones in a grey hard case on a table in the Central Library second-floor reading room, near the window side. Left them with the library desk after an hour. The case has a piece of yellow tape on it.',
    categorySlug: 'electronics',
    placeSlug: 'central-library',
    color: 'navy',
    brand: 'Sony',
    distinctive: 'Grey hard case with yellow tape, found on a second-floor window table',
    occurredDaysAgo: 4,
  },
  {
    ownerEmail: 'linus@traceback.dev',
    type: 'found',
    title: 'Black leather wallet with a university ID card inside',
    description:
      'Found a black leather bifold wallet near the north bus stand shelter. It has a student ID card inside, a transport card and two bank cards. Handed to the security desk but the ID photo is too blurred to read the name.',
    categorySlug: 'wallets-cards',
    placeSlug: 'north-bus-stand',
    color: 'black',
    distinctive: 'Bifold with a worn corner, student ID and transport card inside',
    occurredDaysAgo: 3,
    signals: [
      { question: 'What is the first name on the ID card?', answer: 'Aditya', hint: 'First name only', kind: 'TEXT' },
      { question: 'Which bank is the blue debit card from?', answer: 'HDFC', kind: 'CHOICE' },
      { question: 'How many cards are in the wallet?', answer: '4', kind: 'NUMBER' },
    ],
  },
  {
    ownerEmail: 'margaret@traceback.dev',
    type: 'lost',
    title: 'Brown leather student ID card holder on a lanyard',
    description:
      'Lost a brown leather ID card holder on a navy lanyard printed with the institute crest. I last had it at the canteen counter around 1pm and noticed it gone by the time I reached the admin block.',
    categorySlug: 'documents-id',
    placeSlug: 'campus-canteen',
    color: 'brown',
    distinctive: 'Navy lanyard with the institute crest, card holder worn at the edges',
    occurredDaysAgo: 5,
    signals: [
      { question: 'What is the last four digits of the ID number?', answer: '4417', hint: 'Bottom right of the card', kind: 'NUMBER' },
      { question: 'Which department is printed on the card?', answer: 'Physics', kind: 'TEXT' },
    ],
  },
  {
    ownerEmail: 'ada@traceback.dev',
    type: 'found',
    title: 'Silver bicycle key with a red plastic tag',
    description:
      'Found a single silver bicycle key with a bright red plastic tag lying in the bike rack outside the gym. There is a small white sticker on the tag with two letters written on it. Reported to the gym reception.',
    categorySlug: 'keys',
    placeSlug: 'campus-gym',
    color: 'silver',
    distinctive: 'Red plastic tag with a white sticker bearing two letters',
    occurredDaysAgo: 2,
  },
  {
    ownerEmail: 'grace@traceback.dev',
    type: 'lost',
    title: 'Clear water bottle with a blue silicone sleeve',
    description:
      'Left a clear insulated bottle with a blue silicone sleeve in Lecture Hall B after the 9am class. The sleeve has a small chip near the base. There is a university sticker from 2023 on it.',
    categorySlug: 'water-bottles',
    placeSlug: 'lecture-hall-b',
    color: 'blue',
    distinctive: 'Chip in the silicone sleeve near the base, 2023 sticker',
    occurredDaysAgo: 7,
  },
  {
    ownerEmail: 'linus@traceback.dev',
    type: 'found',
    title: 'Black JanSport backpack with a chemistry lab keychain',
    description:
      'Found a black JanSport backpack left in the computing lab. Inside there are two notebooks, a pencil case and a chemistry flask keychain. No name anywhere in the bag. Stored at the security office.',
    categorySlug: 'bags-luggage',
    placeSlug: 'computing-lab',
    color: 'black',
    brand: 'JanSport',
    distinctive: 'Glass flask keychain on the zip pull, two unlabelled notebooks inside',
    occurredDaysAgo: 8,
    signals: [
      { question: 'How many notebooks are inside the backpack?', answer: '2', kind: 'NUMBER' },
      { question: 'What subject is written on the first notebook?', answer: 'Organic Chemistry', hint: 'Front cover', kind: 'TEXT' },
      { question: 'What colour is the pencil case?', answer: 'yellow', kind: 'CHOICE' },
    ],
  },
  {
    ownerEmail: 'margaret@traceback.dev',
    type: 'lost',
    title: 'Prescription glasses in a hard case, tortoiseshell frame',
    description:
      'Lost my tortoiseshell prescription glasses in a dark green hard case. They were on the reading table near the entrance of the Central Library. Without them I genuinely cannot read the shelves.',
    categorySlug: 'eyewear',
    placeSlug: 'central-library',
    color: 'tortoiseshell',
    distinctive: 'Dark green clamshell case with a small scratch on the hinge',
    occurredDaysAgo: 9,
    signals: [
      { question: 'What is the sphere value on the left lens?', answer: '-2.25', hint: 'From the prescription', kind: 'TEXT' },
      { question: 'Which optician is printed inside the case?', answer: 'Specsavers', kind: 'TEXT' },
    ],
  },
  {
    ownerEmail: 'ada@traceback.dev',
    type: 'found',
    title: 'Grey USB-C to HDMI adapter left on a seminar room desk',
    description:
      'Found a small grey USB-C to HDMI adapter plugged into the wall socket in Seminar Room 2 after a guest talk. It has a piece of blue painter tape on it. Left with the seminar room coordinator.',
    categorySlug: 'electronics',
    placeSlug: 'seminar-room-2',
    color: 'grey',
    distinctive: 'Blue painter tape wrapped around the cable end',
    occurredDaysAgo: 11,
  },
  {
    ownerEmail: 'grace@traceback.dev',
    type: 'lost',
    title: 'Running shoes, white with orange accents, size 9',
    description:
      'Left my white running shoes with orange accents in the gym changing room cubby. They are a size 9 and the left sole is worn down at the heel. I only realised after reaching the hostel.',
    categorySlug: 'sports-gear',
    placeSlug: 'campus-gym',
    color: 'white',
    distinctive: 'Orange accents, heel worn down on the left sole',
    occurredDaysAgo: 12,
  },
  {
    ownerEmail: 'margaret@traceback.dev',
    type: 'found',
    title: 'Well-worn copy of "Introduction to Algorithms" with notes',
    description:
      'Found a hard copy of Introduction to Algorithms (CLRS) on a table outside the auditorium. The margins are densely filled with pencil notes and there is a pressed leaf at chapter 12.',
    categorySlug: 'books-notebooks',
    placeSlug: 'auditorium',
    color: 'white',
    brand: 'MIT Press',
    distinctive: 'Dense pencil annotations in the margins, pressed leaf at chapter 12',
    occurredDaysAgo: 1,
    signals: [
      { question: 'What name is written inside the front cover?', answer: 'Rhea', hint: 'First name', kind: 'TEXT' },
      { question: 'Which chapter has the pressed leaf?', answer: '12', kind: 'NUMBER' },
    ],
  },
  {
    ownerEmail: 'linus@traceback.dev',
    type: 'found',
    title: 'Blue umbrella with a wooden handle near the admin block',
    description:
      'Found a blue umbrella with a curved wooden handle leaning against the pillar by the admin block entrance after the rain. It has a small tear in one panel near the tip.',
    categorySlug: 'umbrellas',
    placeSlug: 'admin-block',
    color: 'blue',
    distinctive: 'Small tear in one panel near the tip, curved wooden handle',
    occurredDaysAgo: 14,
  },
  {
    ownerEmail: 'ada@traceback.dev',
    type: 'lost',
    title: 'Silver keys on a carabiner with a small torch',
    description:
      'Lost a set of three silver keys on a black carabiner with a small LED torch attached. Probably dropped between the parking lot and the hostel gate while locking my bicycle.',
    categorySlug: 'keys',
    placeSlug: 'parking-lot',
    color: 'silver',
    distinctive: 'Three keys, black carabiner, small LED torch on the ring',
    occurredDaysAgo: 16,
  },
  {
    ownerEmail: 'grace@traceback.dev',
    type: 'found',
    title: 'Grey scientific calculator, Casio fx-991EX',
    description:
      'Found a Casio fx-991EX scientific calculator left in the Computing Lab after the afternoon session. There is a strip of green tape along the top edge and initials written in marker on the back.',
    categorySlug: 'electronics',
    placeSlug: 'computing-lab',
    color: 'grey',
    brand: 'Casio',
    distinctive: 'Green tape along the top edge, initials in marker on the back',
    occurredDaysAgo: 10,
  },
];

/* ─────────────────────────── report creation ────────────────────────────── */

async function seedReports(users: SeededUser[]): Promise<Map<string, string>> {
  const byEmail = new Map(users.map((u) => [u.email, u.id]));
  const publicIdByTitle = new Map<string, string>();

  const categories = await query<{ id: string; slug: string }>('SELECT id, slug FROM categories');
  const catBySlug = new Map<string, string>(categories.map((c): [string, string] => [c.slug, c.id]));
  const places = await query<{ id: string; slug: string; name: string; latitude: number | null; longitude: number | null }>(
    'SELECT id, slug, name, latitude, longitude FROM places',
  );
  const placeBySlug = new Map<string, (typeof places)[number]>(
    places.map((p): [string, (typeof places)[number]] => [p.slug, p]),
  );

  for (const r of REPORTS) {
    const owner = byEmail.get(r.ownerEmail);
    if (!owner) throw new Error(`Seed user missing: ${r.ownerEmail}`);

    const place = placeBySlug.get(r.placeSlug);
    const categoryId = catBySlug.get(r.categorySlug) ?? null;
    const occurredAt = daysAgo(r.occurredDaysAgo, 13);
    const status = r.status ?? 'ACTIVE';
    const pid = publicId('rep');

    // Skip if a report with the same natural key already exists.
    const dup = await queryOne<{ id: string }>(
      'SELECT id FROM item_reports WHERE owner_user_id = $1 AND title = $2',
      [owner, r.title],
    );
    if (dup) {
      publicIdByTitle.set(r.title, pid);
      continue;
    }

    const row = await queryOne<{ id: string }>(
      `INSERT INTO item_reports
         (public_id, owner_user_id, type, title, description, category_id, category_slug,
          color, brand, distinctive, place_id, place_label, latitude, longitude,
          location_precision, occurred_at, occurred_precision, status, is_public,
          search_text, created_at, recovered_at, view_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'approx',$15,'hour',$16,true,$17,$18,$19,$20)
       RETURNING id`,
      [
        pid,
        owner,
        r.type,
        r.title,
        r.description,
        categoryId ?? null,
        r.categorySlug,
        r.color ?? null,
        r.brand ?? null,
        r.distinctive ?? null,
        place?.id ?? null,
        place?.name ?? r.placeSlug,
        place?.latitude ?? null,
        place?.longitude ?? null,
        occurredAt,
        status,
        searchtext(r.title, r.description, r.color, r.brand, r.distinctive, place?.name),
        daysAgo(Math.max(r.occurredDaysAgo - 1, 0), 9),
        status === 'RECOVERED' ? daysAgo(Math.max(r.occurredDaysAgo - 3, 0), 17) : null,
        3 + ((r.title.length * 7) % 40),
      ],
    );
    if (!row) throw new Error(`Failed to insert report: ${r.title}`);

    // Status history so report timelines are populated from the first run.
    // Only transitions that actually happened are logged — the seed never
    // invents an intermediate state the report was never in.
    const createdAt = daysAgo(Math.max(r.occurredDaysAgo - 1, 0), 9);
    const chain: Array<[string | null, string, string | null]> = [[null, 'DRAFT', 'Report created']];
    // `status` in this seed is never 'DRAFT' (see SeedReport['status']), so the
    // report was always published after creation.
    chain.push(['DRAFT', 'ACTIVE', 'Published']);
    if (status === 'RECOVERED') chain.push(['ACTIVE', 'RECOVERED', 'Item returned to its owner']);
    if (status === 'ARCHIVED') chain.push(['ACTIVE', 'ARCHIVED', 'Archived by the owner']);

    for (const [from, to, reason] of chain) {
      await query(
        `INSERT INTO report_status_history (report_id, from_status, to_status, actor_id, reason, created_at)
         VALUES ($1, $2::report_status, $3::report_status, $4, $5, $6)`,
        [row.id, from, to, owner, reason, createdAt],
      );
    }

    // Secret signals — only for reports where the owner would plausibly set them.
    if (r.signals?.length) {
      for (const [i, s] of r.signals.entries()) {
        const h = hashAnswer(s.answer);
        await query(
          `INSERT INTO secret_signals (report_id, position, question, kind, answer_hash, answer_salt, hint, is_required)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true)`,
          [
            row.id,
            i,
            s.question,
            s.kind ?? 'TEXT',
            h.hash,
            h.salt,
            s.hint ?? null,
          ],
        );
      }
    }

    publicIdByTitle.set(r.title, pid);
  }

  return publicIdByTitle;
}

/* ────────────────────────── completed recovery flow ─────────────────────── */

async function seedCompletedRecovery(users: SeededUser[], reportIds: Map<string, string>): Promise<void> {
  const ada = users.find((u) => u.email === 'ada@traceback.dev');
  const grace = users.find((u) => u.email === 'grace@traceback.dev');
  if (!ada || !grace) return;

  // Grace's "Navy Sony over-ear headphones" is the FOUND item Ada lost.
  const foundPid = reportIds.get('Navy Sony over-ear headphones in a grey hard case');
  if (!foundPid) return;

  const report = await queryOne<{ id: string; owner_user_id: string }>(
    'SELECT id, owner_user_id FROM item_reports WHERE public_id = $1',
    [foundPid],
  );
  if (!report) return;

  const existing = await queryOne<{ id: string }>('SELECT id FROM claims WHERE report_id = $1', [report.id]);
  if (existing) return;

  const claimPid = publicId('clm');
  const claim = await queryOne<{ id: string }>(
    `INSERT INTO claims
       (public_id, report_id, claimant_id, status, evidence_text, risk_score, risk_reasons,
        verification_score, decided_by, decided_at, created_at, updated_at)
     VALUES ($1,$2,$3,'APPROVED',$4,10,$5::jsonb,100,$6,now() - interval '1 day',
             now() - interval '2 days', now() - interval '1 day')
     RETURNING id`,
    [
      claimPid,
      report.id,
      ada.id,
      'These are mine — the case has a piece of yellow tape on the lid and there is a scuff on the right ear cup from a fall last winter. I can describe what is on the headband.',
      JSON.stringify([
        { factor: 'account_age', points: 10, detail: 'Claimant account is older than 30 days' },
      ]),
      grace.id,
    ],
  );
  if (!claim) return;

  await query(
    `INSERT INTO claim_evidence (claim_id, kind, body, created_at)
     VALUES ($1,'TEXT',$2, now() - interval '2 days')`,
    [
      claim.id,
      'The headphones pair to two devices. The charging cable that shipped in the box is black. The right ear pad is slightly looser than the left.',
    ],
  );

  await query(
    `INSERT INTO verification_challenges
       (claim_id, report_id, attempts_allowed, attempts_used, required_passed, required_total,
        status, expires_at, created_at, closed_at)
     VALUES ($1,$2,3,1,2,3,'PASSED', now() + interval '70 hours', now() - interval '2 days', now() - interval '1 day')`,
    [claim.id, report.id],
  );

  // Completed handover: both parties confirmed.
  const handoverPid = publicId('hnd');
  const handover = await queryOne<{ id: string }>(
    `INSERT INTO handovers
       (public_id, claim_id, report_id, code_hash, code_salt, status, attempts_used, attempts_allowed,
        expires_at, meeting_place, meeting_at, claimant_confirmed_at, holder_confirmed_at,
        completed_at, created_at, updated_at)
     VALUES ($1,$2,$3,'seeded','seeded','COMPLETED',1,5, now() + interval '20 hours',
             'Central Library main desk', now() - interval '1 day', now() - interval '1 day',
             now() - interval '1 day' + interval '4 minutes', now() - interval '1 day', now() - interval '2 days', now() - interval '1 day')
     RETURNING id`,
    [handoverPid, claim.id, report.id],
  );
  if (handover) {
    await query(
      `INSERT INTO handover_events (handover_id, actor_id, event, detail, created_at) VALUES
        ($1,$2,'created','Handover initiated by the claimant', now() - interval '2 days'),
        ($1,$3,'confirmed_claimant','Claimant entered the shared code', now() - interval '1 day'),
        ($1,$2,'confirmed_holder','Holder entered the shared code', now() - interval '1 day' + interval '4 minutes'),
        ($1,NULL,'completed','Both parties confirmed. Item marked RECOVERED.', now() - interval '1 day')`,
      [handover.id, ada.id, grace.id],
    );
  }

  await query(
    `INSERT INTO custody_records (report_id, holder_id, holder_label, state, condition_note, received_at, released_at, created_at)
     VALUES ($1,$2,'Central Library lost & found desk','RECEIVED','Grey hard case, yellow tape intact, no visible damage', now() - interval '4 days', NULL, now() - interval '4 days'),
            ($1,$3,'Ada Lovelace (owner)','RELEASED','Returned in person after dual-code confirmation', now() - interval '1 day', now() - interval '1 day', now() - interval '1 day')`,
    [report.id, grace.id, ada.id],
  );

  await query(
    `INSERT INTO reputation_events (user_id, kind, points, reason, source_type, source_id, created_at) VALUES
      ($1,'verified_return',50,'Verified successful return of a found item','handover',$2, now() - interval '1 day'),
      ($3,'verified_return',50,'Verified successful return of a found item','handover',$2, now() - interval '1 day'),
      ($3,'useful_report',15,'Found report matched a real recovery','report',$4, now() - interval '1 day')
    ON CONFLICT DO NOTHING`,
    [ada.id, handoverPid, grace.id, foundPid],
  );

  await query(
    `UPDATE users SET reputation = sub.total, reputation_grade = 'TRUSTED RETURNER'
     FROM (SELECT user_id, sum(points)::int AS total FROM reputation_events GROUP BY user_id) sub
     WHERE users.id = sub.user_id`,
  );

  await query(
    `INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES
      ($1,'match_found','Possible match found','A found report scored highly against your lost report. Review the explanation.','/matches', now() - interval '5 days'),
      ($1,'claim_decided','Your claim was approved','The item holder verified your answers and approved the claim.','/claims/${claimPid}', now() - interval '1 day'),
      ($1,'handover_confirmed','Handover complete','The item has been returned and both parties confirmed the code.','/claims/${claimPid}', now() - interval '1 day'),
      ($2,'claim_submitted','A claim was filed on your found report','Someone believes the navy Sony headphones are theirs. Review their evidence.','/claims/${claimPid}', now() - interval '2 days'),
      ($2,'report_status','Item recovered','Your found report is now marked RECOVERED.','/my-reports', now() - interval '1 day')`,
    [ada.id, grace.id],
  );
}

/* ──────────────────────── open claim awaiting verification ──────────────── */

async function seedOpenClaim(users: SeededUser[], reportIds: Map<string, string>): Promise<void> {
  const margaret = users.find((u) => u.email === 'margaret@traceback.dev');
  const linus = users.find((u) => u.email === 'linus@traceback.dev');
  if (!margaret || !linus) return;

  const foundPid = reportIds.get('Black leather wallet with a university ID card inside');
  if (!foundPid) return;
  const report = await queryOne<{ id: string }>('SELECT id FROM item_reports WHERE public_id = $1', [foundPid]);
  if (!report) return;

  const existing = await queryOne<{ id: string }>('SELECT id FROM claims WHERE report_id = $1', [report.id]);
  if (existing) return;

  const claimPid = publicId('clm');
  const claim = await queryOne<{ id: string }>(
    `INSERT INTO claims
       (public_id, report_id, claimant_id, status, evidence_text, risk_score, risk_reasons,
        verification_score, created_at, updated_at)
     VALUES ($1,$2,$3,'VERIFICATION_PENDING',$4,15,$5::jsonb,50, now() - interval '6 hours', now() - interval '6 hours')
     RETURNING id`,
    [
      claimPid,
      report.id,
      margaret.id,
      'I believe this is my wallet. It is a black bifold with a worn top-right corner. The transport card inside is a monthly pass.',
      JSON.stringify([
        { factor: 'evidence_partial', points: 15, detail: 'Evidence describes the item but omits the ID details' },
      ]),
    ],
  );
  if (!claim) return;

  const required = await query<{ id: string; question: string }>(
    'SELECT id, question FROM secret_signals WHERE report_id = $1 ORDER BY position',
    [report.id],
  );
  await query(
    `INSERT INTO verification_challenges
       (claim_id, report_id, attempts_allowed, attempts_used, required_passed, required_total,
        status, expires_at, created_at)
     VALUES ($1,$2,3,1,$3,$3,'OPEN', now() + interval '66 hours', now() - interval '6 hours')`,
    [claim.id, report.id, Math.max(required.length, 1)],
  );

  await query(
    `INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES
      ($1,'claim_submitted','A claim was filed on your found report','Someone claims the black wallet. Answer their identity checks before deciding.','/claims/${claimPid}', now() - interval '6 hours'),
      ($2,'verification_requested','Ownership questions to answer','The owner of the black wallet has set three questions. You have 3 attempts.','/claims/${claimPid}', now() - interval '6 hours')`,
    [linus.id, margaret.id],
  );
}

/* ──────────────────────── QR tags, saves, custody, audit ─────────────────── */

async function seedExtras(users: SeededUser[], reportIds: Map<string, string>): Promise<void> {
  const ada = users.find((u) => u.email === 'ada@traceback.dev');
  const grace = users.find((u) => u.email === 'grace@traceback.dev');
  if (!ada || !grace) return;

  const lostPid = reportIds.get('Navy Sony WH-1000XM4 noise-cancelling headphones');
  if (lostPid) {
    const exists = await queryOne('SELECT 1 FROM qr_tags WHERE public_id LIKE $1', ['tk_%']);
    if (!exists) {
      await query(
        `INSERT INTO qr_tags (public_id, report_id, owner_user_id, purpose, status, scan_count, created_at)
         VALUES ($1,(SELECT id FROM item_reports WHERE public_id = $2),$3,'label','ACTIVE',2, now() - interval '5 days'),
                ($4,(SELECT id FROM item_reports WHERE public_id = $2),$3,'handover','ACTIVE',0, now() - interval '3 days')`,
        [publicId('tk'), lostPid, ada.id, publicId('tk')],
      );
    }
  }

  const calculatorPid = reportIds.get('Grey scientific calculator, Casio fx-991EX');
  if (calculatorPid) {
    await query(
      `INSERT INTO saved_reports (user_id, report_id, created_at)
       SELECT $1, id, now() - interval '2 days' FROM item_reports WHERE public_id = $2
       ON CONFLICT DO NOTHING`,
      [ada.id, calculatorPid],
    );
  }

  const walletPid = reportIds.get('Black leather wallet with a university ID card inside');
  if (walletPid) {
    await query(
      `INSERT INTO suspicion_flags (target_type, target_id, detector, reason, details, status, created_at)
       SELECT 'report', id::text, 'duplicate_detector',
              'Two found reports describe a black bifold wallet within 3 km in the same week.',
              '{"confidence":0.61}'::jsonb, 'OPEN', now() - interval '2 days'
       FROM item_reports
       WHERE public_id = $1
         AND NOT EXISTS (
           SELECT 1 FROM suspicion_flags f
            WHERE f.target_type = 'report' AND f.target_id = item_reports.id::text
              AND f.detector = 'duplicate_detector'
         )`,
      [walletPid],
    );
  }

  const glassesPid = reportIds.get('Prescription glasses in a hard case, tortoiseshell frame');
  if (glassesPid) {
    await query(
      `INSERT INTO custody_records (report_id, holder_label, state, condition_note, received_at, created_at)
       SELECT id, 'Central Library lost & found desk', 'STORED',
              'Green clamshell case, logged in, shelf 3', now() - interval '8 days', now() - interval '8 days'
       FROM item_reports WHERE public_id = $1
       AND NOT EXISTS (
         SELECT 1 FROM custody_records c
          WHERE c.report_id = item_reports.id AND c.holder_label = 'Central Library lost & found desk'
       )`,
      [glassesPid],
    );
  }

  const admin = users.find((u) => u.role === 'admin');
  if (admin) {
    await query(
      `INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata, created_at)
       SELECT $1, 'admin', 'admin.settings_changed', 'settings', 'match_threshold',
              '{"seed":true}'::jsonb, now() - interval '10 days'
       WHERE NOT EXISTS (
         SELECT 1 FROM audit_logs a WHERE a.actor_id = $1 AND a.action = 'admin.settings_changed'
       )`,
      [admin.id],
    );
  }

  // `value` is JSONB, so every literal must be valid JSON: numbers and booleans
  // bare, strings quoted.
  await query(
    `INSERT INTO settings (key, value) VALUES
       ('match_threshold','55'::jsonb),
       ('report_expiry_days','60'::jsonb),
       ('unclaimed_escalation_days','45'::jsonb),
       ('registration_open','true'::jsonb),
       ('announcement','""'::jsonb)
     ON CONFLICT (key) DO NOTHING`,
  );
}

/* ────────────────────────────────── main ────────────────────────────────── */

async function hasExistingData(): Promise<boolean> {
  const row = await queryOne<{ n: string }>(
    `SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM item_reports) AS n`,
  );
  return Number(row?.n ?? 0) > 0;
}

async function main(): Promise<void> {
  const force = process.env['SEED_FORCE'] === '1' || process.argv.includes('--force');

  if ((await hasExistingData()) && !force) {
    logger.warn('seed: database already contains data — skipping', {
      hint: 'Run `npm run seed -- --force` to seed anyway (development only).',
    });
    await pool.end();
    return;
  }

  logger.info('seeding TraceBack development data', { env: env.NODE_ENV });
  const started = Date.now();

  // Taxonomy first: reports reference categories and places by slug.
  await seedTaxonomy();
  const users = await seedUsers();

  const reportIds = await seedReports(users);
  await seedCompletedRecovery(users, reportIds);
  await seedOpenClaim(users, reportIds);
  await seedExtras(users, reportIds);

  const counts = await queryOne<{ reports: string; users: string; signals: string; claims: string }>(
    `SELECT (SELECT count(*) FROM item_reports)   AS reports,
            (SELECT count(*) FROM users)          AS users,
            (SELECT count(*) FROM secret_signals) AS signals,
            (SELECT count(*) FROM claims)         AS claims`,
  );

  logger.info('seed complete', {
    ms: Date.now() - started,
    users: counts?.users,
    reports: counts?.reports,
    verificationQuestions: counts?.signals,
    claims: counts?.claims,
    // The demo credentials are intentionally NOT logged — the logger redacts
    // anything key-matched as a secret, and the value lives in this source file
    // plus README.md anyway.
    credentials: 'see README.md § Demo accounts',
  });

  // Matching runs against real data — trigger it if the engine is available.
  try {
    const matcher = await import('../modules/matching/matcher.js');
    if (typeof matcher.recomputeMatchesForReport === 'function') {
      const rows = await query<{ id: string; owner_user_id: string }>(
        "SELECT id, owner_user_id FROM item_reports WHERE status IN ('ACTIVE','MATCH_FOUND','CLAIM_PENDING')",
      );
      let total = 0;
      for (const r of rows) {
        const result = await matcher.recomputeMatchesForReport(r.id, r.owner_user_id);
        total += result.created ?? 0;
      }
      logger.info('matcher: recompute finished', { reports: rows.length, matchesCreated: total });
    }
  } catch (err) {
    logger.warn('matcher not invoked during seed', {
      reason: err instanceof Error ? err.message : String(err),
      hint: 'Run `npm run matches` once the matching module is deployed.',
    });
  }

  await pool.end();
}

main().catch((err: unknown) => {
  logger.error('seed failed', { message: err instanceof Error ? err.message : String(err) });
  process.exitCode = 1;
  void pool.end().finally(() => process.exit(1));
});
