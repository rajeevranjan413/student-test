"use client";

import { useCallback, useState } from "react";
import { App, Avatar, Button, Flex, Popover, Tag, Typography } from "antd";
import type { MenuProps } from "antd";
import {
  CheckCircleFilled,
  CheckCircleOutlined,
  ClockCircleFilled,
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  MailOutlined,
  PhoneOutlined,
  StopFilled,
  StopOutlined,
} from "@ant-design/icons";
import { patchStudent } from "./StudentEditModal";
import { avatarColor, initials } from "@/utils/people";

/**
 * One student kit for the admin Students list and detail pages (F24 / D44): avatar,
 * status tags, contact buttons, and the actions (approve / activate / delete) with a
 * single confirm wording — so the two screens can't drift apart.
 */

export type StudentLike = {
  id: string;
  full_name: string | null;
  email?: string | null;
  phone?: string | null;
  avatar?: string | null;
  active: boolean;
  status: "pending" | "approved";
};

export { avatarColor };

export function StudentAvatar({
  student,
  size = 40,
}: {
  student: Pick<StudentLike, "id" | "full_name" | "avatar">;
  size?: number;
}) {
  return (
    <Avatar
      size={size}
      src={student.avatar || undefined}
      style={{
        flexShrink: 0,
        background: student.avatar ? undefined : avatarColor(student.id),
        fontWeight: 600,
        fontSize: Math.round(size * 0.38),
      }}
    >
      {initials(student.full_name)}
    </Avatar>
  );
}

/**
 * Pending · Active · Inactive, each with an icon + label (never colour alone).
 * `hideActive` drops the common "Active" tag where it would just be noise (list cards).
 */
export function StudentStatusTags({
  student,
  hideActive = false,
}: {
  student: Pick<StudentLike, "active" | "status">;
  hideActive?: boolean;
}) {
  return (
    <>
      {student.status === "pending" && (
        <Tag color="gold" icon={<ClockCircleFilled />} style={{ marginInlineEnd: 0 }}>
          Pending approval
        </Tag>
      )}
      {student.active
        ? !hideActive && (
            <Tag color="green" icon={<CheckCircleFilled />} style={{ marginInlineEnd: 0 }}>
              Active
            </Tag>
          )
        : (
            <Tag color="red" icon={<StopFilled />} style={{ marginInlineEnd: 0 }}>
              Inactive
            </Tag>
          )}
    </>
  );
}

/** Call / Email buttons (only those the student has). Stops click-through to a row. */
export function ContactButtons({
  phone,
  email,
  size = "small",
  block = false,
}: {
  phone?: string | null;
  email?: string | null;
  size?: "small" | "middle" | "large";
  block?: boolean;
}) {
  if (!phone && !email) return null;
  return (
    <Flex gap={8} onClick={(e) => e.stopPropagation()} style={block ? { width: "100%" } : undefined}>
      {phone && (
        <Button size={size} block={block} icon={<PhoneOutlined />} href={`tel:${phone}`}>
          Call
        </Button>
      )}
      {email && (
        <Button size={size} block={block} icon={<MailOutlined />} href={`mailto:${email}`}>
          Email
        </Button>
      )}
    </Flex>
  );
}

