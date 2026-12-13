"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Result, Skeleton, Typography } from "antd";
import { ReloadOutlined, SettingOutlined } from "@ant-design/icons";
import { PageContainer } from "@/components/layout/PageContainer";
import { AdminPageHeader } from "@/components/admin/ui";
import {
  SiteGalleryCard,
  SiteHeroCard,
  type SavedGallery,
  type SavedHeroSlot,
} from "@/components/admin/SiteImageSettings";
import { BannerSettingsCard, type SavedBanner } from "@/components/admin/BannerSettingsCard";

const { Title, Text } = Typography;

/**
 * Admin application settings (F17 / F25, consistent layout per D50): the public
 * website's hero + gallery photos and the student app's home banners — each a
 * `SettingsCard` with its own Save. Teacher-only; `/api/admin/settings` re-enforces that.
 */

type SettingsData = {
  hero: { main: SavedHeroSlot; inset: SavedHeroSlot };
  gallery: SavedGallery;
  maxGallery: number;
  banners: SavedBanner[];
  maxBanners: number;
};

function parse(data: Record<string, unknown>): SettingsData {
  const hero = (data.siteHero ?? {}) as Partial<SettingsData["hero"]>;
  const g = (data.siteGallery ?? {}) as Partial<SavedGallery>;
  return {
    hero: { main: hero.main ?? null, inset: hero.inset ?? null },
    gallery: { custom: g.custom === true, items: Array.isArray(g.items) ? g.items : [] },
    maxGallery: typeof data.maxGallery === "number" ? data.maxGallery : 12,
    banners: Array.isArray(data.banners) ? (data.banners as SavedBanner[]) : [],
    maxBanners: typeof data.maxBanners === "number" ? data.maxBanners : 8,
  };
}

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div style={{ margin: "8px 0 12px" }}>
      <Title level={5} style={{ margin: 0 }}>
        {title}
      </Title>
      <Text type="secondary" style={{ fontSize: 13 }}>
        {hint}
      </Text>
    </div>
  );
}

export default function AdminSettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Bumped after each save so the cards remount with fresh server data.
  const [version, setVersion] = useState(0);
  // Which cards have unsaved changes (for the leave-page warning).
  const [dirty, setDirty] = useState<Record<string, boolean>>({});

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/settings");
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load settings.");
        setData(parse(body));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load settings.");
      }
    })();
  }, [reloadKey]);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings");
      if (res.ok) {
        setData(parse(await res.json()));
        setVersion((v) => v + 1);
      }
    } catch {
      /* the save already succeeded; keep the current view */
    }
  }, []);

  // Stable per-card dirty reporters.
  const [reporters] = useState(() => {
    const make = (id: string) => (d: boolean) => setDirty((m) => (m[id] === d ? m : { ...m, [id]: d }));
    return { hero: make("hero"), gallery: make("gallery"), banners: make("banners") };
  });

  const anyDirty = Object.values(dirty).some(Boolean);
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  return (
    <PageContainer max={880}>
      <AdminPageHeader
        icon={<SettingOutlined />}
        title="Settings"
        subtitle="Photos for your public website and the student app. Each card saves on its own."
        from="#64748b"
        to="#334155"
      />

      {error ? (
        <Card>
          <Result
            status="warning"
            title="Couldn't load settings"
            subTitle={error}
            extra={
              <Button type="primary" icon={<ReloadOutlined />} onClick={() => setReloadKey((k) => k + 1)}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : !data ? (
        <>
          {[0, 1, 2].map((i) => (
            <Card key={i} style={{ marginBottom: 16 }}>
              <Skeleton active paragraph={{ rows: 4 }} />
            </Card>
          ))}
        </>
      ) : (
        <>
          <SectionTitle title="Public website" hint="What visitors see on your home page." />
          <SiteHeroCard
            key={`hero-${version}`}
            initial={data.hero}
            onSaved={reload}
            onDirtyChange={reporters.hero}
          />
          <SiteGalleryCard
            key={`gallery-${version}`}
            initial={data.gallery}
            max={data.maxGallery}
            onSaved={reload}
            onDirtyChange={reporters.gallery}
          />

          <SectionTitle title="Student app" hint="What signed-in students see." />
          <BannerSettingsCard
            key={`banners-${version}`}
            initial={data.banners}
            max={data.maxBanners}
            onSaved={reload}
            onDirtyChange={reporters.banners}
          />
        </>
      )}
    </PageContainer>
  );
}
