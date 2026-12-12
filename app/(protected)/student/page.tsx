"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Badge, Card, Carousel, Empty, Flex, Skeleton, Tag, Typography } from "antd";
import {
  ClockCircleOutlined,
  FileTextOutlined,
  ReadOutlined,
  RightOutlined,
  SolutionOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { PushToggle } from "@/components/pwa/PushToggle";
import { useBatches } from "@/components/providers/BatchProvider";
import { useNow } from "@/components/student/useNow";
import type { StudentHomeworkItem } from "@/utils/homework";
import { sortHomework, sortTests, testBucket, type StudentTestRow } from "@/utils/studentPanel";
import { DUE_TAG_COLOR, dueInfo, greeting, opensLabel } from "@/utils/studentTime";
import { countUnseen, type NewItem, type WhatsNewSection } from "@/utils/whatsNew";

const { Title, Text } = Typography;

/**
 * Student home — the landing screen after a student signs in (F12, refreshed in F20).
 *
 * Greeting + today's counts, an "Up next" list of what needs doing (computed from the
 * existing, batch-scoped list endpoints — D40), the banner slider, and section cards
 * with F16 alert counts. Purely presentational: every rule lives in the APIs.
 */

type Banner = { url: string; alt: string };
type Me = { full_name: string | null; avatar: string | null };

// Bundled default creatives (public/home/*) — shown until the admin configures
// custom banners at /admin/settings (F17), and as an offline fallback. The live
// list comes from GET /api/student/banners, which returns these same defaults when
// no custom banners are set. Keep this in sync with that route's DEFAULT_BANNERS.
const DEFAULT_BANNERS: Banner[] = [
  { url: "/home/hero.jpg", alt: "Neeraj Competitive Classes — felicitation ceremony" },
  { url: "/home/toppers.jpg", alt: "Celebrating a medal-winning student" },
  { url: "/home/banner.jpg", alt: "Our coaching center" },
  { url: "/home/felicitation.jpg", alt: "Celebrating a student's success" },
  { url: "/home/teachers-day.jpg", alt: "Teacher's Day at Neeraj Competitive Classes" },
  { url: "/home/award.jpg", alt: "Awarding a hard-working student" },
];

type Section = {
  key: WhatsNewSection | "ranks";
  title: string;
  desc: string;
  icon: ComponentType;
  color: string; // primary accent (badges/tags)
  from: string; // gradient start
  to: string; // gradient end
  href: string;
};

// Each section carries its own two-stop gradient so the cards read as a colourful,
// coherent set (blue tests → violet homework → emerald study → amber ranks).
const SECTIONS: Section[] = [
  {
    key: "tests",
    title: "Tests",
    desc: "Attempt scheduled tests and see results.",
    icon: FileTextOutlined,
    color: "#2563eb",
    from: "#3b82f6",
    to: "#4f46e5",
    href: "/student/tests",
  },
  {
    key: "homework",
    title: "Homework",
    desc: "Assignments from your teacher.",
    icon: SolutionOutlined,
    color: "#7c3aed",
    from: "#8b5cf6",
    to: "#d946ef",
    href: "/student/homework",
  },
  {
    key: "study",
    title: "Study Material",
    desc: "Notes, PDFs and resources.",
    icon: ReadOutlined,
    color: "#059669",
    from: "#10b981",
    to: "#0d9488",
    href: "/student/study-material",
  },
  {
    key: "ranks",
    title: "Leaderboard",
    desc: "See where you stand.",
    icon: TrophyOutlined,
    color: "#d97706",
    from: "#f59e0b",
    to: "#f97316",
    href: "/leaderboard",
  },
];

// The whats-new endpoint's payload — activity signatures per section (F16).
type WhatsNew = Record<WhatsNewSection, NewItem[]>;

type UpNext = {
  key: string;
  href: string;
  title: string;
  meta: string;
  tag: { label: string; color: string };
  icon: ComponentType;
  from: string;
  to: string;
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export default function StudentHome() {
  const router = useRouter();
  const now = useNow();
  const { activeBatchId } = useBatches();
  // Unseen (new + updated) counts per section — the alert badges on the cards.
  const [counts, setCounts] = useState<Partial<Record<WhatsNewSection, number>>>({});
  // Banner slides — start with the bundled defaults, then swap in the admin's
  // configured slides once fetched (F17). Falls back to defaults on any error.
  const [banners, setBanners] = useState<Banner[]>(DEFAULT_BANNERS);
  const [me, setMe] = useState<Me | null>(null);
  const [tests, setTests] = useState<StudentTestRow[] | null>(null);
  const [homework, setHomework] = useState<StudentHomeworkItem[] | null>(null);

  useEffect(() => {
    // Each is best-effort: a failure just leaves that part in its default state.
    getJson<WhatsNew>("/api/student/whats-new").then((data) => {
      if (!data) return;
      setCounts({
        tests: countUnseen("tests", data.tests ?? []),
        homework: countUnseen("homework", data.homework ?? []),
        study: countUnseen("study", data.study ?? []),
      });
    });
    getJson<{ banners?: Banner[] }>("/api/student/banners").then((data) => {
      if (Array.isArray(data?.banners) && data.banners.length > 0) setBanners(data.banners);
    });
    getJson<Me>("/api/student/me").then((data) => data && setMe(data));
    getJson<StudentTestRow[]>("/api/student/tests").then((data) => setTests(data ?? []));
    getJson<StudentHomeworkItem[]>("/api/student/homework").then((data) => setHomework(data ?? []));
  }, []);

  // Scope to the header batch switcher (null = all batches).
  const myTests = useMemo(
    () => (tests ?? []).filter((t) => !activeBatchId || t.batch_id === activeBatchId),
    [tests, activeBatchId]
  );
  const myHomework = useMemo(
    () => (homework ?? []).filter((h) => !activeBatchId || h.batch_id === activeBatchId),
    [homework, activeBatchId]
  );

  const stats = useMemo(
    () => ({
      testsToDo: myTests.filter((t) => testBucket(t) === "todo").length,
      homeworkToDo: myHomework.filter((h) => !h.attempt).length,
      testsDone: myTests.filter((t) => t.state === "submitted").length,
    }),
    [myTests, myHomework]
  );

  const upNext = useMemo<UpNext[]>(() => {
    const out: UpNext[] = [];
    for (const t of sortTests(myTests)) {
      if (testBucket(t) !== "todo") continue;
      out.push({
        key: `t-${t.id}`,
        href: `/student/tests/${t.id}`,
        title: t.title,
        meta: `Test · ${t.question_count} Qs · ${t.duration_minutes} min`,
        tag:
          t.state === "in_progress"
            ? { label: "Resume", color: "gold" }
            : { label: "Open now", color: "blue" },
        icon: FileTextOutlined,
        from: "#3b82f6",
        to: "#4f46e5",
      });
    }
    for (const h of sortHomework(myHomework)) {
      if (h.attempt) continue;
      const due = dueInfo(h.due_at, now);
      out.push({
        key: `h-${h.id}`,
        href: `/student/homework/${h.id}`,
        title: h.title,
        meta: h.type === "mcq" ? `Homework · ${h.question_count} Qs` : "Homework · read & mark done",
        tag: due ? { label: due.label, color: DUE_TAG_COLOR[due.tone] } : { label: "To do", color: "purple" },
        icon: SolutionOutlined,
        from: "#8b5cf6",
        to: "#d946ef",
      });
    }
    const next = sortTests(myTests).find((t) => testBucket(t) === "upcoming");
    if (next)
      out.push({
        key: `u-${next.id}`,
        href: `/student/tests/${next.id}`,
        title: next.title,
        meta: `Upcoming test · ${next.duration_minutes} min`,
        tag: { label: `Opens ${opensLabel(next.scheduled_at, now)}`, color: "default" },
        icon: ClockCircleOutlined,
        from: "#94a3b8",
        to: "#64748b",
      });
    return out.slice(0, 5);
  }, [myTests, myHomework, now]);

  const loadingLists = tests === null || homework === null;
  const firstName = me?.full_name?.trim().split(/\s+/)[0] ?? null;

  return (
    <PageContainer max={960}>
      {/* Gradient welcome hero with today's counts */}
      <div className="stu-hero" style={{ padding: "clamp(18px, 5vw, 28px)", marginBottom: 20 }}>
        <Flex align="center" gap={14}>
          <Avatar
            size={52}
            src={me?.avatar || undefined}
            style={{
              flexShrink: 0,
              background: "rgba(255,255,255,0.22)",
              border: "2px solid rgba(255,255,255,0.5)",
              fontWeight: 700,
              fontSize: 20,
            }}
          >
            {firstName?.[0]?.toUpperCase() ?? "🙂"}
          </Avatar>
          <div style={{ minWidth: 0 }}>
            <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 13 }}>
              {/* Clock-dependent copy only after client data arrives (no SSR mismatch). */}
              {me ? greeting(new Date(now)) : "Welcome"}
            </Text>
            <Title
              level={3}
              style={{ color: "#fff", margin: 0, fontWeight: 800, letterSpacing: "-0.02em" }}
              ellipsis
            >
              {firstName ? `${firstName} 👋` : "Welcome back 👋"}
            </Title>
          </div>
        </Flex>
        <div className="stu-hero-stats">
          {[
            { n: stats.testsToDo, label: "Tests to take", href: "/student/tests" },
            { n: stats.homeworkToDo, label: "Homework to do", href: "/student/homework" },
            { n: stats.testsDone, label: "Tests done", href: "/student/tests" },
          ].map((s) => (
            <button key={s.label} type="button" className="stu-hero-stat tap" onClick={() => router.push(s.href)}>
              <strong>{loadingLists ? "–" : s.n}</strong>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Up next */}
      <Card
        title="Up next"
        style={{ marginBottom: 20 }}
        styles={{ body: { padding: 6 }, header: { minHeight: 48 } }}
      >
        {loadingLists ? (
          <div style={{ padding: 12 }}>
            <Skeleton active title={false} paragraph={{ rows: 3 }} />
          </div>
        ) : upNext.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="You're all caught up 🎉"
            style={{ margin: "16px 0" }}
          />
        ) : (
          upNext.map((u) => {
            const Icon = u.icon;
            return (
              <button key={u.key} type="button" className="stu-row tap" onClick={() => router.push(u.href)}>
                <span
                  className="stu-tile"
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 11,
                    fontSize: 18,
                    flexShrink: 0,
                    ["--a" as string]: u.from,
                    ["--b" as string]: u.to,
                  }}
                >
                  <Icon />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <Text strong ellipsis style={{ display: "block" }}>
                    {u.title}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12.5 }}>
                    {u.meta}
                  </Text>
                </span>
                <Tag color={u.tag.color} style={{ marginInlineEnd: 0, flexShrink: 0 }}>
                  {u.tag.label}
                </Tag>
              </button>
            );
          })
        )}
      </Card>

      {/* Banner slider */}
      <Carousel autoplay autoplaySpeed={4500} draggable adaptiveHeight={false}>
        {banners.map((b) => (
          <div key={b.url}>
            <div
              role="img"
              aria-label={b.alt}
              style={{
                aspectRatio: "1200 / 420",
                width: "100%",
                borderRadius: 16,
                backgroundImage: `url(${b.url})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                backgroundColor: "rgba(0,0,0,0.04)",
              }}
            />
          </div>
        ))}
      </Carousel>

      {/* Opt-in push notifications (F15) — hidden where unsupported/unconfigured */}
      <PushToggle />

      {/* Section cards */}
      <Title level={5} style={{ marginTop: 24, marginBottom: 12 }}>
        Explore
      </Title>
      <div className="stu-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))" }}>
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const alert = s.key === "ranks" ? 0 : (counts[s.key] ?? 0);
          return (
            <Card
              key={s.key}
              className="stu-card tap"
              hoverable
              onClick={() => router.push(s.href)}
              style={{ ["--a" as string]: s.from, ["--b" as string]: s.to }}
              styles={{ body: { padding: 16 } }}
            >
              <Flex align="flex-start" justify="space-between" gap={12}>
                <Badge count={alert} overflowCount={99} offset={[2, -2]}>
                  <span
                    className="stu-tile"
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 13,
                      fontSize: 21,
                      ["--a" as string]: s.from,
                      ["--b" as string]: s.to,
                    }}
                  >
                    <Icon />
                  </span>
                </Badge>
                <Flex align="center" gap={8}>
                  {alert > 0 && (
                    <Tag color={s.color} style={{ marginInlineEnd: 0 }}>
                      {alert} new
                    </Tag>
                  )}
                  <RightOutlined style={{ color: "#9ca3af" }} />
                </Flex>
              </Flex>
              <Text strong style={{ display: "block", fontSize: 15, marginTop: 12 }}>
                {s.title}
              </Text>
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                {s.desc}
              </Text>
            </Card>
          );
        })}
      </div>
    </PageContainer>
  );
}
