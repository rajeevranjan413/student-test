# DECISIONS.md

Design decisions made while completing the Coaching Center app. Each entry notes
what was decided and why, so future work stays consistent.

## D1 — `teacher` role == the spec's `admin`
The DB enum is `('student','teacher')` and all admin screens/middleware key off
`teacher`. Rather than renaming the enum (a breaking migration touching auth), we
treat **`teacher` as the admin role** everywhere. New server guards live in
`utils/auth.ts` (`requireTeacher`, `requireUser`).

## D2 — UI: Ant Design for new screens, Tailwind kept for existing ones
Per maintainer decision, **new UI is built with Ant Design (antd)**; the existing
Tailwind v4 pages (`/login`, `/signup`, `/admin/batches`, landing) are left as-is.
antd + `@ant-design/nextjs-registry` were added to `package.json`. The registry
must wrap the app (or the antd-using subtree) for SSR style extraction — to be
wired when the first antd screen lands. Two styling systems coexist by design.

## D3 — Fixed the broken first migration in place
`20260913094724_create_quizzes_tables.sql` was missing `create table quizzes (`,
so it could never apply. Because a non-applying migration has never run anywhere,
it was corrected in place rather than shadowed by a new migration.

## D4 — Schema extensions are additive and idempotent
`20260915120000_extend_scheduling_and_attempts.sql` only ADDs columns/enums/
constraints (guarded with `IF NOT EXISTS` / `DO` blocks). No column is renamed or
dropped, keeping older code paths working. Legacy `is_published` is mirrored into
the new `quizzes.status` enum.

## D5 — Question storage shape
`questions.options` (jsonb) now holds `[{ "key": "A", "text": "..." }]` and
`correct_answer` holds the correct **key** (e.g. `"B"`). This matches the AI
output contract and lets the student UI render options without exposing the answer
separately. Older rows with a bare string[] still parse.

## D6 — AI contract & model
- Model id `gemini-3.8-flash` (invalid) → **`gemini-2.0-flash`**, overridable via
  `GEMINI_MODEL`.
- `POST /api/generate` is **teacher-only**, accepts `images` (multiple) + `count`
  + `extraPrompt` (legacy `image`/`prompt` still accepted), and
  returns validated questions in the spec JSON shape. Malformed candidates are
  dropped; unreadable responses return a 502 the UI can retry.
  - The `examLevel` param and the test "Exam / level" field were later removed
    (the `quizzes.exam_level` column is kept nullable for back-compat but unused).

## D7 — Batch API hardening
- `GET/POST/PUT/DELETE /api/batches*` now require the **teacher** role.
- `DELETE` is a **soft-delete** (`status='archived'`) to preserve results/history.
- The public signup dropdown uses a new **`GET /api/public/batches`** that returns
  only `id, name, course` — never `secret_pass`.

## D8 — Single-attempt & timing enforcement (schema groundwork)
`quiz_attempts` gained `started_at, submitted_at, is_late, status, correct_count,
answers` plus a **UNIQUE(quiz_id, student_id)** constraint. This is the DB-level
guarantee behind "one attempt per student"; the take-test endpoints (future pass)
enforce the window and scoring server-side on top of it.

## D9 — AI test-creation wizard (spec §3.3) — DONE
- antd wired: `AntdProvider` (AntdRegistry + ConfigProvider dark/light synced to
  next-themes + antd `App` context, `component={false}` so Tailwind pages are
  untouched) wraps the app in the root layout.
