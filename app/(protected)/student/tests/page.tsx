"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Empty, Flex, Tag, Typography } from "antd";
import {
  CalendarOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  LockOutlined,
  QuestionCircleOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { useBatches } from "@/components/providers/BatchProvider";
import {
  itemSignature,
  markSeen,
  snapshotStatus,
  type SeenStatus,
} from "@/utils/whatsNew";
import { NewBadge } from "@/components/student/NewBadge";
import {
  FilterTabs,
  ListSkeleton,
  LoadError,
  StudentPageHeader,
} from "@/components/student/ui";
import {
  passed,
  sortTests,
  testBucket,
  type StudentTestRow,
  type TestBucket,
  type TestState,
} from "@/utils/studentPanel";
import { opensLabel, shortDateTime } from "@/utils/studentTime";
import { useNow } from "@/components/student/useNow";

const { Text } = Typography;

type Filter = TestBucket | "all";

const STATE_TAG: Record<TestState, { color: string; label: string }> = {
  not_started: { color: "blue", label: "Not started" },
  in_progress: { color: "gold", label: "In progress" },
  submitted: { color: "green", label: "Completed" },
  missed: { color: "default", label: "Closed" },
};

// Per-state two-stop palette for the card's coloured left rail + icon tile, so the
// list reads at a glance (blue to-do → amber in-progress → green done → grey closed).
const STATE_ACCENT: Record<TestState, { from: string; to: string }> = {
  not_started: { from: "#3b82f6", to: "#6366f1" },
  in_progress: { from: "#f59e0b", to: "#f97316" },
  submitted: { from: "#10b981", to: "#059669" },
  missed: { from: "#94a3b8", to: "#64748b" },
};

const EMPTY_COPY: Record<Filter, string> = {
  todo: "Nothing to attempt right now. Nice work!",
  upcoming: "No upcoming tests scheduled.",
  past: "You haven't completed any tests yet.",
  all: "No tests assigned to your batches yet.",
};

/** Student test list (F6 / F20): filterable, sorted by what needs doing first. */
export default function StudentTests() {
  const router = useRouter();
  const now = useNow();
  const { activeBatchId, batches } = useBatches();
  const [rows, setRows] = useState<StudentTestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // null = not chosen yet → pick a sensible default once the data arrives.
  const [filter, setFilter] = useState<Filter | null>(null);
  // Per-test new/updated status vs. what this student last saw (F16). Snapshotted
  // on load, then the section is marked seen so the badge clears next visit.
  const [statusById, setStatusById] = useState<Record<string, SeenStatus>>({});

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/student/tests");
        if (!res.ok) {
          setError((await res.json().catch(() => ({}))).error ?? "Failed to load tests.");
          return;
        }
        const data = (await res.json()) as StudentTestRow[];
        const items = data.map((r) => ({ id: r.id, sig: itemSignature(r) }));
        setStatusById(snapshotStatus("tests", items).statusById);
        setRows(data);
        markSeen("tests", items);
      } catch {
        setError("Failed to load tests. Check your connection.");
      } finally {
        setLoading(false);
      }
    })();
  }, [reloadKey]);

  const retry = () => {
    setError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  // Filter by the header's active batch (null = All batches). A stale selection is
  // reconciled to null in BatchProvider, so filtering never hides everything.
  const batchRows = useMemo(
    () => sortTests(activeBatchId ? rows.filter((r) => r.batch_id === activeBatchId) : rows),
    [rows, activeBatchId]
  );
  const counts = useMemo(() => {
    const c: Record<TestBucket, number> = { todo: 0, upcoming: 0, past: 0 };
    for (const r of batchRows) c[testBucket(r)]++;
    return c;
  }, [batchRows]);
  const activeFilter: Filter = filter ?? (counts.todo > 0 ? "todo" : "all");
  const visible =
    activeFilter === "all" ? batchRows : batchRows.filter((r) => testBucket(r) === activeFilter);
  const activeBatchName = batches.find((b) => b.id === activeBatchId)?.name ?? null;

  function action(r: StudentTestRow) {
    const go = () => router.push(`/student/tests/${r.id}`);
    if (r.state === "submitted") return <Button block onClick={go}>View result</Button>;
    if (r.state === "in_progress")
      return (
        <Button block color="orange" variant="solid" onClick={go}>
          Resume
        </Button>
      );
    if (r.state === "missed")
      return (
        <Button block disabled icon={<LockOutlined />}>
          Closed
        </Button>
      );
    if (r.phase === "open")
      return (
        <Button block type="primary" onClick={go}>
          Start test
        </Button>
      );
    return (
      <Button block onClick={go} icon={<ClockCircleOutlined />}>
        Opens {opensLabel(r.scheduled_at, now)}
      </Button>
    );
  }

  return (
    <PageContainer max={960}>
      <StudentPageHeader
        title="My Tests"
        subtitle={
          activeBatchName
            ? `Scheduled tests for ${activeBatchName}.`
            : "Scheduled tests for the batches you are enrolled in."
        }
      />

      {loading ? (
        <ListSkeleton rows={4} />
      ) : error ? (
        <LoadError message={error} onRetry={retry} />
      ) : (
        <>
          <FilterTabs<Filter>
            value={activeFilter}
            onChange={setFilter}
            options={[
              { value: "todo", label: "To do", count: counts.todo },
              { value: "upcoming", label: "Upcoming", count: counts.upcoming },
              { value: "past", label: "Past", count: counts.past },
              { value: "all", label: "All", count: batchRows.length },
            ]}
          />

          {visible.length === 0 ? (
            <Card>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  activeFilter === "all" && activeBatchName
                    ? `No tests for ${activeBatchName} yet.`
                    : EMPTY_COPY[activeFilter]
                }
              />
            </Card>
          ) : (
            <Flex vertical gap={12}>
              {visible.map((r) => {
                const tag = STATE_TAG[r.state];
                const accent = STATE_ACCENT[r.state];
                const pass = passed(r);
                const done = r.state === "submitted" && r.max_score != null;
                return (
                  <Card
                    key={r.id}
                    className="stu-rail"
                    styles={{ body: { padding: 16, paddingLeft: 20 } }}
                    style={{ ["--a" as string]: accent.from, ["--b" as string]: accent.to }}
                  >
                    <Flex gap={14} align="flex-start">
                      <span
                        className="stu-tile"
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          fontSize: 20,
                          flexShrink: 0,
                          ["--a" as string]: accent.from,
                          ["--b" as string]: accent.to,
                        }}
                      >
                        <FileTextOutlined />
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Flex align="center" gap={6} wrap>
                          <Text strong style={{ fontSize: 16, marginRight: 2 }}>
                            {r.title}
                          </Text>
                          <NewBadge status={statusById[r.id]} />
                        </Flex>
                        <Flex gap={6} wrap style={{ marginTop: 6 }}>
                          <Tag color={tag.color} style={{ marginInlineEnd: 0 }}>
                            {tag.label}
                          </Tag>
                          {r.state === "submitted" && r.is_late && (
                            <Tag color="volcano" style={{ marginInlineEnd: 0 }}>
                              Late
                            </Tag>
                          )}
                          {r.batch_name && !activeBatchId && (
                            <Tag style={{ marginInlineEnd: 0 }}>{r.batch_name}</Tag>
                          )}
                        </Flex>
                        <Flex gap={14} wrap style={{ marginTop: 8, fontSize: 13 }}>
                          <Text type="secondary">
                            <CalendarOutlined /> {shortDateTime(r.scheduled_at)}
                          </Text>
                          <Text type="secondary">
                            <ClockCircleOutlined /> {r.duration_minutes} min
                          </Text>
                          <Text type="secondary">
                            <QuestionCircleOutlined /> {r.question_count} Qs
                          </Text>
                        </Flex>
                      </div>
                      {done && (
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div
                            className="stu-gradient-text"
                            style={{
                              fontSize: 26,
                              fontWeight: 800,
                              lineHeight: 1.05,
                              letterSpacing: "-0.02em",
                              ["--a" as string]: pass === false ? "#f59e0b" : "#10b981",
                              ["--b" as string]: pass === false ? "#ef4444" : "#059669",
                            }}
                          >
                            {r.score ?? 0}
                          </div>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            / {r.max_score}
                          </Text>
                          {pass != null && (
                            <div>
                              <Tag
                                color={pass ? "green" : "red"}
                                style={{ marginInlineEnd: 0, marginTop: 4 }}
                              >
                                {pass ? "Pass" : "Fail"}
                              </Tag>
                            </div>
                          )}
                        </div>
                      )}
                    </Flex>
                    <div className="stu-card-action">{action(r)}</div>
                  </Card>
                );
              })}
            </Flex>
          )}
        </>
      )}
    </PageContainer>
  );
}
