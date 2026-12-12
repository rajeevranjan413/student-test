"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { Carousel } from "antd";
import type { CarouselRef } from "antd/es/carousel";
import { LeftOutlined, PauseOutlined, CaretRightOutlined, RightOutlined } from "@ant-design/icons";

export type { BannerSlide as Banner } from "@/utils/defaultBanners";
import type { BannerSlide as Banner } from "@/utils/defaultBanners";

const INTERVAL_MS = 5000;

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const prefersReducedMotion = () => window.matchMedia(REDUCED).matches;

/**
 * Student home banner slider (F12 / F17, polished in F20). Swipeable antd Carousel
 * with: a phone-friendly taller aspect (16:9 → 1200:420 on wide screens), real <img>
 * slides (object-fit cover) that fade in and fall back to a brand gradient when an
 * image fails, a caption from the slide's alt text, progress-pill indicators, arrow
 * buttons on desktop, a pause/play control, and no autoplay under reduced motion.
 *
 * Admin banners are short-lived presigned URLs (~60 s), so every slide loads
 * eagerly on mount — a lazily loaded slide could request an already-expired URL.
 */
export function BannerSlider({ banners }: { banners: Banner[] }) {
  const ref = useRef<CarouselRef>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);

  const many = banners.length > 1;
  const autoplay = many && !paused && !reducedMotion;

  if (banners.length === 0) return null;

  return (
    <section className="stu-banner" aria-roledescription="carousel" aria-label="Highlights">
      <Carousel
        ref={ref}
        autoplay={autoplay}
        autoplaySpeed={INTERVAL_MS}
        speed={reducedMotion ? 0 : 500}
        draggable
        dots={false}
        infinite={many}
        beforeChange={(_, next) => setIndex(next)}
      >
        {banners.map((b, i) => (
          <div key={b.url}>
            <div
              className="stu-banner-slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${banners.length}${b.alt ? `: ${b.alt}` : ""}`}
            >
              {!failed[b.url] && (
                // Art-directed: a 16:9 phone crop when the slide has one, else the
                // wide image. Remote, short-lived signed URLs (or bundled files) —
                // plain <img> on purpose: next/image would re-fetch via the optimizer.
                <picture>
                  {b.mobileUrl && <source media="(max-width: 767px)" srcSet={b.mobileUrl} />}
                  <img
                    src={b.url}
                    alt={b.alt || "Banner"}
                    loading="eager"
                    decoding="async"
                    fetchPriority={i === 0 ? "high" : "auto"}
                    draggable={false}
                    className={loaded[b.url] ? "is-loaded" : undefined}
                    onLoad={() => setLoaded((m) => ({ ...m, [b.url]: true }))}
                    onError={() => setFailed((m) => ({ ...m, [b.url]: true }))}
                  />
                </picture>
              )}
              {b.alt && <span className="stu-banner-caption">{b.alt}</span>}
            </div>
          </div>
        ))}
      </Carousel>

      {many && (
        <>
          <button
            type="button"
            className="stu-banner-arrow is-prev"
            aria-label="Previous slide"
            onClick={() => ref.current?.prev()}
          >
            <LeftOutlined />
          </button>
          <button
            type="button"
            className="stu-banner-arrow is-next"
            aria-label="Next slide"
            onClick={() => ref.current?.next()}
          >
            <RightOutlined />
          </button>

          <div className="stu-banner-controls">
            <div className="stu-banner-dots" role="tablist" aria-label="Choose slide">
              {banners.map((b, i) => (
                <button
                  key={b.url}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`Slide ${i + 1}`}
                  className={i === index ? "is-active" : undefined}
                  style={
                    i === index && autoplay
                      ? { ["--dur" as string]: `${INTERVAL_MS}ms` }
                      : undefined
                  }
                  onClick={() => ref.current?.goTo(i)}
                >
                  <span key={i === index ? `on-${index}` : "off"} />
                </button>
              ))}
            </div>
            {!reducedMotion && (
              <button
                type="button"
                className="stu-banner-toggle"
                aria-label={paused ? "Play slideshow" : "Pause slideshow"}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? <CaretRightOutlined /> : <PauseOutlined />}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
