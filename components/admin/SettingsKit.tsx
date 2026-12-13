"use client";

import type { CSSProperties, ReactNode } from "react";
import { Button, Card, Flex, Input, Space, Tag, Typography } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, SaveOutlined } from "@ant-design/icons";

const { Text, Paragraph } = Typography;

/**
 * Shared Settings building blocks (D50): every settings card has the same frame and
 * every photo list the same row, so the page reads as one consistent screen.
 */

export function SettingsCard({
  icon,
  title,
  description,
  dirty,
  count,
  children,
  footerLeft,
  onSave,
  saving,
  saveLabel = "Save",
  saveDisabled,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  dirty: boolean;
  /** e.g. "3/8" — shown at the top right. */
  count?: string;
  children: ReactNode;
  footerLeft?: ReactNode;
  onSave: () => void;
  saving: boolean;
  saveLabel?: string;
  saveDisabled?: boolean;
}) {
  return (
    <Card
      style={{ marginBottom: 16 }}
      title={
        <Space>
          {icon}
          {title}
        </Space>
      }
      extra={
        <Space>
          {dirty && <Tag color="gold" style={{ marginInlineEnd: 0 }}>Unsaved</Tag>}
          {count && <Text type="secondary">{count}</Text>}
        </Space>
      }
    >
      <Paragraph type="secondary" style={{ marginTop: 0 }}>
        {description}
      </Paragraph>
      {children}
      <Flex justify="space-between" align="center" gap={8} wrap style={{ marginTop: 16 }}>
        <Space wrap>{footerLeft}</Space>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          loading={saving}
          disabled={!dirty || saveDisabled}
          onClick={onSave}
        >
          {saveLabel}
        </Button>
      </Flex>
    </Card>
  );
}

const thumb: CSSProperties = {
  width: 88,
  height: 60,
  objectFit: "cover",
  borderRadius: 10,
  background: "rgba(0,0,0,0.05)",
  flex: "0 0 auto",
};

/** One photo in a settings list: thumbnail(s), description, reorder + remove. */
export function PhotoRow({
  src,
  extraThumb,
  alt,
  onAlt,
  tag,
  index,
  total,
  onMove,
  onRemove,
  thumbStyle,
}: {
  src: string | null | undefined;
  /** Optional second thumbnail (e.g. a banner's phone crop). */
  extraThumb?: ReactNode;
  alt: string;
  onAlt: (v: string) => void;
  tag?: ReactNode;
  index: number;
  total: number;
  onMove: (i: number, d: -1 | 1) => void;
  onRemove: () => void;
  thumbStyle?: CSSProperties;
}) {
  return (
    <Flex gap={10} align="center" wrap>
      <Flex gap={6} align="center">
        {/* Local blob / signed / bundled previews — plain <img> on purpose. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src ?? undefined} alt="" style={{ ...thumb, ...thumbStyle }} />
        {extraThumb}
      </Flex>
      <Input
        value={alt}
        maxLength={200}
        placeholder="Describe the photo (shown to screen readers)"
        onChange={(e) => onAlt(e.target.value)}
        suffix={tag}
        style={{ flex: "1 1 180px" }}
      />
      <Space size={2}>
        <Button type="text" icon={<ArrowUpOutlined />} aria-label="Move up" disabled={index === 0} onClick={() => onMove(index, -1)} />
        <Button
          type="text"
          icon={<ArrowDownOutlined />}
          aria-label="Move down"
          disabled={index === total - 1}
          onClick={() => onMove(index, 1)}
        />
        <Button type="text" danger icon={<DeleteOutlined />} aria-label="Remove photo" onClick={onRemove} />
      </Space>
    </Flex>
  );
}

/** Small tags used in photo rows. */
export const NewTag = () => (
  <Tag color="green" style={{ marginInlineEnd: 0 }}>
    New
  </Tag>
);
export const DefaultTag = () => <Tag style={{ marginInlineEnd: 0 }}>Default</Tag>;

/** Swap item i with its neighbour in direction d (no-op at the ends). */
export function moveItem<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** PUT /api/admin/settings; throws the API's error message on failure. */
export async function putSettings(body: unknown) {
  const res = await fetch("/api/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to save.");
}
