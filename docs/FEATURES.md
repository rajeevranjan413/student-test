# Features

> One entry per feature. Each has **Goal / UI / Rules / Acceptance / Status /
> Code**. This is the doc-first backlog: to change or add a feature, update the
> relevant entry here (and `ARCHITECTURE.md` / `DATA-MODEL.md` if contracts move)
> **before** writing code. Status legend: ✅ done · 🟡 partial · 🔴 pending.
>
> **Reading the older entries after D38 (MongoDB, Supabase removed):** entries F1–F17
> were written in the Supabase era. Where they say **service role**, read "server-side
> code after authorization"; **RLS / policy / column-REVOKE** is now an explicit query
> filter or projection in the API (see `DATA-MODEL.md → Access control & indexes`);
> **migrations** are now documented collections + `ensureIndexes()`; `auth.users` +
> `profiles` are the single `users` collection; `proxy.ts` is `proxy.ts`. The
> behaviour and API contracts they describe are unchanged — see F18.

Feature index:

| # | Feature | Status |
|---|---|---|
| F1 | Authentication & roles | ✅ |
| F2 | Batch management | ✅ |
| F3 | AI test-creation wizard | ✅ |
| F4 | AI question generation (endpoint) | ✅ |
| F5 | View all students | ✅ |
| F6 | Student — take a test | ✅ |
| F7 | Late / missed reporting | ✅ |
| F8 | Public leaderboard | ✅ |
| F9 | Admin dashboard | ✅ |
| F10 | RLS & data confidentiality | ✅ |
| F11 | Installable Android app (PWA) | ✅ |
| F12 | Student home page (banner + sections) | ✅ |
| F13 | Study Material (subject folders → notes: PDF/image) | ✅ |
| F14 | Homework (batch-wise: MCQ attempt + PDF/image mark-done) | ✅ |
| F15 | Student push notifications (homework · tests · study material) | 🟡 |
| F16 | Student "what's new" (new/updated badges + alert counts) | ✅ |
| F17 | Application settings (admin: registration code + student banners) | ✅ |
| F18 | MongoDB data layer + own session auth (Supabase removed) | ✅ |
| F19 | Student registration: email OTP + admin approval (no batch codes) | ✅ |
| F20 | Student panel UX refresh (home up-next, focused test player, filters, profile) | ✅ |
| F21 | Student self-service profile (picture, name, phone, email, password) | ✅ |
| F22 | Admin panel UX refresh (dashboard to-dos, search across batches, remembered drill-downs) | ✅ |
| F23 | Admin Students page UX refresh (status chips, approve all, CSV, phone cards) | ✅ |
| F24 | Admin student detail refresh + shared student kit | ✅ |
| F25 | Website photos setting (home hero + gallery) | ✅ |
| F26 | Leaderboard (Ranks) refresh, consistent with the student panel | ✅ |
| F27 | Consistent admin detail pages (homework · test · batch) | ✅ |
| F28 | Status breakdown wherever test / homework counts appear | ✅ |
| F29 | Download a test / MCQ homework as a formatted PDF (paper + answer key) | ✅ |

---

## F1 — Authentication & roles  ✅

**Goal:** Role-aware access; teacher (=admin) vs student, plus public pages.

**UI:** `/login` (chooser: Student vs Teacher), `/login/student` and
`/login/teacher` (separate, single-purpose sign-in forms — no in-form role
toggle), `/signup` (student self-register: **pick one or more batches** via a
checkbox list; the code field is **that batch's enrollment code** for a single
selection, or the **center-wide registration code** when more than one is picked
— D35), logout in header. Students enrolled in more than one batch get a **batch
switcher** in the app header (see D23). *(Tailwind — existing.)*

**Rules:**
- `proxy.ts` gates `/admin/*` (teacher) and `/student/*` (authed); redirects
  authed users off `/login`/`/signup` **and the `/` landing page** to their home
  page (teacher → `/admin`, student → `/student`), so a signed-in user never sees
  the sign-in / role-chooser screens.
- Teacher bootstrapped from `TEACHER_EMAIL`/`TEACHER_PASSWORD` (auto-provisioned on
  first login).
- **Each sign-in door only accepts its own role.** The form posts its page role as
  `expectedRole` and `POST /api/auth/login` enforces it server-side: after
  authenticating it compares the account's actual role to `expectedRole` and, on a
  mismatch, signs the session back out and returns `403` (`Please use the <role>
  login page.`). So a student cannot sign in on `/login/teacher` and a teacher
  cannot sign in on `/login/student` — the client no longer decides this by
  redirect. `expectedRole` is optional; omitted (or an unknown value) preserves the
  old any-role behaviour.
- **Student self-registration is gated by an enrollment code whose meaning depends
  on the number of selected batches (D35):** the register route (service-role)
  rejects any missing/archived selected batch, then —
  - **one batch selected** → the entered code must equal **that batch's**
    `secret_pass` (see `DATA-MODEL.md → batches.secret_pass`);
  - **multiple batches selected** → the entered code must equal the global
    **`REGISTRATION_SECRET_PASS`** env (the center-wide multi-batch code); if that
    env is unset, multi-batch self-registration is disabled (400).

  On success the student is enrolled in **all** selected batches, so `batchIds`
  (≥1) is required (legacy single `batchId` still accepted). This supersedes the
  D23 rule where one batch's code unlocked the others in the same signup.
- **Batch switcher:** `GET /api/student/batches` lists the student's enrolled
  batches; `BatchProvider` holds the active selection (persisted to localStorage,
  `null` = all). The header `<select>` shows only when a student has >1 batch and
  filters the `/student` dashboard by the chosen batch.
- Guards in `utils/auth.ts`. Public routes (`/`, `/login`, `/signup`,
  `/leaderboard`) need no session.

**Acceptance:**
- [x] Unauthed → admin route redirects to `/login`.
- [x] Authed user visiting `/`, `/login`, or `/signup` is redirected to their home
      page (teacher → `/admin`, student → `/student`) — no role chooser reshown.
- [x] Student cannot reach admin routes/APIs (middleware + `requireTeacher`).
- [x] A student's credentials are rejected on `/login/teacher` and a teacher's on
      `/login/student` (`expectedRole` mismatch → 403, session signed back out).
- [x] Logout clears session.
- [x] Public leaderboard loads with no session *(F8 done)*.
- [x] Student registers with the **batch's** enrollment code (wrong code → 400,
      never partially creates the account); can then log in.
- [x] Student can select **multiple batches** at signup and enroll in all of them
      using the global `REGISTRATION_SECRET_PASS` code; a single-batch signup uses
      that batch's own `secret_pass` (D35).
- [x] A student in >1 batch sees a **header batch switcher** that filters their
      test dashboard; a student in one batch sees no switcher.

**Code:** `proxy.ts`, `utils/auth.ts`, `app/api/auth/*`,
`app/api/student/batches`, `components/providers/BatchProvider.tsx`,
`components/layout/AppShell.tsx`, `app/login`
(chooser + `student/` + `teacher/` subroutes), `app/signup`,
`app/(protected)/student/page.tsx`.
Rationale in `DECISIONS.md D18`, `D23`, `D35`.

**Notes:** the earlier "global `REGISTRATION_SECRET_PASS`" design in F1/ARCHITECTURE
contradicted the per-batch `secret_pass` in DATA-MODEL (the source of truth) and the
signup UI's "Provided by your teacher" copy — students given a batch code got
"Invalid secret password" and could never sign in. Reconciled here toward the
per-batch code (D18).

Logout hardened so one device can switch accounts (teacher ↔ student) — D19: the
route now signs out with `scope:'local'`, swallows revoke errors, and explicitly
expires the `sb-*-auth-token` cookies (guaranteed signed-out browser, always 200);
the Sign-out control `router.replace('/login')` + `refresh` instead of a soft push.
Previously a `signOut()` 500 left cookies intact and `proxy.ts` bounced /login
back to the old dashboard, so the switch was impossible.

---

## F2 — Batch management  ✅

**Goal:** Group students into batches; tests belong to a batch.

**UI:** `/admin/batches` (list, *antd* — a **premium batch-card grid** matching the
Tests/Homework/Study-Material batch cards (D29): gradient icon tile, timing, exam
level, and stat pills for **students** & **tests** counts plus the enrollment
`secret_pass`; tapping a card drills into the detail hub. The list is
**navigation-only — no edit/delete actions live here**), `/admin/batches/new`
(create, *Tailwind*), `/admin/batches/[id]` (detail hub, *antd*: batch info +
enrolled students with add/remove + the batch's tests — the **only** place a batch
is **edited or archived**, via Edit batch + an Archive `Popconfirm`),
`/admin/batches/[id]/edit` (*antd* form → `PUT`).

**Rules:**
- Teacher-only API. Batch soft-delete = archive (`status='archived'`), never
  hard-delete. Un-enrolling a student hard-deletes the `student_batches` junction row
  (the link carries no history — results live in `quiz_attempts`).
- Students m2m with batches (`student_batches`). Enroll/remove writes go through the
  **service role** (no browser write policy on that table, D11); both guard
  `requireTeacher` **and** batch ownership.
- Public signup list via `/api/public/batches` exposes only `id,name,start_time,end_time`.
- **Edit/Archive live only on the detail hub** (`/admin/batches/[id]`). The list grid
  is navigation-only; Archive there `DELETE`s (soft) via a `Popconfirm`, then routes
  back to the list.
- A batch carries a **class timing** (`start_time`/`end_time`, time-of-day) instead of a
  free-text course. Both are required on create/edit; shown as a formatted range in the UI
  (helper `utils/batch.ts#formatBatchTiming`). The legacy `course` column is retained
  nullable but unused (D20).

**Acceptance:**
- [x] Create / list / archive a batch (teacher-only).
- [x] **Edit** batch (`/admin/batches/[id]/edit` → `PUT /api/batches/[id]`).
- [x] Batch **detail**: enrolled students + batch's tests + add/remove student.
- [x] List is a batch-card grid showing accurate student & test **counts** (+ timing,
      exam level, secret pass); no edit/delete actions on the list — those live on the
      detail hub only.
- [x] Batch has **start/end timing** (replaces course) surfaced everywhere a batch is shown.

**Code:** `app/(protected)/admin/batches/**` (list + new + `[id]` detail + `[id]/edit`),
`app/api/batches/**` (`route.ts` counts, `[id]/route.ts` detail+PUT+archive,
`[id]/students/route.ts` enroll/remove), `app/api/public/batches`. Reuses
`contactsById` (`utils/students.ts`) and `createAdminClient` (`utils/db.ts`).
Rationale in `DECISIONS.md D14`.

---

## F3 — AI test-creation wizard  ✅

**Goal:** Turn a photo of notes/book page into approved MCQs + a scheduled test.

**UI:** `/admin/quizzes/new` — a **3-step wizard** in plain language (2026-12 UX pass;
same shape as homework, shared parts in `components/admin/create/*`):
1. **Details** — test name, *who takes it* (one or more batches — N batches **fan out**
   into N independent tests, D33), *when it opens*, *how long students get*, *how many
   questions*; an optional **Marking** section (marks per correct answer, marks cut per
   wrong answer, pass marks) with a live "total marks" line.
2. **Questions** — one `QuestionBuilder`: two big choices, **Make questions with AI**
   (from photos and/or a written prompt — D53) or **Write a question**. AI drafts land in **"Check these"** with
   **Keep / Edit / Remove** (+ "Keep all"); written questions are ready immediately.
   A progress line shows "X of Y questions ready". Only ready questions are saved.
   **Adding photos (D49):** one **Add photo** button opens a popup with two choices —
   **Take a photo** and **Upload from device** (multiple) — as a bottom sheet on phones
   and a small dialog on computers (`components/admin/PhotoSourcePicker.tsx`);
   drag-and-drop still works on computers. With no photos the area is a dashed
   **placeholder** (camera icon, "Add photos of your notes", tips, **Add photo**); after
   adding, photos show as a numbered **thumbnail grid** with × to remove and a dashed
   **+ Add photo** tile. The whole area is the drop zone (highlighted while dragging). *Take photo* opens the phone's
   camera app directly (`capture="environment"`); on a computer (no coarse pointer) it
   opens an in-app camera window (`components/admin/CameraCapture.tsx`, getUserMedia)
   with Capture / Retake / Use photo, and explains if camera access is blocked. Shared
   with homework, which uses the same `QuestionBuilder`.
3. **Review & publish** — summary + **Publish now** vs **Save as draft** choice cards
   with a one-line explanation of each.
A sticky Back / Next bar sits at the bottom (the mobile bottom nav is hidden on this
screen); on phones the stepper collapses to "Step n of 3" + a progress bar.
`/admin/quizzes` is **batch-first** (D29): it first shows a premium grid of **batch
cards** (name, timing, live **test count**); tapping a batch drills into that batch's
tests as cards (title, status, schedule, questions) with a breadcrumb/back to the
batch grid. A test card opens **`/admin/quizzes/[id]`** — the test **detail hub**
(results / late-missed report) which is the **only** place a test is **edited or
deleted** (the lists carry no destructive/edit actions). `/admin/quizzes/[id]/edit`
(antd) edits an existing test: settings (title, batch, schedule, duration, marks
scheme, passing marks, **status** = draft/published/closed) plus its questions (same
MCQ editor as the wizard).

