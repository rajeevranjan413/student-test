# Data Model

> The database is **MongoDB Atlas** (D38). Each "table" below is a **collection**
> with the same name and field names; each document's `_id` is a UUID string, which
> the API exposes as `id`. This file is the schema source of truth — keep it in sync
> with the code; indexes live in `ensureIndexes()` (`utils/db.ts`).
>
> Conventions: types are listed in their SQL-era names (`uuid` = UUID string,
> `timestamptz` = **UTC ISO-8601 string**, `jsonb` = embedded array/object). An
> arrow (`→ x`) is a plain id reference — MongoDB has no foreign keys, so "on delete
> cascade" means **the API's delete route removes the child documents**. "Unique"
> constraints are unique indexes. Access control lives **only** in the API layer —
> see "Access control & indexes" below.

## Entity map

```
users ─────────────────────┬─< student_batches >─┬─ batches ─< quizzes ─< questions
                           │                     │      │       │
                           │                     │      │       └──(attempts reference quizzes)
                           └────< quiz_attempts >┘      └──< subjects ─< study_materials
```

- A **user** is an account (student or teacher).
- A **batch** groups students (m2m via `student_batches`) and is owned by a teacher.
- A **quiz** (= the spec's "Test") belongs to a batch; it has many **questions**.
- A **quiz_attempt** is one student's single attempt at one quiz.
- A **subject** is a folder (name) a teacher adds to a batch (`batch ─< subjects`).
- A **study_material** is a note file (a PDF **or** an image, `kind='notes'`) a
  teacher files under a **subject**; every student enrolled in the subject's batch
  can view/download it. It hangs off a `subject` (`subject ─< study_materials`) and
  keeps a denormalized `batch_id` (= the subject's batch) so enrollment-based access
  needs no join.

## Enums

| Enum | Values |
|---|---|
| `user_role` | `student`, `teacher` |
| `quiz_status` | `draft`, `published`, `closed` |
| `attempt_status` | `in_progress`, `submitted`, `missed` |
| `batch_status` | `active`, `archived` |

## Tables

### users (was `auth.users` + `profiles` — D38)
| Field | Type | Notes |
|---|---|---|
| `_id` | uuid | |
| `email` | text | **unique**, stored lower-case; the login identifier |
| `password_hash` | text | bcrypt; **never** returned by any API |
| `role` | user_role | `student` \| `teacher` |
| `full_name` | text | display name (also used publicly on the leaderboard) |
| `phone` | text | contact number (teacher-only); required for self-registered students |
| `status` | text | `pending` (self-registered, awaiting admin approval) \| `approved`. Missing = `approved` (pre-D39 accounts). Only approved users can sign in (D39) |
| `active` | bool | `false` = deactivated: login refused and existing sessions stop working |
| `avatar` | text | optional profile picture as a `data:image/(jpeg\|png\|webp);base64,…` URI, ≤ 150 KB (D39) |
| `email_verified_at` | timestamptz | when the OTP was confirmed (self-registered students) |
| `approved_at` | timestamptz | when the admin approved the request |
| `password_changed_at` | timestamptz | last password change (student self-service or admin reset); sessions issued before it are rejected (F21/D41). `null`/missing = never |
| `created_at` | timestamptz | |

Email/phone are contact details — only teacher routes return them. Other
collections' `student_id`/`teacher_id`/`user_id` reference `users._id`.

### batches
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | not null |
| `start_time` | time | class start time-of-day (the "batch timing") |
| `end_time` | time | class end time-of-day |
| `teacher_id` | uuid | → users, owner |
| `description` | text | optional |
| `exam_level` | text | optional |
| `start_date` | timestamptz | optional (calendar start date — distinct from `start_time`) |
| ~~`course`~~ | text | **deprecated** — kept nullable for back-compat; no code reads/writes it (replaced by `start_time`/`end_time`) |
| `status` | batch_status | default `active`; archive instead of delete |
| `archived_at` | timestamptz | set when archived |
| `created_at` | timestamptz | |

### student_batches (junction, m2m)
| Column | Type | Notes |
|---|---|---|
| `student_id` | uuid | → users |
| `batch_id` | uuid | → batches |
| PK | (`student_id`,`batch_id`) | |

### quizzes (a.k.a. Test)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `title` | text | not null |
| `batch_id` | uuid | → batches |
| `teacher_id` | uuid | → users, creator |
| ~~`exam_level`~~ | text | **deprecated** — kept nullable for back-compat; no code reads/writes it (the "Exam / level" field was removed from create/edit test). |
| `scheduled_at` | timestamptz | window opens here |
| `duration_minutes` | int | default 30; time a student gets once started |
| `total_questions` | int | target required at creation |
| `marks_per_question` | int | default 1 |
| `negative_marking` | numeric | default 0 |
| `passing_marks` | int | optional |
| `status` | quiz_status | default `draft` |
| `is_published` | bool | legacy flag, mirrored from `status` |
| `archived_at` | timestamptz | set when a test with attempts is soft-deleted; hidden from students and the teacher list. `NULL` = live |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | set by the API on every update (F16). The student "what's new" signal = `greatest(created_at, updated_at)` |

> **Deleting a test:** a test with **no** attempts is hard-deleted (its `questions`
> cascade). A test that already has `quiz_attempts` is **soft-deleted** by setting
> `archived_at` (never destroyed) so results/leaderboard history survive. See D22.

### questions (only APPROVED questions are stored)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `quiz_id` | uuid | → quizzes on delete cascade |
| `question_text` | text | not null |
| `options` | jsonb | `[{ "key":"A", "text":"..." }]` (4 items) |
| `correct_answer` | text | the correct option **key** (e.g. `"B"`) |
| `explanation` | text | optional |
| `difficulty` | text | `easy`\|`medium`\|`hard` |
| `order` | int | display order within the quiz |
| `source_image_ref` | text | optional provenance |
| `created_at` | timestamptz | |

> **Answer secrecy:** `correct_answer` must never be included in any response used
> while a student is taking the test. Select it only in teacher/grading contexts.
> Enforced by **projection**: student-facing loaders request the answer-free field
> set (`questionDocs(…, withAnswers: false)` in `utils/studentTests.ts`); only
> teacher routes and the grading helpers project these fields.
>
> **Content shape (D31 — no schema change):** `question_text` and `explanation` are
> **self-describing** text: a value may be plain text (legacy + AI), a small
> **formatting-HTML** subset (`b/strong/i/em/u/p/br/ul/ol/li`, from the editor's Text
> tab), or an inline **image** stored as a `data:image/…;base64,…` URI (Image tab). The
> renderer (`components/QuestionContent.tsx`) branches on the `data:image/` prefix /
> presence of allowlisted tags and sanitizes HTML at display; `options` stay plain text.

### quiz_attempts (one attempt per student per quiz)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `quiz_id` | uuid | → quizzes |
| `student_id` | uuid | → users |
| `started_at` | timestamptz | real start time |
| `submitted_at` | timestamptz | set on submit / auto-submit |
| `is_late` | bool | default false |
| `status` | attempt_status | default `submitted` (`in_progress` while taking) |
| `score` | int | nullable until graded |
| `max_score` | int | nullable until graded |
| `correct_count` | int | |
| `answers` | jsonb | `[{ "questionId":"…", "selectedOptionKey":"A" }]` |
| `created_at` | timestamptz | |
| **unique** | (`quiz_id`,`student_id`) | **DB-level single-attempt guarantee** |

### subjects (teacher folders within a batch)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `batch_id` | uuid | → batches on delete cascade; the batch this subject belongs to |
| `teacher_id` | uuid | → users, owner |
| `name` | text | not null; the folder label shown to students (e.g. "Physics") |
| `archived_at` | timestamptz | reserved for a future soft-delete; `NULL` = live. Today `DELETE` **hard-deletes** a subject (its `study_materials` cascade), but the column + student filter exist so soft-delete can be added later |
| `created_at` | timestamptz | |

Deleting a subject deletes its `study_materials` (and their file documents); the API
removes their storage objects first so no bytes are orphaned.

### study_materials (a note filed under a subject)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `subject_id` | uuid | → subjects on delete cascade; the folder this note lives in. **Nullable** (added later, additive): legacy pre-subject rows have `NULL` and are not shown in any folder |
| `batch_id` | uuid | → batches on delete cascade; **denormalized** copy of the subject's batch, so enrollment-based authorization needs no join |
| `teacher_id` | uuid | → users, uploader |
| `kind` | text | default `notes`. The material **type**; `notes` (a PDF/image) is the only kind today. Kept free text (not an enum) so future kinds — videos, links, assignments — are additive with no schema change. |
| `title` | text | not null; shown to students |
| `description` | text | optional blurb |
| `storage_provider` | text | **legacy** (D28): before multi-file, held this note's single-file provider. Kept for backfilled/old rows; new notes store per-file in `study_material_files`. Legacy only (D27/D34). |
| `file_path` | text | **legacy / nullable** (D28): the single inline file's provider-relative path. NOT NULL was relaxed; new multi-file notes leave it `NULL` and keep their files in `study_material_files`. |
| `file_name` | text | **legacy / nullable** (D28): the single inline file's original filename |
| `file_size` | bigint | **legacy**: the single inline file's size |
| `mime_type` | text | **legacy**: the single inline file's mime |
| `archived_at` | timestamptz | reserved for a future soft-delete; `NULL` = live. Today the API **hard-deletes** a material (a file carries no results/history), but the column + student filter exist so soft-delete can be added later |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | set by the API on every update (F16); a folder's "new notes" signal folds in its notes' `greatest(created_at, updated_at)` + count |

> **Multiple files (D28):** a note now owns **many** files via the child table
> `study_material_files` (below). New uploads write only child rows; the inline
> `file_*` columns above are legacy and were backfilled into the child table.

### study_material_files (files attached to a note — D28)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | passed to the download route as `?file=` |
| `material_id` | uuid | → study_materials on delete cascade |
| `storage_provider` | text | which backend holds this file's bytes; always `r2` today (D34) |
| `file_path` | text | not null; the R2 object key (`study-material/<batch_id>/<subject_id>/<uuid>.<ext>`). Never a public URL. |
| `file_name` | text | not null; original filename, used as the download filename |
| `file_size` | bigint | bytes (for display) |
| `mime_type` | text | `application/pdf` or an `image/*` type |
| `order` | int | not null default 0; display order within the note |
| `created_at` | timestamptz | |

> **File hosting (Cloudflare R2 — D34, supersedes D27):** the note bytes (PDF or
> image) live in a **private Cloudflare R2 bucket** under a `study-material/` key
> prefix. Bytes are uploaded **directly from the browser to R2** via a presigned **PUT**
> URL (`POST /api/uploads/sign`), then the `POST` finalize records the row from the
> object key (up to **2 GB**/file, D36); on download, a short-lived (~60 s) **presigned
> GET URL** is
> minted after the caller is authorized (owning teacher, or a student enrolled in
> `batch_id`). The bucket is **private** — a raw object URL never works, so a presigned
> URL is the only way in, and enrollment is re-checked server-side each time. Each row
> records its `storage_provider` (`r2`) so the per-row dispatch structure is preserved.

### homework (F14 — a batch-wise assignment)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `batch_id` | uuid | → batches on delete cascade; the batch this homework is for |
| `teacher_id` | uuid | → users, creator |
| `type` | text | `mcq` \| `file` (CHECK). `mcq` = questions the student attempts; `file` = a PDF/image the student reads + marks done |
| `title` | text | not null |
| `description` | text | optional instructions |
| `due_at` | timestamptz | optional deadline (informational; nothing hard-locks on it) |
| `total_questions` | int | MCQ target set at creation (NULL for `file`) |
| `marks_per_question` | int | default 1 (MCQ scoring) |
| `negative_marking` | numeric | default 0 (MCQ scoring) |
| `file_path` | text | **legacy / nullable** (D28) — the single inline file's path; new `file` homework keeps its files in `homework_files` |
| `file_name` | text | **legacy** (D28) — the single inline file's original filename |
| `file_size` | bigint | **legacy** (D28) — the single inline file's bytes |
| `mime_type` | text | **legacy** (D28) — the single inline file's mime |
| `storage_provider` | text | **legacy** (D28) — the single inline file's provider; per-file provider now lives on `homework_files`. Legacy only (D27/D34) |
| `status` | text | `draft` \| `published` (CHECK), default `draft` |
| `is_published` | bool | mirrored from `status` |
| `archived_at` | timestamptz | soft-delete once it has attempts (hidden from students and the teacher list); `NULL` = live |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | set by the API on every update (F16); powers the student "what's new" signal |

> **Deleting homework:** with **no** attempts it is hard-deleted (`homework_questions`
> + `homework_files` cascade; every file object is removed first). With attempts it is
> **soft-deleted** (`archived_at`) so completion/score history survives (D22).

> **Multiple files (D28):** a `file` homework owns **many** files via `homework_files`
> (below). New uploads write only child rows; the inline `file_*` columns are legacy
> and were backfilled into the child table.

### homework_files (files attached to a `file` homework — D28)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | passed to the download route as `?file=` |
| `homework_id` | uuid | → homework on delete cascade |
| `storage_provider` | text | always `r2` today (D34) |
| `file_path` | text | not null; the R2 object key (e.g. `homework/<batch>/<uuid>.pdf`); never a public URL |
| `file_name` | text | not null; original filename, used on download |
| `file_size` | bigint | bytes (for display) |
| `mime_type` | text | `application/pdf` or an `image/*` type |
| `order` | int | not null default 0; display order |
| `created_at` | timestamptz | |

### homework_questions (MCQ body; mirrors `questions`)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `homework_id` | uuid | → homework on delete cascade |
| `question_text` | text | not null |
| `options` | jsonb | `[{ "key":"A", "text":"..." }]` (4 items) |
| `correct_answer` | text | correct option **key**. Never projected for students (F10) |
| `explanation` | text | optional. Never projected for students before submission |
| `difficulty` | text | `easy`\|`medium`\|`hard` |
| `order` | int | display order |
| `created_at` | timestamptz | |

> **Answer secrecy** is identical to `questions`: only teacher routes and the grading
> helpers project `correct_answer`/`explanation` (scoring + admin/post-submit review). The
> **content shape** (plain text / formatting-HTML / inline image data URI, D31) is
> identical to `questions` too — same shared editor + renderer, no schema change.

### homework_attempts (one per student per homework)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `homework_id` | uuid | → homework on delete cascade |
| `student_id` | uuid | → users on delete cascade |
| `status` | text | `submitted` (graded MCQ) \| `done` (file marked complete) (CHECK) |
| `score` | numeric | MCQ only (NULL for `file`) |
| `max_score` | numeric | MCQ only |
| `correct_count` | int | MCQ only |
| `answers` | jsonb | `[{ "questionId":"…", "optionKey":"A" }]` (MCQ) |
| `submitted_at` | timestamptz | when submitted / marked done |
| `created_at` | timestamptz | |
| **unique** | (`homework_id`,`student_id`) | **DB-level single-attempt/completion guarantee** |

Like `quiz_attempts`, `homework_attempts` is written only by server-side scoring /
mark-done code, so scores and completions can't be forged.

### push_subscriptions (F15 — one row per device push endpoint)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | → users on delete cascade; owner of this device subscription |
| `endpoint` | text | **unique**; the push service URL for this device/browser (the subscription's identity) |
| `p256dh` | text | the subscription's public key (Web Push encryption) |
| `auth` | text | the subscription's auth secret (Web Push encryption) |
| `user_agent` | text | optional; the browser UA at subscribe time (debugging) |
| `created_at` | timestamptz | |
| `last_seen_at` | timestamptz | refreshed on re-subscribe |

Written **server-side** after `requireUser` (the `user_id` is
always the authed user, never client-supplied). A send that gets `404`/`410` from the
push service **prunes** the row (the endpoint is gone). The **VAPID private key**
that signs pushes lives only in env, never in the DB.

### notification_events (F15 — dedupe / audit log)
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `type` | text | event kind: `homework` \| `study_material` \| `test_published` \| `test_live` |
| `ref_id` | uuid | the subject row (homework/material/quiz id) |
| `user_id` | uuid | → users on delete cascade; the student the event was for |
| `created_at` | timestamptz | |
| **unique** | (`type`,`ref_id`,`user_id`) | **one notification per student per event** |

Every fan-out **claims** its `(type, ref_id, user_id)` rows first
(insert-only upserts: `$setOnInsert` + `upsert: true`); only the documents that were newly inserted are actually
pushed. This makes the periodic **test-live cron** idempotent (a student is reminded
once, however often the cron runs) and makes a re-publish a no-op. Server-side writes
only.

### email_otps (D39 — pending email verification codes)
| Field | Type | Notes |
|---|---|---|
| `_id` | text | the lower-cased email |
| `code_hash` | text | SHA-256 of `email:code`; the plain code is never stored |
| `attempts` | int | wrong tries so far (max 5, then the code is void) |
| `sent_at` | timestamptz | last send (60 s resend cooldown) |
| `expires_at` | Date | 10 min after sending; **TTL index** deletes the document |

### app_settings (F17 — runtime admin-editable settings)
| Column | Type | Notes |
|---|---|---|
| `_id` | text | the setting key |
| `value` | object | shape depends on the key |
| `updated_at` | timestamptz | |
| `updated_by` | uuid | → users; who last changed it |

A small key-value store the admin edits from `/admin/settings` (no redeploy). Keys:
- `student_banners` → `{ "items": [ { "key": "<r2 object key>", "alt": "<text>",
  "mobileKey"?: "<r2 object key>" } ] }` (`mobileKey` = optional 16:9 phone crop, D48) —
  the student home carousel slides (F12). Image bytes live in the private R2 bucket
  under `settings/banners/`; absent ⇒ the student home shows the bundled
  `public/home/*` defaults. `GET /api/student/banners` serves signed URLs so students
  never see this collection.
- `site_hero` → `{ "main": Slot, "inset": Slot }` with `Slot = SiteImage | null |
  { "removed": true }`, and `site_gallery` → `{ "items": SiteImage[], "custom": bool }`
  (≤ 12), where `SiteImage = { "key", "alt", "w", "h" }` — the public home page photos
  (F25). `key` is an upload under `settings/site/` **or** a bundled default path
  (`/home/site/*.jpg`, allowlisted). `null` slot ⇒ bundled default; `removed` ⇒
  placeholder. Gallery: missing doc, or `items: []` without `custom: true` (the pre-D47
  "reset" shape) ⇒ bundled defaults; `custom: true` + empty ⇒ placeholder. Served publicly
  only through `GET /api/public/site-images/[file]`, which checks the key is currently
  referenced here.

Read/written only by teacher routes (and the banner route above, which returns images
only). Students never receive the raw settings.

## Attempt timing model (canonical)

Let `open = scheduled_at` and `due = scheduled_at + duration_minutes` (the
**on-time deadline** — only used to flag lateness). There is **no time-based hard
lock**: once a test opens it stays startable indefinitely. The only thing that
locks a test is the **teacher closing it** (`quizzes.status = 'closed'`).

| Now / quiz status | Student can start? | Flag |
|---|---|---|
| `now < open` | No — locked, show countdown | — |
| `now ≥ open`, status `published` | Yes | on-time if submitted by `due`, else `is_late = true` |
| status `closed`, no attempt | No | `missed` |

- A student who misses the scheduled time can still take the test at any later time
  while it is published; their attempt is simply flagged `is_late` (submitted after
  `due`). "Missed" now means the teacher **closed** the test before the student
  attempted it — not that a time window elapsed.
- One attempt only — enforced by the unique constraint **and** re-checked server-side.
- Timer = `duration_minutes` from the real `started_at` (each student gets their full
  duration no matter how late they start); auto-submit at zero. All timing validated
  server-side; the client clock is untrusted. Closing a test blocks **new** starts;
  an already in-progress attempt still runs its full duration to completion.
- The shared timing helper is `utils/test.ts`: `computePhase(timing, now, status)`
  returns `closed` only when the quiz status is `closed`, `upcoming` before `open`,
  otherwise `open`. `personalDeadline(startedAt, durationMinutes) = startedAt +
  duration`. `LATE_GRACE_MINUTES` (`utils/constants.ts`) no longer gates anything; it
  survives only as the informational `closesAt = due + grace` marker in reporting JSON.

## Access control & indexes

There are no database-side policies (D38): the browser never talks to MongoDB, and
every Route Handler authorizes the caller first (`utils/auth.ts`). What RLS used to
add implicitly is now explicit in code:

| Collection | Student may read… (enforced in) |
|---|---|
| `users` | nothing directly; own id comes from the session. Contact fields only in teacher routes. |
| `batches` | enrolled batches' public fields (`/api/student/batches`). |
| `quizzes` / `questions` | published/closed, **non-archived** tests in enrolled batches (`requireStudentTest`, `/api/student/tests`); question bodies **without** answers until submitted. |
| `quiz_attempts` / `homework_attempts` | own attempts only; written only by the server's start/autosave/submit/mark-done code. |
| `subjects` / `study_materials` / `study_material_files` | non-archived rows in enrolled batches; downloads re-check enrollment per request. |
| `homework` / `homework_questions` / `homework_files` | published, non-archived homework in enrolled batches (`requireStudentHomework`); answers only after submit. |
| `app_settings` | nothing (banner images via signed URLs; website photos via the referenced-only public image route). |

**Indexes** (`ensureIndexes()`, idempotent, run once per server process):
- unique: `users.email`, `student_batches(student_id, batch_id)`,
  `quiz_attempts(quiz_id, student_id)`, `homework_attempts(homework_id, student_id)`,
  `push_subscriptions.endpoint`, `notification_events(type, ref_id, user_id)`.
- TTL: `email_otps.expires_at`.
- lookup: the `batch_id` / parent-id fields used by list and count queries.

## Open items
- No `GenerationLog` table yet (optional AI auditing from the spec).
