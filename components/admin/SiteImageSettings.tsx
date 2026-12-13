"use client";

import { useEffect, useState } from "react";
import { App, Button, Flex, Input, Tag, Typography, Upload } from "antd";
import type { UploadFile } from "antd";
import {
  DeleteOutlined,
  GlobalOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  StopOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { uploadFilesDirect } from "@/utils/uploadClient";
import {
  DEFAULT_GALLERY,
  DEFAULT_HERO,
  PLACEHOLDER_PHOTO,
  isBundledKey,
  resizeForWeb,
} from "@/utils/siteImages";
import { ImageCropper, imageAspect, type CropShape } from "./ImageCropper";
import { DefaultTag, NewTag, PhotoRow, SettingsCard, moveItem, putSettings } from "./SettingsKit";

const { Text } = Typography;

/**
 * Admin website-photo settings (F25 + D47/D48/D50): the public home page's two hero
 * photos and its gallery, built on the shared SettingsCard / PhotoRow. Bundled defaults
 * are ordinary, removable entries; a removed slot or empty gallery shows a placeholder.
 * Hero photos whose aspect ratio doesn't match the slot open the crop window. New
 * photos upload straight to R2 (`site` scope), then save via `PUT /api/admin/settings`,
 * which revalidates the home page.
 */

/** A saved photo from the API (has a key + preview URL; key may be a bundled path). */
export type SavedSiteImage = { key: string; alt: string; w: number; h: number; url: string };
export type SavedHeroSlot = SavedSiteImage | { removed: true } | null;
export type SavedGallery = { custom: boolean; items: SavedSiteImage[] };

/** A photo in the editor: saved (key) or freshly picked (file). */
type Item = { id: string; alt: string; w: number; h: number; preview: string; key?: string; file?: File };

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const fromSaved = (s: SavedSiteImage): Item => ({ id: s.key, key: s.key, alt: s.alt, w: s.w, h: s.h, preview: s.url });
const isRemovedSlot = (s: SavedHeroSlot): s is { removed: true } => !!s && "removed" in s;
const ACCEPT = "image/png,image/jpeg,image/webp";
const ASPECT_TOLERANCE = 0.03;

/** Upload every new file in `items` (one signing call), returning items with keys. */
async function uploadNew(items: Item[]): Promise<{ key: string; alt: string; w: number; h: number }[]> {
  const fresh = items.filter((i) => i.file);
  const keys = fresh.length ? await uploadFilesDirect("site", {}, fresh.map((i) => i.file as File)) : [];
  let n = 0;
  return items.map((i) => ({ key: i.key ?? keys[n++].key, alt: i.alt.trim(), w: i.w, h: i.h }));
}

/** Report a card's unsaved state to the page (for the leave-page warning). */
function useReportDirty(dirty: boolean, onDirtyChange?: (dirty: boolean) => void) {
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
}

// ---------------------------------------------------------------------------

type Slot = "main" | "inset";
type SlotState = { mode: "default" } | { mode: "none" } | { mode: "custom"; item: Item };

const SLOT_INFO: Record<Slot, { label: string; hint: string; ratio: string; shape: CropShape }> = {
  main: {
    label: "Main photo",
    hint: "The large picture beside the headline (4:3).",
    ratio: "4 / 3",
    shape: { id: "main", label: "Main photo · 4:3", aspect: 4 / 3, maxW: 1600 },
  },
  inset: {
    label: "Corner photo",
    hint: "The small overlapping picture (16:10).",
    ratio: "16 / 10",
    shape: { id: "inset", label: "Corner photo · 16:10", aspect: 16 / 10, maxW: 1280 },
  },
};
// Stable arrays for the cropper (it reloads when `shapes` changes identity).
const SLOT_SHAPES: Record<Slot, CropShape[]> = {
  main: [SLOT_INFO.main.shape],
  inset: [SLOT_INFO.inset.shape],
};

const toSlotState = (s: SavedHeroSlot): SlotState =>
  s === null ? { mode: "default" } : isRemovedSlot(s) ? { mode: "none" } : { mode: "custom", item: fromSaved(s) };

export function SiteHeroCard({
  initial,
  onSaved,
  onDirtyChange,
}: {
  initial: { main: SavedHeroSlot; inset: SavedHeroSlot };
  onSaved: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { message } = App.useApp();
  const [slots, setSlots] = useState<Record<Slot, SlotState>>({
    main: toSlotState(initial.main),
    inset: toSlotState(initial.inset),
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cropping, setCropping] = useState<{ slot: Slot; file: File } | null>(null);
  useReportDirty(dirty, onDirtyChange);

  const setSlot = (slot: Slot, state: SlotState) => {
    setSlots((s) => ({ ...s, [slot]: state }));
    setDirty(true);
  };

  const applyFile = (slot: Slot, file: File, w: number, h: number) => {
    const prev = slots[slot];
    setSlot(slot, {
      mode: "custom",
      item: {
        id: uid(),
        file,
        w,
        h,
        preview: URL.createObjectURL(file),
        alt: prev.mode === "custom" ? prev.item.alt : "",
      },
    });
  };

  // Aspect ratio matches (±3 %) → just resize; otherwise ask the admin to crop.
  const pick = async (slot: Slot, file: File) => {
    try {
      const target = SLOT_INFO[slot].shape.aspect;
      const aspect = await imageAspect(file);
      if (Math.abs(aspect - target) / target <= ASPECT_TOLERANCE) {
        const r = await resizeForWeb(file, SLOT_INFO[slot].shape.maxW);
        applyFile(slot, r.file, r.w, r.h);
      } else {
        setCropping({ slot, file });
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : "That image could not be used.");
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const body: Record<Slot, unknown> = { main: null, inset: null };
      for (const slot of ["main", "inset"] as Slot[]) {
        const s = slots[slot];
        if (s.mode === "none") body[slot] = { removed: true };
        else if (s.mode === "custom") body[slot] = (await uploadNew([s.item]))[0];
      }
      await putSettings({ siteHero: body });
      message.success("Website hero saved — it's live on the home page.");
      setDirty(false);
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsCard
      icon={<GlobalOutlined />}
      title="Hero photos"
      description="The two photos at the top of your home page. If a photo's shape doesn't fit, you'll choose the crop. Removed photos show a “Photos coming soon” placeholder."
      dirty={dirty}
      onSave={save}
      saving={saving}
      saveLabel="Save hero"
    >
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))" }}>
        {(["main", "inset"] as Slot[]).map((slot) => {
          const s = slots[slot];
          const preview =
            s.mode === "custom" ? s.item.preview : s.mode === "none" ? PLACEHOLDER_PHOTO.src : DEFAULT_HERO[slot].src;
          return (
            <div key={slot}>
              <Flex justify="space-between" align="baseline" gap={8}>
                <Text strong>{SLOT_INFO[slot].label}</Text>
                {s.mode === "custom" ? (
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                    Custom
                  </Tag>
                ) : s.mode === "none" ? (
                  <Tag icon={<StopOutlined />} style={{ marginInlineEnd: 0 }}>
                    No photo
                  </Tag>
                ) : (
                  <DefaultTag />
                )}
              </Flex>
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                {SLOT_INFO[slot].hint}
              </Text>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={preview}
                alt=""
                style={{
                  display: "block",
                  width: "100%",
                  aspectRatio: SLOT_INFO[slot].ratio,
                  objectFit: "cover",
                  borderRadius: 12,
                  margin: "8px 0",
                  background: "rgba(0,0,0,0.05)",
                }}
              />
              {s.mode === "custom" && (
                <Input
                  value={s.item.alt}
                  maxLength={200}
                  placeholder="Describe the photo (shown to screen readers)"
                  onChange={(e) => setSlot(slot, { mode: "custom", item: { ...s.item, alt: e.target.value } })}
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
                  <Button icon={<UploadOutlined />}>{s.mode === "custom" ? "Replace" : "Upload"}</Button>
                </Upload>
                {s.mode !== "default" && (
                  <Button icon={<ReloadOutlined />} onClick={() => setSlot(slot, { mode: "default" })}>
                    Use default
                  </Button>
                )}
                {s.mode !== "none" && (
                  <Button danger icon={<DeleteOutlined />} onClick={() => setSlot(slot, { mode: "none" })}>
                    Remove
                  </Button>
                )}
              </Flex>
            </div>
          );
        })}
      </div>

      <ImageCropper
        file={cropping?.file ?? null}
        shapes={cropping ? SLOT_SHAPES[cropping.slot] : SLOT_SHAPES.main}
        title={cropping ? `Crop — ${SLOT_INFO[cropping.slot].label}` : "Crop photo"}
        onCancel={() => setCropping(null)}
        onDone={([r]) => {
          if (cropping) applyFile(cropping.slot, r.file, r.w, r.h);
          setCropping(null);
        }}
      />
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------

const DEFAULT_ITEMS: Item[] = DEFAULT_GALLERY.map((p) => ({
  id: p.src,
  key: p.src,
  alt: p.alt,
  w: p.w,
  h: p.h,
  preview: p.src,
}));

export function SiteGalleryCard({
  initial,
  max,
  onSaved,
  onDirtyChange,
}: {
  initial: SavedGallery;
  max: number;
  onSaved: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { message } = App.useApp();
  // Never edited → the defaults, listed as ordinary removable entries (D47).
  const [items, setItems] = useState<Item[]>(() => (initial.custom ? initial.items.map(fromSaved) : DEFAULT_ITEMS));
  const [reset, setReset] = useState(!initial.custom);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(0);
  useReportDirty(dirty, onDirtyChange);

  const update = (fn: (prev: Item[]) => Item[]) => {
    setItems(fn);
    setReset(false);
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

  const save = async () => {
    setSaving(true);
    try {
      if (reset) {
        await putSettings({ siteGallery: { custom: false, items: [] } });
        message.success("Gallery reset to the default photos.");
      } else {
        const uploaded = await uploadNew(items);
        await putSettings({ siteGallery: { custom: true, items: uploaded } });
        message.success(uploaded.length ? "Gallery saved — it's live on the home page." : "Gallery emptied — visitors see a placeholder.");
      }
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
    <SettingsCard
      icon={<PictureOutlined />}
      title="Gallery"
      description="The “Life at the center” photo wall on your home page, in this order. Default photos can be removed like any other; any shape works. With no photos, visitors see a placeholder."
      dirty={dirty}
      count={`${items.length}/${max}`}
      onSave={save}
      saving={saving}
      saveLabel="Save gallery"
      saveDisabled={processing > 0}
      footerLeft={
        <>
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
          {!reset && (
            <Button
              icon={<ReloadOutlined />}
              onClick={() => {
                setItems(DEFAULT_ITEMS);
                setReset(true);
                setDirty(true);
              }}
            >
              Reset to defaults
            </Button>
          )}
        </>
      }
    >
      {items.length === 0 ? (
        <Flex align="center" gap={12} style={{ padding: "4px 0" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={PLACEHOLDER_PHOTO.src}
            alt=""
            style={{ width: 88, height: 60, objectFit: "cover", borderRadius: 10 }}
          />
          <Text type="secondary">No photos — the website shows this placeholder.</Text>
        </Flex>
      ) : (
        <Flex vertical gap={10}>
          {items.map((it, i) => (
            <PhotoRow
              key={it.id}
              src={it.preview}
              alt={it.alt}
              onAlt={(v) => update((prev) => prev.map((x) => (x.id === it.id ? { ...x, alt: v } : x)))}
              tag={it.file ? <NewTag /> : it.key && isBundledKey(it.key) ? <DefaultTag /> : null}
              index={i}
              total={items.length}
              onMove={(idx, d) => update((prev) => moveItem(prev, idx, d))}
              onRemove={() => update((prev) => prev.filter((x) => x.id !== it.id))}
            />
          ))}
        </Flex>
      )}
    </SettingsCard>
  );
}
