"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Flex, Modal, Segmented, Slider, Typography } from "antd";
import { CheckCircleFilled, ZoomInOutlined, ZoomOutOutlined } from "@ant-design/icons";

const { Text } = Typography;

/**
 * Crop-to-fit window (D48): shows a fixed-aspect frame over the photo; the admin drags
 * the photo to position it and zooms with the slider. Several frames can be asked for
 * at once (e.g. a banner's Desktop + Phone crops) — each keeps its own position.
 * Pure browser canvas, no dependency. Returns one JPEG per frame.
 */

export type CropShape = {
  id: string;
  label: string;
  /** width / height of the frame */
  aspect: number;
  /** Max output width in px (never upscaled beyond the source). */
  maxW: number;
};

export type CropResult = { id: string; file: File; w: number; h: number };

type View = { zoom: number; x: number; y: number }; // x/y: image offset in frame px

const FRAME_MAX_W = 560;

/** Load a File into an <img>; resolves with it and its object URL. */
function loadImage(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`"${file.name}" could not be read as an image.`));
    };
    img.src = url;
  });
}

/** Natural aspect ratio of an image file (browser only). */
export async function imageAspect(file: File): Promise<number> {
  const { img, url } = await loadImage(file);
  URL.revokeObjectURL(url);
  return img.naturalWidth / img.naturalHeight;
}

