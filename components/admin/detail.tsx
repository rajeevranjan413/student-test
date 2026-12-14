"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  Breadcrumb,
  Button,
  Card,
  Col,
  Flex,
  Grid,
  Progress,
  Result,
  Row,
  Skeleton,
  Tag,
  Typography,
  theme,
} from "antd";
import type { ModalFuncProps } from "antd";
import {
  CheckCircleFilled,
  ClockCircleFilled,
  CloseCircleFilled,
  DownloadOutlined,
  ExclamationCircleFilled,
  EyeOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  MinusCircleFilled,
  ReloadOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { QuestionContent } from "@/components/QuestionContent";
import { DIFFICULTY_COLORS } from "@/utils/constants";
import { formatFileSize, isImageMime } from "@/utils/studyMaterial";
import { adminTile } from "./ui";

const { Title, Text } = Typography;

/**
 * Shared kit for admin DETAIL pages (F27 / D52): homework, test, batch and student
 * detail all use the same header, KPI tiles, confirm dialogs, loading/error states and
 * row renderers, so they read as one product.
 */

// ---------- header ----------

export function DetailHeader({
  crumbs,
  icon,
  from,
  to,
  title,
  tags,
  meta,
  actions,
  media,
  footer,
}: {
  crumbs: { label: string; href?: string }[];
  icon: ReactNode;
  from: string;
  to: string;
  title: ReactNode;
  tags?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  /** Replaces the gradient tile (e.g. a person's avatar). */
  media?: ReactNode;
  /** A row under the header (e.g. Call / Email buttons). */
  footer?: ReactNode;
}) {
  const isDesktop = Grid.useBreakpoint().md ?? true;
  return (
    <>
      <Breadcrumb
        style={{ marginBottom: 12 }}
        items={crumbs.map((c) => ({ title: c.href ? <Link href={c.href}>{c.label}</Link> : c.label }))}
      />
      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: "clamp(16px, 3vw, 22px)" } }}>
        <Flex gap={16} align={isDesktop ? "center" : "flex-start"} justify="space-between" wrap>
          <Flex gap={14} align="center" style={{ minWidth: 0, flex: "1 1 320px" }}>
            {media ?? <span style={adminTile(from, to, isDesktop ? 56 : 48)}>{icon}</span>}
            <div style={{ minWidth: 0 }}>
              <Title level={3} style={{ margin: 0 }} ellipsis>
                {title}
              </Title>
              {tags && (
                <Flex gap={6} wrap style={{ marginTop: 6 }}>
                  {tags}
                </Flex>
              )}
              {meta && (
                <Text type="secondary" style={{ display: "block", marginTop: 6, fontSize: 13 }}>
                  {meta}
                </Text>
              )}
            </div>
          </Flex>
          {actions && (
            <Flex gap={8} wrap style={isDesktop ? undefined : { width: "100%" }} className="detail-actions">
              {actions}
            </Flex>
          )}
        </Flex>
        {footer && <div style={{ marginTop: 14 }}>{footer}</div>}
      </Card>
    </>
  );
}

// ---------- KPI tiles (values in text colour; state via meter + note) ----------

export function KpiTile({
  label,
  value,
  suffix,
  meter,
  note,
}: {
  label: string;
  value: ReactNode;
  suffix?: ReactNode;
  /** 0..100; `danger` paints the fill + track in the error hue. */
  meter?: { percent: number; danger?: boolean };
  note?: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <Card styles={{ body: { padding: 16 } }} style={{ height: "100%" }}>
      <Text type="secondary" style={{ fontSize: 13 }}>
        {label}
      </Text>
      <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, letterSpacing: "-0.02em" }}>
        {value}
        {suffix != null && (
          <Text type="secondary" style={{ fontSize: 15, fontWeight: 500 }}>
            {" "}
            {suffix}
          </Text>
        )}
      </div>
      {meter && (
        <Progress
          percent={Math.max(0, Math.min(100, meter.percent))}
          showInfo={false}
          size="small"
          strokeColor={meter.danger ? token.colorError : token.colorPrimary}
          trailColor={meter.danger ? token.colorErrorBg : token.colorPrimaryBg}
          style={{ margin: "4px 0 0" }}
        />
      )}
      {note && (
        <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
          {note}
        </Text>
      )}
    </Card>
  );
}

