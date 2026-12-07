// In-page fake Home Assistant. Injected by test/browser/fixture.ts. Plain JS, no imports.
// window.__makeHass(spec) returns a hass-like object the card accepts.
//
// spec = {
//   language?: 'en', locale?: { language, number_format, time_format, time_zone }, timeZone?: 'UTC',
//   entities: {
//     'sensor.x': {
//       state: '21.5',                     // current state (string); default: last history value
//       attributes?: { unit_of_measurement, friendly_name, ... },
//       history?: [[ms, value | null | string, attributes?], ...],   // recorder history, any order
//       statistics?: [{ start: ms, end?: ms, mean, min, max, sum, state, change }, ...],
//     },
//   },
// }
// Every API call is recorded in hass.__calls for assertions on fetching behaviour.
(() => {
  const iso = (t) => new Date(t).toISOString();

  window.__makeHass = (spec) => {
    const entities = spec.entities || {};
    const calls = [];
    const states = {};
    for (const [id, e] of Object.entries(entities)) {
      const hist = [...(e.history || [])].sort((a, b) => a[0] - b[0]);
      const last = hist[hist.length - 1];
      const state = e.state !== undefined ? String(e.state) : last ? String(last[1]) : 'unknown';
      const when = last ? last[0] : Date.now();
      states[id] = {
        entity_id: id,
        state,
        attributes: { friendly_name: id.split('.')[1], ...(e.attributes || {}) },
        last_changed: iso(when),
        last_updated: iso(when),
        context: { id: 'ctx', parent_id: null, user_id: null },
      };
    }

    const hass = {
      states,
      language: spec.language || 'en',
      locale: spec.locale || { language: spec.language || 'en', number_format: 'language', time_format: 'language', time_zone: 'local' },
      config: { time_zone: spec.timeZone || 'UTC', unit_system: { temperature: '°C' } },
      user: { id: 'u1', name: 'test', is_admin: true },
      themes: { darkMode: false },
      __calls: calls,
      __spec: spec,

      // GET history/period/<start>?filter_entity_id=..&end_time=..&skip_initial_state&significant_changes_only=0
      async callApi(method, path) {
        calls.push({ kind: 'callApi', method, path });
        const url = new URL('http://h/' + path);
        const startStr = decodeURIComponent(url.pathname.split('/')[3] || '');
        const start = startStr ? new Date(startStr).getTime() : -Infinity;
        const end = url.searchParams.get('end_time') ? new Date(url.searchParams.get('end_time')).getTime() : Infinity;
        const id = url.searchParams.get('filter_entity_id');
        const skipInitial = url.searchParams.has('skip_initial_state');
        const e = entities[id];
        if (!e || !e.history) return [[]];
        const hist = [...e.history].sort((a, b) => a[0] - b[0]);
        const toState = ([t, v, attrs]) => ({
          entity_id: id,
          state: v === null ? 'unavailable' : String(v),
          attributes: { ...(e.attributes || {}), ...(attrs || {}) },
          last_changed: iso(t),
          last_updated: iso(t),
        });
        const out = [];
        // Like HA: without skip_initial_state, the state in force at `start` is reported at `start`.
        if (!skipInitial) {
          const before = hist.filter((p) => p[0] <= start).pop();
          if (before) out.push(toState([start, before[1], before[2]]));
        }
        for (const p of hist) if (p[0] > start && p[0] <= end) out.push(toState(p));
        return [out];
      },

      async callWS(msg) {
        calls.push({ kind: 'callWS', msg });
        if (msg.type === 'recorder/statistics_during_period') {
          const start = new Date(msg.start_time).getTime();
          const end = msg.end_time ? new Date(msg.end_time).getTime() : Infinity;
          const out = {};
          for (const id of msg.statistic_ids) {
            const e = entities[id];
            if (!e || !e.statistics) continue;
            out[id] = e.statistics
              .filter((s) => s.start >= start && s.start < end)
              .map((s) => ({
                statistic_id: id,
                start: iso(s.start),
                end: iso(s.end ?? s.start + 3600000),
                last_reset: null,
                mean: s.mean ?? null,
                min: s.min ?? null,
                max: s.max ?? null,
                sum: s.sum ?? null,
                state: s.state ?? null,
                change: s.change ?? null,
              }));
          }
          return out;
        }
        throw new Error('fake hass: unsupported WS message ' + msg.type);
      },

      async callService(domain, service, data) {
        calls.push({ kind: 'callService', domain, service, data });
      },
    };
    return hass;
  };

  // Home Assistant's frontend registers <mwc-ripple>; the card's action handler calls these methods on it.
  if (!customElements.get('mwc-ripple')) {
    customElements.define(
      'mwc-ripple',
      class extends HTMLElement {
        startPress() {}
        endPress() {}
        startFocus() {}
        endFocus() {}
        startHover() {}
        endHover() {}
      },
    );
  }

  // Return a new hass object with some entity states replaced, as HA does on state change.
  window.__withStates = (hass, changes, when) => {
    const states = { ...hass.states };
    for (const [id, c] of Object.entries(changes)) {
      const t = when ?? Date.now();
      const prev = states[id] || { entity_id: id, attributes: { friendly_name: id.split('.')[1] }, context: { id: 'ctx' } };
      states[id] = {
        ...prev,
        state: String(c.state ?? prev.state),
        attributes: { ...prev.attributes, ...(c.attributes || {}) },
        last_changed: iso(t),
        last_updated: iso(t),
      };
      const e = (hass.__spec.entities[id] = hass.__spec.entities[id] || { attributes: c.attributes || {} });
      if (c.state !== undefined) (e.history = e.history || []).push([t, c.state]);
    }
    return { ...hass, states };
  };
})();
