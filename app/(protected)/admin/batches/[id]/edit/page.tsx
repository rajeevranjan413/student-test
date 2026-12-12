"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Card, Empty, Form, Skeleton } from "antd";
import { ArrowLeftOutlined, EditOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { BatchForm, type BatchFormValues } from "@/components/admin/BatchForm";
import { AdminPageHeader } from "@/components/admin/ui";
import { toTimeInputValue } from "@/utils/batch";

export default function EditBatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { message } = App.useApp();
  const [form] = Form.useForm<BatchFormValues>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/batches/${id}`);
        if (!res.ok) {
          setError(
            (await res.json().catch(() => ({}))).error ?? "Failed to load batch."
          );
          return;
        }
        const b = await res.json();
        form.setFieldsValue({
          name: b.name ?? "",
          start_time: toTimeInputValue(b.start_time),
          end_time: toTimeInputValue(b.end_time),
          description: b.description ?? "",
          exam_level: b.exam_level ?? "",
        });
      } catch {
        setError("Failed to load batch.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, form]);

  const onFinish = async (values: BatchFormValues) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/batches/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          start_time: values.start_time,
          end_time: values.end_time,
          description: values.description?.trim() || null,
          exam_level: values.exam_level?.trim() || null,
        }),
      });
      if (!res.ok)
        throw new Error(
          (await res.json().catch(() => ({}))).error ?? "Failed to save"
        );
      message.success("Batch updated.");
      router.push(`/admin/batches/${id}`);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to save batch.");
    } finally {
      setSaving(false);
    }
  };

  if (error)
    return (
      <PageContainer max={640}>
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => router.push("/admin/batches")}
          style={{ marginBottom: 16 }}
        >
          Back to batches
        </Button>
        <Card>
          <Empty description={error} />
        </Card>
      </PageContainer>
    );

  return (
    <PageContainer max={680}>
      <AdminPageHeader
        icon={<EditOutlined />}
        title="Edit batch"
        subtitle="Changes apply to everyone in this batch."
      />
      <Card>
        {/* The form stays mounted while loading so setFieldsValue has a target. */}
        {loading && <Skeleton active paragraph={{ rows: 6 }} />}
        <div style={{ display: loading ? "none" : undefined }}>
          <BatchForm
            form={form}
            onFinish={onFinish}
            saving={saving}
            submitLabel="Save changes"
            onCancel={() => router.push(`/admin/batches/${id}`)}
          />
        </div>
      </Card>
    </PageContainer>
  );
}
