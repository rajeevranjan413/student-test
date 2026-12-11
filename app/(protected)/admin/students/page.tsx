"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  App,
  Avatar,
  Badge,
  Button,
  Card,
  Dropdown,
  Empty,
  Flex,
  Grid,
  Input,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import type { MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircleOutlined,
  CheckOutlined,
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  MoreOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  StopOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { ResponsiveTable } from "@/components/layout/ResponsiveTable";
import { BatchPicker } from "@/components/admin/BatchPicker";
import { DrillHeader } from "@/components/admin/DrillHeader";
import { useDrillStack } from "@/components/admin/useDrillStack";
import {
  SetPasswordModal,
  StudentEditModal,
  patchStudent,
  type EditableStudent,
} from "@/components/admin/StudentEditModal";

const { Title, Text } = Typography;

const ACCENT_FROM = "#a78bfa";
const ACCENT_TO = "#7c3aed";

type Batch = {
  id: string;
  name: string | null;
  start_time?: string | null;
  end_time?: string | null;
};

type StudentRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  batches: Batch[];
  tests_taken: number;
  last_activity: string | null;
  created_at: string | null;
  active: boolean;
  status: "pending" | "approved";
  avatar: string | null;
};

type Tab = "requests" | "all" | "batches";
type View = { mode: "grid" } | { mode: "batch"; batchId: string; batchName: string };

function fmt(dt: string | null) {
  return dt ? new Date(dt).toLocaleString() : "—";
}

