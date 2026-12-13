"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Empty, Flex, Input, Segmented, Typography } from "antd";
import {
  AppstoreOutlined,
  CalendarOutlined,
  FieldTimeOutlined,
  FileTextOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { BatchPicker } from "@/components/admin/BatchPicker";
import { DrillHeader } from "@/components/admin/DrillHeader";
import { useDrillStack } from "@/components/admin/useDrillStack";
import {
  AdminPageHeader,
  CardGridSkeleton,
  StatusCounts,
  TestStatusTag,
  countTests,
  fmtDateTime,
  type TestStatus,
} from "@/components/admin/ui";

const { Text } = Typography;

type TestRow = {
  id: string;
  title: string;
  scheduled_at: string | null;
  duration_minutes: number;
  total_questions: number | null;
  status: TestStatus;
  batch_id: string | null;
  batch_name: string | null;
  question_count: number;
};

type Batch = {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
};

type View = { mode: "batches" } | { mode: "tests"; batchId: string; batchName: string };
type Scope = "batch" | "all";
type StatusFilter = "any" | TestStatus;

const ACCENT_FROM = "#34d399";
const ACCENT_TO = "#059669";

const ms = (iso: string | null) => (iso ? Date.parse(iso) : 0);

/**
 * Admin Tests (F3/F7, batch-first per D29 + F22): open on a batch grid, drill into a
 * batch's tests, or switch to **All** to search/filter every test across batches.
 * The drill path survives opening a test and pressing Back (sessionStorage, D42).
 */
export default function QuizzesPage() {
  const router = useRouter();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [tests, setTests] = useState<TestRow[]>([]);
  const [loading, setLoading] = useState(true);
  // Opens on the All list; the chosen view is remembered for the tab (F22 follow-up).
  const [scope, setScopeState] = useState<Scope>("all");
  const setScope = (v: Scope) => {
    setScopeState(v);
    try {
      window.sessionStorage.setItem("nc.admin.tests.scope", v);
    } catch {
      /* storage unavailable */
    }
  };
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("any");

  const { current, push, back, restore } = useDrillStack<View>(
    { mode: "batches" },
    "nc.admin.tests.drill"
  );

  useEffect(() => {
    (async () => {
      try {
        const [bRes, tRes] = await Promise.all([fetch("/api/batches"), fetch("/api/tests")]);
        const b: Batch[] = bRes.ok ? await bRes.json() : [];
        setBatches(b);
        if (tRes.ok) setTests(await tRes.json());
        restore((v) => v.mode !== "tests" || b.some((x) => x.id === v.batchId));
        try {
          if (window.sessionStorage.getItem("nc.admin.tests.scope") === "batch") setScopeState("batch");
        } catch {
          /* storage unavailable */
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [restore]);

  // Test count per batch (matches the drill-down exactly — both exclude archived).
  const countByBatch = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tests) if (t.batch_id) m.set(t.batch_id, (m.get(t.batch_id) ?? 0) + 1);
    return m;
  }, [tests]);

  const batchCards = useMemo(
    () =>
      batches.map((b) => ({
        ...b,
        count: countByBatch.get(b.id) ?? 0,
        breakdown: <StatusCounts counts={countTests(tests.filter((t) => t.batch_id === b.id))} />,
      })),
    [batches, countByBatch, tests]
  );

  const q = query.trim().toLowerCase();
  const filterRows = (rows: TestRow[]) =>
    rows
      .filter((t) => status === "any" || t.status === status)
      .filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          (t.batch_name ?? "").toLowerCase().includes(q)
      )
      // Newest schedule first; unscheduled drafts at the end.
      .sort((a, b) => ms(b.scheduled_at) - ms(a.scheduled_at));

  const inBatch = current.mode === "tests" ? tests.filter((t) => t.batch_id === current.batchId) : [];
  const listRows = filterRows(scope === "all" ? tests : inBatch);
  const statusCount = (s: StatusFilter, rows: TestRow[]) =>
    s === "any" ? rows.length : rows.filter((t) => t.status === s).length;
  const base = scope === "all" ? tests : inBatch;

  const newHref =
    scope === "batch" && current.mode === "tests"
      ? `/admin/quizzes/new?batch=${encodeURIComponent(current.batchId)}`
      : "/admin/quizzes/new";
  const createBtn = (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push(newHref)}>
      New test
    </Button>
  );

  const scopeSwitch = (
    <Segmented<Scope>
      value={scope}
      onChange={setScope}
      options={[
        { value: "all", label: `All (${tests.length})`, icon: <UnorderedListOutlined /> },
        { value: "batch", label: "By batch", icon: <AppstoreOutlined /> },
      ]}
    />
  );

  const toolbar = (
    <Flex gap={12} wrap align="center" style={{ marginBottom: 16 }}>
      <Input
        allowClear
        prefix={<SearchOutlined />}
        placeholder={scope === "all" ? "Search tests or batches" : "Search tests"}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ flex: "1 1 220px", maxWidth: 360 }}
      />
      <div className="stu-filter">
        <Segmented<StatusFilter>
          value={status}
          onChange={setStatus}
          options={(["any", "published", "draft", "closed"] as StatusFilter[]).map((s) => ({
            value: s,
            label: `${s === "any" ? "All" : s[0].toUpperCase() + s.slice(1)} (${statusCount(s, base)})`,
          }))}
        />
      </div>
    </Flex>
  );

  const list =
    listRows.length === 0 ? (
      <Card>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={base.length === 0 ? "No tests here yet." : "No tests match these filters."}
        >
          {base.length === 0 && (
            <Button type="primary" onClick={() => router.push(newHref)}>
              Create a test
            </Button>
          )}
        </Empty>
      </Card>
    ) : (
      <div
        style={{
          display: "grid",
          gap: 16,
          gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
        }}
      >
        {listRows.map((t) => (
          <Card
            key={t.id}
            hoverable
            className="tap"
            styles={{ body: { padding: 18 } }}
            style={{ borderRadius: 16 }}
            onClick={() => router.push(`/admin/quizzes/${t.id}`)}
          >
            <Flex align="flex-start" gap={12}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <Text strong ellipsis style={{ display: "block", fontSize: 15.5 }}>
                  {t.title}
                </Text>
                <Flex gap={6} wrap style={{ marginTop: 6 }}>
                  <TestStatusTag status={t.status} />
                  {scope === "all" && t.batch_name && (
                    <Text type="secondary" style={{ fontSize: 12.5, lineHeight: "22px" }}>
                      {t.batch_name}
                    </Text>
                  )}
                </Flex>
              </div>
              <RightOutlined style={{ color: "var(--muted-foreground)", fontSize: 13, marginTop: 4 }} />
            </Flex>
            <Flex vertical gap={6} style={{ marginTop: 14 }}>
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                <CalendarOutlined style={{ marginRight: 6 }} />
                {fmtDateTime(t.scheduled_at)}
              </Text>
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                <FieldTimeOutlined style={{ marginRight: 6 }} />
                {t.duration_minutes} min · {t.question_count}
                {t.total_questions ? ` / ${t.total_questions}` : ""} question
                {t.question_count === 1 ? "" : "s"}
              </Text>
            </Flex>
          </Card>
        ))}
      </div>
    );

  return (
    <PageContainer>
      {scope === "batch" && current.mode === "tests" ? (
        <DrillHeader
          crumbs={[{ label: "All batches", onClick: back }, { label: current.batchName }]}
          title={current.batchName}
          subtitle={`${inBatch.length} test${inBatch.length === 1 ? "" : "s"}`}
          icon={<FileTextOutlined />}
          accentFrom={ACCENT_FROM}
          accentTo={ACCENT_TO}
          onBack={back}
          extra={createBtn}
        />
      ) : (
        <AdminPageHeader
          icon={<FileTextOutlined />}
          title="Tests"
          subtitle={scope === "all" ? "Every test across your batches" : "Pick a batch to see its tests"}
          from={ACCENT_FROM}
          to={ACCENT_TO}
          actions={createBtn}
        />
      )}

      {!(scope === "batch" && current.mode === "tests") && (
        <div style={{ marginBottom: 16 }}>{scopeSwitch}</div>
      )}

      {loading ? (
        <CardGridSkeleton />
      ) : scope === "all" || current.mode === "tests" ? (
        <>
          {toolbar}
          {list}
        </>
      ) : (
        <BatchPicker
          batches={batchCards}
          loading={false}
          icon={<FileTextOutlined />}
          accentFrom={ACCENT_FROM}
          accentTo={ACCENT_TO}
          countNoun={(n) => `${n} test${n === 1 ? "" : "s"}`}
          onSelect={(batchId) => {
            const b = batches.find((x) => x.id === batchId);
            setQuery("");
            setStatus("any");
            push({ mode: "tests", batchId, batchName: b?.name ?? "Batch" });
          }}
          empty={
            <Empty description="No batches yet. Create a batch first, then add tests.">
              <Button type="primary" onClick={() => router.push("/admin/batches/new")}>
                Create a batch
              </Button>
            </Empty>
          }
        />
      )}
    </PageContainer>
  );
}
