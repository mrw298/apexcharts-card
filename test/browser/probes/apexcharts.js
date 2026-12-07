// ApexCharts implementation of the probe contract in test/browser/probe-contract.ts.
// This is the ONLY test file allowed to know about ApexCharts. Plain JS, injected into the page.
(() => {
  const TIMESERIES = ['line', 'scatter', undefined, null];
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const arr = (v, i) => (Array.isArray(v) ? v[i] : v);
  const num = (v) => (typeof v === 'number' && !Number.isNaN(v) ? v : null);
  const chartOf = (card) => card._apexChart;

  function yaxes(card, w) {
    if (!TIMESERIES.includes(w.config.chart.type)) return [];
    const ycfg = Array.isArray(w.config.yaxis) ? w.config.yaxis : [w.config.yaxis];
    const groups = card._yAxisConfig; // card-level grouping: [{ id, series_id: [seriesIdx] }]
    if (groups && groups.length) {
      return groups.map((g) => {
        const first = (g.series_id || [])[0];
        const y = ycfg[first] || {};
        return {
          id: g.id ?? null,
          show: y.show !== false,
          opposite: !!y.opposite,
          min: num(y.min),
          max: num(y.max),
          decimals: num(y.decimalsInFloat),
          series: [...(g.series_id || [])],
        };
      });
    }
    // No card yaxis config: one axis per Apex yaxis entry (usually one, or several via apex_config).
    return ycfg.map((y, i) => ({
      id: null,
      show: y.show !== false,
      opposite: !!y.opposite,
      min: num(y.min),
      max: num(y.max),
      decimals: num(y.decimalsInFloat),
      series: ycfg.length === 1 ? w.config.series.map((_, s) => s) : [i],
    }));
  }

  function seriesData(w, s, i, timeseries) {
    if (timeseries) return (s.data || []).map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y]));
    return [[i, w.config.series[i]]];
  }

  function legendItems(card) {
    const root = card.shadowRoot.querySelector('#graph');
    return [...root.querySelectorAll('.apexcharts-legend-series')].map((el) => {
      const marker = el.querySelector('.apexcharts-legend-marker');
      const mb = marker ? marker.getBoundingClientRect() : { width: 0 };
      return {
        text: text(el.querySelector('.apexcharts-legend-text')),
        markerVisible: mb.width > 0,
        active: !el.classList.contains('apexcharts-inactive-legend'),
      };
    });
  }

  window.__chartProbe = {
    name: 'apexcharts',

    isReady(card) {
      return !!chartOf(card) && card._dataLoaded === true && card._updating === false;
    },

    snapshot(card) {
      const chart = chartOf(card);
      const w = chart.w;
      const type = w.config.chart.type;
      const timeseries = TIMESERIES.includes(type);
      const root = card.shadowRoot.querySelector('#graph .apexcharts-canvas');
      const box = root ? root.getBoundingClientRect() : { width: 0, height: 0 };
      const ax = yaxes(card, w);
      const axisOf = (i) => {
        const k = ax.findIndex((a) => a.series.includes(i));
        return k < 0 ? null : k;
      };
      const collapsed = new Set([...(w.globals.collapsedSeriesIndices || []), ...(w.globals.ancillaryCollapsedSeriesIndices || [])]);
      const labelsOn = new Set(w.config.dataLabels.enabled ? w.config.dataLabels.enabledOnSeries || [] : []);
      const fillType = w.config.fill.type;
      const stops = w.config.fill.gradient && w.config.fill.gradient.colorStops;
      const seriesList = timeseries ? w.config.series : w.config.series.map((v, i) => ({ name: w.config.labels[i], data: v }));

      const ann = w.config.annotations || {};
      const brush = card._apexBrush ? card._apexBrush.w : null;

      return {
        kind: type,
        stacked: !!w.config.chart.stacked,
        size: { width: Math.round(box.width), height: Math.round(box.height) },
        xaxis: timeseries ? { min: num(w.config.xaxis.min), max: num(w.config.xaxis.max) } : null,
        series: seriesList.map((s, i) => {
          const c = w.config.colors[i];
          const ft = arr(fillType, i) || 'solid';
          const st = stops && Array.isArray(stops[i]) && stops[i].length ? stops[i] : null;
          return {
            name: w.globals.seriesNames[i] ?? s.name ?? String(i),
            type: timeseries ? s.type || (type === 'scatter' ? 'scatter' : 'line') : type,
            data: seriesData(w, s, i, timeseries),
            color: typeof c === 'function' ? 'threshold' : c,
            visible: !collapsed.has(i),
            yAxis: timeseries ? axisOf(i) : null,
            curve: arr(w.config.stroke.curve, i) ?? null,
            strokeWidth: num(arr(w.config.stroke.width, i)),
            dash: arr(w.config.stroke.dashArray, i) ?? null,
            opacity: num(arr(w.config.fill.opacity, i)),
            fill: ft === 'gradient' ? 'gradient' : 'solid',
            gradientStops: ft === 'gradient' && st ? st.map((x) => ({ offset: x.offset, color: x.color, opacity: x.opacity })) : null,
            stackGroup: s.group ?? null,
            dataLabelsEnabled: w.config.dataLabels.enabled && (timeseries ? labelsOn.has(i) : true),
          };
        }),
        yaxes: ax,
        annotations: {
          xLines: (ann.xaxis || []).map((a) => ({ x: a.x, label: (a.label && a.label.text) ?? null, color: a.borderColor ?? null })),
          yLines: (ann.yaxis || []).map((a) => ({ y: a.y, label: (a.label && a.label.text) ?? null, color: a.borderColor ?? null })),
          points: (ann.points || []).map((p) => ({
            x: p.x,
            y: p.y ?? null,
            label: (p.label && p.label.text) ?? null,
            seriesIndex: p.seriesIndex ?? null,
            color: (p.marker && p.marker.strokeColor) ?? null,
          })),
        },
        legend: { show: w.config.legend.show !== false, position: w.config.legend.position ?? null, items: legendItems(card) },
        dataLabels: [
          ...card.shadowRoot.querySelectorAll(
            '#graph .apexcharts-datalabels text, #graph .apexcharts-pie-label, #graph .apexcharts-datalabels-group text',
          ),
        ]
          .map(text)
          .filter((t) => t !== ''),
        brush: brush
          ? {
              xaxis: { min: num(brush.config.xaxis.min), max: num(brush.config.xaxis.max) },
              selection:
                brush.config.chart.selection && brush.config.chart.selection.xaxis
                  ? { min: brush.config.chart.selection.xaxis.min, max: brush.config.chart.selection.xaxis.max }
                  : null,
              series: brush.config.series.map((s, i) => ({ name: brush.globals.seriesNames[i], data: seriesData(brush, s, i, true) })),
            }
          : null,
      };
    },

    formatTooltip(card, seriesIndex, x, y) {
      const w = chartOf(card).w;
      const opts = { seriesIndex, dataPointIndex: 0, w };
      const xf = w.config.tooltip.x && w.config.tooltip.x.formatter;
      const yf = w.config.tooltip.y && w.config.tooltip.y.formatter;
      const strip = (v) => String(Array.isArray(v) ? v.join(' ') : v).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return { x: xf ? strip(xf(x, opts)) : String(x), y: yf ? strip(yf(y, opts)) : String(y) };
    },

    formatYAxis(card, axisIndex, value) {
      const w = chartOf(card).w;
      const ax = yaxes(card, w)[axisIndex];
      const apexIdx = ax && ax.series.length ? ax.series[0] : axisIndex;
      const f = w.globals.yLabelFormatters && w.globals.yLabelFormatters[apexIdx];
      return f ? String(f(value)) : String(value);
    },

    colorFor(card, seriesIndex, value) {
      const c = chartOf(card).w.config.colors[seriesIndex];
      return typeof c === 'function' ? c({ value, seriesIndex }) : c;
    },

    async clickLegend(card, seriesIndex) {
      const el = card.shadowRoot.querySelectorAll('#graph .apexcharts-legend-series')[seriesIndex];
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
    },
  };
})();
