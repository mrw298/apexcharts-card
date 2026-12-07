// ApexCharts implementation of the probe contract in test/browser/probe-contract.ts.
// This is the ONLY test file allowed to know about ApexCharts. Plain JS, injected into the page.
(() => {
  const TIMESERIES = ['line', 'scatter', undefined, null];
  const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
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

  function legendItems(card, w) {
    const root = card.shadowRoot.querySelector('#graph');
    const sizes = w.config.legend.markers && w.config.legend.markers.size;
    return [...root.querySelectorAll('.apexcharts-legend-series')].map((el) => {
      const i = Number(el.getAttribute('rel')) - 1;
      const size = Array.isArray(sizes) ? sizes[i] : sizes;
      const marker = el.querySelector('.apexcharts-legend-marker');
      const mb = marker ? marker.getBoundingClientRect() : { width: 0 };
      return {
        text: text(el.querySelector('.apexcharts-legend-text')),
        // The marker element keeps its box when the card sets its size to 0, so read the size asked for.
        markerVisible: typeof size === 'number' ? size > 0 : mb.width > 0,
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
            // Ungrouped series get an internal 'apexcharts-axis-N' group; report only the card's stack_group.
            stackGroup: s.group && !String(s.group).startsWith('apexcharts-') ? s.group : null,
            // pie/donut: the card's formatter blanks slices whose series sets show.datalabels: false.
            dataLabelsEnabled:
              w.config.dataLabels.enabled &&
              (timeseries ? labelsOn.has(i) : ((card._config.series_in_graph[i] || {}).show || {}).datalabels !== false),
          };
        }),
        yaxes: ax,
        annotations: {
          xLines: (ann.xaxis || []).map((a) => ({ x: a.x, label: a.label && a.label.text != null ? norm(a.label.text) : null, color: a.borderColor ?? null })),
          yLines: (ann.yaxis || []).map((a) => ({ y: a.y, label: a.label && a.label.text != null ? norm(a.label.text) : null, color: a.borderColor ?? null })),
          points: (ann.points || []).map((p) => ({
            x: p.x,
            y: p.y ?? null,
            label: p.label && p.label.text != null ? norm(p.label.text) : null,
            seriesIndex: p.seriesIndex ?? null,
            color: (p.marker && p.marker.strokeColor) ?? null,
          })),
        },
        legend: (() => {
          const items = legendItems(card, w);
          // Visible only if the library actually drew legend items (it hides single-series legends itself).
          return { show: w.config.legend.show !== false && items.length > 0, position: w.config.legend.position ?? null, items };
        })(),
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
              size: (() => {
                const b = card.shadowRoot.querySelector('#brush .apexcharts-canvas');
                const r = b ? b.getBoundingClientRect() : { width: 0, height: 0 };
                return { width: Math.round(r.width), height: Math.round(r.height) };
              })(),
              series: brush.config.series.map((s, i) => ({
                name: brush.globals.seriesNames[i],
                data: seriesData(brush, s, i, true),
                strokeWidth: num(arr(brush.config.stroke.width, i)),
                opacity: num(arr(brush.config.fill.opacity, i)),
                curve: arr(brush.config.stroke.curve, i) ?? null,
              })),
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
      // Without an x formatter the library formats the timestamp itself (e.g. from tooltip.x.format).
      const chart = chartOf(card);
      const xText = xf
        ? xf(x, opts)
        : chart.formatters
          ? chart.formatters.xLabelFormat(w.globals.ttKeyFormatter, x, x, { i: undefined, w })
          : x;
      return { x: strip(xText), y: yf ? strip(yf(y, opts)) : String(y) };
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

    layout(card) {
      const w = chartOf(card).w;
      const root = card.shadowRoot.querySelector('#graph .apexcharts-canvas');
      const o = root.getBoundingClientRect();
      const box = (els) => {
        const rs = els.filter(Boolean).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
        if (!rs.length) return null;
        const [x, y] = [Math.min(...rs.map((r) => r.left)), Math.min(...rs.map((r) => r.top))];
        const [r, b] = [Math.max(...rs.map((r) => r.right)), Math.max(...rs.map((r) => r.bottom))];
        return { x: Math.round(x - o.left), y: Math.round(y - o.top), width: Math.round(r - x), height: Math.round(b - y) };
      };
      const g = w.globals;
      return {
        plot: { x: Math.round(g.translateX), y: Math.round(g.translateY), width: Math.round(g.gridWidth), height: Math.round(g.gridHeight) },
        legend: box([...root.querySelectorAll('.apexcharts-legend-series')]),
        xAxis: box([root.querySelector('.apexcharts-xaxis'), root.querySelector('.apexcharts-xaxis-title')]),
        yTicks: (g.yAxisScale || []).map((s) => [...(s.result || [])].sort((a, b) => a - b)),
      };
    },

    async clickLegend(card, seriesIndex) {
      const el = card.shadowRoot.querySelectorAll('#graph .apexcharts-legend-series')[seriesIndex];
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
    },
  };
})();
