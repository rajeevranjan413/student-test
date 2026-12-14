"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Card,
  Drawer,
  Flex,
  Grid,
  Progress,
  Result,
  Skeleton,
  Tag,
  Typography,
} from "antd";
import {
  AppstoreOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudSyncOutlined,
  ExclamationCircleOutlined,
  FlagFilled,
  FlagOutlined,
  LeftOutlined,
  LockOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { QuestionContent } from "@/components/QuestionContent";
import { OptionList, ReviewList, StatTile, type ReviewItem } from "@/components/student/ui";
import { opensLabel, shortDateTime } from "@/utils/studentTime";

const { Title, Text } = Typography;

type Option = { key: string; text: string };
type Question = { id: string; text: string; options: Option[]; order: number };
type ResultPayload = {
  score: number;
  max_score: number;
  correct_count: number;
  is_late: boolean;
  submitted_at: string;
  auto_submitted?: boolean;
  passing_marks?: number | null;
  review: ReviewItem[];
};
type Meta = {
  id: string;
  title: string;
  batch_name: string | null;
  scheduled_at: string | null;
  duration_minutes: number;
  marks_per_question: number;
  negative_marking: number;
  passing_marks: number | null;
  total_questions: number | null;
  question_count: number;
};
type Boot = {
  meta: Meta;
  phase: "upcoming" | "open" | "closed";
  state: "not_started" | "in_progress" | "submitted" | "missed";
  attempt?: { started_at: string; deadline: string; answers: Ans[] };
  questions?: Question[];
  result?: ResultPayload;
};
type Ans = { questionId: string; optionKey: string | null };

type UiPhase = "loading" | "error" | "prestart" | "upcoming" | "missed" | "taking" | "result";
type SaveState = "idle" | "saving" | "saved" | "error";

const LIST = "/student/tests";
const WARN_MS = 5 * 60_000;
const DANGER_MS = 60_000;

// Mark-for-review is a per-device study aid (D40) — never sent to the server.
const markedKey = (id: string) => `nc.test.${id}.marked`;
function loadMarked(id: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(markedKey(id));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}
function storeMarked(id: string, s: Set<string> | null) {
  try {
    if (!s || s.size === 0) window.localStorage.removeItem(markedKey(id));
    else window.localStorage.setItem(markedKey(id), JSON.stringify([...s]));
  } catch {
    /* storage unavailable — marks just won't persist */
  }
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Student take-test screen (F6, redesigned in F20): pre-start → one-question-at-a-time
 * player with navigator + timer → graded result. Every rule (window, single attempt,
 * deadline, scoring, answer secrecy) is enforced by the /api/student/tests/[id]/*
 * endpoints; this page only renders and autosaves.
 */
export default function TakeTestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { message, modal } = App.useApp();
  const screens = Grid.useBreakpoint();
  const wide = Boolean(screens.lg);

  const [ui, setUi] = useState<UiPhase>("loading");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [questions, setQuestions] = useState<Question[]>([]);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [cur, setCur] = useState(0);
  const [navOpen, setNavOpen] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [result, setResult] = useState<ResultPayload | null>(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submittedRef = useRef(false); // guards against double auto/manual submit
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answersRef = useRef(answers);
  const warnedRef = useRef({ warn: false, danger: false });
  const dialogOpenRef = useRef(false);
  const autoTriedRef = useRef(false); // the timer auto-submits at most once

  const applyStarted = useCallback(
    (qs: Question[], deadlineIso: string, saved: Ans[]) => {
      setQuestions([...qs].sort((a, b) => a.order - b.order));
      const dl = new Date(deadlineIso).getTime();
      setDeadline(dl);
      setRemaining(dl - Date.now());
      const map: Record<string, string> = {};
      for (const a of saved) if (a.optionKey != null) map[a.questionId] = a.optionKey;
      answersRef.current = map;
      setAnswers(map);
      setMarked(loadMarked(id));
      // Resume at the first unanswered question.
      const firstOpen = qs.findIndex((q) => map[q.id] == null);
      setCur(firstOpen === -1 ? 0 : firstOpen);
      setUi("taking");
    },
    [id]
  );

  // --- Bootstrap ---
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/student/tests/${id}`);
        const data = (await res.json().catch(() => ({}))) as Boot & { error?: string };
        if (!res.ok) {
          setError(data.error ?? "Could not load this test.");
          setUi("error");
          return;
        }
        setMeta(data.meta);
        if (data.state === "submitted" && data.result) {
          setResult(data.result);
          setUi("result");
        } else if (data.state === "in_progress" && data.attempt && data.questions) {
          applyStarted(data.questions, data.attempt.deadline, data.attempt.answers);
        } else if (data.state === "missed") {
          setUi("missed");
        } else if (data.phase === "upcoming") {
          setUi("upcoming");
        } else {
          setUi("prestart");
        }
      } catch {
        setError("Could not load this test. Check your connection.");
        setUi("error");
      }
    })();
  }, [id, applyStarted, reloadKey]);

  // --- Autosave (debounced) ---
  const flushSave = useCallback(() => {
    const payload: Ans[] = Object.entries(answersRef.current).map(([questionId, optionKey]) => ({
      questionId,
      optionKey,
    }));
    setSaveState("saving");
    fetch(`/api/student/tests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: payload }),
    })
      .then((r) => setSaveState(r.ok ? "saved" : "error"))
      // Best-effort; the final submit carries every answer anyway.
      .catch(() => setSaveState("error"));
  }, [id]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushSave, 600);
  }, [flushSave]);

  // Retry a failed save as soon as the connection comes back.
  useEffect(() => {
    if (ui !== "taking") return;
    const onOnline = () => {
      if (!submittedRef.current) flushSave();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ui, flushSave]);

  const pick = useCallback(
    (questionId: string, optionKey: string) => {
      const next = { ...answersRef.current, [questionId]: optionKey };
      answersRef.current = next;
      setAnswers(next);
      scheduleSave();
    },
    [scheduleSave]
  );

  const toggleMark = useCallback(
    (questionId: string) => {
      setMarked((prev) => {
        const next = new Set(prev);
        if (next.has(questionId)) next.delete(questionId);
        else next.add(questionId);
        storeMarked(id, next);
        return next;
      });
    },
    [id]
  );

  const doSubmit = useCallback(
    async (auto: boolean) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const payload: Ans[] = Object.entries(answersRef.current).map(([questionId, optionKey]) => ({
        questionId,
        optionKey,
      }));
      try {
        const res = await fetch(`/api/student/tests/${id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers: payload }),
        });
        const data = (await res.json().catch(() => ({}))) as ResultPayload & { error?: string };
        if (!res.ok) {
          // Already submitted / time up — reload to reflect the server's view.
          message.warning(data.error ?? "Could not submit.");
          submittedRef.current = false;
          const boot = await fetch(`/api/student/tests/${id}`).then((r) => r.json());
          if (boot.state === "submitted" && boot.result) {
            submittedRef.current = true;
            setResult(boot.result);
            setUi("result");
          }
          return;
        }
        storeMarked(id, null);
        setResult(data);
        setUi("result");
        window.scrollTo({ top: 0 });
        if (auto) message.info("Time's up — your test was submitted automatically.");
        else message.success("Test submitted.");
      } catch {
        submittedRef.current = false;
        message.error("Couldn't reach the server. Check your connection and submit again.");
      } finally {
        setSubmitting(false);
      }
    },
    [id, message]
  );

  // --- Timer: ticks locally, auto-submits at zero, warns at 5 min and 1 min ---
  useEffect(() => {
    if (ui !== "taking" || deadline == null) return;
    const tick = () => {
      const left = deadline - Date.now();
      setRemaining(left);
      if (left <= DANGER_MS && !warnedRef.current.danger && left > 0) {
        warnedRef.current.danger = true;
        warnedRef.current.warn = true;
        message.warning("1 minute left — your answers will be submitted automatically.");
      } else if (left <= WARN_MS && !warnedRef.current.warn && left > DANGER_MS) {
        warnedRef.current.warn = true;
        message.warning("5 minutes left.");
      }
      if (left <= 0 && !autoTriedRef.current) {
        autoTriedRef.current = true;
        doSubmit(true);
      }
    };
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [ui, deadline, doSubmit, message]);

  // --- Leave-page guard while an attempt is open ---
  useEffect(() => {
    if (ui !== "taking") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (submittedRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [ui]);

  const goTo = useCallback(
    (i: number) => {
      setCur(Math.max(0, Math.min(questions.length - 1, i)));
      setNavOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [questions.length]
  );

  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.id] != null).length,
    [questions, answers]
  );

  const confirmSubmit = useCallback(() => {
    const unanswered = questions.length - answeredCount;
    const markedCount = questions.filter((q) => marked.has(q.id)).length;
    dialogOpenRef.current = true;
    modal.confirm({
      title: "Submit your test?",
      icon: <ExclamationCircleOutlined />,
      content: (
        <div>
          <Flex gap={8} wrap style={{ margin: "8px 0 12px" }}>
            <Tag color="blue">{answeredCount} answered</Tag>
            {unanswered > 0 && <Tag color="orange">{unanswered} unanswered</Tag>}
            {markedCount > 0 && <Tag color="gold">{markedCount} marked for review</Tag>}
          </Flex>
          <Text type="secondary">You can&apos;t change your answers after submitting.</Text>
        </div>
      ),
      okText: "Submit test",
      cancelText: "Keep working",
      onOk: () => doSubmit(false),
      afterClose: () => {
        dialogOpenRef.current = false;
      },
    });
  }, [answeredCount, doSubmit, marked, modal, questions]);

  // --- Keyboard shortcuts (desktop): A–D / 1–4 pick, ←/→ move ---
  useEffect(() => {
    if (ui !== "taking") return;
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpenRef.current || navOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const q = questions[cur];
      if (!q) return;
      if (e.key === "ArrowRight") return goTo(cur + 1);
      if (e.key === "ArrowLeft") return goTo(cur - 1);
      const k = e.key.toUpperCase();
      const idx = /^[1-9]$/.test(k) ? Number(k) - 1 : k.length === 1 ? k.charCodeAt(0) - 65 : -1;
      const opt = idx >= 0 ? q.options[idx] : undefined;
      if (opt) pick(q.id, opt.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui, questions, cur, navOpen, goTo, pick]);

  const retry = () => {
    setError(null);
    setUi("loading");
    setReloadKey((k) => k + 1);
  };

  async function start() {
    setStarting(true);
    try {
      const res = await fetch(`/api/student/tests/${id}/start`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        message.error(data.error ?? "Could not start the test.");
        return;
      }
      warnedRef.current = { warn: false, danger: false };
      autoTriedRef.current = false;
      applyStarted(data.questions ?? [], data.deadline, data.answers ?? []);
    } catch {
      message.error("Couldn't reach the server. Check your connection.");
    } finally {
      setStarting(false);
    }
  }

  const backBtn = <Button onClick={() => router.push(LIST)}>Back to my tests</Button>;

  // ---------- Renders ----------
  if (ui === "loading")
    return (
      <PageContainer max={820}>
        <Card>
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      </PageContainer>
    );

  if (ui === "error" || !meta)
    return (
      <PageContainer max={820}>
        <Result
          status="warning"
          title="Couldn't open this test"
          subTitle={error ?? "Something went wrong."}
          extra={
            <Flex gap={8} justify="center" wrap>
              <Button type="primary" onClick={retry}>
                Try again
              </Button>
              {backBtn}
            </Flex>
          }
        />
      </PageContainer>
    );

  if (ui === "upcoming")
    return (
      <PageContainer max={820}>
        <Result
          icon={<ClockCircleOutlined style={{ color: "#3b82f6" }} />}
          title={meta.title}
          subTitle={`This test opens ${opensLabel(meta.scheduled_at)} (${shortDateTime(meta.scheduled_at)}). Come back then.`}
          extra={backBtn}
        />
      </PageContainer>
    );

  if (ui === "missed")
    return (
      <PageContainer max={820}>
        <Result
          icon={<LockOutlined style={{ color: "#94a3b8" }} />}
          title="Test closed"
          subTitle={`"${meta.title}" has been closed by your teacher and can no longer be taken.`}
          extra={backBtn}
        />
      </PageContainer>
    );

  if (ui === "prestart") {
    const facts: { label: string; value: string }[] = [
      { label: "Questions", value: String(meta.question_count) },
      { label: "Duration", value: `${meta.duration_minutes} min` },
      { label: "Marks / question", value: String(meta.marks_per_question) },
      {
        label: "Negative marking",
        value: meta.negative_marking > 0 ? `−${meta.negative_marking}` : "None",
      },
      ...(meta.passing_marks != null
        ? [{ label: "Pass mark", value: String(meta.passing_marks) }]
        : []),
      {
        label: "Max score",
        value: String(meta.question_count * meta.marks_per_question),
      },
    ];
    return (
      <PageContainer max={720}>
        <div className="stu-hero" style={{ padding: "clamp(20px, 5vw, 28px)", marginBottom: 16 }}>
          {meta.batch_name && <span className="stu-hero-pill">{meta.batch_name}</span>}
          <Title level={3} style={{ color: "#fff", margin: "12px 0 4px", fontWeight: 800 }}>
            {meta.title}
          </Title>
          <Text style={{ color: "rgba(255,255,255,0.9)" }}>
            Opened {shortDateTime(meta.scheduled_at)}
          </Text>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
            gap: 10,
            marginBottom: 16,
          }}
        >
          {facts.map((f) => (
            <Card key={f.label} styles={{ body: { padding: "12px 14px" } }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {f.label}
              </Text>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{f.value}</div>
            </Card>
          ))}
        </div>
        <Card style={{ marginBottom: 16 }} styles={{ body: { padding: 16 } }}>
          <Text strong>Before you start</Text>
          <ul style={{ margin: "8px 0 0", paddingLeft: 20, lineHeight: 1.8 }}>
            <li>You get <b>one attempt</b>. The timer starts as soon as you tap Start.</li>
            <li>Answers save automatically — if you close the app, the timer keeps running.</li>
            <li>When time runs out your saved answers are submitted for you.</li>
            <li>Use <b>Mark for review</b> to flag questions to revisit before submitting.</li>
          </ul>
        </Card>
        <div className="stu-sticky-bottom">
          <Flex gap={8}>
            <Button size="large" onClick={() => router.push(LIST)}>
              Cancel
            </Button>
            <Button type="primary" size="large" block loading={starting} onClick={start}>
              Start test
            </Button>
          </Flex>
        </div>
      </PageContainer>
    );
  }

  if (ui === "result" && result) {
    const passMark = meta.passing_marks ?? result.passing_marks ?? null;
    const pass = passMark != null ? result.score >= passMark : null;
    const pct = result.max_score ? Math.round((result.score / result.max_score) * 100) : 0;
    const from = pass === false ? "#f59e0b" : pass ? "#10b981" : "#3b82f6";
    const to = pass === false ? "#ef4444" : pass ? "#059669" : "#4f46e5";
    const total = result.review.length;
    const wrong = result.review.filter((r) => !r.isCorrect && r.chosenKey != null).length;
    const skipped = result.review.filter((r) => r.chosenKey == null).length;
    return (
      <PageContainer max={820}>
        <Card style={{ marginBottom: 16, textAlign: "center" }} styles={{ body: { padding: 24 } }}>
          <Progress
            type="circle"
            percent={Math.max(0, pct)}
            size={112}
            strokeColor={{ "0%": from, "100%": to }}
            format={() => (
              <span style={{ fontWeight: 800, fontSize: 24 }}>{Math.max(0, pct)}%</span>
            )}
          />
          <Title level={4} style={{ margin: "14px 0 4px" }}>
            {meta.title}
          </Title>
          <Flex gap={6} justify="center" wrap>
            {pass != null && (
              <Tag color={pass ? "green" : "red"}>{pass ? "Passed" : "Did not pass"}</Tag>
            )}
            {result.is_late && <Tag color="volcano">Submitted late</Tag>}
            {result.auto_submitted && <Tag color="gold">Auto-submitted</Tag>}
          </Flex>
          <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 13 }}>
            Submitted {shortDateTime(result.submitted_at)}
            {passMark != null ? ` · Pass mark ${passMark}` : ""}
          </Text>
        </Card>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
            gap: 10,
            marginBottom: 20,
          }}
        >
          <StatTile label="Score" value={result.score} suffix={`/ ${result.max_score}`} from={from} to={to} />
          <StatTile label="Correct" value={result.correct_count} suffix={`/ ${total}`} />
          <StatTile label="Wrong" value={wrong} />
          <StatTile label="Skipped" value={skipped} />
        </div>
        <Title level={5} style={{ marginBottom: 12 }}>
          Answer review
        </Title>
        <ReviewList items={result.review} />
        <Flex justify="center" style={{ marginTop: 20 }}>
          {backBtn}
        </Flex>
      </PageContainer>
    );
  }

  // ---------- Taking ----------
  const q = questions[cur];
  const level =
    remaining == null ? "" : remaining <= DANGER_MS ? " is-danger" : remaining <= WARN_MS ? " is-warn" : "";
  const isLast = cur === questions.length - 1;

  const palette = (
    <div>
      <div className="stu-qnav">
        {questions.map((qq, i) => (
          <button
            key={qq.id}
            type="button"
            aria-label={`Question ${i + 1}${answers[qq.id] ? ", answered" : ""}${marked.has(qq.id) ? ", marked for review" : ""}`}
            aria-current={i === cur ? "step" : undefined}
            className={[
              "tap",
              answers[qq.id] ? "is-answered" : "",
              i === cur ? "is-current" : "",
              marked.has(qq.id) ? "is-marked" : "",
            ].join(" ")}
            onClick={() => goTo(i)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <Flex gap={14} wrap style={{ marginTop: 14, fontSize: 12 }}>
        <Text type="secondary">
          <span className="stu-legend-dot" style={{ background: "var(--primary)", borderColor: "var(--primary)" }} />
          Answered
        </Text>
        <Text type="secondary">
          <span className="stu-legend-dot" />
          Not answered
        </Text>
        <Text type="secondary">
          <span className="stu-legend-dot" style={{ background: "#f59e0b", borderColor: "#f59e0b", borderRadius: 99 }} />
          Marked
        </Text>
      </Flex>
      <Button type="primary" block style={{ marginTop: 16 }} loading={submitting} onClick={confirmSubmit}>
        Submit test
      </Button>
    </div>
  );

  const saveLabel =
    saveState === "saving" ? (
      <Text type="secondary" style={{ fontSize: 12 }}>
        <CloudSyncOutlined /> Saving…
      </Text>
    ) : saveState === "saved" ? (
      <Text type="secondary" style={{ fontSize: 12 }}>
        <CheckCircleOutlined /> Saved
      </Text>
    ) : saveState === "error" ? (
      <Text type="warning" style={{ fontSize: 12 }}>
        <ExclamationCircleOutlined /> Not saved — retrying
      </Text>
    ) : null;

  return (
    <PageContainer max={wide ? 1080 : 760}>
      {/* Sticky test header — pinned below the app bar, never behind it. */}
      <div className="stu-sticky-top" style={{ marginBottom: 16 }}>
        <Card styles={{ body: { padding: "12px 14px" } }} style={{ boxShadow: "0 8px 24px -16px rgba(16,24,40,0.35)" }}>
          <Flex justify="space-between" align="center" gap={10}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <Text strong ellipsis style={{ display: "block", fontSize: 15 }}>
                {meta.title}
              </Text>
              <Flex gap={10} align="center" wrap>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {answeredCount}/{questions.length} answered
                </Text>
                {saveLabel}
              </Flex>
            </div>
            {remaining != null && (
              <span className={`stu-timer${level}`} role="timer" aria-label="Time left">
                <ClockCircleOutlined />
                {formatClock(remaining)}
              </span>
            )}
            {!wide && (
              <Button
                icon={<AppstoreOutlined />}
                aria-label="All questions"
                onClick={() => setNavOpen(true)}
              />
            )}
          </Flex>
          <Progress
            percent={questions.length ? Math.round((answeredCount / questions.length) * 100) : 0}
            showInfo={false}
            size="small"
            strokeColor={{ from: "#3b82f6", to: "#4f46e5" }}
            style={{ margin: "8px 0 0" }}
          />
        </Card>
      </div>

      <Flex gap={16} align="flex-start">
        <div style={{ flex: 1, minWidth: 0 }}>
          {q ? (
            <Card styles={{ body: { padding: "clamp(16px, 4vw, 24px)" } }}>
              <Flex justify="space-between" align="center" gap={8} style={{ marginBottom: 12 }}>
                <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                  Question {cur + 1} of {questions.length}
                </Tag>
                <Button
                  size="small"
                  type={marked.has(q.id) ? "primary" : "default"}
                  ghost={marked.has(q.id)}
                  icon={marked.has(q.id) ? <FlagFilled style={{ color: "#f59e0b" }} /> : <FlagOutlined />}
                  onClick={() => toggleMark(q.id)}
                >
                  {marked.has(q.id) ? "Marked" : "Mark for review"}
                </Button>
              </Flex>
              <div className="question-stem" style={{ fontSize: 16, lineHeight: 1.55, marginBottom: 16 }}>
                <QuestionContent value={q.text} className="question-stem-body" />
              </div>
              <OptionList
                name={`Question ${cur + 1}`}
                options={q.options}
                value={answers[q.id]}
                onChange={(k) => pick(q.id, k)}
              />
              {wide && (
                <Text type="secondary" style={{ display: "block", marginTop: 14, fontSize: 12 }}>
                  Tip: press A–D to answer, ← / → to move between questions.
                </Text>
              )}
            </Card>
          ) : (
            <Alert type="warning" showIcon message="This test has no questions." />
          )}

          <div className="stu-sticky-bottom">
            <Flex gap={8}>
              <Button size="large" icon={<LeftOutlined />} disabled={cur === 0} onClick={() => goTo(cur - 1)}>
                {wide ? "Previous" : ""}
              </Button>
              {isLast ? (
                <Button type="primary" size="large" block loading={submitting} onClick={confirmSubmit}>
                  Submit test
                </Button>
              ) : (
                <Button type="primary" size="large" block onClick={() => goTo(cur + 1)}>
                  Next <RightOutlined />
                </Button>
              )}
            </Flex>
          </div>
        </div>

        {wide && (
          <Card
            title="Questions"
            style={{ width: 300, flexShrink: 0, position: "sticky", top: "calc(56px + 120px)" }}
            styles={{ body: { padding: 16 } }}
          >
            {palette}
          </Card>
        )}
      </Flex>

      <Drawer
        title={`Questions · ${answeredCount}/${questions.length} answered`}
        placement="bottom"
        height="auto"
        open={navOpen}
        onClose={() => setNavOpen(false)}
        styles={{ body: { paddingBottom: "calc(24px + env(safe-area-inset-bottom))" } }}
      >
        {palette}
      </Drawer>
    </PageContainer>
  );
}
