"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Empty, Flex, Input, Typography } from "antd";
import {
  BookOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
  SolutionOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  AdminPageHeader,
  CardGridSkeleton,
  StatusCounts,
  adminTile,
  countHomework,
  countTests,
} from "@/components/admin/ui";
import { formatBatchTiming } from "@/utils/batch";

const { Text } = Typography;

type Batch = {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
  exam_level?: string | null;
  student_count?: number;
  test_count?: number;
};

const ACCENT_FROM = "#3b82f6";
const ACCENT_TO = "#1d4ed8";

function StatPill({ icon, label, tinted }: { icon: React.ReactNode; label: string; tinted?: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 12px",
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 600,
        color: tinted ? ACCENT_FROM : "var(--muted-foreground)",
        background: tinted ? `${ACCENT_FROM}1f` : "var(--muted)",
      }}
    >
      {icon}
      {label}
    </span>
  );
}

/** Batches (F2 / F22): searchable card grid with student + test counts. */
export default function BatchesPage() {
  const router = useRouter();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // Per-batch status splits for the test + homework counts (F28).
  const [tests, setTests] = useState<{ batch_id: string | null; status: string | null }[]>([]);
  const [homework, setHomework] = useState<{ batch_id: string; is_published: boolean }[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [res, tRes, hRes] = await Promise.all([
          fetch("/api/batches"),
          fetch("/api/tests"),
          fetch("/api/homework"),
        ]);
        if (tRes.ok) setTests(await tRes.json());
        if (hRes.ok) setHomework(await hRes.json());
        if (res.ok) setBatches(await res.json());
        else setError((await res.json().catch(() => ({}))).error ?? "Failed to load batches.");
      } catch {
        setError("Failed to load batches. Check your connection.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      q
        ? batches.filter((b) =>
            [b.name, b.exam_level ?? "", formatBatchTiming(b.start_time, b.end_time) ?? ""]
              .join(" ")
              .toLowerCase()
              .includes(q)
          )
        : batches,
    [batches, q]
  );
  const totalStudents = batches.reduce((n, b) => n + (b.student_count ?? 0), 0);

  return (
    <PageContainer>
      <AdminPageHeader
        icon={<BookOutlined />}
        title="Batches"
        subtitle={
          loading
            ? "Organize your students into batches"
            : `${batches.length} batch${batches.length === 1 ? "" : "es"} · ${totalStudents} enrollment${totalStudents === 1 ? "" : "s"}`
        }
        from={ACCENT_FROM}
        to={ACCENT_TO}
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push("/admin/batches/new")}>
            New batch
          </Button>
        }
      />

      {batches.length > 4 && (
        <Input
          allowClear
          size="large"
          prefix={<SearchOutlined />}
          placeholder="Search by name, course or timing"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ marginBottom: 16, maxWidth: 420 }}
        />
      )}

      {loading ? (
        <CardGridSkeleton count={6} />
      ) : error ? (
        <Card>
          <Empty description={error} />
        </Card>
      ) : batches.length === 0 ? (
        <Card>
          <Empty description="You haven't created any batches yet.">
            <Button type="primary" onClick={() => router.push("/admin/batches/new")}>
              Create your first batch
            </Button>
          </Empty>
        </Card>
      ) : visible.length === 0 ? (
        <Card>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`No batch matches "${query}".`} />
        </Card>
      ) : (
        <div
          style={{
            display: "grid",
            gap: 16,
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
          }}
        >
          {visible.map((b) => {
            const timing = formatBatchTiming(b.start_time, b.end_time);
            return (
              <Card
                key={b.id}
                hoverable
                className="tap"
                styles={{ body: { padding: 18 } }}
                style={{ borderRadius: 16 }}
                onClick={() => router.push(`/admin/batches/${b.id}`)}
              >
                <Flex align="center" gap={14}>
                  <span style={adminTile(ACCENT_FROM, ACCENT_TO)}>
                    <BookOutlined />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <Text strong ellipsis style={{ display: "block", fontSize: 16 }}>
                      {b.name}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12.5 }}>
                      <ClockCircleOutlined style={{ marginRight: 6 }} />
                      {timing ?? "No timing set"}
                    </Text>
                  </div>
                  <RightOutlined style={{ color: "var(--muted-foreground)", fontSize: 13 }} />
                </Flex>

                {b.exam_level ? (
                  <Text type="secondary" style={{ display: "block", marginTop: 10, fontSize: 12.5 }}>
                    {b.exam_level}
                  </Text>
                ) : null}

                <Flex wrap gap={8} style={{ marginTop: 14 }}>
                  <StatPill
                    tinted
                    icon={<TeamOutlined />}
                    label={`${b.student_count ?? 0} student${(b.student_count ?? 0) === 1 ? "" : "s"}`}
                  />
                  <StatPill
                    icon={<FileTextOutlined />}
                    label={`${b.test_count ?? 0} test${(b.test_count ?? 0) === 1 ? "" : "s"}`}
                  />
                  <StatPill
                    icon={<SolutionOutlined />}
                    label={`${homework.filter((h) => h.batch_id === b.id).length} homework`}
                  />
                </Flex>
                {(() => {
                  const tc = countTests(tests.filter((t) => t.batch_id === b.id));
                  const hc = countHomework(homework.filter((h) => h.batch_id === b.id));
                  const anyT = tc.published + tc.draft + tc.closed > 0;
                  const anyH = hc.published + hc.draft > 0;
                  if (!anyT && !anyH) return null;
                  return (
                    <Flex vertical gap={6} style={{ marginTop: 10 }}>
                      {anyT && (
                        <Flex gap={6} align="center" wrap>
                          <Text type="secondary" style={{ fontSize: 12, minWidth: 64 }}>
                            Tests
                          </Text>
                          <StatusCounts counts={tc} />
                        </Flex>
                      )}
                      {anyH && (
                        <Flex gap={6} align="center" wrap>
                          <Text type="secondary" style={{ fontSize: 12, minWidth: 64 }}>
                            Homework
                          </Text>
                          <StatusCounts counts={hc} />
                        </Flex>
                      )}
                    </Flex>
                  );
                })()}
              </Card>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