/** "14 Dec 2026, 5:30 PM" or "—". */
export function fmtDate(iso: string | null | undefined): string {
  return iso
    ? new Date(iso).toLocaleString([], {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
}

export type StudentMenuKey = "edit" | "password" | "activate" | "deactivate" | "delete";

/** The actions-menu items for a student (same order + labels on every screen). */
export function studentMenuItems(
  student: Pick<StudentLike, "active" | "status">,
  { includeEdit = true }: { includeEdit?: boolean } = {}
): MenuProps["items"] {
  const pending = student.status === "pending";
  return [
    ...(includeEdit ? [{ key: "edit", icon: <EditOutlined />, label: "Edit details" }] : []),
    { key: "password", icon: <KeyOutlined />, label: "Set password" },
    { type: "divider" as const },
    student.active
      ? { key: "deactivate", icon: <StopOutlined />, label: "Deactivate" }
      : { key: "activate", icon: <CheckCircleOutlined />, label: "Activate" },
    { type: "divider" as const },
    { key: "delete", icon: <DeleteOutlined />, danger: true, label: pending ? "Reject request" : "Delete" },
  ];
}

/**
 * Student actions with consistent copy. Callers get the outcome through
 * `onUpdated(id, patch)` / `onRemoved(id)` and update their own state.
 */
export function useStudentActions({
  onUpdated,
  onRemoved,
}: {
  onUpdated: (id: string, patch: Partial<StudentLike>) => void;
  onRemoved: (id: string) => void;
}) {
  const { message, modal } = App.useApp();
  const [busyId, setBusyId] = useState<string | null>(null);
  const name = (s: StudentLike) => s.full_name ?? "Student";

  const approve = useCallback(
    async (s: StudentLike) => {
      setBusyId(s.id);
      try {
        await patchStudent(s.id, { status: "approved" });
        onUpdated(s.id, { status: "approved" });
        message.success(`${name(s)} approved — they can sign in now.`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "Approve failed");
      } finally {
        setBusyId(null);
      }
    },
    [message, onUpdated]
  );

  const setActive = useCallback(
    async (s: StudentLike, active: boolean) => {
      setBusyId(s.id);
      try {
        await patchStudent(s.id, { active });
        onUpdated(s.id, { active });
        message.success(`${name(s)} ${active ? "activated" : "deactivated — they can't sign in until reactivated"}.`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "Update failed");
      } finally {
        setBusyId(null);
      }
    },
    [message, onUpdated]
  );

  const confirmDeactivate = useCallback(
    (s: StudentLike) => {
      modal.confirm({
        title: `Deactivate ${name(s)}?`,
        icon: <StopOutlined style={{ color: "#faad14" }} />,
        content: "They are signed out and can't sign in until you activate them again. Their history is kept.",
        okText: "Deactivate",
        cancelText: "Cancel",
        onOk: () => setActive(s, false),
      });
    },
    [modal, setActive]
  );

  const confirmRemove = useCallback(
    (s: StudentLike) => {
      const pending = s.status === "pending";
      modal.confirm({
        title: pending ? `Reject ${name(s)}'s request?` : `Delete ${name(s)}?`,
        icon: <DeleteOutlined style={{ color: "#ff4d4f" }} />,
        content: pending
          ? "The registration request is removed. They can register again with the same email."
          : "This permanently removes the account and all its enrollments and history. This cannot be undone.",
        okText: pending ? "Reject" : "Delete",
        okButtonProps: { danger: true },
        cancelText: "Cancel",
        onOk: async () => {
          setBusyId(s.id);
          try {
            const res = await fetch(`/api/students/${s.id}`, { method: "DELETE" });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Delete failed");
            message.success(pending ? "Request rejected." : `${name(s)} deleted.`);
            onRemoved(s.id);
          } catch (err) {
            message.error(err instanceof Error ? err.message : "Delete failed");
          } finally {
            setBusyId(null);
          }
        },
      });
    },
    [modal, message, onRemoved]
  );

  /** Run an actions-menu key; `edit` / `password` are handed back to the caller. */
  const runMenu = useCallback(
    (key: string, s: StudentLike, open: { edit: () => void; password: () => void }) => {
      if (key === "edit") open.edit();
      else if (key === "password") open.password();
      else if (key === "activate") setActive(s, true);
      else if (key === "deactivate") confirmDeactivate(s);
      else if (key === "delete") confirmRemove(s);
    },
    [setActive, confirmDeactivate, confirmRemove]
  );

  return { busyId, approve, setActive, confirmRemove, runMenu };
}

/**
 * A student's batches as compact tags (multi-batch follow-up): the first `max` batches,
 * then a "+N" chip whose popover lists them all. With `exclude` (the batch being
 * viewed) that batch is dropped and the rest read "Also in: …". Clicks don't bubble,
 * so it can sit inside a clickable row/card.
 */
export function BatchTags({
  batches,
  max = 2,
  color,
  exclude,
  empty = "None",
}: {
  batches: { id: string; name: string | null }[];
  max?: number;
  color?: string;
  exclude?: string;
  empty?: string | null;
}) {
  const list = exclude ? batches.filter((b) => b.id !== exclude) : batches;
  if (list.length === 0)
    return exclude || !empty ? null : (
      <Typography.Text type="secondary">{empty}</Typography.Text>
    );
  const shown = list.slice(0, max);
  const rest = list.slice(max);
  return (
    <Flex gap={4} wrap align="center" onClick={(e) => e.stopPropagation()}>
      {exclude && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Also in:
        </Typography.Text>
      )}
      {shown.map((b) => (
        <Tag key={b.id} color={color} style={{ marginInlineEnd: 0, maxWidth: 160 }}>
          <span style={{ display: "inline-block", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", verticalAlign: "bottom" }}>
            {b.name ?? "—"}
          </span>
        </Tag>
      ))}
      {rest.length > 0 && (
        <Popover
          trigger={["hover", "click"]}
          title={`${list.length} batches`}
          content={
            <Flex vertical gap={4} style={{ maxWidth: 260 }}>
              {list.map((b) => (
                <Typography.Text key={b.id}>{b.name ?? "—"}</Typography.Text>
              ))}
            </Flex>
          }
        >
          <Tag style={{ marginInlineEnd: 0, cursor: "pointer" }} color={color}>
            +{rest.length} more
          </Tag>
        </Popover>
      )}
    </Flex>
  );
}