- `/admin/quizzes/new`: 4-step antd `Steps` wizard — Setup (title/batch/level/
  schedule/duration/required count/marks) → Generate (image upload + count +
  extra prompt → `/api/generate`) → Review (approve/reject/**edit** cards, running
  `Approved X/Y` counter, "generate more" appends while keeping approved) →
  Confirm & Publish (or Save as draft) → `POST /api/tests`.
- Publish is gated on approved ≥ required, with an explicit confirm to publish fewer.
- Edit modal initialises from props via a remount `key` (no prop→state effect),
  keeping it clear of the `react-hooks/set-state-in-effect` rule.
- `/admin/quizzes`: antd `Table` list of tests via `GET /api/tests`.
- Exam levels centralised in `utils/constants.ts` (`EXAM_LEVELS`) — edit to taste.

## D10 — Student take-test flow (spec §3.5) — DONE
- **Timing model (server-authoritative, `utils/test.ts`):**
  `opensAt = scheduled_at`, `dueAt = opensAt + duration_minutes` (on-time
  deadline), `closesAt = dueAt + LATE_GRACE_MINUTES` (hard lock, grace = 15 min,
  `utils/constants.ts`). A student may **start** only while
  `now ∈ [opensAt, closesAt)`. Their **personal deadline** is
  `min(started_at + duration, closesAt)` — starting late eats into your own time
  but never past the hard lock.
- **Window lock:** `start`/`submit` reject `upcoming` (403) and `closed` (403);
  the dashboard/take page show upcoming/missed states accordingly.
- **Single attempt:** enforced by the `UNIQUE(quiz_id, student_id)` constraint
  (D8) plus status guards. `start` is idempotent — an existing `in_progress`
  attempt is **resumed**, a `submitted` one is rejected. A double-start race
  surfaces as `23505` and is caught → resume.
- **Late flag:** `is_late = submitted_at > dueAt`, computed on the server from the
  actual submit time (capped at the personal deadline so a slow network can't buy
  an on-time flag).
- **Server scoring (`scoreAttempt`/`finalizeAttempt`):** the ONLY place correct
  answers are read. `+marks_per_question` per correct, `−negative_marking` per
  *answered* wrong, blanks neutral, total floored at 0. The take payload
  (`loadPublicQuestions`) strips `correct_answer`; it is exposed only in the
  post-submit review.
- **Auto-submit & durability:** answers autosave (debounced `PATCH`) into
  `quiz_attempts.answers`, so the client countdown's `onFinish`, an explicit
  submit, or a lazy server-side finalize on next load (tab closed past the
  deadline) all score the student's real saved choices. `finalizeAttempt` is the
  single shared path for all three.
- **Score column widened** to `NUMERIC` (migration `20260915130000`) so fractional
  negative marking is stored exactly.
- **Access scope:** `requireStudent` + `requireStudentTest` restrict every route
  to published tests in a batch the student is enrolled in (`student_batches`).

## D11 — Row-Level Security + answer confidentiality (RLS follow-up) — DONE
Closes the higher-priority follow-up. Until now access control lived only in the
API layer, and every user-scoped Route Handler uses the **same anon key + user
JWT** as the browser — so a signed-in student could query Supabase directly and
read `questions.correct_answer`, or even write their own `quiz_attempts` (a forged
score). Migration `20260915140000_enable_rls.sql` backs the API with RLS:
- **RLS enabled on all six tables** with policies mirroring the API access model:
  teachers manage their data (`is_teacher()`); students read only their **own**
  attempts and the **published** tests/questions/batches of a batch they are
  **enrolled** in (`is_enrolled(batch_id)`). Two SECURITY DEFINER helpers
  (`is_teacher`, `is_enrolled`) do the profile/enrollment lookups without
  recursing into those tables' own RLS.
- **Answer columns are column-REVOKEd** (`correct_answer`, `explanation`) from
  `anon`/`authenticated`: no browser/user session can select them even with a
  hand-crafted query. This is the "column-masked" option from the old open item.
- **`quiz_attempts` has no browser write policy** — every attempt insert/update
  (start, autosave, finalize) now goes through the **service-role** client
  (`utils/supabase/admin.ts`), which bypasses RLS + column grants. Reads of answers
  for scoring/review use the same client. This also makes client-side score
  tampering impossible, not just answer reads.
- **Trade-off — `secret_pass`:** teacher and student share the one `authenticated`
  Postgres role, so a column-level hide can't distinguish them. It's revoked from
  `anon`, and the API never returns it to students; an enrolled student's row-level
  read of *their own* batch still technically exposes it. Acceptable (they already
  belong to that batch); tighten later if a per-role split is introduced.
- **Legacy `/home` builder** writes quizzes/questions directly from the browser
  (an anti-pattern this work discourages). Teacher write policies use `is_teacher()`
  (not owner-scoped) so that page keeps working; scope to `teacher_id` once `/home`
  is retired.

## D12 — Admin late/missed reporting (spec §F7) — DONE
- `GET /api/tests/[id]/results` (teacher-only) reports **per enrolled student**, not
  just those who attempted, so non-attempters surface: the row set is the test's
  `student_batches` cohort, left-joined to `quiz_attempts`. Missing attempt →
  `missed` if the window has closed, else `pending`.
- **Outcome is derived server-side** from the attempt + window phase (`utils/test.ts`,
  reused from D10): `on_time` / `late` (from the stored `is_late`) / `in_progress`
  (started, window open) / `expired` (started, window closed, never submitted) /
  `missed` / `pending`. No status is trusted from the client.
- **No service role needed here:** teachers already have an RLS SELECT policy on
  `quiz_attempts`/`profiles`/`student_batches` (D11), and the report never reads
  answer columns — so the teacher's user-scoped client is sufficient. Ownership is
  enforced (`quiz.teacher_id === user.id`, else 404 to avoid leaking existence).
- UI at `/admin/quizzes/[id]`: roll-up stat cards + a filterable/sortable antd
  `Table`; reached via a **View results** action on the `/admin/quizzes` list.

## D13 — Students roster + detail (spec §F5) — DONE
- `GET /api/students` (teacher-only): all `role='student'` profiles, joined to
  enrolled batches + attempt stats (#submitted, last activity), and enriched with
  **email/phone from `auth.users`** — which live outside `profiles` and are readable
  only via the **service role** (`utils/students.ts#contactsById`, paged
  `auth.admin.listUsers`, capped at 50 pages). Contact details are teacher-only and
  never returned to a student session.
- `GET /api/students/[id]`: profile + contact + enrolled batches + full **test
  history** across all published/closed tests in those batches. Missed/late flags
  reuse `deriveOutcome` (below), and because the history is the *assignable set*
  (not just attempts), tests the student never started surface as `missed`.
- **Refactor:** the per-student outcome vocabulary (`on_time`/`late`/`in_progress`/
  `expired`/`missed`/`pending`) moved from the F7 results route into
  `utils/test.ts#deriveOutcome` so the report (F7) and the student history (F5)
  derive it identically. Still pure + server-authoritative.
- UI: `/admin/students` (searchable by name/email/phone + batch filter, row → detail)
  and `/admin/students/[id]` (profile card + roll-up stats + history table). antd.

## D14 — Batch detail/edit + enroll UI (spec §F2) — DONE
- **`/admin/batches/[id]` detail hub (antd, new screen):** batch `Descriptions` +
  roll-up stats + an **enrolled-students** table (add via `Select` of unenrolled
  students, remove via `Popconfirm`) + the batch's **tests** table (row →
  `/admin/quizzes/[id]`, reusing the F7 results page). **Edit batch** button →
  `/admin/batches/[id]/edit`.
- **`/admin/batches/[id]/edit` (antd, new screen):** `Form` initialised from
  `GET /api/batches/[id]`, submits `PUT /api/batches/[id]` (which already existed).
  The `/admin/batches` list's Edit icon now resolves (was a dead link).
- **List stays Tailwind (D2):** only added **Students/Tests count** columns and a
  detail link on the name cell — no rewrite. Counts come from `GET /api/batches`,
  which now tallies `student_batches`/`quizzes` per batch (additive fields
  `student_count`, `test_count`).
- **Enroll/remove go through the service role.** `student_batches` has an RLS SELECT
  policy but **no browser write policy** (D11), so `POST`/`DELETE
  /api/batches/[id]/students` write via `createAdminClient()` — same pattern the
  registration flow already uses. Both guard `requireTeacher` **and** batch ownership
  (`teacher_id === user.id`, else 404, no existence leak — mirrors the results route),
  and verify the target profile is a student. Enroll is idempotent (unique-violation
  `23505` swallowed).
- **Removal hard-deletes the junction row.** The enrollment link carries no
  history of its own — results live in `quiz_attempts` keyed by quiz+student and are
  untouched by un-enrolling — so the soft-delete rule doesn't apply to it.
- `GET /api/batches/[id]` extended **additively** to also return `students`
  (enrolled, with email/phone via `contactsById`), `available_students` (unenrolled),
  and `tests`; the batch fields the edit form reads are unchanged.

## D15 — Public leaderboard (spec §F8) — DONE
- **`GET /api/public/leaderboard` — no auth, service role.** RLS restricts
  `quiz_attempts`/`profiles` to the owning student or a teacher, so a public,
  session-less ranking can't be built with a user-scoped client. It reads through
  `createAdminClient()` (service role, bypasses RLS) and returns **only public-safe
  fields** — `full_name` + aggregate scores. Never email/phone/answers/`correct_answer`.
- **Metric (the documented default):** rank by **total points = Σ `score` over
  `submitted` attempts**, tie-broken by **overall accuracy**
  (`Σ correct_count / Σ (questions in the taken tests)`), then **earliest submission**.
  Accuracy uses a real question-count denominator (one grouped `questions` query),
  not `score/max_score`, so negative marking doesn't distort the accuracy tiebreak.
- **Computed live per request** (no materialized table) — simple and always current
  as results come in; fine at coaching-center scale. Revisit with a cached/rollup
  table only if attempt volume makes the per-request aggregation slow.
- **Batch filter:** optional `?batch=<id>` restricts the ranking to that batch's
  tests (quiz→batch map built server-side). UI is an antd `Select` fed by the
  existing `GET /api/public/batches`.
- **UI `/leaderboard` (antd, public):** lives OUTSIDE the `(protected)` group so
  middleware (which only gates `/admin` + `/student`) lets it through with no
  session; ranked `Table` with top-3 medals. Linked from the landing page.

## D16 — Admin dashboard + retire mock `/teacher` (spec §F9) — DONE
- **`/admin` is now a live antd dashboard**, replacing the one-line stub: three
  `Statistic` cards (total batches, total students, published tests / total) + two
  "recent" lists (latest 5 batches → detail page, latest 5 tests → results page) +
  quick-create actions. **No new API** — it composes the existing `GET /api/batches`
  (which already carries `student_count`/`test_count` from D14), `GET /api/students`,
  and `GET /api/tests`, fetched in parallel client-side.
- **Mock `/teacher` page retired.** It shipped hardcoded `MOCK_BATCHES`/`MOCK_QUIZZES`
  and an `alert()` — exactly the "no mock data / no dead paths" smell the DoD forbids.
  Rather than delete the route (the landing page's "Teacher" role card links to it),
  it now `redirect()`s to `/admin`, so authed teachers land on the real dashboard and
  unauthed visitors still hit the middleware → `/login` bounce.
- Kept it teacher-only implicitly: `middleware.ts` already gates `/admin`, and every
  API it calls enforces `requireTeacher`, so an empty/500 state is the worst a
  non-teacher could see (they can't reach the page anyway).

## D17 — UI consistency pass: complete design tokens, role-aware nav, shared container
A cross-cutting "simple, premium, consistent, mobile-first" pass. Deliberately kept
within AGENTS §2: **no system swaps** — Tailwind pages stay Tailwind, antd pages stay
antd — so the two systems still coexist by design (see D2).
- **Root cause of the "half-styled" look:** `globals.css` mapped only three tokens
  (`background`/`foreground`/`primary`) into Tailwind's `@theme`, but the Tailwind
  pages were already written against `muted`, `muted-foreground`, `border`,
  `primary-foreground`, `card`, `ring`. Those classes silently produced no style.
  Fix = declare the **full token palette** (zinc neutrals + brand blue, light+dark)
  once in `globals.css`; every Tailwind page picks up the correct look with no page
  edits. This is the source of truth for both systems' colours (antd's `colorPrimary`
  in `AntdProvider` is set to the same `#2563eb`).
- **Nav is now role-derived from the path**, not a fixed admin bar shown on every
  protected route. Students no longer see admin links; `/` shows a minimal bar; a
  real **Sign out** was wired to the existing `/api/auth/logout`; the dead
  `/admin/settings` link and no-op bell were removed. Kept it path-based (not a role
  fetch) to avoid an extra round-trip in a client component — the server still
  enforces access via `middleware.ts`.
- **`components/layout/PageContainer.tsx`** standardises max-width + a fluid
  mobile-first gutter for the antd screens (was per-page hardcoded `padding:24`).
  antd `Table`s get `scroll={{ x: "max-content" }}` so they scroll within their card
  on phones instead of overflowing the viewport.

## D18 — Student registration gates on the per-batch enrollment code (spec §F1) — DONE
**Bug:** students couldn't sign in with the secret their teacher gave them. The
teacher hands out a **batch's `secret_pass`** (the per-batch enrollment code that
DATA-MODEL — the source of truth — has always documented, and that the signup field
labels "Provided by your teacher"), but `app/api/auth/register` validated the entered
code against a single **global** `REGISTRATION_SECRET_PASS` env var. Any student
entering their batch code got `Invalid secret password` (400) → no account → couldn't
log in. F1/ARCHITECTURE described the global-secret design; DATA-MODEL described the
per-batch one. They contradicted.

**Resolution — reconcile toward the per-batch code** (DATA-MODEL wins as source of
truth, and it's the more meaningful design: each batch has its own teacher-managed
code):
- `POST /api/auth/register` now **requires `batchId`**, looks up that batch via the
  service role, rejects a missing/archived batch, and compares the entered
  `secretPass` to **that batch's `secret_pass`**. Wrong code → 400.
- `REGISTRATION_SECRET_PASS` is kept only as an **optional global master override**
  (accepted for any batch) so existing deployments and an admin "skeleton key" still
  work; unset ⇒ only the per-batch code is accepted. Additive, non-breaking.
- **Hardening while here:** the secret is validated **before** any user is created;
  duplicate email → friendly 409 (was a raw 500); if the profile/enrollment insert
  fails after `auth.users` creation, the orphaned auth user is best-effort deleted so
  a retry isn't blocked by "email already registered"; batch code compared without
  leaking whether the batch exists.
- No schema change (DATA-MODEL already had `batches.secret_pass`). Docs updated
  first: FEATURES F1 (now ✅), ARCHITECTURE §3, `.env.example`.

## D19 — Reliable logout so one device can switch accounts (spec §F1) — DONE
**Bug:** on a single device you couldn't cleanly log out and sign in as the other
role (teacher ↔ student). `POST /api/auth/logout` called `supabase.auth.signOut()`
with the **default `scope:'global'`**, which does a token-revoke round-trip to
Supabase; on any non-401/404 error it threw and the route returned **500**.
`AppShell`'s Sign-out did `await fetch(...)` but ignored the result and then
**soft-navigated** (`router.push` + `refresh`). If the cookies hadn't cleared,
`middleware.ts` still saw a valid user and **redirected /login back to the old
dashboard** — Sign-out looked like it did nothing, and the switch was impossible.

**Resolution — make logout always end in a signed-out browser:**
- Logout route now uses **`scope:'local'`** (this device only; never revokes the
  user's other devices, doesn't hinge on the global-revoke call), **swallows any
  `signOut` error**, and as a safety net **explicitly expires every Supabase auth
  cookie** (`sb-*…-auth-token`, incl. chunked `.0`/`.1`) via the cookie store, so
  the session is gone even if the SSR client couldn't clear it. Always returns 200.
- `AppShell.logout` switched `push`→**`router.replace('/login')`** (+ `refresh`) so
  Back can't return to a signed-out screen and the RSC cache is invalidated; the
  now-reliable cookie clearing means a soft nav is sufficient (this Next lints
  against `window.location.assign` for internal nav, so no hard reload).
- No schema/API-contract change; logout response shape unchanged (additive-safe).
  Docs updated first: FEATURES F1 Notes.

## D20 — Batch carries class timing (start/end), not a course (spec §F2) — DONE
**Change:** the maintainer replaced the batch's free-text `course` with a structured
**class timing** — `start_time` and `end_time` (Postgres `TIME`, time-of-day). A
coaching batch is identified by *when it meets* (e.g. the "6–8 PM batch"), not a course
name, so timing is the more useful, filterable attribute.

**Resolution:**
- **Migration is additive & non-destructive** (AGENTS.md §2: never drop a column other
  code has read). New migration `..20260917120000_batch_timing.sql` adds `start_time`/
  `end_time` (`ADD COLUMN IF NOT EXISTS`) and **drops the `NOT NULL` on `course`** so new
  inserts no longer supply it. The `course` column is **left in place, nullable, and
  unused** — no rename/drop, so any older row keeps its data and nothing breaks on re-run.
- **Both times required** on create/edit (mirrors course's old required status). Stored as
  `HH:MM` strings; native `<input type="time">` on both the Tailwind create page and the
  antd edit form (antd `<Input type="time">`) — **no new dep** (avoids antd `TimePicker`'s
  `dayjs`, which is only a transitive dependency).
- **Display** via new `utils/batch.ts#formatBatchTiming(start,end)` → `"6:00 AM – 8:00 AM"`
  (12-hour, seconds stripped, null-safe). Used by the batch list/detail/dashboard, student
  detail, and the batch `<Select>` labels on leaderboard / signup / quiz-wizard.
- **API contract stays additive-compatible**: `course` removed from the accepted/returned
  field set, `start_time`/`end_time` added; `/api/public/batches` now exposes
  `id,name,start_time,end_time` (still no `secret_pass`).
- Docs updated first: DATA-MODEL batches table, FEATURES F2.

## D21 — Tests are startable anytime after schedule; teacher-close is the only lock (spec §F6) — DONE
**Change (maintainer request):** a student who misses a test's scheduled time should
still be able to take it later. The old model (D10) hard-locked a test at
`hardClose = due + LATE_GRACE_MINUTES` and marked non-attempters `missed`, so a
student who logged in a few minutes late was permanently shut out.

**Resolution — remove the time-based lock; keep late tracking:**
- **Phase now keys off quiz status, not the clock.** `computePhase(timing, now,
  status)` returns `closed` **only** when `quizzes.status === 'closed'`, `upcoming`
  before `scheduled_at`, otherwise `open`. A published, past-scheduled test is `open`
  indefinitely. The `status` arg is optional (defaults to open-after-schedule), so
  every existing 2-arg caller keeps working.
- **Full personal duration.** `personalDeadline(startedAt, duration) = startedAt +
  duration` — the old `min(…, closesAt)` cap is gone, so a late starter still gets
  their whole `duration_minutes`. Dropped the now-unused `timing` arg from the
  signature and updated all call sites (start / submit / take-page GET+PATCH).
- **Lateness unchanged:** `is_late = submitted_at > due` still holds, so F7 reporting
  keeps its on-time/late split. `LATE_GRACE_MINUTES` no longer gates anything; it
  survives only as the informational `closesAt = due + grace` field in the results JSON.
- **`missed`/`expired` re-pointed:** with no time lock, `deriveOutcome` yields `missed`
  (no attempt) / `expired` (unfinished attempt) only once the teacher closes the test;
  a non-attempter on an open test is `pending`. No signature change — the meaning of
  the `closed` phase it receives is what moved.
- **Closing is the admin's lock:** setting a quiz `closed` blocks new starts (start
  route still 403s on `closed`); an already in-progress attempt runs its duration out.
- Docs updated first: DATA-MODEL timing model, FEATURES F6 (+F7 note). Additive only —
  no schema/migration change and the API JSON stayed additive-compatible.

## D22 — Admin can edit & delete a test (F3 completion)

**Context:** F3 shipped test *creation* (wizard) + results, but a teacher could
neither edit a test after creating it nor remove one — the `/admin/quizzes` list
only linked to results. Requested: complete the feature so admins can edit and
delete tests.

**Edit (`PUT /api/tests/[id]` + `/admin/quizzes/[id]/edit`):**
- **Settings** (title, batch, exam level, `scheduled_at`, duration, marks scheme,
  passing marks, `status`) are always editable. `status` drives the publish/close
  lifecycle; `is_published` is kept mirrored (`status !== 'draft'`).
- **Questions** may be replaced only while the test has **zero `quiz_attempts`**.
  Once any student has attempted, replacing questions would silently invalidate
  already-computed scores, so the API refuses (409) and the edit UI renders the
  questions read-only with a notice. Settings can still be edited (incl. closing).
- Question replace is delete-all-then-insert within the same request (mirrors the
  POST insert shape); reuses the wizard's MCQ editor component contract.
- The edit form must show `correct_answer`/`explanation`, which are SELECT-revoked
  from the browser JWT (D11/F10), so `GET /api/tests/[id]` reads questions through
  the **service-role** client after `requireTeacher` + ownership (404 on mismatch).

**Delete (`DELETE /api/tests/[id]`):** follows the app-wide "soft-delete anything
with history" rule.
- **No attempts →** hard-delete the quiz (its `questions` cascade). Nothing to keep.
- **Has attempts →** soft-delete by setting `quizzes.archived_at = now()` (never
  destroy the row) so results (F7) and the leaderboard (F8) keep working. Archived
  tests are filtered out of `GET /api/tests` and hidden from students via RLS.

**Why not add an `archived` enum value?** The `quizzes_select_student` policy is
`(is_published OR status <> 'draft')`; an `archived` status would still satisfy
`status <> 'draft'` and leak to students. A nullable `archived_at` column
(migration `20260917140000_quiz_archive.sql`, mirrors `batches.archived_at`) plus an
`archived_at IS NULL` guard added to the student `quizzes`/`questions` SELECT
policies is additive, idempotent, and can't leak. No column renamed/dropped.

**Verify:** typecheck / lint(changed) / build pass; not click-tested (no `.env`).

## D23 — Multi-batch signup (one code → all selected) + header batch switcher (F1) — DONE

**Context:** a student at a coaching center often attends more than one batch.
Requested: let a student (a) pick **multiple** batches at signup while entering
just **one** enrollment code, (b) switch which batch they're viewing from the app
header, and (c) be added/removed from a batch by the teacher (already shipped in
D14 — `/admin/batches/[id]` + `POST/DELETE /api/batches/[id]/students`; no change).

**Signup — multiple batches, one code (`POST /api/auth/register`):**
- Body now takes `batchIds: string[]` (legacy single `batchId` still accepted → an
  array of one, non-breaking). All selected batches must exist and be `active`
  (else 400 before any account is created).
- The one entered `secretPass` is accepted if it equals the `secret_pass` of **any**
  selected batch, or the optional `REGISTRATION_SECRET_PASS` master override. On
  success the student is enrolled in **all** selected batches (single bulk insert;
  `23505` treated as idempotent). No schema change — `student_batches` is already m2m.
- `/signup` swaps the single `<select>` for a checkbox list; the code field label
  says "for any one selected batch".

**Security tradeoff (accepted, product decision):** requiring only one matching code
means a student who knows **one** batch's code can enroll into the **others** they
select in the same signup, weakening the per-batch gate from D18. This was chosen
deliberately for UX at a single-teacher center where the teacher controls the codes
and the roster (and can remove mis-enrollments). The safer alternative — enroll only
in batches whose code matches — was rejected as too fiddly for the operator. Teacher
add/remove (D14) remains the authoritative roster control.

**Header batch switcher:**
- `GET /api/student/batches` returns the student's enrolled batches (RLS-scoped;
  public-safe fields only, never `secret_pass`).
- `components/providers/BatchProvider.tsx` (mounted in the root layout inside
  `AntdProvider`) fetches those batches lazily **only on `/student` routes** and
  holds the active selection in state + localStorage (`null` = "All batches"). A
  stale selection (student removed from that batch) reconciles to "All".
- `AppShell.tsx` renders a header `<select>` **only** when `section === "student"`
  and the student has **>1** batch. The `/student` dashboard filters its test list
  by the active batch (rows now carry `batch_id`); one-batch students are unaffected.

**Verify:** `npx tsc --noEmit` clean. Not click-tested (no `.env` in repo).

## D24 — Study Material: teacher PDF notes shared to a batch (F13) — DONE

**Context:** the maintainer asked for a new **Study Material** feature — a teacher
shares material with a batch; students of that batch can see and download it. For
now only the **Notes** kind (a PDF with title + description); more kinds come later.
F12 already stubbed a "Study Material" card on the student home as *Coming soon* —
this makes it live.

**Storage — private Supabase Storage bucket + signed URLs (not a public bucket, not
base64-in-DB):**
- PDF bytes go in a new **private** `study-material` bucket (created idempotently by
  the migration, guarded by a `DO` block that no-ops if the `storage` schema is
  absent, so the SQL is safe on a bare Postgres). Metadata (title, description,
  `file_path`, size, mime, `kind`) lives in a new `study_materials` table.
- **All object access is server-side via the service role:** uploads on `POST`, and
  a short-lived (~60 s) **signed URL** minted on download *after* the caller is
  authorized. A public bucket would leak any file to anyone with the URL; base64 in
  Postgres bloats the row and the API JSON. Signed URLs keep the bytes private while
  letting the browser download directly from storage (no proxying multi-MB files
  through the Node route).
- **No `storage.objects` RLS policies needed:** because every object op goes through
  the service-role client (which bypasses storage RLS), the bucket stays closed to
  the browser and we don't maintain a parallel storage policy set. The
  `study_materials` **table** still gets full RLS (teacher CRUD; student SELECT
  enrolled + non-archived), mirroring the app's defense-in-depth pattern (D11).

**Authorization — enrollment re-checked on every download:** the shared
`GET /api/study-materials/[id]/download` (`requireUser`) loads the row via the
service role, then authorizes in code: an owning teacher, or a student whose
`student_batches` contains the material's `batch_id` (else 403/404). Only then is a
signed URL minted. So access follows enrollment live — remove a student from the
batch and their next download 403s — and a leaked short-lived URL can't be replayed
for long.

**Hard-delete (not soft-delete):** the app-wide rule is "soft-delete anything with
results/history" (AGENTS §2). A study material is just a file — it has no attempts,
scores, or leaderboard bearing — so `DELETE` **hard-deletes**: remove the storage
object, then the row. A reserved `archived_at` column (+ `archived_at IS NULL` in
the student SELECT policy) is added anyway so a future soft-delete (e.g. if
materials ever gain view history) needs no migration; it's simply unused today.

**Extensibility:** `kind` is free **text** defaulting to `notes`, not an enum — the
maintainer explicitly plans more material types. A new kind is additive (no
migration, no enum ALTER); the current UI/API just fix `kind='notes'`.

**Discoverability & nav:** the F12 student-home "Study Material" card goes from
disabled to routing at `/student/study-material`; `appNav.ts` gains a **Study** tab
for both admin and student sections (+ app-bar titles). The student list respects
the header batch switcher (D23) by filtering to the active batch client-side.

**Verify:** `npx tsc --noEmit` clean · `npx eslint` (changed files) clean · `npx
next build` passes. Not click-tested live (no `.env`/Supabase Storage in the repo);
the upload/download path needs your own Supabase project with the migration applied.

## D25 — Study Material becomes subject-organized; notes accept PDF **or** image (F13) — DONE

**Context:** the maintainer refined F13: instead of a flat list of PDFs on a batch,
a teacher should **add a subject to a batch** and file notes **subject-wise** (title,
description, **image or PDF**); students should see subjects as a **folder list** and
open a folder to read that subject's notes.

**Schema — a `subjects` folder table + a nullable `subject_id`, batch_id kept
denormalized:**
- New `subjects(batch_id, teacher_id, name, archived_at)` hangs off `batches`. A
  `study_materials` row gains `subject_id` (FK, `ON DELETE CASCADE`). It is
  **nullable** so the migration is additive (any legacy pre-subject row stays valid;
  such rows simply don't appear in a folder).
- `study_materials.batch_id` is **kept and denormalized** to the subject's batch
  rather than dropped. This is deliberate: the D24 RLS (`is_enrolled(batch_id)`) and
  the download route's enrollment check both key off `batch_id`, so keeping it means
  **no change** to answer-secrecy-grade access code — the subject is just an extra
  grouping layer above the same batch-scoped authorization. The server sets
  `batch_id` from the subject on insert; the client never picks it independently.
- Reuses the D24 private `study-material` bucket. Object path gains the subject
  segment and the real extension: `<batch_id>/<subject_id>/<uuid>.<ext>`.

**Files — PDF or image, validated server-side:** `POST /api/study-materials` now
accepts `application/pdf` **and** common `image/*` types (`png`, `jpeg`, `webp`,
`gif`, `svg` blocked — script risk), ≤ 25 MB, checked on both the client (fast
feedback) and the server (authoritative). The extension is derived from the mime so
the stored object + signed-download filename stay sensible. `kind` stays `notes`.

**Subjects API mirrors the notes API's guards:** `POST /api/subjects` verifies the
batch belongs to the teacher; `DELETE /api/subjects/[id]` is a hard-delete (a folder
has no results/history) that first removes its notes' storage objects (best-effort)
so the FK cascade can't orphan bytes. `GET /api/subjects` / `GET /api/student/subjects`
return note counts so the folder cards can show them. The student notes list is now
`?subject=`-scoped and **re-checks** the student is enrolled in that subject's batch
before returning rows (defense-in-depth over RLS).

**UI:** admin `/admin/study-material` becomes batch → subject folders → notes (Add
subject / Add notes / delete both). Student `/student/study-material` is a folder
grid; a new `/student/study-material/[subjectId]` lists a folder's notes. The header
batch switcher (D23) still filters. Nav/titles updated in `appNav.ts`.

**Verify:** `npx tsc --noEmit` clean · `npx eslint` (changed files) clean · `npx
next build` passes. Not click-tested live (no `.env`/Supabase Storage in the repo).

## D27 — Dual file storage: Supabase + Cloudinary, switchable per env (F13/F14) — SUPERSEDED by D34

> **Superseded by D34:** file storage is now **Cloudflare R2 only**. The
> provider-agnostic `utils/storage.ts` layer and the per-row `storage_provider` stamp
> described here **remain**, but the Supabase-Storage and Cloudinary backends were
> removed; `STORAGE_PROVIDER`/`CLOUDINARY_*` env vars are gone. The rest of this entry is
> kept for history.


**Context (maintainer request):** file uploads (Study-Material notes F13, `file`-kind
Homework F14) go to a private Supabase Storage bucket. The **Supabase free tier caps
storage**, so once it fills up the maintainer wants NEW uploads to go to **Cloudinary**
instead — without breaking the files already on Supabase and without a code change per
upload. "Manage the file upload on both."

**Resolution — a provider-agnostic storage layer + a per-row provider stamp:**
- **`utils/storage.ts`** abstracts the private store behind three server-only calls —
  `uploadObject`, `signedUrl`, `removeObjects` (+ `toStoredFile`, `activeUploadProvider`).
  Both features call these instead of touching `supabase.storage` directly, so a single
  place knows about both backends. Study-Material (upload/download/delete + subject-delete)
  and Homework (`file` upload/download/delete) routes were rewired to it; behaviour and
  the download JSON (`{ url }`) are unchanged.
- **`STORAGE_PROVIDER` env chooses where NEW uploads land** (`supabase` default |
  `cloudinary`). Flip it to `cloudinary` when Supabase fills up — no redeploy of logic,
  just config + the three `CLOUDINARY_*` secrets.
- **Every file row records its own provider** — new `storage_provider` column on
  `study_materials` and `homework` (migration `20260918160000_storage_provider.sql`,
  additive/idempotent, default `supabase`, CHECK-constrained). Download/delete **dispatch
  per-row**, not per-env, so files uploaded to Supabase before the switch keep serving
  from Supabase forever, and Cloudinary files serve from Cloudinary — the two coexist.
- **`file_path` is now provider-relative:** a Supabase object path, or a Cloudinary
  `public_id`. The DB column and its meaning are otherwise unchanged (additive).

**Cloudinary specifics (why these choices):**
- Files are uploaded as **private `authenticated` `raw` assets.** `raw` stores the
  original bytes untouched and dodges Cloudinary's default block on delivering PDFs
  (which `image`-type PDF delivery hits); `authenticated` means a raw guessed URL 401s —
  a **signed** URL is required, mirroring Supabase's private bucket. The `public_id`
  carries the real extension so type/name survive.
- **Download** mints an **expiring** signed link via `private_download_url` (forces an
  attachment, preserves the original filename). **Inline view** uses a signed
  `authenticated` delivery URL. Both are unguessable; as with Supabase, the route
  **re-authorizes on every request** (owning teacher / enrolled student) before minting.
- **Tradeoff:** the inline-view delivery URL is signature-protected but not
  time-limited unless the Cloudinary account enables token-based auth (the download link
  *does* expire). Acceptable: access is still gated by the authorized route + an
  unguessable signature, and it matches standard Cloudinary private-asset usage. Also,
  a `raw` PDF may download rather than render inline in some browsers — the Download
  button is unaffected. Used the official `cloudinary` SDK (v2) rather than hand-signing
  URLs, since the signature rules are fiddly and can't be verified here without live keys.

**Security unchanged:** neither store is public; the service role / Cloudinary secrets
never reach the browser; the download route authorizes before every mint. No RLS change
(the metadata tables' policies already gate the rows; the bytes were never browser-reachable).

**Verify:** `npx tsc --noEmit` clean · `npx eslint` (changed files) clean · `npx next
build` passes. Not click-tested live (no `.env`/Supabase/Cloudinary keys in the repo);
the Cloudinary path needs a Cloudinary account + `STORAGE_PROVIDER=cloudinary`.

## D28 — Multiple files per note / file-homework + 100 MB upload cap (F13/F14) — DONE
**Ask:** the maintainer wanted a teacher to attach **several** PDFs/images to one
Study-Material note and to one file-Homework (not one file each), and a larger upload
ceiling (asked "up to 1 GB").

**Data model — child file tables (chosen over "N rows" or a JSON array):** a note /
a file-homework is one parent; its files are rows in new child tables
`study_material_files` / `homework_files` (`storage_provider`, `file_path`,
`file_name`, `file_size`, `mime_type`, `order`, FK `ON DELETE CASCADE`). This keeps a
file-homework a single "mark done" assignment (N rows would split it into N
homeworks) and a note a single title/description. Migration
`20260921160000_multi_file_uploads.sql` is additive/idempotent: creates the tables +
RLS (mirroring each parent's teacher-CRUD / student-enrolled policies), **relaxes**
(does not drop) the NOT NULL on `study_materials.file_path`/`file_name`, and
**backfills** every existing single-file parent into its child table so all reads use
one uniform path. The parent's inline `file_*` columns are **kept** (D27 storage layer
+ any old rows) but are legacy; new uploads write only child rows.

**Server/API:** `POST /api/study-materials` and the file branch of `POST /api/homework`
now read `form.getAll("file")`, validate each, insert the parent, upload each file and
insert a child row (rolling back all objects + the parent on any failure). List/detail
+ student APIs attach a `files[]` array (public metadata only — id/name/size/mime);
the download routes take `?file=<id>` (verified to belong to the parent; default =
first file) and still authorize the **parent** before minting a signed URL. New
`utils/files.ts` centralizes the child-file loaders + the download resolver + bulk
delete. `DELETE` of a note/homework/subject removes every child object (per provider)
before the rows cascade.

**Upload cap — 100 MB, not 1 GB (maintainer's informed call):** buffered multipart
uploads that large risk server memory / host body limits, so `MAX_FILE_BYTES` is
**100 MB** (`utils/studyMaterial.ts`, `MAX_FILE_LABEL`), also raising Supabase's
`config.toml` `file_size_limit` to `100MiB`. Per-file cap; up to 20 files per item
(`MAX_FILES_PER_ITEM`). The current path still buffers each file in memory; streaming
directly to the provider is the follow-up if genuinely large files are needed.

**UI:** admin study-material + homework-create uploads are `multiple`; each note /
file-homework renders its files as a list with per-file View/Download (student folder
view + student homework detail likewise). Copy updated to "up to 100 MB / up to 20
files".

**Verify:** `npx tsc --noEmit` clean · `npx eslint` (changed files) clean · `npx next
build` passes. Not click-tested live (no `.env`/Storage keys). Landed alongside a
concurrent F15 (push) + D29/D30 (batch-first drill) refactor; merges were clean (both
sides read the new `files[]` shape).

## D29 — Admin Tests / Homework / Study-Material are batch-first drill-downs
The three admin content screens are heavily batch-scoped, so a flat list forced the
teacher to eyeball a `Batch` column and gave no per-batch overview. Reworked all three
to open on a **batch grid** (one premium card per batch with the live count of its
tests / homework / subjects) and **drill down** from there:
- **Tests:** batch grid → a batch's test cards → `/admin/quizzes/[id]` detail.
- **Homework:** batch grid → a batch's homework cards → **new** `/admin/homework/[id]`
  detail (created this pass; homework had no detail page before, so its per-card
  delete lived on the list).
- **Study Material:** batch grid → a batch's subjects (folders) → a subject's notes.

**Actions move to the deepest/detail level.** Per the request, the batch and
intermediate grids are navigation-only — **edit / delete / view / download / add**
live on the detail page (tests: the existing `[id]` hub already carried Edit/Delete;
homework: the new `[id]` hub; study material: the notes level). This keeps list
surfaces calm and prevents mis-taps on destructive controls.

**How it's built (no API/schema change):**
- Counts are derived **client-side** by grouping the existing list endpoints
  (`/api/tests`, `/api/homework`, `/api/subjects`) by `batch_id` and joining against
  `/api/batches` (so batches with **zero** items still appear). One extra fetch per
  page; no new endpoint. Counts therefore match exactly what the drill-down shows
  (both exclude archived rows), unlike `batches.test_count` which counts archived too.
- Drill state is in-component (a small `useDrillStack` hook, `components/admin/`) with
  an in-page **breadcrumb + back** as the "up" affordance. We deliberately keep the
  state out of the URL and out of `history.state`: `useSearchParams` would force a
  Suspense boundary in these `"use client"` pages, and writing `history.state` risks
  clobbering the Next App Router's own routing state. Opening a detail **route**
  (`router.push`) is a normal navigation; returning remounts the page at the batch
  grid (acceptable — the breadcrumb makes the level obvious).
- Shared premium `components/admin/BatchPicker.tsx` renders the batch card grid
  (gradient icon tile, count pill, hover-lift, `.tap`) for a consistent look.

## D30 — Student push notifications via Web Push / VAPID (F15) — IN PROGRESS

**Context (maintainer request):** "design PWA notifications for students for homework,
tests, study material." Students should get a native-style alert the moment new work
is posted — even with the app closed.

**Why Web Push (not FCM SDK / polling / email):**
- The app is already a PWA with a service worker (F11). **Web Push (VAPID)** is the
  standard, dependency-light way to reach an installed PWA when it's closed — no
  Firebase project, no native APK, no third-party SDK in the client bundle. It rides
  the exact SW we already ship; we only add `push`/`notificationclick` handlers.
- Polling would drain battery and never fire while the app is closed; email is not the
  "app notification" the maintainer asked for. FCM would work but adds a heavy SDK +
  Google project for no gain over raw Web Push here.
- The server signs with a VAPID keypair via the `web-push` library (server-only). Only
  the **public** key reaches the browser (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`) — it must, to
  subscribe. The private key + `VAPID_SUBJECT` stay in env.

**Data — two additive tables (`20260921180000_push_notifications.sql`):**
- `push_subscriptions` (one row per device endpoint) — written **server-side via the
  service role** after `requireUser`; `user_id` is always the authed user, never
  client-supplied. A `404`/`410` from the push service prunes the row. RLS: own-row
  SELECT only, **no client writes** (mirrors the app's `quiz_attempts` stance).
- `notification_events` — **unique `(type, ref_id, user_id)`**. Each fan-out *claims*
  its rows first (`upsert … ignoreDuplicates`) and only pushes the newly-claimed users.
  This is what makes the periodic test-live cron **idempotent** and re-publish a no-op,
  without tracking per-quiz "reminded" flags on the quizzes table.

**Triggers — synchronous best-effort fan-out + one cron:**
- Publish-time events (homework published, study-material note added, test published)
  fan out **inline** in the existing POST/PUT handlers to students enrolled in the
  batch. Coaching batches are small, so awaiting the fan-out is fine; it's wrapped so a
  push failure **never** breaks creating the content (the create still returns 200).
- The **"test is live"** reminder is time-based, so it needs a scheduler. Rather than
  add cron infrastructure to the app, we expose `GET /api/cron/notify` guarded by a
  `CRON_SECRET` bearer token and let the deploy platform drive it (**Vercel Cron** or
  Supabase `pg_cron`) every few minutes. It scans published, non-archived tests whose
  `scheduled_at` passed within a short look-back window; dedupe handles repeats.

**Security unchanged:** payloads carry only a title + item name + deep link — never
answers or private data (F10 intact). No caching change to the SW (F11 intact). The
whole feature **no-ops cleanly when VAPID is unconfigured** — `web-push` isn't set up,
the toggle hides, and every trigger returns early — so the app builds and runs exactly
as before without keys.

**Opt-in:** browsers require a user gesture for notification permission, so a `PushToggle`
bell on the student home drives subscribe/unsubscribe and reflects live permission
state. **iOS caveat:** web push only works for an installed PWA on iOS 16.4+.

**Verify:** `npx tsc --noEmit` · `npx eslint` (changed files) · `npx next build`. Live
push needs a VAPID keypair (`npx web-push generate-vapid-keys`) in `.env.local` and a
cron hitting `/api/cron/notify` with `CRON_SECRET`; not click-tested here (no keys in
the repo).

## D31 — Manual question editor: tabbed text/image for question + explanation (F3/F14) — DONE

**Context (maintainer request):** in the manual question editor modal, let a question
be entered as **basic formatted text (bold + bullet/numbered list)** *or* as an
**image** (horizontal screenshots of a printed question), with a **tab switch**
between the two; make the **explanation** likewise text-or-image; keep the four
**options** as text but tidy their UI/UX; and share one editor everywhere it appears.

**Why store content in the existing `question_text`/`explanation` text columns (no
schema change):**
- The content is **self-describing**, so no new column or migration is needed and the
  API/JSON contract stays unchanged (additive rules honoured):
  - an **image** is stored as an inline `data:image/…;base64,…` **data URI** (detected
    by the `data:image/` prefix);
  - **formatted text** is stored as a small **HTML subset** (`b/strong/i/em/u/p/br/
    ul/ol/li`) detected by the presence of those tags;
  - anything else (all legacy + AI-generated questions) is treated as **plain text**
    and rendered exactly as before — full backward compatibility.
- **Data-URI (not upload-to-storage)** was chosen deliberately (maintainer decision):
  question images aren't secret (the whole question body is already shown to enrolled
  students), so the private signed-URL layer (`utils/storage.ts`, D27) — built for
  repeated inline display it does not suit — is overkill. Inlining keeps it fully
  self-contained (no bucket, no endpoint, works offline in the PWA). Trade-off: larger
  rows (~100 KB–1 MB per image); the editor caps images at **2 MB** to bound this.

**Security — render-time sanitize (`utils/richText.ts#sanitizeHtml`):** stored HTML is
teacher-authored, but is still sanitized **at render** to a strict **attribute-free
allowlist** (script/style/comments dropped; every surviving tag keeps only its name),
so no event handlers or `javascript:` URLs can ride in. Options remain plain React text
(auto-escaped). Answer secrecy (F10) is untouched — `explanation` (text *or* image data
URI) stays column-REVOKEd, so an explanation image never reaches a student mid-attempt.

**One shared component:** the previously **triplicated** `EditQuestionModal` (test
wizard, test edit, homework create) is replaced by
`components/admin/QuestionEditorModal.tsx` (+ `RichTextInput`), and all six question/
explanation **render sites** (admin previews + student take/review) go through
`components/QuestionContent.tsx`.

**Verify:** `npx tsc --noEmit` · `npx eslint` (changed files) · `npx next build`.

## D32 — "What's new" for students: client-seen registry, not per-student DB state (F16)
Students asked to *know* when the teacher adds or changes a test / homework / study
note — an alert count on the home section cards and a New/Updated tag on the list
cards. Two ways to track "has this student seen it": a server-side per-student read
table, or a client-side seen registry. We chose the **client registry**:
- Each item carries an **activity signature** = `greatest(created_at, updated_at)`
  (for a study **folder**, the latest note activity + note count). To make "updated"
  detectable at all, an additive migration (`20260921200000_updated_at_tracking.sql`)
  gives `quizzes`/`homework`/`study_materials` an `updated_at` column kept current by a
  shared `set_updated_at()` BEFORE-UPDATE trigger. "Added" already came from `created_at`.
- The browser remembers, per section, the signature it last saw per item id in
  **localStorage** (`utils/whatsNew.ts`). new = id unseen; updated = id seen but
  signature changed; else seen. `markSeen` **merges** (never rebuilds) so marking a
  batch-filtered list seen can't drop another batch's state.
- `GET /api/student/whats-new` returns only `{id, sig}` per item (no titles/answers)
  for the **home** alert counts; the existing list endpoints now also emit
  `updated_at` / `activity_at` so the list pages compute the **same** signatures and
  tag individual cards. Opening a section snapshots the tags for that visit, then marks
  it seen so the badge clears next time.

**Why client-side:** it's purely presentational (mirrors F12's "home is presentational"
stance), needs no per-student write path, no new RLS, and no extra table — the unseen
state is inherently per-device and low-stakes (a wrong badge is cosmetic). Trade-off:
"seen" doesn't sync across a student's devices (each device tracks its own). Acceptable
for an alert count; if cross-device sync is ever wanted, add a `seen` table without
touching the UI (the signature contract stays). No answers or private data ever ride in
the signatures — F10 secrecy is untouched.

**Verify:** `npx tsc --noEmit` · `npx eslint` (changed files) · `npx next build`.

## D33 — Posting to multiple batches = fan-out, not a new m2m (F3/F13/F14)
Admins asked to post a **test / homework / study-material note to several batches at
once** instead of one at a time. Two ways: (a) make each item many-to-many with
batches (a junction table + reworked RLS/authorization/edit, and a `batch_id` that
every read path and the enrollment-based RLS depends on would have to become a join),
or (b) **fan out** — the create screens take **multiple batches**, and the API creates
**one independent row per selected batch**. We chose **fan-out**:
- **No schema/RLS/contract change.** Each created quiz/homework/note keeps its single
  `batch_id`; the timing model, single-attempt guarantee, per-batch results/leaderboard,
  the F16 "what's new" signal, and every enrollment-based policy are untouched. Editing
  and deleting stay per-row (a batch's copy is edited/removed on its own), which matches
  how admins reason about a batch's schedule.
- **APIs accept `batchIds` (≥1); the legacy single `batchId` still works.** `POST
  /api/tests`, `POST /api/homework` (MCQ JSON + file multipart), and `POST
  /api/study-materials` verify **every** target batch belongs to the teacher, then loop:
  insert the parent row (+ questions / + files) per batch, and fan out the F15
  notification per batch. File uploads buffer the bytes **once** and re-upload per batch
  (each batch's objects live under its own `<batch_id>/…` prefix, so a batch's delete
  only removes its own files). A failure rolls back that batch's row/objects and aborts;
  earlier batches already committed are reported in the response (`ids[]`).
- **Study Material is subject-scoped** (a note lives in a per-batch subject folder), so
  fan-out there files the note into a **same-named subject in each selected batch**,
  **creating the subject when missing** (owned by the teacher). The origin subject is
  always included. This keeps the folder model intact while letting one upload seed many
  batches.
- **Response is additive:** each POST now returns `{ ids: [...], count }` (plus the
  first `id` / `status` for back-compat). The create screens only redirect on success,
  so they consume the count for the toast and ignore the rest.

**Why fan-out:** it's the smallest change that satisfies the ask without disturbing the
security-critical, per-batch invariants the rest of the app leans on; a junction table
would ripple through RLS, scoring, reporting, and the "what's new" signature for no
user-visible gain. Trade-off: editing a test's schedule in five batches touches five
rows — acceptable, and clearer than one row silently owned by five batches. Multi-select
UI reuses antd `Select mode="multiple"`.

**Verify:** `npx tsc --noEmit` · `npx eslint` (changed files) · `npx next build`.

## Open items (next passes)
- When the legacy `/home` browser-write builder is retired, tighten the teacher
  quizzes/questions write policies from `is_teacher()` to owner-scoped
  (`teacher_id = auth.uid()`).
- `/home` (legacy builder) still uses off-brand raw colours and has no dark mode;
  fold it into the design tokens or retire it in the same pass.

## D34 — File storage is Cloudflare R2 only (supersedes D27's Supabase/Cloudinary) — DONE

**Ask (maintainer):** "use Cloudflare for file upload … configure Cloudflare R2 … keep
**only** Cloudflare." So the dual Supabase-Storage + Cloudinary design (D27) is replaced
by a single backend: **Cloudflare R2**.

**Resolution — R2 behind the same storage seam:**
- The provider-agnostic seam from D27 stays: Study-Material (F13) and file-Homework
  (F14) still call only `utils/storage.ts` (`uploadObject` / `signedUrl` /
  `removeObjects` / `toStoredFile` / `activeUploadProvider`). Only the **implementation**
  changed — the Supabase-Storage and Cloudinary branches were deleted and replaced with
  one R2 implementation. The Route Handlers and the download JSON (`{ url }`) are
  unchanged.
- **R2 is S3-compatible**, so uploads use the AWS S3 SDK (`@aws-sdk/client-s3`) against
  the R2 endpoint (`https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`, `region:"auto"`),
  and reads are **presigned GET URLs** (`@aws-sdk/s3-request-presigner`,
  `SIGNED_URL_TTL_SECONDS` ≈ 60 s) — mirroring the old private-bucket model: the bucket is
  private, a raw object URL isn't reachable, and the route authorizes the caller
  (owning teacher / enrolled student) **before** minting the URL. `download` sets a
  `Content-Disposition: attachment` (original filename preserved); `view` is inline. The
  `cloudinary` npm dependency was removed.
- **One bucket, prefixed** (`R2_BUCKET`): the logical "bucket" name the features pass
  (`study-material` / `homework`) becomes the object-key **prefix**, so `file_path` is a
  self-contained R2 key like `study-material/<batch>/<subject>/<uuid>.pdf`.
- **Per-row `storage_provider` retained.** New rows stamp `r2`. Migration
  `20260929120000_storage_provider_r2.sql` (additive/idempotent) widens the four
  `storage_provider` CHECK constraints to also allow `r2` and flips the column DEFAULT to
  `r2`; `supabase`/`cloudinary` stay valid so any legacy row is still constraint-valid
  (this deployment is fresh, so there are none). `toStoredFile` returns an `r2` file.
- **Env:** `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (+
  optional `R2_ENDPOINT`). SERVER ONLY. `STORAGE_PROVIDER` and `CLOUDINARY_*` are gone
  from `.env.example`.

**Security unchanged:** the bucket is private; the R2 secret never reaches the browser;
the download route authorizes before every presign; no RLS change (the metadata tables'
policies gate the rows; the bytes were never browser-reachable).

**Verify:** `npx tsc --noEmit` clean · `npx eslint utils/storage.ts` clean · `npx next
build` passes. Live upload/view/download round-trip verified against the maintainer's R2
bucket (needs the `R2_*` keys in `.env.local`).

## D35 — Registration code depends on batch count (supersedes D23's "one code → all") — DONE

**Ask (maintainer):** "if student enroll for a batch then student should enter the
matching enroll code for that batch, and if they selected multiple batches then student
should enter global code in env `REGISTRATION_SECRET_PASS`."

**Resolution — the enrollment code's meaning is now conditional on selection count
(`POST /api/auth/register`, service-role):**
- **Exactly one batch selected** → the entered `secretPass` must equal **that batch's**
  own `secret_pass` (400 `Invalid enrollment code for the selected batch.` otherwise).
- **More than one batch selected** → the entered code must equal the global
  **`REGISTRATION_SECRET_PASS`** env — a single center-wide code the teacher hands out
  for multi-batch signups. If that env is **unset**, multi-batch self-registration is
  **disabled** (400 `Multi-batch registration is not available…`); a wrong value → 400
  `Invalid registration code for multiple batches.`
- Unchanged: all selected batches must exist and be `active` (checked before any account
  is created); on success the student is enrolled in **all** of them (bulk insert, `23505`
  idempotent); role is server-forced to `student`; `batchIds` (≥1) required with legacy
  single `batchId` still accepted.

**Why this supersedes D23.** D23 accepted a single code that matched **any** selected
batch (with `REGISTRATION_SECRET_PASS` as an optional master override that unlocked any
batch), deliberately trading the per-batch gate for UX. The maintainer reversed that: a
single-batch signup is now strictly gated by that batch's own code (no global bypass),
and the global code is repurposed as the **explicit, separate** credential required for
multi-batch signups — so knowing one batch's code no longer enrolls a student into other
batches they tick. `REGISTRATION_SECRET_PASS` is no longer a single-batch master override.

**UI (`/signup`, Tailwind):** the code field's label + placeholder switch on
`batchIds.length` ("Batch Enrollment Code" / "Registration Code"); helper copy explains
one batch uses that batch's code and multiple require the center's registration code. No
schema change; `.env.example` `REGISTRATION_SECRET_PASS` entry unchanged (still optional,
now scoped to multi-batch).

**Verify:** `npx tsc --noEmit` clean · `npx eslint app/api/auth/register/route.ts
app/signup/page.tsx` clean · `npx next build` passes. Not click-tested (no `.env` in repo).

## D36 — 2 GB uploads via direct browser→R2 presigned PUT (supersedes D28's 100 MB / server-buffered) — DONE

**Ask (maintainer):** raise the file-upload cap to **2 GB** (Study-Material notes F13,
file-Homework F14). The D28 path buffered each file **in memory in the Next route**
(`Buffer.from(await file.arrayBuffer())`) and re-streamed it to storage — unworkable at
2 GB (Node Buffer ~2 GB ceiling, server RAM, and host request-body caps, e.g. Vercel
serverless = 4.5 MB). So the cap couldn't simply be bumped; the upload path was
re-architected.

**Resolution — the bytes never touch the app server:**
- **Two-phase, direct-to-R2 (S3 presigned PUT).** (1) The browser asks
  **`POST /api/uploads/sign`** (teacher-only; ownership of the subject/batch verified
  here) for a presigned **PUT** URL per file. (2) It PUTs each file's bytes **straight to
  R2** (`utils/uploadClient.ts`, `XMLHttpRequest` for progress), sending the exact signed
  `Content-Type`. (3) It calls the finalize endpoint (`POST /api/study-materials` |
  `/api/homework`, now **JSON**) with the resulting object **keys**; the server `HEAD`s
  each key (confirms it exists, trusts the authoritative size), verifies the key sits
  under the expected `<bucket>/<owner-scoped-prefix>/`, and records the rows. A single
  presigned PUT handles up to 5 GB, so 2 GB needs no multipart.
- **Multi-batch fan-out (D33) without re-uploading.** The browser uploads **once** (to
  the origin subject/batch prefix); the finalize step **copies server-side** (R2→R2
  `CopyObject`, `utils/storage.ts#copyObject`) to each extra target — no bytes through
  the app server. Rollback per target removes its own objects (the origin's uploads only
  if the origin target itself fails) + its parent row.
- **Cap:** `MAX_FILE_BYTES` = **2 GB**, `MAX_FILE_LABEL` = "2 GB"
  (`utils/studyMaterial.ts`); still ≤ 20 files per item. Presigned PUT TTL is 1 h
  (`PUT_URL_TTL_SECONDS`) since a big upload takes time (the signature is checked when the
  PUT starts). Read (GET) URLs stay ~60 s.
- **New storage helpers:** `presignPutUrl`, `copyObject`, `headObject` added to
  `utils/storage.ts`; `uploadObject` (server-buffered upload) is retired from the two file
  routes. New client helper `utils/uploadClient.ts`; new endpoint
  `app/api/uploads/sign/route.ts`. Both admin upload screens show an upload **progress
  bar**.

**Bucket CORS (required once):** because the browser now PUTs cross-origin to R2, the
`R2_BUCKET` needs a CORS rule allowing `PUT, GET, HEAD` from the app's origin(s)
(`AllowedHeaders: *`, `ExposeHeaders: ETag`). Set it in the Cloudflare R2 dashboard
(Bucket → Settings → CORS Policy) — an Object-Read/Write API token can't manage CORS. The
presigned signature remains the real auth, so `AllowedOrigins` may be `*` or narrowed to
your domain.

**Security unchanged:** the sign route is teacher-only and verifies ownership before
handing out a PUT URL; finalize re-verifies the objects (HEAD + prefix check) and
ownership; the bucket stays private; reads are still short-lived presigned GETs authorized
per request. No answer-secrecy/RLS impact.

**Verify:** `npx tsc --noEmit` clean · `npx eslint` (changed files) clean · `npx next
build` passes. The full flow — presign PUT → direct PUT → HEAD → server-side copy → signed
GET → delete — was verified live against the maintainer's R2 bucket (`ncc`). CORS must be
set on the bucket before the in-browser upload works (dashboard step above).

## D37 — Runtime admin settings: `app_settings` table (registration code + banners) (F17) — DONE

**Ask (maintainer):** add a **settings icon in the admin header** opening a settings
screen where the admin can (1) **view and change `REGISTRATION_SECRET_PASS`** and
(2) **change the student home slider banner images** — "I will add more later."

**Problem — an env var can't be edited at runtime.** `REGISTRATION_SECRET_PASS` was read
from `process.env` (D35), and the banners were a hard-coded array in the student page. Both
needed to become **data the admin edits without a redeploy**. So settings move into the DB.

**Resolution — a small `app_settings` key-value table + a settings screen:**
- **`app_settings(key text pk, value jsonb, updated_at, updated_by)`** (migration
  `20260929130000_app_settings.sql`). RLS is **teacher-only** — no student/anon policy at
  all, so the registration code (and any future secret) is unreadable by a student JWT.
  Keys so far: `registration_secret_pass` → `{value}`; `student_banners` → `{items:[{key,alt}]}`.
- **Registration code = DB override, env = fallback.** The register route no longer reads
  `process.env` directly; it calls `getRegistrationSecret()` (`utils/settings.ts`, service
  role) → the DB setting when non-empty, else `REGISTRATION_SECRET_PASS`, else disabled. A
  deployment that only sets the env behaves exactly as before (no migration data required).
  This does **not** change D35's rule (single batch = that batch's `secret_pass`; multiple =
  this center-wide code) — only **where the center-wide code comes from**.
- **Banners = R2 images, served without exposing the row.** Admin uploads slide images via
  the existing direct-to-R2 seam (D36) under a new teacher-only **`banner`** scope on
  `/api/uploads/sign` (images only, key prefix `settings/banners/`). The list is saved via
  `PUT /api/admin/settings`; removed slides' objects are best-effort deleted.
  `GET /api/student/banners` (any authed user) reads the setting with the **service role**
  and returns **only** short-lived signed view URLs — students never read `app_settings`.
  When the setting is empty it returns the bundled `public/home/*` defaults, so the student
  home is unchanged until the admin customizes it. **Tradeoff:** custom (R2) banners aren't
  offline-cached by the PWA the way the bundled statics were; the bundled defaults remain
  the offline/fallback set. Signed GET URLs (~60 s) are minted per page load, which is
  enough to load the carousel images.
- **UI:** a **gear icon** in `AppBar` shown only on `/admin/*` → `/admin/settings` (antd),
  with a Registration-code card (`Input.Password`, show/hide, shows db-vs-env source) and a
  Banners card (thumbnail list + alt edit + remove + upload, max `MAX_BANNERS`=8). The gear
  is **not** a bottom-nav tab — settings is a rarely-visited sub-screen, so a header action +
  back arrow fits the existing shell (D17/F11) without crowding the 6 admin tabs.

**Security:** teacher-only table + admin API (`requireTeacher`); the student banner route
returns images only; the registration secret is never sent to a student and the settings
row is RLS-hidden from them. No answer-secrecy/RLS regression.

**Verify:** `npx tsc --noEmit` clean · `npx eslint` (changed files) clean · `npx next build`
passes. Not click-tested (no `.env` in repo); the banner upload needs the `R2_*` keys + the
bucket CORS from D36.

## D38 — Database moved from Supabase to MongoDB Atlas; Supabase removed entirely — DONE

**Context (maintainer request, 2026-12-11):** production went down because the Supabase
project behind `NEXT_PUBLIC_SUPABASE_URL` no longer exists (its hostname is NXDOMAIN at
Supabase's own DNS). The maintainer chose to move to **MongoDB Atlas** and to remove
Supabase from the codebase completely (client libs, migrations, CLI, env vars).

**What replaced what:**
| Was (Supabase) | Now |
|---|---|
| Postgres tables (`supabase/migrations/**`) | MongoDB collections with the **same names and field names**; `_id` is a UUID string (exposed as `id` in API JSON, so every response shape is unchanged). Schema reference: `docs/DATA-MODEL.md`. Indexes (incl. the uniqueness guarantees) are created idempotently by `ensureIndexes()` in `utils/db.ts`. |
| Supabase Auth (`auth.users` + `profiles`) | One `users` collection (`email`, `phone`, `password_hash` (bcrypt), `role`, `full_name`, `active`). Sessions are an **HS256 JWT in an httpOnly cookie** (`utils/session.ts`, `jose`), signed with `AUTH_SECRET`. |
| User-scoped client + RLS + column REVOKEs | Gone. **All** authorization is in the Route Handlers / `utils/*` helpers (it always was the primary layer — RLS was defense-in-depth). Every rule RLS used to add implicitly (student sees only published, non-archived rows in enrolled batches; teacher-only `app_settings`) is now an **explicit query filter**, and answer columns are only ever projected in teacher / grading code. |
| Service-role client | Gone — there is one server-side DB handle (`getDb()`), never reachable from the browser. |
| `auth.admin` ban (`banned_until`) | `users.active=false`; checked on login **and** on every authenticated request (`getAuthedUser`). |
| `upsert … ignoreDuplicates` / unique-violation `23505` | `updateOne(…, {$setOnInsert}, {upsert:true})` / duplicate-key error `11000`. |
| `set_updated_at()` trigger | Code sets `updated_at` on every update of `quizzes`, `homework`, `study_materials`. |
| Cascading FKs | Explicit deletes of child collections in the delete routes. |

**Why not a Supabase-compatible shim:** the maintainer asked for Supabase to be removed
completely; a PostgREST-style query builder over Mongo would keep Supabase's semantics
(and a misleading API) alive. The data layer was rewritten against the native `mongodb`
driver instead.

**Fresh start:** the old database is unrecoverable, so there is no data migration. The
teacher account is still bootstrapped from `TEACHER_EMAIL`/`TEACHER_PASSWORD` on first login.

**Ops note:** some Windows/ISP resolvers refuse the `mongodb+srv` SRV lookup
(`querySrv ECONNREFUSED`). Set `MONGODB_DNS_SERVERS=8.8.8.8,1.1.1.1` locally to resolve via
public DNS; not needed on Vercel. Atlas **Network Access** must allow Vercel's egress
(`0.0.0.0/0` on the free tier).

## D39 — Student self-registration: email OTP + admin approval; batch codes removed — DONE

**Context (maintainer request, 2026-12-11):** registration should be *verified by the
center*, not gated by shared codes. New form: Name, Phone, Email, Batch(es), Password,
optional profile picture. The email is proven with an OTP; the account then waits for
the admin to review (and optionally edit) it before the student can sign in. The admin
also manages passwords and activation. Batch enrollment codes are removed entirely.

**Decisions:**
- **Account state = `users.status`** (`pending` | `approved`) **plus** the existing
  `users.active`. A missing `status` means `approved` (all pre-D39 accounts). Only an
  `approved` + `active` user gets a session; `getAuthedUser` re-checks both per request.
- **Login reveals state only after the password checks out**, returning `403` with
  `accountState: "pending" | "deactivated"` so the login page shows a dedicated screen
  for each (instead of a generic error). A wrong password never reveals the state.
- **OTP:** 6 digits, stored **hashed** (SHA-256 with the email) in `email_otps`, 10-min
  expiry (Mongo TTL index), max 5 wrong tries, 60 s resend cooldown. The code is checked
  by the register call itself, so an account can only be created for a verified address.
- **Email transport: Gmail SMTP via `nodemailer`** (`SMTP_USER` + a Gmail App Password in
  `SMTP_PASS`) — free, no domain needed (maintainer's choice). When SMTP is unset in
  development the OTP is printed to the server log; in production sending fails with a
  clear 503.
- **Admin notification:** pending requests appear in a **Requests** tab on
  `/admin/students` (with a count). Optionally `ADMIN_NOTIFY_EMAIL` also gets an email
  per request; approval emails the student (both best-effort).
- **Profile picture:** optional; resized in the browser to ≤256 px JPEG and stored inline
  on the user as a `data:` URI (≤150 KB, validated server-side). Chosen over R2 because
  the upload happens **before** an account exists (no unauthenticated presigned PUTs) and
  the image is tiny.
- **Admin controls** (`PATCH /api/students/[id]`): approve, edit name/phone/email/batches/
  picture (also before approval), set a new password, activate/deactivate. Reject =
  delete the request.
- **Batch codes removed** (supersedes the code rules of D18, D23, D35 and the registration
  code part of D37): no `secret_pass` on batches (field + unique index dropped at
  startup), no `registration_secret_pass` setting, no `REGISTRATION_SECRET_PASS` env.
  Students pick any active batches; the admin's approval is the gate.

## D40 — Student panel UX refresh: focused test player + client-only conveniences (F20) — DONE

**Context (maintainer request, 2026-12-13):** "improve the student panel UI/UX, complete
properly everything". The student screens worked but read as raw lists: no sense of
what to do next, a long scroll of every question during a timed test, a sticky test
header that slid under the app bar, "Back to my tests" buttons that went to the home,
homework answers lost on reload, and no profile screen.

**Decisions:**
- **One-question-at-a-time player with a navigator** (the original F6 UI sketch) instead
  of a long scroll — fewer mis-taps on phones and a clear sense of progress. Answers
  still autosave through the existing PATCH; nothing about timing/scoring moved.
- **Mark-for-review and the homework draft live in localStorage**, keyed by test /
  homework id. They are study aids, not state the server must trust, so no schema or
  API change; the server still receives answers only via the existing endpoints.
- **Home "Up next" is computed client-side** from the existing `/api/student/tests` and
  `/api/student/homework` lists (already batch-scoped server-side) rather than a new
  aggregate endpoint — no duplicated visibility logic.
- **One small read-only endpoint, `GET /api/student/me`**, for the greeting + profile:
  the caller's own name/email/phone/avatar only. Students still can't edit their
  profile — the admin does (D39).
- **Shared student kit** (`components/student/ui.tsx`) so tests and homework render
  options and graded reviews identically.

## D41 — Students edit their own profile; email needs password + OTP; password change revokes other sessions (F21) — DONE

**Context (maintainer request, 2026-12-13):** students should change their own picture,
name, mobile, email and password from their panel. Supersedes D40's "students can't
edit their profile — the admin does" (the admin keeps full edit rights too).

**Decisions:**
- **Low-risk fields save directly** (name, phone, picture) via `PATCH /api/student/me`,
  reusing the registration validators (`utils/registration.ts`).
- **Email is the login identifier**, so a change needs the **current password** (an
  unattended signed-in phone can't hijack the account) **and** an OTP sent to the **new**
  address (it must be real and theirs). Same `email_otps` store and limits as D39.
- **Password change requires the current password** and **revokes other sessions**:
  sessions are stateless JWTs, so we add `users.password_changed_at` and reject any token
  whose `iat` (seconds) is earlier. The current device gets a fresh cookie. The admin's
  "Set password" sets the same field, so a reset also signs the student out everywhere —
  the expected behaviour when a password is reset for safety. Additive field; old users
  (missing) are unaffected.
- Students still can't touch role, approval status, active flag or batches.

## D42 — Admin UX refresh: global search over the batch-first drill, remembered drill path (F22) — DONE

**Context (maintainer request, 2026-12-13):** "improve UI/UX for admin pages". The
batch-first drill (D29) keeps content organised, but finding one test meant
remembering its batch, opening a test and pressing Back dropped you on the batch grid,
"Create" inside a batch didn't preselect it, and the dashboard showed counts but not
what needed doing.

**Decisions:**
- **Keep batch-first as the default, add an "All" view** (search + status filter) on
  Tests and Homework rather than replacing the drill — both are cheap client-side
  filters over lists the page already loads.
- **Persist the drill path in `sessionStorage`** (per tab, cleared with it), restored
  only after data loads and only when the batch/subject still exists. This keeps D29's
  reason for not using the URL (no `useSearchParams` Suspense boundary, no touching
  `history.state`) while fixing Back. Restoring from the async load (not a lazy
  initializer) avoids an SSR hydration mismatch.
- **Dashboard "Needs attention" is derived from existing list endpoints** (`/api/students`,
  `/api/tests`, `/api/homework`) — no aggregate endpoint, no duplicated rules.
- **Last Tailwind admin form (New batch) moves to antd**, sharing one `BatchForm` with
  Edit, per the "new admin screens use antd; don't mix systems" rule.

## D43 — Admin Students page: client-side triage, bulk approve, CSV export (F23) — DONE

**Context (maintainer request, 2026-12-13):** improve the admin Students page.

**Decisions:**
- **Triage filters are client-side** over `GET /api/students` (it already returns
  `active`, `tests_taken`, `last_activity`), so no new endpoint. "Quiet" = no test
  activity for 14 days — a nudge list, not a status.
- **Approve all loops the existing PATCH** one request at a time instead of a new bulk
  endpoint: the batch is small (registration requests), each approval keeps its own
  validation + approval email, and partial failures are reported.
- **CSV export happens in the browser** from rows the teacher can already see; values
  that start with `= + - @` are prefixed with `'` to block spreadsheet formula injection.
- **Phones get a dedicated student card** rather than `ResponsiveTable`'s generic
  label/value stack — the generic stack buried the actions and contact links.
- **Tab + drill path persist in `sessionStorage`** (as D42); pending requests still win
  the initial tab so nothing waiting for approval is missed.

## D44 — One student kit for list + detail; KPI tiles without coloured numbers (F24) — DONE

**Context (maintainer request, 2026-12-13):** improve the student detail page and keep
the two Students screens consistent.

**Decisions:**
- **Single source for student UI** (`components/admin/students.tsx`): avatar colour,
  status tags, actions + confirm wording live in one place so the list and detail can't
  drift (they had already diverged: Popconfirm vs modal, different tag colours).
- **Stat tiles keep values in text colour**; state is carried by meters, icons and
  labels (dataviz guidance: text never wears a series/status colour; status always ships
  with an icon + label). The old page painted numbers green/red.
- **Meters, not charts:** completion and average score are single ratios → meters with a
  same-hue lighter track. No trend chart — too few points per student to earn one.
- **History rows link to the test results page** so the teacher can jump to context.

## D45 — Website photos are admin settings, streamed through a referenced-only public route (F25) — DONE

**Context (maintainer request, 2026-12-13):** let the admin change the home page hero
and gallery photos.

**Decisions:**
- **Store as two `app_settings` keys** (`site_hero` = `{ main, inset }`, `site_gallery` =
  `{ items }`, each item `{ key, alt, w, h }`), like the F17 banners. Unset slot → the
  bundled photo, so the page never looks broken.
- **Public serving without exposing the bucket:** R2 stays private. A public route
  streams only objects **currently referenced** by those settings, under the
  `settings/site/` prefix, with an immutable year-long cache (each upload has a fresh
  uuid key, so replacing a photo changes its URL). Chosen over 60 s presigned URLs, which
  would break a cached/ISR public page and defeat browser caching.
- **The home page becomes ISR** (`revalidate = 300`) and the settings PUT calls
  `revalidatePath("/")` for instant updates. Settings reads are wrapped so a missing DB
  (build time) falls back to the bundled photos instead of failing the build.
- **Resize in the browser** (≤ 2000 px JPEG) before upload, and record width/height so the
  masonry gallery keeps correct aspect ratios. Custom photos render with
  `next/image unoptimized` (they are already sized; the optimizer would re-fetch them).
- **Limits:** 8 MB per photo, 12 gallery photos.

## D46 — Ranks page joins the student design; "You" via the caller's own id (F26) — DONE

**Context (maintainer request, 2026-12-13):** improve the rank page and make it
consistent.

**Decisions:**
- **Reuse the student kit** (`StudentPageHeader`, `LoadError`, list-row style) so Ranks
  reads like Tests/Homework; one row layout for phone and desktop instead of a table
  (the old stacked-table mobile view buried the rank).
- **Highlight "You" client-side** by comparing the public rows' `student_id` with the
  caller's id from `GET /api/student/me` (now returns `id` — the caller's own, so no new
  exposure). The public endpoint is untouched and still returns no avatars or contact.
- **No profile photos on the public board** — initials with the same per-student colour
  as the admin screens (`utils/people.ts`). Publishing pictures would be a privacy change.
- Medals always carry a "1st/2nd/3rd" label; accuracy is a meter with a same-hue track;
  points stay in text colour (dataviz rules, as D44).

## D47 — Default website photos are removable; empty slots show a placeholder (F25 follow-up) — DONE

**Context (maintainer request, 2026-12-13):** allow removing the default images too, and
show a placeholder image when there is no image.

**Decisions:**
- **Bundled defaults become ordinary entries.** A `SiteImage.key` may be an allowlisted
  bundled path (`/home/site/*.jpg`) as well as an upload, so the gallery editor lists
  the defaults like any photo — remove one, keep the rest, reorder. The server accepts
  only paths from the fixed allowlist (no arbitrary URLs) and never deletes them.
- **Three hero slot states:** `null` = default (unchanged meaning), an image = custom,
  `{ removed: true }` = no photo → placeholder.
- **Gallery `custom` flag** distinguishes "never edited / reset" (defaults) from "edited
  to empty" (placeholder). The old reset shape (`items: []`, no flag) still means
  defaults, so existing data is unaffected.
- **One branded SVG placeholder** (`public/home/placeholder.svg`, light, "Photos coming
  soon") instead of hiding sections, so the page layout never collapses.

## D48 — Crop-to-fit for hero photos and student banners; banners get a phone crop (F25/F17 follow-up) — DONE

**Context (maintainer request, 2026-12-13):** when the admin uploads an image whose
aspect ratio differs from what the slot needs, show the crop area so it fits.

**Decisions:**
- **In-house cropper** (fixed-aspect frame, image panned/zoomed underneath, canvas
  export) rather than a new dependency — the need is small and this keeps the bundle and
  supply chain unchanged.
- **Hero:** crop only when the photo's aspect ratio differs from the slot's by more than 3 %, otherwise upload as
  is (resized). Output ≤ 1600 px wide JPEG.
- **Banners:** the slider is 1200:420 on desktop and 16:9 on phones, so no single crop fits
  both. The cropper asks for **both frames** and the banner stores `key` (wide) plus an
  optional `mobileKey` (phone). Additive: old banners without `mobileKey` keep showing the
  single image centre-cropped. `GET /api/student/banners` signs both, the slider already
  serves `mobileUrl` via `<picture>`.
- The gallery has no fixed shape (masonry), so it isn't cropped.

## D49 — "Take photo" for AI question photos: native camera on phones, in-app camera on computers — DONE

**Context (maintainer request, 2026-12-13):** when adding a photo to make questions,
offer opening the camera directly as well as uploading from the device.

**Decisions:**
- **Phones:** a file input with `accept="image/*" capture="environment"` opens the rear
  camera app directly — best focus/quality, no permission prompt in the app.
- **Computers** ignore `capture`, so *Take photo* opens a small in-app camera
  (`getUserMedia`, rear camera preferred) that captures a JPEG frame; the stream is
  stopped when the window closes. If access is denied or there is no camera, it says so
  and offers *Upload from device* instead.
- Captured photos join the same list as uploads, so generation (`/api/generate`) is
  unchanged.
- **Choice in a popup** (maintainer follow-up): a single *Add photo* button opens a
  source picker — bottom sheet on phones (thumb-reachable, like the OS action sheet),
  centred dialog on computers. The file/camera input is triggered inside the tap handler
  so browsers still treat it as a user gesture.

## D50 — One card frame + photo row for every Settings card — DONE

**Context (maintainer request, 2026-12-13):** make the Settings page UI/UX consistent.

**Decisions:**
- Extract `SettingsCard` and `PhotoRow` (`components/admin/SettingsKit.tsx`) and build the
  hero, gallery and banner cards from them, so header, unsaved state, save placement and
  row controls are identical. The banners card moves to `components/admin/BannerSettingsCard.tsx`.
- **Save is per card and enabled only when dirty**; the page tracks each card's dirty flag
  and adds a `beforeunload` warning while anything is unsaved.
- Banners can be reordered (slide order is what students see), matching the gallery.

## D51 — AI generation: concept vs printed-MCQ modes, exam profiles, stricter prompts — SUPERSEDED by D53

**Context (maintainer request, 2026-12-13):** a photo can be a concept (then the exam
level must be specified so questions fit that exam) or a picture of ready MCQs.

**Decisions:**
- **Two modes, chosen by the teacher** (not guessed by the model): `concept` writes new
  questions; `extract` transcribes existing ones. Guessing would sometimes rewrite a real
  paper or invent questions from a question paper.
- **Exam profiles** live in `utils/examProfiles.ts` (shared by UI + API): id, label and a
  short pattern description (level, topics, style) injected into the prompt. Unknown ids
  fall back to "General competitive exam". Labels stay editable in one place.
- **Language option** (English / Hindi / as in the photo) because the target exams are
  bilingual and many students prefer Hindi.
- **Extraction reports provenance** (`answerFromImage`) so the review UI can ask the
  teacher to double-check AI-solved answers.
- **JSON mode + temperature per mode** for fewer malformed responses and faithful
  transcription; the defensive parser/validator stays as the safety net.
- **`avoid` list** of already-added questions to reduce duplicates across rounds.
- API changes are additive; old clients (no `mode`) get concept mode as before.

## D52 — Admin detail pages (homework, test, batch) share one kit and match the student detail (F27) — DONE

**Context (maintainer request, 2026-12-13):** make the homework detail page consistent, and
any other detail page left (test, batch).

**Decisions:**
- Same structure as the student detail (F24): breadcrumb, header card with actions, a
  KPI row (values in text colour, state via meters/labels), then content cards.
- **Completion uses the batch's enrolled count from the existing `GET /api/batches`**
  list (already loaded elsewhere) — no API change.
- Theme tokens replace hard-coded greens so the correct-answer highlight reads in dark
  mode; delete uses a confirm dialog like the Students pages instead of a Popconfirm.
- One kit (`components/admin/detail.tsx`) for header, KPI tiles, confirms, skeleton/error,
  question and file rows; the outcome tag + score meter move there from the student
  detail so test results and a student's history render identically.

## D53 — AI generation stays simple: one detailed teacher prompt; photos optional — DONE

**Context (maintainer request, 2026-12-13):** keep question creation as simple as before —
no mode/exam/difficulty/language controls; only improve the prompt, with the admin writing
all details in a prompt box; and allow generating MCQs from the prompt alone.

**Decisions:**
- **Remove D51's controls and `utils/examProfiles.ts`.** The teacher's free-text
  instructions (≤ 2000 chars) carry exam, level, language and any special handling.
- **One adaptive server prompt** with an explicit priority: teacher instructions first;
  then, if images contain complete MCQs, transcribe faithfully; else write new questions
  from the image content; with no images, write from the instructions alone.
- **Images are optional; at least one image or a prompt is required.**
- Kept from D51 because they are invisible to the teacher: the stricter quality rules,
  JSON mode, the `avoid` list and `answerFromImage` ("Check answer" tag).

## D54 — Rich, per-kind push notifications built server-side (F15) — DONE

**Context (maintainer request, 2026-12-13):** improve the notification UI for each
notification.

**Decisions:**
- **One builder per kind** in `utils/notifications.ts` (homework, test published, test
  live, study material) so wording, emoji, details and button label are consistent and
  easy to tune; call sites pass structured facts (due date, counts, subject) instead of
  hand-writing strings.
- **Timezone:** dates are formatted on the server with `APP_TIMEZONE` (default
  `Asia/Kolkata`) because the host runs in UTC — otherwise "Opens 3:30 AM" would appear.
- **Batch name added centrally** in `notifyBatchStudents` (one lookup per fan-out).
- The service worker renders the extra fields additively (`actions`, `badge`,
  `timestamp`, `vibrate`, `requireInteraction` only for "test is live"); older payloads
  still render. Payloads still never include answers or private data.
- New monochrome badge `public/badge-96.png` (white glyph on transparency, as Android
  requires for the status bar).

## D55 — Per-status counts next to every test/homework count (F28) — DONE

**Context (maintainer request, 2026-12-13):** wherever the number of tests or homework is
shown, show the status for each count.

**Decisions:**
- **Computed client-side** from the `GET /api/tests` / `GET /api/homework` lists the pages
  already (or cheaply) load — no new aggregate endpoint, so the numbers can't disagree
  with the lists they summarise.
- **One `StatusCounts` component**: chips with icon + label + number (never colour
  alone), zero statuses hidden to keep cards calm; same colours as `TestStatusTag` /
  `HomeworkStatusTag`.
- *Follow-up (maintainer request, 2026-12-13):* Tests and Homework now **open on the All
  list** and the switch reads **All / By batch**; the selected view is kept in
  sessionStorage (restored after data loads, like the drill path) so returning from a
  detail page lands on the same view.

