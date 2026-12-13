"use client";

import type { ReactNode } from "react";
import { Drawer, Grid, Modal, Typography } from "antd";
import { CameraOutlined, PictureOutlined, RightOutlined } from "@ant-design/icons";

const { Text } = Typography;

/**
 * "Add photo" source picker (D49): Take a photo / Upload from device — a bottom sheet
 * on phones, a small dialog on computers. The handlers run inside the tap, so a file or
 * camera input they trigger still counts as a user gesture.
 */
export function PhotoSourcePicker({
  open,
  onClose,
  onTake,
  onUpload,
}: {
  open: boolean;
  onClose: () => void;
  onTake: () => void;
  onUpload: () => void;
}) {
  const isDesktop = Grid.useBreakpoint().md ?? true;

  const option = (icon: ReactNode, title: string, hint: string, onClick: () => void, from: string, to: string) => (
    <button
      type="button"
      className="src-option tap"
      onClick={() => {
        onClick(); // trigger the picker first (user gesture), then close
        onClose();
      }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 46,
          height: 46,
          borderRadius: 14,
          fontSize: 22,
          color: "#fff",
          background: `linear-gradient(135deg, ${from}, ${to})`,
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
        <Text strong style={{ display: "block", fontSize: 15 }}>
          {title}
        </Text>
        <Text type="secondary" style={{ fontSize: 13 }}>
          {hint}
        </Text>
      </span>
      <RightOutlined style={{ color: "var(--muted-foreground)", fontSize: 12 }} />
    </button>
  );

  const body = (
    <div style={{ display: "grid", gap: 10 }}>
      {option(
        <CameraOutlined />,
        "Take a photo",
        isDesktop ? "Use this computer's camera" : "Open the camera",
        onTake,
        "#3b82f6",
        "#4f46e5"
      )}
      {option(
        <PictureOutlined />,
        "Upload from device",
        "Choose one or more photos",
        onUpload,
        "#10b981",
        "#0d9488"
      )}
    </div>
  );

  return isDesktop ? (
    <Modal open={open} onCancel={onClose} footer={null} title="Add a photo" width={420} destroyOnHidden>
      {body}
    </Modal>
  ) : (
    <Drawer
      open={open}
      onClose={onClose}
      placement="bottom"
      height="auto"
      title="Add a photo"
      styles={{
        content: { borderRadius: "16px 16px 0 0" },
        body: { paddingBottom: "calc(20px + env(safe-area-inset-bottom))" },
      }}
    >
      {body}
    </Drawer>
  );
}
