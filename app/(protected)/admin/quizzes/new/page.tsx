"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  App,
  Card,
  Col,
  Collapse,
  DatePicker,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Typography,
} from "antd";
import type { Dayjs } from "dayjs";
import { CheckOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { formatBatchTiming } from "@/utils/batch";
import {
  PublishChoice,
  WizardFooter,
  WizardHeader,
  type PublishMode,
  type WizardStep,
} from "@/components/admin/create/CreateWizard";
import {
  QuestionBuilder,
  toQuestionPayload,
  type BuilderQuestion,
} from "@/components/admin/create/QuestionBuilder";

const { Text } = Typography;

type Batch = { id: string; name: string; start_time: string | null; end_time: string | null };

type DetailsForm = {
  title: string;
  batchIds: string[];
  scheduledAt: Dayjs;
  durationMinutes: number;
  totalQuestions: number;
  marksPerQuestion: number;
  negativeMarking: number;
  passingMarks?: number | null;
};

const STEPS: WizardStep[] = [
  { title: "Details", hint: "Name, batches and timing" },
  { title: "Questions", hint: "From a photo or written by you" },
  { title: "Review & publish", hint: "Check and send to students" },
];

const DETAIL_FIELDS = ["title", "batchIds", "scheduledAt", "durationMinutes", "totalQuestions"];

/** Create a test (F3) — a 3-step wizard: Details → Questions → Review & publish. */
export default function NewTestWizard() {
  const router = useRouter();
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<DetailsForm>();

  const [step, setStep] = useState(0);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [ready, setReady] = useState<BuilderQuestion[]>([]);
  const [pending, setPending] = useState<BuilderQuestion[]>([]);
  const [mode, setMode] = useState<PublishMode>("published");
  const [saving, setSaving] = useState(false);

  const values = Form.useWatch([], form) as Partial<DetailsForm> | undefined;

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/batches");
        if (!res.ok) return;
        const data: Batch[] = await res.json();
        setBatches(data);
        // Prefill the batch when arriving from a batch's test list (D29).
        const preset = new URLSearchParams(window.location.search).get("batch");
        if (preset && data.some((b) => b.id === preset)) form.setFieldValue("batchIds", [preset]);
      } catch {
        /* empty state handles it */
      }
    })();
  }, [form]);

  const goTo = (n: number) => {
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const totalMarks =
    (values?.totalQuestions ?? 0) * (values?.marksPerQuestion ?? 1);

  const next = async () => {
    if (step === 0) {
      try {
        await form.validateFields(DETAIL_FIELDS);
        goTo(1);
      } catch {
        /* field errors shown inline */
      }
      return;
    }
    if (step === 1) {
      const target = form.getFieldValue("totalQuestions") as number;
      if (ready.length === 0) {
        message.warning("Add at least one question first.");
        return;
      }
      const notes: string[] = [];
      if (pending.length) notes.push(`${pending.length} AI question(s) are still unchecked and won't be included.`);
      if (ready.length < target) notes.push(`You have ${ready.length} of the ${target} questions you planned.`);
      if (notes.length)
        modal.confirm({
          title: "Continue anyway?",
          content: notes.join(" "),
          okText: "Continue",
          cancelText: "Keep editing",
          onOk: () => goTo(2),
        });
      else goTo(2);
      return;
    }
    await save();
  };

  const save = async () => {
    const v = form.getFieldsValue(true) as DetailsForm;
    setSaving(true);
    try {
      const res = await fetch("/api/tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: v.title.trim(),
          batchIds: v.batchIds,
          scheduledAt: v.scheduledAt.toISOString(),
          durationMinutes: v.durationMinutes,
          totalQuestions: v.totalQuestions,
          marksPerQuestion: v.marksPerQuestion ?? 1,
          negativeMarking: v.negativeMarking ?? 0,
          passingMarks: v.passingMarks ?? null,
          status: mode,
          questions: ready.map(toQuestionPayload),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save the test");
      const n = data.count ?? 1;
      const suffix = n > 1 ? ` for ${n} batches` : "";
      message.success(mode === "draft" ? `Draft saved${suffix}.` : `Test published${suffix}!`);
      router.push("/admin/quizzes");
      router.refresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed to save the test");
    } finally {
      setSaving(false);
    }
  };

  const batchOptions = useMemo(
    () =>
      batches.map((b) => {
        const timing = formatBatchTiming(b.start_time, b.end_time);
        return { value: b.id, label: `${b.name}${timing ? ` (${timing})` : ""}` };
      }),
    [batches]
  );
  const chosenBatches = (values?.batchIds ?? [])
    .map((id) => batches.find((b) => b.id === id)?.name)
    .filter(Boolean)
    .join(", ");

  const target = values?.totalQuestions ?? 0;

  return (
    <PageContainer max={880}>
      <WizardHeader title="Create a test" steps={STEPS} current={step} />

      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ durationMinutes: 30, totalQuestions: 10, marksPerQuestion: 1, negativeMarking: 0 }}
      >
        {/* STEP 1 — DETAILS */}
        <div style={{ display: step === 0 ? undefined : "none" }}>
          <Card>
            <Form.Item
              name="title"
              label="Test name"
              rules={[{ required: true, whitespace: true, message: "Give the test a name" }]}
            >
              <Input size="large" placeholder="e.g. Newton's Laws — Weekly Test" />
            </Form.Item>

            <Form.Item
              name="batchIds"
              label="Which batches take this test?"
              extra="Pick one or more. Each batch gets its own copy of the test."
              rules={[{ required: true, message: "Choose at least one batch" }]}
            >
              <Select
                mode="multiple"
                size="large"
                allowClear
                placeholder={batches.length ? "Choose batches" : "No batches yet — create one first"}
                options={batchOptions}
                optionFilterProp="label"
              />
            </Form.Item>

            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="scheduledAt"
                  label="When does it open?"
                  extra="Students can start any time after this."
                  rules={[{ required: true, message: "Pick a date and time" }]}
                >
                  <DatePicker
                    size="large"
                    showTime={{ format: "hh:mm A", use12Hours: true }}
                    format="DD MMM YYYY, hh:mm A"
                    inputReadOnly
                    style={{ width: "100%" }}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={6}>
                <Form.Item
                  name="durationMinutes"
                  label="Time limit"
                  rules={[{ required: true, message: "Required" }]}
                >
                  <InputNumber size="large" min={1} max={600} addonAfter="min" style={{ width: "100%" }} />
                </Form.Item>
              </Col>
              <Col xs={12} md={6}>
                <Form.Item
                  name="totalQuestions"
                  label="Questions"
                  rules={[{ required: true, message: "Required" }]}
                >
                  <InputNumber size="large" min={1} max={200} style={{ width: "100%" }} />
                </Form.Item>
              </Col>
            </Row>

            <Collapse
              size="small"
              items={[
                {
                  key: "marks",
                  label: (
                    <span>
                      Marking <Text type="secondary">(optional) · total {totalMarks} marks</Text>
                    </span>
                  ),
                  children: (
                    <Row gutter={16}>
                      <Col xs={24} sm={8}>
                        <Form.Item name="marksPerQuestion" label="Marks for a correct answer">
                          <InputNumber min={0} style={{ width: "100%" }} />
                        </Form.Item>
                      </Col>
                      <Col xs={24} sm={8}>
                        <Form.Item
                          name="negativeMarking"
                          label="Marks cut for a wrong answer"
                          extra="0 = no negative marking"
                        >
                          <InputNumber min={0} step={0.25} style={{ width: "100%" }} />
                        </Form.Item>
                      </Col>
                      <Col xs={24} sm={8}>
                        <Form.Item name="passingMarks" label="Pass marks (optional)">
                          <InputNumber min={0} style={{ width: "100%" }} />
                        </Form.Item>
                      </Col>
                    </Row>
                  ),
                },
              ]}
            />
          </Card>
        </div>
      </Form>

      {/* STEP 2 — QUESTIONS */}
      {step === 1 && (
        <QuestionBuilder
          ready={ready}
          onReadyChange={setReady}
          pending={pending}
          onPendingChange={setPending}
          target={target}
          itemNoun="test"
        />
      )}

      {/* STEP 3 — REVIEW & PUBLISH */}
      {step === 2 && values && (
        <>
          <Card title="Summary" style={{ marginBottom: 16 }}>
            <Descriptions column={{ xs: 1, sm: 2 }} size="small">
              <Descriptions.Item label="Test">{values.title}</Descriptions.Item>
              <Descriptions.Item label="Batches">{chosenBatches || "—"}</Descriptions.Item>
              <Descriptions.Item label="Opens">
                {values.scheduledAt?.format("DD MMM YYYY, hh:mm A")}
              </Descriptions.Item>
              <Descriptions.Item label="Time limit">{values.durationMinutes} min</Descriptions.Item>
              <Descriptions.Item label="Questions">{ready.length}</Descriptions.Item>
              <Descriptions.Item label="Marking">
                +{values.marksPerQuestion ?? 1} correct
                {values.negativeMarking ? `, −${values.negativeMarking} wrong` : ", no negative"}
                {values.passingMarks != null ? ` · pass ${values.passingMarks}` : ""}
              </Descriptions.Item>
            </Descriptions>
          </Card>
          <PublishChoice
            value={mode}
            onChange={setMode}
            publishHint="Students in these batches get notified and can start when it opens."
          />
        </>
      )}

      <WizardFooter
        onBack={step === 0 ? () => router.push("/admin/quizzes") : () => goTo(step - 1)}
        backLabel={step === 0 ? "Cancel" : "Back"}
        primaryLabel={
          step === 0 ? "Next: add questions" : step === 1 ? "Next: review" : mode === "draft" ? "Save draft" : "Publish test"
        }
        primaryIcon={step === 2 ? <CheckOutlined /> : undefined}
        loading={saving}
        onPrimary={next}
        status={
          step === 1
            ? `${ready.length} of ${target} questions ready${pending.length ? ` · ${pending.length} to check` : ""}`
            : undefined
        }
      />
    </PageContainer>
  );
}
