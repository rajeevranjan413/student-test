"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert, Button, Checkbox, Flex, Segmented, Select, Skeleton, Typography } from "antd";
import { ArrowLeftOutlined, DownloadOutlined } from "@ant-design/icons";
import { NCMark } from "@/components/layout/NCLogo";
import { QuestionContent } from "@/components/QuestionContent";
import { isBlankContent } from "@/utils/richText";

const { Text } = Typography;

type Kind = "test" | "homework";
type Option = { key: string; text: string };
type Question = { uid: string; text: string; options: Option[]; correctOptionKey: string; explanation: string };

/** Everything the paper needs, normalised from the test or homework API. */
type Paper = {
  title: string;
  batch: string | null;
  when: string | null; // test: scheduled at · homework: due at
  whenLabel: string;
  duration: number | null;
  marks: number;
  negative: number;
  passing: number | null;
  description: string | null;
  questions: Question[];
};

type Version = "paper" | "both" | "key";

const CENTER_NAME = "Neeraj Competitive Classes";
const CENTER_MOTTO = "No game · No fame · Only aim";

const fmtWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ""));

async function loadPaper(kind: Kind, id: string): Promise<Paper> {
  const res = await fetch(kind === "test" ? `/api/tests/${id}` : `/api/homework/${id}`);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error ?? "Couldn't load this paper.");
  if (kind === "homework" && d.type !== "mcq")
    throw new Error("This homework is a PDF / image, so there are no questions to print.");
  return {
    title: d.title,
    batch: d.batch_name ?? null,
    when: kind === "test" ? (d.scheduled_at ?? null) : (d.due_at ?? null),
    whenLabel: kind === "test" ? "Date" : "Due",
    duration: kind === "test" ? (d.duration_minutes ?? null) : null,
    marks: Number(d.marks_per_question ?? 1),
    negative: Number(d.negative_marking ?? 0),
    passing: kind === "test" ? (d.passing_marks ?? null) : null,
    description: kind === "homework" ? (d.description ?? null) : null,
    questions: d.questions ?? [],
  };
}

const WATERMARK = "Neeraj Competitive Classes - Run by Neeraj Sir";

/** Questions-per-page choices; "auto" lets the columns flow and fill each page. */
const PER_PAGE = ["auto", 6, 8, 10, 12, 14, 16, 20] as const;
type PerPage = (typeof PER_PAGE)[number];

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out.length ? out : [[]];
}

function Watermark() {
  return (
    <div className="paper-wm" aria-hidden>
      <span>{WATERMARK}</span>
    </div>
  );
}

/** One question: number + stem, then (A)–(D) — 2×2 when the options are short. */
function PaperQuestion({ q, n }: { q: Question; n: number }) {
  const stacked = q.options.some((o) => o.text.length > 16);
  return (
    <li className="paper-q">
      <div className="paper-q-stem">
        <span className="paper-q-no">{n}.</span>
        <QuestionContent value={q.text} className="paper-q-text" />
      </div>
      <ol className={`paper-opts${stacked ? " is-stacked" : ""}`}>
        {q.options.map((o) => (
          <li key={o.key}>
            <span className="paper-opt-key">({o.key})</span>
            <span>{o.text}</span>
          </li>
        ))}
      </ol>
    </li>
  );
}

/**
 * Printable question paper for a test or MCQ homework (F29). Every page is split into
 * two columns filled column by column (left top→bottom, then right). "Questions per
 * page" fixes how many sit on each page (half per column); "Auto" lets the columns
 * flow. Each page carries a diagonal watermark. The on-screen preview draws one A4
 * sheet per page at print size and flags a sheet whose questions don't fit.
 * "Download PDF" opens the browser's print dialog ("Save as PDF"), named after
 * `document.title`. QuestionContent keeps bold/lists/images.
 */
