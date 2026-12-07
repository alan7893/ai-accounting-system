"use client";

import { useMemo } from "react";
import {
  natureChartLabel,
  summarizeByDocumentMonth,
  summarizeByNature,
  type ExpenseBucket,
} from "@/lib/entry-summary";
import type { NatureChoice } from "@/lib/nature";
import type { Entry } from "@/lib/types";

const MONTH_COLOR = "#0f5c4c";
const NATURE_COLORS = ["#0f5c4c", "#c45c26", "#1f7a4d", "#3d6b8c", "#8a5a2a", "#4d6b5c"];

type Props = {
  entries: Entry[];
  natures: NatureChoice[];
};

function formatTotal(total: number) {
  return total.toLocaleString("zh-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function BarChart({ slices, colors }: { slices: ExpenseBucket[]; colors: string[] }) {
  const max = Math.max(0, ...slices.map((slice) => slice.total));

  return (
    <div className="bar-chart">
      {slices.map((slice, index) => {
        const width = max > 0 && slice.total > 0 ? Math.min(100, (slice.total / max) * 100) : 0;
        return (
          <div key={slice.key} className="chart-row">
            <div className="chart-row-head">
              <span className="chart-label" title={slice.label}>
                {slice.label}
              </span>
              <span className="chart-amount">
                {formatTotal(slice.total)}
                <span className="chart-count"> · {slice.count} 筆</span>
              </span>
            </div>
            <div className="chart-track" aria-hidden="true">
              <div
                className="chart-bar"
                style={{
                  width: `${width}%`,
                  minWidth: width > 0 ? 2 : 0,
                  background: colors[index % colors.length],
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function EntryCharts({ entries, natures }: Props) {
  const byMonth = useMemo(() => summarizeByDocumentMonth(entries), [entries]);
  const byNature = useMemo(
    () => summarizeByNature(entries, (nature) => natureChartLabel(nature, natures)),
    [entries, natures],
  );

  if (entries.length === 0) return null;

  return (
    <div className="chart-grid" aria-label="目前列表圖表">
      <section className="chart-card" aria-label="按發票月份">
        <h2>按發票月份</h2>
        <p className="chart-note">
          以發票日期的月份加總。沒有發票日期，或日期不是完整年月日的，歸入「未填發票日期」。未換匯，不同貨幣直接相加。
        </p>
        <BarChart slices={byMonth} colors={[MONTH_COLOR]} />
      </section>
      <section className="chart-card" aria-label="按性質">
        <h2>按性質</h2>
        <p className="chart-note">
          以性質加總，顯示科目編號和名稱。沒有性質的歸入「未分類」。未換匯，不同貨幣直接相加。
        </p>
        <BarChart slices={byNature} colors={NATURE_COLORS} />
      </section>
    </div>
  );
}
