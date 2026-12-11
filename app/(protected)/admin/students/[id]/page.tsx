"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Flex,
  Grid,
  Popconfirm,
  Row,
  Space,
  Spin,
  Statistic,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  StopOutlined,
  UserOutlined,
} from "@ant-design/icons";
import {
  SetPasswordModal,
  StudentEditModal,
  patchStudent,
} from "@/components/admin/StudentEditModal";
import { PageContainer } from "@/components/layout/PageContainer";
import { ResponsiveTable } from "@/components/layout/ResponsiveTable";
import { formatBatchTiming } from "@/utils/batch";

const { Title, Text } = Typography;

type Outcome =
  | "on_time"
  | "late"
  | "in_progress"
  | "expired"
  | "missed"
  | "pending";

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

const OUTCOME_TAG: Record<Outcome, { color: string; label: string }> = {
  on_time: { color: "green", label: "On time" },
  late: { color: "volcano", label: "Late" },
  in_progress: { color: "gold", label: "In progress" },
  expired: { color: "orange", label: "Not submitted" },
  missed: { color: "red", label: "Missed" },
  pending: { color: "default", label: "Not started" },
};

function fmt(dt: string | null) {
  return dt ? new Date(dt).toLocaleString() : "—";
}

export default function StudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { message } = App.useApp();
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isDesktop = Grid.useBreakpoint().md ?? true;
  const [editOpen, setEditOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  const approve = async () => {
    setBusy(true);
    try {
      await patchStudent(id, { status: "approved" });
      setData((prev) =>
        prev ? { ...prev, student: { ...prev.student, status: "approved" } } : prev
      );
      message.success("Request approved — the student can sign in now.");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Approve failed");
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (active: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/students/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
      });
      if (!res.ok)
        throw new Error((await res.json().catch(() => ({}))).error ?? "Update failed");
      setData((prev) =>
        prev ? { ...prev, student: { ...prev.student, active } } : prev
      );
      message.success(active ? "Student activated." : "Student deactivated.");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/students/${id}`, { method: "DELETE" });
      if (!res.ok)
        throw new Error((await res.json().catch(() => ({}))).error ?? "Delete failed");
      message.success("Student deleted.");
      router.push("/admin/students");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Delete failed");
      setBusy(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/students/${id}`);
        if (!res.ok) {
          setError(
            (await res.json().catch(() => ({}))).error ?? "Failed to load student."
          );
          return;
        }
        setData(await res.json());
      } catch {
        setError("Failed to load student.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const columns: ColumnsType<HistoryRow> = [
    {
      title: "Test",
      dataIndex: "title",
      key: "title",
      render: (t: string, r) => (
        <div>
          <Text strong>{t}</Text>
          {r.batch_name && (
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {r.batch_name}
              </Text>
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Scheduled",
      dataIndex: "scheduled_at",
      key: "scheduled_at",
      render: fmt,
      sorter: (a, b) =>
        (a.scheduled_at ? Date.parse(a.scheduled_at) : 0) -
        (b.scheduled_at ? Date.parse(b.scheduled_at) : 0),
    },
    {
      title: "Status",
      dataIndex: "outcome",
      key: "outcome",
      filters: (Object.keys(OUTCOME_TAG) as Outcome[]).map((o) => ({
        text: OUTCOME_TAG[o].label,
        value: o,
      })),
      onFilter: (v, r) => r.outcome === v,
      render: (o: Outcome) => {
        const t = OUTCOME_TAG[o];
        return <Tag color={t.color}>{t.label}</Tag>;
      },
    },
    {
      title: "Submitted",
      dataIndex: "submitted_at",
      key: "submitted_at",
      render: fmt,
    },
    {
      title: "Score",
      key: "score",
      align: "right",
      render: (_, r) =>
        r.score == null || r.max_score == null ? (
          <Text type="secondary">—</Text>
        ) : (
          <span>
            {r.score} / {r.max_score}
            {r.percent != null && (
              <Text type="secondary" style={{ marginLeft: 6, fontSize: 12 }}>
                ({r.percent}%)
              </Text>
            )}
          </span>
        ),
      sorter: (a, b) => (a.score ?? -1) - (b.score ?? -1),
    },
    {
      title: "Result",
      key: "passed",
      render: (_, r) =>
        r.passed == null ? (
          <Text type="secondary">—</Text>
        ) : (
          <Tag color={r.passed ? "green" : "red"}>{r.passed ? "Pass" : "Fail"}</Tag>
        ),
    },
  ];

  if (loading)
    return (
      <Flex justify="center" style={{ padding: 64 }}>
        <Spin size="large" />
      </Flex>
    );

  if (error || !data)
    return (
      <PageContainer>
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => router.push("/admin/students")}
          style={{ marginBottom: 16 }}
        >
          Back to students
        </Button>
        <Card>
          <Empty description={error ?? "Student not available."} />
        </Card>
      </PageContainer>
    );

  const { student, batches, history, summary } = data;
  const pending = student.status === "pending";

  return (
    <PageContainer>
      <Button
        type="text"
        icon={<ArrowLeftOutlined />}
        onClick={() => router.push("/admin/students")}
        style={{ marginBottom: 8, paddingLeft: 0 }}
      >
        Students
      </Button>

      <Flex
        align="center"
        justify="space-between"
        gap={12}
        wrap
        style={{ margin: "0 0 16px" }}
      >
        <Space align="center" size={12} wrap>
          <Avatar size={56} src={student.avatar ?? undefined} icon={<UserOutlined />} />
          <Title level={3} style={{ margin: 0 }}>
            {student.full_name ?? "Student"}
          </Title>
          {/* Two independent states (D39): approval of the registration, and active/inactive. */}
          <Tag color={pending ? "gold" : "blue"}>{pending ? "Pending approval" : "Approved"}</Tag>
          <Tag color={student.active ? "green" : "red"}>
            {student.active ? "Active" : "Inactive"}
          </Tag>
        </Space>
        <div
          style={
            isDesktop
              ? { display: "flex", flexWrap: "wrap", gap: 8 }
              : { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, width: "100%" }
          }
        >
          {pending && (
            <Button
              type="primary"
              icon={<CheckOutlined />}
              loading={busy}
              onClick={approve}
              block={!isDesktop}
              size={isDesktop ? "middle" : "large"}
              style={isDesktop ? undefined : { gridColumn: "1 / -1" }}
            >
              Approve
            </Button>
          )}
          <Button icon={<EditOutlined />} block={!isDesktop} onClick={() => setEditOpen(true)}>
            Edit details
          </Button>
          <Button icon={<KeyOutlined />} block={!isDesktop} onClick={() => setPasswordOpen(true)}>
            Set password
          </Button>
          {student.active ? (
            <Button
              icon={<StopOutlined />}
              block={!isDesktop}
              loading={busy}
              onClick={() => setActive(false)}
            >
              Deactivate
            </Button>
          ) : (
            <Button
              icon={<CheckCircleOutlined />}
              block={!isDesktop}
              loading={busy}
              onClick={() => setActive(true)}
            >
              Activate
            </Button>
          )}
          <Popconfirm
            title={pending ? "Reject this request?" : "Delete this student?"}
            description={
              pending
                ? "The registration request is removed."
                : "This permanently removes the account and all its history."
            }
            okText={pending ? "Reject" : "Delete"}
            okButtonProps={{ danger: true }}
            cancelText="Cancel"
            onConfirm={remove}
          >
            <Button danger icon={<DeleteOutlined />} loading={busy} block={!isDesktop}>
              {pending ? "Reject" : "Delete"}
            </Button>
          </Popconfirm>
        </div>
      </Flex>

      {pending && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="Registration request awaiting your review"
          description="The student verified their email. Check (and edit, if needed) their details and batches, then approve — they can't sign in until you do."
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} md={14}>
          <Card size="small" title="Profile">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="Email">
                {student.email ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Phone">
                {student.phone ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label={pending ? "Requested" : "Joined"}>
                {fmt(student.created_at)}
              </Descriptions.Item>
              {student.email_verified_at && (
                <Descriptions.Item label="Email verified">
                  {fmt(student.email_verified_at)}
                </Descriptions.Item>
              )}
              {student.approved_at && (
                <Descriptions.Item label="Approved">{fmt(student.approved_at)}</Descriptions.Item>
              )}
              <Descriptions.Item label="Batches">
                {batches.length === 0 ? (
                  <Text type="secondary">Not enrolled in any batch.</Text>
                ) : (
                  <Space size={[4, 4]} wrap>
                    {batches.map((b) => (
                      <Tag key={b.id}>
                        {b.name ?? "—"}
                        {formatBatchTiming(b.start_time, b.end_time)
                          ? ` · ${formatBatchTiming(b.start_time, b.end_time)}`
                          : ""}
                      </Tag>
                    ))}
                  </Space>
                )}
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
        <Col xs={24} md={10}>
          <Row gutter={[16, 16]}>
            <Col xs={12}>
              <Card size="small">
                <Statistic title="Assigned" value={summary.assigned} />
              </Card>
            </Col>
            <Col xs={12}>
              <Card size="small">
                <Statistic
                  title="Submitted"
                  value={summary.submitted}
                  valueStyle={{ color: "#3f8600" }}
                />
              </Card>
            </Col>
            <Col xs={12}>
              <Card size="small">
                <Statistic
                  title="Late"
                  value={summary.late}
                  valueStyle={{ color: "#d4380d" }}
                />
              </Card>
            </Col>
            <Col xs={12}>
              <Card size="small">
                <Statistic
                  title="Missed"
                  value={summary.missed}
                  valueStyle={{ color: "#cf1322" }}
                />
              </Card>
            </Col>
            <Col xs={24}>
              <Card size="small">
                <Statistic
                  title="Average"
                  value={summary.average_percent ?? "—"}
                  suffix={summary.average_percent != null ? "%" : undefined}
                />
              </Card>
            </Col>
          </Row>
        </Col>
      </Row>

      <Card title="Test history" style={{ marginTop: 24 }}>
        <ResponsiveTable
          rowKey="test_id"
          columns={columns}
          dataSource={history}
          scroll={{ x: "max-content" }}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{
            emptyText: <Empty description="No tests assigned to this student's batches yet." />,
          }}
        />
      </Card>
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
