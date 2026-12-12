"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  App,
  Avatar,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Skeleton,
  Tag,
  Typography,
} from "antd";
import {
  CameraOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  LockOutlined,
  LogoutOutlined,
  MailOutlined,
  RightOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { logout } from "@/components/layout/AppShell";
import { useBatches } from "@/components/providers/BatchProvider";
import { PushToggle } from "@/components/pwa/PushToggle";
import { LoadError } from "@/components/student/ui";
import { fileToAvatarDataUrl } from "@/utils/avatar";
import { formatTimeOfDay } from "@/utils/studentTime";

const { Title, Text } = Typography;

type Me = {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  avatar: string | null;
};

type Dialog = "details" | "email" | "password" | null;

/** JSON fetch that throws the API's `error` message on failure. */
async function send<T>(url: string, method: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}

/**
 * Student profile (F20 + F21): the student's own details with self-service editing —
 * picture, name + phone, email (current password + code sent to the new address) and
 * password (current password; signs out other devices). Batches, notifications and
 * sign out. Every rule is enforced by the /api/student/me* endpoints.
 */
export default function StudentProfilePage() {
  const router = useRouter();
  const { message } = App.useApp();
  const { batches, loading: batchesLoading } = useBatches();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const savePhoto = async (avatar: string | null) => {
    setPhotoBusy(true);
    try {
      setMe(await send<Me>("/api/student/me", "PATCH", { avatar }));
      message.success(avatar ? "Photo updated." : "Photo removed.");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not update your photo.");
    } finally {
      setPhotoBusy(false);
    }
  };

  const onPickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (!file) return;
    try {
      await savePhoto(await fileToAvatarDataUrl(file));
    } catch (err) {
      message.error(err instanceof Error ? err.message : "That image could not be used.");
    }
  };

  const onSignOut = async () => {
    setSigningOut(true);
    try {
      await logout(router);
    } catch {
      setSigningOut(false);
    }
  };

  const initial = me?.full_name?.trim()[0]?.toUpperCase() ?? "?";

  if (error)
    return (
      <PageContainer max={720}>
        <LoadError
          message={error}
          onRetry={() => {
            setError(null);
            setReloadKey((k) => k + 1);
          }}
        />
      </PageContainer>
    );

  return (
    <PageContainer max={720}>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickPhoto} />

      {/* Identity hero with the photo control */}
      <div className="stu-hero" style={{ padding: "clamp(20px, 5vw, 28px)", marginBottom: 16 }}>
        {me ? (
          <Flex align="center" gap={16}>
            <button
              type="button"
              className="stu-avatar-edit tap"
              aria-label="Change profile photo"
              disabled={photoBusy}
              onClick={() => fileRef.current?.click()}
            >
              <Avatar
                size={76}
                src={me.avatar || undefined}
                style={{
                  background: "rgba(255,255,255,0.22)",
                  border: "2px solid rgba(255,255,255,0.55)",
                  fontSize: 30,
                  fontWeight: 700,
                }}
              >
                {initial}
              </Avatar>
              <span className="stu-avatar-badge">
                <CameraOutlined />
              </span>
            </button>
            <div style={{ minWidth: 0, flex: 1 }}>
              <Title level={3} style={{ color: "#fff", margin: 0, fontWeight: 800 }} ellipsis>
                {me.full_name || "Student"}
              </Title>
              <Flex gap={8} wrap style={{ marginTop: 8 }}>
                <Button
                  size="small"
                  ghost
                  icon={<CameraOutlined />}
                  loading={photoBusy}
                  onClick={() => fileRef.current?.click()}
                >
                  {me.avatar ? "Change photo" : "Add photo"}
                </Button>
                {me.avatar && (
                  <Button
                    size="small"
                    ghost
                    icon={<DeleteOutlined />}
                    disabled={photoBusy}
                    onClick={() => savePhoto(null)}
                  >
                    Remove
                  </Button>
                )}
              </Flex>
            </div>
          </Flex>
        ) : (
          <Skeleton active avatar={{ size: 76 }} paragraph={{ rows: 1 }} />
        )}
      </div>

      {me && (
        <Card title="Account" style={{ marginBottom: 16 }} styles={{ body: { padding: 6 } }}>
          {[
            {
              icon: <UserOutlined />,
              label: "Name & mobile",
              value: [me.full_name, me.phone].filter(Boolean).join(" · ") || "—",
              open: "details" as const,
              action: <EditOutlined />,
            },
            {
              icon: <MailOutlined />,
              label: "Email (used to sign in)",
              value: me.email || "—",
              open: "email" as const,
              action: <RightOutlined />,
            },
            {
              icon: <LockOutlined />,
              label: "Password",
              value: "••••••••",
              open: "password" as const,
              action: <RightOutlined />,
            },
          ].map((row) => (
            <button key={row.label} type="button" className="stu-row tap" onClick={() => setDialog(row.open)}>
              <span style={{ fontSize: 18, color: "var(--muted-foreground)", width: 22 }}>{row.icon}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                  {row.label}
                </Text>
                <Text style={{ overflowWrap: "anywhere" }}>{row.value}</Text>
              </span>
              <span style={{ color: "#9ca3af" }}>{row.action}</span>
            </button>
          ))}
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
        <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 12 }}>
          To join or leave a batch, please contact the center.
        </Text>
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

      {me && (
        <>
          <DetailsDialog
            open={dialog === "details"}
            me={me}
            onClose={() => setDialog(null)}
            onSaved={(next) => {
              setMe(next);
              setDialog(null);
              message.success("Details updated.");
            }}
          />
          <EmailDialog
            open={dialog === "email"}
            current={me.email}
            onClose={() => setDialog(null)}
            onSaved={(email) => {
              setMe({ ...me, email });
              setDialog(null);
              message.success("Email changed. Use the new email next time you sign in.");
            }}
          />
          <PasswordDialog
            open={dialog === "password"}
            onClose={() => setDialog(null)}
            onSaved={() => {
              setDialog(null);
              message.success("Password changed. Other devices have been signed out.");
            }}
          />
        </>
      )}
    </PageContainer>
  );
}

