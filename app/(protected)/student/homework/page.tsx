"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, Empty, Flex, Tag, Typography } from "antd";
import {
  CheckCircleFilled,
  FileImageOutlined,
  FilePdfOutlined,
  RightOutlined,
  SolutionOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { useBatches } from "@/components/providers/BatchProvider";
import { isImageMime } from "@/utils/studyMaterial";
import type { StudentHomeworkItem } from "@/utils/homework";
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
import { useNow } from "@/components/student/useNow";
import { homeworkBucket, sortHomework, type HomeworkBucket } from "@/utils/studentPanel";
import { DUE_TAG_COLOR, dueInfo, shortDate } from "@/utils/studentTime";

const { Text } = Typography;

type Filter = HomeworkBucket | "all";

/**
 * Student Homework (F14 / F20): the homework assigned to the student's enrolled
 * batches, filterable To do / Done / All, pending sorted by due date. MCQ homework
 * opens into an attempt; PDF/image homework opens to read + mark done. Respects the
 * header batch switcher.
 */
export default function StudentHomeworkPage() {
  const router = useRouter();
  const now = useNow();
  const { activeBatchId } = useBatches();
  const [items, setItems] = useState<StudentHomeworkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [statusById, setStatusById] = useState<Record<string, SeenStatus>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const url = activeBatchId
          ? `/api/student/homework?batch=${encodeURIComponent(activeBatchId)}`
          : "/api/student/homework";
        const res = await fetch(url);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          if (active) setError(body.error ?? "Failed to load homework.");
          return;
        }
        const data = (await res.json()) as StudentHomeworkItem[];
        if (!active) return;
        const sigs = data.map((h) => ({ id: h.id, sig: itemSignature(h) }));
        setStatusById(snapshotStatus("homework", sigs).statusById);
        setItems(data);
        setError(null);
        markSeen("homework", sigs);
      } catch {
        if (active) setError("Failed to load homework. Check your connection.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeBatchId, reloadKey]);

  const retry = () => {
    setError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const sorted = useMemo(() => sortHomework(items), [items]);
  const counts = useMemo(() => {
    const c: Record<HomeworkBucket, number> = { todo: 0, done: 0 };
    for (const h of sorted) c[homeworkBucket(h)]++;
    return c;
  }, [sorted]);
  const activeFilter: Filter = filter ?? (counts.todo > 0 ? "todo" : "all");
  const visible =
    activeFilter === "all" ? sorted : sorted.filter((h) => homeworkBucket(h) === activeFilter);

  return (
    <PageContainer max={960}>
      <StudentPageHeader title="Homework" subtitle="Complete the assignments from your teacher." />

      {loading ? (
        <ListSkeleton rows={4} grid />
      ) : error ? (
        <LoadError message={error} onRetry={retry} />
      ) : (
        <>
          <FilterTabs<Filter>
            value={activeFilter}
            onChange={setFilter}
            options={[
              { value: "todo", label: "To do", count: counts.todo },
              { value: "done", label: "Done", count: counts.done },
              { value: "all", label: "All", count: sorted.length },
            ]}
          />
          {visible.length === 0 ? (
            <Card>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  activeFilter === "todo"
                    ? "All caught up — no pending homework."
                    : activeFilter === "done"
                      ? "Nothing completed yet."
                      : "No homework yet. Check back later."
                }
              />
            </Card>
          ) : (
            <div className="stu-grid">
              {visible.map((h) => {
                const done = h.attempt != null;
                const due = done ? null : dueInfo(h.due_at, now);
                const from = h.type === "mcq" ? "#8b5cf6" : "#0ea5e9";
                const to = h.type === "mcq" ? "#d946ef" : "#2563eb";
                return (
                  <Card
                    key={h.id}
                    hoverable
                    className="tap stu-card"
                    styles={{ body: { padding: 16 } }}
                    style={{ height: "100%", ["--a" as string]: from, ["--b" as string]: to }}
                    onClick={() => router.push(`/student/homework/${h.id}`)}
                  >
                    <Flex align="flex-start" gap={12}>
                      <span
                        className="stu-tile"
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          fontSize: 22,
                          flexShrink: 0,
                          ["--a" as string]: from,
                          ["--b" as string]: to,
                        }}
                      >
                        {h.type === "mcq" ? (
                          <SolutionOutlined />
                        ) : isImageMime(h.files[0]?.mime_type) ? (
                          <FileImageOutlined />
                        ) : (
                          <FilePdfOutlined />
                        )}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Flex align="center" gap={6}>
                          <Text strong style={{ fontSize: 15, minWidth: 0 }} ellipsis>
                            {h.title}
                          </Text>
                          <NewBadge status={statusById[h.id]} />
                        </Flex>
                        <Text type="secondary" style={{ fontSize: 12.5 }}>
                          {h.type === "mcq"
                            ? `MCQ · ${h.question_count} question${h.question_count === 1 ? "" : "s"}`
                            : `PDF / Image · ${h.files.length} file${h.files.length === 1 ? "" : "s"}`}
                          {h.batch_name && !activeBatchId ? ` · ${h.batch_name}` : ""}
                        </Text>
                        <Flex gap={6} wrap style={{ marginTop: 8 }}>
                          {done ? (
                            <Tag
                              icon={<CheckCircleFilled />}
                              color="success"
                              style={{ marginInlineEnd: 0 }}
                            >
                              {h.type === "mcq" && h.attempt?.score != null
                                ? `Done · ${h.attempt.score}/${h.attempt.max_score}`
                                : "Done"}
                            </Tag>
                          ) : (
                            <Tag color="processing" style={{ marginInlineEnd: 0 }}>
                              To do
                            </Tag>
                          )}
                          {due && (
                            <Tag color={DUE_TAG_COLOR[due.tone]} style={{ marginInlineEnd: 0 }}>
                              {due.label}
                            </Tag>
                          )}
                          {done && h.attempt?.submitted_at && (
                            <Text type="secondary" style={{ fontSize: 12, lineHeight: "22px" }}>
                              {shortDate(h.attempt.submitted_at)}
                            </Text>
                          )}
                        </Flex>
                      </div>
                      <RightOutlined style={{ color: "#9ca3af", marginTop: 14 }} />
                    </Flex>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
