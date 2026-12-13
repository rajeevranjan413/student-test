"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Avatar, Button, Card, Empty, Flex, Input, Progress, Select, Skeleton, Tag, Tooltip, Typography, theme } from "antd";
import { ArrowLeftOutlined, InfoCircleOutlined, RiseOutlined, SearchOutlined, TrophyFilled } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { LoadError, StudentPageHeader } from "@/components/student/ui";
import { formatBatchTiming } from "@/utils/batch";
import { avatarColor, initials } from "@/utils/people";

const { Text } = Typography;

type Row = {
  rank: number;
  student_id: string;
  full_name: string;
  points: number;
  tests_taken: number;
  accuracy: number | null;
};

type Batch = { id: string; name: string; start_time: string | null; end_time: string | null };

const PAGE = 50;

// Podium styling: medal colours always paired with a "1st/2nd/3rd" label.
const PODIUM: Record<number, { label: string; from: string; to: string; height: number }> = {
  1: { label: "1st", from: "#fbbf24", to: "#d97706", height: 132 },
  2: { label: "2nd", from: "#cbd5e1", to: "#64748b", height: 104 },
  3: { label: "3rd", from: "#fdba74", to: "#c2410c", height: 88 },
};

const fmtPoints = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Initials({ row, size }: { row: Pick<Row, "student_id" | "full_name">; size: number }) {
  return (
    <Avatar
      size={size}
      style={{
        flexShrink: 0,
        background: avatarColor(row.student_id),
        fontWeight: 700,
        fontSize: Math.round(size * 0.38),
      }}
    >
      {initials(row.full_name)}
    </Avatar>
  );
}

/**
 * Public leaderboard / student "Ranks" tab (F8, refreshed in F26): podium for the top
 * three, the signed-in student's own rank card, and the full list with accuracy meters.
 * Same public endpoint + metric as F8; "You" comes from the caller's own id (D46).
 */
