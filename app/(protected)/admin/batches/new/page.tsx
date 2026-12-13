"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { App, Breadcrumb, Card, Form } from "antd";
import { BookOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { BatchForm, type BatchFormValues } from "@/components/admin/BatchForm";
import { AdminPageHeader } from "@/components/admin/ui";

/** Create a batch (F2, antd since F22 — shares `BatchForm` with the edit page). */
export default function CreateBatchPage() {
  const router = useRouter();
  const { message } = App.useApp();
  const [form] = Form.useForm<BatchFormValues>();
  const [saving, setSaving] = useState(false);

  const onFinish = async (values: BatchFormValues) => {
    setSaving(true);
    try {
      const res = await fetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          start_time: values.start_time,
          end_time: values.end_time,
          description: values.description?.trim() || null,
          exam_level: values.exam_level?.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to create batch");
      message.success("Batch created.");
      router.push(data.id ? `/admin/batches/${data.id}` : "/admin/batches");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed to create batch");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageContainer max={680}>
      <Breadcrumb
        style={{ marginBottom: 12 }}
        items={[{ title: <Link href="/admin/batches">Batches</Link> }, { title: "New batch" }]}
      />
      <AdminPageHeader
        icon={<BookOutlined />}
        title="New batch"
        subtitle="Students pick batches when they register; you can enroll them later too."
      />
      <Card>
        <BatchForm
          form={form}
          onFinish={onFinish}
          saving={saving}
          submitLabel="Create batch"
          onCancel={() => router.push("/admin/batches")}
        />
      </Card>
    </PageContainer>
  );
}
