"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  App,
  Alert,
  Button,
  Card,
  Empty,
  Flex,
  Progress,
  Result,
  Skeleton,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  DownloadOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  FileImageOutlined,
  FilePdfOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { QuestionContent } from "@/components/QuestionContent";
import { OptionList, ReviewList, StatTile, type ReviewItem } from "@/components/student/ui";
import { formatFileSize, isImageMime } from "@/utils/studyMaterial";
import { DUE_TAG_COLOR, dueInfo, shortDateTime } from "@/utils/studentTime";

const { Title, Text, Paragraph } = Typography;

type HomeworkFile = {
  id: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
};
type Option = { key: string; text: string };
type Question = { id: string; text: string; options: Option[]; order: number };
type Attempt = {
  status: "submitted" | "done";
  score?: number | null;
  max_score?: number | null;
  correct_count?: number | null;
  submitted_at: string;
};
type Homework = {
  id: string;
  type: "mcq" | "file";
  title: string;
  description: string | null;
  due_at: string | null;
  batch_name: string | null;
  files: HomeworkFile[];
};
type Bootstrap = {
  homework: Homework;
  questions: Question[];
  attempt: Attempt | null;
  review: ReviewItem[] | null;
};

const LIST = "/student/homework";

// Unsubmitted MCQ answers are kept as a per-device draft (D40) so a reload or a
// dropped connection doesn't wipe them. Cleared on submit; never sent until then.
const draftKey = (id: string) => `nc.hw.${id}.draft`;
function loadDraft(id: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(draftKey(id));
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function storeDraft(id: string, answers: Record<string, string> | null) {
  try {
    if (!answers || Object.keys(answers).length === 0) window.localStorage.removeItem(draftKey(id));
    else window.localStorage.setItem(draftKey(id), JSON.stringify(answers));
  } catch {
    /* storage unavailable — the draft just won't survive a reload */
  }
}

/**
 * Student homework detail (F14 / F20). MCQ → attempt & submit once (graded), then
 * review. PDF/image → view/download, then mark done (no upload back).
 */
export default function StudentHomeworkDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { message, modal } = App.useApp();

  const [data, setData] = useState<Bootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [review, setReview] = useState<ReviewItem[] | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/student/homework/${id}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Could not load homework");
        if (!active) return;
        const boot = body as Bootstrap;
        setData(boot);
        setAttempt(boot.attempt);
        setReview(boot.review);
        setLoadError(null);
        if (boot.attempt) storeDraft(id, null);
        else {
          // Restore only answers that still match a current question + option.
          const draft = loadDraft(id);
          const valid: Record<string, string> = {};
          for (const q of boot.questions)
            if (draft[q.id] && q.options.some((o) => o.key === draft[q.id])) valid[q.id] = draft[q.id];
          setAnswers(valid);
        }
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : "Could not load homework");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, reloadKey]);

  const pick = useCallback(
    (questionId: string, key: string) => {
      setAnswers((prev) => {
        const next = { ...prev, [questionId]: key };
        storeDraft(id, next);
        return next;
      });
    },
    [id]
  );

  const openFile = async (fileId: string, mode: "view" | "download") => {
    try {
      const res = await fetch(
        `/api/homework/${id}/download?mode=${mode}&file=${encodeURIComponent(fileId)}`
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) throw new Error(body.error || "Could not open the file");
      window.open(body.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not open the file");
    }
  };

  const answeredCount = useMemo(
    () => (data ? data.questions.filter((q) => answers[q.id] != null).length : 0),
    [data, answers]
  );

  const submitMcq = async () => {
    if (!data) return;
    setSubmitting(true);
    try {
      const payload = {
        answers: data.questions.map((q) => ({
          questionId: q.id,
          optionKey: answers[q.id] ?? null,
        })),
      };
      const res = await fetch(`/api/student/homework/${id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not submit");
      storeDraft(id, null);
      setReview(body.review);
      setAttempt({
        status: "submitted",
        score: body.score,
        max_score: body.maxScore,
        correct_count: body.correctCount,
        submitted_at: body.submittedAt,
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      message.success("Homework submitted!");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not submit");
    } finally {
      setSubmitting(false);
    }
  };

  const confirmSubmit = () => {
    if (!data) return;
    const unanswered = data.questions.length - answeredCount;
    modal.confirm({
      title: "Submit homework?",
      icon: <ExclamationCircleOutlined />,
      content:
        unanswered > 0
          ? `${unanswered} question${unanswered === 1 ? " is" : "s are"} unanswered and will score zero. You can only submit once.`
          : "You can only submit once.",
      okText: "Submit",
      cancelText: "Keep working",
      onOk: submitMcq,
    });
  };

  const markDone = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/student/homework/${id}/complete`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not mark done");
      setAttempt({ status: "done", submitted_at: body.submitted_at });
      message.success("Marked as done!");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not mark done");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <PageContainer max={820}>
        <Card>
          <Skeleton active paragraph={{ rows: 5 }} />
        </Card>
      </PageContainer>
    );
  }

  if (!data) {
    return (
      <PageContainer max={820}>
        <Result
          status="warning"
          title="Couldn't open this homework"
          subTitle={loadError ?? "It may have been removed."}
          extra={
            <Flex gap={8} justify="center" wrap>
              <Button
                type="primary"
                onClick={() => {
                  setLoading(true);
                  setReloadKey((k) => k + 1);
                }}
              >
                Try again
              </Button>
              <Button onClick={() => router.push(LIST)}>Back to homework</Button>
            </Flex>
          }
        />
      </PageContainer>
    );
  }

  const hw = data.homework;
  const submitted = attempt != null;
  const due = submitted ? null : dueInfo(hw.due_at);
  const total = data.questions.length;

  return (
    <PageContainer max={820}>
      {/* Header */}
      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: "clamp(16px, 4vw, 22px)" } }}>
        <Flex gap={6} wrap style={{ marginBottom: 8 }}>
          <Tag color={hw.type === "mcq" ? "purple" : "blue"} style={{ marginInlineEnd: 0 }}>
            {hw.type === "mcq" ? "MCQ" : "PDF / Image"}
          </Tag>
          {hw.batch_name ? <Tag style={{ marginInlineEnd: 0 }}>{hw.batch_name}</Tag> : null}
          {submitted ? (
            <Tag icon={<CheckCircleFilled />} color="success" style={{ marginInlineEnd: 0 }}>
              {attempt?.status === "done" ? "Done" : "Submitted"}
            </Tag>
          ) : due ? (
            <Tag color={DUE_TAG_COLOR[due.tone]} style={{ marginInlineEnd: 0 }}>
              {due.label}
            </Tag>
          ) : null}
        </Flex>
        <Title level={3} style={{ margin: 0 }}>
          {hw.title}
        </Title>
        {hw.due_at && (
          <Text type="secondary" style={{ fontSize: 13 }}>
            Due {shortDateTime(hw.due_at)}
          </Text>
        )}
        {hw.description ? (
          <Paragraph
            type="secondary"
            style={{ marginTop: 10, marginBottom: 0, whiteSpace: "pre-line" }}
            ellipsis={{ rows: 4, expandable: true, symbol: "more" }}
          >
            {hw.description}
          </Paragraph>
        ) : null}
      </Card>

      {/* ---------- FILE HOMEWORK ---------- */}
      {hw.type === "file" && (
        <>
          <Card title="Files" styles={{ body: { padding: 16 } }} style={{ marginBottom: 16 }}>
            {hw.files.length === 0 ? (
              <Text type="secondary">No files attached.</Text>
            ) : (
              <Flex vertical gap={14}>
                {hw.files.map((f) => {
                  const image = isImageMime(f.mime_type);
                  return (
                    <Flex key={f.id} align="center" gap={12} wrap>
                      <span
                        className="stu-tile"
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          fontSize: 19,
                          flexShrink: 0,
                          ["--a" as string]: image ? "#0ea5e9" : "#f43f5e",
                          ["--b" as string]: image ? "#06b6d4" : "#dc2626",
                        }}
                      >
                        {image ? <FileImageOutlined /> : <FilePdfOutlined />}
                      </span>
                      <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                        <Text ellipsis style={{ display: "block" }}>
                          {f.file_name}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {image ? "Image" : "PDF"} · {formatFileSize(f.file_size)}
                        </Text>
                      </div>
                      <Flex gap={8}>
                        <Button icon={<EyeOutlined />} onClick={() => openFile(f.id, "view")}>
                          View
                        </Button>
                        <Button
                          icon={<DownloadOutlined />}
                          aria-label={`Download ${f.file_name}`}
                          onClick={() => openFile(f.id, "download")}
                        />
                      </Flex>
                    </Flex>
                  );
                })}
              </Flex>
            )}
          </Card>
          {submitted ? (
            <Alert
              type="success"
              showIcon
              message="You marked this homework done."
              description={
                attempt?.submitted_at ? `Completed ${shortDateTime(attempt.submitted_at)}` : undefined
              }
            />
          ) : (
            <div className="stu-sticky-bottom above-nav">
              <Card styles={{ body: { padding: 12 } }}>
                <Flex align="center" gap={12} wrap>
                  <Text type="secondary" style={{ flex: "1 1 200px" }}>
                    Finished reading? Mark this homework as done.
                  </Text>
                  <Button type="primary" size="large" loading={submitting} onClick={markDone}>
                    Mark as done
                  </Button>
                </Flex>
              </Card>
            </div>
          )}
        </>
      )}

      {/* ---------- MCQ HOMEWORK ---------- */}
      {hw.type === "mcq" && (
        <>
          {submitted && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                gap: 10,
                marginBottom: 20,
              }}
            >
              <StatTile
                label="Score"
                value={attempt?.score ?? 0}
                suffix={`/ ${attempt?.max_score ?? 0}`}
                from="#10b981"
                to="#059669"
              />
              <StatTile label="Correct" value={attempt?.correct_count ?? 0} suffix={`/ ${total}`} />
            </div>
          )}

          {total === 0 ? (
            <Card>
              <Empty description="This homework has no questions." />
            </Card>
          ) : submitted && review ? (
            <>
              <Title level={5} style={{ marginBottom: 12 }}>
                Answer review
              </Title>
              <ReviewList items={review} />
            </>
          ) : submitted ? (
            <Alert type="success" showIcon message="Submitted." />
          ) : (
            <>
              <Card styles={{ body: { padding: "12px 16px" } }} style={{ marginBottom: 12 }}>
                <Flex justify="space-between" align="center" gap={12}>
                  <Text strong>
                    {answeredCount}/{total} answered
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Draft saved on this device
                  </Text>
                </Flex>
                <Progress
                  percent={total ? Math.round((answeredCount / total) * 100) : 0}
                  showInfo={false}
                  size="small"
                  strokeColor={{ from: "#8b5cf6", to: "#d946ef" }}
                  style={{ margin: "6px 0 0" }}
                />
              </Card>
              <Flex vertical gap={12}>
                {data.questions.map((q, i) => (
                  <Card key={q.id} styles={{ body: { padding: 16 } }}>
                    <div className="question-stem" style={{ fontSize: 15, lineHeight: 1.55, marginBottom: 12 }}>
                      <Text strong className="question-stem-no">Q{i + 1}.</Text>
                      <QuestionContent value={q.text} className="question-stem-body" />
                    </div>
                    <OptionList
                      name={`Question ${i + 1}`}
                      options={q.options}
                      value={answers[q.id]}
                      onChange={(k) => pick(q.id, k)}
                    />
                  </Card>
                ))}
              </Flex>
              <div className="stu-sticky-bottom above-nav">
                <Button type="primary" size="large" block loading={submitting} onClick={confirmSubmit}>
                  Submit homework ({answeredCount}/{total})
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </PageContainer>
  );
}
