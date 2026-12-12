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
  Result,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircleOutlined,
  CheckOutlined,
  CloseOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  KeyOutlined,
  MailOutlined,
  MoreOutlined,
  PhoneOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  StopOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { BatchPicker } from "@/components/admin/BatchPicker";
import { DrillHeader } from "@/components/admin/DrillHeader";
import { useDrillStack } from "@/components/admin/useDrillStack";
import { AdminPageHeader, CardGridSkeleton, fromNow, initials } from "@/components/admin/ui";
import { useNow } from "@/components/student/useNow";
import {
  SetPasswordModal,
  StudentEditModal,
  patchStudent,
  type EditableStudent,
} from "@/components/admin/StudentEditModal";

const { Text } = Typography;

const ACCENT_FROM = "#a78bfa";
const ACCENT_TO = "#7c3aed";
const QUIET_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const TAB_KEY = "nc.admin.students.tab";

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
type StatusFilter = "all" | "active" | "inactive" | "never" | "quiet";

const TABS: Tab[] = ["requests", "all", "batches"];

function fmt(dt: string | null) {
  return dt ? new Date(dt).toLocaleString() : "—";
}

// Avatar fallback colour, stable per student.
const AVATAR_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6"];
function avatarColor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function StudentAvatar({ r, size = 40 }: { r: StudentRow; size?: number }) {
  return (
    <Avatar
      size={size}
      src={r.avatar || undefined}
      style={{ flexShrink: 0, background: r.avatar ? undefined : avatarColor(r.id), fontWeight: 600 }}
    >
      {initials(r.full_name)}
    </Avatar>
  );
}

