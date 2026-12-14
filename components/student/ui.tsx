"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, Flex, Result, Segmented, Skeleton, Tag, Typography, theme } from "antd";
import {
  CheckCircleFilled,
  CloseCircleFilled,
  MinusCircleFilled,
  ReloadOutlined,
} from "@ant-design/icons";
import { QuestionContent } from "@/components/QuestionContent";

const { Title, Text } = Typography;

/**
 * Shared building blocks for the student screens (F20) so every list/attempt/review
 * looks and behaves the same: page header, loading skeleton, error-with-retry, status
 * filter tabs, tappable answer options and the graded review.
 */

export function StudentPageHeader({
  title,
  subtitle,
  extra,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <Flex justify="space-between" align="flex-end" gap={12} wrap style={{ marginBottom: 16 }}>
      <div style={{ minWidth: 0 }}>
        <Title level={3} style={{ margin: 0, letterSpacing: "-0.01em" }}>
          {title}
        </Title>
        {subtitle ? (
          <Text type="secondary" style={{ display: "block", marginTop: 2 }}>
            {subtitle}
          </Text>
        ) : null}
      </div>
      {extra}
    </Flex>
  );
}

/** Placeholder cards while a list loads — keeps the layout from jumping. */
export function ListSkeleton({ rows = 3, grid = false }: { rows?: number; grid?: boolean }) {
  return (
    <div className={grid ? "stu-grid" : undefined} style={grid ? undefined : { display: "grid", gap: 12 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Card key={i} styles={{ body: { padding: 16 } }}>
          <Flex gap={12}>
            <Skeleton.Avatar active shape="square" size={44} />
            <Skeleton active title={{ width: "60%" }} paragraph={{ rows: 1, width: "40%" }} style={{ flex: 1 }} />
          </Flex>
        </Card>
      ))}
    </div>
  );
}

/** A friendly load failure with a Retry button (never a dead end). */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card>
      <Result
        status="warning"
        title="Couldn't load this"
        subTitle={message}
        extra={
          <Button type="primary" icon={<ReloadOutlined />} onClick={onRetry}>
            Try again
          </Button>
        }
        style={{ padding: "16px 0" }}
      />
    </Card>
  );
}

export type FilterOption<T extends string> = { value: T; label: string; count?: number };

/** Status filter tabs with counts; scrolls sideways on very narrow phones. */
export function FilterTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: FilterOption<T>[];
}) {
  return (
    <div className="stu-filter" style={{ marginBottom: 16 }}>
      <Segmented<T>
        value={value}
        onChange={onChange}
        options={options.map((o) => ({
          value: o.value,
          label: (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 2px" }}>
              {o.label}
              {o.count != null && (
                <span className="stu-count" aria-label={`${o.count} items`}>
                  {o.count}
                </span>
              )}
            </span>
          ),
        }))}
      />
    </div>
  );
}

type Option = { key: string; text: string };

/**
 * Answer choices as large tappable cards (radio semantics). Used by the test player
 * and the homework attempt so both feel identical.
 */
export function OptionList({
  options,
  value,
  onChange,
  name,
}: {
  options: Option[];
  value: string | undefined;
  onChange: (key: string) => void;
  name: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} style={{ display: "grid", gap: 10 }}>
      {options.map((o) => {
        const selected = value === o.key;
        return (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.key)}
            className={`stu-option tap${selected ? " is-selected" : ""}`}
          >
            <span className="stu-option-key">{o.key}</span>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{o.text}</span>
            {selected && <CheckCircleFilled className="stu-option-check" />}
          </button>
        );
      })}
    </div>
  );
}

export type ReviewItem = {
  id: string;
  text: string;
  options: Option[];
  correctKey: string;
  chosenKey: string | null;
  isCorrect: boolean;
  explanation: string | null;
};

type ReviewFilter = "all" | "correct" | "wrong" | "skipped";

const reviewKind = (r: ReviewItem): Exclude<ReviewFilter, "all"> =>
  r.isCorrect ? "correct" : r.chosenKey == null ? "skipped" : "wrong";