export default function LeaderboardPage() {
  const { token } = theme.useToken();
  const [rows, setRows] = useState<Row[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batch, setBatch] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  // null = not checked yet / not a signed-in student.
  const [meId, setMeId] = useState<string | null>(null);
  const [isStudent, setIsStudent] = useState(false);

  // Batch options (public) + who is looking (signed-in student or anonymous).
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/public/batches");
        if (res.ok) setBatches(await res.json());
      } catch {
        /* the filter is optional */
      }
    })();
    (async () => {
      try {
        const res = await fetch("/api/student/me");
        if (!res.ok) return; // anonymous visitor or teacher — no "You"
        const me = await res.json();
        if (typeof me.id === "string") {
          setMeId(me.id);
          setIsStudent(true);
        }
      } catch {
        /* no highlight */
      }
    })();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const url = batch
          ? `/api/public/leaderboard?batch=${encodeURIComponent(batch)}`
          : "/api/public/leaderboard";
        const res = await fetch(url);
        if (!res.ok) {
          if (active) setError("The leaderboard couldn't be loaded.");
          return;
        }
        const data = await res.json();
        if (!active) return;
        setRows(Array.isArray(data.rows) ? data.rows : []);
        setError(null);
      } catch {
        if (active) setError("The leaderboard couldn't be loaded. Check your connection.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [batch, reloadKey]);

  const changeBatch = (v: string | undefined) => {
    setLoading(true);
    setShown(PAGE);
    setBatch(v);
  };

  const me = meId ? rows.find((r) => r.student_id === meId) ?? null : null;
  const ahead = me && me.rank > 1 ? rows.find((r) => r.rank === me.rank - 1) ?? null : null;

  const q = query.trim().toLowerCase();
  const list = useMemo(
    () => (q ? rows.filter((r) => r.full_name.toLowerCase().includes(q)) : rows),
    [rows, q]
  );
  const podium = !q ? rows.filter((r) => r.rank <= 3).slice(0, 3) : [];
  // Podium order: 2nd · 1st · 3rd (1st in the middle and tallest).
  const podiumOrder = [2, 1, 3]
    .map((n) => podium.find((r) => r.rank === n))
    .filter((r): r is Row => Boolean(r));

  const batchOptions = batches.map((b) => {
    const timing = formatBatchTiming(b.start_time, b.end_time);
    return { value: b.id, label: timing ? `${b.name} · ${timing}` : b.name };
  });

  const accuracyMeter = (a: number | null) =>
    a == null ? (
      <Text type="secondary" style={{ fontSize: 12 }}>
        —
      </Text>
    ) : (
      <Flex align="center" gap={6} style={{ width: 110 }}>
        <Progress
          percent={a}
          showInfo={false}
          size="small"
          strokeColor={token.colorPrimary}
          trailColor={token.colorPrimaryBg}
          style={{ flex: 1, margin: 0 }}
        />
        <Text type="secondary" style={{ fontSize: 12, fontVariantNumeric: "tabular-nums", minWidth: 36 }}>
          {Math.round(a)}%
        </Text>
      </Flex>
    );

  return (
    <PageContainer max={880}>
      {!isStudent && (
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 12 }}>
          <ArrowLeftOutlined /> Back to home
        </Link>
      )}
      <StudentPageHeader
        title={
          <Flex align="center" gap={8}>
            <TrophyFilled style={{ color: "#f59e0b" }} />
            Leaderboard
            <Tooltip title="Ranked by total points across completed tests, then accuracy, then who finished first.">
              <InfoCircleOutlined style={{ fontSize: 16, color: token.colorTextTertiary }} aria-label="How ranking works" />
            </Tooltip>
          </Flex>
        }
        subtitle={batch ? "Rankings for the selected batch." : "Rankings across all batches."}
        extra={
          <Select
            allowClear
            placeholder="All batches"
            style={{ minWidth: 220, maxWidth: "100%" }}
            value={batch}
            onChange={changeBatch}
            options={batchOptions}
          />
        }
      />

      {loading ? (
        <>
          <Card style={{ marginBottom: 16 }}>
            <Skeleton active avatar paragraph={{ rows: 2 }} />
          </Card>
          <Card>
            <Skeleton active paragraph={{ rows: 6 }} />
          </Card>
        </>
      ) : error ? (
        <LoadError
          message={error}
          onRetry={() => {
            setLoading(true);
            setError(null);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : rows.length === 0 ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No results yet — the leaderboard fills up as students complete tests."
          />
        </Card>
      ) : (
        <>
          {/* Podium */}
          {podiumOrder.length > 0 && (
            <div className="lb-podium" style={{ marginBottom: 16 }}>
              {podiumOrder.map((r) => {
                const p = PODIUM[r.rank];
                const you = r.student_id === meId;
                return (
                  <div key={r.student_id} className={`lb-podium-col lb-rank-${r.rank}`}>
                    <Initials row={r} size={r.rank === 1 ? 64 : 52} />
                    <Text strong ellipsis style={{ maxWidth: "100%", marginTop: 6, textAlign: "center" }}>
                      {r.full_name}
                    </Text>
                    {you && (
                      <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                        You
                      </Tag>
                    )}
                    <Text type="secondary" style={{ fontSize: 12.5 }}>
                      {fmtPoints(r.points)} pts
                    </Text>
                    <div
                      className="lb-podium-step"
                      style={{
                        height: p.height,
                        background: `linear-gradient(180deg, ${p.from}, ${p.to})`,
                      }}
                    >
                      <TrophyFilled style={{ fontSize: r.rank === 1 ? 22 : 18 }} />
                      <span>{p.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Your rank */}
          {isStudent && (
            <Card
              className="stu-rail"
              style={{ marginBottom: 16, ["--a" as string]: "#3b82f6", ["--b" as string]: "#4f46e5" }}
              styles={{ body: { padding: 16, paddingLeft: 20 } }}
            >
              {me ? (
                <Flex align="center" gap={14} wrap>
                  <div
                    className="stu-gradient-text"
                    style={{ fontSize: 34, fontWeight: 800, lineHeight: 1, ["--a" as string]: "#3b82f6", ["--b" as string]: "#4f46e5" }}
                  >
                    #{me.rank}
                  </div>
                  <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                    <Text strong style={{ display: "block" }}>
                      Your rank of {rows.length}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {fmtPoints(me.points)} pts · {me.tests_taken} test{me.tests_taken === 1 ? "" : "s"}
                      {me.accuracy != null ? ` · ${Math.round(me.accuracy)}% accuracy` : ""}
                    </Text>
                  </div>
                  <Tag icon={<RiseOutlined />} color={me.rank === 1 ? "gold" : "blue"} style={{ marginInlineEnd: 0 }}>
                    {me.rank === 1
                      ? "You're at the top!"
                      : ahead
                        ? `${fmtPoints(Math.max(0, ahead.points - me.points))} pts to #${ahead.rank}`
                        : "Keep going!"}
                  </Tag>
                </Flex>
              ) : (
                <Text>
                  <b>You&apos;re not on the board yet.</b>{" "}
                  <Text type="secondary">Finish a test{batch ? " in this batch" : ""} to get ranked.</Text>
                </Text>
              )}
            </Card>
          )}

          {/* Full ranking */}
          <Card title={`Rankings (${rows.length})`} styles={{ body: { padding: 6 } }}>
            {rows.length > 10 && (
              <div style={{ padding: "6px 8px 10px" }}>
                <Input
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder="Find a student"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setShown(PAGE);
                  }}
                />
              </div>
            )}
            {list.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`No student matches "${query}".`} />
            ) : (
              list.slice(0, shown).map((r) => {
                const you = r.student_id === meId;
                const medal = PODIUM[r.rank];
                return (
                  <div key={r.student_id} className={`lb-row${you ? " is-you" : ""}`}>
                    <span
                      className="lb-rank"
                      style={
                        medal
                          ? { color: "#fff", background: `linear-gradient(135deg, ${medal.from}, ${medal.to})` }
                          : undefined
                      }
                      aria-label={`Rank ${r.rank}`}
                    >
                      {r.rank}
                    </span>
                    <Initials row={r} size={36} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Flex align="center" gap={6}>
                        <Text strong={r.rank <= 3 || you} ellipsis style={{ minWidth: 0 }}>
                          {r.full_name}
                        </Text>
                        {you && (
                          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                            You
                          </Tag>
                        )}
                      </Flex>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {r.tests_taken} test{r.tests_taken === 1 ? "" : "s"}
                      </Text>
                    </div>
                    <div className="lb-accuracy">{accuracyMeter(r.accuracy)}</div>
                    <div style={{ textAlign: "right", minWidth: 56 }}>
                      <Text strong style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>
                        {fmtPoints(r.points)}
                      </Text>
                      <Text type="secondary" style={{ display: "block", fontSize: 11 }}>
                        pts
                      </Text>
                    </div>
                  </div>
                );
              })
            )}
            {list.length > shown && (
              <Flex justify="center" style={{ padding: 10 }}>
                <Button onClick={() => setShown((n) => n + PAGE)}>Show more ({list.length - shown} left)</Button>
              </Flex>
            )}
          </Card>
        </>
      )}
    </PageContainer>
  );
}