/** A responsive row of KPI tiles (2 per row on phones, up to 4 on desktop). */
export function KpiRow({ children }: { children: ReactNode[] }) {
  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
      {children.map((c, i) => (
        <Col key={i} xs={12} lg={24 / Math.min(4, children.length)}>
          {c}
        </Col>
      ))}
    </Row>
  );
}

// ---------- loading / error ----------

export function DetailSkeleton() {
  return (
    <>
      <Card style={{ marginBottom: 16 }}>
        <Skeleton active avatar={{ shape: "square", size: 56 }} paragraph={{ rows: 2 }} />
      </Card>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        {[0, 1, 2, 3].map((i) => (
          <Col key={i} xs={12} lg={6}>
            <Card>
              <Skeleton active title={false} paragraph={{ rows: 2 }} />
            </Card>
          </Col>
        ))}
      </Row>
      <Card>
        <Skeleton active paragraph={{ rows: 5 }} />
      </Card>
    </>
  );
}

export function DetailError({
  title,
  message,
  onRetry,
  backHref,
  backLabel,
}: {
  title: string;
  message: string;
  onRetry: () => void;
  backHref: string;
  backLabel: string;
}) {
  return (
    <Card>
      <Result
        status="warning"
        title={title}
        subTitle={message}
        extra={
          <Flex gap={8} justify="center" wrap>
            <Button type="primary" icon={<ReloadOutlined />} onClick={onRetry}>
              Try again
            </Button>
            <Link href={backHref}>
              <Button>{backLabel}</Button>
            </Link>
          </Flex>
        }
      />
    </Card>
  );
}

// ---------- one confirm style for destructive actions ----------

export function confirmDanger(
  modal: { confirm: (props: ModalFuncProps) => unknown },
  opts: { title: string; content: ReactNode; okText: string; onOk: () => Promise<unknown> | void }
) {
  modal.confirm({
    title: opts.title,
    icon: <ExclamationCircleFilled style={{ color: "#ff4d4f" }} />,
    content: opts.content,
    okText: opts.okText,
    okButtonProps: { danger: true },
    cancelText: "Cancel",
    onOk: opts.onOk,
  });
}

// ---------- attempt outcome (test results + a student's history) ----------

export type Outcome = "on_time" | "late" | "in_progress" | "expired" | "missed" | "pending";

// Status always ships with an icon + label (never colour alone).
export const OUTCOME: Record<Outcome, { color: string; label: string; icon: ReactNode }> = {
  on_time: { color: "green", label: "On time", icon: <CheckCircleFilled /> },
  late: { color: "orange", label: "Late", icon: <ClockCircleFilled /> },
  in_progress: { color: "blue", label: "In progress", icon: <SyncOutlined /> },
  expired: { color: "orange", label: "Not submitted", icon: <ExclamationCircleFilled /> },
  missed: { color: "red", label: "Missed", icon: <CloseCircleFilled /> },
  pending: { color: "default", label: "Not started", icon: <MinusCircleFilled /> },
};

export function OutcomeTag({ outcome }: { outcome: Outcome }) {
  const o = OUTCOME[outcome] ?? OUTCOME.pending;
  return (
    <Tag color={o.color} icon={o.icon} style={{ marginInlineEnd: 0 }}>
      {o.label}
    </Tag>
  );
}

export function PassTag({ passed }: { passed: boolean | null }) {
  if (passed == null) return null;
  return (
    <Tag
      color={passed ? "green" : "red"}
      icon={passed ? <CheckCircleFilled /> : <CloseCircleFilled />}
      style={{ marginInlineEnd: 0 }}
    >
      {passed ? "Pass" : "Fail"}
    </Tag>
  );
}

export type HistoryFilter = "all" | "submitted" | "late" | "missed" | "open";

export const inHistoryFilter = (o: Outcome, f: HistoryFilter) =>
  f === "all"
    ? true
    : f === "submitted"
      ? o === "on_time" || o === "late"
      : f === "late"
        ? o === "late"
        : f === "missed"
          ? o === "missed"
          : o === "pending" || o === "in_progress" || o === "expired";

