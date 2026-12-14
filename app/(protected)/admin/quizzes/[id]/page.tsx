"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Card, Empty, Flex, Grid, Input, Segmented, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  LockOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { TestStatusTag, type TestStatus } from "@/components/admin/ui";
import { fmtDate } from "@/components/admin/students";
import {
  DetailError,
  DetailHeader,
  DetailSkeleton,
  HISTORY_FILTERS,
  KpiRow,
  KpiTile,
  OutcomeTag,
  PassTag,
  ScoreMeter,
  confirmDanger,
  inHistoryFilter,
  type HistoryFilter,
  type Outcome,
} from "@/components/admin/detail";

const { Text } = Typography;

type ResultRow = {
  student_id: string;
  name: string;
  outcome: Outcome;
  started_at: string | null;
  submitted_at: string | null;
  is_late: boolean;
  score: number | null;
  max_score: number | null;
  correct_count: number | null;
  percent: number | null;
  passed: boolean | null;
};

type ResultsPayload = {
  test: {
    id: string;
    title: string;
    batch_name: string | null;
    scheduled_at: string | null;
    duration_minutes: number;
    total_questions: number | null;
    marks_per_question: number;
    negative_marking: number;
    passing_marks: number | null;
    status: string;
    question_count: number;
    phase: "upcoming" | "open" | "closed";
    opens_at: string | null;
    due_at: string | null;
    closes_at: string | null;
  };
  summary: {
    enrolled: number;
    on_time: number;
    late: number;
    in_progress: number;
    expired: number;
    missed: number;
    pending: number;
    submitted: number;
    average_score: number | null;
    average_percent: number | null;
  };
  rows: ResultRow[];
};

// Phase always with an icon + label.
const PHASE: Record<string, { color: string; label: string; icon: React.ReactNode }> = {
  upcoming: { color: "blue", label: "Upcoming", icon: <ClockCircleOutlined /> },
  open: { color: "green", label: "Open now", icon: <CheckCircleOutlined /> },
  closed: { color: "default", label: "Closed", icon: <LockOutlined /> },
};

/**
 * Admin test detail hub (F7, consistent with the other detail pages — F27/D52):
 * header with Edit / Delete, KPI tiles, and the per-student results (search + filter
 * tabs; table on desktop, cards on phones). Results rows open the student's page.
 */
