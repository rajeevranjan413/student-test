"use client";

import { useEffect, useState } from "react";
import { App, Avatar, Button, Form, Grid, Input, Modal, Select, Space, Upload } from "antd";
import { CameraOutlined, DeleteOutlined, UserOutlined } from "@ant-design/icons";
import { fileToAvatarDataUrl } from "@/utils/avatar";

/** The editable slice of a student, as the admin student APIs return it. */
export type EditableStudent = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  avatar: string | null;
  status: "pending" | "approved";
  batches: { id: string; name: string | null }[];
};

type FormValues = { full_name: string; phone: string; email: string; batchIds: string[] };

/** PATCH /api/students/[id]; returns the parsed body or throws the API error. */
export async function patchStudent(id: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/students/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Update failed");
  return data;
}

/**
 * Admin "Edit details" dialog (F19): picture, name, phone, email and batches. Works for
 * pending requests too, where it also offers "Save & approve". Render with
 * `key={student?.id}` so each student starts from fresh values.
 */
export function StudentEditModal({
  student,
  open,
  onClose,
  onSaved,
}: {
  student: EditableStudent | null;
  open: boolean;
  onClose: () => void;
  onSaved: (updated: EditableStudent) => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  // Initial values come from props; callers remount this per student via `key`.
  const [avatar, setAvatar] = useState<string | null>(student?.avatar ?? null);
  const [batchOptions, setBatchOptions] = useState<{ value: string; label: string }[]>([]);
  const [saving, setSaving] = useState<"save" | "approve" | null>(null);
  const isDesktop = Grid.useBreakpoint().md ?? true;

  useEffect(() => {
    if (!open || batchOptions.length > 0) return;
    (async () => {
      const res = await fetch("/api/batches");
      if (res.ok) {
        const rows: { id: string; name: string }[] = await res.json();
        setBatchOptions(rows.map((b) => ({ value: b.id, label: b.name })));
      }
    })();
  }, [open, batchOptions.length]);

  const submit = async (approve: boolean) => {
    if (!student) return;
    const values = await form.validateFields();
    setSaving(approve ? "approve" : "save");
    try {
      await patchStudent(student.id, {
        full_name: values.full_name,
        phone: values.phone,
        email: values.email,
        batchIds: values.batchIds,
        avatar,
        ...(approve ? { status: "approved" } : {}),
      });
      const names = new Map(batchOptions.map((o) => [o.value, o.label]));
      onSaved({
        ...student,
        full_name: values.full_name.trim(),
        phone: values.phone,
        email: values.email.trim().toLowerCase(),
        avatar,
        status: approve ? "approved" : student.status,
        batches: values.batchIds.map((id) => ({
          id,
          name: names.get(id) ?? student.batches.find((b) => b.id === id)?.name ?? null,
        })),
      });
      message.success(approve ? "Saved and approved." : "Student details saved.");
      onClose();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(null);
    }
  };

  const pending = student?.status === "pending";

  return (
    <Modal
      open={open}
      title={pending ? "Review registration request" : "Edit student details"}
      onCancel={onClose}
      destroyOnHidden
      width={isDesktop ? 520 : "calc(100vw - 16px)"}
      style={isDesktop ? undefined : { top: 8, maxWidth: "none", paddingBottom: 8 }}
      footer={
        isDesktop ? (
          <Space wrap>
            <Button onClick={onClose}>Cancel</Button>
            <Button type={pending ? "default" : "primary"} loading={saving === "save"} onClick={() => submit(false)}>
              Save
            </Button>
            {pending && (
              <Button type="primary" loading={saving === "approve"} onClick={() => submit(true)}>
                Save &amp; approve
              </Button>
            )}
          </Space>
        ) : (
          <Space direction="vertical" style={{ width: "100%" }}>
            {pending && (
              <Button block size="large" type="primary" loading={saving === "approve"} onClick={() => submit(true)}>
                Save &amp; approve
              </Button>
            )}
            <Button
              block
              size="large"
              type={pending ? "default" : "primary"}
              loading={saving === "save"}
              onClick={() => submit(false)}
            >
              Save
            </Button>
            <Button block onClick={onClose}>
              Cancel
            </Button>
          </Space>
        )
      }
    >
      <Space align="center" size={16} style={{ marginBottom: 16 }}>
        <Avatar size={72} src={avatar ?? undefined} icon={<UserOutlined />} />
        <Space direction="vertical" size={4}>
          <Upload
            accept="image/*"
            showUploadList={false}
            beforeUpload={async (file) => {
              try {
                setAvatar(await fileToAvatarDataUrl(file));
              } catch (err) {
                message.error(err instanceof Error ? err.message : "That image could not be used.");
              }
              return false;
            }}
          >
            <Button size="small" icon={<CameraOutlined />}>
              {avatar ? "Change picture" : "Add picture"}
            </Button>
          </Upload>
          {avatar && (
            <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => setAvatar(null)}>
              Remove
            </Button>
          )}
        </Space>
      </Space>

      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{
          full_name: student?.full_name ?? "",
          phone: student?.phone ?? "",
          email: student?.email ?? "",
          batchIds: student?.batches.map((b) => b.id) ?? [],
        }}
      >
        <Form.Item name="full_name" label="Name" rules={[{ required: true, whitespace: true, message: "Enter a name" }]}>
          <Input />
        </Form.Item>
        <Form.Item
          name="phone"
          label="Phone"
          rules={[
            { required: true, message: "Enter a phone number" },
            { pattern: /^\+?[0-9\s\-()]{10,20}$/, message: "Enter a valid phone number" },
          ]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="email" label="Email" rules={[{ required: true, type: "email", message: "Enter a valid email" }]}>
          <Input />
        </Form.Item>
        <Form.Item name="batchIds" label="Batches" rules={[{ required: true, type: "array", min: 1, message: "Pick at least one batch" }]}>
          <Select mode="multiple" options={batchOptions} optionFilterProp="label" placeholder="Select batches" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** Admin "Set password" dialog (F19). */
export function SetPasswordModal({
  student,
  open,
  onClose,
}: {
  student: { id: string; full_name: string | null } | null;
  open: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ password: string; confirm: string }>();
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!student) return;
    const { password } = await form.validateFields();
    setSaving(true);
    try {
      await patchStudent(student.id, { password });
      message.success("Password updated.");
      form.resetFields();
      onClose();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`Set password${student?.full_name ? ` for ${student.full_name}` : ""}`}
      okText="Update password"
      confirmLoading={saving}
      onOk={submit}
      onCancel={() => {
        form.resetFields();
        onClose();
      }}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item
          name="password"
          label="New password"
          rules={[{ required: true, min: 6, message: "At least 6 characters" }]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="Confirm password"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Repeat the password" },
            ({ getFieldValue }) => ({
              validator: (_, v) =>
                v === getFieldValue("password")
                  ? Promise.resolve()
                  : Promise.reject(new Error("Passwords don't match")),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
