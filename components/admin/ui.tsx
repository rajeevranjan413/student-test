"use client";

import type { CSSProperties, ReactNode } from "react";
import { Card, Flex, Skeleton, Tag, Typography } from "antd";
import { CheckCircleFilled, EditOutlined, MinusCircleFilled } from "@ant-design/icons";

const { Title, Text } = Typography;

/**
 * Shared admin building blocks (F22): one page header, consistent status tags,
 * skeleton grids and theme-safe gradient icon tiles, so every admin screen looks
 * and reads the same.
 */

/** Inline style for a white-on-gradient icon tile (reads in light + dark). */
export function adminTile(from: string, to: string, size = 46): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: size,
    height: size,
    flexShrink: 0,
    borderRadius: Math.round(size * 0.28),
    fontSize: Math.round(size * 0.46),
    color: "#fff",
    background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)`,
    boxShadow: `0 10px 22px -12px ${to}`,
  };
}

export function AdminPageHeader({
  icon,
  title,
  subtitle,
  from = "#3b82f6",
  to = "#1d4ed8",
  actions,
}: {
  icon: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  from?: string;
  to?: string;
  actions?: ReactNode;
}) {
  return (
    <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 20 }}>
      <Flex align="center" gap={14} style={{ minWidth: 0 }}>
        <span style={adminTile(from, to, 48)}>{icon}</span>
        <div style={{ minWidth: 0 }}>
          <Title level={3} style={{ margin: 0 }}>
            {title}
          </Title>
          {subtitle ? <Text type="secondary">{subtitle}</Text> : null}
        </div>
      </Flex>
      {actions ? (
        <Flex gap={8} wrap>
          {actions}
        </Flex>
      ) : null}
    </Flex>
  );
}

/** Placeholder card grid while a list loads. */
export function CardGridSkeleton({ count = 6, min = 280 }: { count?: number; min?: number }) {
  return (
    <div
      style={{
        display: "grid",
        gap: 16,
        gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))`,
      }}
    >
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} styles={{ body: { padding: 18 } }} style={{ borderRadius: 16 }}>
          <Flex gap={14}>
            <Skeleton.Avatar active shape="square" size={46} />
            <Skeleton active title={{ width: "70%" }} paragraph={{ rows: 2, width: ["45%", "60%"] }} style={{ flex: 1 }} />
          </Flex>
        </Card>
      ))}
    </div>
  );
}

export type TestStatus = "draft" | "published" | "closed";

const TEST_STATUS: Record<TestStatus, { color: string; label: string; icon: ReactNode }> = {
  published: { color: "green", label: "Published", icon: <CheckCircleFilled /> },
  draft: { color: "gold", label: "Draft", icon: <EditOutlined /> },
  closed: { color: "default", label: "Closed", icon: <MinusCircleFilled /> },
};

export function TestStatusTag({ status }: { status: TestStatus }) {
  const s = TEST_STATUS[status] ?? TEST_STATUS.draft;
  return (
    <Tag color={s.color} icon={s.icon} style={{ marginInlineEnd: 0 }}>
      {s.label}
    </Tag>
  );
}

export function HomeworkStatusTag({ published }: { published: boolean }) {
  return published ? (
    <Tag color="green" icon={<CheckCircleFilled />} style={{ marginInlineEnd: 0 }}>
      Published
    </Tag>
  ) : (
    <Tag color="gold" icon={<EditOutlined />} style={{ marginInlineEnd: 0 }}>
      Draft
    </Tag>
  );
}

/** "Mon, 14 Dec, 5:30 PM" — compact date-time for admin cards. */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not scheduled";
  return new Date(iso).toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "just now", "12 min ago", "3 h ago", "5 d ago", "2 mo ago", or "Never". */
export function fromNow(iso: string | null | undefined, now: number): string {
  if (!iso) return "Never";
  const diff = Math.max(0, now - Date.parse(iso));
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d < 31) return `${d} d ago`;
  const mo = Math.floor(d / 30);
  return mo < 12 ? `${mo} mo ago` : `${Math.floor(mo / 12)} y ago`;
}

// Re-exported for existing admin imports (moved to utils/people.ts for F26).
export { initials } from "@/utils/people";

// ---------- per-status counts (F28 / D55) ----------

export type TestCounts = { published: number; draft: number; closed: number };
export type HomeworkCounts = { published: number; draft: number };

/** Count tests by status. */
export function countTests(list: { status: string | null }[]): TestCounts {
  const c: TestCounts = { published: 0, draft: 0, closed: 0 };
  for (const t of list) {
    if (t.status === "published") c.published++;
    else if (t.status === "closed") c.closed++;
    else c.draft++;
  }
  return c;
}

/** Count homework by published/draft. */
export function countHomework(list: { is_published: boolean }[]): HomeworkCounts {
  const c: HomeworkCounts = { published: 0, draft: 0 };
  for (const h of list) {
    if (h.is_published) c.published++;
    else c.draft++;
  }
  return c;
}

const STATUS_CHIP: Record<string, { color: string; label: string; icon: ReactNode }> = {
  published: { color: "green", label: "Published", icon: <CheckCircleFilled /> },
  draft: { color: "gold", label: "Draft", icon: <EditOutlined /> },
  closed: { color: "default", label: "Closed", icon: <MinusCircleFilled /> },
};

/**
 * Small per-status chips ("✓ 3 Published · ✎ 1 Draft · – 1 Closed") shown next to any
 * test/homework count. Zero statuses are hidden; icon + label, never colour alone.
 */
export function StatusCounts({
  counts,
  size = "small",
}: {
  counts: Partial<Record<"published" | "draft" | "closed", number>>;
  size?: "small" | "default";
}) {
  const entries = (["published", "draft", "closed"] as const).filter((k) => (counts[k] ?? 0) > 0);
  if (entries.length === 0) return null;
  return (
    <Flex gap={4} wrap>
      {entries.map((k) => (
        <Tag
          key={k}
          color={STATUS_CHIP[k].color}
          icon={STATUS_CHIP[k].icon}
          style={{ marginInlineEnd: 0, fontSize: size === "small" ? 11.5 : 12, lineHeight: "18px" }}
        >
          {counts[k]} {STATUS_CHIP[k].label}
        </Tag>
      ))}
    </Flex>
  );
}