export default function TestResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { message, modal } = App.useApp();
  const isDesktop = Grid.useBreakpoint().md ?? true;
  const [data, setData] = useState<ResultsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/tests/${id}/results`);
        if (!res.ok) {
          setError((await res.json().catch(() => ({}))).error ?? "Failed to load results.");
          return;
        }
        setData(await res.json());
        setError(null);
      } catch {
        setError("Failed to load results. Check your connection.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, reloadKey]);

  const confirmDelete = () =>
    confirmDanger(modal, {
      title: `Delete "${data?.test.title ?? "this test"}"?`,
      content: "Tests that students have attempted are archived (results kept); others are permanently removed.",
      okText: "Delete",
      onOk: async () => {
        const res = await fetch(`/api/tests/${id}`, { method: "DELETE" });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          message.error(body.error || "Failed to delete test");
          return;
        }
        message.success(body.archived ? "Test archived — results were kept." : "Test deleted.");
        router.push("/admin/quizzes");
        router.refresh();
      },
    });

  const q = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (data?.rows ?? [])
        .filter((r) => inHistoryFilter(r.outcome, filter))
        .filter((r) => !q || r.name.toLowerCase().includes(q)),
    [data, filter, q]
  );

  if (loading)
    return (
      <PageContainer>
        <DetailSkeleton />
      </PageContainer>
    );

  if (error || !data)
    return (
      <PageContainer>
        <DetailError
          title="Couldn't open this test"
          message={error ?? "It may have been removed."}
          onRetry={() => {
            setLoading(true);
            setError(null);
            setReloadKey((k) => k + 1);
          }}
          backHref="/admin/quizzes"
          backLabel="Back to tests"
        />
      </PageContainer>
    );

  const { test, summary } = data;
  const phase = PHASE[test.phase] ?? PHASE.upcoming;
  const submittedPct = summary.enrolled ? Math.round((summary.submitted / summary.enrolled) * 100) : 0;
  const count = (f: HistoryFilter) => data.rows.filter((r) => inHistoryFilter(r.outcome, f)).length;
  const student = (r: ResultRow) => <Link href={`/admin/students/${r.student_id}`}>{r.name}</Link>;

  const columns: ColumnsType<ResultRow> = [
    {
      title: "Student",
      key: "name",
      render: (_, r) => <Text strong>{student(r)}</Text>,
      sorter: (a, b) => a.name.localeCompare(b.name),
    },
    { title: "Status", key: "outcome", render: (_, r) => <OutcomeTag outcome={r.outcome} /> },
    {
      title: "Started",
      key: "started_at",
      render: (_, r) => (r.started_at ? fmtDate(r.started_at) : <Text type="secondary">—</Text>),
      sorter: (a, b) => Date.parse(a.started_at ?? "0") - Date.parse(b.started_at ?? "0"),
    },
    {
      title: "Submitted",
      key: "submitted_at",
      render: (_, r) => (r.submitted_at ? fmtDate(r.submitted_at) : <Text type="secondary">—</Text>),
      sorter: (a, b) => Date.parse(a.submitted_at ?? "0") - Date.parse(b.submitted_at ?? "0"),
    },
    {
      title: "Score",
      key: "score",
      render: (_, r) => <ScoreMeter score={r.score} max={r.max_score} percent={r.percent} passed={r.passed} />,
      sorter: (a, b) => (a.score ?? -1) - (b.score ?? -1),
    },
    { title: "Result", key: "passed", render: (_, r) => (r.passed == null ? <Text type="secondary">—</Text> : <PassTag passed={r.passed} />) },
  ];

  return (
    <PageContainer>
      <DetailHeader
        crumbs={[{ label: "Tests", href: "/admin/quizzes" }, { label: test.title }]}
        icon={<FileTextOutlined />}
        from="#34d399"
        to="#059669"
        title={test.title}
        tags={
          <>
            <TestStatusTag status={test.status as TestStatus} />
            <Tag color={phase.color} icon={phase.icon} style={{ marginInlineEnd: 0 }}>
              {phase.label}
            </Tag>
            {test.batch_name && <Tag style={{ marginInlineEnd: 0 }}>{test.batch_name}</Tag>}
          </>
        }
        meta={
          <>
            {fmtDate(test.scheduled_at)} · {test.duration_minutes} min · {test.question_count} questions · +
            {test.marks_per_question}
            {test.negative_marking ? ` / −${test.negative_marking}` : ""} per question
            {test.passing_marks != null ? ` · pass ${test.passing_marks}` : ""}
          </>
        }
        actions={
          <>
            <Button icon={<FilePdfOutlined />} onClick={() => router.push(`/admin/print/test/${id}`)}>
              Download PDF
            </Button>
            <Button icon={<EditOutlined />} onClick={() => router.push(`/admin/quizzes/${id}/edit`)}>
              Edit
            </Button>
            <Button danger icon={<DeleteOutlined />} onClick={confirmDelete}>
              Delete
            </Button>
          </>
        }
      />

      <KpiRow>
        {[
          <KpiTile key="e" label="Enrolled" value={summary.enrolled} note="students in the batch" />,
          <KpiTile
            key="s"
            label="Submitted"
            value={summary.submitted}
            suffix={`/ ${summary.enrolled}`}
            meter={{ percent: submittedPct }}
            note={`${summary.on_time} on time · ${summary.late} late`}
          />,
          <KpiTile
            key="m"
            label="Missed"
            value={summary.missed}
            note={`${summary.in_progress + summary.expired + summary.pending} not finished yet`}
          />,
          <KpiTile
            key="a"
            label="Average score"
            value={summary.average_score ?? "—"}
            suffix={summary.average_percent != null ? `(${summary.average_percent}%)` : undefined}
            meter={summary.average_percent != null ? { percent: summary.average_percent } : undefined}
            note={summary.average_percent == null ? "No submissions yet" : undefined}
          />,
        ]}
      </KpiRow>

      <Card title="Results" styles={{ body: { padding: isDesktop ? 0 : 12 } }}>
        <Flex gap={12} wrap align="center" style={{ padding: isDesktop ? "16px 16px 12px" : "0 0 12px" }}>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Search student"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: "1 1 200px", maxWidth: 300 }}
          />
          <div className="stu-filter">
            <Segmented<HistoryFilter>
              value={filter}
              onChange={setFilter}
              options={HISTORY_FILTERS.map(([value, label]) => ({ value, label: `${label} (${count(value)})` }))}
            />
          </div>
        </Flex>
        {rows.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={data.rows.length === 0 ? "No students enrolled in this test's batch yet." : "Nobody matches."}
            style={{ padding: "16px 0 24px" }}
          />
        ) : isDesktop ? (
          <Table<ResultRow>
            rowKey="student_id"
            columns={columns}
            dataSource={rows}
            scroll={{ x: "max-content" }}
            pagination={{ pageSize: 20, hideOnSinglePage: true }}
          />
        ) : (
          <Flex vertical gap={10}>
            {rows.map((r) => (
              <Card key={r.student_id} size="small">
                <Flex justify="space-between" gap={8} align="flex-start">
                  <div style={{ minWidth: 0 }}>
                    <Text strong ellipsis style={{ display: "block" }}>
                      {student(r)}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {r.submitted_at ? `Submitted ${fmtDate(r.submitted_at)}` : r.started_at ? `Started ${fmtDate(r.started_at)}` : "Not started"}
                    </Text>
                  </div>
                  <Flex gap={4} wrap justify="flex-end">
                    <OutcomeTag outcome={r.outcome} />
                    <PassTag passed={r.passed} />
                  </Flex>
                </Flex>
                {r.percent != null && (
                  <div style={{ marginTop: 8 }}>
                    <ScoreMeter score={r.score} max={r.max_score} percent={r.percent} passed={r.passed} minWidth={0} />
                  </div>
                )}
              </Card>
            ))}
          </Flex>
        )}
      </Card>
    </PageContainer>
  );
}
