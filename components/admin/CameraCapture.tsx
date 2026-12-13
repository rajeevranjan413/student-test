"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Flex, Modal } from "antd";
import { CameraOutlined, CheckOutlined, ReloadOutlined } from "@ant-design/icons";

/**
 * In-app camera (D49) for computers, where `<input capture>` is ignored: live preview
 * via getUserMedia (rear camera preferred), Capture → Retake / Use photo. The stream is
 * always stopped when the window closes. Phones use the native camera app instead.
 */
export function CameraCapture({
  open,
  onClose,
  onCapture,
  onUploadInstead,
}: {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  onUploadInstead?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [shot, setShot] = useState<{ url: string; file: File } | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  // Start when opened; always release the camera when closed/unmounted. State is only
  // set from inside the async start (the ready/error flags are reset in close()).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      stop();
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser can't open the camera. Use “Upload from device” instead.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setReady(true);
      } catch (e) {
        if (cancelled) return;
        const name = e instanceof DOMException ? e.name : "";
        setError(
          name === "NotAllowedError"
            ? "Camera access is blocked. Allow the camera for this site in your browser settings, or upload a photo instead."
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "No camera was found on this device. Upload a photo instead."
              : "The camera couldn't be started. Upload a photo instead."
        );
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [open, stop]);

  const close = () => {
    stop();
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    setReady(false);
    setError(null);
    onClose();
  };

  const capture = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        setShot({ url: URL.createObjectURL(blob), file });
      },
      "image/jpeg",
      0.9
    );
  };

  const retake = () => {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
  };

  const use = () => {
    if (!shot) return;
    onCapture(shot.file);
    URL.revokeObjectURL(shot.url);
    setShot(null);
    setReady(false);
    stop();
    onClose();
  };

  return (
    <Modal
      open={open}
      title="Take a photo"
      onCancel={close}
      destroyOnHidden
      width={720}
      footer={
        error ? (
          <Flex gap={8} justify="flex-end">
            <Button onClick={close}>Close</Button>
            {onUploadInstead && (
              <Button
                type="primary"
                onClick={() => {
                  close();
                  onUploadInstead();
                }}
              >
                Upload from device
              </Button>
            )}
          </Flex>
        ) : shot ? (
          <Flex gap={8} justify="flex-end">
            <Button icon={<ReloadOutlined />} onClick={retake}>
              Retake
            </Button>
            <Button type="primary" icon={<CheckOutlined />} onClick={use}>
              Use photo
            </Button>
          </Flex>
        ) : (
          <Flex gap={8} justify="flex-end">
            <Button onClick={close}>Cancel</Button>
            <Button type="primary" icon={<CameraOutlined />} disabled={!ready} onClick={capture}>
              Capture
            </Button>
          </Flex>
        )
      }
    >
      {error ? (
        <Alert type="warning" showIcon message={error} />
      ) : (
        <div className="cam-stage">
          <video
            ref={(el) => {
              videoRef.current = el;
              // Attach the stream whenever the element appears (the modal may mount late).
              if (el && streamRef.current && el.srcObject !== streamRef.current) {
                el.srcObject = streamRef.current;
                el.play().catch(() => {});
              }
            }}
            playsInline
            muted
            style={{ display: shot ? "none" : "block" }}
            aria-label="Camera preview"
          />
          {shot && (
            // Local object URL of the captured frame.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shot.url} alt="Captured photo" />
          )}
        </div>
      )}
    </Modal>
  );
}