export default function StudentsPage() {
  const router = useRouter();
  const { message, modal } = App.useApp();

  const [rows, setRows] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [batchFilter, setBatchFilter] = useState<string | undefined>();
  const [busyId, setBusyId] = useState<string | null>(null);
  const isDesktop = Grid.useBreakpoint().md ?? true;
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [passwordFor, setPasswordFor] = useState<StudentRow | null>(null);

  // Pending registration requests vs real (approved) students (D39).
  const requests = useMemo(() => rows.filter((r) => r.status === "pending"), [rows]);
  const students = useMemo(() => rows.filter((r) => r.status !== "pending"), [rows]);

  // Batch-wise drill (grid → a batch's students), mirroring the D29 drill pattern.
  const { current, push, back, jumpTo } = useDrillStack<View>({ mode: "grid" });

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/students");
        if (!res.ok) {
          setError(
            (await res.json().catch(() => ({}))).error ?? "Failed to load students."
          );
          return;
        }
        const data: StudentRow[] = await res.json();
        setRows(data);
        // Land on the Requests tab when there's something to review.
        if (data.some((r) => r.status === "pending")) setTab("requests");
      } catch {
        setError("Failed to load students.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const batchOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of students)
      for (const b of r.batches) if (b.id) seen.set(b.id, b.name ?? "—");
    return [...seen.entries()].map(([id, name]) => ({ value: id, label: name }));
  }, [students]);

  // One card per batch a student is enrolled in, with its live student count.
  const batchCards = useMemo(() => {
    const map = new Map<string, { batch: Batch; count: number }>();
    for (const r of students)
      for (const b of r.batches) {
        if (!b.id) continue;
        const entry = map.get(b.id) ?? { batch: b, count: 0 };
        entry.count += 1;
        map.set(b.id, entry);
      }
    return [...map.values()]
      .map(({ batch, count }) => ({
        id: batch.id,
        name: batch.name ?? "Batch",
        start_time: batch.start_time ?? null,
        end_time: batch.end_time ?? null,
        count,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students]);

  // Rows for whichever list is showing: the All-students filter, or a batch drill.
  const listRows = useMemo(() => {
    if (tab === "batches") {
      if (current.mode !== "batch") return [];
      return students.filter((r) => r.batches.some((b) => b.id === current.batchId));
    }
    const q = search.trim().toLowerCase();
    return students.filter((r) => {
      if (batchFilter && !r.batches.some((b) => b.id === batchFilter)) return false;
      if (!q) return true;
      return (
        (r.full_name ?? "").toLowerCase().includes(q) ||
        (r.email ?? "").toLowerCase().includes(q) ||
        (r.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [students, tab, current, search, batchFilter]);

  const approve = useCallback(
    async (student: StudentRow) => {
      setBusyId(student.id);
      try {
        await patchStudent(student.id, { status: "approved" });
        setRows((prev) =>
          prev.map((r) => (r.id === student.id ? { ...r, status: "approved" } : r))
        );
        message.success(`${student.full_name ?? "Student"} approved — they can sign in now.`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "Approve failed");
      } finally {
        setBusyId(null);
      }
    },
    [message]
  );

  const onEdited = useCallback((u: EditableStudent) => {
    setRows((prev) => prev.map((r) => (r.id === u.id ? { ...r, ...u } : r)));
  }, []);

  const setActive = useCallback(
    async (student: StudentRow, active: boolean) => {
      setBusyId(student.id);
      try {
        const res = await fetch(`/api/students/${student.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active }),
        });
        if (!res.ok)
          throw new Error(
            (await res.json().catch(() => ({}))).error ?? "Update failed"
          );
        setRows((prev) =>
          prev.map((r) => (r.id === student.id ? { ...r, active } : r))
        );
        message.success(
          active
            ? `${student.full_name ?? "Student"} activated.`
            : `${student.full_name ?? "Student"} deactivated.`
        );
      } catch (err) {
        message.error(err instanceof Error ? err.message : "Update failed");
      } finally {
        setBusyId(null);
      }
    },
    [message]
  );

  const remove = useCallback(
    async (student: StudentRow) => {
      setBusyId(student.id);
      try {
        const res = await fetch(`/api/students/${student.id}`, { method: "DELETE" });
        if (!res.ok)
          throw new Error(
            (await res.json().catch(() => ({}))).error ?? "Delete failed"
          );
        setRows((prev) => prev.filter((r) => r.id !== student.id));
        message.success(`${student.full_name ?? "Student"} deleted.`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "Delete failed");
      } finally {
        setBusyId(null);
      }
    },
    [message]
  );

  const confirmRemove = useCallback(
    (student: StudentRow) => {
      const pending = student.status === "pending";
      modal.confirm({
        title: pending
          ? `Reject ${student.full_name ?? "this"} request?`
          : `Delete ${student.full_name ?? "this student"}?`,
        icon: <DeleteOutlined style={{ color: "#ff4d4f" }} />,
        content: pending
          ? "The registration request is removed. They can register again with the same email."
          : "This permanently removes the account and all its enrollments and history. This cannot be undone.",
        okText: pending ? "Reject" : "Delete",
        okButtonProps: { danger: true },
        cancelText: "Cancel",
        onOk: () => remove(student),
      });
    },
    [modal, remove]
  );

  const columns: ColumnsType<StudentRow> = [
    {
      title: "Name",
      dataIndex: "full_name",
      key: "full_name",
      render: (n: string | null, r) => (
        <Space>
          <Avatar src={r.avatar ?? undefined} icon={<UserOutlined />} />
          <Text strong>{n ?? "Student"}</Text>
        </Space>
      ),
      sorter: (a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""),
    },
    {
      title: "Contact",
      key: "contact",
      render: (_, r) => (
        <div>
          <div>{r.email ?? "—"}</div>
          {r.phone && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {r.phone}
            </Text>
          )}
        </div>
      ),
    },
    {
      title: "Batches",
      key: "batches",
      render: (_, r) =>
        r.batches.length === 0 ? (
          <Text type="secondary">—</Text>
        ) : (
          <Space size={[4, 4]} wrap>
            {r.batches.map((b) => (
              <Tag key={b.id}>{b.name ?? "—"}</Tag>
            ))}
          </Space>
        ),
    },
    {
      title: "Status",
      dataIndex: "active",
      key: "active",
      render: (active: boolean) =>
        active ? (
          <Tag color="green">Active</Tag>
        ) : (
          <Tag color="red">Inactive</Tag>
        ),
      sorter: (a, b) => Number(a.active) - Number(b.active),
    },
    {
      title: "Tests taken",
      dataIndex: "tests_taken",
      key: "tests_taken",
      align: "right",
      sorter: (a, b) => a.tests_taken - b.tests_taken,
    },
    {
      title: "Last activity",
      dataIndex: "last_activity",
      key: "last_activity",
      render: fmt,
      sorter: (a, b) =>
        (a.last_activity ? Date.parse(a.last_activity) : 0) -
        (b.last_activity ? Date.parse(b.last_activity) : 0),
    },
    {
      title: "Actions",
      key: "actions",
      align: "right",
      render: (_, r) => {
        const items: MenuProps["items"] = [
          { key: "edit", icon: <EditOutlined />, label: "Edit details" },
          { key: "password", icon: <KeyOutlined />, label: "Set password" },
          { type: "divider" },
          r.active
            ? { key: "deactivate", icon: <StopOutlined />, label: "Deactivate" }
            : { key: "activate", icon: <CheckCircleOutlined />, label: "Activate" },
          { type: "divider" },
          { key: "delete", icon: <DeleteOutlined />, danger: true, label: "Delete" },
        ];
        return (
          // Stop row-click navigation when interacting with the actions menu.
          <span onClick={(e) => e.stopPropagation()}>
            <Dropdown
              trigger={["click"]}
              menu={{
                items,
                onClick: ({ key, domEvent }) => {
                  domEvent.stopPropagation();
                  if (key === "edit") setEditing(r);
                  else if (key === "password") setPasswordFor(r);
                  else if (key === "activate") setActive(r, true);
                  else if (key === "deactivate") setActive(r, false);
                  else if (key === "delete") confirmRemove(r);
                },
              }}
            >
              <Button
                type="text"
                icon={<MoreOutlined />}
                loading={busyId === r.id}
                aria-label="Student actions"
              />
            </Dropdown>
          </span>
        );
      },
    },
  ];

  const requestColumns: ColumnsType<StudentRow> = [
    {
      title: "Student",
      key: "student",
      render: (_, r) => (
        <Space>
          <Avatar size={44} src={r.avatar ?? undefined} icon={<UserOutlined />} />
          <div>
            <Text strong>{r.full_name ?? "Student"}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {r.email}{" "}
                <SafetyCertificateOutlined style={{ color: "#52c41a" }} title="Email verified" />
              </Text>
            </div>
          </div>
        </Space>
      ),
    },
    { title: "Phone", dataIndex: "phone", key: "phone", render: (v: string | null) => v ?? "—" },
    {
      title: "Requested batches",
      key: "batches",
      render: (_, r) =>
        r.batches.length === 0 ? (
          <Text type="secondary">—</Text>
        ) : (
          <Space size={[4, 4]} wrap>
            {r.batches.map((b) => (
              <Tag key={b.id} color="purple">
                {b.name ?? "—"}
              </Tag>
            ))}
          </Space>
        ),
    },
    {
      title: "Requested",
      dataIndex: "created_at",
      key: "created_at",
      render: fmt,
      defaultSortOrder: "descend",
      sorter: (a, b) =>
        (a.created_at ? Date.parse(a.created_at) : 0) - (b.created_at ? Date.parse(b.created_at) : 0),
    },
    {
      title: "Actions",
      key: "actions",
      align: "right",
      render: (_, r) => (
        <Space onClick={(e) => e.stopPropagation()} wrap>
          <Button
            type="primary"
            icon={<CheckOutlined />}
            loading={busyId === r.id}
            onClick={() => approve(r)}
          >
            Approve
          </Button>
          <Button icon={<EditOutlined />} onClick={() => setEditing(r)}>
            Edit
          </Button>
          <Button danger icon={<CloseOutlined />} onClick={() => confirmRemove(r)}>
            Reject
          </Button>
        </Space>
      ),
    },
  ];

  // Phones: one card per request with thumb-sized, full-width actions.
  const requestCards = loading ? (
    <Flex justify="center" style={{ padding: 32 }}>
      <Spin />
    </Flex>
  ) : requests.length === 0 ? (
    <Card>
      <Empty description="No pending registration requests." />
    </Card>
  ) : (
    <Flex vertical gap={12}>
      {requests.map((r) => (
        <Card key={r.id} styles={{ body: { padding: 16 } }}>
          <Flex gap={12} align="center" onClick={() => router.push(`/admin/students/${r.id}`)}>
            <Avatar size={56} src={r.avatar ?? undefined} icon={<UserOutlined />} style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <Text strong style={{ fontSize: 16 }}>
                {r.full_name ?? "Student"}
              </Text>
              <div>
                <Text type="secondary" ellipsis style={{ fontSize: 13, maxWidth: "100%" }}>
                  {r.email} <SafetyCertificateOutlined style={{ color: "#52c41a" }} />
                </Text>
              </div>
              {r.phone && (
                <a href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()} style={{ fontSize: 13 }}>
                  {r.phone}
                </a>
              )}
            </div>
          </Flex>
          {r.batches.length > 0 && (
            <Space size={[4, 4]} wrap style={{ marginTop: 12 }}>
              {r.batches.map((b) => (
                <Tag key={b.id} color="purple">
                  {b.name ?? "—"}
                </Tag>
              ))}
            </Space>
          )}
          <div style={{ marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Requested {fmt(r.created_at)}
            </Text>
          </div>
          <Button
            type="primary"
            block
            size="large"
            icon={<CheckOutlined />}
            loading={busyId === r.id}
            onClick={() => approve(r)}
            style={{ marginTop: 12 }}
          >
            Approve
          </Button>
          <Flex gap={8} style={{ marginTop: 8 }}>
            <Button block icon={<EditOutlined />} onClick={() => setEditing(r)}>
              Edit
            </Button>
            <Button block danger icon={<CloseOutlined />} onClick={() => confirmRemove(r)}>
              Reject
            </Button>
          </Flex>
        </Card>
      ))}
    </Flex>
  );

  const requestsTable = isDesktop ? (
    <Card>
      <ResponsiveTable
        rowKey="id"
        loading={loading}
        columns={requestColumns}
        dataSource={requests}
        scroll={{ x: "max-content" }}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        locale={{ emptyText: <Empty description="No pending registration requests." /> }}
      />
    </Card>
  ) : (
    requestCards
  );

  const table = (
    <Card>
      <ResponsiveTable
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={listRows}
        scroll={{ x: "max-content" }}
        onRow={(r) => ({
          onClick: () => router.push(`/admin/students/${r.id}`),
          style: { cursor: "pointer" },
        })}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        locale={{ emptyText: <Empty description="No students found." /> }}
      />
    </Card>
  );

  return (
    <PageContainer>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 48,
            height: 48,
            flexShrink: 0,
            borderRadius: 14,
            fontSize: 22,
            color: "#fff",
            background: `linear-gradient(135deg, ${ACCENT_FROM} 0%, ${ACCENT_TO} 100%)`,
            boxShadow: `0 10px 22px -10px ${ACCENT_TO}99`,
          }}
        >
          <TeamOutlined />
        </span>
        <div>
          <Title level={3} style={{ margin: 0 }}>
            Students
          </Title>
          <Text type="secondary">Everyone enrolled across your batches.</Text>
        </div>
      </div>

      <div style={{ margin: "20px 0", overflowX: "auto" }}>
        <Segmented
          value={tab}
          onChange={(v) => {
            const next = v as Tab;
            setTab(next);
            // Land on the batch grid each time the Batch-wise tab is entered.
            if (next === "batches") jumpTo(0);
          }}
          options={[
            {
              label: (
                <Space size={6}>
                  Requests
                  <Badge count={requests.length} size="small" color="#faad14" />
                </Space>
              ),
              value: "requests",
            },
            { label: "All students", value: "all" },
            { label: "Batch-wise", value: "batches" },
          ]}
        />
      </div>

      {error ? (
        <Card>
          <Text type="danger">{error}</Text>
        </Card>
      ) : tab === "requests" ? (
        requestsTable
      ) : tab === "all" ? (
        <>
          <Flex gap={12} wrap style={{ marginBottom: 20 }}>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="Search name, email or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ maxWidth: 320 }}
            />
            <Select
              allowClear
              placeholder="Filter by batch"
              options={batchOptions}
              value={batchFilter}
              onChange={setBatchFilter}
              style={{ minWidth: 200 }}
            />
          </Flex>
          {table}
        </>
      ) : current.mode === "grid" ? (
        loading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: 48 }}>
            <Spin />
          </div>
        ) : (
          <BatchPicker
            batches={batchCards}
            loading={false}
            icon={<TeamOutlined />}
            accentFrom={ACCENT_FROM}
            accentTo={ACCENT_TO}
            countNoun={(n) => `${n} student${n === 1 ? "" : "s"}`}
            onSelect={(batchId) => {
              const b = batchCards.find((x) => x.id === batchId);
              push({ mode: "batch", batchId, batchName: b?.name ?? "Batch" });
            }}
            empty={
              <Empty description="No students are enrolled in any batch yet." />
            }
          />
        )
      ) : (
        <>
          <DrillHeader
            crumbs={[{ label: "All batches", onClick: back }, { label: current.batchName }]}
            title={current.batchName}
            subtitle={`${listRows.length} student${listRows.length === 1 ? "" : "s"}`}
            icon={<TeamOutlined />}
            accentFrom={ACCENT_FROM}
            accentTo={ACCENT_TO}
            onBack={back}
          />
          {table}
        </>
      )}
      <StudentEditModal
        key={editing?.id ?? "none"}
        student={editing}
        open={editing != null}
        onClose={() => setEditing(null)}
        onSaved={onEdited}
      />
      <SetPasswordModal
        student={passwordFor}
        open={passwordFor != null}
        onClose={() => setPasswordFor(null)}
      />
    </PageContainer>
  );
}