**Rules:**
- Only **approved** questions are persisted.
- **Manually added questions are auto-approved** (the teacher authored them, so they
  skip the review queue and land directly in the approved list); they can still be
  removed there. Same `{text, options[4], correctOptionKey, explanation?, difficulty?}`
  shape → same `POST /api/tests` contract; no schema/API change. The editor validates
  non-empty question content + all four options before it can be saved.
- **Question editor is tabbed text/image (D31).** The shared editor modal
  (`components/admin/QuestionEditorModal.tsx`) lets the **question** be entered as
  either **formatted text** (a lightweight `RichTextInput` — bold + bullet/numbered
  list) **or** an **image** (drag/click/paste a horizontal question screenshot),
  chosen via a Text ⇄ Image **tab**. The **explanation** has the same text-or-image
  tabs. The four **options** stay plain text (tidier consistent rows: letter badge +
  "correct" radio + highlight). Content is stored in the existing `text`/`explanation`
  fields — an image as a `data:` URI, formatted text as a small HTML subset — so the
  `POST /api/tests` contract is unchanged (D31). All render sites go through
  `components/QuestionContent.tsx` (sanitized HTML / inline image / plain text).
- Publish gated on `approved ≥ required`, with explicit confirm to publish fewer.
- Correct answers shown to the teacher here only; never sent to students (F6).
- `POST /api/tests` accepts **`batchIds` (≥1; legacy single `batchId` still works)**,
  verifies **every** batch belongs to the teacher, then **fan-outs** — creating one
  quiz (+ its questions) per batch (D33) and notifying each batch's students. It rolls
  back a batch's quiz if its question insert fails (no test left question-less), and
  returns `{ ids, count }` (+ first `id`/`status` for back-compat).
- **Edit** (`PUT /api/tests/[id]`): teacher-only, ownership re-checked (404 on
  mismatch); a changed batch must also belong to the teacher. Test **settings** are
  always editable. The **question set** may be replaced **only while the test has no
  attempts** — once any student has attempted, questions are read-only (editing them
  would corrupt already-computed scores); the API returns 409 and the UI locks the
  editor with a notice. `status` edits keep `is_published` mirrored.
- **Delete** (`DELETE /api/tests/[id]`): teacher-only, ownership-checked. A test with
  **no attempts** is hard-deleted (questions cascade). A test that already has
  attempts is **soft-deleted** (`archived_at` set) so results/leaderboard history is
  preserved; archived tests disappear from the teacher list and from students (RLS).
- Reading a test for the edit form pulls `correct_answer`/`explanation` through the
  **service-role** client (those columns are SELECT-revoked from the browser JWT, F10).

**Acceptance:**
- [x] Upload image + count + extra prompt → generate.
- [x] Approve/reject (and edit) each question individually.
- [x] Re-generate repeatedly; approved accumulate across rounds.
- [x] **Add a question + its 4 options manually** (correct one selected); it is
      auto-approved into the approved list. A test can be built entirely by hand.
- [x] **Question & explanation each accept formatted text (bold/list) OR an image**
      via a Text ⇄ Image tab; options stay plain text; students see it rendered (D31).
      Rendering keeps the formatting on the student test player, homework and review:
      line breaks (`<div>`/`<p>`, plain-text newlines) are kept, stems are medium weight so
      **bold** stands out, and lists sit beside the “Q1.” number (`.question-stem`).
- [x] Publish only when approved meets required (or admin confirms fewer).
- [x] **Select multiple batches** in Setup → one independent test is created per
      batch (fan-out, D33); each ties to its batch + schedule, status `published`.
- [x] Published test tied to batch + schedule, status `published`.
- [x] Correct answers not exposed to students (stored as key, filtered in F6).
- [x] **Edit an existing test** — settings always; questions while no attempts
      (locked read-only once attempted). Change status (draft/published/closed).
- [x] **Delete a test** — hard-delete when unattempted; soft-archive (history kept)
      when it has attempts. Archived tests hidden from students and the teacher list.

**Code:** `app/(protected)/admin/quizzes/new/page.tsx`,
`app/(protected)/admin/quizzes/page.tsx`,
`app/(protected)/admin/quizzes/[id]/edit/page.tsx`,
`app/(protected)/admin/quizzes/[id]/page.tsx` (Edit/Delete actions),
`app/api/tests/route.ts`, `app/api/tests/[id]/route.ts` (GET/PUT/DELETE),
(former SQL migration `20260917140000_quiz_archive`, removed in D38 — see `DATA-MODEL.md`),
`components/providers/AntdProvider.tsx`, `utils/constants.ts`. Shared question editor
+ renderer (D31): `components/admin/QuestionEditorModal.tsx`,
`components/admin/RichTextInput.tsx`, `components/QuestionContent.tsx`,
`utils/richText.ts`. Rationale in `DECISIONS.md D22`, `D31`.

---

## F4 — AI question generation endpoint  ✅

**Goal:** image(s) + count + extra prompt → validated structured MCQs.