// ---------------------------------------------------------------------------

function DetailsDialog({
  open,
  me,
  onClose,
  onSaved,
}: {
  open: boolean;
  me: Me;
  onClose: () => void;
  onSaved: (me: Me) => void;
}) {
  const [form] = Form.useForm<{ fullName: string; phone: string }>();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (v: { fullName: string; phone: string }) => {
    setSaving(true);
    setErr(null);
    try {
      onSaved(await send<Me>("/api/student/me", "PATCH", { fullName: v.fullName, phone: v.phone }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Edit name & mobile"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Save"
      confirmLoading={saving}
      destroyOnHidden
      afterOpenChange={(o) => {
        if (o) {
          setErr(null);
          form.setFieldsValue({ fullName: me.full_name ?? "", phone: me.phone ?? "" });
        }
      }}
    >
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ marginTop: 12 }}>
        <Form.Item
          name="fullName"
          label="Full name"
          rules={[
            { required: true, whitespace: true, message: "Enter your name." },
            { max: 100, message: "At most 100 characters." },
          ]}
        >
          <Input size="large" autoComplete="name" maxLength={100} />
        </Form.Item>
        <Form.Item
          name="phone"
          label="Mobile number"
          rules={[
            { required: true, message: "Enter your mobile number." },
            {
              pattern: /^\+?[\d\s()-]{10,20}$/,
              message: "Enter a valid number (10–15 digits).",
            },
          ]}
        >
          <Input size="large" type="tel" inputMode="tel" autoComplete="tel" />
        </Form.Item>
        {err && <Text type="danger">{err}</Text>}
      </Form>
    </Modal>
  );
}

function EmailDialog({
  open,
  current,
  onClose,
  onSaved,
}: {
  open: boolean;
  current: string | null;
  onClose: () => void;
  onSaved: (email: string) => void;
}) {
  const [form] = Form.useForm<{ email: string; currentPassword: string; otp?: string }>();
  const [step, setStep] = useState<"details" | "code">("details");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    const v = await form.validateFields(["email", "currentPassword"]).catch(() => null);
    if (!v) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await send<{ resendAfter?: number }>("/api/student/me/email/otp", "POST", v);
      setStep("code");
      setCooldown(r.resendAfter ?? 60);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not send the code.");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    const v = await form.validateFields().catch(() => null);
    if (!v) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await send<{ email: string }>("/api/student/me/email", "PUT", v);
      onSaved(r.email);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not change your email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Change email"
      open={open}
      onCancel={onClose}
      destroyOnHidden
      afterOpenChange={(o) => {
        if (o) {
          setStep("details");
          setErr(null);
          form.resetFields();
        }
      }}
      footer={
        step === "details" ? (
          <Button type="primary" block size="large" loading={busy} onClick={sendCode}>
            Send code
          </Button>
        ) : (
          <Flex vertical gap={8}>
            <Button type="primary" block size="large" loading={busy} onClick={confirm}>
              Confirm new email
            </Button>
            <Button type="link" disabled={cooldown > 0 || busy} onClick={sendCode}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
            </Button>
          </Flex>
        )
      }
    >
      <Form form={form} layout="vertical" requiredMark={false} style={{ marginTop: 12 }}>
        <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
          Current: <b>{current ?? "—"}</b>
        </Text>
        <Form.Item
          name="email"
          label="New email"
          rules={[
            { required: true, message: "Enter the new email." },
            { type: "email", message: "Enter a valid email address." },
          ]}
        >
          <Input
            size="large"
            type="email"
            autoComplete="email"
            disabled={step === "code"}
            prefix={<MailOutlined />}
          />
        </Form.Item>
        <Form.Item
          name="currentPassword"
          label="Current password"
          rules={[{ required: true, message: "Enter your current password." }]}
        >
          <Input.Password size="large" autoComplete="current-password" disabled={step === "code"} />
        </Form.Item>
        {step === "code" && (
          <>
            <Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
              We sent a 6-digit code to the new email. Check spam if you don&apos;t see it.
            </Text>
            <Form.Item
              name="otp"
              label="Verification code"
              rules={[{ required: true, pattern: /^\d{6}$/, message: "Enter the 6-digit code." }]}
            >
              <Input.OTP size="large" length={6} />
            </Form.Item>
            <Button type="link" style={{ padding: 0 }} onClick={() => setStep("details")}>
              Use a different email
            </Button>
          </>
        )}
        {err && (
          <Text type="danger" style={{ display: "block", marginTop: 8 }}>
            {err}
          </Text>
        )}
      </Form>
    </Modal>
  );
}

function PasswordDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form] = Form.useForm<{ currentPassword: string; newPassword: string; confirm: string }>();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (v: { currentPassword: string; newPassword: string }) => {
    setSaving(true);
    setErr(null);
    try {
      await send("/api/student/me/password", "PUT", {
        currentPassword: v.currentPassword,
        newPassword: v.newPassword,
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not change your password.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Change password"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Change password"
      confirmLoading={saving}
      destroyOnHidden
      afterOpenChange={(o) => {
        if (o) {
          setErr(null);
          form.resetFields();
        }
      }}
    >
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ marginTop: 12 }}>
        <Form.Item
          name="currentPassword"
          label="Current password"
          rules={[{ required: true, message: "Enter your current password." }]}
        >
          <Input.Password size="large" autoComplete="current-password" />
        </Form.Item>
        <Form.Item
          name="newPassword"
          label="New password"
          rules={[
            { required: true, message: "Enter a new password." },
            { min: 6, message: "At least 6 characters." },
          ]}
        >
          <Input.Password size="large" autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="Confirm new password"
          dependencies={["newPassword"]}
          rules={[
            { required: true, message: "Re-enter the new password." },
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                !value || value === getFieldValue("newPassword")
                  ? Promise.resolve()
                  : Promise.reject(new Error("Passwords don't match.")),
            }),
          ]}
        >
          <Input.Password size="large" autoComplete="new-password" />
        </Form.Item>
        <Text type="secondary" style={{ fontSize: 12 }}>
          You&apos;ll stay signed in here; other devices will be signed out.
        </Text>
        {err && (
          <Text type="danger" style={{ display: "block", marginTop: 8 }}>
            {err}
          </Text>
        )}
      </Form>
    </Modal>
  );
}
