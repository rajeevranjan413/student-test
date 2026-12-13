"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { App, Breadcrumb, Card, Form, Skeleton } from "antd";
import { EditOutlined } from "@ant-design/icons";
import { DetailError } from "@/components/admin/detail";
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
  const [batchName, setBatchName] = useState("");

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
        setBatchName(b.name ?? "");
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
      <PageContainer max={680}>
        <DetailError
          title="Couldn't open this batch"
          message={error}
          onRetry={() => window.location.reload()}
          backHref="/admin/batches"
          backLabel="Back to batches"
        />
      </PageContainer>
    );

  return (
    <PageContainer max={680}>
      <Breadcrumb
        style={{ marginBottom: 12 }}
        items={[
          { title: <Link href="/admin/batches">Batches</Link> },
          { title: <Link href={`/admin/batches/${id}`}>{batchName || "Batch"}</Link> },
          { title: "Edit" },
        ]}
      />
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
