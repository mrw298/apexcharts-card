/**
 * The library-neutral view of what the card draws.
 *
 * Browser tests assert ONLY against this shape (plus the card's own header DOM, read by the fixture).
 * Each charting library gets one probe file in test/browser/probes/<lib>.js that produces it.
 * Porting to another library = writing a new probe, then making the unchanged tests pass.
 *
 * Values are what the user would see or what was asked of the chart, never library internals.
 * Some fields are read from what the card asked for rather than from rendered pixels (x range, brush selection,
 * legend marker visibility, y-axis decimals); probes for other libraries should do the same.
 * Timestamps are epoch ms. Colours are as the card passed them (hex, rgb(), or a CSS var string).
 */
export interface ChartSnapshot {
  /** 'line' covers mixed line/area/column time-series charts. */
  kind: 'line' | 'scatter' | 'pie' | 'donut' | 'radialBar';
  stacked: boolean;
  /** Rendered size of the main chart, px, rounded. */
  size: { width: number; height: number };
  /** Visible x range of the main chart, null if the library chooses it. */
  xaxis: { min: number | null; max: number | null } | null;
  series: SeriesSnapshot[];
  /** Distinct y-axes, in config order. Empty for pie/donut/radialBar. */
  yaxes: YAxisSnapshot[];
  annotations: {
    /** Vertical lines, e.g. the `now` marker, plus user ones. */
    xLines: { x: number; label: string | null; color: string | null }[];
    /** Horizontal lines (user annotations). */
    yLines: { y: number; label: string | null; color: string | null }[];
    /** Point markers with labels, e.g. `extremas`. Label texts are whitespace-collapsed. */
    points: { x: number; y: number | null; label: string | null; seriesIndex: number | null; color: string | null }[];
  };
  legend: {
    show: boolean;
    position: string | null;
    /** One per series, in series order. `text` is the full visible legend text, whitespace-collapsed. */
    items: { text: string; markerVisible: boolean; active: boolean }[];
  };
  /** Visible data-label texts, series by series then point by point, whitespace-collapsed. */
  dataLabels: string[];
  brush: BrushSnapshot | null;
}

export interface SeriesSnapshot {
  name: string;
  /** line | area | column | scatter for time-series; the chart kind for pie/donut/radialBar slices. */
  type: string;
  /** Time-series: [[t, v]] in draw order. pie/donut/radialBar: [[index, value]] with one point. */
  data: [number, number | null][];
  /** Colour as given to the chart, or 'threshold' when colour depends on the value (see probe.colorFor). */
  color: string;
  visible: boolean;
  /** Index into ChartSnapshot.yaxes, or null. */
  yAxis: number | null;
  curve: string | null;
  strokeWidth: number | null;
  dash: number | number[] | null;
  opacity: number | null;
  fill: 'solid' | 'gradient';
  /** Vertical gradient stops for colour thresholds: offset 0..100 from top. */
  gradientStops: { offset: number; color: string; opacity: number }[] | null;
  stackGroup: string | null;
  dataLabelsEnabled: boolean;
}

export interface YAxisSnapshot {
  /** The card `yaxis[].id`, or null when no yaxis config was given. */
  id: string | null;
  show: boolean;
  opposite: boolean;
  min: number | null;
  max: number | null;
  /** Decimals the card asked for. What ticks actually show is formatYAxis(); they can differ (see axes.spec). */
  decimals: number | null;
  /** Series indexes (into ChartSnapshot.series) plotted on this axis. */
  series: number[];
}

export interface BrushSnapshot {
  xaxis: { min: number | null; max: number | null };
  selection: { min: number; max: number } | null;
  /** Rendered size of the brush chart, px, rounded. */
  size: { width: number; height: number };
  series: { name: string; data: [number, number | null][]; strokeWidth: number | null; opacity: number | null; curve: string | null }[];
}

/** A box in px from the main chart's top-left corner, rounded. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the main chart put its parts, as drawn. */
export interface LayoutSnapshot {
  /** The plot area (inside the axes). */
  plot: Box;
  /** The whole legend, or null when none is drawn. */
  legend: Box | null;
  /** The x-axis with its tick labels and title, or null when hidden. */
  xAxis: Box | null;
  /** Values of the tick labels drawn on each y-axis, in config order, ascending. */
  yTicks: number[][];
}

/** Methods every probe exposes on window.__chartProbe. `card` is the <apexcharts-card> element. */
export interface ChartProbe {
  name: string;
  /** True once the first data load has been drawn and no update is in flight. */
  isReady(card: Element): boolean;
  snapshot(card: Element): ChartSnapshot;
  layout(card: Element): LayoutSnapshot;
  /** Tooltip texts for a point, as the user would see them. */
  formatTooltip(card: Element, seriesIndex: number, x: number, y: number): { x: string; y: string };
  /** Y-axis tick label text for a value on a given axis. */
  formatYAxis(card: Element, axisIndex: number, value: number): string;
  /** Colour used for a point of `value` in series `seriesIndex` (resolves value-dependent colours). */
  colorFor(card: Element, seriesIndex: number, value: number): string;
  /** Toggle a series by clicking its legend item. */
  clickLegend(card: Element, seriesIndex: number): Promise<void>;
}

/** The card's own header, read straight from its DOM by the fixture (library-independent). */
export interface HeaderSnapshot {
  title: string | null;
  states: { value: string; uom: string | null; name: string | null; color: string | null; clickable: boolean }[];
  lastUpdated: string | null;
  version: string | null;
  warning: string | null;
  loading: boolean;
}
