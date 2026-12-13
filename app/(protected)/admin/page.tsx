"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Col, Empty, Flex, Row, Skeleton, Space, Tag, Typography, theme } from "antd";
import {
  BookOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  FileTextOutlined,
  FolderAddOutlined,
  MinusCircleFilled,
  PlayCircleOutlined,
  PlusOutlined,
  RightOutlined,
  SmileOutlined,
  SolutionOutlined,
  TeamOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { StatusCounts, countHomework, countTests, fmtDateTime } from "@/components/admin/ui";
import { formatBatchTiming } from "@/utils/batch";
import { greeting } from "@/utils/studentTime";

const { Title, Text } = Typography;

type Batch = {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
  student_count?: number;
  test_count?: number;
};

type Student = { id: string; status?: "pending" | "approved" };

type Test = {
  id: string;
  title: string;
  status: "draft" | "published" | "closed";
  batch_name: string | null;
  scheduled_at: string | null;
  duration_minutes: number | null;
  created_at: string | null;
};

type Homework = {
  id: string;
  title: string;
  is_published: boolean;
  due_at: string | null;
  batch_name: string | null;
};

const DAY = 24 * 60 * 60 * 1000;

const ms = (iso: string | null) => (iso ? Date.parse(iso) : 0);

async function getList<T>(url: string): Promise<T[]> {
  try {
    const r = await fetch(url);
    const data = r.ok ? await r.json() : [];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

type Tone = { badge: string; shadow: string; tint: string; ink: string };
const TONES: Record<"blue" | "violet" | "emerald" | "amber" | "rose", Tone> = {
  blue: {
    badge: "linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)",
    shadow: "0 10px 22px -10px rgba(37, 99, 235, 0.6)",
    tint: "rgba(37, 99, 235, 0.12)",
    ink: "#2563eb",
  },
  violet: {
    badge: "linear-gradient(135deg, #a78bfa 0%, #7c3aed 100%)",
    shadow: "0 10px 22px -10px rgba(124, 58, 237, 0.6)",
    tint: "rgba(124, 58, 237, 0.12)",
    ink: "#7c3aed",
  },
  emerald: {
    badge: "linear-gradient(135deg, #34d399 0%, #059669 100%)",
    shadow: "0 10px 22px -10px rgba(5, 150, 105, 0.6)",
    tint: "rgba(5, 150, 105, 0.14)",
    ink: "#059669",
  },
  amber: {
    badge: "linear-gradient(135deg, #fbbf24 0%, #d97706 100%)",
    shadow: "0 10px 22px -10px rgba(217, 119, 6, 0.6)",
    tint: "rgba(217, 119, 6, 0.14)",
    ink: "#b45309",
  },
  rose: {
    badge: "linear-gradient(135deg, #fb7185 0%, #e11d48 100%)",
    shadow: "0 10px 22px -10px rgba(225, 29, 72, 0.6)",
    tint: "rgba(225, 29, 72, 0.13)",
    ink: "#e11d48",
  },
};

type StatusMeta = { tone: keyof typeof TONES; label: string; icon: ReactNode };
const TEST_STATUS: Record<Test["status"], StatusMeta> = {
  published: { tone: "emerald", label: "Published", icon: <CheckCircleFilled /> },
  draft: { tone: "amber", label: "Draft", icon: <EditOutlined /> },
  closed: { tone: "rose", label: "Closed", icon: <MinusCircleFilled /> },
};

/** A soft, tinted status pill — reads as premium next to a plain antd Tag. */
function StatusPill({ meta }: { meta: StatusMeta }) {
  const t = TONES[meta.tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.4,
        color: t.ink,
        background: t.tint,
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ fontSize: 11, display: "inline-flex" }}>{meta.icon}</span>
      {meta.label}
    </span>
  );
}

/** A premium clickable row: gradient icon tile, title + meta, hover lift + chevron. */
function RecentRow({
  tone,
  icon,
  title,
  subtitle,
  right,
  onClick,
  last,
}: {
  tone: keyof typeof TONES;
  icon: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  right: ReactNode;
  onClick: () => void;
  last: boolean;
}) {
  const { token } = theme.useToken();
  const [hover, setHover] = useState(false);
  const t = TONES[tone];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "12px 12px",
        borderRadius: 14,
        cursor: "pointer",
        outline: "none",
        transition: "background 0.18s ease, transform 0.18s ease",
        background: hover ? token.colorFillTertiary : "transparent",
        transform: hover ? "translateX(3px)" : "none",
        borderBottom:
          last ? "none" : `1px solid ${token.colorSplit}`,
      }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 42,
          height: 42,
          flexShrink: 0,
          borderRadius: 12,
          fontSize: 18,
          color: "#fff",
          background: t.badge,
          boxShadow: hover ? t.shadow : "none",
          transition: "box-shadow 0.18s ease",
        }}
      >
        {icon}
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            lineHeight: 1.3,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: token.colorText,
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginTop: 2,
            fontSize: 13,
            color: token.colorTextSecondary,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {subtitle}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        {right}
        <RightOutlined
          style={{
            fontSize: 12,
            color: token.colorTextTertiary,
            opacity: hover ? 1 : 0.35,
            transform: hover ? "translateX(2px)" : "none",
            transition: "opacity 0.18s ease, transform 0.18s ease",
          }}
        />
      </div>
    </div>
  );
}

