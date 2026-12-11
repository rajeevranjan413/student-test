"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { UploadFile } from "antd";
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
  Progress,
  Row,
  Select,
  Typography,
  Upload,
} from "antd";
import type { Dayjs } from "dayjs";
import { CheckOutlined, FilePdfOutlined, InboxOutlined, UnorderedListOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { formatBatchTiming } from "@/utils/batch";
import { ACCEPT_ATTR, MAX_FILE_BYTES, MAX_FILE_LABEL, MAX_FILES_PER_ITEM } from "@/utils/homework";
import { isAcceptedFile } from "@/utils/studyMaterial";
import { uploadFilesDirect } from "@/utils/uploadClient";
import {
  ChoiceCard,
  ChoiceGrid,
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

const { Title, Text } = Typography;
const { TextArea } = Input;

type Kind = "mcq" | "file";
type BatchOpt = { id: string; name: string; start_time: string | null; end_time: string | null };
type DetailsForm = {
  title: string;
  batchIds: string[];
  dueAt?: Dayjs | null;
  description?: string;
  totalQuestions?: number;
  marksPerQuestion?: number;
  negativeMarking?: number;
};

/**
 * Create Homework (F14) — a 3-step wizard matching the test wizard:
 *   1. Details — first WHAT KIND (questions vs a PDF/image), then name, batches, due
 *      date, instructions (+ optional marking for questions).
 *   2. Questions (shared QuestionBuilder) or Files (PDF/images uploaded straight to R2).
 *   3. Review & publish.
 */
export default function NewHomeworkPage() {
  const router = useRouter();
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<DetailsForm>();

  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<Kind>("mcq");
  const [batches, setBatches] = useState<BatchOpt[]>([]);
  const [ready, setReady] = useState<BuilderQuestion[]>([]);
  const [pending, setPending] = useState<BuilderQuestion[]>([]);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [mode, setMode] = useState<PublishMode>("published");
  const [saving, setSaving] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);

  const values = Form.useWatch([], form) as Partial<DetailsForm> | undefined;

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/batches");
        if (!res.ok) return;
        const data: BatchOpt[] = await res.json();
        setBatches(data);
        // Prefill the batch when arriving from a batch's homework view (D29).
        const preset = new URLSearchParams(window.location.search).get("batch");
        if (preset && data.some((b) => b.id === preset)) form.setFieldValue("batchIds", [preset]);
      } catch {
        /* empty state handles it */
      }
    })();
  }, [form]);

  const steps: WizardStep[] = [
    { title: "Details", hint: "Type, name and batches" },
    kind === "mcq"
      ? { title: "Questions", hint: "From a photo or written by you" }
      : { title: "Files", hint: "Add the PDF or images" },
    { title: "Review & publish", hint: "Check and send to students" },
  ];

  const goTo = (n: number) => {
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const pickedFiles = () =>
    fileList.map((f) => (f.originFileObj ?? f) as File | undefined).filter((f): f is File => !!f);

  const next = async () => {
    if (step === 0) {
      try {
        await form.validateFields(["title", "batchIds"]);
        goTo(1);
      } catch {
        /* inline errors */
      }
      return;
    }
    if (step === 1) {
      if (kind === "mcq") {
        if (ready.length === 0) {
          message.warning("Add at least one question first.");
          return;
        }
        if (pending.length) {
          modal.confirm({
            title: "Continue anyway?",
            content: `${pending.length} AI question(s) are still unchecked and won't be included.`,
            okText: "Continue",
            cancelText: "Keep editing",
            onOk: () => goTo(2),
          });
          return;
        }
      } else {
        const files = pickedFiles();
        if (files.length === 0) {
          message.warning("Add at least one PDF or image.");
          return;
        }
        for (const f of files) {
          if (!isAcceptedFile(f.type || "", f.name || "")) {
            message.error(`"${f.name}": only PDF or image files are allowed.`);
            return;
          }
          if (f.size > MAX_FILE_BYTES) {
            message.error(`"${f.name}" is too large (max ${MAX_FILE_LABEL}).`);
            return;
          }
        }
      }
      goTo(2);
      return;
    }
    await save();
  };

  const save = async () => {
    const v = form.getFieldsValue(true) as DetailsForm;
    const common = {
      title: v.title.trim(),
      batchIds: v.batchIds,
      description: v.description?.trim() || "",
      dueAt: v.dueAt ? v.dueAt.toISOString() : null,
      status: mode,
    };
    setSaving(true);
    try {
      let body: Record<string, unknown>;
      if (kind === "mcq") {
        body = {
          ...common,
          totalQuestions: ready.length,
          marksPerQuestion: v.marksPerQuestion ?? 1,
          negativeMarking: v.negativeMarking ?? 0,
          questions: ready.map(toQuestionPayload),
        };
      } else {
        // Bytes go straight to R2 under the first batch; the server copies to the rest.
        setUploadPercent(0);
        const uploaded = await uploadFilesDirect(
          "homework",
          { batchId: v.batchIds[0] },
          pickedFiles(),
          (frac) => setUploadPercent(Math.round(frac * 100))
        );
        body = { ...common, type: "file", files: uploaded };
      }
      const res = await fetch("/api/homework", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save homework");
      const n = data.count ?? 1;
      const suffix = n > 1 ? ` for ${n} batches` : "";
      message.success(mode === "draft" ? `Draft saved${suffix}.` : `Homework published${suffix}!`);
      router.push("/admin/homework");
      router.refresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed to save homework");
    } finally {
      setSaving(false);
      setUploadPercent(null);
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
  const fileCount = fileList.length;

  return (
    <PageContainer max={880}>
      <WizardHeader title="Create homework" steps={steps} current={step} />

      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ marksPerQuestion: 1, negativeMarking: 0 }}
      >
        {/* STEP 1 — DETAILS */}
        <div style={{ display: step === 0 ? undefined : "none" }}>
          <Title level={5} style={{ marginTop: 0 }}>
            What kind of homework?
          </Title>
          <ChoiceGrid>
            <ChoiceCard
              icon={<UnorderedListOutlined />}
              title="Questions (MCQ)"
              description="Students answer multiple-choice questions. Marks are calculated automatically."
              selected={kind === "mcq"}
              onClick={() => setKind("mcq")}
            />
            <ChoiceCard
              icon={<FilePdfOutlined />}
              title="Notes or worksheet (PDF / image)"
              description="Students open the file and tap “Mark as done” when finished."
              selected={kind === "file"}
              onClick={() => setKind("file")}
              accent="#ea580c"
            />
          </ChoiceGrid>

          <Card style={{ marginTop: 16 }}>
            <Form.Item
              name="title"
              label="Homework name"
              rules={[{ required: true, whitespace: true, message: "Give the homework a name" }]}
            >
              <Input size="large" placeholder="e.g. Chapter 3 — Practice set" maxLength={200} />
            </Form.Item>

            <Form.Item
              name="batchIds"
              label="Which batches get this homework?"
              extra="Pick one or more. Each batch gets its own copy."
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

            <Form.Item name="dueAt" label="Due by (optional)">
              <DatePicker
                size="large"
                showTime={{ format: "hh:mm A", use12Hours: true }}
                format="DD MMM YYYY, hh:mm A"
                inputReadOnly
                style={{ width: "100%" }}
              />
            </Form.Item>

            <Form.Item name="description" label="Instructions for students (optional)">
              <TextArea rows={3} maxLength={1000} placeholder="e.g. Solve all questions before Friday's class" />
            </Form.Item>

            {kind === "mcq" && (
              <Collapse
                size="small"
                items={[
                  {
                    key: "marks",
                    label: (
                      <span>
                        Marking <Text type="secondary">(optional)</Text>
                      </span>
                    ),
                    children: (
                      <Row gutter={16}>
                        <Col xs={24} sm={12}>
                          <Form.Item name="marksPerQuestion" label="Marks for a correct answer">
                            <InputNumber min={0} style={{ width: "100%" }} />
                          </Form.Item>
                        </Col>
                        <Col xs={24} sm={12}>
                          <Form.Item
                            name="negativeMarking"
                            label="Marks cut for a wrong answer"
                            extra="0 = no negative marking"
                          >
                            <InputNumber min={0} step={0.25} style={{ width: "100%" }} />
                          </Form.Item>
                        </Col>
                      </Row>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </div>
      </Form>

      {/* STEP 2 — QUESTIONS or FILES */}
      {step === 1 && kind === "mcq" && (
        <QuestionBuilder
          ready={ready}
          onReadyChange={setReady}
          pending={pending}
          onPendingChange={setPending}
          itemNoun="homework"
        />
      )}
      {step === 1 && kind === "file" && (
        <Card>
          <Upload.Dragger
            accept={ACCEPT_ATTR}
            multiple
            maxCount={MAX_FILES_PER_ITEM}
            listType="text"
            beforeUpload={() => false}
            fileList={fileList}
            onChange={({ fileList: fl }) => setFileList(fl)}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">Tap to add PDF or image files</p>
            <p className="ant-upload-hint">
              Up to {MAX_FILES_PER_ITEM} files, each up to {MAX_FILE_LABEL}.
            </p>
          </Upload.Dragger>
        </Card>
      )}

      {/* STEP 3 — REVIEW & PUBLISH */}
      {step === 2 && values && (
        <>
          <Card title="Summary" style={{ marginBottom: 16 }}>
            <Descriptions column={{ xs: 1, sm: 2 }} size="small">
              <Descriptions.Item label="Homework">{values.title}</Descriptions.Item>
              <Descriptions.Item label="Type">
                {kind === "mcq" ? "Questions (MCQ)" : "Notes / worksheet"}
              </Descriptions.Item>
              <Descriptions.Item label="Batches">{chosenBatches || "—"}</Descriptions.Item>
              <Descriptions.Item label="Due">
                {values.dueAt ? values.dueAt.format("DD MMM YYYY, hh:mm A") : "No due date"}
              </Descriptions.Item>
              <Descriptions.Item label={kind === "mcq" ? "Questions" : "Files"}>
                {kind === "mcq" ? ready.length : fileCount}
              </Descriptions.Item>
              {kind === "mcq" && (
                <Descriptions.Item label="Marking">
                  +{values.marksPerQuestion ?? 1} correct
                  {values.negativeMarking ? `, −${values.negativeMarking} wrong` : ", no negative"}
                </Descriptions.Item>
              )}
            </Descriptions>
          </Card>
          <PublishChoice
            value={mode}
            onChange={setMode}
            publishHint="Students in these batches see it right away and get notified."
          />
          {uploadPercent !== null && (
            <Progress percent={uploadPercent} status="active" style={{ marginTop: 16 }} />
          )}
        </>
      )}

      <WizardFooter
        onBack={step === 0 ? () => router.push("/admin/homework") : () => goTo(step - 1)}
        backLabel={step === 0 ? "Cancel" : "Back"}
        primaryLabel={
          step === 0
            ? kind === "mcq"
              ? "Next: add questions"
              : "Next: add files"
            : step === 1
              ? "Next: review"
              : mode === "draft"
                ? "Save draft"
                : "Publish homework"
        }
        primaryIcon={step === 2 ? <CheckOutlined /> : undefined}
        loading={saving}
        onPrimary={next}
        status={
          step === 1
            ? kind === "mcq"
              ? `${ready.length} question${ready.length === 1 ? "" : "s"} ready${pending.length ? ` · ${pending.length} to check` : ""}`
              : `${fileCount} file${fileCount === 1 ? "" : "s"} added`
            : uploadPercent !== null
              ? `Uploading… ${uploadPercent}%`
              : undefined
        }
      />
    </PageContainer>
  );
}
