"use client";

import { useState } from "react";
import { App, Button, Card, Empty, Flex, Input, Space, Tag, Typography, Upload } from "antd";
import type { UploadFile } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  GlobalOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { uploadFilesDirect } from "@/utils/uploadClient";
import { DEFAULT_GALLERY, DEFAULT_HERO, resizeForWeb, type SitePhoto } from "@/utils/siteImages";

const { Text, Paragraph } = Typography;

/**
 * Admin website-photo settings (F25): the public home page's two hero photos and its
 * gallery. Photos are resized in the browser, uploaded straight to R2 (`site` scope),
 * then saved via `PUT /api/admin/settings`, which revalidates the home page.
 */

/** A saved photo from the API (has a key + public preview URL). */
export type SavedSiteImage = { key: string; alt: string; w: number; h: number; url: string };

/** A photo in the editor: saved (key) or freshly picked (file). */
type Item = {
  id: string;
  alt: string;
  w: number;
  h: number;
  preview: string;
  key?: string;
  file?: File;
};

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const fromSaved = (s: SavedSiteImage): Item => ({ id: s.key, key: s.key, alt: s.alt, w: s.w, h: s.h, preview: s.url });
const ACCEPT = "image/png,image/jpeg,image/webp";

/** Upload every new file in `items` (one signing call), returning items with keys. */
async function uploadNew(items: Item[]): Promise<{ key: string; alt: string; w: number; h: number }[]> {
  const fresh = items.filter((i) => i.file);
  const keys = fresh.length ? await uploadFilesDirect("site", {}, fresh.map((i) => i.file as File)) : [];
  let n = 0;
  return items.map((i) => ({ key: i.key ?? keys[n++].key, alt: i.alt.trim(), w: i.w, h: i.h }));
}

async function putSettings(body: unknown) {
  const res = await fetch("/api/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to save.");
}

const thumb: React.CSSProperties = {
  width: 88,
  height: 66,
  objectFit: "cover",
  borderRadius: 10,
  background: "rgba(0,0,0,0.05)",
  flex: "0 0 auto",
};

// ---------------------------------------------------------------------------

type Slot = "main" | "inset";
const SLOT_INFO: Record<Slot, { label: string; hint: string; ratio: string }> = {
  main: { label: "Main photo", hint: "The large picture beside the headline (shown 4:3).", ratio: "4 / 3" },
  inset: { label: "Corner photo", hint: "The small overlapping picture (shown 16:10).", ratio: "16 / 10" },
};

export function SiteHeroCard({
  initial,
  onSaved,
}: {
  initial: { main: SavedSiteImage | null; inset: SavedSiteImage | null };
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [slots, setSlots] = useState<Record<Slot, Item | null>>({
    main: initial.main ? fromSaved(initial.main) : null,
    inset: initial.inset ? fromSaved(initial.inset) : null,
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const pick = async (slot: Slot, file: File) => {
    try {
      const r = await resizeForWeb(file);
      setSlots((s) => ({
        ...s,
        [slot]: { id: uid(), file: r.file, w: r.w, h: r.h, preview: URL.createObjectURL(r.file), alt: s[slot]?.alt ?? "" },
      }));
      setDirty(true);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "That image could not be used.");
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const order: Slot[] = ["main", "inset"];
      const present = order.filter((s) => slots[s]);
      const uploaded = await uploadNew(present.map((s) => slots[s] as Item));
      const body: Record<Slot, unknown> = { main: null, inset: null };
      present.forEach((s, i) => (body[s] = uploaded[i]));
      await putSettings({ siteHero: body });
      message.success("Website hero updated — it's live on the home page.");
      setDirty(false);
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      style={{ marginTop: 16 }}
      title={
        <Space>
          <GlobalOutlined />
          Website hero
        </Space>
      }
      extra={dirty ? <Tag color="gold">Unsaved</Tag> : null}
    >
      <Paragraph type="secondary" style={{ marginTop: 0 }}>
        The two photos at the top of your public home page. Use clear, bright photos with people in
        the middle; large photos are resized automatically.
      </Paragraph>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))" }}>
        {(["main", "inset"] as Slot[]).map((slot) => {
          const item = slots[slot];
          const fallback: SitePhoto = DEFAULT_HERO[slot];
          return (
            <div key={slot}>
              <Flex justify="space-between" align="baseline" gap={8}>
                <Text strong>{SLOT_INFO[slot].label}</Text>
                {item ? <Tag color="blue">Custom</Tag> : <Tag>Default</Tag>}
              </Flex>
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                {SLOT_INFO[slot].hint}
              </Text>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item?.preview ?? fallback.src}
                alt={item?.alt || fallback.alt}
                style={{
                  display: "block",
                  width: "100%",
                  aspectRatio: SLOT_INFO[slot].ratio,
                  objectFit: "cover",
                  borderRadius: 12,
                  margin: "8px 0",
                  background: "rgba(0,0,0,0.05)",
                  opacity: item ? 1 : 0.75,
                }}
              />
              {item && (
                <Input
                  value={item.alt}
                  maxLength={200}
                  placeholder="Describe the photo (for screen readers & search)"
                  onChange={(e) => {
                    setSlots((s) => ({ ...s, [slot]: { ...(s[slot] as Item), alt: e.target.value } }));
                    setDirty(true);
                  }}
                  style={{ marginBottom: 8 }}
                />
              )}
              <Flex gap={8} wrap>
                <Upload
                  accept={ACCEPT}
                  showUploadList={false}
                  fileList={[] as UploadFile[]}
                  beforeUpload={(file) => {
                    pick(slot, file as unknown as File);
                    return false;
                  }}
                >
                  <Button icon={<UploadOutlined />}>{item ? "Replace" : "Upload photo"}</Button>
                </Upload>
                {item && (
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => {
                      setSlots((s) => ({ ...s, [slot]: null }));
                      setDirty(true);
                    }}
                  >
                    Use default
                  </Button>
                )}
              </Flex>
            </div>
          );
        })}
      </div>
      <Flex justify="flex-end" style={{ marginTop: 16 }}>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
          Save hero
        </Button>
      </Flex>
    </Card>
  );
}

