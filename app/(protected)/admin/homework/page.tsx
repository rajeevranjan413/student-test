"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Empty, Flex, Input, Segmented, Select, Typography } from "antd";
import {
  AppstoreOutlined,
  ClockCircleOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
  SolutionOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { BatchPicker } from "@/components/admin/BatchPicker";
import { DrillHeader } from "@/components/admin/DrillHeader";
import { useDrillStack } from "@/components/admin/useDrillStack";
import {
  AdminPageHeader,
  CardGridSkeleton,
  HomeworkStatusTag,
  StatusCounts,
  adminTile,
  countHomework,
  fmtDateTime,
} from "@/components/admin/ui";
import { isImageMime } from "@/utils/studyMaterial";
import type { HomeworkListItem } from "@/utils/homework";
import { useNow } from "@/components/student/useNow";

const { Text } = Typography;

type Batch = {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
};

type View = { mode: "batches" } | { mode: "list"; batchId: string; batchName: string };
type Scope = "batch" | "all";
type StatusFilter = "any" | "published" | "draft";
type TypeFilter = "any" | "mcq" | "file";

const ACCENT_FROM = "#818cf8";
const ACCENT_TO = "#6366f1";

const ms = (iso: string | null) => (iso ? Date.parse(iso) : 0);

/**
 * Admin Homework (F14, batch-first per D29 + F22): batch grid (homework counts) → a
 * batch's homework, or **All** to search/filter every homework across batches. A card
 * opens the DETAIL page (`/admin/homework/[id]`) — the only place a homework is
 * viewed/downloaded/deleted. The drill path survives Back from the detail (D42).
 */
export default function AdminHomeworkPage() {
  const router = useRouter();
  const now = useNow();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [items, setItems] = useState<HomeworkListItem[]>([]);
  const [loading, setLoading] = useState(true);
  // Opens on the All list; the chosen view is remembered for the tab (F22 follow-up).
  const [scope, setScopeState] = useState<Scope>("all");
  const setScope = (v: Scope) => {
    setScopeState(v);
    try {
      window.sessionStorage.setItem("nc.admin.homework.scope", v);
    } catch {
      /* storage unavailable */
    }
  };
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("any");
  const [kind, setKind] = useState<TypeFilter>("any");

  const { current, push, back, restore } = useDrillStack<View>(
    { mode: "batches" },
    "nc.admin.homework.drill"
  );

  useEffect(() => {
    (async () => {
      try {
        const [bRes, hRes] = await Promise.all([fetch("/api/batches"), fetch("/api/homework")]);
        const b: Batch[] = bRes.ok ? await bRes.json() : [];
        setBatches(b);
        if (hRes.ok) setItems(await hRes.json());
        restore((v) => v.mode !== "list" || b.some((x) => x.id === v.batchId));
        try {
          if (window.sessionStorage.getItem("nc.admin.homework.scope") === "batch") setScopeState("batch");
        } catch {
          /* storage unavailable */
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [restore]);

  const countByBatch = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of items) if (h.batch_id) m.set(h.batch_id, (m.get(h.batch_id) ?? 0) + 1);
    return m;
  }, [items]);

  const batchCards = useMemo(
    () =>
      batches.map((b) => ({
        ...b,
        count: countByBatch.get(b.id) ?? 0,
        breakdown: <StatusCounts counts={countHomework(items.filter((h) => h.batch_id === b.id))} />,
      })),
    [batches, countByBatch, items]
  );

  const inBatch = current.mode === "list" ? items.filter((h) => h.batch_id === current.batchId) : [];
  const base = scope === "all" ? items : inBatch;
  const q = query.trim().toLowerCase();
  const rows = base
    .filter((h) => status === "any" || (status === "published") === h.is_published)
    .filter((h) => kind === "any" || h.type === kind)
    .filter(
      (h) => !q || h.title.toLowerCase().includes(q) || (h.batch_name ?? "").toLowerCase().includes(q)
    )
    .sort((a, b) => ms(b.created_at) - ms(a.created_at));

  const newHref =
    scope === "batch" && current.mode === "list"
      ? `/admin/homework/new?batch=${encodeURIComponent(current.batchId)}`
      : "/admin/homework/new";
  const createBtn = (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push(newHref)}>
      New homework
    </Button>
  );
  const inList = scope === "all" || current.mode === "list";

  return (
    <PageContainer>
      {scope === "batch" && current.mode === "list" ? (
        <DrillHeader
          crumbs={[{ label: "All batches", onClick: back }, { label: current.batchName }]}
          title={current.batchName}
          subtitle={`${inBatch.length} homework`}
          icon={<SolutionOutlined />}
          accentFrom={ACCENT_FROM}
          accentTo={ACCENT_TO}
          onBack={back}
          extra={createBtn}
        />
      ) : (
        <>
          <AdminPageHeader
            icon={<SolutionOutlined />}
            title="Homework"
            subtitle={scope === "all" ? "Every homework across your batches" : "Pick a batch to see its homework"}
            from={ACCENT_FROM}
            to={ACCENT_TO}
            actions={createBtn}
          />
          <div style={{ marginBottom: 16 }}>
            <Segmented<Scope>
              value={scope}
              onChange={setScope}
              options={[
                { value: "all", label: `All (${items.length})`, icon: <UnorderedListOutlined /> },
                { value: "batch", label: "By batch", icon: <AppstoreOutlined /> },
              ]}
            />
          </div>
        </>
      )}

      {loading ? (
        <CardGridSkeleton />
      ) : inList ? (
        <>
          <Flex gap={12} wrap align="center" style={{ marginBottom: 16 }}>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder={scope === "all" ? "Search homework or batches" : "Search homework"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ flex: "1 1 220px", maxWidth: 360 }}
            />
            <Segmented<StatusFilter>
              value={status}
              onChange={setStatus}
              options={[
                { value: "any", label: "All" },
                { value: "published", label: "Published" },
                { value: "draft", label: "Draft" },
              ]}
            />
            <Select<TypeFilter>
              value={kind}
              onChange={setKind}
              style={{ width: 140 }}
              options={[
                { value: "any", label: "Any type" },
                { value: "mcq", label: "MCQ" },
                { value: "file", label: "PDF / Image" },
              ]}
            />
          </Flex>

          {rows.length === 0 ? (
            <Card>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={base.length === 0 ? "No homework here yet." : "No homework matches these filters."}
              >
                {base.length === 0 && (
                  <Button type="primary" onClick={() => router.push(newHref)}>
                    Create homework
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
              {rows.map((h) => {
                const fileCount = h.files?.length ?? 0;
                const firstMime = h.files?.[0]?.mime_type ?? null;
                const mcq = h.type === "mcq";
                return (
                  <Card
                    key={h.id}
                    hoverable
                    className="tap"
                    styles={{ body: { padding: 18 } }}
                    style={{ borderRadius: 16 }}
                    onClick={() => router.push(`/admin/homework/${h.id}`)}
                  >
                    <Flex align="flex-start" gap={12}>
                      <span style={mcq ? adminTile("#a78bfa", "#7c3aed", 42) : adminTile("#38bdf8", "#0284c7", 42)}>
                        {mcq ? (
                          <SolutionOutlined />
                        ) : isImageMime(firstMime) ? (
                          <FileImageOutlined />
                        ) : (
                          <FilePdfOutlined />
                        )}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Text strong ellipsis style={{ display: "block", fontSize: 15.5 }}>
                          {h.title}
                        </Text>
                        <Flex gap={6} wrap style={{ marginTop: 6 }}>
                          <HomeworkStatusTag published={h.is_published} />
                          <Text type="secondary" style={{ fontSize: 12.5, lineHeight: "22px" }}>
                            {mcq ? "MCQ" : "PDF / Image"}
                            {scope === "all" && h.batch_name ? ` · ${h.batch_name}` : ""}
                          </Text>
                        </Flex>
                      </div>
                      <RightOutlined style={{ color: "var(--muted-foreground)", fontSize: 13, marginTop: 4 }} />
                    </Flex>

                    <Flex vertical gap={4} style={{ marginTop: 14 }}>
                      <Text type="secondary" style={{ fontSize: 12.5 }}>
                        {mcq
                          ? `${h.question_count} question${h.question_count === 1 ? "" : "s"}`
                          : `${fileCount} file${fileCount === 1 ? "" : "s"}`}
                      </Text>
                      {h.due_at ? (
                        <Text
                          type={Date.parse(h.due_at) < now ? "danger" : "secondary"}
                          style={{ fontSize: 12.5 }}
                        >
                          <ClockCircleOutlined style={{ marginRight: 6 }} />
                          Due {fmtDateTime(h.due_at)}
                        </Text>
                      ) : null}
                    </Flex>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <BatchPicker
          batches={batchCards}
          loading={false}
          icon={<SolutionOutlined />}
          accentFrom={ACCENT_FROM}
          accentTo={ACCENT_TO}
          countNoun={(n) => `${n} homework`}
          onSelect={(batchId) => {
            const b = batches.find((x) => x.id === batchId);
            setQuery("");
            setStatus("any");
            setKind("any");
            push({ mode: "list", batchId, batchName: b?.name ?? "Batch" });
          }}
          empty={
            <Empty description="No batches yet. Create a batch first, then add homework.">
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
