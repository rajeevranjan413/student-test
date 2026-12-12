"use client";

import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Card, Empty, Flex, Input, Tag, Typography } from "antd";
import {
  DownloadOutlined,
  EyeOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  formatFileSize,
  isImageMime,
  type StudyMaterial,
  type Subject,
} from "@/utils/studyMaterial";
import { ListSkeleton, LoadError, StudentPageHeader } from "@/components/student/ui";
import { shortDate } from "@/utils/studentTime";

const { Text, Paragraph } = Typography;

/**
 * Student subject detail (F13 / F20): all notes filed under one subject folder,
 * searchable, titled with the subject's name. Notes come from
 * `GET /api/student/study-materials?subject=`, which re-checks the student is
 * enrolled in the subject's batch. Files open via the authorized signed-URL endpoint,
 * never a raw URL.
 */
export default function StudentSubjectNotesPage({
  params,
}: {
  params: Promise<{ subjectId: string }>;
}) {
  const { subjectId } = use(params);
  const router = useRouter();
  const { message } = App.useApp();
  const [rows, setRows] = useState<StudyMaterial[]>([]);
  const [subject, setSubject] = useState<Subject | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // The subject list is already enrollment-scoped; it supplies the folder name.
        const [notesRes, subjectsRes] = await Promise.all([
          fetch(`/api/student/study-materials?subject=${encodeURIComponent(subjectId)}`),
          fetch("/api/student/subjects"),
        ]);
        if (!notesRes.ok) {
          const body = await notesRes.json().catch(() => ({}));
          if (active) setError(body.error ?? "Failed to load notes.");
          return;
        }
        const notes = (await notesRes.json()) as StudyMaterial[];
        const subjects = subjectsRes.ok ? ((await subjectsRes.json()) as Subject[]) : [];
        if (!active) return;
        setRows(notes);
        setSubject(subjects.find((s) => s.id === subjectId) ?? null);
        setError(null);
      } catch {
        if (active) setError("Failed to load notes. Check your connection.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [subjectId, reloadKey]);

  const openFile = async (materialId: string, fileId: string, mode: "view" | "download") => {
    setOpening(`${fileId}:${mode}`);
    try {
      const res = await fetch(
        `/api/study-materials/${materialId}/download?mode=${mode}&file=${encodeURIComponent(fileId)}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || "Could not open the file");
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not open the file");
    } finally {
      setOpening(null);
    }
  };

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      q
        ? rows.filter(
            (m) =>
              m.title.toLowerCase().includes(q) ||
              (m.description ?? "").toLowerCase().includes(q) ||
              m.files.some((f) => f.file_name.toLowerCase().includes(q))
          )
        : rows,
    [rows, q]
  );

  return (
    <PageContainer max={960}>
      <StudentPageHeader
        title={subject?.name ?? "Notes"}
        subtitle={
          loading
            ? "Loading notes…"
            : `${rows.length} note${rows.length === 1 ? "" : "s"}${subject?.batch_name ? ` · ${subject.batch_name}` : ""}`
        }
      />

      {loading ? (
        <ListSkeleton rows={3} />
      ) : error ? (
        <LoadError
          message={error}
          onRetry={() => {
            setError(null);
            setLoading(true);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : rows.length === 0 ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No notes in this subject yet. Check back later."
          >
            <Button onClick={() => router.push("/student/study-material")}>All subjects</Button>
          </Empty>
        </Card>
      ) : (
        <>
          {rows.length > 3 && (
            <Input
              allowClear
              size="large"
              prefix={<SearchOutlined />}
              placeholder="Search notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ marginBottom: 16 }}
            />
          )}
          {visible.length === 0 ? (
            <Card>
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`No note matches "${query}".`} />
            </Card>
          ) : (
            <Flex vertical gap={12}>
              {visible.map((m) => (
                <Card key={m.id} styles={{ body: { padding: 16 } }}>
                  <Flex justify="space-between" align="baseline" gap={8} wrap>
                    <Text strong style={{ fontSize: 16 }}>
                      {m.title}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {shortDate(m.created_at)}
                    </Text>
                  </Flex>
                  {m.description ? (
                    <Paragraph
                      type="secondary"
                      style={{ fontSize: 13, marginTop: 6, marginBottom: 0, whiteSpace: "pre-line" }}
                      ellipsis={{ rows: 3, expandable: true, symbol: "more" }}
                    >
                      {m.description}
                    </Paragraph>
                  ) : null}

                  <Flex vertical gap={10} style={{ marginTop: 12 }}>
                    {m.files.length === 0 ? (
                      <Text type="secondary">No files in this note.</Text>
                    ) : (
                      m.files.map((f) => {
                        const image = isImageMime(f.mime_type);
                        return (
                          <Flex
                            key={f.id}
                            align="center"
                            gap={12}
                            style={{
                              padding: 10,
                              borderRadius: 12,
                              border: "1px solid var(--border)",
                            }}
                          >
                            <span
                              className="stu-tile"
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: 10,
                                fontSize: 18,
                                flexShrink: 0,
                                ["--a" as string]: image ? "#0ea5e9" : "#f43f5e",
                                ["--b" as string]: image ? "#06b6d4" : "#dc2626",
                              }}
                            >
                              {image ? <FileImageOutlined /> : <FilePdfOutlined />}
                            </span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <Text ellipsis style={{ display: "block" }}>
                                {f.file_name}
                              </Text>
                              <Flex gap={6} align="center">
                                <Tag color={image ? "blue" : "red"} style={{ marginInlineEnd: 0 }}>
                                  {image ? "Image" : "PDF"}
                                </Tag>
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                  {formatFileSize(f.file_size)}
                                </Text>
                              </Flex>
                            </div>
                            <Flex gap={6} style={{ flexShrink: 0 }}>
                              <Button
                                icon={<EyeOutlined />}
                                loading={opening === `${f.id}:view`}
                                onClick={() => openFile(m.id, f.id, "view")}
                              >
                                View
                              </Button>
                              <Button
                                type="primary"
                                icon={<DownloadOutlined />}
                                aria-label={`Download ${f.file_name}`}
                                loading={opening === `${f.id}:download`}
                                onClick={() => openFile(m.id, f.id, "download")}
                              />
                            </Flex>
                          </Flex>
                        );
                      })
                    )}
                  </Flex>
                </Card>
              ))}
            </Flex>
          )}
        </>
      )}
    </PageContainer>
  );
}
