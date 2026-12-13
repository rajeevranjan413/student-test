"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Card, Col, Empty, Flex, Input, Row, Select, Tag, Typography, theme } from "antd";
import {
  BookOutlined,
  CalendarOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  StatusCounts,
  TestStatusTag,
  countHomework,
  countTests,
  type TestStatus,
} from "@/components/admin/ui";
import { ContactButtons, StudentAvatar, fmtDate } from "@/components/admin/students";
import {
  DetailError,
  DetailHeader,
  DetailSkeleton,
  KpiRow,
  KpiTile,
  confirmDanger,
} from "@/components/admin/detail";
import { useNow } from "@/components/student/useNow";
import { formatBatchTiming } from "@/utils/batch";

const { Text, Paragraph } = Typography;

type EnrolledStudent = { id: string; full_name: string | null; email: string | null; phone: string | null };
type AvailableStudent = { id: string; full_name: string | null; email: string | null };
type BatchTest = { id: string; title: string; status: TestStatus | null; scheduled_at: string | null };

type Payload = {
  id: string;
  name: string | null;
  start_time: string | null;
  end_time: string | null;
  description: string | null;
  exam_level: string | null;
  status: string | null;
  students: EnrolledStudent[];
  available_students: AvailableStudent[];
  tests: BatchTest[];
};

/**
 * Admin batch detail hub (F2, consistent with the other detail pages — F27/D52):
 * header with Edit / Archive, KPI tiles, details, the enrolled students (search, add,
 * remove) and the batch's tests (→ test page, New test with this batch preselected).
 */