export const HISTORY_FILTERS: [HistoryFilter, string][] = [
  ["all", "All"],
  ["submitted", "Submitted"],
  ["late", "Late"],
  ["missed", "Missed"],
  ["open", "Not done"],
];

/** Score as a meter (blue; red when failed) + "score/max". */
export function ScoreMeter({
  score,
  max,
  percent,
  passed,
  minWidth = 150,
}: {
  score: number | null;
  max: number | null;
  percent: number | null;
  passed: boolean | null;
  minWidth?: number;
}) {
  const { token } = theme.useToken();
  if (percent == null || score == null) return <Text type="secondary">—</Text>;
  return (
    <Flex align="center" gap={8} style={{ minWidth }}>
      <Progress
        percent={Math.max(0, percent)}
        showInfo={false}
        size="small"
        strokeColor={passed === false ? token.colorError : token.colorPrimary}
        trailColor={passed === false ? token.colorErrorBg : token.colorPrimaryBg}
        style={{ flex: 1, margin: 0 }}
      />
      <Text style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
        {score}/{max}
      </Text>
    </Flex>
  );
}

// ---------- question + file rows ----------

export type DetailQuestion = {
  text: string;
  options: { key: string; text: string }[];
  correctOptionKey: string;
  explanation?: string | null;
  difficulty?: string | null;
};

/** A question with its correct answer highlighted (admin-only view). */
export function QuestionView({ q, number }: { q: DetailQuestion; number: number }) {
  const { token } = theme.useToken();
  return (
    <Card styles={{ body: { padding: 16 } }}>
      <Flex gap={10} align="flex-start" style={{ marginBottom: 12 }}>
        <div className="question-stem" style={{ flex: 1, minWidth: 0 }}>
          <Text strong className="question-stem-no">Q{number}.</Text>
          <QuestionContent value={q.text} className="question-stem-body" />
        </div>
        {q.difficulty && (
          <Tag color={DIFFICULTY_COLORS[q.difficulty] ?? "default"} style={{ marginInlineEnd: 0 }}>
            {q.difficulty}
          </Tag>
        )}
      </Flex>
      <div style={{ display: "grid", gap: 6 }}>
        {q.options.map((o) => {
          const right = o.key === q.correctOptionKey;
          return (
            <Flex
              key={o.key}
              align="center"
              gap={10}
              style={{
                padding: "8px 12px",
                borderRadius: 10,
                border: `1px solid ${right ? token.colorSuccessBorder : token.colorBorderSecondary}`,
                background: right ? token.colorSuccessBg : undefined,
              }}
            >
              <Text strong style={{ width: 18 }}>
                {o.key}
              </Text>
              <Text style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{o.text}</Text>
              {right && (
                <Text type="success" strong style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                  <CheckCircleFilled /> Correct
                </Text>
              )}
            </Flex>
          );
        })}
      </div>
      {q.explanation ? (
        <div
          style={{
            marginTop: 12,
            padding: "10px 12px",
            borderRadius: 10,
            background: token.colorFillQuaternary,
            color: token.colorTextSecondary,
            fontSize: 13,
          }}
        >
          <Text strong style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
            Explanation
          </Text>
          <QuestionContent value={q.explanation} />
        </div>
      ) : null}
    </Card>
  );
}

/** A stored file with View / Download. */
export function FileRow({
  name,
  mime,
  size,
  onView,
  onDownload,
}: {
  name: string;
  mime: string | null;
  size: number | null;
  onView: () => void;
  onDownload: () => void;
}) {
  const image = isImageMime(mime);
  return (
    <Flex align="center" gap={12} wrap style={{ padding: "10px 0" }}>
      <span style={adminTile(image ? "#38bdf8" : "#fb7185", image ? "#0284c7" : "#e11d48", 40)}>
        {image ? <FileImageOutlined /> : <FilePdfOutlined />}
      </span>
      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
        <Text ellipsis style={{ display: "block" }}>
          {name}
        </Text>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {image ? "Image" : "PDF"} · {formatFileSize(size)}
        </Text>
      </div>
      <Flex gap={8}>
        <Button icon={<EyeOutlined />} onClick={onView}>
          View
        </Button>
        <Button icon={<DownloadOutlined />} aria-label={`Download ${name}`} onClick={onDownload} />
      </Flex>
    </Flex>
  );
}
