// Apache ECharts implementation of the probe contract in test/browser/probe-contract.ts.
// Reads what ECharts was given (chart.getOption()) and what it renders. Values the contract says come from
// "what was asked" (colours as passed, requested decimals, brush selection) are read from the card's adapter
// (card._apexChart, an EChart holding the ApexCharts-shaped options). Plain JS, injected into the page.
(() => {
  const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
  const arr = (v, i) => (Array.isArray(v) ? v[i] : v);
  const num = (v) => (typeof v === 'number' && !Number.isNaN(v) ? v : null);
  const POLAR = ['pie', 'donut', 'radialBar'];
  /** ECharts rich text ({b|text}) and formatter output → visible text. */
  const unrich = (s) => norm(String(s ?? '').replace(/\{[a-zA-Z0-9_]+\|/g, '').replace(/\}/g, ''));
  const adapterOf = (card) => card._apexChart;
  const userSeries = (option) => (option.series || []).filter((s) => !String(s.id ?? '').startsWith('__'));

  function boxOf(card, sel) {
    const el = card.shadowRoot.querySelector(sel);
    const r = el ? el.getBoundingClientRect() : { width: 0, height: 0 };
    return { width: Math.round(r.width), height: Math.round(r.height) };
  }

  function yaxes(card, a, option) {
    if (POLAR.includes(a.w.config.chart.type)) return [];
    const asked = Array.isArray(a.w.config.yaxis) ? a.w.config.yaxis : [a.w.config.yaxis || {}];
    const drawn = option.yAxis || [];
    const one = (k, id, series) => ({
      id,
      show: (drawn[k] || {}).show !== false,
      opposite: (drawn[k] || {}).position === 'right',
      min: num((drawn[k] || {}).min),
      max: num((drawn[k] || {}).max),
      decimals: num((asked[k] || {}).decimalsInFloat),
      series,
    });
    const groups = card._yAxisConfig;
    if (groups && groups.length) return groups.map((g) => one((g.series_id || [])[0] ?? 0, g.id ?? null, [...(g.series_id || [])]));
    return drawn.map((_, k) => one(k, null, drawn.length === 1 ? userSeries(option).map((_s, i) => i) : [k]));
  }

  function seriesType(s) {
    if (s.type === 'bar') return 'column';
    if (s.type === 'scatter') return 'scatter';
    return s.areaStyle ? 'area' : 'line';
  }

  function curveOf(s, askedCurve) {
    if (s.type !== 'line') return askedCurve ?? null;
    if (s.step) return 'stepline';
    if (s.smooth && s.smoothMonotone) return 'monotoneCubic';
    if (s.smooth) return 'smooth';
    return 'straight';
  }

  /** '#rgb', '#rrggbb', '#rrggbbaa', 'rgb()' or 'rgba()' → [r, g, b, a], else null. */
  function rgbaOf(c) {
    const s = String(c).trim().toLowerCase();
    let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    if (m) {
      const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
      return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
    }
    m = s.match(/^rgba?\(([^)]*)\)$/);
    if (!m) return null;
    const p = m[1].split(',').map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }

  function gradientObj(s) {
    return [s.areaStyle && s.areaStyle.color, s.lineStyle && s.lineStyle.color, s.itemStyle && s.itemStyle.color].find(
      (x) => x && typeof x === 'object' && Array.isArray(x.colorStops),
    );
  }

  /**
   * Vertical (colour threshold) stops as ECharts got them. ECharts stops have no opacity of their own, so the card's
   * stop colour and opacity are folded into one rgba colour; a stop is reported as the card's {color, opacity} only
   * when the colour ECharts got paints exactly that, otherwise as ECharts' colour with opacity 1.
   */
  function gradientOf(s, asked) {
    const c = gradientObj(s);
    if (!c || c.x !== c.x2) return null;
    return c.colorStops.map((st, k) => {
      const offset = Math.round(st.offset * 1000) / 10;
      const want = (asked || [])[k];
      const got = rgbaOf(st.color);
      const exp = want && rgbaOf(want.color);
      const same =
        got && exp && [0, 1, 2].every((j) => got[j] === exp[j]) && Math.abs(got[3] - exp[3] * (want.opacity ?? 1)) < 0.005;
      return same ? { offset, color: want.color, opacity: want.opacity } : { offset, color: st.color, opacity: 1 };
    });
  }

  /** Texts of the radialBar centre labels (graphic group 'radial-labels'). */
  function graphicTexts(option) {
    // getOption() flattens a group's children into `elements`, each pointing back with parentId.
    return (option.graphic || [])
      .flatMap((g) => g.elements || [g])
      .filter((e) => e.parentId === 'radial-labels')
      .map((e) => unrich(e.style && e.style.text))
      .filter((t) => t !== '');
  }

  function formattedLabels(ec, option) {
    const out = [];
    const model = ec.getModel();
    (option.series || []).forEach((s, i) => {
      if (String(s.id ?? '').startsWith('__')) return;
      const sm = model.getSeriesByIndex(i);
      if (!sm) return;
      const data = sm.getData();
      for (let d = 0; d < data.count(); d++) {
        const item = data.getItemModel(d);
        if (!item.get(['label', 'show'])) continue;
        const t = sm.getFormattedLabel(d, 'normal');
        if (t !== undefined && t !== null && norm(unrich(t)) !== '') out.push(unrich(t));
      }
    });
    return out.concat(graphicTexts(option));
  }

  function markers(option) {
    const xLines = [];
    const yLines = [];
    const points = [];
    (option.series || []).forEach((s, i) => {
      ((s.markLine && s.markLine.data) || []).forEach((d) => {
        const label = d.label && d.label.formatter != null ? norm(d.label.formatter) : null;
        const color = (d.lineStyle && d.lineStyle.color) ?? null;
        if (d.xAxis !== undefined) xLines.push({ x: d.xAxis, label, color });
        else if (d.yAxis !== undefined) yLines.push({ y: d.yAxis, label, color });
      });
      ((s.markPoint && s.markPoint.data) || []).forEach((d) => {
        points.push({
          x: d.coord[0],
          y: d.coord[1] ?? null,
          label: d.label && d.label.formatter != null ? norm(d.label.formatter) : null,
          seriesIndex: d.seriesIndex ?? (String(s.id ?? '').startsWith('__') ? null : i),
          color: (d.itemStyle && (d.itemStyle.borderColor ?? d.itemStyle.color)) ?? null,
        });
      });
    });
    return { xLines, yLines, points };
  }

  window.__chartProbe = {
    name: 'echarts',

    isReady(card) {
      const a = adapterOf(card);
      return !!a && !!a.chart && card._dataLoaded === true && card._updating === false;
    },

    snapshot(card) {
      const a = adapterOf(card);
      const ec = a.chart;
      const option = ec.getOption();
      const cfg = a.w.config;
      const type = cfg.chart.type || 'line';
      const polar = POLAR.includes(type);
      const ax = yaxes(card, a, option);
      const axisOf = (i) => {
        const k = ax.findIndex((x) => x.series.includes(i));
        return k < 0 ? null : k;
      };
      const legend = (option.legend || [])[0] || { show: false, data: [] };
      const selected = legend.selected || {};
      const colors = cfg.colors || [];
      const colorAt = (i) => {
        const c = colors.length ? colors[i % colors.length] : undefined;
        return typeof c === 'function' ? 'threshold' : c ?? null;
      };

      let series;
      if (type === 'radialBar') {
        // One polar bar series per ring. Labels: the single-bar centre texts, or with several bars the hovered
        // bar's name and value (a tooltip pinned to the centre).
        const tip = (option.tooltip || [])[0];
        const labelled = graphicTexts(option).length > 0 || !!(tip && tip.show);
        series = userSeries(option).map((s, i) => ({
          name: s.name,
          type,
          data: [[i, num(s.data[0].value[1])]],
          color: colorAt(i),
          visible: selected[s.name] !== false,
          yAxis: null,
          curve: arr(cfg.stroke && cfg.stroke.curve, i) ?? null,
          strokeWidth: num(arr(cfg.stroke && cfg.stroke.width, i)),
          dash: arr(cfg.stroke && cfg.stroke.dashArray, i) ?? null,
          opacity: num(arr(cfg.fill && cfg.fill.opacity, i)),
          fill: 'solid',
          gradientStops: null,
          stackGroup: null,
          dataLabelsEnabled: labelled,
        }));
      } else if (polar) {
        const s = userSeries(option)[0] || { data: [] };
        series = (s.data || []).map((d, i) => ({
          name: d.name,
          type,
          data: [[i, typeof d.value === 'number' ? d.value : num(cfg.series[i])]],
          color: colorAt(i),
          visible: selected[d.name] !== false,
          yAxis: null,
          curve: arr(cfg.stroke && cfg.stroke.curve, i) ?? null,
          strokeWidth: num(d.itemStyle && d.itemStyle.borderWidth) ?? num(arr(cfg.stroke && cfg.stroke.width, i)),
          dash: arr(cfg.stroke && cfg.stroke.dashArray, i) ?? null,
          opacity: num(arr(cfg.fill && cfg.fill.opacity, i)),
          fill: 'solid',
          gradientStops: null,
          stackGroup: null,
          dataLabelsEnabled: !!((d.label && d.label.show) ?? (s.label && s.label.show)),
        }));
      } else {
        series = userSeries(option).map((s, i) => {
          const allStops = (cfg.fill && cfg.fill.gradient && cfg.fill.gradient.colorStops) || [];
          const stops = gradientOf(s, Array.isArray(allStops[i]) ? allStops[i] : allStops);
          const askedDash = arr(cfg.stroke && cfg.stroke.dashArray, i);
          const lineType = s.lineStyle && s.lineStyle.type;
          return {
            // Repeated names carry zero-width-space suffixes (see seriesKey in src/echarts/util.ts).
            name: s.name.replace(/\u200b/g, ''),
            type: seriesType(s),
            data: (s.data || []).map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.value[0], p.value[1]])),
            color: colorAt(i),
            visible: selected[s.name] !== false,
            yAxis: axisOf(i),
            curve: curveOf(s, arr(cfg.stroke && cfg.stroke.curve, i)),
            strokeWidth:
              s.type === 'line'
                ? num(s.lineStyle && s.lineStyle.width)
                : s.type === 'bar'
                  ? num(s.itemStyle && s.itemStyle.borderWidth) ?? num(arr(cfg.stroke && cfg.stroke.width, i))
                  : num(arr(cfg.stroke && cfg.stroke.width, i)),
            dash: Array.isArray(lineType) ? lineType[0] : askedDash ?? null,
            opacity: s.areaStyle
              ? num(s.areaStyle.opacity)
              : s.type === 'line'
                ? num(arr(cfg.fill && cfg.fill.opacity, i))
                : num(s.itemStyle && s.itemStyle.opacity),
            fill: gradientObj(s) ? 'gradient' : 'solid',
            gradientStops: stops,
            stackGroup: s.stack && s.stack !== 'stacked' ? s.stack : null,
            dataLabelsEnabled: !!(s.label && s.label.show),
          };
        });
      }

      const brushA = card._apexBrush;
      let brush = null;
      if (brushA && brushA.chart) {
        const bo = brushA.chart.getOption();
        const sel = brushA.w.config.chart && brushA.w.config.chart.selection && brushA.w.config.chart.selection.xaxis;
        brush = {
          xaxis: { min: num(bo.xAxis[0].min), max: num(bo.xAxis[0].max) },
          selection: sel ? { min: sel.min, max: sel.max } : null,
          size: boxOf(card, '#brush'),
          series: userSeries(bo).map((s, i) => ({
            name: s.name,
            data: (s.data || []).map((p) => [p[0], p[1]]),
            strokeWidth: s.type === 'line' ? num(s.lineStyle && s.lineStyle.width) : num(arr(brushA.w.config.stroke && brushA.w.config.stroke.width, i)),
            opacity: s.areaStyle ? num(s.areaStyle.opacity) : num(arr(brushA.w.config.fill && brushA.w.config.fill.opacity, i)),
            curve: curveOf(s, arr(brushA.w.config.stroke && brushA.w.config.stroke.curve, i)),
          })),
        };
      }

      return {
        kind: type,
        stacked: !!cfg.chart.stacked,
        size: boxOf(card, '#graph'),
        xaxis: polar ? null : { min: num(option.xAxis[0].min), max: num(option.xAxis[0].max) },
        series,
        yaxes: ax,
        annotations: markers(option),
        legend: {
          show: legend.show !== false,
          position: cfg.legend && cfg.legend.position != null ? cfg.legend.position : null,
          items:
            legend.show === false
              ? []
              : (legend.data || []).map((d) => {
                  const name = typeof d === 'string' ? d : d.name;
                  return {
                    text: unrich(typeof legend.formatter === 'function' ? legend.formatter(name) : name),
                    markerVisible: !(typeof d === 'object' && d.icon === 'none'),
                    active: selected[name] !== false,
                  };
                }),
        },
        dataLabels: formattedLabels(ec, option),
        brush,
      };
    },

    layout(card) {
      const ec = adapterOf(card).chart;
      const model = ec.getModel();
      const r = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) });
      const viewBox = (m) => {
        const view = m && ec.getViewOfComponentModel(m);
        if (!view || !m.get('show')) return null;
        const b = view.group.getBoundingRect().clone();
        view.group.updateTransform();
        if (view.group.transform) b.applyTransform(view.group.transform);
        return b.width && b.height ? r(b) : null;
      };
      const yAxes = model.getComponent('yAxis') ? model.queryComponents({ mainType: 'yAxis' }) : [];
      return {
        plot: r(model.getComponent('grid').coordinateSystem.getRect()),
        legend: viewBox(model.getComponent('legend')),
        xAxis: viewBox(model.getComponent('xAxis')),
        yTicks: yAxes.map((m) =>
          m.axis
            .getTicksCoords()
            .map((t) => Number(t.tickValue))
            .sort((a, b) => a - b),
        ),
      };
    },

    formatTooltip(card, seriesIndex, x, y) {
      const a = adapterOf(card);
      return { x: a.formatTooltipX(x, seriesIndex), y: a.formatTooltipY(seriesIndex, y) };
    },

    formatYAxis(card, axisIndex, value) {
      const a = adapterOf(card);
      const option = a.chart.getOption();
      const ax = yaxes(card, a, option)[axisIndex];
      const k = ax && ax.series.length && card._yAxisConfig ? ax.series[0] : axisIndex;
      const f = option.yAxis[k] && option.yAxis[k].axisLabel && option.yAxis[k].axisLabel.formatter;
      return typeof f === 'function' ? String(f(value, 0)) : String(value);
    },

    colorFor(card, seriesIndex, value) {
      const colors = adapterOf(card).w.config.colors || [];
      const c = colors[seriesIndex % colors.length];
      return typeof c === 'function' ? c({ value, seriesIndex, w: adapterOf(card).w }) : c;
    },

    async clickLegend(card, seriesIndex) {
      const a = adapterOf(card);
      const name = POLAR.includes(a.w.config.chart.type)
        ? a.w.globals.seriesNames[seriesIndex]
        : userSeries(a.chart.getOption())[seriesIndex].name;
      a.chart.dispatchAction({ type: 'legendToggleSelect', name });
      await new Promise((r) => setTimeout(r, 300));
    },
  };
})();
