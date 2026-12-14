"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Card, Empty, Flex, Tag, Typography } from "antd";
import { DeleteOutlined, FilePdfOutlined, SolutionOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { HomeworkStatusTag } from "@/components/admin/ui";
import { dueInfo } from "@/utils/studentTime";
import { fmtDate } from "@/components/admin/students";
import {
  DetailError,
  DetailHeader,
  DetailSkeleton,
  FileRow,
  KpiRow,
  KpiTile,
  QuestionView,
  confirmDanger,
} from "@/components/admin/detail";
import { useNow } from "@/components/student/useNow";
import type { StoredFileMeta } from "@/utils/studyMaterial";

const { Text, Paragraph } = Typography;

type Question = {
  uid: string;
  text: string;
  options: { key: string; text: string }[];
  correctOptionKey: string;
  explanation?: string;
  difficulty?: string;
};

type HomeworkDetail = {
  id: string;
  batch_id: string;
  batch_name: string | null;
  type: "mcq" | "file";
  title: string;
  description: string | null;
  due_at: string | null;
  total_questions: number | null;
  marks_per_question: number;
  negative_marking: number;
  files: StoredFileMeta[];
  status: "draft" | "published";
  is_published: boolean;
  attempt_count: number;
  questions: Question[];
};

/**
 * Admin Homework detail hub (F14, consistent with the other detail pages — F27/D52):
 * header with Delete, KPI tiles (completion vs the batch's enrolled count), then the
 * MCQ questions (correct answer marked, admin-only) or the attached files. The only
 * place a homework is viewed / downloaded / deleted.
 */
export default function HomeworkDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { message, modal } = App.useApp();
  const now = useNow();
  const [hw, setHw] = useState<HomeworkDetail | null>(null);
  const [enrolled, setEnrolled] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const [hRes, bRes] = await Promise.all([fetch(`/api/homework/${id}`), fetch("/api/batches")]);
        if (!hRes.ok) {
          setError((await hRes.json().catch(() => ({}))).error ?? "Homework not found.");
          return;
        }
        const data = (await hRes.json()) as HomeworkDetail;
        setHw(data);
        setError(null);
        if (bRes.ok) {
          const batches = (await bRes.json()) as { id: string; student_count?: number }[];
          setEnrolled(batches.find((b) => b.id === data.batch_id)?.student_count ?? null);
        }
      } catch {
        setError("Failed to load homework. Check your connection.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, reloadKey]);

  const openFile = async (fileId: string, mode: "view" | "download") => {
    try {
      const res = await fetch(`/api/homework/${id}/download?mode=${mode}&file=${encodeURIComponent(fileId)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || "Could not open the file");
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not open the file");
    }
  };

  const confirmDelete = () =>
    confirmDanger(modal, {
      title: `Delete "${hw?.title ?? "this homework"}"?`,
      content: "If any student has already done it, it is archived instead so their history is kept.",
      okText: "Delete",
      onOk: async () => {
        const res = await fetch(`/api/homework/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          message.error(data.error || "Failed to delete");
          return;
        }
        message.success(data.archived ? "Homework archived — history kept." : "Homework deleted.");
        router.push("/admin/homework");
      },
    });

  if (loading)
    return (
      <PageContainer>
        <DetailSkeleton />
      </PageContainer>
    );

  if (error || !hw)
    return (
      <PageContainer>
        <DetailError
          title="Couldn't open this homework"
          message={error ?? "It may have been removed."}
          onRetry={() => {
            setLoading(true);
            setError(null);
            setReloadKey((k) => k + 1);
          }}
          backHref="/admin/homework"
          backLabel="Back to homework"
        />
      </PageContainer>
    );

  const mcq = hw.type === "mcq";
  const overdue = !!hw.due_at && Date.parse(hw.due_at) < now;
  const pct = enrolled ? Math.round((hw.attempt_count / enrolled) * 100) : null;

  return (
    <PageContainer>
      <DetailHeader
        crumbs={[{ label: "Homework", href: "/admin/homework" }, { label: hw.title }]}
        icon={mcq ? <SolutionOutlined /> : <FilePdfOutlined />}
        from={mcq ? "#a78bfa" : "#38bdf8"}
        to={mcq ? "#7c3aed" : "#0284c7"}
        title={hw.title}
        tags={
          <>
            <HomeworkStatusTag published={hw.is_published} />
            <Tag color={mcq ? "purple" : "blue"} style={{ marginInlineEnd: 0 }}>
              {mcq ? "MCQ" : "PDF / Image"}
            </Tag>
            {hw.batch_name && <Tag style={{ marginInlineEnd: 0 }}>{hw.batch_name}</Tag>}
          </>
        }
        meta={
          <>
            {hw.due_at ? (
              <Text type={overdue ? "danger" : "secondary"} style={{ fontSize: 13 }}>
                Due {fmtDate(hw.due_at)}
                {overdue ? " (overdue)" : ""}
              </Text>
            ) : (
              "No deadline"
            )}
          </>
        }
        actions={
          <>
            {mcq && hw.questions.length > 0 && (
              <Button icon={<FilePdfOutlined />} onClick={() => router.push(`/admin/print/homework/${id}`)}>
                Download PDF
              </Button>
            )}
            <Button danger icon={<DeleteOutlined />} onClick={confirmDelete}>
              Delete
            </Button>
          </>
        }
      />

      <KpiRow>
        {[
          <KpiTile
            key="done"
            label="Students done"
            value={hw.attempt_count}
            suffix={enrolled != null ? `/ ${enrolled}` : undefined}
            meter={pct != null ? { percent: pct } : undefined}
            note={pct != null ? `${pct}% of the batch` : undefined}
          />,
          <KpiTile
            key="due"
            label="Due"
            value={hw.due_at ? new Date(hw.due_at).toLocaleDateString([], { day: "numeric", month: "short" }) : "—"}
            note={dueInfo(hw.due_at, now)?.label ?? "No deadline"}
          />,
          mcq ? (
            <KpiTile
              key="q"
              label="Questions"
              value={hw.questions.length}
              suffix={hw.total_questions ? `/ ${hw.total_questions}` : undefined}
            />
          ) : (
            <KpiTile key="f" label="Files" value={hw.files.length} />
          ),
          mcq ? (
            <KpiTile
              key="m"
              label="Marking"
              value={`+${hw.marks_per_question}`}
              note={hw.negative_marking ? `−${hw.negative_marking} per wrong answer` : "No negative marking"}
            />
          ) : (
            <KpiTile key="t" label="Type" value="Read & mark done" />
          ),
        ]}
      </KpiRow>

      {hw.description ? (
        <Card title="Instructions" style={{ marginBottom: 16 }}>
          <Paragraph style={{ margin: 0, whiteSpace: "pre-line" }} ellipsis={{ rows: 6, expandable: true, symbol: "more" }}>
            {hw.description}
          </Paragraph>
        </Card>
      ) : null}

      {mcq ? (
        <Card title={`Questions (${hw.questions.length})`} styles={{ body: { padding: hw.questions.length ? 12 : 24 } }}>
          {hw.questions.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No questions." />
          ) : (
            <Flex vertical gap={12}>
              {hw.questions.map((q, i) => (
                <QuestionView key={q.uid} q={q} number={i + 1} />
              ))}
            </Flex>
          )}
        </Card>
      ) : (
        <Card title={`Files (${hw.files.length})`} styles={{ body: { padding: "4px 16px" } }}>
          {hw.files.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No files attached." style={{ margin: "16px 0" }} />
          ) : (
            hw.files.map((f) => (
              <FileRow
                key={f.id}
                name={f.file_name}
                mime={f.mime_type}
                size={f.file_size}
                onView={() => openFile(f.id, "view")}
                onDownload={() => openFile(f.id, "download")}
              />
            ))
          )}
        </Card>
      )}
    </PageContainer>
  );
}
