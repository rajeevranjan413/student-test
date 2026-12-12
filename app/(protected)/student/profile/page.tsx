"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Button, Card, Empty, Flex, Skeleton, Tag, Typography } from "antd";
import {
  ClockCircleOutlined,
  LogoutOutlined,
  MailOutlined,
  PhoneOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { logout } from "@/components/layout/AppShell";
import { useBatches } from "@/components/providers/BatchProvider";
import { PushToggle } from "@/components/pwa/PushToggle";
import { LoadError } from "@/components/student/ui";
import { formatTimeOfDay } from "@/utils/studentTime";

const { Title, Text } = Typography;

type Me = {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  avatar: string | null;
};

/**
 * Student profile (F20): the student's own details (from GET /api/student/me), their
 * enrolled batches with class timings, notification opt-in and sign out. Read-only —
 * the center edits student details (D39).
 */
export default function StudentProfilePage() {
  const router = useRouter();
  const { batches, loading: batchesLoading } = useBatches();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/student/me");
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Failed to load your profile.");
        if (active) setMe(body as Me);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load your profile.");
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const onSignOut = async () => {
    setSigningOut(true);
    try {
      await logout(router);
    } catch {
      setSigningOut(false);
    }
  };

  const initial = me?.full_name?.trim()[0]?.toUpperCase() ?? "?";

  return (
    <PageContainer max={720}>
      {error ? (
        <LoadError
          message={error}
          onRetry={() => {
            setError(null);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : (
        <div className="stu-hero" style={{ padding: "clamp(20px, 5vw, 28px)", marginBottom: 16 }}>
          {me ? (
            <Flex align="center" gap={16}>
              <Avatar
                size={72}
                src={me.avatar || undefined}
                style={{
                  flexShrink: 0,
                  background: "rgba(255,255,255,0.22)",
                  border: "2px solid rgba(255,255,255,0.55)",
                  fontSize: 28,
                  fontWeight: 700,
                }}
              >
                {initial}
              </Avatar>
              <div style={{ minWidth: 0 }}>
                <Title level={3} style={{ color: "#fff", margin: 0, fontWeight: 800 }} ellipsis>
                  {me.full_name || "Student"}
                </Title>
                <span className="stu-hero-pill" style={{ marginTop: 8 }}>
                  Student
                </span>
              </div>
            </Flex>
          ) : (
            <Skeleton active avatar={{ size: 72 }} paragraph={{ rows: 1 }} />
          )}
        </div>
      )}

      {me && (
        <Card title="Contact" style={{ marginBottom: 16 }} styles={{ body: { padding: "4px 16px" } }}>
          {[
            { icon: <MailOutlined />, label: "Email", value: me.email },
            { icon: <PhoneOutlined />, label: "Phone", value: me.phone },
          ].map((row) => (
            <Flex
              key={row.label}
              align="center"
              gap={12}
              style={{ padding: "12px 0", borderBottom: "1px solid var(--border)" }}
            >
              <span style={{ fontSize: 18, color: "var(--muted-foreground)" }}>{row.icon}</span>
              <div style={{ minWidth: 0 }}>
                <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                  {row.label}
                </Text>
                <Text style={{ overflowWrap: "anywhere" }}>{row.value || "—"}</Text>
              </div>
            </Flex>
          ))}
          <Text type="secondary" style={{ display: "block", fontSize: 12, padding: "10px 0" }}>
            Need to change something? Ask the center — they can update your details.
          </Text>
        </Card>
      )}

      <Card
        title={
          <span>
            <TeamOutlined /> My batches
          </span>
        }
        style={{ marginBottom: 16 }}
        styles={{ body: { padding: 16 } }}
      >
        {batchesLoading ? (
          <Skeleton active title={false} paragraph={{ rows: 2 }} />
        ) : batches.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="You're not in any batch yet." />
        ) : (
          <Flex vertical gap={10}>
            {batches.map((b) => {
              const start = formatTimeOfDay(b.start_time);
              const end = formatTimeOfDay(b.end_time);
              return (
                <Flex key={b.id} align="center" justify="space-between" gap={8} wrap>
                  <Text strong>{b.name ?? "Batch"}</Text>
                  {start && (
                    <Tag icon={<ClockCircleOutlined />} style={{ marginInlineEnd: 0 }}>
                      {end ? `${start} – ${end}` : start}
                    </Tag>
                  )}
                </Flex>
              );
            })}
          </Flex>
        )}
      </Card>

      {/* Notification opt-in (F15) — renders nothing where unsupported/unconfigured. */}
      <PushToggle />

      <Button
        danger
        block
        size="large"
        icon={<LogoutOutlined />}
        loading={signingOut}
        onClick={onSignOut}
        style={{ marginTop: 20 }}
      >
        Sign out
      </Button>
    </PageContainer>
  );
}
