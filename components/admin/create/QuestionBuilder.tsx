"use client";

import { useRef, useState } from "react";
import type { UploadFile } from "antd";
import {
  App,
  Button,
  Card,
  Empty,
  Flex,
  Input,
  InputNumber,
  Progress,
  Space,
  Tag,
  Typography,
  theme,
} from "antd";
import {
  CameraOutlined,
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  FormOutlined,
  CloseOutlined,
  PlusOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { DIFFICULTY_COLORS } from "@/utils/constants";
import { QuestionEditorModal, OPTION_KEYS } from "@/components/admin/QuestionEditorModal";
import { QuestionContent } from "@/components/QuestionContent";
import { CameraCapture } from "@/components/admin/CameraCapture";
import { PhotoSourcePicker } from "@/components/admin/PhotoSourcePicker";
import { ChoiceCard, ChoiceGrid } from "./CreateWizard";

const { Text, Title } = Typography;

export type BuilderQuestion = {
  uid: string;
  text: string;
  options: { key: string; text: string }[];
  correctOptionKey: string;
  explanation?: string;
  difficulty?: string;
  /** From photo extraction (D51): was the answer marked in the photo? Client-only hint. */
  answerFromImage?: boolean;
};

let counter = 0;
const nextUid = () => `q_${Date.now()}_${counter++}`;

const blankQuestion = (): BuilderQuestion => ({
  uid: nextUid(),
  text: "",
  options: OPTION_KEYS.map((k) => ({ key: k, text: "" })),
  correctOptionKey: "A",
  explanation: "",
});

/**
 * "Add questions" step shared by the test and homework wizards. Two ways in:
 * AI from a photo (drafts land in "Check these" until kept) or writing one by hand
 * (ready immediately). Only `ready` questions are saved by the caller.
 */
export function QuestionBuilder({
  ready,
  onReadyChange,
  pending,
  onPendingChange,
  target,
  itemNoun,
}: {
  ready: BuilderQuestion[];
  onReadyChange: (q: BuilderQuestion[]) => void;
  pending: BuilderQuestion[];
  onPendingChange: (q: BuilderQuestion[]) => void;
  target?: number;
  itemNoun: "test" | "homework";
}) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const [showAi, setShowAi] = useState(false);
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [count, setCount] = useState(() =>
    Math.max(1, Math.min(20, (target ?? 5) - ready.length || 5))
  );
  const [focus, setFocus] = useState("");
  const [generating, setGenerating] = useState(false);
  const [editing, setEditing] = useState<{ q: BuilderQuestion; from: "new" | "pending" | "ready" } | null>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  // Photo sources (D49): native camera on phones, in-app camera on computers, or files.
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const addPhotos = (list: File[]) => {
    const images = list.filter((f) => f.type.startsWith("image/"));
    if (images.length < list.length) message.warning("Only image files can be used.");
    if (images.length === 0) return;
    setFiles((prev) => [
      ...prev,
      ...images.map(
        (file, i): UploadFile => ({
          uid: `${Date.now()}-${i}-${Math.random().toString(36).slice(2)}`,
          name: file.name,
          status: "done",
          originFileObj: file as UploadFile["originFileObj"],
          thumbUrl: URL.createObjectURL(file),
        })
      ),
    ]);
  };

  const takePhoto = () => {
    // Phones/tablets: open the camera app directly. Computers ignore `capture`, so
    // they get the in-app camera window instead.
    if (window.matchMedia?.("(pointer: coarse)").matches) cameraInputRef.current?.click();
    else setCameraOpen(true);
  };

  const generate = async () => {
    if (files.length === 0 && !focus.trim()) {
      message.warning("Add a photo or write what questions you want.");
      return;
    }
    setGenerating(true);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append("images", (f.originFileObj ?? f) as File));
      fd.append("count", String(count));
      fd.append("extraPrompt", focus.trim());
      // Don't repeat what's already in this test/homework.
      fd.append("avoid", JSON.stringify([...ready, ...pending].map((q) => q.text).slice(-40)));
      const res = await fetch("/api/generate", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't make questions. Please try again.");
      const incoming: BuilderQuestion[] = (data.questions ?? []).map(
        (q: Omit<BuilderQuestion, "uid">) => ({ ...q, uid: nextUid() })
      );
      if (incoming.length === 0) {
        message.warning("No questions came back. Try a clearer photo or try again.");
        return;
      }
      onPendingChange([...pending, ...incoming]);
      setFiles([]);
      setShowAi(false);
      message.success(`${incoming.length} question(s) ready to check.`);
      setTimeout(() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Couldn't make questions.");
    } finally {
      setGenerating(false);
    }
  };

  const keep = (q: BuilderQuestion) => {
    onReadyChange([...ready, q]);
    onPendingChange(pending.filter((p) => p.uid !== q.uid));
  };
  const keepAll = () => {
    onReadyChange([...ready, ...pending]);
    onPendingChange([]);
  };

  const saveEdit = (q: BuilderQuestion) => {
    if (!editing) return;
    if (editing.from === "new") onReadyChange([...ready, q]);
    else if (editing.from === "ready") onReadyChange(ready.map((r) => (r.uid === q.uid ? q : r)));
    else {
      // Editing an AI draft counts as checking it — it moves to the ready list.
      onReadyChange([...ready, q]);
      onPendingChange(pending.filter((p) => p.uid !== q.uid));
    }
    setEditing(null);
  };

  const pct = target ? Math.min(100, Math.round((ready.length / target) * 100)) : 0;

  return (
    <>
      {/* Progress */}
      <Card styles={{ body: { padding: 16 } }} style={{ marginBottom: 16 }}>
        <Flex justify="space-between" align="baseline" wrap gap={4}>
          <Text strong style={{ fontSize: 16 }}>
            {target ? `${ready.length} of ${target} questions ready` : `${ready.length} question${ready.length === 1 ? "" : "s"} ready`}
          </Text>
          {pending.length > 0 && <Tag color="gold">{pending.length} to check</Tag>}
        </Flex>
        {target ? (
          <Progress
            percent={pct}
            showInfo={false}
            status={ready.length >= target ? "success" : "active"}
            style={{ marginBottom: 0 }}
          />
        ) : null}
      </Card>

      {/* How to add */}
      <Title level={5} style={{ marginTop: 0 }}>
        Add questions
      </Title>
      <ChoiceGrid>
        <ChoiceCard
          icon={<CameraOutlined />}
          title="Make questions with AI"
          description="From a photo of notes or a question paper, or just describe what you need."
          selected={showAi}
          onClick={() => setShowAi((v) => !v)}
        />
        <ChoiceCard
          icon={<FormOutlined />}
          title="Write a question"
          description="Type the question, 4 options and pick the right answer."
          onClick={() => setEditing({ q: blankQuestion(), from: "new" })}
          accent="#16a34a"
        />
      </ChoiceGrid>

      {showAi && (
        <Card style={{ marginTop: 12 }} styles={{ body: { padding: 16 } }}>
          <Text strong style={{ display: "block", marginBottom: 8 }}>
            Photos <Text type="secondary">(optional)</Text>
          </Text>
          {/* Photo area: an empty-state placeholder, then a thumbnail grid with an
              "Add photo" tile. The whole area is also a drop zone on computers. */}
          <div
            className={`qb-photos${dragOver ? " is-over" : ""}${files.length ? " has-photos" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(e) => {
              // Ignore leaving into a child element (prevents flicker).
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addPhotos(Array.from(e.dataTransfer.files));
            }}
          >
            {files.length === 0 ? (
              <div className="qb-photo-empty">
                <span className="qb-photo-empty-icon" aria-hidden>
                  <CameraOutlined />
                </span>
                <Text strong style={{ fontSize: 16 }}>
                  Add photos of notes or a question paper
                </Text>
                <Text type="secondary" style={{ maxWidth: 360 }}>
                  Clear, well-lit photos work best. Or skip photos and just describe the questions below.
                </Text>
                <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => setPickerOpen(true)}>
                  Add photo
                </Button>
                <Text type="secondary" className="qb-drop-hint" style={{ fontSize: 12 }}>
                  or drag &amp; drop photos here
                </Text>
              </div>
            ) : (
              <div className="qb-photo-grid">
                {files.map((f, i) => (
                  <div key={f.uid} className="qb-photo-tile">
                    {/* Local blob preview of the picked photo. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.thumbUrl} alt={`Photo ${i + 1}`} />
                    <span className="qb-photo-num">{i + 1}</span>
                    <button
                      type="button"
                      className="qb-photo-remove"
                      aria-label={`Remove photo ${i + 1}`}
                      onClick={() => {
                        if (f.thumbUrl?.startsWith("blob:")) URL.revokeObjectURL(f.thumbUrl);
                        setFiles((prev) => prev.filter((x) => x.uid !== f.uid));
                      }}
                    >
                      <CloseOutlined />
                    </button>
                  </div>
                ))}
                <button type="button" className="qb-photo-add tap" onClick={() => setPickerOpen(true)}>
                  <PlusOutlined />
                  <span>Add photo</span>
                </button>
              </div>
            )}
          </div>
          {files.length > 0 && (
            <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12.5 }}>
              {files.length} photo{files.length === 1 ? "" : "s"} · the AI reads them all together
            </Text>
          )}
          <PhotoSourcePicker
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            onTake={takePhoto}
            onUpload={() => fileInputRef.current?.click()}
          />
          {/* Hidden pickers: rear camera (phones) and multi-select files. */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              addPhotos(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              addPhotos(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <CameraCapture
            open={cameraOpen}
            onClose={() => setCameraOpen(false)}
            onCapture={(file) => addPhotos([file])}
            onUploadInstead={() => fileInputRef.current?.click()}
          />
          <div style={{ marginTop: 16 }}>
            <Text strong>Instructions for the AI</Text>
            <Input.TextArea
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              maxLength={2000}
              showCount
              autoSize={{ minRows: 4, maxRows: 10 }}
              placeholder={
                "Write everything the AI should know, e.g.\n" +
                "• SSC GD level, in Hindi, medium difficulty\n" +
                "• Topic: Indian rivers — origin and tributaries\n" +
                "• The photo is a question paper — copy the questions as they are"
              }
              style={{ marginTop: 6 }}
            />
          </div>
          <div style={{ marginTop: 12, maxWidth: 200 }}>
            <Text>How many questions?</Text>
            <InputNumber
              min={1}
              max={30}
              value={count}
              onChange={(v) => setCount(v ?? 1)}
              style={{ width: "100%", marginTop: 4 }}
            />
          </div>
          <Button
            type="primary"
            block
            size="large"
            icon={<ThunderboltOutlined />}
            loading={generating}
            onClick={generate}
            style={{ marginTop: 16 }}
          >
            {generating ? (files.length ? "Reading the photo…" : "Writing questions…") : "Make questions"}
          </Button>
        </Card>
      )}

      {/* AI drafts to check */}
      <div ref={reviewRef} />
      {pending.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <Flex justify="space-between" align="center" wrap gap={8} style={{ marginBottom: 8 }}>
            <div>
              <Title level={5} style={{ margin: 0 }}>
                Check these ({pending.length})
              </Title>
              <Text type="secondary" style={{ fontSize: 13 }}>
                AI drafts — keep the good ones. The correct answer is marked in green.
              </Text>
            </div>
            <Button icon={<CheckOutlined />} onClick={keepAll}>
              Keep all
            </Button>
          </Flex>
          <Space direction="vertical" size="middle" style={{ width: "100%" }}>
            {pending.map((q) => (
              <QuestionCard
                key={q.uid}
                q={q}
                tone={token.colorWarningBorder}
                actions={
                  <>
                    <Button type="primary" icon={<CheckOutlined />} onClick={() => keep(q)}>
                      Keep
                    </Button>
                    <Button icon={<EditOutlined />} onClick={() => setEditing({ q, from: "pending" })}>
                      Edit
                    </Button>
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => onPendingChange(pending.filter((p) => p.uid !== q.uid))}
                    >
                      Remove
                    </Button>
                  </>
                }
              />
            ))}
          </Space>
        </div>
      )}

      {/* Ready */}
      <div style={{ marginTop: 24 }}>
        <Title level={5} style={{ marginTop: 0 }}>
          Ready questions ({ready.length})
        </Title>
        {ready.length === 0 ? (
          <Card>
            <Empty description={`No questions yet — use one of the options above to add questions to this ${itemNoun}.`} />
          </Card>
        ) : (
          <Space direction="vertical" size="middle" style={{ width: "100%" }}>
            {ready.map((q, i) => (
              <QuestionCard
                key={q.uid}
                q={q}
                number={i + 1}
                actions={
                  <>
                    <Button size="small" icon={<EditOutlined />} onClick={() => setEditing({ q, from: "ready" })}>
                      Edit
                    </Button>
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => onReadyChange(ready.filter((r) => r.uid !== q.uid))}
                    >
                      Remove
                    </Button>
                  </>
                }
              />
            ))}
          </Space>
        )}
      </div>

      {editing && (
        <QuestionEditorModal
          key={editing.q.uid}
          question={editing.q}
          isNew={editing.from === "new"}
          itemNoun={itemNoun}
          onCancel={() => setEditing(null)}
          onSave={saveEdit}
        />
      )}
    </>
  );
}

function QuestionCard({
  q,
  number,
  actions,
  tone,
}: {
  q: BuilderQuestion;
  number?: number;
  actions: React.ReactNode;
  tone?: string;
}) {
  const { token } = theme.useToken();
  return (
    <Card size="small" style={tone ? { borderColor: tone } : undefined} styles={{ body: { padding: 14 } }}>
      <Flex justify="space-between" gap={8} align="flex-start">
        <div style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>
          {number != null && <Text strong>{number}. </Text>}
          <QuestionContent value={q.text} style={{ display: number != null ? "inline" : undefined, fontWeight: 600 }} />
        </div>
        <Flex gap={4} wrap justify="flex-end">
          {q.answerFromImage === false && (
            <Tag color="orange" style={{ marginInlineEnd: 0 }} title="The AI worked this answer out — please verify">
              Check answer
            </Tag>
          )}
          {q.answerFromImage === true && (
            <Tag color="green" style={{ marginInlineEnd: 0 }}>
              Answer from photo
            </Tag>
          )}
          {q.difficulty && (
            <Tag color={DIFFICULTY_COLORS[q.difficulty] ?? "default"} style={{ marginInlineEnd: 0 }}>
              {q.difficulty}
            </Tag>
          )}
        </Flex>
      </Flex>
      <div style={{ display: "grid", gap: 4, margin: "10px 0" }}>
        {q.options.map((o) => {
          const right = o.key === q.correctOptionKey;
          return (
            <div
              key={o.key}
              style={{
                display: "flex",
                gap: 8,
                alignItems: "baseline",
                padding: "4px 8px",
                borderRadius: 8,
                background: right ? token.colorSuccessBg : undefined,
                color: right ? token.colorSuccessText : undefined,
                fontWeight: right ? 600 : undefined,
              }}
            >
              <span style={{ flexShrink: 0 }}>{o.key}.</span>
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{o.text}</span>
              {right && <CheckOutlined style={{ marginLeft: "auto" }} />}
            </div>
          );
        })}
      </div>
      <Space wrap>{actions}</Space>
    </Card>
  );
}

/** The API shape of a question (drops the client-only `uid`). */
export function toQuestionPayload(q: BuilderQuestion) {
  return {
    text: q.text,
    options: q.options,
    correctOptionKey: q.correctOptionKey,
    explanation: q.explanation,
    difficulty: q.difficulty,
  };
}