/** Graded answer review with an All / Correct / Wrong / Skipped filter. */
export function ReviewList({ items }: { items: ReviewItem[] }) {
  const { token } = theme.useToken();
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const count = (k: Exclude<ReviewFilter, "all">) => items.filter((r) => reviewKind(r) === k).length;
  const shown = items
    .map((r, i) => ({ r, n: i + 1 }))
    .filter(({ r }) => filter === "all" || reviewKind(r) === filter);

  return (
    <div>
      <FilterTabs<ReviewFilter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: "All", count: items.length },
          { value: "correct", label: "Correct", count: count("correct") },
          { value: "wrong", label: "Wrong", count: count("wrong") },
          { value: "skipped", label: "Skipped", count: count("skipped") },
        ]}
      />
      {shown.length === 0 ? (
        <Card>
          <Text type="secondary">Nothing here.</Text>
        </Card>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {shown.map(({ r, n }) => {
            const kind = reviewKind(r);
            return (
              <Card key={r.id} styles={{ body: { padding: 16 } }}>
                <Flex gap={10} align="flex-start" style={{ marginBottom: 12 }}>
                  {kind === "correct" ? (
                    <CheckCircleFilled style={{ color: token.colorSuccess, fontSize: 18, marginTop: 3 }} />
                  ) : kind === "wrong" ? (
                    <CloseCircleFilled style={{ color: token.colorError, fontSize: 18, marginTop: 3 }} />
                  ) : (
                    <MinusCircleFilled style={{ color: token.colorWarning, fontSize: 18, marginTop: 3 }} />
                  )}
                  <div className="question-stem" style={{ flex: 1, minWidth: 0 }}>
                    <Text strong className="question-stem-no">Q{n}.</Text>
                    <QuestionContent value={r.text} className="question-stem-body" />
                  </div>
                  {kind === "skipped" && <Tag color="warning" style={{ marginInlineEnd: 0 }}>Skipped</Tag>}
                </Flex>
                <div style={{ display: "grid", gap: 6 }}>
                  {r.options.map((o) => {
                    const isCorrect = o.key === r.correctKey;
                    const isChosen = o.key === r.chosenKey;
                    const bg = isCorrect ? token.colorSuccessBg : isChosen ? token.colorErrorBg : undefined;
                    const border = isCorrect
                      ? token.colorSuccessBorder
                      : isChosen
                        ? token.colorErrorBorder
                        : token.colorBorderSecondary;
                    return (
                      <Flex
                        key={o.key}
                        align="center"
                        gap={10}
                        style={{
                          padding: "8px 12px",
                          borderRadius: 10,
                          border: `1px solid ${border}`,
                          background: bg,
                        }}
                      >
                        <Text strong style={{ width: 18 }}>{o.key}</Text>
                        <Text style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{o.text}</Text>
                        {isCorrect && (
                          <Text type="success" strong style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                            {isChosen ? "Your answer ✓" : "Correct"}
                          </Text>
                        )}
                        {isChosen && !isCorrect && (
                          <Text type="danger" strong style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                            Your answer
                          </Text>
                        )}
                      </Flex>
                    );
                  })}
                </div>
                {r.explanation && (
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
                    <QuestionContent value={r.explanation} />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A big-number stat tile (score, correct, percentage …). */
export function StatTile({
  label,
  value,
  suffix,
  from,
  to,
}: {
  label: string;
  value: ReactNode;
  suffix?: ReactNode;
  from?: string;
  to?: string;
}) {
  const gradient = Boolean(from && to);
  return (
    <Card
      className={gradient ? "stu-rail" : undefined}
      style={gradient ? { ["--a" as string]: from, ["--b" as string]: to } : undefined}
      styles={{ body: { padding: "14px 16px", paddingLeft: gradient ? 20 : 16 } }}
    >
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Text>
      <div
        className={gradient ? "stu-gradient-text" : undefined}
        style={{
          fontSize: 28,
          fontWeight: 800,
          lineHeight: 1.15,
          letterSpacing: "-0.02em",
          ...(gradient ? { ["--a" as string]: from, ["--b" as string]: to } : {}),
        }}
      >
        {value}
        {suffix != null && <span style={{ fontSize: 15, fontWeight: 600 }}> {suffix}</span>}
      </div>
    </Card>
  );
}