// ---------------------------------------------------------------------------

export function SiteGalleryCard({
  initial,
  max,
  onSaved,
}: {
  initial: SavedSiteImage[];
  max: number;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [items, setItems] = useState<Item[]>(() => initial.map(fromSaved));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(0);

  const update = (fn: (prev: Item[]) => Item[]) => {
    setItems(fn);
    setDirty(true);
  };

  const add = async (file: File) => {
    setProcessing((n) => n + 1);
    try {
      const r = await resizeForWeb(file);
      update((prev) =>
        prev.length >= max
          ? prev
          : [...prev, { id: uid(), file: r.file, w: r.w, h: r.h, preview: URL.createObjectURL(r.file), alt: "" }]
      );
    } catch (e) {
      message.error(e instanceof Error ? e.message : "That image could not be used.");
    } finally {
      setProcessing((n) => n - 1);
    }
  };

  const move = (i: number, d: -1 | 1) =>
    update((prev) => {
      const next = [...prev];
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const uploaded = await uploadNew(items);
      await putSettings({ siteGallery: uploaded });
      message.success(
        uploaded.length ? "Gallery updated — it's live on the home page." : "Gallery reset to the default photos."
      );
      setDirty(false);
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const full = items.length >= max;

  return (
    <Card
      style={{ marginTop: 16 }}
      title={
        <Space>
          <PictureOutlined />
          Website gallery
        </Space>
      }
      extra={
        <Space>
          {dirty && <Tag color="gold">Unsaved</Tag>}
          <Text type="secondary">
            {items.length}/{max}
          </Text>
        </Space>
      }
    >
      <Paragraph type="secondary" style={{ marginTop: 0 }}>
        The &ldquo;Life at the center&rdquo; photo wall on your home page, in this order. Any shape works —
        portrait and landscape photos mix well.
      </Paragraph>

      {items.length === 0 ? (
        <div>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No custom gallery — visitors see these default photos."
            style={{ margin: "8px 0 12px" }}
          />
          <Flex gap={8} wrap style={{ opacity: 0.7 }}>
            {DEFAULT_GALLERY.map((g) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={g.src} src={g.src} alt={g.alt} style={{ ...thumb, width: 64, height: 48 }} />
            ))}
          </Flex>
        </div>
      ) : (
        <Flex vertical gap={10}>
          {items.map((it, i) => (
            <Flex key={it.id} gap={10} align="center" wrap>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.preview} alt={it.alt} style={thumb} />
              <Input
                value={it.alt}
                maxLength={200}
                placeholder="Caption / description"
                onChange={(e) => update((prev) => prev.map((x) => (x.id === it.id ? { ...x, alt: e.target.value } : x)))}
                suffix={it.file ? <Tag color="green" style={{ marginInlineEnd: 0 }}>new</Tag> : null}
                style={{ flex: "1 1 180px" }}
              />
              <Space size={2}>
                <Button type="text" icon={<ArrowUpOutlined />} aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                <Button
                  type="text"
                  icon={<ArrowDownOutlined />}
                  aria-label="Move down"
                  disabled={i === items.length - 1}
                  onClick={() => move(i, 1)}
                />
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  aria-label="Remove photo"
                  onClick={() => update((prev) => prev.filter((x) => x.id !== it.id))}
                />
              </Space>
            </Flex>
          ))}
        </Flex>
      )}

      <Flex justify="space-between" gap={8} wrap style={{ marginTop: 16 }}>
        <Space wrap>
          <Upload
            accept={ACCEPT}
            multiple
            showUploadList={false}
            fileList={[] as UploadFile[]}
            beforeUpload={(file) => {
              if (full) {
                message.warning(`The gallery holds up to ${max} photos.`);
                return Upload.LIST_IGNORE;
              }
              add(file as unknown as File);
              return false;
            }}
          >
            <Button icon={<PlusOutlined />} disabled={full} loading={processing > 0}>
              Add photos
            </Button>
          </Upload>
          {items.length > 0 && (
            <Button icon={<ReloadOutlined />} onClick={() => update(() => [])}>
              Reset to default gallery
            </Button>
          )}
        </Space>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || processing > 0} onClick={save}>
          Save gallery
        </Button>
      </Flex>
    </Card>
  );
}