/** A premium dashboard metric card: a gradient icon badge, big number, and label. */
function StatCard({
  icon,
  label,
  value,
  suffix,
  tone,
  onClick,
  note,
}: {
  icon: ReactNode;
  label: string;
  value: number | string;
  suffix?: string;
  tone: keyof typeof TONES;
  onClick: () => void;
  /** Optional line under the number, e.g. a per-status split (F28). */
  note?: ReactNode;
}) {
  const t = TONES[tone];
  // Layout lives in globals.css (.adm-stat*): side-by-side on wide screens, icon on
  // top on phones; every card stretches to the row height.
  return (
    <Card hoverable onClick={onClick} className="adm-stat" styles={{ body: { padding: 0 } }}>
      <div className="adm-stat-body">
        <span className="adm-stat-icon" style={{ background: t.badge, boxShadow: t.shadow }}>
          {icon}
        </span>
        <div style={{ minWidth: 0 }}>
          <Text type="secondary" className="adm-stat-label">
            {label}
          </Text>
          <div className="adm-stat-value">
            {value}
            {suffix ? (
              <Text type="secondary" style={{ fontSize: "0.5em", fontWeight: 500 }}>
                {" "}
                {suffix}
              </Text>
            ) : null}
          </div>
          {note && <div className="adm-stat-note">{note}</div>}
        </div>
      </div>
    </Card>
  );
}

type Todo = {
  key: string;
  tone: keyof typeof TONES;
  icon: ReactNode;
  title: string;
  hint: string;
  href: string;
};

const QUICK: { label: string; icon: ReactNode; href: string; tone: keyof typeof TONES }[] = [
  { label: "New test", icon: <FileTextOutlined />, href: "/admin/quizzes/new", tone: "emerald" },
  { label: "New homework", icon: <SolutionOutlined />, href: "/admin/homework/new", tone: "violet" },
  { label: "Add notes", icon: <FolderAddOutlined />, href: "/admin/study-material", tone: "blue" },
  { label: "New batch", icon: <BookOutlined />, href: "/admin/batches/new", tone: "amber" },
];

/**
 * Admin dashboard (F9, refreshed in F22): greeting, quick actions, counts, a
 * "Needs attention" list derived from the existing list endpoints (D42), upcoming
 * tests and batches. Every list degrades to empty on failure.
 */