export default function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { message, modal } = App.useApp();
  const { token } = theme.useToken();
  const now = useNow();
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addId, setAddId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  // This batch's homework, for the Homework KPI + status split (F28).
  const [homework, setHomework] = useState<{ is_published: boolean }[]>([]);

  const load = useCallback(async () => {
    try {
      const [res, hRes] = await Promise.all([
        fetch(`/api/batches/${id}`),
        fetch(`/api/homework?batch=${encodeURIComponent(id)}`),
      ]);
      if (hRes.ok) setHomework(await hRes.json());
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "Failed to load batch.");
        return;
      }
      setData(await res.json());
      setError(null);
    } catch {
      setError("Failed to load batch. Check your connection.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const enroll = async () => {
    if (!addId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/batches/${id}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: addId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Failed");
      message.success("Student added to the batch.");
      setAddId(undefined);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to add student.");
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = (s: EnrolledStudent) =>
    confirmDanger(modal, {
      title: `Remove ${s.full_name ?? "this student"} from the batch?`,
      content: "They stop seeing this batch's tests and homework. Their test history is kept.",
      okText: "Remove",
      onOk: async () => {
        const res = await fetch(`/api/batches/${id}/students`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ student_id: s.id }),
        });
        if (!res.ok) {
          message.error((await res.json().catch(() => ({}))).error ?? "Failed to remove student.");
          return;
        }
        message.success("Student removed from the batch.");
        await load();
      },
    });

  const confirmArchive = () =>
    confirmDanger(modal, {
      title: `Archive "${data?.name ?? "this batch"}"?`,
      content: "It is hidden from lists and sign-up. Results and history are kept.",
      okText: "Archive",
      onOk: async () => {
        const res = await fetch(`/api/batches/${id}`, { method: "DELETE" });
        if (!res.ok) {
          message.error((await res.json().catch(() => ({}))).error ?? "Failed to archive batch.");
          return;
        }
        message.success("Batch archived.");
        router.push("/admin/batches");
      },
    });

  const q = query.trim().toLowerCase();
  const students = useMemo(
    () =>
      (data?.students ?? [])
        .filter(
          (s) =>
            !q ||
            [s.full_name, s.email, s.phone].some((v) => (v ?? "").toLowerCase().includes(q))
        )
        .sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? "")),
    [data, q]
  );
  const tests = useMemo(
    () =>
      [...(data?.tests ?? [])].sort(
        (a, b) => Date.parse(b.scheduled_at ?? "0") - Date.parse(a.scheduled_at ?? "0")
      ),
    [data]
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
          title="Couldn't open this batch"
          message={error ?? "It may have been archived."}
          onRetry={() => {
            setLoading(true);
            setError(null);
            load();
          }}
          backHref="/admin/batches"
          backLabel="Back to batches"
        />
      </PageContainer>
    );

  const timing = formatBatchTiming(data.start_time, data.end_time);
  const next = data.tests
    .filter((t) => t.status !== "closed" && t.scheduled_at && Date.parse(t.scheduled_at) > now)
    .sort((a, b) => Date.parse(a.scheduled_at ?? "0") - Date.parse(b.scheduled_at ?? "0"))[0];

  const rowStyle = (last: boolean): React.CSSProperties => ({
    padding: "10px 4px",
    borderBottom: last ? "none" : `1px solid ${token.colorSplit}`,
  });

  return (
    <PageContainer>
      <DetailHeader
        crumbs={[{ label: "Batches", href: "/admin/batches" }, { label: data.name ?? "Batch" }]}
        icon={<BookOutlined />}
        from="#3b82f6"
        to="#1d4ed8"
        title={data.name ?? "Batch"}
        tags={
          <>
            {data.exam_level && (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                {data.exam_level}
              </Tag>
            )}
            {data.status && data.status !== "active" && (
              <Tag style={{ marginInlineEnd: 0 }}>{data.status}</Tag>
            )}
          </>
        }
        meta={timing ? `Class time ${timing}` : "No class time set"}
        actions={
          <>
            <Button icon={<EditOutlined />} onClick={() => router.push(`/admin/batches/${id}/edit`)}>
              Edit
            </Button>
            <Button danger icon={<DeleteOutlined />} onClick={confirmArchive}>
              Archive
            </Button>
          </>
        }
      />

      <KpiRow>
        {[
          <KpiTile key="s" label="Students" value={data.students.length} note={`${data.available_students.length} not in this batch`} />,
          <KpiTile
            key="t"
            label="Tests"
            value={data.tests.length}
            note={<StatusCounts counts={countTests(data.tests)} />}
          />,
          <KpiTile
            key="h"
            label="Homework"
            value={homework.length}
            note={homework.length ? <StatusCounts counts={countHomework(homework)} /> : "None yet"}
          />,
          <KpiTile
            key="n"
            label="Next test"
            value={next ? new Date(next.scheduled_at as string).toLocaleDateString([], { day: "numeric", month: "short" }) : "—"}
            note={next ? next.title : "Nothing scheduled"}
          />,
        ]}
      </KpiRow>

      {data.description ? (
        <Card title="About this batch" style={{ marginBottom: 16 }}>
          <Paragraph style={{ margin: 0, whiteSpace: "pre-line" }} ellipsis={{ rows: 5, expandable: true, symbol: "more" }}>
            {data.description}
          </Paragraph>
        </Card>
      ) : null}

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={14}>
          <Card title={`Students (${data.students.length})`} styles={{ body: { padding: "12px 16px" } }}>
            <Flex gap={8} wrap style={{ marginBottom: 12 }}>
              <Select
                showSearch
                allowClear
                placeholder="Add a student to this batch…"
                style={{ flex: 1, minWidth: 200 }}
                value={addId}
                onChange={setAddId}
                optionFilterProp="label"
                options={data.available_students.map((s) => ({
                  value: s.id,
                  label: s.full_name ?? s.email ?? s.id,
                }))}
                notFoundContent="Everyone is already in this batch"
              />
              <Button type="primary" icon={<UserAddOutlined />} onClick={enroll} disabled={!addId} loading={busy}>
                Add
              </Button>
            </Flex>
            {data.students.length > 8 && (
              <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder="Search students"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ marginBottom: 8 }}
              />
            )}
            {students.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={data.students.length === 0 ? "No students in this batch yet." : "Nobody matches."}
              />
            ) : (
              students.map((s, i) => (
                <Flex key={s.id} align="center" gap={12} wrap style={rowStyle(i === students.length - 1)}>
                  <StudentAvatar student={s} size={38} />
                  <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                    <Link href={`/admin/students/${s.id}`}>
                      <Text strong ellipsis style={{ display: "block" }}>
                        {s.full_name ?? "Student"}
                      </Text>
                    </Link>
                    <Text type="secondary" ellipsis style={{ display: "block", fontSize: 12 }}>
                      {[s.phone, s.email].filter(Boolean).join(" · ") || "—"}
                    </Text>
                  </div>
                  <Flex gap={6} align="center">
                    <ContactButtons phone={s.phone} email={s.email} />
                    <Button size="small" danger type="text" onClick={() => confirmRemove(s)}>
                      Remove
                    </Button>
                  </Flex>
                </Flex>
              ))
            )}
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card
            title={`Tests (${data.tests.length})`}
            styles={{ body: { padding: "4px 16px" } }}
            extra={
              <Button
                type="link"
                icon={<PlusOutlined />}
                onClick={() => router.push(`/admin/quizzes/new?batch=${encodeURIComponent(id)}`)}
                style={{ paddingInline: 0 }}
              >
                New test
              </Button>
            }
          >
            {tests.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No tests for this batch yet." style={{ margin: "16px 0" }} />
            ) : (
              tests.map((t, i) => (
                <Link key={t.id} href={`/admin/quizzes/${t.id}`} className="adm-link-row" style={rowStyle(i === tests.length - 1)}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Text strong ellipsis style={{ display: "block" }}>
                      {t.title}
                    </Text>
                    <Flex gap={8} align="center" wrap style={{ marginTop: 4 }}>
                      {t.status && <TestStatusTag status={t.status} />}
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        <CalendarOutlined /> {fmtDate(t.scheduled_at)}
                      </Text>
                    </Flex>
                  </span>
                  <RightOutlined style={{ color: token.colorTextTertiary, fontSize: 12 }} />
                </Link>
              ))
            )}
          </Card>
        </Col>
      </Row>
    </PageContainer>
  );
}