export function ImageCropper({
  file,
  shapes,
  title = "Crop photo",
  onCancel,
  onDone,
}: {
  /** Open when a file is given. */
  file: File | null;
  shapes: CropShape[];
  title?: string;
  onCancel: () => void;
  onDone: (results: CropResult[]) => void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [active, setActive] = useState(shapes[0]?.id ?? "");
  const [views, setViews] = useState<Record<string, View>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [frameW, setFrameW] = useState(FRAME_MAX_W);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  // Load the picked file.
  useEffect(() => {
    if (!file) return;
    let url: string | null = null;
    let cancelled = false;
    loadImage(file)
      .then((r) => {
        url = r.url;
        if (cancelled) return URL.revokeObjectURL(r.url);
        setImg(r.img);
        setSrc(r.url);
        setViews({});
        setVisited({ [shapes[0]?.id ?? ""]: true });
        setActive(shapes[0]?.id ?? "");
        setError(null);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Couldn't read the image."));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setImg(null);
      setSrc(null);
    };
  }, [file, shapes]);

  // Fit the frame to the modal width.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameW(Math.min(FRAME_MAX_W, el.clientWidth || FRAME_MAX_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [img]);

  const shape = shapes.find((s) => s.id === active) ?? shapes[0];
  const frameH = shape ? frameW / shape.aspect : 0;
  // "Cover" scale at zoom 1 — the image always fills the frame.
  const baseScale = img && shape ? Math.max(frameW / img.naturalWidth, frameH / img.naturalHeight) : 1;

  const clamp = useCallback(
    (v: View): View => {
      if (!img) return v;
      const scale = baseScale * v.zoom;
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      return {
        zoom: v.zoom,
        x: Math.min(0, Math.max(frameW - w, v.x)),
        y: Math.min(0, Math.max(frameH - h, v.y)),
      };
    },
    [img, baseScale, frameW, frameH]
  );

  // Centred, zoom 1 — the default for a frame not yet touched.
  const centred = useCallback((): View => {
    if (!img) return { zoom: 1, x: 0, y: 0 };
    const w = img.naturalWidth * baseScale;
    const h = img.naturalHeight * baseScale;
    return { zoom: 1, x: (frameW - w) / 2, y: (frameH - h) / 2 };
  }, [img, baseScale, frameW, frameH]);

  const view = clamp(views[active] ?? centred());
  const setView = (v: View) => setViews((m) => ({ ...m, [active]: clamp(v) }));

  // Zoom around the frame centre.
  const zoomTo = (z: number) => {
    const cx = frameW / 2;
    const cy = frameH / 2;
    const k = z / view.zoom;
    setView({ zoom: z, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setView({
      zoom: view.zoom,
      x: drag.current.x + (e.clientX - drag.current.px),
      y: drag.current.y + (e.clientY - drag.current.py),
    });
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const exportAll = async () => {
    if (!img || !file) return;
    setBusy(true);
    try {
      const out: CropResult[] = [];
      for (const s of shapes) {
        // Recompute each frame's geometry at the current frame width.
        const fh = frameW / s.aspect;
        const bs = Math.max(frameW / img.naturalWidth, fh / img.naturalHeight);
        const saved = views[s.id];
        const v: View = saved ?? {
          zoom: 1,
          x: (frameW - img.naturalWidth * bs) / 2,
          y: (fh - img.naturalHeight * bs) / 2,
        };
        const scale = bs * v.zoom;
        const sx = Math.max(0, -v.x / scale);
        const sy = Math.max(0, -v.y / scale);
        const sw = Math.min(img.naturalWidth - sx, frameW / scale);
        const sh = Math.min(img.naturalHeight - sy, fh / scale);
        const w = Math.max(1, Math.round(Math.min(s.maxW, sw)));
        const h = Math.max(1, Math.round(w / s.aspect));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Image processing isn't supported in this browser.");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.86));
        if (!blob) throw new Error("The cropped image couldn't be created.");
        const base = file.name.replace(/\.[^.]+$/, "");
        out.push({ id: s.id, w, h, file: new File([blob], `${base}-${s.id}.jpg`, { type: "image/jpeg" }) });
      }
      onDone(out);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't crop the image.");
    } finally {
      setBusy(false);
    }
  };

  const many = shapes.length > 1;
  const allVisited = shapes.every((s) => visited[s.id]);

  return (
    <Modal
      open={file != null}
      title={title}
      onCancel={onCancel}
      destroyOnHidden
      width={640}
      footer={
        <Flex justify="space-between" align="center" gap={8} wrap>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {many && !allVisited ? "Check every tab before saving." : "Drag to move · slide to zoom"}
          </Text>
          <Flex gap={8}>
            <Button onClick={onCancel}>Cancel</Button>
            <Button type="primary" loading={busy} disabled={!img} onClick={exportAll}>
              Use {many ? "these crops" : "this crop"}
            </Button>
          </Flex>
        </Flex>
      }
    >
      {many && (
        <div className="stu-filter" style={{ marginBottom: 12 }}>
          <Segmented
            value={active}
            onChange={(v) => {
              setActive(String(v));
              setVisited((m) => ({ ...m, [String(v)]: true }));
            }}
            options={shapes.map((s) => ({
              value: s.id,
              label: (
                <span>
                  {visited[s.id] && <CheckCircleFilled style={{ color: "#52c41a", marginRight: 6 }} />}
                  {s.label}
                </span>
              ),
            }))}
          />
        </div>
      )}
      <div ref={wrapRef} style={{ width: "100%" }}>
        {error ? (
          <Text type="danger">{error}</Text>
        ) : !img || !src || !shape ? (
          <div style={{ height: 240 }} />
        ) : (
          <>
            <div
              className="crop-frame"
              style={{ width: frameW, height: frameH }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              role="application"
              aria-label={`Crop area, ${shape.label}. Drag to reposition.`}
            >
              {/* Local object URL of the picked file — plain <img> on purpose. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt=""
                draggable={false}
                style={{
                  position: "absolute",
                  left: view.x,
                  top: view.y,
                  width: img.naturalWidth * baseScale * view.zoom,
                  height: img.naturalHeight * baseScale * view.zoom,
                  maxWidth: "none",
                  userSelect: "none",
                  pointerEvents: "none",
                }}
              />
              <span className="crop-grid" aria-hidden />
            </div>
            <Flex align="center" gap={10} style={{ marginTop: 12 }}>
              <ZoomOutOutlined />
              <Slider
                min={1}
                max={4}
                step={0.01}
                value={view.zoom}
                onChange={(z) => zoomTo(z)}
                style={{ flex: 1 }}
                tooltip={{ formatter: (z) => `${Math.round((z ?? 1) * 100)}%` }}
              />
              <ZoomInOutlined />
              <Button size="small" onClick={() => setViews((m) => ({ ...m, [active]: centred() }))}>
                Reset
              </Button>
            </Flex>
          </>
        )}
      </div>
    </Modal>
  );
}
