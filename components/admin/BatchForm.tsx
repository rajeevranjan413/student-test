"use client";

import { Button, Flex, Form, Input, type FormInstance } from "antd";

export type BatchFormValues = {
  name: string;
  start_time: string;
  end_time: string;
  description?: string;
  exam_level?: string;
};

/**
 * The batch create/edit form (F22): name, class timings, exam level and description.
 * Shared by `/admin/batches/new` and `/admin/batches/[id]/edit` so both stay in sync.
 * Required fields match the API (name + both times); end-after-start is a client-side
 * sanity check only.
 */
export function BatchForm({
  form,
  onFinish,
  saving,
  submitLabel,
  onCancel,
}: {
  form: FormInstance<BatchFormValues>;
  onFinish: (values: BatchFormValues) => void;
  saving: boolean;
  submitLabel: string;
  onCancel: () => void;
}) {
  return (
    <Form form={form} layout="vertical" onFinish={onFinish} requiredMark="optional">
      <Form.Item
        name="name"
        label="Batch name"
        rules={[{ required: true, whitespace: true, message: "Enter a batch name" }]}
      >
        <Input size="large" placeholder="e.g. SSC CGL — Morning" maxLength={120} />
      </Form.Item>
      <Flex gap={16} wrap>
        <Form.Item
          name="start_time"
          label="Class starts"
          rules={[{ required: true, message: "Enter a start time" }]}
          style={{ flex: "1 1 160px" }}
        >
          <Input size="large" type="time" />
        </Form.Item>
        <Form.Item
          name="end_time"
          label="Class ends"
          dependencies={["start_time"]}
          rules={[
            { required: true, message: "Enter an end time" },
            ({ getFieldValue }) => ({
              validator: (_, v: string) => {
                const start: string | undefined = getFieldValue("start_time");
                return !v || !start || v > start
                  ? Promise.resolve()
                  : Promise.reject(new Error("End time must be after the start time"));
              },
            }),
          ]}
          style={{ flex: "1 1 160px" }}
        >
          <Input size="large" type="time" />
        </Form.Item>
      </Flex>
      <Form.Item name="exam_level" label="Exam / course">
        <Input placeholder="e.g. SSC, Railway, Bihar Police" maxLength={120} />
      </Form.Item>
      <Form.Item name="description" label="Description">
        <Input.TextArea rows={3} placeholder="Anything students or staff should know" maxLength={1000} showCount />
      </Form.Item>
      <Flex gap={8} justify="flex-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={saving}>
          {submitLabel}
        </Button>
      </Flex>
    </Form>
  );
}
