"use client";

import { useEffect, useState } from "react";
import {
  App,
  Button,
  Card,
  Divider,
  Empty,
  Input,
  Space,
  Spin,
  Tag,
  Typography,
  Upload,
} from "antd";
import type { UploadFile } from "antd";
import {
  DeleteOutlined,
  PictureOutlined,
  PlusOutlined,
  SaveOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { AdminPageHeader } from "@/components/admin/ui";
import {
  SiteGalleryCard,
  SiteHeroCard,
  type SavedSiteImage,
} from "@/components/admin/SiteImageSettings";
import { uploadFilesDirect } from "@/utils/uploadClient";

const { Text, Paragraph } = Typography;

/**
 * Admin application settings: the public website's hero + gallery photos (F25) and
 * the student home banner slides (F17). (The registration code card was removed with
 * batch codes — D39.) Teacher-only; `/api/admin/settings` re-enforces that.
 */

type SiteSettings = {
  hero: { main: SavedSiteImage | null; inset: SavedSiteImage | null };
  gallery: SavedSiteImage[];
  maxGallery: number;
};

// A banner already saved on the server (has an R2 key + a signed preview URL).
type SavedBanner = { key: string; alt: string; url: string | null };
// A banner picked in the browser but not yet uploaded/saved.
type PendingBanner = { uid: string; file: File; alt: string; preview: string };

export default function AdminSettingsPage() {
  const { message } = App.useApp();

  const [loading, setLoading] = useState(true);
  const [maxBanners, setMaxBanners] = useState(8);

  // Banners
  const [saved, setSaved] = useState<SavedBanner[]>([]);
  const [pending, setPending] = useState<PendingBanner[]>([]);
  const [savingBanners, setSavingBanners] = useState(false);

  // Website photos (F25). `siteVersion` remounts the cards with fresh server data.
  const [site, setSite] = useState<SiteSettings | null>(null);
  const [siteVersion, setSiteVersion] = useState(0);

  const applySite = (data: Record<string, unknown>) => {
    const hero = (data.siteHero ?? {}) as SiteSettings["hero"];
    setSite({
      hero: { main: hero.main ?? null, inset: hero.inset ?? null },
      gallery: Array.isArray(data.siteGallery) ? (data.siteGallery as SavedSiteImage[]) : [],
      maxGallery: typeof data.maxGallery === "number" ? data.maxGallery : 12,
    });
    setSiteVersion((v) => v + 1);
  };

  const reloadSite = async () => {
    try {
      const res = await fetch("/api/admin/settings");
      if (res.ok) applySite(await res.json());
    } catch {
      /* keep the current view; the save already succeeded */
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/settings");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load settings.");
        setSaved(Array.isArray(data.banners) ? data.banners : []);
        if (typeof data.maxBanners === "number") setMaxBanners(data.maxBanners);
        applySite(data);
      } catch (e) {
        message.error(e instanceof Error ? e.message : "Failed to load settings.");
      } finally {
        setLoading(false);
      }
    })();
    // message is stable from App.useApp; run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalBanners = saved.length + pending.length;

  const addPending = (file: File) => {
    setPending((prev) => [
      ...prev,
      {
        uid: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        alt: "",
        preview: URL.createObjectURL(file),
      },
    ]);
  };

  const saveBanners = async () => {
    setSavingBanners(true);
    try {
      let uploadedKeys: { key: string }[] = [];
      if (pending.length > 0) {
        const result = await uploadFilesDirect(
          "banner",
          {},
          pending.map((p) => p.file)
        );
        uploadedKeys = result.map((r) => ({ key: r.key }));
      }

      const banners = [
        ...saved.map((b) => ({ key: b.key, alt: b.alt })),
        ...pending.map((p, i) => ({ key: uploadedKeys[i].key, alt: p.alt })),
      ];

      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ banners }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save banners.");

      message.success("Student banners saved.");
      // Revoke the object URLs and reload fresh signed previews.
      pending.forEach((p) => URL.revokeObjectURL(p.preview));
      setPending([]);
      const reload = await fetch("/api/admin/settings");
      const fresh = await reload.json().catch(() => ({}));
      if (reload.ok) setSaved(Array.isArray(fresh.banners) ? fresh.banners : []);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Failed to save banners.");
    } finally {
      setSavingBanners(false);
    }
  };

  const thumbStyle: React.CSSProperties = {
    width: 96,
    height: 56,
    objectFit: "cover",
    borderRadius: 8,
    background: "rgba(0,0,0,0.04)",
    flex: "0 0 auto",
  };

  if (loading) {
    return (
      <PageContainer max={840}>
        <Flexed>
          <Spin />
        </Flexed>
      </PageContainer>
    );
  }

  return (
    <PageContainer max={840}>
      <AdminPageHeader
        icon={<SettingOutlined />}
        title="Settings"
        subtitle="Photos for your public website and the student app."
        from="#64748b"
        to="#334155"
      />

      {/* Website photos (F25) ------------------------------------------------ */}
      {site && (
        <>
          <SiteHeroCard key={`hero-${siteVersion}`} initial={site.hero} onSaved={reloadSite} />
          <SiteGalleryCard
            key={`gallery-${siteVersion}`}
            initial={site.gallery}
            max={site.maxGallery}
            onSaved={reloadSite}
          />
        </>
      )}

      {/* Student banners ---------------------------------------------------- */}
      <Card
        style={{ marginTop: 16 }}
        title={
          <Space>
            <PictureOutlined />
            Student home banners
          </Space>
        }
        extra={
          <Text type="secondary">
            {totalBanners}/{maxBanners}
          </Text>
        }
      >
        <Paragraph type="secondary" style={{ marginTop: 0 }}>
          The image slides on the student home screen. When none are set, the app shows
          its bundled default photos. Recommended: landscape, at least 1600 × 560, with people in the middle — phones show a taller centre crop.
        </Paragraph>

        {saved.length === 0 && pending.length === 0 && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No custom banners — students see the bundled defaults."
          />
        )}

        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          {saved.map((b, idx) => (
            <div key={b.key} style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={b.url ?? undefined} alt={b.alt} style={thumbStyle} />
              <Input
                value={b.alt}
                placeholder="Describe this image (alt text)"
                onChange={(e) =>
                  setSaved((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, alt: e.target.value } : x))
                  )
                }
              />
              <Button
                danger
                type="text"
                icon={<DeleteOutlined />}
                aria-label="Remove banner"
                onClick={() => setSaved((prev) => prev.filter((_, i) => i !== idx))}
              />
            </div>
          ))}

          {pending.map((p, idx) => (
            <div key={p.uid} style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.preview} alt={p.alt} style={thumbStyle} />
              <Input
                value={p.alt}
                placeholder="Describe this image (alt text)"
                onChange={(e) =>
                  setPending((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, alt: e.target.value } : x))
                  )
                }
                suffix={<Tag color="green">new</Tag>}
              />
              <Button
                danger
                type="text"
                icon={<DeleteOutlined />}
                aria-label="Remove banner"
                onClick={() => {
                  URL.revokeObjectURL(p.preview);
                  setPending((prev) => prev.filter((_, i) => i !== idx));
                }}
              />
            </div>
          ))}
        </Space>

        <Divider style={{ margin: "16px 0" }} />

        <Space wrap>
          <Upload
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            showUploadList={false}
            beforeUpload={(file) => {
              if (totalBanners >= maxBanners) {
                message.warning(`You can add up to ${maxBanners} banners.`);
                return Upload.LIST_IGNORE;
              }
              addPending(file as unknown as File);
              return false; // prevent antd's auto-upload; we upload on Save
            }}
            fileList={[] as UploadFile[]}
          >
            <Button icon={<PlusOutlined />} disabled={totalBanners >= maxBanners}>
              Add images
            </Button>
          </Upload>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={savingBanners}
            onClick={saveBanners}
          >
            Save banners
          </Button>
        </Space>
      </Card>
    </PageContainer>
  );
}

/** Small centered wrapper for the loading spinner. */
function Flexed({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
      {children}
    </div>
  );
}
