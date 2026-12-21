import { BarChart, GaugeChart, LineChart, PieChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TitleComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import type { EChartsCoreOption } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";

echarts.use([LineChart, BarChart, PieChart, GaugeChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, TitleComponent, CanvasRenderer]);

/** Series colours, in order. Status colours (green/amber/red) are kept for thresholds, not series. */
export const CHART_COLORS = ["#2b78b0", "#e08a1e", "#2a9d8f", "#8e5ea2", "#c0504d", "#5b6b7a", "#7aa63c", "#d16ba5"];

const FONT = '"Segoe UI", "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif';

/** House style shared by every chart; each chart's own option is merged over it. */
const BASE: EChartsCoreOption = {
  color: CHART_COLORS,
  textStyle: { fontFamily: FONT, fontSize: 12, color: "#333333" },
  animationDuration: 200,
  grid: { left: 48, right: 16, top: 28, bottom: 28, containLabel: false },
  tooltip: {
    trigger: "axis",
    backgroundColor: "#ffffff",
    borderColor: "#cfd3d8",
    borderWidth: 1,
    padding: [6, 9],
    textStyle: { color: "#333333", fontSize: 12, fontFamily: FONT },
    extraCssText: "border-radius:2px;box-shadow:0 3px 8px rgba(0,0,0,.18);",
  },
  legend: { top: 0, right: 0, itemWidth: 14, itemHeight: 8, textStyle: { color: "#333333", fontSize: 12 } },
};

/** Axis styling to spread into xAxis / yAxis of a chart option. */
export const AXIS = {
  axisLine: { lineStyle: { color: "#9aa1a8" } },
  axisTick: { lineStyle: { color: "#9aa1a8" } },
  axisLabel: { color: "#646b72", fontSize: 11.5 },
  splitLine: { lineStyle: { color: "#eceef1" } },
} as const;

interface EChartProps {
  option: EChartsCoreOption;
  height?: number | string;
  /** Text alternative for screen readers, e.g. "A04 inlet temperature, last hour". */
  label: string;
  loading?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Called with the data index of a clicked mark (bar, point). */
  onClick?: (dataIndex: number) => void;
}

/** ECharts in a div: sets the house style, follows the container's size, and disposes on unmount. */
export function EChart({ option, height = 260, label, loading, className, style, onClick }: EChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const clickRef = useRef(onClick);
  useEffect(() => {
    clickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const instance = echarts.init(el);
    chart.current = instance;
    instance.on("click", (e) => {
      if (typeof e.dataIndex === "number") clickRef.current?.(e.dataIndex);
    });
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption({ ...BASE, ...option }, { notMerge: true });
  }, [option]);

  useEffect(() => {
    if (loading) chart.current?.showLoading("default", { text: "", color: "#2b78b0", maskColor: "rgba(255,255,255,.6)", lineWidth: 2 });
    else chart.current?.hideLoading();
  }, [loading]);

  return <div ref={ref} role="img" aria-label={label} className={className} style={{ height, width: "100%", cursor: onClick ? "pointer" : undefined, ...style }} />;
}
