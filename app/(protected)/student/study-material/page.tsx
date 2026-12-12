"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, Empty, Flex, Input, Typography } from "antd";
import { FolderOpenOutlined, RightOutlined, SearchOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { useBatches } from "@/components/providers/BatchProvider";
import type { Subject } from "@/utils/studyMaterial";
import {
  markSeen,
  snapshotStatus,
  subjectSignature,
  type SeenStatus,
} from "@/utils/whatsNew";
import { NewBadge } from "@/components/student/NewBadge";
import { ListSkeleton, LoadError, StudentPageHeader } from "@/components/student/ui";

const { Text } = Typography;

// A rotating palette so a grid of subject folders reads as a colourful set rather
// than one repeated tint. Cycled by index — stable per position on the page.
const FOLDER_PALETTE: { from: string; to: string }[] = [
  { from: "#6366f1", to: "#8b5cf6" }, // indigo → violet
  { from: "#f59e0b", to: "#f97316" }, // amber → orange
  { from: "#10b981", to: "#0d9488" }, // emerald → teal
  { from: "#ec4899", to: "#f43f5e" }, // pink → rose
  { from: "#0ea5e9", to: "#2563eb" }, // sky → blue
  { from: "#14b8a6", to: "#06b6d4" }, // teal → cyan
];

/**
 * Student Study Material (F13 / F20): the subject **folders** for the student's
 * enrolled batches, searchable. Respects the header batch switcher — when a batch is
 * active, only that batch's subjects show. Tapping a folder opens its notes at
 * `/student/study-material/[id]`.
 */
export default function StudentStudyMaterialPage() {
  const router = useRouter();
  const { activeBatchId } = useBatches();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [statusById, setStatusById] = useState<Record<string, SeenStatus>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const url = activeBatchId
          ? `/api/student/subjects?batch=${encodeURIComponent(activeBatchId)}`
          : "/api/student/subjects";
        const res = await fetch(url);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          if (active) setError(body.error ?? "Failed to load subjects.");
          return;
        }
        const data = (await res.json()) as Subject[];
        if (!active) return;
        // A folder's signature folds in its latest note activity + note count, so an
        // added/edited note flags it "Updated" (F16).
        const sigs = data.map((s) => ({
          id: s.id,
          sig: subjectSignature(s.activity_at ?? null, s.note_count),
        }));
        setStatusById(snapshotStatus("study", sigs).statusById);
        setSubjects(data);
        setError(null);
        markSeen("study", sigs);
      } catch {
        if (active) setError("Failed to load subjects. Check your connection.");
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

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      q
        ? subjects.filter(
            (s) => s.name.toLowerCase().includes(q) || (s.batch_name ?? "").toLowerCase().includes(q)
          )
        : subjects,
    [subjects, q]
  );

  return (
    <PageContainer max={960}>
      <StudentPageHeader
        title="Study Material"
        subtitle="Open a subject to see all the notes shared by your teacher."
      />

      {loading ? (
        <ListSkeleton rows={6} grid />
      ) : error ? (
        <LoadError message={error} onRetry={retry} />
      ) : subjects.length === 0 ? (
        <Card>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No subjects yet. Check back later." />
        </Card>
      ) : (
        <>
          {subjects.length > 3 && (
            <Input
              allowClear
              size="large"
              prefix={<SearchOutlined />}
              placeholder="Search subjects"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ marginBottom: 16 }}
            />
          )}
          {visible.length === 0 ? (
            <Card>
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`No subject matches "${query}".`} />
            </Card>
          ) : (
            <div className="stu-grid">
              {visible.map((s) => {
                const pal = FOLDER_PALETTE[subjects.indexOf(s) % FOLDER_PALETTE.length];
                return (
                  <Card
                    key={s.id}
                    hoverable
                    className="tap stu-card"
                    styles={{ body: { padding: 16 } }}
                    style={{ height: "100%", ["--a" as string]: pal.from, ["--b" as string]: pal.to }}
                    onClick={() => router.push(`/student/study-material/${s.id}`)}
                  >
                    <Flex align="center" gap={12}>
                      <span
                        className="stu-tile"
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          fontSize: 22,
                          flexShrink: 0,
                          ["--a" as string]: pal.from,
                          ["--b" as string]: pal.to,
                        }}
                      >
                        <FolderOpenOutlined />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Flex align="center" gap={6}>
                          <Text strong style={{ fontSize: 16, minWidth: 0 }} ellipsis>
                            {s.name}
                          </Text>
                          <NewBadge status={statusById[s.id]} />
                        </Flex>
                        <Text type="secondary" style={{ fontSize: 12.5 }}>
                          {s.note_count} note{s.note_count === 1 ? "" : "s"}
                          {s.batch_name && !activeBatchId ? ` · ${s.batch_name}` : ""}
                        </Text>
                      </div>
                      <RightOutlined style={{ color: "#9ca3af" }} />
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
