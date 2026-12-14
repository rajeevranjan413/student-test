# Architecture

> Source-of-truth overview of the Coaching Center app. Read this + `DATA-MODEL.md`
> + the relevant entry in `FEATURES.md` **before** writing code. Update these docs
> **first** when a feature or contract changes (doc-first workflow — see `AGENTS.md`).

## 1. Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict) |
| Styling | Tailwind CSS v4 (existing pages) + **Ant Design v5** (new admin screens) |
| Icons | `lucide-react` (Tailwind pages), `@ant-design/icons` (antd pages) |
| Theming | `next-themes` (class strategy); antd algorithm synced via `AntdProvider` |
| DB | **MongoDB Atlas** via the native `mongodb` driver (`utils/db.ts`, server-only) — D38 |
| Auth | Own email+password auth: bcrypt hashes in `users`, an HS256 **JWT session cookie** (`utils/session.ts`, `jose`, signed with `AUTH_SECRET`) — D38 |
| Files | **Private Cloudflare R2** (`utils/storage.ts`, S3-compatible): one private bucket holds Study-Material notes (F13, `study-material/` prefix) and file-homework (F14, `homework/` prefix). Accessed server-side only, via short-lived (~60 s) **presigned GET URLs**; each file row records its `storage_provider` (`r2`) (D34, supersedes D27) |
| AI | Google Gemini via `@google/generative-ai` (server-side only) |
| PWA | `app/manifest.ts` (`/manifest.webmanifest`) + `public/sw.js` service worker → installable Android app (F11). SW never caches `/api/*`, `/auth`, or cross-origin, so data/sessions stay live. It also carries the **Web Push** `push`/`notificationclick` handlers for student notifications (F15). |
| Push | **Web Push (VAPID)** via `web-push` (server-only) → notifies students of new homework/tests/study material (F15). Public key `NEXT_PUBLIC_VAPID_PUBLIC_KEY`; private key + `VAPID_SUBJECT` server-only. A `CRON_SECRET`-guarded `/api/cron/notify` (Vercel Cron or any scheduler) fires the "test is live" reminder. No-ops cleanly when unconfigured. |

## 2. Layers & data flow

```
Browser (React / antd / Tailwind)
  │  fetch() same-origin, cookies attached
  ▼
Next.js Route Handlers (app/api/**)   ← auth + validation + business rules live HERE
  │  getDb() / col()  (utils/db.ts — one pooled MongoClient, server-only)
  ▼
MongoDB Atlas  ← collections + indexes documented in docs/DATA-MODEL.md
  ▲
Gemini (multimodal)  ← only from /api/generate, key never leaves the server
```

**Golden rule:** every security-critical rule (role checks, test window, single
attempt, answer secrecy, scoring) is enforced **server-side** in a Route Handler.
The client is never trusted.

**One DB handle, no database-side policies (D38):** the browser never talks to the
database — there is no client SDK and no browser-usable key. Every read/write goes
through a Route Handler that has already authorized the caller, so **the API is the
only access-control layer**. Consequences every handler must honour:
- **Visibility filters are explicit.** A student query must itself filter to the
  student's enrolled batches, `archived_at: null`, and published status (see the
  shared helpers in `utils/studentTests.ts` / `utils/studentHomework.ts`).
- **Answer secrecy is by projection.** `correct_answer`/`explanation` are only
  projected in teacher routes and the grading helpers (`questionDocs(…, withAnswers)`,
  `loadScorableQuestions`); student payloads use the answer-free projection.
- **Uniqueness lives in indexes** (`ensureIndexes()` in `utils/db.ts`): single
  attempt per (quiz, student) and (homework, student), one enrollment per pair,
  unique email, notification dedupe; plus a TTL index that expires OTP codes.

## 3. Auth & roles

