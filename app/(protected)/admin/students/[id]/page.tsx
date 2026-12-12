"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  Col,
  Dropdown,
  Empty,
  Flex,
  Grid,
  Progress,
  Result,
  Row,
  Segmented,
  Skeleton,
  Table,
  Tag,
  Typography,
  theme,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircleFilled,
  CheckOutlined,
  ClockCircleFilled,
  CloseCircleFilled,
  EditOutlined,
  ExclamationCircleFilled,
  MinusCircleFilled,
  MoreOutlined,
  ReloadOutlined,
  RightOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { SetPasswordModal, StudentEditModal } from "@/components/admin/StudentEditModal";
import {
  ContactButtons,
  StudentAvatar,
  StudentStatusTags,
  fmtDate,
  studentMenuItems,
  useStudentActions,
  type StudentLike,
} from "@/components/admin/students";
import { fromNow } from "@/components/admin/ui";
import { useNow } from "@/components/student/useNow";
import { PageContainer } from "@/components/layout/PageContainer";
import { formatBatchTiming } from "@/utils/batch";

const { Title, Text } = Typography;

type Outcome = "on_time" | "late" | "in_progress" | "expired" | "missed" | "pending";

type HistoryRow = {
  test_id: string;
  title: string;
  batch_name: string | null;
  scheduled_at: string | null;
  outcome: Outcome;
  started_at: string | null;
  submitted_at: string | null;
  is_late: boolean;
  score: number | null;
  max_score: number | null;
  percent: number | null;
  passed: boolean | null;
};

type Payload = {
  student: {
    id: string;
    full_name: string | null;
    email: string | null;
    phone: string | null;
    active: boolean;
    created_at: string | null;
    status: "pending" | "approved";
    avatar: string | null;
    email_verified_at: string | null;
    approved_at: string | null;
  };
  batches: { id: string; name: string | null; start_time: string | null; end_time: string | null }[];
  history: HistoryRow[];
  summary: {
    assigned: number;
    submitted: number;
    on_time: number;
    late: number;
    missed: number;
    average_percent: number | null;
  };
};

// Status always ships with an icon + label (never colour alone).
const OUTCOME: Record<Outcome, { color: string; label: string; icon: React.ReactNode }> = {
  on_time: { color: "green", label: "On time", icon: <CheckCircleFilled /> },
  late: { color: "orange", label: "Late", icon: <ClockCircleFilled /> },
  in_progress: { color: "blue", label: "In progress", icon: <SyncOutlined /> },
  expired: { color: "orange", label: "Not submitted", icon: <ExclamationCircleFilled /> },
  missed: { color: "red", label: "Missed", icon: <CloseCircleFilled /> },
  pending: { color: "default", label: "Not started", icon: <MinusCircleFilled /> },
};

type HistoryFilter = "all" | "submitted" | "late" | "missed" | "open";
const inFilter = (r: HistoryRow, f: HistoryFilter) =>
  f === "all"
    ? true
    : f === "submitted"
      ? r.outcome === "on_time" || r.outcome === "late"
      : f === "late"
        ? r.outcome === "late"
        : f === "missed"
          ? r.outcome === "missed"
          : r.outcome === "pending" || r.outcome === "in_progress" || r.outcome === "expired";

/**
 * Admin student detail (F5 / F19, refreshed in F24): profile header with contact +
 * actions, details and batches, a KPI row with meters, and a filterable test history.
 * Shares avatar, status tags and actions with the Students list (D44).
 */
