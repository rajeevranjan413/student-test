"use client";

import type { ReactNode } from "react";
import { Button, Grid, Progress, Steps, Typography, theme } from "antd";
import { ArrowLeftOutlined, ArrowRightOutlined, EyeInvisibleOutlined, SendOutlined } from "@ant-design/icons";

const { Title, Text } = Typography;

/**
 * Shared building blocks for the admin "create" wizards (tests + homework): a step
 * header that collapses to "Step n of N" on phones, a sticky Back / Next bar, big
 * selectable choice cards, and the Publish-now vs Save-as-draft choice.
 */

export type WizardStep = { title: string; hint: string };

export function WizardHeader({
  title,
  steps,
  current,
}: {
  title: string;
  steps: WizardStep[];
  current: number;
}) {
  const isDesktop = Grid.useBreakpoint().md ?? true;
  const step = steps[current];
  return (
    <div style={{ marginBottom: 20 }}>
      <Title level={3} style={{ marginTop: 0, marginBottom: isDesktop ? 20 : 8 }}>
        {title}
      </Title>
      {isDesktop ? (
        <Steps
          current={current}
          size="small"
          items={steps.map((s) => ({ title: s.title, description: s.hint }))}
        />
      ) : (
        <div>
          <Text type="secondary" style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.4 }}>
            STEP {current + 1} OF {steps.length}
          </Text>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{step.title}</div>
          <Text type="secondary" style={{ fontSize: 13 }}>
            {step.hint}
          </Text>
          <Progress
            percent={((current + 1) / steps.length) * 100}
            showInfo={false}
            size="small"
            style={{ marginTop: 6, marginBottom: 0 }}
          />
        </div>
      )}
    </div>
  );
}

/** Sticky action bar at the bottom of the wizard. */
export function WizardFooter({
  onBack,
  backLabel = "Back",
  primaryLabel,
  onPrimary,
  loading,
  primaryIcon,
  status,
}: {
  onBack?: () => void;
  backLabel?: string;
  primaryLabel: string;
  onPrimary: () => void;
  loading?: boolean;
  primaryIcon?: ReactNode;
  /** Short context shown above the buttons, e.g. "7 of 10 questions ready". */
  status?: ReactNode;
}) {
  const { token } = theme.useToken();
  const isDesktop = Grid.useBreakpoint().md ?? true;
  return (
    <div
      style={{
        position: "sticky",
        bottom: 0,
        zIndex: 30,
        marginTop: 24,
        padding: "12px 0",
        paddingBottom: "calc(12px + env(safe-area-inset-bottom))",
        background: token.colorBgLayout,
        borderTop: `1px solid ${token.colorBorderSecondary}`,
      }}
    >
      {status && (
        <div style={{ marginBottom: 8, fontSize: 13, color: token.colorTextSecondary }}>{status}</div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
        {onBack ? (
          <Button
            size={isDesktop ? "middle" : "large"}
            icon={<ArrowLeftOutlined />}
            onClick={onBack}
            style={isDesktop ? undefined : { flex: "0 0 auto" }}
          >
            {backLabel}
          </Button>
        ) : (
          <span />
        )}
        <Button
          type="primary"
          size={isDesktop ? "middle" : "large"}
          loading={loading}
          onClick={onPrimary}
          icon={primaryIcon ?? <ArrowRightOutlined />}
          iconPosition={primaryIcon ? "start" : "end"}
          style={isDesktop ? undefined : { flex: 1 }}
        >
          {primaryLabel}
        </Button>
      </div>
    </div>
  );
}

/** A large, tappable option card (radio-like when `selected` is passed). */
export function ChoiceCard({
  icon,
  title,
  description,
  selected,
  onClick,
  accent,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  selected?: boolean;
  onClick: () => void;
  accent?: string;
}) {
  const { token } = theme.useToken();
  const color = accent ?? token.colorPrimary;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      style={{
        display: "flex",
        gap: 14,
        alignItems: "flex-start",
        width: "100%",
        textAlign: "left",
        padding: 16,
        borderRadius: 14,
        cursor: "pointer",
        background: selected ? token.colorPrimaryBg : token.colorBgContainer,
        border: `2px solid ${selected ? color : token.colorBorderSecondary}`,
        transition: "border-color .15s, background .15s",
        font: "inherit",
        color: "inherit",
      }}
    >
      <span
        style={{
          flexShrink: 0,
          width: 44,
          height: 44,
          borderRadius: 12,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 22,
          color: "#fff",
          background: color,
        }}
      >
        {icon}
      </span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 700, fontSize: 15 }}>{title}</span>
        <span style={{ display: "block", fontSize: 13, color: token.colorTextSecondary, marginTop: 2 }}>
          {description}
        </span>
      </span>
    </button>
  );
}

/** Responsive 2-up grid for ChoiceCards (stacks on phones). */
export function ChoiceGrid({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
        gap: 12,
      }}
    >
      {children}
    </div>
  );
}

export type PublishMode = "published" | "draft";

/** "Publish now" vs "Save as draft", each with a one-line consequence. */
export function PublishChoice({
  value,
  onChange,
  publishHint,
}: {
  value: PublishMode;
  onChange: (v: PublishMode) => void;
  publishHint: string;
}) {
  const { token } = theme.useToken();
  return (
    <ChoiceGrid>
      <ChoiceCard
        icon={<SendOutlined />}
        title="Publish now"
        description={publishHint}
        selected={value === "published"}
        onClick={() => onChange("published")}
      />
      <ChoiceCard
        icon={<EyeInvisibleOutlined />}
        title="Save as draft"
        description="Hidden from students. You can publish it later."
        selected={value === "draft"}
        onClick={() => onChange("draft")}
        accent={token.colorTextTertiary}
      />
    </ChoiceGrid>
  );
}