**Simple form, detailed teacher prompt (D53, supersedes D51's extra controls):** the
builder card **"Make questions with AI"** has just three things — **photos (optional)**,
**How many questions?** and one large **instructions** box where the teacher writes
everything (exam, level, language, topic, "these are printed MCQs — copy them", …). It
can generate from **photos, from the instructions alone, or both** (at least one is
required).
- The server uses one adaptive prompt: the teacher's instructions take priority; if a
  photo already holds complete MCQs (and the teacher didn't ask otherwise) they are
  **transcribed exactly** (answer from the photo, else solved, with `answerFromImage`);
  otherwise new questions are **written from the photo's content**; with no photo they
  are written **from the instructions alone**.
- Quality rules in the prompt: one unambiguous correct answer; plausible same-type
  distractors; no "all/none of the above"; factually correct; numeric options computed;
  1–2 line explanation; plain maths.
- JSON output (`responseMimeType: application/json`); already-added question texts are
  sent as `avoid` (≤ 40) so new ones don't repeat.
- Review list: AI-solved transcribed questions get a **"Check answer"** tag; answers read
  from the photo get **"Answer from photo"**.

**Rules:** teacher-only; `multipart/form-data`; model `gemini-2.0-flash`
(`GEMINI_MODEL` override); strict-JSON prompt; defensive parse (strip fences,
require 4 options + valid key), drop malformed, 502 on unreadable/empty for retry;
API key server-side only.

**Acceptance:**
- [x] Endpoint accepts image(s)+count+extraPrompt, returns validated questions.
- [x] Malformed AI output handled without crashing.
- [x] API key never exposed to client.

**Code:** `app/api/generate/route.ts`. Contract detail in `ARCHITECTURE.md §5`.

**Optional next:** `GenerationLog` table for auditing (image ref, prompt, counts).

---

## F5 — View all students  ✅

**Goal:** One place to see every student + status, browsable **all-at-once** or
**batch-by-batch**, with per-student account controls.

**UI (antd):** `/admin/students` — a header **Segmented** tab switch between two
views (state kept in-component, not the URL — mirrors the D29 drill pattern):
- **All students** — `Table`/card list (name, email/phone, batches, #tests taken,
  last activity, **account status**) with text search (name/email/phone) + batch
  filter. Each row carries an **account status** tag (Active/Inactive) and an
  **actions** menu: **Activate / Deactivate** and **Delete** (`Popconfirm`). The
  name/rest of the row still opens `/admin/students/[id]` detail.
- **Batch-wise** — opens on the shared **`BatchPicker`** grid (D29): one premium
  batch card per batch with its **student count**; tapping a batch drills (via
  `useDrillStack` + `DrillHeader`) into that batch's student list — the same table +
  actions, scoped to the batch. Back/breadcrumb climbs to the batch grid.

Row click → `/admin/students/[id]` detail (profile, enrolled batches, roll-up stats,
a full test-history table with **on-time / late / missed** outcome + score, plus the
same Activate/Deactivate + Delete account controls in the header).

**Rules:** teacher-only; email/phone **and account status** come from `auth.users`
via the **service role** (`utils/students.ts`), never exposed to a student session.
- **Account status** is derived from `auth.users.banned_until` (active = not banned
  or the ban has lapsed). **Deactivate** bans the auth user (`ban_duration` far in
  the future) so they can't sign in; **Activate** clears the ban (`ban_duration:
  "none"`). Both via `PATCH /api/students/[id]` (service role, teacher-only).
- **Delete** (`DELETE /api/students/[id]`, teacher-only, service role) hard-deletes
  the **auth user**; every child row (`profiles`, `student_batches`, `quiz_attempts`,
  `homework_attempts`, push rows) cascades via `ON DELETE CASCADE`. This is an
  intentional exception to soft-delete: removing an account is the admin's explicit
  destructive choice and is gated behind a `Popconfirm`. Both routes 404 on a
  non-student id (never touch a teacher account).
- History outcome is **derived server-side** (`deriveOutcome`, `utils/test.ts`) so
  missed/late flags are authoritative, and it covers non-attempted tests so `missed`
  surfaces.

**Acceptance:**
- [x] Searchable/filterable student list (All-students view).
- [x] Header tab switch between **All students** and **Batch-wise**.
- [x] Batch-wise view lists batches with **student counts**; tapping one shows that
      batch's students (same actions).
- [x] **Activate / Deactivate** a student account (a deactivated student can't log in).
- [x] **Delete** a student account (cascades its enrollments/attempts).
- [x] Student detail with test history + late/missed flags + account controls.

**Code:** `app/(protected)/admin/students/page.tsx` (tab switch + batch drill +
row actions) + `app/(protected)/admin/students/[id]/page.tsx` (detail + controls),
`GET /api/students` (roster + `active`), `GET`/`PATCH`/`DELETE /api/students/[id]`,
`utils/students.ts` (contact + account-status lookup), reuses
`components/admin/BatchPicker.tsx` · `DrillHeader.tsx` · `useDrillStack.ts` and
`GET /api/batches` (batch list + student counts). Header links `/admin/students`.
Rationale in `DECISIONS.md D13`.

---

## F6 — Student: take a test (once, anytime after schedule)  ✅

**Goal:** A student attempts a scheduled test exactly once, any time from the
scheduled moment until the teacher closes it.

**UI (planned, antd):** `/student` home = list of their batch's tests with status
(Upcoming w/ countdown, Available now, Completed, Missed). Take-test screen: one
question view, option selectors, countdown timer, navigator, Submit.

**Rules (enforce server-side — see `DATA-MODEL.md` timing model):**
- Window: startable once `now ≥ scheduled_at`, for as long as the quiz status is
  `published`. **No time-based hard lock** — a student who misses the scheduled
  time can still take it later. Starting is blocked only before `scheduled_at`
  (`upcoming`) or once the teacher sets status `closed` (`closed`).
- **One attempt** (unique constraint + server re-check); reload never grants a second.
- Start/submit after `due` (`scheduled_at + duration`) → `is_late=true`, real
  `started_at` recorded. Each student gets their **full `duration_minutes`** from
  their own start, however late.
- No attempt while status `closed` → `missed`.
- Timer auto-submits at zero; **scoring computed server-side**.
- Correct answers **never** sent to the client during an attempt.

**Acceptance:**
- [x] Can't open before `scheduled_at`.
- [x] Only one attempt; second blocked server-side.
- [x] Late starts allowed anytime while published, flagged `is_late` with real start time.
- [x] Full duration honoured from the real start regardless of how late.
- [x] No attempt on a teacher-closed test → `missed`.
- [x] Timer auto-submits; server scores.

**Code:** `app/(protected)/student/page.tsx`,
`app/(protected)/student/tests/[id]/page.tsx`, `GET /api/student/tests`,
`GET`/`PATCH /api/student/tests/[id]`, `POST /api/student/tests/[id]/start`,
`POST /api/student/tests/[id]/submit`, `utils/test.ts` + `utils/studentTests.ts`
(shared timing/scoring). Uses `requireStudent`. Rationale in `DECISIONS.md D10`.
*(The endpoints landed under `/api/student/tests/*` rather than the earlier
`/api/me/tests` / `/api/tests/[id]/*` sketch — reporting reuses these attempts.)*

---

## F7 — Late / missed reporting (admin)  ✅

**Goal:** Admin always knows who was on-time, late, or missed.

**UI:** `/admin/quizzes/[id]` test detail — roll-up stat cards (enrolled / on-time /
late / missed / in-progress / avg score) + a results `Table` (student, status tag,
started_at, submitted_at, score + %, pass/fail) with per-status filter and column
sorting. Reached from a **View results** action on each row of `/admin/quizzes`.
The same flags will surface on the student detail (F5, when built).

**Rules:**
- Teacher-only; the test must belong to the caller (else 404, no leak).
- Reporting rows cover **every enrolled student** in the test's batch, so
  non-attempters appear as `missed` (window closed) or `pending` (still open).
- Outcome is **derived server-side** from the attempt record + the window phase
  (`utils/test.ts`): `on_time` / `late` (from `is_late`) / `in_progress` /
  `expired` (started, test closed, never submitted) / `missed` / `pending`.
  Since tests no longer time-lock (F6), `missed`/`expired` mean the **teacher
  closed** the test with no / an unfinished attempt; a non-attempter on a still-open
  test is `pending` (they can still take it), not `missed`.
- Read-only — no answers or `correct_answer` returned; teacher's user-scoped
  client reads attempts via its RLS SELECT policy (no service role needed).

**Acceptance:**
- [x] Per test, see who was on-time / late / missed with scores.
- [x] Non-attempters shown (missed vs. pending) — full enrolled cohort, not just
      those who started.
- [x] Roll-up counts + average score across the cohort.

**Code:** `GET /api/tests/[id]/results`,
`app/(protected)/admin/quizzes/[id]/page.tsx`, **View results** link in
`app/(protected)/admin/quizzes/page.tsx`. Rationale in `DECISIONS.md D12`.

---

## F8 — Public leaderboard  ✅

**Goal:** Public, no-login ranking of students.

**UI:** `/leaderboard` (*antd*, public) — ranked `Table` (rank, display name, points,
tests taken, accuracy) with a batch filter (`Select`) and top-3 medal highlight.
Responsive; linked from the landing page.

**Rules & metric (documented default):** **total points across completed
(`submitted`) attempts**, tie-broken by overall accuracy
(`Σ correct_count / Σ questions in taken tests`), then earliest submission. Read via
the **service role** (public, no session) so RLS on `quiz_attempts`/`profiles`
doesn't block the ranking. Expose only public-safe fields (display name + scores) —
**never** email/phone/answers. Batch filter restricts to that batch's tests.

**Acceptance:**
- [x] Loads with no login.
- [x] Ranking correct per metric; updates as results come in (computed live per request).
- [x] No private data exposed (only `full_name` + aggregate scores leave the server).

**Code:** `app/leaderboard/page.tsx`, `GET /api/public/leaderboard` (service role,
optional `?batch=` filter). Reuses `createAdminClient` (`utils/db.ts`)
and `GET /api/public/batches` for the filter. Rationale in `DECISIONS.md D15`.

---

## F9 — Admin dashboard  ✅

**Goal:** Replace the `/admin` stub (and the mock `/teacher` page) with real
overview: batch/student/test counts + recent items, wired to live APIs (antd).

**UI (antd):** `/admin` — three gradient stat cards (batches, students, published
tests / total) + two "recent" panels (latest batches → detail, latest tests →
results). The recent panels render **premium custom rows** (gradient icon tile,
title + meta line, hover lift + chevron; tests use a tinted status pill toned by
status, batches show student/test counts) instead of the default antd `List`.
Quick actions to create a batch/test. All data from live APIs; no mock.

**Rules:** teacher-only (already gated by `proxy.ts` + the APIs' `requireTeacher`).
Reuses existing endpoints — no new API. The mock `/teacher` page is **retired**
(now redirects to `/admin`).

**Acceptance:** [x] `/admin` shows live counts + recent batches/tests, no mock data.

**Code:** `app/(protected)/admin/page.tsx` (live antd dashboard),
`app/(protected)/teacher/page.tsx` (redirect → `/admin`). Data from `GET /api/batches`
(counts), `GET /api/students`, `GET /api/tests`. Rationale in `DECISIONS.md D16`.

---

## F10 — Row-Level Security & data confidentiality  ✅

**Goal:** Back the API-layer access control with Supabase RLS so a raw browser
query can't bypass it — above all, so a student's session can't read
`questions.correct_answer` (the take-test API strips it, but the DB didn't).

**Rules:**
- RLS enabled on all six tables; policies mirror the API model (teachers manage;
  students read own attempts + published tests/questions/batches they're enrolled
  in). Helpers `is_teacher()` / `is_enrolled()` (SECURITY DEFINER).
- `questions.correct_answer` + `explanation` column-REVOKEd from `anon`/
  `authenticated`; readable only via the service-role client.
- `quiz_attempts` has **no** browser write policy — all attempt writes go through
  the service role, so scores can't be forged client-side.
- Migrations additive & idempotent; no column renamed/dropped.

**Acceptance:**
- [x] RLS enabled on profiles, batches, student_batches, quizzes, questions,
      quiz_attempts.
- [x] A student session cannot SELECT `correct_answer`/`explanation` (column-revoked).
- [x] A student session cannot INSERT/UPDATE `quiz_attempts` (no policy) — server
      writes via service role.
- [x] Take-test, dashboard, wizard, and batch CRUD still work (typecheck / lint /
      build pass; user-scoped reads covered by SELECT policies).

**Code:** (former SQL migration `20260915140000_enable_rls`, removed in D38 — see `DATA-MODEL.md`),
`utils/db.ts`, `utils/studentTests.ts`,
`app/api/student/tests/[id]/**`. Rationale in `DECISIONS.md D11`.

**Verify against a live DB (needs your own keys):** signed in as a student, hit
`/rest/v1/questions?select=correct_answer` → permission error; `POST
/rest/v1/quiz_attempts` → blocked; normal take/submit via the app still scores.

---

## F11 — Installable Android app (PWA)  ✅

**Goal:** Let students/teachers "download" and run the web app as an Android app
without shipping a native binary. The app is a **Progressive Web App**: Chrome on
Android offers **Install app / Add to Home Screen**, and it then launches
full-screen (standalone) from the home screen like a native app.

**UI:** Install controls on the public marketing page (`/`), all driven by
`useInstallApp()` and hidden once the app is installed (standalone display mode):
- **"Student app" section** (`#app`, before the closing CTA): three perks (alerts, one-tap
  launch, light & free), the main **Install the app** button (iOS: "Add to Home
  Screen") and a decorative phone mock-up on wide screens. Footer links to it.
- **Header:** a round install button beside the call button on phones, "Get app" pill
  on wide screens.
- **Phone menu:** a full-width "Install the app" row under Call.
When the browser offers a native install prompt the button fires it directly;
otherwise (always on iOS, or after a dismissal) a bottom-sheet / dialog shows the
steps for iPhone (Safari → Share → Add to Home Screen), Android (Chrome ⋮ → Install
app) or desktop (address-bar install icon).

**Rules:**
- Manifest served from `app/manifest.ts` (`/manifest.webmanifest`): name, icons
  (192 + 512, plus a 512 `maskable`), `display: standalone`, `start_url: /`,
  `theme_color #4f46e5`, `background_color #09090b`.
- Service worker `public/sw.js` provides the fetch handler Chrome requires for
  installability + a small app-shell cache. It **never** caches `/api/*`, `/auth`,
  or cross-origin traffic, so Supabase data and sessions are always live — this
  keeps F10 (answer secrecy / RLS) intact; nothing security-critical is cached.
- **Auto-update (no reinstall):** the SW is registered with a per-deploy version
  query — `/sw.js?v=<NEXT_PUBLIC_BUILD_ID>` — and names its cache `ncc-shell-<v>`.
  Each deploy is therefore a *new* worker the browser installs; its `activate`
  step deletes stale caches, and `skipWaiting()` + `clients.claim()` make it take
  control immediately. `PwaRegister` listens for `controllerchange` and silently
  reloads once when the new worker takes over (armed only when a worker was
  already controlling, so the first-ever install never triggers a needless
  reload), and re-checks for updates on tab focus + hourly. `next.config.ts`
  computes `buildId`, inlines it as `NEXT_PUBLIC_BUILD_ID` (via `env`), and serves
  `/sw.js` with `Cache-Control: no-cache` so the worker is never held stale for
  the browser's 24h cap. Static assets use stale-while-revalidate. Result: users
  get updates on next launch **without uninstalling/reinstalling** the PWA.
- No native/APK toolchain: install is via the browser's PWA flow. A native
  wrapper (TWA via Bubblewrap, or Capacitor) is a future option and would reuse
  this same manifest + hosted HTTPS origin.

**App-shell UI (Android-native navigation):** so the installed PWA reads as a
native Android app, the whole app runs inside an app shell rendered once in the
root layout (persists across navigations, no flash):
- **Top app bar** (`AppBar`) — 56dp Material bar with a **back arrow** on
  sub-screens (history-aware, falls back to the section home), a contextual
  **title** derived from the route, and an **overflow menu** (⋮) holding the
  theme toggle + Sign out. Honours `env(safe-area-inset-top)` for the status bar.
- **Bottom navigation** (`BottomNav`) — role-aware top-level tabs (admin: Home /
  Batches / Tests / Students; student: Tests / Ranks) with icon + label and an
  active pill tint. Mobile-only (`md:hidden`); desktop keeps inline tabs in the
  app bar. Honours `env(safe-area-inset-bottom)`; hidden during a test attempt
  (immersive) to avoid mis-taps.
- **Feel:** tap-highlight removed, press-down (`.tap` active scale), page
  enter transition (`route-enter`), disabled page rubber-band — all reduced-motion
  aware. The old web-style hamburger `TopNav` (`components/layout/Header.tsx`) was
  removed in favour of this shell.
- Chrome self-hides on `/`, `/login`, `/signup`, `/home` (no `section`).

**Acceptance:**
- [x] `/manifest.webmanifest` returns a valid manifest with 192 + 512 icons.
- [x] Service worker registers on load; app is flagged installable in Chrome.
- [x] Home page shows an install control that fires the native prompt when
      available and instructions otherwise; standalone shows "App installed".
- [x] No API/auth responses are cached by the service worker.
- [x] A redeploy reaches installed PWAs on next launch (new SW installs, old cache
      cleared, page silently reloads) with **no uninstall/reinstall** required.
- [x] Bottom nav + top app bar render on admin/student/leaderboard; back arrow on
      sub-screens; nav hidden on `/`, auth pages, and during a test attempt.
- [x] `tsc --noEmit`, lint, and `next build` pass.

**Code:** `app/manifest.ts`, `public/sw.js`, `public/icon-192.png`,
`public/icon-512.png`, `components/pwa/InstallApp.tsx` (`PwaRegister` +
`InstallAppButton`), `components/layout/appNav.ts` (nav config/titles),
`components/layout/AppShell.tsx` (`AppBar` / `BottomNav` / `RouteTransition`),
app-shell CSS in `app/globals.css`; wired in `app/layout.tsx`,
`app/(protected)/layout.tsx`, and `app/(protected)/page.tsx`. Auto-update wiring:
`next.config.ts` (`buildId` → `NEXT_PUBLIC_BUILD_ID` + `/sw.js` no-cache header).

**Verify:** `curl` the dev server for `/manifest.webmanifest` and `/sw.js` (200);
in Chrome DevTools → Application → Manifest shows "installable", and mobile Chrome
shows the install prompt. `npx next build` succeeds.

**Notes:**
- **Dark-mode-on-reload fix (antd):** on a hard reload in dark mode, Ant Design
  admin surfaces (cards/tables/panels) rendered **white** on the dark page until a
  client navigation "fixed" them. Cause: `next-themes` cannot know the resolved
  theme during SSR / the first client render (`resolvedTheme` is `undefined`), so
  antd's SSR styles are always extracted in the **light** algorithm; the page then
  paints light-antd even though `.dark` is already on `<html>` pre-paint, and the
  antd cssinjs styles are only regenerated dark once the subtree remounts (which a
  navigation did). Fix in `components/providers/AntdProvider.tsx`: detect hydration
  with `useSyncExternalStore` (server/first-render `false` → then `true`), keep the
  light algorithm until mounted (so hydration matches the SSR markup), and **key
  the `ConfigProvider` by the mounted flag** so the antd tree remounts exactly once
  after hydration with the resolved theme — deterministically reproducing the
  navigation "fix". The key is stable afterwards, so later theme toggles update in
  place and don't drop React state.

---

## F12 — Student home page (banner + sections)  ✅

**Goal:** After a student signs in, land them on a friendly **home** screen (not
straight into the raw test list). The home is a hub: a banner slider up top, then
a row of section cards that route into features (Tests today; Homework and Study
Material later).

**UI (antd):** `/student` is now the **Home** page.
- **Banner slider** — an antd `<Carousel autoplay>` at the top with **6 banner
  images**. Images are **real Neeraj Competitive Classes photos** bundled under
  `public/home/*` (felicitations, toppers, classroom, campus). A short greeting
  ("Welcome back") sits above the slider. The slide list is a single `BANNERS`
  array of local `/home/*.jpg` paths so swapping a creative is a one-line edit;
  local (not remote) so the PWA can serve them offline.
- **Section cards** — a responsive grid of cards:
  - **Tests** — active, routes to `/student/tests` (the test list, moved here).
  - **Homework** — placeholder, marked *Coming soon* and disabled (feature later).
  - **Study Material** — **now active** (F13): routes to `/student/study-material`.
- The former `/student` test list moves verbatim to **`/student/tests`**
  (`/student/tests/[id]` take-page unchanged). Login still redirects to `/student`.

**Rules:**
- Home is presentational only — **no new API, no schema, no server logic.** All
  security-critical behaviour stays in F6's endpoints.
- Banners must be trivially replaceable (single `BANNERS` array). "Coming soon"
  cards are inert (no dead navigation).

**Acceptance:**
- [x] Signing in as a student lands on `/student` showing a 6-image banner slider
      of real Neeraj Competitive Classes photos (bundled under `public/home/`).
- [x] Banner auto-advances and is swipeable/navigable (antd Carousel).
- [x] Tests card opens the existing test list (now at `/student/tests`); its
      batch-switcher filtering still works.
- [x] Homework card renders as disabled "Coming soon". *(Study Material is now
      active — F13; only Homework remains a placeholder.)*
- [x] Bottom nav / app-bar gains a **Home** tab; **Tests** points at `/student/tests`.
- [x] `tsc --noEmit`, lint (changed files), and `next build` pass.

**Code:** `app/(protected)/student/page.tsx` (home), `app/(protected)/student/tests/page.tsx`
(moved test list), `components/layout/appNav.ts` (Home tab + titles).

---

## F13 — Study Material (subject folders → notes: PDF/image)  ✅

**Goal:** A teacher organizes study material by **subject within a batch**, then
files **notes** (title + description with **one or more** PDFs/images) under a
subject. Every student in the batch sees the batch's subjects as **folders** and
opens a folder to read/download all of that subject's notes. `kind` stays free text
(`notes`) so future material kinds slot in without a migration.

**Model (see `DATA-MODEL.md`):** a `subjects` row (name) hangs off a `batch`; a
`study_materials` row (the note: title/description) hangs off a `subject`
(`subject_id`) and keeps its denormalized `batch_id` (= the subject's batch) so the
existing enrollment-based RLS/authorization is unchanged. A note owns **many files**
in the child table `study_material_files` (each a PDF or common image type, D28); the
parent's legacy inline file columns are kept but nullable.

**UI (antd):**
- **Admin `/admin/study-material`** — **batch-first drill** (D29): first a premium
  grid of **batch cards** (name, timing, live **subject count**). Tapping a batch
  drills into that batch's **subjects** as folder cards (name + note count) with an
  **Add subject** action; tapping a subject drills into that **subject's notes** — the
  detail level where every action lives: **Add notes** (modal: Title, optional
  Description, an optional **"also post to" batch multi-select**, and **PDF or image**
  via antd `Upload` held client-side until submit). Choosing extra batches fan-outs the
  note into a **same-named subject in each** (created if missing), on top of the current
  subject (D33).
  per-note **View / Download / Delete**, and **Delete subject** (`Popconfirm`, cascades
  its notes + files). Breadcrumb/back climbs subjects → batch grid. The batch and
  subject grids carry no destructive actions.
- **Student `/student/study-material`** — a **folder grid of subjects** for the
  student's enrolled batches (subject name, batch tag, note count). Respects the
  header batch switcher (filters to the active batch when one is selected). Tapping
  a folder opens **`/student/study-material/[subjectId]`**, which lists that
  subject's notes each with description and **View** (inline) + **Download**
  buttons. Reached from the **Study Material** card on the student home (F12) and a
  bottom-nav / app-bar **Study** tab.

**Rules (server-enforced):**
- **Teacher-only subject writes.** `POST /api/subjects` (`requireTeacher`) verifies
  the target batch belongs to the teacher, then inserts a subject. `GET
  /api/subjects?batch=` lists the teacher's subjects (with note counts).
  `DELETE /api/subjects/[id]` re-checks ownership (404 on mismatch) and
  **hard-deletes** the subject; its `study_materials` cascade (FK) and their storage
  objects are removed best-effort first (no orphaned bytes).
- **Teacher-only note writes (direct-to-R2, D36).** The bytes are uploaded **directly
  from the browser to R2** via presigned PUT URLs from `POST /api/uploads/sign`
  (`requireTeacher`, subject ownership checked); the browser then calls
  `POST /api/study-materials` (`requireTeacher`, **JSON**) with a **`subjectId`**, an
  optional **`batchIds`** list of extra batches, and the uploaded file **keys**
  (each a PDF or image, `application/pdf` / `image/*`, ≤ **2 GB** each, ≤ 20 files). The
  server `HEAD`s each key (confirms it exists, trusts its size, checks it sits under the
  subject's prefix) and verifies the subject → batch belongs to the teacher. It resolves
  a **target subject per selected batch** — the origin subject for its own batch, and a
  **same-named, teacher-owned subject (created if missing)** in each extra batch (D33) —
  then **fan-outs**: the origin target uses the uploaded objects as-is; each extra target
  gets a **server-side R2→R2 copy** (`utils/storage.ts#copyObject`, no bytes through the
  server), recording a `study_material_files` child row (`storage_provider='r2'` +
  `file_path` = the R2 key, `order`). If a target's copy/insert fails, that target's
  objects **and** its note parent are rolled back (no orphan); it returns `{ ids, count }`.
  `DELETE
  /api/study-materials/[id]` hard-deletes (ownership-checked): it removes every file
  object **from whichever provider holds it** (per row) then the note (child rows
  cascade).
- **Students read only their batches.** `GET /api/student/subjects` (`requireStudent`)
  lists non-archived subjects (with note counts) in the student's enrolled batches
  (opt. `?batch=`). `GET /api/student/study-materials?subject=` lists a subject's
  notes after re-checking the student is enrolled in that subject's batch. RLS on
  `subjects` and `study_materials` mirrors this (teacher CRUD; student SELECT
  enrolled + non-archived).
- **File access is authorized every time.** The shared
  `GET /api/study-materials/[id]/download?file=<fileId>` (`requireUser`) authorizes
  the caller (owning teacher, or a student enrolled in the material's `batch_id`; else
  403/404), resolves the requested file (verified to belong to the note; defaults to
  the note's first file) and only then mints a short-lived / signed URL **for the
  file's own provider** (`utils/storage.ts#signedUrl`) — `?mode=download` (attachment,
  original filename) or `?mode=view` (inline). Enrollment is re-checked each time. (R2 →
  a ~60 s **presigned GET URL**; `download` sets `Content-Disposition: attachment`,
  `view` is inline — D34.)
- **Additive & idempotent:** new `subjects` + `study_material_files` tables; a
  **nullable** `subject_id` on `study_materials` + relaxed NOT NULL on its legacy file
  columns; no existing column renamed/dropped, reuses the D24 bucket. Existing
  single-file notes are backfilled into `study_material_files` (D28).

**Acceptance:**
- [x] Teacher adds a subject to a batch; it appears as a folder in the admin list.
- [x] Teacher files a note (title + description with **one or more** PDFs/images)
      under a subject; every file appears under that note in the subject's folder.
- [x] Teacher can **also post the note to other batches** in one go; each gets a
      same-named subject (created if missing) with its own copy of the note (D33).
- [x] Non-PDF/-image or oversized (> 2 GB) upload is rejected; a
      cross-teacher batch/subject is refused.
- [x] A student enrolled in the batch sees the subject folders and, opening one,
      can **view** and **download** each of a note's files; filenames are preserved.
- [x] A student **not** enrolled in the batch cannot list the subject or its notes,
      nor download them (RLS + subject/enrollment re-check).
- [x] Deleting a note removes its row + file; deleting a subject cascades its notes
      + files.
- [x] Student home **Study Material** card + a **Study** nav tab route to the folder
      view; the header batch switcher filters it.
- [x] `tsc --noEmit`, lint (changed files), and `next build` pass.

**Code:** (former SQL migration `20260917160000_study_materials`, removed in D38 — see `DATA-MODEL.md`) (bucket + notes
table, D24) + (former SQL migration `20260918120000_study_material_subjects`, removed in D38 — see `DATA-MODEL.md`)
(subjects table + RLS + `study_materials.subject_id`) +
(former SQL migration `20260921160000_multi_file_uploads`, removed in D38 — see `DATA-MODEL.md`) (child file tables +
RLS + backfill, D28), `utils/files.ts` (child-file loaders + per-file download
resolver),
`app/api/subjects/route.ts` (GET/POST), `app/api/subjects/[id]/route.ts` (DELETE),
`app/api/student/subjects/route.ts` (GET),
`app/api/study-materials/route.ts` (GET/POST — subject-scoped),
`app/api/study-materials/[id]/route.ts` (DELETE),
`app/api/study-materials/[id]/download/route.ts` (signed URL),
`app/api/student/study-materials/route.ts` (GET — `?subject=`),
`app/(protected)/admin/study-material/page.tsx`,
`app/(protected)/student/study-material/page.tsx` (folder grid),
`app/(protected)/student/study-material/[subjectId]/page.tsx` (notes in a subject),
`utils/studyMaterial.ts` (shared types + PDF/image constants),
`utils/storage.ts` (upload/presigned-URL/delete — Cloudflare R2, D34),
(former SQL migration `20260918160000_storage_provider`, removed in D38 — see `DATA-MODEL.md`) (`storage_provider` column),
`components/layout/appNav.ts` (Study tab + titles),
`app/(protected)/student/page.tsx` (F12 card → active). Rationale in
`DECISIONS.md D24`, `D25`, `D27`.

---

## F14 — Homework (batch-wise: MCQ attempt + PDF/image mark-done)  ✅

**Goal:** A teacher assigns **homework** to a batch. Two kinds, chosen on one
create screen via **two tabs**:
- **MCQ** — a question set the teacher builds **manually and/or with AI** (same
  photo → questions endpoint as Tests, `/api/generate`). Manual questions use the
  **shared tabbed editor** (`components/admin/QuestionEditorModal.tsx`): question &
  explanation each accept **formatted text (bold/list) or an image**, options stay
  plain text (D31). Students **attempt & submit** it once; graded server-side (no
  countdown timer — homework isn't timed).
- **PDF / Image** — the teacher uploads **one or more** files. Students read them
  and simply **mark the homework done** (no upload back).

**Model (see `DATA-MODEL.md`):** a `homework` row (`type` = `mcq` | `file`) hangs
off a `batch`. MCQ questions live in `homework_questions` (mirrors `questions`,
answer columns column-REVOKEd). One `homework_attempts` row per student per
homework (UNIQUE) records either a graded MCQ `submitted` attempt or a `done`
completion. A `file` homework owns **many files** in the child table
`homework_files` (D28); their bytes live in a **private** Cloudflare R2 bucket (under a
`homework/` key prefix), reached only via server-minted presigned URLs through the shared
`utils/storage.ts` layer (each file row stamps its `storage_provider` = `r2`; D34,
supersedes D27's Supabase/Cloudinary).

**UI (antd):**
- **Admin `/admin/homework`** — **batch-first** (D29): first a premium grid of
  **batch cards** (name, timing, live **homework count**); tapping a batch drills into
  that batch's homework as cards (title, type, published/draft, question-count or
  file count) with a breadcrumb/back to the batch grid. A homework card opens the
  **new** homework **detail hub** **`/admin/homework/[id]`** (full info + MCQ
  questions or attached files) — the **only** place a homework is **viewed/downloaded
  or deleted** (the lists carry no destructive actions). *Refreshed for consistency
  (D52):* breadcrumb **Homework › title**; a header card (type tile matching the list,
  shared status tag, type, batch, "created … · due …" with overdue in red) with
  **Delete** behind a confirm dialog; KPI tiles — **Students done** (x / enrolled with a
  completion meter; enrolled count from `GET /api/batches`), **Due**, **Questions** or
  **Files**, **Marking** (MCQ) — numbers in text colour; questions rendered like the
  student review (theme-token answer highlight + explanation box); files as rows with
  View / Download; skeleton loading and Retry / Back on errors. **Create homework** launches
  **`/admin/homework/new`** (batch prefilled when created from inside a batch).
  **`/admin/homework/new`** is the create screen — a **3-step wizard** matching tests (2026-12 UX
  pass): **1 Details** (first: *what kind* — "Questions (MCQ)" vs "Notes / worksheet
  (PDF or image)" as two big cards; then name, batches, optional due date,
  instructions, optional marking for MCQ) → **2 Questions** (the shared
  `QuestionBuilder`; AI drafts are reviewed with Keep / Edit / Remove) **or Files**
  (drag-drop PDFs/images) → **3 Review & publish** (summary + Publish now / Save as
  draft). Original notes:
  shared header (title, **one or more batches** (multi-select), optional due date,
  description, publish/draft — selecting N batches fan-outs into N homework, D33) then
  **Tabs**: *MCQ questions* (photo → **Generate** with the AI endpoint, plus **Add
  manually**; each question editable/removable; optional marks scheme + target) and
  *PDF / Image* (**multi-file** `Upload` with an upload **progress bar** — bytes go
  directly to R2 on submit, D36). Both submit paths post **JSON** to `POST /api/homework`
  (MCQ carries questions; file carries the R2 object keys from the presigned upload).
- **Student `/student/homework`** — homework for the student's enrolled batches
  (respects the header batch switcher), each tagged **To do** / **Done** (+ score
  for graded MCQ). **`/student/homework/[id]`** = the MCQ attempt form → submit →
  graded review, or the file view/download → **Mark as done**. Reached from the now
  **active** Homework card on the student home (F12) and a **Homework** nav tab.

**Rules (server-enforced):**
- **Teacher-only writes.** `POST /api/homework` (`requireTeacher`) accepts **`batchIds`
  (≥1; legacy single `batchId` still works)**, verifies **every** target batch belongs
  to the teacher, then **fan-outs** — creating one homework per batch (D33) and
  notifying each batch's students; it returns `{ ids, count }` (+ first `id`/`status`).
  MCQ: inserts the homework + its questions per batch (rolls back that batch's homework
  if the question insert fails). File (direct-to-R2, D36): the browser uploads the bytes
  straight to R2 via presigned PUT (`POST /api/uploads/sign`), then posts the object
  **keys** as JSON; the server validates each is a PDF/image (≤ **2 GB** each, ≤ 20 files)
  and exists (`HEAD`), then per batch inserts the homework parent and a `homework_files`
  child row per file — the **origin** batch uses the uploaded objects, **other** batches
  get a **server-side R2→R2 copy** (path `homework/<batch_id>/<uuid>.<ext>`), rolling back
  that batch's objects **and** parent on failure. `GET
  /api/homework?batch=` lists the teacher's homework with question counts + attached
  files. `GET /api/homework/[id]` returns the full homework (MCQ answers via the
  **service role**, column-revoked; file rows for `file` homework). `DELETE
  /api/homework/[id]` hard-deletes when unattempted (questions + file rows cascade,
  file objects removed) else **archives** (`archived_at`) so completion/score history
  survives.
- **Answer secrecy (mirrors F10).** `homework_questions.correct_answer`/`explanation`
  are column-REVOKEd from the browser JWT; students read only the question **body**.
  Scoring reads answers via the **service role** and `homework_attempts` has **no**
  browser write policy — every attempt/completion is written server-side, so scores
  can't be forged.
- **Students read only their batches.** `GET /api/student/homework` lists published,
  non-archived homework in enrolled batches (opt. `?batch=`) with the student's own
  attempt. `GET /api/student/homework/[id]` returns the body (no answers) + attempt +
  a graded review once submitted. `POST …/[id]/submit` grades an MCQ attempt (single
  attempt: UNIQUE + a pre-check → 409). `POST …/[id]/complete` marks a file homework
  done (idempotent). `GET /api/homework/[id]/download?file=<fileId>&mode=view|download`
  (shared, `requireUser`) authorizes teacher-owns / student-enrolled, resolves the
  requested file (defaults to the first), then mints a ~60 s signed URL. RLS mirrors
  all of this.
- **Additive & idempotent:** the F14 tables + bucket, plus the D28 `homework_files`
  child table + RLS + backfill of existing single-file homework; no existing column
  renamed/dropped; reuses the RLS helpers + the Study-Material accepted-mime rules.

**Acceptance:**
- [x] Teacher creates **MCQ** homework for a batch — builds questions **manually
      and/or via AI** — and it appears in the admin list; students can attempt it.
- [x] Selecting **multiple batches** creates one independent homework per batch
      (fan-out, D33) for both MCQ and file kinds.
- [x] Teacher creates **PDF/Image** homework (file upload) for a batch; non-PDF/-image
      or oversized upload is rejected server-side; a cross-teacher batch is refused.
- [x] A student attempts MCQ homework **once** (second submit blocked server-side),
      graded server-side; correct answers never reach the client before submit.
- [x] A student **views/downloads** PDF/image homework and **marks it done** (no
      upload); a student not enrolled in the batch can't list/open it.
- [x] Deleting unattempted homework removes it (+ file); once attempted it archives
      (history kept) and disappears from students + the teacher list.
- [x] Student home **Homework** card + a **Homework** nav tab route to the list; the
      header batch switcher filters it.
- [x] `tsc --noEmit`, lint (changed files), and `next build` pass.

**Code:** (former SQL migration `20260918140000_homework`, removed in D38 — see `DATA-MODEL.md`) (tables + RLS + bucket +
column revokes) + (former SQL migration `20260921160000_multi_file_uploads`, removed in D38 — see `DATA-MODEL.md`)
(`homework_files` child table + RLS + backfill, D28), `utils/homework.ts` (shared
types/constants), `utils/files.ts` (child-file loaders + per-file download resolver),
`utils/studentHomework.ts` (student gate + scoring + mark-done),
`app/api/homework/route.ts` (GET/POST), `app/api/homework/[id]/route.ts`
(GET/DELETE), `app/api/homework/[id]/download/route.ts` (signed URL),
`app/api/student/homework/route.ts` (GET),
`app/api/student/homework/[id]/route.ts` (GET),
`app/api/student/homework/[id]/submit/route.ts` (POST — MCQ),
`app/api/student/homework/[id]/complete/route.ts` (POST — file mark-done),
`app/(protected)/admin/homework/page.tsx` (batch-first list, D29),
`app/(protected)/admin/homework/[id]/page.tsx` (detail hub — view/download/delete, D29),
`app/(protected)/admin/homework/new/page.tsx` (two-tab create),
`components/admin/BatchPicker.tsx` + `components/admin/useDrillStack.ts` (shared batch-first drill, D29),
`app/(protected)/student/homework/page.tsx` (list),
`app/(protected)/student/homework/[id]/page.tsx` (attempt / file mark-done),
`components/layout/appNav.ts` (Homework tabs + titles),
`app/(protected)/student/page.tsx` (F12 card → active). Reuses `/api/generate`
(F4), `utils/test.ts` scoring, `utils/studyMaterial.ts` mime rules.

---

## F15 — Student push notifications (homework · tests · study material)  🟡

**Goal:** Push a native-style notification to a student's device — even when the
app is closed — the moment new work lands, so they never miss it: **homework
published**, a **study-material note added**, a **test published**, and a reminder
when a **test goes live** (its `scheduled_at` arrives). Built on the existing PWA
(F11): reuses the installed service worker, no native app/APK.

**Delivery — Web Push (VAPID):** the only mechanism that reaches a closed PWA.
- **Server** signs pushes with a VAPID keypair (`VAPID_PUBLIC_KEY` /
  `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`) via the `web-push` library — server-only,
  keys never leave the server except the **public** key (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`,
  needed by the browser to subscribe).
- **Service worker** (`public/sw.js`) gains `push` (show the notification, carrying a
  deep-link `data.url`) and `notificationclick` (focus an open tab or open the URL)
  handlers. No caching change — F10/F11 answer-secrecy/offline behaviour is untouched.
- **Client** `PushToggle` asks for `Notification` permission, `pushManager.subscribe`s
  with the public key, and POSTs the subscription to the server.

**Model (see `DATA-MODEL.md`):**
- **`push_subscriptions`** — one row per device endpoint (`user_id`, unique
  `endpoint`, `p256dh`, `auth`, `user_agent`). Written server-side (service role)
  after `requireUser`; a dead endpoint (push service returns 404/410) is auto-pruned
  on the next send. RLS: a user may SELECT only their own rows; **no client writes**.
- **`notification_events`** — an idempotency/audit log, **unique `(type, ref_id,
  user_id)`**. Every send "claims" a row first (upsert, ignore-duplicates); only
  newly-claimed users are actually pushed, so a student is never double-notified —
  essential for the periodic test-live cron, and it also makes re-publish a no-op.

**Triggers (server-enforced fan-out):** all fan-out targets **students enrolled in
the batch** and is **best-effort** — wrapped so a push failure can never break the
teacher action that triggered it.

| Event | Fires from | type | Deep-link |
|---|---|---|---|
| Homework **published** | `POST /api/homework` (mcq/file, only when `status=published`) | `homework` | `/student/homework/[id]` |
| Study-material note added | `POST /api/study-materials` | `study_material` | `/student/study-material/[subjectId]` |
| Test **published** | `POST /api/tests` / `PUT /api/tests/[id]` (publish) | `test_published` | `/student/tests/[id]` |
| Test **is live now** (`now ≥ scheduled_at`) | `GET /api/cron/notify` (scheduler) | `test_live` | `/student/tests/[id]` |

**Scheduler (test-live reminder):** a cron hits `GET /api/cron/notify`, guarded by a
`CRON_SECRET` bearer token (401 otherwise). It scans **published, non-archived** tests
whose `scheduled_at` has passed within a short look-back window and fans out a
`test_live` push; `notification_events` dedupe means each student is reminded once no
matter how often the cron runs. Wire it to **Vercel Cron** (or Supabase `pg_cron`) at
a few-minute cadence — see `.env.example` / `DECISIONS.md D30`.

**Notification content (D54):** each kind has its own rich layout, built in one place
(`utils/notifications.ts`) from the item's details — titles never carry answers or
private data (F10):
| Kind | Title | Body (line 1 · line 2) | Button |
|---|---|---|---|
| Homework | 📝 New homework | item title · "Due Mon 14 Dec, 5 PM · 10 questions / 2 files · Batch" | Open homework |
| Test published | 🗓️ New test scheduled | test title · "Opens Tue 15 Dec, 9 AM · 60 min · 50 questions · Batch" | View test |
| Test live | 🔴 Test is live now | test title · "60 min · tap to start · Batch" (stays until dismissed) | Start test |
| Study material | 📚 New notes · *Subject* | note title · "3 files · Batch" | Open notes |
Every notification adds the batch name (looked up in `notifyBatchStudents`), formats
times in the centre's timezone (`APP_TIMEZONE`, default `Asia/Kolkata` — the server
runs in UTC), shows a monochrome status-bar **badge** (`/badge-96.png`), a timestamp,
a short vibration, and a **Later** action that just dismisses it. Tapping the
notification or its main button opens the deep link (unchanged).

**Opt-in UX:** a **bell toggle** (`PushToggle`) on the student home (`/student`).
Browsers require a user gesture to grant notification permission, so it is strictly
opt-in; the toggle reflects the live permission/subscription state and hides where
push is unsupported or `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is unset. **iOS:** web push
works only for an **installed** PWA on iOS 16.4+ (Add to Home Screen) — documented in
the toggle's hint.

**Rules:**
- **Students only** are notified (fan-out is over `student_batches`); the teacher
  authoring the content isn't pushed.
- Security-critical behaviour is unchanged: notifications carry only a title + the
  item name + a deep link — **never** answers or private data. The subscription
  write trusts the authed `user.id`, never a client-supplied one.
- Additive & idempotent migration; no existing column renamed/dropped.

**Acceptance:**
- [ ] Student enables notifications from `/student`; a subscription is stored.
- [ ] Publishing homework / adding a note / publishing a test pushes enrolled
      students a notification that deep-links to the item.
- [ ] The cron pushes a "test is live" reminder once per student when `scheduled_at`
      passes (dedupe prevents repeats across runs).
- [ ] Tapping a notification focuses/opens the app at the deep link.
- [ ] A push failure never breaks creating homework/tests/notes; a stale endpoint is
      pruned.
- [ ] With VAPID unconfigured the app builds and behaves exactly as before (feature
      is a no-op, toggle hidden).
- [ ] `tsc --noEmit`, lint (changed files), and `next build` pass.

**Code:** (former SQL migration `20260921180000_push_notifications`, removed in D38 — see `DATA-MODEL.md`),
`utils/push.ts` (VAPID config + `notifyBatchStudents`/`notifyUsers` + dedupe + prune),
`app/api/push/subscribe/route.ts` (POST/DELETE), `app/api/cron/notify/route.ts` (GET),
`public/sw.js` (push + notificationclick), `components/pwa/PushToggle.tsx`,
`app/(protected)/student/page.tsx` (mounts the toggle); trigger calls added to
`app/api/homework/route.ts`, `app/api/study-materials/route.ts`,
`app/api/tests/route.ts`, `app/api/tests/[id]/route.ts`. Rationale in
`DECISIONS.md D30`.

---

## F16 — Student "what's new" (new/updated badges + alert counts)  ✅

**Goal:** When a teacher **adds** a new test / homework / study-material note or
**updates** an existing one, the student should see it at a glance: an **alert count**
on the home section cards and a **New / Updated** tag on the individual list cards, so
nothing new slips past them.

**UI (antd):**
- **Student home (`/student`)** — each section card (Tests, Homework, Study Material)
  shows an **alert count badge** (a red antd `Badge` on the icon + a "N new" tag) of how
  many items are unseen (new **or** updated) since the student last opened that section.
- **List pages** — `/student/tests`, `/student/homework`, and `/student/study-material`
  render a green **New** tag on items the student has never seen and an orange
  **Updated** tag on items whose content changed since they last saw it (shared
  `components/student/NewBadge.tsx`). For a study **folder**, an added/edited note flags
  the folder "Updated". Opening a section snapshots the tags for that visit, then marks
  the items seen so the home badge clears next time.

**Model & rules (client-tracked; see `DECISIONS.md D32`):**
- **No per-student server read-state.** Each item carries an **activity signature** =
  `greatest(created_at, updated_at)` (a study folder folds in its latest note activity +
  note count). An additive migration
  (`20260921200000_updated_at_tracking.sql`) adds an `updated_at` column + a shared
  `set_updated_at()` BEFORE-UPDATE trigger to `quizzes`, `homework`, `study_materials`
  so edits are detectable (adds already came from `created_at`).
- The browser stores the last-seen signature per item id, **per section**, in
  localStorage (`utils/whatsNew.ts`): `new` = id never seen, `updated` = id seen but
  signature changed, else `seen`. `markSeen` **merges** into the registry (never
  rebuilds) so marking a batch-filtered list seen can't drop another batch's state.
- **`GET /api/student/whats-new`** (`requireStudent`) returns only `{id, sig}` per item
  for the three sections — **no titles, answers or private data** — scoped to the
  student's enrolled batches, mirroring each list endpoint's visibility filters so the
  home counts match what's inside. The existing list endpoints now also emit
  `updated_at` / `activity_at` so the list pages compute the **same** signatures.
- Presentational + additive: no new RLS, no per-student table; answer secrecy (F10) is
  untouched (signatures carry no content). The seen-state is per-device by design.

**Acceptance:**
- [x] Home section cards show an alert count of unseen (new + updated) items; opening
      the section clears it.
- [x] A newly added test/homework/note shows a **New** tag; an edited one shows
      **Updated**; an added note flags its study **folder** Updated.
- [x] Counts/tags are scoped to the student's enrolled batches and respect the header
      batch switcher; the whats-new signal exposes no titles/answers/private data.
- [x] `tsc --noEmit`, lint (changed files), and `next build` pass.

**Code:** (former SQL migration `20260921200000_updated_at_tracking`, removed in D38 — see `DATA-MODEL.md`),
`utils/whatsNew.ts` (signatures + seen-registry), `app/api/student/whats-new/route.ts`,
`components/student/NewBadge.tsx`,
`app/(protected)/student/page.tsx` (home badges),
`app/(protected)/student/tests/page.tsx`, `app/(protected)/student/homework/page.tsx`,
`app/(protected)/student/study-material/page.tsx` (tags + mark-seen); `updated_at` /
`activity_at` added to `GET /api/student/tests`, `/api/student/homework`,
`/api/student/subjects` (+ types in `utils/homework.ts`, `utils/studyMaterial.ts`).
Rationale in `DECISIONS.md D32`.

---

## F17 — Application settings (admin)  ✅

**Goal:** A single admin screen for center-wide settings the maintainer changes at
runtime (no redeploy), starting with the **multi-batch registration code** and the
**student home banner slides**; more settings will be added here later.

**UI:** a **gear icon** in the app header (shown only on `/admin/*`) → `/admin/settings`
(*antd*). Two cards to start:
- **Registration code** — an `Input.Password` (show/hide) prefilled with the current
  multi-batch code; **Save** writes it. Helper text explains it is the code students
  need when they self-register for **more than one** batch (single-batch signups use
  the batch's own `secret_pass`, F1/D35). A note shows whether the effective value
  currently comes from the DB setting or the env fallback.
- **Student banners** — the slides on the student home carousel (F12). Shows the
  current slides (thumbnail + editable **alt** text + remove), an **Upload images**
  control to add more (direct-to-R2, reusing the F13/F14 upload seam), and **Save**.
  Up to `MAX_BANNERS` (8) slides. Saving with **no** slides clears the setting so the
  student home reverts to the bundled defaults.

**Rules:**
- **Teacher-only, server-enforced.** `app_settings` (see `DATA-MODEL.md`) has RLS with
  **only** teacher policies — a student JWT can't read it, so the registration code (or
  any future secret) never leaks. Reads/writes in the admin API use the service role
  after `requireTeacher`.
- **Registration code is a DB override, env is the fallback.** The register route
  resolves the effective multi-batch code via `getRegistrationSecret()`
  (`utils/settings.ts`): the `registration_secret_pass` setting when non-empty, else
  `process.env.REGISTRATION_SECRET_PASS`, else "disabled". No behaviour change for a
  deployment that only sets the env (D37).
- **Banners are served to students without exposing the settings row.**
  `GET /api/student/banners` (any authed user) reads the setting via the **service
  role** and returns **only** short-lived signed R2 view URLs (`{ banners:[{url,alt}] }`);
  when the setting is empty it returns the bundled `public/home/*` defaults. Banner
  image bytes live in the private R2 bucket under the `settings/banners/` prefix; the
  upload sign route (`/api/uploads/sign`) gains a teacher-only `banner` scope
  (images only). Saving a new banner list best-effort deletes the R2 objects for
  slides that were removed.
- **Additive only.** New table + new routes; nothing existing changed except the
  register route swapping a direct `process.env` read for `getRegistrationSecret()`.

**Acceptance:**
- [x] A gear icon appears in the header on admin pages (only) and opens `/admin/settings`.
- [x] Admin can view and change the multi-batch registration code; a multi-batch signup
      then requires the new code (and single-batch signups are unaffected).
- [x] With no DB code set, the env `REGISTRATION_SECRET_PASS` still works (fallback).
- [x] A student JWT cannot read `app_settings` (RLS: teacher-only).
- [x] Admin can add/remove student banner images + alt text; the student home carousel
      shows the configured slides, and reverts to the bundled defaults when none are set.
- [x] `tsc --noEmit`, lint (changed files), and `next build` pass.

**Code:** (former SQL migration `20260929130000_app_settings`, removed in D38 — see `DATA-MODEL.md`), `utils/settings.ts`,
`app/api/admin/settings/route.ts` (GET/PUT), `app/api/student/banners/route.ts`,
`app/api/uploads/sign/route.ts` (+`banner` scope), `utils/uploadClient.ts` (+`banner`
scope), `app/(protected)/admin/settings/page.tsx`,
`components/layout/AppShell.tsx` (gear icon), `components/layout/appNav.ts` (title),
`app/(protected)/student/page.tsx` (banner fetch), `app/api/auth/register/route.ts`
(uses `getRegistrationSecret`). Rationale in `DECISIONS.md D37`.

---

## F18 — MongoDB data layer + own session auth (Supabase removed)  ✅

**Goal:** production went down because its Supabase project no longer exists. Move
the database to **MongoDB Atlas** and remove Supabase from the codebase entirely,
with **no change to any page or API contract** (D38).

**Rules:**
- Same collections/field names as the old tables; `_id` is a UUID string exposed as
  `id`, so every JSON response keeps its shape.
- Auth: bcrypt password hashes in `users`; an httpOnly HS256 JWT session cookie
  (`AUTH_SECRET`). Guards re-read role + `active` from the DB on every request.
- No database-side policies: every visibility rule RLS used to add (enrolled batches,
  published, non-archived, own attempts, teacher-only settings) is an explicit filter,
  and answer fields are only projected in teacher/grading code.
- Uniqueness guarantees (single attempt, one enrollment, unique email/code,
  notification dedupe) are unique indexes created idempotently at startup.
- The legacy browser-side `/home` builder is retired (redirects to the wizard) since
  the browser can no longer write to the database.

**Acceptance:**
- [x] No `@supabase/*` packages, `utils/supabase/*`, `supabase/` folder, or Supabase env vars remain.
- [x] Teacher bootstrap login, student register (per-batch + multi-batch codes) and login,
      role doors, logout, and deactivate/delete work against MongoDB.
- [x] Batches, tests (create/edit/archive), take/autosave/submit/score, results,
      leaderboard, homework, subjects/notes, settings, what's-new and push subscribe work.
- [x] Students never receive `correct_answer`/`explanation` before submitting; students
      get 401/403 on teacher APIs; a second attempt/submission is refused.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass; a 41-check API
      end-to-end run against the Atlas cluster passes.

**Code:** `utils/db.ts`, `utils/session.ts`, `utils/auth.ts`, `proxy.ts`, every
`app/api/**/route.ts`, `utils/{files,push,settings,students,studentTests,studentHomework}.ts`,
`app/home/page.tsx`, `.env.example`. Rationale in `DECISIONS.md D38`.

---

## F19 — Student registration: email OTP + admin approval (no batch codes)  ✅

**Goal:** a student requests an account; the center verifies it. Supersedes the
enrollment-code rules in F1/F17 (D39).

**UI:**
- `/signup` (Tailwind): **Profile picture (optional)**, Name, Phone, Email, Batches
  (multi-select), Password → "Send OTP" → enter the 6-digit code (resend after 60 s) →
  "Request submitted" screen.
- `/login/student`: correct password on a **pending** account → "Account request under
  review" screen (amber); on a **deactivated** account → "Account deactivated" screen
  (red). Neither creates a session.
- `/admin/students` (antd): new **Requests** tab (count badge) listing pending
  requests with picture, contact, requested batches and time; actions **Approve**,
  **Edit**, **Reject**. Student rows/detail gain **Edit details**, **Set password**,
  activate/deactivate, and a status tag (Pending / Active / Inactive).
- Batch create/edit/list/detail no longer show a code; Settings drops the
  registration-code card.
- **Mobile-first:** below the `md` breakpoint the Requests tab renders one card per
  request (large Approve + Edit/Reject), the student detail actions become a 2-column
  button grid, the edit dialog goes near-full-width with stacked buttons, and the
  signup/login forms use 16px inputs (no iOS zoom), larger tap targets and autofill hints.
  Approval (`status`) and activation (`active`) are shown and controlled separately.

**Rules:**
- OTP: 6 digits, hashed at rest, 10 min, 5 tries, 60 s cooldown; an account can only be
  created with a valid code for that email. Emails are unique across pending + approved.
- New accounts are `status: "pending"`; only `approved` + `active` users can sign in or
  call any API. Roster, batch enrolment pickers and leaderboard show approved students.
- Admin may edit name/phone/email/batches/picture before or after approval, set a
  password (≥ 6 chars), approve, reject (deletes the request) and (de)activate.
- Picture: optional `data:image/(jpeg|png|webp)` ≤ 150 KB, resized client-side.

**Acceptance:**
- [x] Registration without a valid OTP is refused; a wrong code 5× forces a new code.
- [x] A pending student can't sign in and sees the "under review" screen; a deactivated
      one sees the "deactivated" screen; an approved, active one signs in.
- [x] Admin sees the request, can edit it, approve it, or reject it; can set a password
      and (de)activate any student.
- [x] No batch code anywhere in the UI, API, settings or env.
- [x] `tsc`, eslint (changed files), `next build` pass; end-to-end API run passes.

**Code:** `utils/mail.ts`, `utils/registration.ts`, `app/api/auth/register/otp/route.ts`,
`app/api/auth/register/route.ts`, `app/api/auth/login/route.ts`, `utils/auth.ts`,
`app/api/students/*`, `app/signup/page.tsx`, `app/login/_components/LoginForm.tsx`,
`app/(protected)/admin/students/*`, `components/admin/StudentEditModal.tsx`,
batch pages/APIs, settings page/API. Rationale in `DECISIONS.md D39`.

---

## F20 — Student panel UX refresh  ✅

**Goal:** make the student side feel finished on a phone: the home tells the student
what to do next, every list can be filtered, the test player is a focused one-question
view with a navigator, nothing is lost on refresh, and every screen has proper
loading / empty / error states. Presentational, plus one read-only endpoint. Rationale
in `DECISIONS.md D40`.

**UI (antd, all student screens):**
- **Shared kit** `components/student/ui.tsx`: `StudentPageHeader` (title + subtitle +
  extra), `ListSkeleton`, `LoadError` (message + **Retry**), `FilterTabs` (antd
  `Segmented` with per-tab counts), `OptionList` (large tappable answer cards with the
  A/B/C/D key chip), `ReviewList` (graded review with an All / Correct / Wrong /
  Skipped filter). Time copy from `utils/studentTime.ts` ("Opens in 3 h", "Due
  tomorrow", "Overdue by 2 d").
- **Home (`/student`)** — hero greets the student **by name** (avatar when set) with a
  live **Today** strip (tests to take · homework to do · tests completed); an **Up next**
  list of up to 5 actionable items (in-progress tests first, then open tests, then
  pending homework by due date, then the next upcoming test), each one tap away; the
  **banner slider** (`components/student/BannerSlider.tsx`: 16:9 on phones / 1200:420
  from tablets, fade-in `<img>` slides with a gradient fallback on error, caption from
  the slide's alt text, progress-pill indicators, hover arrows on desktop, swipe,
  pause/play, no autoplay under reduced motion; slides load eagerly because admin
  banner URLs are ~60 s presigned links). The **default slides are art-directed**: six
  chosen photos, each cropped twice around its subjects (1200:420 wide + 16:9 phone,
  `public/home/banners/`), served via `<picture>`; listed once in
  `utils/defaultBanners.ts` for both the page and the API (additive `mobileUrl` field on
  a slide). Section cards (Tests, Homework, Study Material, **Leaderboard**) keep
  the F16 alert counts. Respects the header batch switcher.
- **My Tests** — filter tabs **To do / Upcoming / Past / All** (with counts;
  defaults to To do when anything is pending, else All); sorted in-progress → open →
  upcoming (soonest) → past = completed or closed (newest). Cards show relative open time, score +
  pass/fail, and a full-width action button on phones.
- **Take test** — pre-start card with a stat grid + rules; the attempt shows **one
  question at a time** with Prev / Next, a **question navigator** (answered / current /
  marked for review / unanswered) in a bottom sheet, **Mark for review** (per device),
  keyboard shortcuts on desktop (A–D / 1–4 pick, ← / → move), a timer that turns amber
  at 5 min and red at 1 min (with a one-time toast each), an autosave indicator
  (Saving… / Saved / Not saved — retrying), and a browser leave-page warning while the
  attempt is open. The sticky header sits **below** the app bar. Submit confirms with
  answered / unanswered / marked counts. Result: score cards + filterable review. Every
  "back" button goes to `/student/tests`.
- **Homework list** — filter tabs **To do / Done / All**; pending sorted by due date;
  due tags (Overdue · Due today · Due tomorrow · Due in N days).
- **Homework detail** — header card (type, batch, due tag); an MCQ attempt uses
  `OptionList` with a progress bar, keeps an **answer draft in localStorage** (restored
  on reload, cleared on submit) and confirms before the single submit; the review uses
  `ReviewList`. File homework lists its files with View / Download and a Mark-as-done bar.
- **Study Material** — a search box over subject folders; the notes page shows the
  **subject name** (from the subject list) and a search over notes.
- **Batch switcher (multi-batch students):** lives in a slim **"Showing: …" row under
  the app bar** (not inside it, so the main header stays clear), only on Home, Tests,
  Homework and Study Material. The native `<select>` became a pill
  button (`components/layout/BatchSwitcher.tsx` — layers icon, current batch or "All
  batches", chevron). It opens a **bottom sheet on phones** / a **drop-down on wider
  screens** listing "All batches" and every batch with its class time, a ✓ on the active
  one, scrolling for long lists; closes on choice, outside tap or Esc. Same
  `BatchProvider` state as before (Tailwind, like the rest of the app shell).
- **Profile (`/student/profile`)** — avatar, name, email, phone, enrolled batches with
  class timings, notifications toggle (F15), sign out. Reached from the app-bar
  overflow menu ("My profile"). Editing these details was added in **F21**. (The Tailwind install-app button stays off this antd
  screen — no mixing of UI systems.)

**Rules:**
- No change to timing, single attempt, scoring or answer secrecy — every rule stays in
  the F6/F14 endpoints. Mark-for-review and the homework draft are client-only
  conveniences (localStorage, per device) and are never sent as answers until the
  student submits.
- `GET /api/student/me` (`requireStudent`) returns **only the caller's own**
  `full_name`, `email`, `phone`, `avatar` — never another user's data, never the hash.

**Acceptance:**
- [x] Home shows the student's name, today's counts and an Up-next list that links
      straight into the right screen; it honours the batch switcher.
- [x] Tests and homework lists filter by status with counts; loading shows skeletons;
      a failed load shows Retry.
- [x] The test player shows one question at a time with a navigator, review marks,
      Prev/Next and keyboard shortcuts; the timer warns at 5 and 1 min; leaving the tab
      mid-attempt warns; the header is not hidden by the app bar.
- [x] Homework MCQ answers survive a reload until submitted; submit asks to confirm.
- [x] Study folders and notes are searchable; the notes page names its subject.
- [x] `/student/profile` shows the student's own details and batches; sign-out works.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `components/student/ui.tsx`, `components/student/BannerSlider.tsx`, `utils/studentTime.ts`,
`utils/studentPanel.ts`, `components/student/useNow.ts`,
`app/api/student/me/route.ts`, `app/(protected)/student/**` (all pages + new
`profile/page.tsx`), `components/layout/AppShell.tsx` + `appNav.ts` (profile menu item
+ title; `logout` exported for the profile), `app/globals.css` (§5d student kit).

---

## F21 — Student self-service profile (picture, name, phone, email, password)  ✅

**Goal:** a student keeps their own details up to date from `/student/profile`
instead of asking the center. Supersedes the "read-only profile" part of F20/D40.
Rationale in `DECISIONS.md D41`.

**UI (antd, `/student/profile`):**
- **Photo** — tap the avatar → pick an image → it is center-cropped/resized in the
  browser (`utils/avatar.ts`, ≤256 px JPEG) and saved; **Remove photo** clears it.
- **Edit details** (name + phone) — a modal form; saves immediately.
- **Change email** — a modal: new email + current password → **Send code** → enter the
  6-digit code emailed to the **new** address → saved (resend after 60 s).
- **Change password** — a modal: current password, new password (≥ 6), confirm. Other
  signed-in devices are signed out; this device stays signed in.
- The home greeting/avatar pick the change up on next load.

**Rules (server, `requireStudent`, only the caller's own record):**
- `PATCH /api/student/me` — `{ fullName?, phone?, avatar? }` (`avatar: null` removes).
  Same validation as registration (D39): non-empty name ≤ 100 chars, phone 10–15 digits,
  avatar a `data:image/(jpeg|png|webp)` URI ≤ 150 KB.
- `POST /api/student/me/email/otp` — `{ email, currentPassword }`: checks the password,
  that the email is valid, different and not used by any account (or the teacher), then
  sends a code (same `email_otps` store, 10 min / 5 tries / 60 s cooldown).
- `PUT /api/student/me/email` — `{ email, otp, currentPassword }`: re-checks the password
  and uniqueness, verifies the code, saves the new email + `email_verified_at`
  (unique index catches races → 409).
- `PUT /api/student/me/password` — `{ currentPassword, newPassword }`: verifies the
  current password, requires ≥ 6 chars and a different password, stores the bcrypt hash
  and sets `users.password_changed_at`; then re-issues **this** device's session cookie.
- **Session revocation:** `getAuthedUser` rejects a session whose JWT `iat` is older than
  `password_changed_at` (whole seconds), so every other device is signed out. The
  admin's "Set password" (`PATCH /api/students/[id]`) sets the same field.
- A student can't change their role, status, active flag or batches (admin only, D39).

**Acceptance:**
- [x] Student can upload / replace / remove their picture.
- [x] Student can edit name and phone; invalid values are refused with a clear message.
- [x] Email changes only with the current password **and** a code sent to the new
      address; a taken email is refused.
- [x] Password changes only with the current password; other sessions stop working,
      this one stays signed in.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `app/api/student/me/route.ts` (GET + PATCH), `app/api/student/me/email/otp/route.ts`,
`app/api/student/me/email/route.ts`, `app/api/student/me/password/route.ts`,
`utils/auth.ts` (revocation check, `verifyPassword` helper), `utils/session.ts` (`iat` in
claims), `app/api/students/[id]/route.ts` (sets `password_changed_at`),
`app/(protected)/student/profile/page.tsx`.

---

## F22 — Admin panel UX refresh  ✅

**Goal:** make the teacher's daily loop faster: the dashboard says what needs doing,
any test/homework can be found without remembering its batch, Back from a detail page
returns to where you were, and every list loads with skeletons and works in dark mode.
Presentational only — no API or schema change. Rationale in `DECISIONS.md D42`.

**UI (antd):**
- **Shared admin kit** `components/admin/ui.tsx`: `AdminPageHeader` (gradient icon
  tile + title + subtitle + actions — replaces five copies of the same markup),
  `CardGridSkeleton`, `TestStatusTag` / `HomeworkStatusTag` (one label + colour per
  status everywhere), and `adminTile(from, to)` for theme-safe gradient icon tiles.
- **Dashboard (`/admin`)** — time-of-day greeting; **quick actions** (New test, New
  homework, Add notes, New batch); stat cards (Batches, Students with a pending-requests
  badge, Tests published / total, Homework); a **Needs attention** list (pending student
  requests → Students › Requests, draft tests, tests open now, homework due in the next
  7 days) with an all-clear state; **Upcoming tests** (next scheduled, soonest first) and
  **Recent batches**. Skeleton while loading; each API failure degrades to empty.
- **Tests (`/admin/quizzes`) & Homework (`/admin/homework`)** — an **All / By batch**
  switch, **opening on All** (every item, newest first) by default; the chosen view is
  remembered for the tab (sessionStorage) so Back from a detail returns to it. *All* lists every item across batches with a **search** (title or batch) and a
  **status filter** (tests: All / Published / Draft / Closed; homework: All / Published /
  Draft, plus MCQ / File type), each card showing its batch. Inside a batch the same
  search applies. **Create** inside a batch now opens the wizard with that batch
  preselected (`?batch=`, the wizards already read it — the tests list didn't pass it).
  Homework icon tiles use gradient tiles that read in dark mode.
- **Drill-downs remember their place:** `useDrillStack` takes an optional storage key;
  Tests, Homework and Study Material persist the drill path in `sessionStorage` and
  restore it after data loads (only if the batch/subject still exists), so Back from a
  test/homework detail lands in the same batch. (Students: see F23.)
- **Batches** — search box (name / exam level / timing), skeleton grid; **New batch**
  rebuilt in antd with the same shared `BatchForm` as Edit (name, timings, exam level,
  description) — the last Tailwind admin form.
- `BatchPicker` shows a skeleton grid while loading.

**Rules:** no new endpoint, no schema change; every guard stays in the APIs.
`sessionStorage` holds only navigation (ids + names), never data.

**Acceptance:**
- [x] Dashboard shows quick actions, counts, needs-attention items and upcoming tests.
- [x] Tests and homework can be searched/filtered across all batches.
- [x] Create inside a batch preselects that batch.
- [x] Back from a test/homework detail returns to the same batch view.
- [x] New batch uses the antd form shared with Edit; batches are searchable.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `components/admin/ui.tsx`, `components/admin/BatchForm.tsx`,
`components/admin/useDrillStack.ts`, `components/admin/BatchPicker.tsx`,
`app/(protected)/admin/page.tsx`, `admin/quizzes/page.tsx`, `admin/homework/page.tsx`,
`admin/study-material/page.tsx`, `admin/batches/page.tsx`, `admin/batches/new/page.tsx`,
`admin/batches/[id]/edit/page.tsx`, `app/globals.css`.

---

## F23 — Admin Students page UX refresh  ✅

**Goal:** the teacher can find, triage and act on students quickly on desktop **and**
phone. Presentational only — reuses `GET /api/students` and `PATCH/DELETE
/api/students/[id]`. Rationale in `DECISIONS.md D43`.

**UI (antd, `/admin/students`):**
- Header (`AdminPageHeader`) with live counts: students · active · pending requests;
  an **Export CSV** action for the list currently shown.
- **Requests** tab: newest first; **Approve all (N)** with a confirm (approves one by
  one through the existing PATCH, then reports how many succeeded/failed); per-request
  Approve / Edit / Reject unchanged.
- **All students** tab: search (name, email, phone), batch filter, and **status chips**
  with counts — All · Active · Inactive · Never tested · Quiet 14+ days (no test
  activity in 14 days). Desktop table: Student (avatar/initials + name + email), Phone,
  Batches, Status, Tests, Last activity as relative time ("3 d ago", "Never") with the
  exact date on hover, actions menu. **Phones:** a purpose-built student card (avatar,
  name, status, batches, tests + last activity, tap-to-call / email links, actions
  menu) instead of the generic stacked table.
- **Batch-wise** tab: same search inside a batch.
- Skeletons while loading; a load failure shows **Retry**.
- **Remembers its place:** the tab and the batch drill are kept in `sessionStorage`, so
  Back from a student's page returns to the same tab/batch. Pending requests still pull
  the page onto **Requests** first.

**Rules:** no API/schema change. CSV is built in the browser from data the teacher
already sees; cells starting with `= + - @` are prefixed with `'` (no formula injection).

**Acceptance:**
- [x] Status chips filter the list and show counts; search works in All and Batch-wise.
- [x] Approve all approves every pending request after confirmation.
- [x] Export CSV downloads the visible list.
- [x] Phones show student cards with call/email links and the actions menu.
- [x] Back from a student detail returns to the same tab/batch.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Multi-batch students (follow-up):** batch lists use one `BatchTags` component
(`components/admin/students.tsx`) — the first 2 batches as tags, then a **+N** chip whose
popover lists every batch (requests show up to 4 before collapsing). Inside a batch
(Batch-wise) the current batch is omitted and the rest read **"Also in: …"**. The student
detail header adds a **"N batches"** chip when a student is in more than one.

**Code:** `app/(protected)/admin/students/page.tsx`, `components/admin/ui.tsx`
(`fromNow`, `initials`), `app/globals.css`.

---

## F24 — Admin student detail refresh + one shared student kit  ✅

**Goal:** a student's page answers "who is this, how are they doing, what do I do"
at a glance, and the Students list and detail page look and behave identically.
Presentational only — reuses `GET/PATCH/DELETE /api/students/[id]`. Rationale in
`DECISIONS.md D44`.

**Shared kit `components/admin/students.tsx`** (used by both pages):
`StudentAvatar` (photo, else coloured initials — same colour for a student
everywhere), `StudentStatusTags` (Pending · Active · Inactive, each with icon + label),
`ContactButtons` (Call / Email), `useStudentActions` (approve, activate/deactivate,
delete/reject with **one** confirm dialog wording, and the same actions-menu items), and
`fmtDate`. **Deactivate now asks for confirmation** (it signs the student out); activate
stays one tap. The list (F23) is refactored onto it.

**UI (antd, `/admin/students/[id]`):**
- Breadcrumb **Students › Name**; profile header card: large avatar, name, status
  tags, "Joined 3 mo ago · last test 2 d ago", Call / Email buttons; actions —
  **Approve** (pending only), **Edit details**, and a **More** menu (Set password,
  Activate/Deactivate, Delete/Reject) matching the list's menu. Full-width on phones.
- Pending alert unchanged in meaning.
- **Details** card (email + phone copyable, joined, email verified, approved) and
  **Batches** card (each batch with its class timing, linking to the batch).
- **KPI row** of stat tiles (numbers in normal text colour): Tests assigned ·
  Submitted with a completion meter and "x on time · y late" · Missed · Average score
  with a meter. Meters use a lighter track of the same hue.
- **Test history** with filter tabs + counts (All · Submitted · Late · Missed · Not
  done), newest first; each row shows status (icon + label), date and a score meter
  (blue = pass / no pass mark, red = fail, always with the Pass/Fail label). Rows open
  the test's results page. Phones get stacked cards instead of a table.
- Skeleton while loading; error state with Retry and Back to students.

**Acceptance:**
- [x] List and detail share avatar colours, status tags, action wording and menus.
- [x] Detail shows contact actions, KPI tiles with meters and a filterable history.
- [x] History rows open the test; phones get cards.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `components/admin/students.tsx`, `app/(protected)/admin/students/page.tsx`,
`app/(protected)/admin/students/[id]/page.tsx`.

---

## F25 — Website photos setting (home hero + gallery)  ✅

**Goal:** the admin changes the public home page's **hero photos** and **gallery** from
`/admin/settings`, without a code change or redeploy. Extends F17 (settings). Rationale
in `DECISIONS.md D45`.

**UI (antd, `/admin/settings`):**
- **Website hero** card: two slots — **Main photo** (the big 4:3 picture) and **Corner
  photo** (the small 16:10 inset). Each slot is **Custom**, **Default** or **No photo**:
  **Upload / Replace**, **Use default**, **Remove photo**, and an alt-text field.
- **Website gallery** card: up to **12** photos in display order. The bundled default
  photos appear as ordinary entries (tagged *Default*) so each one can be **removed** or
  reordered like an upload; thumbnail, alt text, move up / down, remove; **Add photos**;
  **Reset to default gallery**. Removing every photo is allowed.
- **Placeholder:** wherever no photo is set (a removed hero slot, or an empty gallery),
  the public page shows a branded placeholder image (`public/home/placeholder.svg`,
  "Photos coming soon") instead of an empty gap; the admin previews show it too.
- **Crop to fit:** a hero photo whose **aspect ratio** differs from its slot's (4:3 main,
  16:10 corner; more than 3 % off) opens the **crop window** (`components/admin/ImageCropper.tsx`): a fixed
  frame of the slot's shape over the photo — drag to position, slider to zoom, rule-of-
  thirds grid — and the chosen area is exported (≤ 1600 px wide JPEG). Student banners
  always open it with **two frames — Desktop (1200:420) and Phone (16:9)** — producing
  both files, like the art-directed defaults; the banner then stores an optional
  `mobileKey` and students' phones get the phone crop (`<picture>`, D48).
- Photos are **resized in the browser** before upload (longest side ≤ 2000 px, JPEG
  q≈0.85; width/height recorded) so the public page stays fast. Each card saves on its
  own **Save** button; a short note says changes appear on the website within seconds.
- **One consistent Settings layout (D50):** `AdminPageHeader`, then two sections —
  **Public website** (hero, gallery) and **Student app** (banners). Every card uses the
  same frame (`components/admin/SettingsKit.tsx` → `SettingsCard`: icon + title, an
  **Unsaved** tag, an item count, a one-line description, and a footer with add/reset on
  the left and a **Save** button that is enabled only when something changed) and the
  same photo row (`PhotoRow`: thumbnail(s), description field with a New/Default tag,
  move up/down, remove). Banners gain reordering. Skeleton while loading; leaving the
  page with unsaved changes asks for confirmation.

**Public page (`/`):** a server component that reads the two settings: an unset slot
or never-edited gallery → the bundled `public/home/site/*` photos (also when the DB is
unreachable, e.g. at build time); a removed slot or an emptied gallery → the
placeholder. `revalidate = 300`, and saving these
settings calls `revalidatePath("/")` so updates show immediately.

**Serving (public, read-only):** `GET /api/public/site-images/[file]` streams a website
photo from the private R2 bucket with `Cache-Control: public, max-age=31536000,
immutable` (keys are unique per upload, so a replaced photo gets a new URL). It only
serves a `settings/site/<uuid>.<ext>` object that is **currently referenced** by the
hero or gallery setting — nothing else in the bucket is reachable.

**Rules:**
- Writes are teacher-only (`PUT /api/admin/settings` → `siteHero`, `siteGallery`).
  A photo key is either an upload under `settings/site/` (must exist in R2, ≤ 8 MB) or
  one of the bundled default paths (fixed allowlist; size taken from the allowlist);
  a hero slot may be `{ "removed": true }`; gallery ≤ 12 (may be empty).
  Removed/replaced photos are deleted from R2 (best-effort).
- Upload signing gains a `site` scope (`POST /api/uploads/sign`, teacher-only,
  images only, ≤ 8 MB).
- Additive: two new `app_settings` keys (`site_hero`, `site_gallery`); no schema change
  elsewhere.

**Acceptance:**
- [x] Admin can replace, reset to default, or remove each hero photo, with alt text.
- [x] Admin can add, reorder, caption and remove gallery photos — including the bundled
      defaults — (≤ 12), empty the gallery, or reset it.
- [x] A removed hero photo or an empty gallery shows the placeholder image.
- [x] The public page shows the new photos right after saving; defaults otherwise.
- [x] The public image route serves only referenced website photos, with long caching.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `utils/settings.ts`, `utils/storage.ts` (`readObject`), `utils/siteImages.ts`,
`utils/uploadClient.ts`, `app/api/uploads/sign/route.ts`,
`app/api/admin/settings/route.ts`, `app/api/public/site-images/[file]/route.ts`,
`app/(protected)/page.tsx`, `app/(protected)/admin/settings/page.tsx`.

---

## F26 — Leaderboard (Ranks) refresh, consistent with the student panel  ✅

**Goal:** the Ranks tab looks and behaves like the rest of the student panel (F20) and
tells a student where *they* stand. Same public endpoint and metric as F8. Rationale in
`DECISIONS.md D46`.

**UI (antd, `/leaderboard`, public):**
- `StudentPageHeader` "Leaderboard" + "how ranking works" tooltip; batch `Select`
  (with class timings) in the header.
- **Podium** for the top 3 (2nd · 1st · 3rd, the classic layout, also on phones):
  initials avatar (same colours as the admin screens), name, points, medal + "1st/2nd/3rd"
  label (never medal colour alone).
- **Your rank** card for a signed-in student: rank, points, accuracy, and the gap to the
  next place ("12 points to #4"); if they aren't ranked yet, "Finish a test to get on
  the board". Their row is tagged **You** and tinted.
- Full ranking as list rows (same row style on phone and desktop): rank, avatar, name,
  tests, accuracy meter (same-hue track; hidden below 420 px), points. Search by name
  when the list is long;
  **Show more** after 50.
- Skeleton while loading, **Retry** on failure, friendly empty state. Anonymous
  visitors get a small "Back to home" link; signed-in users use the app bar.

**Rules:** the public endpoint is unchanged (display name + aggregates only — no
avatars/contact). `GET /api/student/me` additionally returns the caller's own `id`
(additive) so the page can highlight "You"; for anonymous or teacher viewers it fails
quietly and nothing is highlighted.

**Acceptance:**
- [x] Top 3 shown on a podium with labels; full list with accuracy meters.
- [x] A signed-in student sees their rank card and tagged row.
- [x] Batch filter + search; loading / error / empty states.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `app/leaderboard/page.tsx`, `app/api/student/me/route.ts` (adds `id`),
`utils/people.ts` (`initials`, `avatarColor`, shared with the admin kit).

---

## F27 — Consistent admin detail pages (homework · test · batch)  ✅

**Goal:** every admin detail page shares one structure and look, matching the student
detail (F24). Presentational only — reuses `GET /api/homework/[id]`,
`GET /api/tests/[id]/results`, `GET/DELETE /api/batches/[id]`,
`POST/DELETE /api/batches/[id]/students`, `GET /api/batches`. Rationale in `DECISIONS.md D52`.

**Shared kit `components/admin/detail.tsx`:** `DetailHeader` (breadcrumb, gradient type
tile, title, tags, meta line, actions — full-width on phones), `KpiTile` (label, value in
text colour, optional same-hue meter + note), `DetailSkeleton`, `DetailError` (Retry +
Back), `confirmDanger` (one confirm-dialog style for delete / archive / remove),
`OutcomeTag` + `ScoreMeter` (moved here; also used by the student detail), `QuestionView`
(question + options with theme-token correct highlight + explanation box) and `FileRow`
(type tile, name, size, View / Download).

**Pages:**
- **Homework (`/admin/homework/[id]`)** — header (type tile, status, type, batch, "created ·
  due"), Delete; KPIs: Students done (x / enrolled + meter), Due, Questions/Files,
  Marking; questions via `QuestionView`; files via `FileRow`.
- **Test (`/admin/quizzes/[id]`)** — header (status + phase tags with icons, batch ·
  schedule · duration · questions · marking), Edit / Delete; KPIs: Enrolled, Submitted
  (meter + on time · late), Missed, Average score (meter); results with search + filter
  tabs (All / Submitted / Late / Missed / Not done) — table on desktop (student links to
  their page, score meter, Pass/Fail), cards on phones.
- **Admin UI audit (all list + detail pages):** Study Material uses `AdminPageHeader`,
  skeletons, gradient folder tiles, notes as cards with `FileRow`, and `confirmDanger`
  for deleting a subject or note; Edit test / Edit batch / New batch get breadcrumbs, the
  shared header and `DetailSkeleton` / `DetailError`; the student detail uses
  `DetailHeader` (with `media` = avatar, `footer` = Call/Email); theme tokens replace the
  last hard-coded chevron colours. No admin page uses a bare spinner or Popconfirm.
- **Batch (`/admin/batches/[id]`)** — header (timing, exam, status), Edit / Archive; KPIs:
  Students, Tests (published / total), Next test; Details card; **Students** list (avatar,
  name → student page, contact, Remove with confirm, add-student picker, search); **Tests**
  list (status, schedule → test page, **New test** preselecting this batch).

**Acceptance:**
- [x] The three detail pages share header, KPI tiles, confirm dialogs, loading/error states.
- [x] Results/students/tests lists are searchable or filterable and work on phones.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `components/admin/detail.tsx`, `app/(protected)/admin/homework/[id]/page.tsx`,
`app/(protected)/admin/quizzes/[id]/page.tsx`, `app/(protected)/admin/batches/[id]/page.tsx`,
`app/(protected)/admin/students/[id]/page.tsx` (uses the shared outcome tag / meter).

---

## F28 — Status breakdown wherever test / homework counts appear  ✅

**Goal:** a bare "5 tests" hides what needs attention. Every admin count of tests or
homework also shows how many are in each status. Presentational; counts are computed
client-side from the existing `GET /api/tests` / `GET /api/homework` lists. Rationale in
`DECISIONS.md D55`.

**UI:** a shared `StatusCounts` (`components/admin/ui.tsx`) renders small chips with an
icon + label + number, only for non-zero statuses — tests: **Published · Draft ·
Closed**; homework: **Published · Draft**. Used on:
- **Tests** and **Homework** batch grids (`BatchPicker` gets an optional `breakdown`).
- **Batches** list cards: test count + breakdown and a homework count + breakdown.
- **Dashboard** stat cards: Tests and Homework show their breakdown under the number.
- **Batch detail** KPIs: Tests (published / total + breakdown) and a new **Homework**
  tile (count + breakdown, via `GET /api/homework?batch=`).

**Acceptance:**
- [x] Each place that shows a test/homework count also shows its per-status split.
- [x] `tsc --noEmit`, eslint (changed files), `next build` pass.

**Code:** `components/admin/ui.tsx`, `components/admin/BatchPicker.tsx`,
`app/(protected)/admin/page.tsx`, `admin/batches/page.tsx`, `admin/batches/[id]/page.tsx`,
`admin/quizzes/page.tsx`, `admin/homework/page.tsx`.

---

## Build order (remaining)

Seed data + full verification pass.
(F2/F3/F4/F5/F6/F7/F8/F9/F10/F12/F13/F14/F16–F28 done; F15 in progress.)

---

## F29 — Download a test / MCQ homework as a formatted PDF  ✅

**Goal:** teachers can hand out a printed paper (or share a PDF on WhatsApp) for any
test or MCQ homework they created, laid out like a real exam paper.

**UI:** **Download PDF** on the test detail page and on MCQ homework detail opens
`/admin/print/test|homework/[id]`: an A4-style preview with a toolbar:
- Version: **Question paper** · **Paper + answer key** · **Answer key only**.
- **Every page is two columns, filled column by column** (left column top to bottom,
  then the right). **Questions per page**: 6 / 8 / 10 (default) / 12 / 14 / 16 / 20 —
  half in each column — or **Auto** (columns flow and fill each page).
- The preview draws one A4 sheet per page at real print size; a sheet whose
  questions don't fit gets a red outline + a "choose fewer per page" warning (when
  printed it grows onto a second page instead of cutting text).
- **Watermark** on every page: diagonal, faint "Neeraj Competitive Classes - Run by
  Neeraj Sir".
- **Name & roll no. lines**, **Explanations** (shown only when some question has one).
- **Download PDF** → the browser's print dialog; "Save as PDF" names the file
  `<title> - Question paper | Paper with answers | Answer key`.

**Paper structure:** center name + motto, paper-type badge, title, meta (batch,
date / due, time, questions, max marks, marking +m / −n); name / roll no. /
signature lines; homework description; instructions box (count, marks, negative
marking, time, pass marks); numbered questions (numbering continues across pages)
with (A)–(D) options in a 2×2 grid (stacked when an option is long); "End of paper". Answer key starts
on a new page: a grid of Q no. → answer, then optional **Solutions** (question,
answer, explanation).

**Rules:**
- Teacher-only: data comes from the existing teacher APIs (`GET /api/tests/[id]`,
  `GET /api/homework/[id]`), which already enforce ownership; no new API.
- Question/explanation formatting (bold, lists, line breaks, images) renders via
  `QuestionContent`, same as on screen.
- Print CSS: A4, 14 mm margins, "Page x of y" footer (where the browser supports
  `@page` margin boxes), app bar / bottom nav / toolbar hidden, a question never
  splits across pages.
- PDF / image homework has no questions → no button.

**Acceptance:**
- [x] Button on test detail and MCQ homework detail.
- [x] Three versions; name-lines + explanations toggles.
- [x] Two columns on every page, filled by column; questions-per-page setting.
- [x] Watermark "Neeraj Competitive Classes - Run by Neeraj Sir" on every page.
- [x] Saved PDF is clean A4 with no app chrome; formatting preserved.

**Code:** `app/(protected)/admin/print/[kind]/[id]/page.tsx`, `.paper-*` in
`app/globals.css`, `print:hidden` on the app bar + bottom nav (`AppShell.tsx`).