export default function AdminHomePage() {
  const router = useRouter();
  const { token } = theme.useToken();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [homework, setHomework] = useState<Homework[]>([]);
  const [loading, setLoading] = useState(true);
  // Clock captured when the data arrives — keeps render pure and SSR-safe.
  const [now, setNow] = useState(0);

  useEffect(() => {
    (async () => {
      const [b, s, t, h] = await Promise.all([
        getList<Batch>("/api/batches"),
        getList<Student>("/api/students"),
        getList<Test>("/api/tests"),
        getList<Homework>("/api/homework"),
      ]);
      setBatches(b);
      setStudents(s);
      setTests(t);
      setHomework(h);
      setNow(Date.now());
      setLoading(false);
    })();
  }, []);

  const pending = students.filter((s) => s.status === "pending").length;
  const approved = students.length - pending;

  const upcoming = useMemo(
    () =>
      tests
        .filter((t) => t.status !== "closed" && t.scheduled_at && ms(t.scheduled_at) > now)
        .sort((a, b) => ms(a.scheduled_at) - ms(b.scheduled_at))
        .slice(0, 5),
    [tests, now]
  );

  const todos = useMemo<Todo[]>(() => {
    const out: Todo[] = [];
    const drafts = tests.filter((t) => t.status === "draft");
    const live = tests.filter(
      (t) => t.status === "published" && t.scheduled_at && ms(t.scheduled_at) <= now
    );
    const dueSoon = homework.filter(
      (h) => h.is_published && h.due_at && ms(h.due_at) >= now && ms(h.due_at) - now <= 7 * DAY
    );
    const emptyBatches = batches.filter((b) => (b.student_count ?? 0) === 0);
    const one = <T extends { id: string }>(list: T[], base: string) =>
      list.length === 1 ? `${base}/${list[0].id}` : base;

    if (pending > 0)
      out.push({
        key: "requests",
        tone: "amber",
        icon: <UserAddOutlined />,
        title: `${pending} registration request${pending === 1 ? "" : "s"} to review`,
        hint: "Approve, edit or reject new students",
        href: "/admin/students",
      });
    if (live.length > 0)
      out.push({
        key: "live",
        tone: "emerald",
        icon: <PlayCircleOutlined />,
        title: `${live.length} test${live.length === 1 ? " is" : "s are"} open now`,
        hint: "See who has taken it, who is late and who missed it",
        href: one(live, "/admin/quizzes"),
      });
    if (drafts.length > 0)
      out.push({
        key: "drafts",
        tone: "violet",
        icon: <EditOutlined />,
        title: `${drafts.length} draft test${drafts.length === 1 ? "" : "s"} not published`,
        hint: "Students can't see a draft until you publish it",
        href: one(drafts, "/admin/quizzes"),
      });
    if (dueSoon.length > 0)
      out.push({
        key: "due",
        tone: "blue",
        icon: <SolutionOutlined />,
        title: `${dueSoon.length} homework due this week`,
        hint: dueSoon.slice(0, 2).map((h) => h.title).join(" · "),
        href: one(dueSoon, "/admin/homework"),
      });
    if (emptyBatches.length > 0)
      out.push({
        key: "empty",
        tone: "rose",
        icon: <ExclamationCircleOutlined />,
        title: `${emptyBatches.length} batch${emptyBatches.length === 1 ? " has" : "es have"} no students`,
        hint: emptyBatches.slice(0, 3).map((b) => b.name).join(" · "),
        href: one(emptyBatches, "/admin/batches"),
      });
    return out;
  }, [tests, homework, batches, pending, now]);

  if (loading)
    return (
      <PageContainer>
        <Skeleton active title={{ width: 220 }} paragraph={{ rows: 1, width: 160 }} />
        <Row gutter={[16, 16]} style={{ marginTop: 20 }}>
          {[0, 1, 2, 3].map((i) => (
            <Col key={i} xs={12} lg={6}>
              <Card>
                <Skeleton active avatar={{ shape: "square" }} title={false} paragraph={{ rows: 2 }} />
              </Card>
            </Col>
          ))}
        </Row>
        <Card style={{ marginTop: 16 }}>
          <Skeleton active paragraph={{ rows: 4 }} />
        </Card>
      </PageContainer>
    );

  return (
    <PageContainer>
      <div style={{ marginBottom: 20 }}>
        <Text type="secondary">{greeting(new Date(now))}</Text>
        <Title level={3} style={{ margin: 0 }}>
          Overview
        </Title>
      </div>

      {/* Quick actions */}
      <div
        style={{
          display: "grid",
          gap: 12,
          gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 160px), 1fr))",
          marginBottom: 16,
        }}
      >
        {QUICK.map((a) => (
          <button key={a.label} type="button" className="adm-quick tap" onClick={() => router.push(a.href)}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 36,
                height: 36,
                borderRadius: 10,
                fontSize: 17,
                color: "#fff",
                background: TONES[a.tone].badge,
                flexShrink: 0,
              }}
            >
              {a.icon}
            </span>
            <span style={{ fontWeight: 600 }}>{a.label}</span>
            <PlusOutlined style={{ marginLeft: "auto", opacity: 0.45, fontSize: 12 }} />
          </button>
        ))}
      </div>

      {/* Counts — four equal-height cards (2×2 on phones, 4 across on desktop). */}
      <Row gutter={[12, 12]} className="adm-stats">
        <Col xs={12} lg={6}>
          <StatCard
            tone="blue"
            icon={<BookOutlined />}
            label="Batches"
            value={batches.length}
            note={
              <Text type="secondary" style={{ fontSize: 12 }}>
                {batches.reduce((n, b) => n + (b.student_count ?? 0), 0)} enrollments
              </Text>
            }
            onClick={() => router.push("/admin/batches")}
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            tone="violet"
            icon={<TeamOutlined />}
            label="Students"
            value={approved}
            note={
              pending > 0 ? (
                <Tag color="orange" icon={<UserAddOutlined />} style={{ marginInlineEnd: 0 }}>
                  {pending} pending
                </Tag>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  No pending requests
                </Text>
              )
            }
            onClick={() => router.push("/admin/students")}
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            tone="emerald"
            icon={<FileTextOutlined />}
            label="Tests"
            value={tests.length}
            note={<StatusCounts counts={countTests(tests)} />}
            onClick={() => router.push("/admin/quizzes")}
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            tone="amber"
            icon={<SolutionOutlined />}
            label="Homework"
            value={homework.length}
            note={<StatusCounts counts={countHomework(homework)} />}
            onClick={() => router.push("/admin/homework")}
          />
        </Col>
      </Row>

      {/* Needs attention */}
      <Card
        title="Needs attention"
        style={{ marginTop: 16 }}
        styles={{ body: { padding: todos.length ? 8 : 24 } }}
      >
        {todos.length === 0 ? (
          <Flex align="center" gap={12}>
            <SmileOutlined style={{ fontSize: 24, color: token.colorSuccess }} />
            <div>
              <Text strong>All caught up</Text>
              <Text type="secondary" style={{ display: "block" }}>
                No requests, drafts or deadlines are waiting on you.
              </Text>
            </div>
          </Flex>
        ) : (
          todos.map((t, i) => (
            <RecentRow
              key={t.key}
              tone={t.tone}
              icon={t.icon}
              title={t.title}
              subtitle={<span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t.hint}</span>}
              right={null}
              last={i === todos.length - 1}
              onClick={() => router.push(t.href)}
            />
          ))
        )}
      </Card>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} xl={12}>
          <Card
            title="Upcoming tests"
            styles={{ body: { padding: upcoming.length === 0 ? 24 : 8 } }}
            extra={
              <Button type="link" onClick={() => router.push("/admin/quizzes")}>
                All tests
              </Button>
            }
          >
            {upcoming.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing scheduled ahead.">
                <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push("/admin/quizzes/new")}>
                  Schedule a test
                </Button>
              </Empty>
            ) : (
              upcoming.map((t, i, arr) => {
                const meta = TEST_STATUS[t.status];
                return (
                  <RecentRow
                    key={t.id}
                    tone={meta.tone}
                    icon={<FileTextOutlined />}
                    title={t.title}
                    last={i === arr.length - 1}
                    onClick={() => router.push(`/admin/quizzes/${t.id}`)}
                    subtitle={
                      <>
                        <CalendarOutlined style={{ fontSize: 12 }} />
                        <span style={{ whiteSpace: "nowrap" }}>{fmtDateTime(t.scheduled_at)}</span>
                        <span style={{ opacity: 0.5 }}>·</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {t.batch_name ?? "Unassigned"}
                        </span>
                      </>
                    }
                    right={<StatusPill meta={meta} />}
                  />
                );
              })
            )}
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <Card
            title="Batches"
            styles={{ body: { padding: batches.length === 0 ? 24 : 8 } }}
            extra={
              <Button type="link" onClick={() => router.push("/admin/batches")}>
                View all
              </Button>
            }
          >
            {batches.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No batches yet.">
                <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push("/admin/batches/new")}>
                  Create a batch
                </Button>
              </Empty>
            ) : (
              batches.slice(0, 5).map((b, i, arr) => {
                const timing = formatBatchTiming(b.start_time, b.end_time);
                return (
                  <RecentRow
                    key={b.id}
                    tone="blue"
                    icon={<BookOutlined />}
                    title={b.name}
                    last={i === arr.length - 1}
                    onClick={() => router.push(`/admin/batches/${b.id}`)}
                    subtitle={
                      <>
                        <ClockCircleOutlined style={{ fontSize: 12 }} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {timing ?? "No schedule set"}
                        </span>
                      </>
                    }
                    right={
                      <Space size={6}>
                        <Text type="secondary" style={{ fontSize: 12, fontWeight: 500 }}>
                          <TeamOutlined style={{ marginRight: 4 }} />
                          {b.student_count ?? 0}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12, fontWeight: 500 }}>
                          <FileTextOutlined style={{ marginRight: 4 }} />
                          {b.test_count ?? 0}
                        </Text>
                      </Space>
                    }
                  />
                );
              })
            )}
          </Card>
        </Col>
      </Row>
    </PageContainer>
  );
}
