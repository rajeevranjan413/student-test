"use client";

import { useEffect, useState } from "react";
import { App, Button, Flex, Tag, Typography, Upload } from "antd";
import type { UploadFile } from "antd";
import { MobileOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import { uploadFilesDirect } from "@/utils/uploadClient";
import { DEFAULT_BANNERS } from "@/utils/defaultBanners";
import { ImageCropper, type CropShape } from "./ImageCropper";
import { NewTag, PhotoRow, SettingsCard, moveItem, putSettings } from "./SettingsKit";

const { Text } = Typography;

/**
 * Student home banners (F17, on the shared Settings kit — D50): an ordered list of
 * slides, each cropped twice on upload — desktop 1200:420 + phone 16:9 (D48). Saving
 * uploads new crops straight to R2 (`banner` scope) and PUTs the list; an empty list
 * means students see the bundled default slides.
 */

/** A banner as returned by GET /api/admin/settings. */
export type SavedBanner = {
  key: string;
  alt: string;
  url: string | null;
  mobileKey?: string | null;
  mobileUrl?: string | null;
};

type Item = {
  id: string;
  alt: string;
  preview: string | null;
  mobilePreview: string | null;
  key?: string;
  mobileKey?: string | null;
  file?: File;
  mobile?: File;
};

// The slider's two shapes (D48): desktop 1200:420, phones 16:9.
const BANNER_SHAPES: CropShape[] = [
  { id: "desktop", label: "Desktop · wide", aspect: 1200 / 420, maxW: 1600 },
  { id: "phone", label: "Phone · 16:9", aspect: 16 / 9, maxW: 1280 },
];

const fromSaved = (b: SavedBanner): Item => ({
  id: b.key,
  key: b.key,
  mobileKey: b.mobileKey ?? null,
  alt: b.alt,
  preview: b.url,
  mobilePreview: b.mobileUrl ?? null,
});

const phoneThumb: React.CSSProperties = {
  width: 40,
  height: 23,
  objectFit: "cover",
  borderRadius: 5,
  background: "rgba(0,0,0,0.05)",
};

export function BannerSettingsCard({
  initial,
  max,
  onSaved,
  onDirtyChange,
}: {
  initial: SavedBanner[];
  max: number;
  onSaved: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { message } = App.useApp();
  const [items, setItems] = useState<Item[]>(() => initial.map(fromSaved));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // Picked images waiting to be cropped (one crop window at a time).
  const [queue, setQueue] = useState<File[]>([]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const update = (fn: (prev: Item[]) => Item[]) => {
    setItems(fn);
    setDirty(true);
  };

  const total = items.length + queue.length;
  const full = total >= max;

  const save = async () => {
    setSaving(true);
    try {
      // One signing call for every new crop: [desktop, phone] per new banner.
      const fresh = items.filter((i) => i.file && i.mobile);
      const uploaded = fresh.length
        ? await uploadFilesDirect("banner", {}, fresh.flatMap((i) => [i.file as File, i.mobile as File]))
        : [];
      let n = 0;
      const banners = items.map((i) => {
        if (i.key) return { key: i.key, alt: i.alt.trim(), ...(i.mobileKey ? { mobileKey: i.mobileKey } : {}) };
        const pair = { key: uploaded[n * 2].key, mobileKey: uploaded[n * 2 + 1].key, alt: i.alt.trim() };
        n++;
        return pair;
      });
      await putSettings({ banners });
      message.success(banners.length ? "Student banners saved." : "Students now see the default banners.");
      setDirty(false);
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to save banners.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsCard
      icon={<MobileOutlined />}
      title="Home banners"
      description="The slides at the top of the student app's home screen, in this order. Each new image is cropped twice — wide for computers and 16:9 for phones — so faces aren't cut off."
      dirty={dirty}
      count={`${total}/${max}`}
      onSave={save}
      saving={saving}
      saveLabel="Save banners"
      saveDisabled={queue.length > 0}
      footerLeft={
        <>
          <Upload
            accept="image/png,image/jpeg,image/webp"
            multiple
            showUploadList={false}
            fileList={[] as UploadFile[]}
            beforeUpload={(file) => {
              if (full) {
                message.warning(`You can add up to ${max} banners.`);
                return Upload.LIST_IGNORE;
              }
              setQueue((q) => [...q, file as unknown as File]);
              return false;
            }}
          >
            <Button icon={<PlusOutlined />} disabled={full}>
              Add images
            </Button>
          </Upload>
          {items.length > 0 && (
            <Button icon={<ReloadOutlined />} onClick={() => update(() => [])}>
              Use default banners
            </Button>
          )}
        </>
      }
    >
      {items.length === 0 ? (
        <div>
          <Text type="secondary">No custom banners — students see these default slides:</Text>
          <Flex gap={8} wrap style={{ marginTop: 8 }}>
            {DEFAULT_BANNERS.map((b) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={b.url}
                src={b.url}
                alt=""
                style={{ width: 88, height: 31, objectFit: "cover", borderRadius: 6, opacity: 0.8 }}
              />
            ))}
          </Flex>
        </div>
      ) : (
        <Flex vertical gap={10}>
          {items.map((it, i) => (
            <PhotoRow
              key={it.id}
              src={it.preview}
              thumbStyle={{ height: 31 }}
              extraThumb={
                it.mobilePreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.mobilePreview} alt="" title="Phone crop" style={phoneThumb} />
                ) : (
                  <Tag style={{ marginInlineEnd: 0, fontSize: 11 }} title="Phones show a centre crop of the wide image">
                    no phone crop
                  </Tag>
                )
              }
              alt={it.alt}
              onAlt={(v) => update((prev) => prev.map((x) => (x.id === it.id ? { ...x, alt: v } : x)))}
              tag={it.file ? <NewTag /> : null}
              index={i}
              total={items.length}
              onMove={(idx, d) => update((prev) => moveItem(prev, idx, d))}
              onRemove={() => update((prev) => prev.filter((x) => x.id !== it.id))}
            />
          ))}
        </Flex>
      )}

      <ImageCropper
        file={queue[0] ?? null}
        shapes={BANNER_SHAPES}
        title={`Crop banner${queue.length > 1 ? ` (1 of ${queue.length})` : ""}`}
        onCancel={() => setQueue((q) => q.slice(1))}
        onDone={(results) => {
          const desktop = results.find((r) => r.id === "desktop");
          const phone = results.find((r) => r.id === "phone");
          if (desktop && phone)
            update((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                alt: "",
                file: desktop.file,
                mobile: phone.file,
                preview: URL.createObjectURL(desktop.file),
                mobilePreview: URL.createObjectURL(phone.file),
              },
            ]);
          setQueue((q) => q.slice(1));
        }}
      />
    </SettingsCard>
  );
}