export default function StudentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const now = useNow();
  const { token } = theme.useToken();
  const isDesktop = Grid.useBreakpoint().md ?? true;
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [filter, setFilter] = useState<HistoryFilter>("all");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/students/${id}`);
        if (!res.ok) {
          setError((await res.json().catch(() => ({}))).error ?? "Failed to load student.");
          return;
        }
        setData(await res.json());
        setError(null);
      } catch {
        setError("Failed to load student. Check your connection.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, reloadKey]);

  const { busyId, approve, runMenu } = useStudentActions({
    onUpdated: useCallback(
      (_: string, patch: Partial<StudentLike>) =>
        setData((prev) => (prev ? { ...prev, student: { ...prev.student, ...patch } } : prev)),
      []
    ),
    onRemoved: useCallback(() => router.push("/admin/students"), [router]),
  });

  const history = useMemo(
    () =>
      [...(data?.history ?? [])].sort(
        (a, b) => Date.parse(b.scheduled_at ?? "0") - Date.parse(a.scheduled_at ?? "0")
      ),
    [data]
  );
  const visible = history.filter((r) => inFilter(r, filter));
  const lastTest = history.reduce<string | null>(
    (m, r) => (r.submitted_at && (!m || r.submitted_at > m) ? r.submitted_at : m),
    null
  );

  // Score meter: blue fill on a lighter blue track; red on light red when failed.
  const scoreMeter = (r: HistoryRow, width?: number) =>
    r.percent == null ? (
      <Text type="secondary">—</Text>
    ) : (
      <Flex align="center" gap={8} style={{ minWidth: width ?? 150 }}>
        <Progress
          percent={Math.max(0, r.percent)}
          showInfo={false}
          size="small"
          strokeColor={r.passed === false ? token.colorError : token.colorPrimary}
          trailColor={r.passed === false ? token.colorErrorBg : token.colorPrimaryBg}
          style={{ flex: 1, margin: 0 }}
        />
        <Text style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {r.score}/{r.max_score}
        </Text>
      </Flex>
    );

  const outcomeTag = (o: Outcome) => (
    <Tag color={OUTCOME[o].color} icon={OUTCOME[o].icon} style={{ marginInlineEnd: 0 }}>
      {OUTCOME[o].label}
    </Tag>
  );
  const resultTag = (r: HistoryRow) =>
    r.passed == null ? null : (
      <Tag
        color={r.passed ? "green" : "red"}
        icon={r.passed ? <CheckCircleFilled /> : <CloseCircleFilled />}
        style={{ marginInlineEnd: 0 }}
      >
        {r.passed ? "Pass" : "Fail"}
      </Tag>
    );

  const columns: ColumnsType<HistoryRow> = [
    {
      title: "Test",
      key: "title",
      render: (_, r) => (
        <div>
          <Text strong>{r.title}</Text>
          {r.batch_name && (
            <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
              {r.batch_name}
            </Text>
          )}
        </div>
      ),
    },
    {
      title: "Scheduled",
      key: "scheduled_at",
      render: (_, r) => fmtDate(r.scheduled_at),
    },
    { title: "Status", key: "outcome", render: (_, r) => outcomeTag(r.outcome) },
    {
      title: "Submitted",
      key: "submitted_at",
      render: (_, r) => (r.submitted_at ? fmtDate(r.submitted_at) : <Text type="secondary">—</Text>),
    },
    { title: "Score", key: "score", render: (_, r) => scoreMeter(r) },
    { title: "Result", key: "passed", render: (_, r) => resultTag(r) ?? <Text type="secondary">—</Text> },
  ];

  // ---------- states ----------
  if (loading)
    return (
      <PageContainer>
        <Card style={{ marginBottom: 16 }}>
          <Skeleton active avatar={{ size: 72 }} paragraph={{ rows: 2 }} />
        </Card>
        <Row gutter={[16, 16]}>
          {[0, 1, 2, 3].map((i) => (
            <Col key={i} xs={12} lg={6}>
              <Card>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            </Col>
          ))}
        </Row>
      </PageContainer>
    );

  if (error || !data)
    return (
      <PageContainer>
        <Card>
          <Result
            status="warning"
            title="Couldn't open this student"
            subTitle={error ?? "They may have been removed."}
            extra={
              <Flex gap={8} justify="center" wrap>
                <Button
                  type="primary"
                  icon={<ReloadOutlined />}
                  onClick={() => {
                    setLoading(true);
                    setError(null);
                    setReloadKey((k) => k + 1);
                  }}
                >
                  Try again
                </Button>
                <Button onClick={() => router.push("/admin/students")}>Back to students</Button>
              </Flex>
            }
          />
        </Card>
      </PageContainer>
    );

  const { student, batches, summary } = data;
  const pending = student.status === "pending";
  const completion = summary.assigned ? Math.round((summary.submitted / summary.assigned) * 100) : 0;
  const count = (f: HistoryFilter) => history.filter((r) => inFilter(r, f)).length;

  const actions = (
    <Flex gap={8} wrap style={isDesktop ? undefined : { width: "100%" }}>
      {pending && (
        <Button
          type="primary"
          icon={<CheckOutlined />}
          loading={busyId === student.id}
          onClick={() => approve(student)}
          block={!isDesktop}
          size={isDesktop ? "middle" : "large"}
        >
          Approve
        </Button>
      )}
      <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)} style={isDesktop ? undefined : { flex: 1 }}>
        Edit details
      </Button>
      <Dropdown
        trigger={["click"]}
        menu={{
          items: studentMenuItems(student, { includeEdit: false }),
          onClick: ({ key }) =>
            runMenu(key, student, { edit: () => setEditOpen(true), password: () => setPasswordOpen(true) }),
        }}
      >
        <Button icon={<MoreOutlined />} loading={busyId === student.id} style={isDesktop ? undefined : { flex: 1 }}>
          More
        </Button>
      </Dropdown>
    </Flex>
  );

  const kpi = (label: string, value: React.ReactNode, extra?: React.ReactNode) => (
    <Card styles={{ body: { padding: 16 } }} style={{ height: "100%" }}>
      <Text type="secondary" style={{ fontSize: 13 }}>
        {label}
      </Text>
      <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, letterSpacing: "-0.02em" }}>{value}</div>
      {extra}
    </Card>
  );

  return (
    <PageContainer>
      <Breadcrumb
        style={{ marginBottom: 12 }}
        items={[
          { title: <Link href="/admin/students">Students</Link> },
          { title: student.full_name ?? "Student" },
        ]}
      />

      {/* Profile header */}
      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: "clamp(16px, 3vw, 24px)" } }}>
        <Flex gap={16} align={isDesktop ? "center" : "flex-start"} wrap justify="space-between">
          <Flex gap={16} align="center" style={{ minWidth: 0, flex: "1 1 320px" }}>
            <StudentAvatar student={student} size={isDesktop ? 76 : 60} />
            <div style={{ minWidth: 0 }}>
              <Title level={3} style={{ margin: 0 }} ellipsis>
                {student.full_name ?? "Student"}
              </Title>
              <Flex gap={6} wrap style={{ margin: "6px 0" }}>
                <StudentStatusTags student={student} />
              </Flex>
              <Text type="secondary" style={{ fontSize: 13 }}>
                {pending ? "Requested" : "Joined"} {fromNow(student.created_at, now)} · last test{" "}
                {fromNow(lastTest, now).toLowerCase()}
              </Text>
            </div>
          </Flex>
          {actions}
        </Flex>
        <div style={{ marginTop: 14 }}>
          <ContactButtons phone={student.phone} email={student.email} size="middle" />
        </div>
      </Card>

      {pending && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="Registration request awaiting your review"
          description="The student verified their email. Check (and edit, if needed) their details and batches, then approve — they can't sign in until you do."
        />
      )}

      {/* KPI row — numbers in text colour; state via meters + labels. */}
      {!pending && (
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          <Col xs={12} lg={6}>
            {kpi("Tests assigned", summary.assigned)}
          </Col>
          <Col xs={12} lg={6}>
            {kpi(
              "Submitted",
              <>
                {summary.submitted}
                <Text type="secondary" style={{ fontSize: 15, fontWeight: 500 }}>
                  {" "}
                  / {summary.assigned}
                </Text>
              </>,
              <>
                <Progress
                  percent={completion}
                  showInfo={false}
                  size="small"
                  strokeColor={token.colorPrimary}
                  trailColor={token.colorPrimaryBg}
                  style={{ margin: "4px 0 0" }}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {summary.on_time} on time · {summary.late} late
                </Text>
              </>
            )}
          </Col>
          <Col xs={12} lg={6}>
            {kpi(
              "Missed",
              summary.missed,
              <Text type="secondary" style={{ fontSize: 12 }}>
                {summary.missed > 0 ? (
                  <>
                    <CloseCircleFilled style={{ color: token.colorError }} /> needs a follow-up
                  </>
                ) : (
                  <>
                    <CheckCircleFilled style={{ color: token.colorSuccess }} /> none missed
                  </>
                )}
              </Text>
            )}
          </Col>
          <Col xs={12} lg={6}>
            {kpi(
              "Average score",
              summary.average_percent != null ? `${summary.average_percent}%` : "—",
              summary.average_percent != null ? (
                <Progress
                  percent={Math.max(0, summary.average_percent)}
                  showInfo={false}
                  size="small"
                  strokeColor={token.colorPrimary}
                  trailColor={token.colorPrimaryBg}
                  style={{ margin: "4px 0 0" }}
                />
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  No submissions yet
                </Text>
              )
            )}
          </Col>
        </Row>
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <Card title="Details" style={{ height: "100%" }} styles={{ body: { padding: "8px 16px" } }}>
            {[
              { label: "Email", value: student.email, copy: true },
              { label: "Phone", value: student.phone, copy: true },
              { label: pending ? "Requested" : "Joined", value: fmtDate(student.created_at) },
              { label: "Email verified", value: student.email_verified_at ? fmtDate(student.email_verified_at) : null },
              { label: "Approved", value: student.approved_at ? fmtDate(student.approved_at) : null },
            ]
              .filter((r) => r.value || r.label === "Email" || r.label === "Phone")
              .map((r, i, arr) => (
                <Flex
                  key={r.label}
                  justify="space-between"
                  gap={12}
                  style={{
                    padding: "10px 0",
                    borderBottom: i === arr.length - 1 ? "none" : `1px solid ${token.colorSplit}`,
                  }}
                >
                  <Text type="secondary">{r.label}</Text>
                  <Text
                    copyable={r.copy && r.value ? { text: r.value } : false}
                    style={{ textAlign: "right", overflowWrap: "anywhere" }}
                  >
                    {r.value ?? "—"}
                  </Text>
                </Flex>
              ))}
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card
            title={`Batches (${batches.length})`}
            style={{ height: "100%" }}
            styles={{ body: { padding: batches.length ? 8 : 24 } }}
            extra={
              <Button type="link" onClick={() => setEditOpen(true)} style={{ paddingInline: 0 }}>
                Change
              </Button>
            }
          >
            {batches.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Not enrolled in any batch." />
            ) : (
              batches.map((b) => {
                const timing = formatBatchTiming(b.start_time, b.end_time);
                return (
                  <Link key={b.id} href={`/admin/batches/${b.id}`} className="adm-link-row">
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <Text strong ellipsis style={{ display: "block" }}>
                        {b.name ?? "Batch"}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12.5 }}>
                        {timing ?? "No timing set"}
                      </Text>
                    </span>
                    <RightOutlined style={{ color: token.colorTextTertiary, fontSize: 12 }} />
                  </Link>
                );
              })
            )}
          </Card>
        </Col>
      </Row>

      {/* Test history */}
      {!pending && (
        <Card title="Test history" style={{ marginTop: 16 }} styles={{ body: { padding: isDesktop ? 0 : 12 } }}>
          <div className="stu-filter" style={{ padding: isDesktop ? "16px 16px 0" : 0, marginBottom: 12 }}>
            <Segmented<HistoryFilter>
              value={filter}
              onChange={setFilter}
              options={(
                [
                  ["all", "All"],
                  ["submitted", "Submitted"],
                  ["late", "Late"],
                  ["missed", "Missed"],
                  ["open", "Not done"],
                ] as [HistoryFilter, string][]
              ).map(([value, label]) => ({ value, label: `${label} (${count(value)})` }))}
            />
          </div>
          {visible.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                history.length === 0 ? "No tests assigned to this student's batches yet." : "Nothing in this filter."
              }
              style={{ padding: "16px 0 24px" }}
            />
          ) : isDesktop ? (
            <Table<HistoryRow>
              rowKey="test_id"
              columns={columns}
              dataSource={visible}
              scroll={{ x: "max-content" }}
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              onRow={(r) => ({
                onClick: () => router.push(`/admin/quizzes/${r.test_id}`),
                style: { cursor: "pointer" },
              })}
            />
          ) : (
            <Flex vertical gap={10}>
              {visible.map((r) => (
                <Card
                  key={r.test_id}
                  size="small"
                  hoverable
                  className="tap"
                  onClick={() => router.push(`/admin/quizzes/${r.test_id}`)}
                >
                  <Flex justify="space-between" gap={8} align="flex-start">
                    <div style={{ minWidth: 0 }}>
                      <Text strong ellipsis style={{ display: "block" }}>
                        {r.title}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {r.batch_name ? `${r.batch_name} · ` : ""}
                        {fmtDate(r.scheduled_at)}
                      </Text>
                    </div>
                    <Flex gap={4} wrap justify="flex-end">
                      {outcomeTag(r.outcome)}
                      {resultTag(r)}
                    </Flex>
                  </Flex>
                  {r.percent != null && <div style={{ marginTop: 8 }}>{scoreMeter(r, 0)}</div>}
                </Card>
              ))}
            </Flex>
          )}
        </Card>
      )}

      <StudentEditModal
        key={editOpen ? "open" : "closed"}
        student={{
          id: student.id,
          full_name: student.full_name,
          email: student.email,
          phone: student.phone,
          avatar: student.avatar,
          status: student.status,
          batches: batches.map((b) => ({ id: b.id, name: b.name })),
        }}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={(u) =>
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  student: {
                    ...prev.student,
                    full_name: u.full_name,
                    email: u.email,
                    phone: u.phone,
                    avatar: u.avatar,
                    status: u.status,
                  },
                  batches: u.batches.map((b) => ({
                    id: b.id,
                    name: b.name,
                    start_time: prev.batches.find((x) => x.id === b.id)?.start_time ?? null,
                    end_time: prev.batches.find((x) => x.id === b.id)?.end_time ?? null,
                  })),
                }
              : prev
          )
        }
      />
      <SetPasswordModal
        student={{ id: student.id, full_name: student.full_name }}
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
      />
    </PageContainer>
  );
}