/** CSV cell: quoted, and neutralised if it could be read as a spreadsheet formula. */
function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadCsv(rows: StudentRow[], name: string) {
  const header = ["Name", "Email", "Phone", "Batches", "Status", "Tests taken", "Last activity", "Joined"];
  const lines = rows.map((r) =>
    [
      r.full_name,
      r.email,
      r.phone,
      r.batches.map((b) => b.name ?? "").join("; "),
      r.status === "pending" ? "Pending" : r.active ? "Active" : "Inactive",
      r.tests_taken,
      r.last_activity ? new Date(r.last_activity).toISOString() : "",
      r.created_at ? new Date(r.created_at).toISOString() : "",
    ]
      .map(csvCell)
      .join(",")
  );
  // BOM so Excel opens UTF-8 names correctly.
  const blob = new Blob(["﻿" + [header.map(csvCell).join(","), ...lines].join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Admin Students (F5 / F19, refreshed in F23): Requests (approve / edit / reject,
 * approve all), All students (search, batch filter, status chips, CSV export) and a
 * Batch-wise drill. Phones get dedicated student cards. The tab and drill path are
 * remembered across the student detail page (sessionStorage, D43).
 */
export default function StudentsPage() {
  const router = useRouter();
  const { message, modal } = App.useApp();
  const now = useNow();
  const isDesktop = Grid.useBreakpoint().md ?? true;

  const [rows, setRows] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [batchFilter, setBatchFilter] = useState<string | undefined>();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [passwordFor, setPasswordFor] = useState<StudentRow | null>(null);

  // Pending registration requests vs real (approved) students (D39).
  const requests = useMemo(
    () =>
      rows
        .filter((r) => r.status === "pending")
        .sort((a, b) => Date.parse(b.created_at ?? "0") - Date.parse(a.created_at ?? "0")),
    [rows]
  );
  const students = useMemo(() => rows.filter((r) => r.status !== "pending"), [rows]);

  // Batch-wise drill (grid → a batch's students), remembered across navigation.
  const { current, push, back, jumpTo, restore } = useDrillStack<View>(
    { mode: "grid" },
    "nc.admin.students.drill"
  );

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/students");
        if (!res.ok) {
          setError((await res.json().catch(() => ({}))).error ?? "Failed to load students.");
          return;
        }
        const data: StudentRow[] = await res.json();
        setRows(data);
        setError(null);
        // Pending requests always win the first view; otherwise resume the last tab.
        let saved: Tab | null = null;
        try {
          saved = window.sessionStorage.getItem(TAB_KEY) as Tab | null;
        } catch {
          /* storage unavailable */
        }
        if (data.some((r) => r.status === "pending")) setTab("requests");
        else if (saved && TABS.includes(saved)) setTab(saved);
        const batchIds = new Set(data.flatMap((r) => r.batches.map((b) => b.id)));
        restore((v) => v.mode !== "batch" || batchIds.has(v.batchId));
      } catch {
        setError("Failed to load students. Check your connection.");
      } finally {
        setLoading(false);
      }
    })();
  }, [restore, reloadKey]);

  const changeTab = (next: Tab) => {
    setTab(next);
    try {
      window.sessionStorage.setItem(TAB_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };

  const batchOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of students) for (const b of r.batches) if (b.id) seen.set(b.id, b.name ?? "—");
    return [...seen.entries()]
      .map(([id, name]) => ({ value: id, label: name }))
      .sort((a, b) => a.label.localeCompare(b.label));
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

  const matchStatus = useCallback(
    (r: StudentRow, f: StatusFilter) => {
      if (f === "all") return true;
      if (f === "active") return r.active;
      if (f === "inactive") return !r.active;
      if (f === "never") return r.tests_taken === 0;
      // quiet: active but no test activity for QUIET_DAYS (or never)
      return (
        r.active &&
        (!r.last_activity || now - Date.parse(r.last_activity) > QUIET_DAYS * DAY)
      );
    },
    [now]
  );

  // Students in scope before the status chip (tab + batch + search).
  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      tab === "batches"
        ? current.mode === "batch"
          ? students.filter((r) => r.batches.some((b) => b.id === current.batchId))
          : []
        : students.filter((r) => !batchFilter || r.batches.some((b) => b.id === batchFilter));
    if (!q) return base;
    return base.filter(
      (r) =>
        (r.full_name ?? "").toLowerCase().includes(q) ||
        (r.email ?? "").toLowerCase().includes(q) ||
        (r.phone ?? "").toLowerCase().includes(q)
    );
  }, [students, tab, current, search, batchFilter]);

  const listRows = useMemo(
    () => scoped.filter((r) => matchStatus(r, statusFilter)),
    [scoped, statusFilter, matchStatus]
  );

  const approve = useCallback(
    async (student: StudentRow) => {
      setBusyId(student.id);
      try {
        await patchStudent(student.id, { status: "approved" });
        setRows((prev) => prev.map((r) => (r.id === student.id ? { ...r, status: "approved" } : r)));
        message.success(`${student.full_name ?? "Student"} approved — they can sign in now.`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "Approve failed");
      } finally {
        setBusyId(null);
      }
    },
    [message]
  );

  const approveAll = useCallback(() => {
    const list = requests;
    modal.confirm({
      title: `Approve all ${list.length} request${list.length === 1 ? "" : "s"}?`,
      icon: <CheckCircleOutlined style={{ color: "#52c41a" }} />,
      content: "Each student is enrolled in the batches they picked and can sign in right away.",
      okText: "Approve all",
      onOk: async () => {
        setBulkBusy(true);
        let ok = 0;
        const failed: string[] = [];
        for (const r of list) {
          try {
            await patchStudent(r.id, { status: "approved" });
            ok++;
            setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, status: "approved" } : x)));
          } catch {
            failed.push(r.full_name ?? r.email ?? "a student");
          }
        }
        setBulkBusy(false);
        if (failed.length === 0) message.success(`${ok} student${ok === 1 ? "" : "s"} approved.`);
        else message.warning(`${ok} approved · couldn't approve ${failed.join(", ")}.`);
      },
    });
  }, [requests, modal, message]);

  const onEdited = useCallback((u: EditableStudent) => {
    setRows((prev) => prev.map((r) => (r.id === u.id ? { ...r, ...u } : r)));
  }, []);

  const setActive = useCallback(
    async (student: StudentRow, active: boolean) => {
      setBusyId(student.id);
      try {
        await patchStudent(student.id, { active });
        setRows((prev) => prev.map((r) => (r.id === student.id ? { ...r, active } : r)));
        message.success(
          `${student.full_name ?? "Student"} ${active ? "activated" : "deactivated"}.`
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
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Delete failed");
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

  const actionsMenu = (r: StudentRow) => {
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
      // Stop row/card navigation when interacting with the actions menu.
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
          <Button type="text" icon={<MoreOutlined />} loading={busyId === r.id} aria-label="Student actions" />
        </Dropdown>
      </span>
    );
  };

  const statusTag = (r: StudentRow) =>
    r.active ? (
      <Tag color="green" style={{ marginInlineEnd: 0 }}>
        Active
      </Tag>
    ) : (
      <Tag color="red" style={{ marginInlineEnd: 0 }}>
        Inactive
      </Tag>
    );

  const activity = (r: StudentRow) => (
    <Tooltip title={r.last_activity ? fmt(r.last_activity) : "No test attempts yet"}>
      <Text type={r.last_activity ? undefined : "secondary"}>{fromNow(r.last_activity, now)}</Text>
    </Tooltip>
  );

  const columns: ColumnsType<StudentRow> = [
    {
      title: "Student",
      key: "student",
      render: (_, r) => (
        <Flex align="center" gap={12}>
          <StudentAvatar r={r} />
          <div style={{ minWidth: 0 }}>
            <Text strong>{r.full_name ?? "Student"}</Text>
            <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
              {r.email ?? "—"}
            </Text>
          </div>
        </Flex>
      ),
      sorter: (a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""),
    },
    {
      title: "Phone",
      dataIndex: "phone",
      key: "phone",
      render: (v: string | null) =>
        v ? (
          <a href={`tel:${v}`} onClick={(e) => e.stopPropagation()}>
            {v}
          </a>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: "Batches",
      key: "batches",
      render: (_, r) =>
        r.batches.length === 0 ? (
          <Text type="secondary">None</Text>
        ) : (
          <Space size={[4, 4]} wrap>
            {r.batches.map((b) => (
              <Tag key={b.id} style={{ marginInlineEnd: 0 }}>
                {b.name ?? "—"}
              </Tag>
            ))}
          </Space>
        ),
    },
    {
      title: "Status",
      key: "active",
      render: (_, r) => statusTag(r),
      sorter: (a, b) => Number(a.active) - Number(b.active),
    },
    {
      title: "Tests",
      dataIndex: "tests_taken",
      key: "tests_taken",
      align: "right",
      sorter: (a, b) => a.tests_taken - b.tests_taken,
    },
    {
      title: "Last activity",
      key: "last_activity",
      render: (_, r) => activity(r),
      sorter: (a, b) =>
        (a.last_activity ? Date.parse(a.last_activity) : 0) -
        (b.last_activity ? Date.parse(b.last_activity) : 0),
    },
    { title: "", key: "actions", align: "right", render: (_, r) => actionsMenu(r) },
  ];

  const requestColumns: ColumnsType<StudentRow> = [
    {
      title: "Student",
      key: "student",
      render: (_, r) => (
        <Flex align="center" gap={12}>
          <StudentAvatar r={r} size={44} />
          <div>
            <Text strong>{r.full_name ?? "Student"}</Text>
            <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
              {r.email}{" "}
              <SafetyCertificateOutlined style={{ color: "#52c41a" }} title="Email verified" />
            </Text>
          </div>
        </Flex>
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
              <Tag key={b.id} color="purple" style={{ marginInlineEnd: 0 }}>
                {b.name ?? "—"}
              </Tag>
            ))}
          </Space>
        ),
    },
    {
      title: "Requested",
      key: "created_at",
      render: (_, r) => (
        <Tooltip title={fmt(r.created_at)}>
          <Text>{fromNow(r.created_at, now)}</Text>
        </Tooltip>
      ),
    },
    {
      title: "",
      key: "actions",
      align: "right",
      render: (_, r) => (
        <Space onClick={(e) => e.stopPropagation()} wrap>
          <Button type="primary" icon={<CheckOutlined />} loading={busyId === r.id} onClick={() => approve(r)}>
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

  // ---------- Phone cards ----------
  const studentCards = (list: StudentRow[]) => (
    <Flex vertical gap={10}>
      {list.map((r) => (
        <Card
          key={r.id}
          hoverable
          className="tap"
          styles={{ body: { padding: 14 } }}
          onClick={() => router.push(`/admin/students/${r.id}`)}
        >
          <Flex align="center" gap={12}>
            <StudentAvatar r={r} size={46} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Flex align="center" gap={6}>
                <Text strong ellipsis style={{ fontSize: 15, minWidth: 0 }}>
                  {r.full_name ?? "Student"}
                </Text>
                {!r.active && statusTag(r)}
              </Flex>
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                {r.tests_taken} test{r.tests_taken === 1 ? "" : "s"} · {fromNow(r.last_activity, now)}
              </Text>
            </div>
            {actionsMenu(r)}
          </Flex>
          {r.batches.length > 0 && (
            <Space size={[4, 4]} wrap style={{ marginTop: 10 }}>
              {r.batches.map((b) => (
                <Tag key={b.id} style={{ marginInlineEnd: 0 }}>
                  {b.name ?? "—"}
                </Tag>
              ))}
            </Space>
          )}
          <Flex gap={8} style={{ marginTop: 10 }} onClick={(e) => e.stopPropagation()}>
            {r.phone && (
              <Button size="small" icon={<PhoneOutlined />} href={`tel:${r.phone}`}>
                Call
              </Button>
            )}
            {r.email && (
              <Button size="small" icon={<MailOutlined />} href={`mailto:${r.email}`}>
                Email
              </Button>
            )}
          </Flex>
        </Card>
      ))}
    </Flex>
  );

  const requestCards = (
    <Flex vertical gap={12}>
      {requests.map((r) => (
        <Card key={r.id} styles={{ body: { padding: 16 } }}>
          <Flex gap={12} align="center" onClick={() => router.push(`/admin/students/${r.id}`)}>
            <StudentAvatar r={r} size={56} />
            <div style={{ minWidth: 0 }}>
              <Text strong style={{ fontSize: 16 }}>
                {r.full_name ?? "Student"}
              </Text>
              <Text type="secondary" ellipsis style={{ display: "block", fontSize: 13 }}>
                {r.email} <SafetyCertificateOutlined style={{ color: "#52c41a" }} />
              </Text>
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
                <Tag key={b.id} color="purple" style={{ marginInlineEnd: 0 }}>
                  {b.name ?? "—"}
                </Tag>
              ))}
            </Space>
          )}
          <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
            Requested {fromNow(r.created_at, now)}
          </Text>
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

  const emptyList = (
    <Card>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={scoped.length === 0 ? "No students found." : "No students match this filter."}
      />
    </Card>
  );

  const studentList =
    listRows.length === 0 ? (
      emptyList
    ) : isDesktop ? (
      <Card styles={{ body: { padding: 0 } }}>
        <Table<StudentRow>
          rowKey="id"
          columns={columns}
          dataSource={listRows}
          scroll={{ x: "max-content" }}
          onRow={(r) => ({
            onClick: () => router.push(`/admin/students/${r.id}`),
            style: { cursor: "pointer" },
          })}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
        />
      </Card>
    ) : (
      studentCards(listRows)
    );

  const chipCount = (f: StatusFilter) => scoped.filter((r) => matchStatus(r, f)).length;
  const toolbar = (
    <Flex vertical gap={12} style={{ marginBottom: 16 }}>
      <Flex gap={12} wrap>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Search name, email or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: "1 1 220px", maxWidth: 340 }}
        />
        {tab === "all" && (
          <Select
            allowClear
            placeholder="All batches"
            options={batchOptions}
            value={batchFilter}
            onChange={setBatchFilter}
            style={{ minWidth: 180 }}
          />
        )}
      </Flex>
      <div className="stu-filter">
        <Segmented<StatusFilter>
          value={statusFilter}
          onChange={setStatusFilter}
          options={(
            [
              ["all", "All"],
              ["active", "Active"],
              ["inactive", "Inactive"],
              ["never", "Never tested"],
              ["quiet", `Quiet ${QUIET_DAYS}+ days`],
            ] as [StatusFilter, string][]
          ).map(([value, label]) => ({ value, label: `${label} (${chipCount(value)})` }))}
        />
      </div>
    </Flex>
  );

  const activeCount = students.filter((r) => r.active).length;
  const exportRows = tab === "requests" ? requests : listRows;

  return (
    <PageContainer>
      <AdminPageHeader
        icon={<TeamOutlined />}
        title="Students"
        subtitle={
          loading
            ? "Everyone enrolled across your batches."
            : `${students.length} student${students.length === 1 ? "" : "s"} · ${activeCount} active${
                requests.length ? ` · ${requests.length} pending` : ""
              }`
        }
        from={ACCENT_FROM}
        to={ACCENT_TO}
        actions={
          <Button
            icon={<DownloadOutlined />}
            disabled={loading || exportRows.length === 0}
            onClick={() =>
              downloadCsv(exportRows, `students-${tab}-${new Date().toISOString().slice(0, 10)}.csv`)
            }
          >
            Export CSV
          </Button>
        }
      />

      <div className="stu-filter" style={{ marginBottom: 16 }}>
        <Segmented<Tab>
          value={tab}
          onChange={(next) => {
            changeTab(next);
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
            { label: `All students (${students.length})`, value: "all" },
            { label: "Batch-wise", value: "batches" },
          ]}
        />
      </div>

      {loading ? (
        isDesktop ? (
          <Card>
            <Skeleton active avatar paragraph={{ rows: 6 }} />
          </Card>
        ) : (
          <CardGridSkeleton count={4} />
        )
      ) : error ? (
        <Card>
          <Result
            status="warning"
            title="Couldn't load students"
            subTitle={error}
            extra={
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
            }
          />
        </Card>
      ) : tab === "requests" ? (
        requests.length === 0 ? (
          <Card>
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="No pending registration requests. New sign-ups appear here for approval."
            />
          </Card>
        ) : (
          <>
            <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 12 }}>
              <Text type="secondary">
                {requests.length} request{requests.length === 1 ? "" : "s"} waiting — email already verified.
              </Text>
              {requests.length > 1 && (
                <Button icon={<CheckOutlined />} loading={bulkBusy} onClick={approveAll}>
                  Approve all ({requests.length})
                </Button>
              )}
            </Flex>
            {isDesktop ? (
              <Card styles={{ body: { padding: 0 } }}>
                <Table<StudentRow>
                  rowKey="id"
                  columns={requestColumns}
                  dataSource={requests}
                  scroll={{ x: "max-content" }}
                  pagination={{ pageSize: 20, hideOnSinglePage: true }}
                  onRow={(r) => ({
                    onClick: () => router.push(`/admin/students/${r.id}`),
                    style: { cursor: "pointer" },
                  })}
                />
              </Card>
            ) : (
              requestCards
            )}
          </>
        )
      ) : tab === "all" ? (
        <>
          {toolbar}
          {studentList}
        </>
      ) : current.mode === "grid" ? (
        <BatchPicker
          batches={batchCards}
          loading={false}
          icon={<TeamOutlined />}
          accentFrom={ACCENT_FROM}
          accentTo={ACCENT_TO}
          countNoun={(n) => `${n} student${n === 1 ? "" : "s"}`}
          onSelect={(batchId) => {
            const b = batchCards.find((x) => x.id === batchId);
            setSearch("");
            setStatusFilter("all");
            push({ mode: "batch", batchId, batchName: b?.name ?? "Batch" });
          }}
          empty={<Empty description="No students are enrolled in any batch yet." />}
        />
      ) : (
        <>
          <DrillHeader
            crumbs={[{ label: "All batches", onClick: back }, { label: current.batchName }]}
            title={current.batchName}
            subtitle={`${scoped.length} student${scoped.length === 1 ? "" : "s"}`}
            icon={<TeamOutlined />}
            accentFrom={ACCENT_FROM}
            accentTo={ACCENT_TO}
            onBack={back}
          />
          {toolbar}
          {studentList}
        </>
      )}

      <StudentEditModal
        key={editing?.id ?? "none"}
        student={editing}
        open={editing != null}
        onClose={() => setEditing(null)}
        onSaved={onEdited}
      />
      <SetPasswordModal student={passwordFor} open={passwordFor != null} onClose={() => setPasswordFor(null)} />
    </PageContainer>
  );
}