export default function PrintPaperPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind: rawKind, id } = use(params);
  const kind: Kind = rawKind === "homework" ? "homework" : "test";
  const backHref = kind === "test" ? `/admin/quizzes/${id}` : `/admin/homework/${id}`;

  const [paper, setPaper] = useState<Paper | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState<Version>("paper");
  const [perPage, setPerPage] = useState<PerPage>(10);
  const [explain, setExplain] = useState(true);
  const [nameLines, setNameLines] = useState(true);
  const [overfull, setOverfull] = useState<number[]>([]);
  const sheetsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      try {
        setPaper(await loadPaper(kind, id));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load this paper.");
      }
    })();
  }, [kind, id]);

  // The browser's "Save as PDF" uses the document title as the file name.
  useEffect(() => {
    if (!paper) return;
    const prev = document.title;
    const suffix = version === "key" ? "Answer key" : version === "both" ? "Paper with answers" : "Question paper";
    document.title = `${paper.title} - ${suffix}`;
    return () => {
      document.title = prev;
    };
  }, [paper, version]);

  // Flag preview pages whose content is taller than an A4 page (they'd spill over).
  useEffect(() => {
    const root = sheetsRef.current;
    if (!root) return;
    const check = () => {
      const bad: number[] = [];
      root.querySelectorAll<HTMLElement>("[data-page]:not(.is-flow)").forEach((el) => {
        const body = el.querySelector<HTMLElement>(".paper-page-body");
        const cs = getComputedStyle(el);
        const room = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        if (body && body.offsetHeight > room + 2) bad.push(Number(el.dataset.page));
      });
      setOverfull((prev) => (prev.join() === bad.join() ? prev : bad));
    };
    const ro = new ResizeObserver(check);
    root.querySelectorAll("[data-page]").forEach((el) => ro.observe(el));
    root.querySelectorAll(".paper-page-body").forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [paper, version, perPage, nameLines, explain]);

  if (error)
    return (
      <div className="paper-screen">
        <Alert type="error" showIcon message={error} action={<Link href={backHref}>Back</Link>} />
      </div>
    );

  if (!paper)
    return (
      <div className="paper-screen">
        <Skeleton active paragraph={{ rows: 12 }} />
      </div>
    );

  const total = paper.questions.length;
  const maxMarks = total * paper.marks;
  const showPaper = version !== "key";
  const showKey = version !== "paper";
  const hasExplanations = paper.questions.some((q) => q.explanation && !isBlankContent(q.explanation));
  const pages = perPage === "auto" ? [paper.questions] : chunk(paper.questions, perPage);

  const instructions = [
    `This ${kind === "test" ? "paper" : "homework"} has ${total} multiple-choice question${total === 1 ? "" : "s"}; each has exactly one correct answer.`,
    `Each correct answer carries ${num(paper.marks)} mark${paper.marks === 1 ? "" : "s"}.`,
    paper.negative > 0
      ? `${num(paper.negative)} mark${paper.negative === 1 ? "" : "s"} will be deducted for each wrong answer. Unanswered questions get 0.`
      : "There is no negative marking.",
    ...(paper.duration ? [`Time allowed: ${paper.duration} minutes.`] : []),
    ...(paper.passing != null ? [`Pass marks: ${num(paper.passing)} out of ${num(maxMarks)}.`] : []),
  ];

  const header = (subtitle: string) => (
    <header className="paper-head">
      <div className="paper-brand">
        <NCMark className="h-11 w-11" />
        <div>
          <p className="paper-center">{CENTER_NAME}</p>
          <p className="paper-motto">{CENTER_MOTTO}</p>
        </div>
        <span className="paper-kind">{subtitle}</span>
      </div>
      <h1 className="paper-title">{paper.title}</h1>
      <dl className="paper-meta">
        {paper.batch && (
          <div>
            <dt>Batch</dt>
            <dd>{paper.batch}</dd>
          </div>
        )}
        {paper.when && (
          <div>
            <dt>{paper.whenLabel}</dt>
            <dd>{fmtWhen(paper.when)}</dd>
          </div>
        )}
        {paper.duration && (
          <div>
            <dt>Time</dt>
            <dd>{paper.duration} min</dd>
          </div>
        )}
        <div>
          <dt>Questions</dt>
          <dd>{total}</dd>
        </div>
        <div>
          <dt>Max marks</dt>
          <dd>{num(maxMarks)}</dd>
        </div>
        <div>
          <dt>Marking</dt>
          <dd>
            +{num(paper.marks)}
            {paper.negative > 0 ? ` / −${num(paper.negative)}` : ""}
          </dd>
        </div>
      </dl>
    </header>
  );

  // Question numbering continues across pages.
  let start = 0;
  const questionPages = pages.map((qs, p) => {
    const first = start;
    start += qs.length;
    const half = Math.ceil(qs.length / 2);
    const cols = [qs.slice(0, half), qs.slice(half)];
    const last = p === pages.length - 1;
    return (
      <div key={`q${p}`} data-page={p + 1} className={`paper-page${perPage === "auto" ? " is-flow" : ""}${overfull.includes(p + 1) ? " is-overfull" : ""}`}>
        <Watermark />
        <div className="paper-page-body">
          {p === 0 && (
            <>
              {header(kind === "test" ? "Question paper" : "Homework")}
              {nameLines && (
                <div className="paper-fields">
                  <span>Name: <i /></span>
                  <span>Roll no.: <i /></span>
                  <span>Signature: <i /></span>
                </div>
              )}
              {paper.description && <p className="paper-desc">{paper.description}</p>}
              <div className="paper-instructions">
                <p>Instructions</p>
                <ol>
                  {instructions.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ol>
              </div>
            </>
          )}
          {perPage === "auto" ? (
            <ol className="paper-flow">
              {qs.map((q, i) => (
                <PaperQuestion key={q.uid} q={q} n={first + i + 1} />
              ))}
            </ol>
          ) : (
            <div className="paper-cols">
              {cols.map((col, c) => (
                <ol key={c} className="paper-col">
                  {col.map((q, i) => (
                    <PaperQuestion key={q.uid} q={q} n={first + (c === 0 ? 0 : half) + i + 1} />
                  ))}
                </ol>
              ))}
            </div>
          )}
          {last && <p className="paper-end">— End of {kind === "test" ? "paper" : "homework"} —</p>}
        </div>
      </div>
    );
  });

  return (
    <div className="paper-screen">
      {/* Toolbar — screen only */}
      <div className="paper-toolbar">
        <Flex align="center" gap={8} wrap justify="space-between">
          <Link href={backHref}>
            <Button icon={<ArrowLeftOutlined />}>Back</Button>
          </Link>
          <Button type="primary" size="large" icon={<DownloadOutlined />} onClick={() => window.print()}>
            Download PDF
          </Button>
        </Flex>
        <div className="stu-filter" style={{ marginTop: 12 }}>
          <Segmented<Version>
            value={version}
            onChange={setVersion}
            options={[
              { value: "paper", label: "Question paper" },
              { value: "both", label: "Paper + answer key" },
              { value: "key", label: "Answer key only" },
            ]}
          />
        </div>
        <Flex gap={16} wrap align="center" style={{ marginTop: 12 }}>
          {showPaper && (
            <>
              <Flex align="center" gap={8}>
                <Text>Questions per page</Text>
                <Select<PerPage>
                  value={perPage}
                  onChange={setPerPage}
                  style={{ width: 110 }}
                  options={PER_PAGE.map((v) => ({
                    value: v,
                    label: v === "auto" ? "Auto" : `${v} (${v / 2} + ${v / 2})`,
                  }))}
                />
              </Flex>
              <Checkbox checked={nameLines} onChange={(e) => setNameLines(e.target.checked)}>
                Name &amp; roll no. lines
              </Checkbox>
            </>
          )}
          {showKey && hasExplanations && (
            <Checkbox checked={explain} onChange={(e) => setExplain(e.target.checked)}>
              Explanations
            </Checkbox>
          )}
        </Flex>
        {showPaper && overfull.length > 0 && perPage !== "auto" && (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            message={`Page ${overfull.join(", ")} has more than fits on one sheet — choose fewer questions per page.`}
          />
        )}
        <Text type="secondary" style={{ display: "block", marginTop: 10, fontSize: 12.5 }}>
          Two columns per page, filled left column first. In the print window choose <b>Save as PDF</b> (on
          phones: Share → Print → Save as PDF).
        </Text>
      </div>

      {/* The paper — one A4 sheet per page on screen, the PDF when printed */}
      <div className="paper-scroll">
        <div ref={sheetsRef} className="paper-sheets" style={{ colorScheme: "light" }}>
          {showPaper && questionPages}

          {showKey && (
            <div className="paper-page is-flow">
              <Watermark />
              <div className="paper-page-body">
                {header("Answer key")}
                <div className="paper-key">
                  {paper.questions.map((q, i) => (
                    <div key={q.uid} className="paper-key-cell">
                      <span>{i + 1}</span>
                      <b>{q.correctOptionKey}</b>
                    </div>
                  ))}
                </div>

                {explain && hasExplanations && (
                  <>
                    <h2 className="paper-h2">Solutions</h2>
                    <ol className="paper-flow">
                      {paper.questions.map((q, i) => {
                        const answer = q.options.find((o) => o.key === q.correctOptionKey);
                        return (
                          <li key={q.uid} className="paper-q">
                            <div className="paper-q-stem">
                              <span className="paper-q-no">{i + 1}.</span>
                              <QuestionContent value={q.text} className="paper-q-text" />
                            </div>
                            <p className="paper-answer">
                              Answer: ({q.correctOptionKey}) {answer?.text ?? ""}
                            </p>
                            {q.explanation && !isBlankContent(q.explanation) && (
                              <QuestionContent value={q.explanation} className="paper-explain" />
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Print: one fixed watermark repeats on every printed page. */}
      <div className="paper-wm paper-wm-print" aria-hidden>
        <span>{WATERMARK}</span>
      </div>
    </div>
  );
}