- Roles enum: `('student' | 'teacher')`. **`teacher` == the spec's `admin`.**
- Session: the `ncc_session` httpOnly cookie (HS256 JWT: user id + role, 30 days).
  `proxy.ts` (Next 16's renamed middleware) verifies it — no DB call — and gates `/admin/*` (teacher only) and
  `/student/*` (any authed user), and bounces authed users away from `/login`/`/signup`
  **and the `/` landing page** to their home page (teacher → `/admin`, student → `/student`).
- Server guards: `utils/auth.ts` → `getAuthedUser()`, `requireUser()`,
  `requireTeacher()`, `requireStudent()` (throw `AuthError` carrying an HTTP
  status). They re-load the user from `users` on **every** request, so a role change,
  deactivation (`active=false`) or deletion takes effect immediately; a dead session's
  cookie is cleared.
- The single teacher account is bootstrapped from `TEACHER_EMAIL`/`TEACHER_PASSWORD`
  on first login (`app/api/auth/login`). Students **request** an account (D39): the
  signup form (picture optional, name, phone, email, one or more batches, password)
  first gets an email OTP (`/api/auth/register/otp`, Gmail SMTP via `utils/mail.ts`),
  then `app/api/auth/register` verifies the code and creates a `status: "pending"` user
  enrolled in the chosen batches. The admin approves / edits / rejects it from the
  **Requests** tab on `/admin/students`; until then login answers `403` with
  `accountState: "pending"` (and `"deactivated"` for `active=false`), which the login
  page renders as dedicated screens. There are no batch or registration codes.

## 4. Route map

### Pages
| Route | Group | Role | State |
|---|---|---|---|
| `/` | — public **marketing** page, always light theme (hero with photo collage, exams strip, why-us, Meet Neeraj Sir, results poster, courses, photo gallery, CTA, contact footer with call + map links; Enroll + Student login only, a small Staff link in the footer; authed users redirected to their home) | public | done (Tailwind) |
| `/login` (chooser), `/login/student`, `/login/teacher`, `/signup` | — | public | done (Tailwind) |
| `/admin` | `(protected)` | teacher | done (antd) — live dashboard: quick actions, counts, needs-attention, upcoming tests, recent batches (F9, F22) |
| `/admin/batches`, `/admin/batches/new` | `(protected)` | teacher | done (antd) — searchable list w/ counts; create form shared with edit (F22) |
| `/admin/batches/[id]` | `(protected)` | teacher | done (antd) — detail: students + tests + enroll |
| `/admin/batches/[id]/edit` | `(protected)` | teacher | done (antd) — edit form |
| `/admin/quizzes`, `/admin/quizzes/new` | `(protected)` | teacher | done (antd) — **batch-first**: batch grid (test counts) → a batch's tests → detail; AI + manual wizard |
| `/admin/quizzes/[id]` | `(protected)` | teacher | done (antd) — test detail hub: results / late-missed report + Edit / Delete (the only place tests are edited/deleted) |
| `/admin/quizzes/[id]/edit` | `(protected)` | teacher | done (antd) — edit settings + questions (F3) |
| `/admin/print/[kind]/[id]` | `(protected)` | teacher | done — printable question paper / answer key for a test (`kind=test`) or MCQ homework (`kind=homework`); "Download PDF" = browser print → Save as PDF (F29) |
| `/admin/students`, `/admin/students/[id]` | `(protected)` | teacher | done (antd) — **Requests / All-students / Batch-wise** tabs (status chips, search, approve-all, CSV export, phone cards — F23) + student detail; per-student activate/deactivate + delete |
| `/student` | `(protected)` | student | done (antd) — **home** hub: greeting + today strip + up-next list, banner slider, section cards (F12, F20) |
| `/student/profile` | `(protected)` | student | done (antd) — own profile (edit picture / name / phone / email / password — F21), batches, notifications, sign out (F20) |
| `/student/tests` | `(protected)` | student | done (antd) — test list; `/student/tests/[id]` take/resume/result (F6) |
| `/admin/homework`, `/admin/homework/new` | `(protected)` | teacher | done (antd) — **batch-first**: batch grid (homework counts) → a batch's homework cards → detail; two-tab create (MCQ manual/AI, PDF/image) (F14) |
| `/admin/homework/[id]` | `(protected)` | teacher | done (antd) — homework detail hub: full info + MCQ questions or files, with View / Download / Delete (the only place homework is deleted) |
| `/student/homework`, `/student/homework/[id]` | `(protected)` | student | done (antd) — list + MCQ attempt/submit or file view/mark-done (F14) |
| `/admin/study-material` | `(protected)` | teacher | done (antd) — **batch-first drill**: batch grid (subject counts) → a batch's subjects (folders) → a subject's notes, where Add-notes / View / Download / Delete live (F13) |
| `/student/study-material` | `(protected)` | student | done (antd) — subject folder grid; `/student/study-material/[subjectId]` lists a subject's notes (F13) |
| `/admin/settings` | `(protected)` | teacher | done (antd) — app settings: website hero + gallery photos (F25), student banners (F17) |
| `/teacher` | `(protected)` | teacher | retired mock → redirects to `/admin` |
| `/home` | — | teacher | retired legacy AI builder → redirects to `/admin/quizzes/new` (D38) |
| `/leaderboard` | — | public | done (antd) — podium, your-rank card, accuracy meters, batch filter + search (F8, F26) |

### API (all under `app/api/`)
| Endpoint | Method | Guard | Purpose |
|---|---|---|---|
| `/auth/login`, `/auth/logout`, `/auth/register` | POST | mixed | session lifecycle; register = OTP-verified **account request** (pending) — D39 |
| `/auth/register/otp` | POST | none | email a 6-digit verification code for registration (rate-limited) — D39 |
| `/batches` | GET, POST | teacher | list active (+ student/test counts) / create |
| `/batches/[id]` | GET, PUT, DELETE | teacher | detail (batch + students + available + tests) / update / **archive** |
| `/batches/[id]/students` | POST, DELETE | teacher | enroll / remove a student (batch-owner checked) |
| `/public/batches` | GET | none | signup dropdown, public-safe fields only |
| `/public/leaderboard` | GET | none | ranked students (public-safe fields only); optional `?batch=` |
| `/generate` | POST | teacher | image(s)+params → validated MCQs (Gemini) |
| `/tests` | GET, POST | teacher | list teacher's live (non-archived) tests / create test + questions |
| `/tests/[id]` | GET, PUT, DELETE | teacher | full test + questions (with answers) / update settings + questions / **delete or archive** |
| `/tests/[id]/results` | GET | teacher | per-enrolled-student late/missed report + roll-up |
| `/students` | GET | teacher | roster: profile + contact + batches + activity + account status |
| `/students/[id]` | GET, PATCH, DELETE | teacher | student detail (profile + batches + history) / approve, edit details + batches, set password, activate-deactivate / delete account or reject request (D39) |
| `/student/me` | GET, PATCH | student | the caller's own id / name / email / phone / avatar (F20, id for F26) / update name, phone, avatar (F21) |
| `/student/me/email/otp` | POST | student | password-checked: email a code to a **new** address (F21) |
| `/student/me/email` | PUT | student | change email with password + code (F21) |
| `/student/me/password` | PUT | student | change password with the current one; signs out other devices (F21) |
| `/student/batches` | GET | student | the student's enrolled batches (powers the header batch switcher) |
| `/student/tests` | GET | student | dashboard: enrolled tests + phase + attempt state |
| `/student/tests/[id]` | GET, PATCH | student | take-page bootstrap + answer autosave |
| `/student/tests/[id]/start` | POST | student | start (idempotent resume) an attempt |
| `/student/tests/[id]/submit` | POST | student | submit + server-side scoring |
| `/homework` | GET, POST | teacher | list own homework (opt. `?batch=`) / create (JSON; MCQ = questions, file = R2 keys from a presigned upload, D36) |
| `/uploads/sign` | POST | teacher | mint presigned R2 **PUT** URLs for direct browser uploads (study-material / homework, up to 2 GB; D36; also the `banner` scope for F17 settings images and the `site` scope for F25 website photos, ≤ 8 MB) |
| `/admin/settings` | GET, PUT | teacher | read/write app settings — student banners (F17), website hero + gallery (F25; PUT revalidates `/`) |
| `/public/site-images/[file]` | GET | none | stream a **currently referenced** website photo (`settings/site/*`) with immutable caching (F25) |
| `/student/banners` | GET | any user | student home carousel slides: signed R2 URLs from the setting, else bundled defaults (F17) |
| `/homework/[id]` | GET, DELETE | teacher | full homework (with MCQ answers) / delete or **archive** |
| `/homework/[id]/download` | GET | teacher **or** enrolled student | authorize, then return a short-lived signed URL for a `file` homework (`?mode=view\|download`) |
| `/student/homework` | GET | student | published homework in enrolled batches + own attempt (opt. `?batch=`) |
| `/student/homework/[id]` | GET | student | homework body (MCQ without answers) + attempt + graded review |
| `/student/homework/[id]/submit` | POST | student | grade & record an MCQ attempt (single attempt) |
| `/student/homework/[id]/complete` | POST | student | mark a `file` homework done (idempotent) |
| `/subjects` | GET, POST | teacher | list own subjects + note counts (opt. `?batch=`) / add a subject to a batch |
| `/subjects/[id]` | DELETE | teacher | delete a subject (cascades its notes + storage objects; ownership-checked) |
| `/study-materials` | GET, POST | teacher | list own notes (opt. `?subject=`/`?batch=`) / file a PDF-or-image note under a `subjectId` (JSON; R2 keys from a presigned upload, D36) |
| `/study-materials/[id]` | DELETE | teacher | delete a note (removes the storage object + row; ownership-checked) |
| `/study-materials/[id]/download` | GET | teacher **or** enrolled student | authorize, then return a short-lived signed URL (`?mode=view\|download`) |
| `/student/subjects` | GET | student | subject folders + note counts for the student's enrolled batches (opt. `?batch=`) |
| `/student/study-materials` | GET | student | notes in a subject (`?subject=`) after re-checking enrollment; opt. `?batch=` |
| `/student/whats-new` | GET | student | activity signatures (`{id, sig}` per item, no titles/answers) for the home "new/updated" alert counts (F16) |
| `/push/subscribe` | POST, DELETE | any user | register / remove this device's Web Push subscription (F15; `user_id` from the session, never the client) |
| `/cron/notify` | GET | `CRON_SECRET` | scheduler hook: push a "test is live" reminder for tests whose `scheduled_at` just passed (F15) |

**Planned (see `FEATURES.md`):** — F1–F14 shipped; F15 (student push notifications) in
progress; seed data + live verification remain.

## 5. AI generation contract (`/api/generate`)

- Input: `multipart/form-data` — `images` (zero or more; legacy `image` accepted),
  `count`, `extraPrompt` (the teacher's detailed instructions, ≤ 2000 chars; legacy
  `prompt` accepted) and optional `avoid` (JSON string[]). **At least one image or a
  non-empty prompt is required** (prompt-only generation, D53).
- Model: `gemini-2.0-flash` (override with `GEMINI_MODEL`).
- Output: `{ questions: [{ text, options:[{key,text}]×4, correctOptionKey,
  explanation, difficulty, answerFromImage? }] }` (`answerFromImage` only when the
  questions were transcribed from a photo). Server parses defensively (strips fences,
  validates 4 options + valid key), **drops malformed items**, returns 502 on
  unreadable/empty so the UI can retry. The key never leaves the server.

## 6. Conventions (do / don't)

- **Do** put auth + validation in the Route Handler; **don't** trust the client.
- **Do** build new admin UI with antd; keep existing Tailwind pages as-is (no mass
  rewrite). Don't mix the two systems inside one screen.
- **Do** style Tailwind pages via the **design tokens** in `app/globals.css`
  (`bg-background`, `text-foreground`, `bg-muted`, `text-muted-foreground`,
  `border-border`, `bg-primary`/`text-primary-foreground`, `ring-ring`). The token
  values (light+dark) are the single source of truth for colour; antd's brand colour
  in `AntdProvider` mirrors the same `--primary`. Don't hardcode hex/`gray-*` for
  themeable surfaces, and don't reference a token class without a matching
  `@theme` mapping (it silently no-ops).
- **Do** wrap antd admin/student pages in `components/layout/PageContainer` for a
  consistent max-width + mobile-first gutter, and give antd `Table`s
  `scroll={{ x: "max-content" }}` so they scroll (not overflow) on phones.
- **Do** keep the top nav role-aware: `components/layout/Header.tsx` derives its
  links from the current path (admin vs student vs minimal on `/`); the server still
  enforces access in `proxy.ts` + the API guards.
- **Do** keep schema changes additive: add fields with a default/`null` for old
  documents, add indexes in `ensureIndexes()` (idempotent), never rename/drop fields
  other code reads. Version the API JSON only on an
  unavoidable breaking change.
- **Do** soft-delete (archive) anything with results/history.
- **Never** log or commit secrets; read all keys from env (`.env.example` lists them).
- **Verify** every change with `npx tsc --noEmit`, `npx eslint <changed files>`,
  and `npx next build`. (No `.env` in-repo → live e2e needs your own `MONGODB_URI` etc.)

## 7. Key files

```
utils/db.ts              MongoDB client, collections, indexes, id/time helpers (server-only)
utils/session.ts         session JWT sign/verify + cookie options (also used by proxy.ts)
utils/auth.ts            server auth guards (requireTeacher / requireUser)
utils/constants.ts       EXAM_LEVELS, LATE_GRACE_MINUTES, difficulty colors
utils/storage.ts         private file store on Cloudflare R2 — upload/signedUrl/remove (D34)
utils/test.ts            pure timing/scoring + deriveOutcome (shared by reporting)
utils/students.ts        server-only email/phone/active lookup from `users` (teacher)
components/providers/    ThemeProvider (next-themes), AntdProvider (antd SSR+theme)
components/layout/       Header (role-aware top nav), PageContainer (shared shell), ThemeToggle
app/globals.css          design tokens (light+dark) → Tailwind @theme mappings
proxy.ts                 route gating by role (session cookie only)
docs/DATA-MODEL.md       full schema reference
docs/FEATURES.md         per-feature spec + status
public/org/*             raw Neeraj Competitive Classes photos/video (source assets)
public/home/*            curated, web-named copies used by `/` landing + student home (F12)
```

**Branding:** the app is skinned for **Neeraj Competitive Classes** (run by Neeraj
Sir, Faculty of Patna — motto "No game · No fame · Only aim"; prep for Railway,
SSC, Bank, BSSC, Bihar Police/Daroga & Defence). The public landing (`/`) and the
student home (F12) render real center photos from `public/home/` (each with a
gradient fallback). Center name/contact live as top-of-file constants in
`app/(protected)/page.tsx` — edit there to re-point.
