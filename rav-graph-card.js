/*
 * rav-graph-card: lightweight time graph for Home Assistant, drawn on a canvas.
 * No chart library: canvas 2D + requestAnimationFrame + HA's websocket API.
 *
 * Data comes from the data provider; the card does no resampling:
 *   - entity series:    recorder state history, then live values pushed through `hass`.
 *   - statistic series: HA long-term statistics (5-minute or hourly mean/min/max), polled every minute.
 *   - attribute series: a list in a state attribute (price / solar forecast), re-read when the state changes.
 * Short windows scroll smoothly every frame; long windows only redraw when needed.
 * Drag (or swipe horizontally / shift+wheel) to browse back in time; reaching the end resumes live.
 * Hover (mouse) or long press (touch) shows the values at that moment; a long press also freezes the graph
 * and lets you slide along it until you let go.
 * Pinch (touch or trackpad) or ctrl+wheel zooms the time axis. "Live ▶" jumps back to now and follows it
 * (zoom kept); "↺" restores the configured window width.
 *
 * After editing this file: bump ?v=N on its dashboard resource (/local is cached for 31 days).
 *
 * ── Options ──────────────────────────────────────────────────────────────────────────
 *
 * type: custom:rav-graph-card
 * title: Live (15 min)          # optional card title
 * window: 15m                   # 15m | 24h | 7d | today (00:00–24:00). Default 15m (legacy: minutes: 15)
 * height: 400                   # total card height in px
 * offset: 48h                   # shift the live window into the future: 72h + offset 48h = -24h … +48h
 * align: day                    # start the window at today 00:00 (e.g. window: 48h = today + tomorrow)
 * legend: true                  # legend row under the graph (series with a name; legend: false to skip one)
 * max_window: 3h               # how far you can zoom out (pinch / ctrl+wheel). Default 30d (or the window, if longer)
 * max_back: 400d               # how far you can browse back from now. Default 30d
 * bucket: day                   # values are per day | week | month: the tooltip shows that period
 *                               # instead of the time under the cursor (default: time, plus date
 *                               # for windows over a day)
 * # When ticks would be more than a day apart, they follow the calendar: days, Mondays or months.
 * smooth: true                  # redraw every frame while live; default: when the visible width (also zoomed) is ≤ 1h
 * transition: 1                 # s, ease from old to new value (curve: step). Default 1
 * line_width: 0                 # default line width for all series (0 = fill only)
 * unit: W                       # default unit for tooltip and header
 * precision: 0                  # default decimals for tooltip and header
 *
 * # Left y-axis
 * y_zero: true                  # include 0 / fill down to 0. Default: true when a left series has fill
 * y_min: / y_max:               # fixed range instead of auto
 * min_span: 200                 # minimum visible range (default 200 for W with y_zero)
 * y_title: ct/kWh               # small label above the axis
 * # Right y-axis (used when a series has y_axis: right)
 * y_right_zero: true            # default true
 * y_right_min: / y_right_max: / y_right_min_span:
 * y_right_title: kW
 *
 * axes:                         # extra hidden y-axes, e.g. a 0–100 % scale for clouds
 *   wolken:
 *     min: 0
 *     max: 100
 *     zero: true                # include 0 (default true)
 *     min_span:
 *
 * lines:                        # horizontal reference lines
 *   - y: 11
 *     color: green
 *     y_axis: left              # left | right | a name from axes
 *     width: 1
 *     dash: true                # true or [dash, gap] in px
 *
 * header:                       # big current values above the graph
 *   - entity: sensor.eigen_verbruik
 *     name: Eigen verbruik
 *     color: "#f5af00"
 *     abs: true                 # show absolute value
 *     scale: 100                # multiply (e.g. €/kWh -> ct)
 *     unit: ct                  # overrides card unit
 *     precision: 1              # overrides card precision
 *     attribute: forecast       # optional: take the current item from a forecast list instead of the state
 *     time_key: datetime        #   (same keys as attribute series below)
 *     value_key: electricity_price_excl_tax
 *
 * series:
 *   - entity: sensor.p1_rest_vermogen   # required
 *     name: Import
 *     color: "#3399ff"          # line colour and tooltip swatch
 *     id: excl                  # name for this series, so another series can point at it (fill_to)
 *     fill: "rgba(51,153,255,0.6)"   # area fill down to the baseline; omit for line only
 *     fill_to: excl             # fill the band between this series and the series with that id
 *                               # (instead of down to the baseline); works with any curve/source
 *     show_line: false          # draw only the fill, even if line_width > 0
 *     hidden: true              # not drawn and not in the tooltip; only usable as a fill_to target
 *     line_width: 1.5           # overrides card line_width
 *     dash: true                # dashed line: true or [dash, gap]
 *     transform: positive       # none | negate | abs | positive | negative
 *     curve: step               # step (hold + eased transition) | linear | smooth (monotone cubic)
 *                               # default: smooth for statistics, step otherwise
 *     transition: 1             # s, overrides card transition (default 0 for attribute series)
 *     y_axis: left              # left | right | a name from axes
 *     unit: W                   # tooltip unit, overrides card unit
 *     precision: 0              # tooltip decimals
 *     extend: now               # where the last value stops: now | interval | none
 *                               # default: now (entity/statistic), interval (attribute)
 *
 *     # Source = long-term statistics instead of state history
 *     statistic: mean           # mean | min | max
 *     period: 5minute           # 5minute | hour
 *
 *     legend: false             # leave this series out of the legend
 *
 *     # Source = history of a state attribute instead of the state
 *     history_attribute: cloud_coverage
 *
 *     # Source = list in a state attribute (forecasts)
 *     attribute: forecast       # attribute holding a list of objects
 *     time_key: datetime        # timestamp field in each item (default datetime)
 *     value_key: electricity_price   # value field (required)
 *     scale: 0.00001            # multiply values
 *     merge:                    # append more lists to this series (same time_key/value_key)
 *       - attribute: raw_tomorrow               # another attribute of the same entity
 *       - entity: sensor.solcast_pv_forecast_forecast_tomorrow   # same attribute of another entity
 *     time_shift: -1d           # move in time, e.g. -1d to lay tomorrow over today
 *     from_now: interpolate     # only from now on, starting with the value at this moment:
 *                               # interpolate (between the surrounding items) | hold (previous item)
 */

const TRANSFORMS = {
  none: (v) => v,
  negate: (v) => -v,
  abs: (v) => Math.abs(v),
  positive: (v) => Math.max(v, 0),
  negative: (v) => Math.min(v, 0),
};
const ABS_IN_TOOLTIP = new Set(["negate", "negative", "abs"]);
const CURVES = new Set(["step", "linear", "smooth"]);
const X_STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 4320, 10080];
const MAX_BACK_MS = 30 * 86400000;
// Panning only starts after a clearly horizontal movement, so scrolling the dashboard
// past a graph never takes it out of live mode by accident.
const PAN_START_DRAG_PX = 15; // finger / mouse
const PAN_START_WHEEL_PX = 40; // trackpad swipe, summed over one gesture
// Touch has no hover: a long press freezes the graph and shows the values under the finger.
const LONG_PRESS_MS = 400;
const LONG_PRESS_SLOP_PX = 8;

const DAY_MS = 86400000;

// Ticks every stepMin minutes, aligned to local time; midnight also gets the date underneath.
const clockTicks = (t0, tEnd, stepMin, lang) => {
  const step = stepMin * 60000;
  const tzOff = new Date(t0).getTimezoneOffset() * 60000;
  const out = [];
  for (let t = Math.ceil((t0 - tzOff) / step) * step + tzOff; t <= tEnd; t += step) {
    const d = new Date(t);
    const midnight = d.getHours() === 0 && d.getMinutes() === 0;
    out.push({
      t,
      label: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
      sub: midnight ? d.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" }) : null,
    });
  }
  return out;
};

// Ticks on local calendar boundaries: every 1 or 2 days, every Monday (or other Monday), or every 1-12 months.
const calendarTicks = (t0, tEnd, win, maxLabels, lang) => {
  const fits = (ms) => win / ms <= maxLabels;
  const out = [];
  const d = new Date(t0);
  d.setHours(0, 0, 0, 0);
  const dayStep = [1, 2, 7, 14].find((n) => fits(n * DAY_MS));
  if (dayStep) {
    // Keep ticks on the same days while browsing: Mondays for weeks, even epoch days for 2 days.
    const epochDay = (x) => Math.round((x.getTime() - x.getTimezoneOffset() * 60000) / DAY_MS);
    if (dayStep >= 7) d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    if (dayStep === 14 || dayStep === 2) while (epochDay(d) % dayStep !== (dayStep === 14 ? 4 : 0)) d.setDate(d.getDate() - 1);
    for (; d.getTime() <= tEnd; d.setDate(d.getDate() + dayStep)) {
      if (d.getTime() >= t0) out.push({ t: d.getTime(), label: d.toLocaleDateString(lang, { day: "numeric", month: "short" }) });
    }
    return out;
  }
  const monthStep = [1, 2, 3, 6, 12].find((n) => fits(n * 30.44 * DAY_MS)) || 12;
  d.setDate(1);
  d.setMonth(d.getMonth() - (d.getMonth() % monthStep));
  for (; d.getTime() <= tEnd; d.setMonth(d.getMonth() + monthStep)) {
    if (d.getTime() < t0) continue;
    const withYear = d.getMonth() === 0 || monthStep === 12;
    out.push({ t: d.getTime(), label: d.toLocaleDateString(lang, withYear ? { month: "short", year: "numeric" } : { month: "short" }) });
  }
  return out;
};

const num = (s) => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : null;
};

const niceStep = (span) => {
  if (!(span > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(span)));
  const f = span / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};

const parseWindow = (c) => {
  if (c.window === "today") return { today: true, ms: 86400000 };
  if (c.window != null) {
    const m = String(c.window).trim().match(/^(\d+(?:\.\d+)?)\s*(m|h|d)$/);
    if (!m) throw new Error(`rav-graph-card: ongeldig window '${c.window}' (bijv. 15m, 24h, 7d, today)`);
    return { today: false, ms: parseFloat(m[1]) * { m: 60000, h: 3600000, d: 86400000 }[m[2]] };
  }
  return { today: false, ms: (c.minutes ?? 15) * 60000 };
};

// "-1d", "30m", "2h" -> milliseconds (sign allowed).
const parseDuration = (d) => {
  if (d == null || d === 0) return 0;
  const m = String(d).trim().match(/^([+-]?\d+(?:\.\d+)?)\s*(s|m|h|d)$/);
  if (!m) throw new Error(`rav-graph-card: ongeldige duur '${d}' (bijv. -1d, 30m)`);
  return parseFloat(m[1]) * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
};

// Append points keeping time strictly increasing and dropping repeats of the same value.
const pushPoint = (arr, t, v) => {
  const last = arr[arr.length - 1];
  if (last && last.v === v) return;
  arr.push({ t: last ? Math.max(t, last.t + 1) : t, v });
};

class RavGraphCard extends HTMLElement {
  setConfig(config) {
    if (!Array.isArray(config.series) || !config.series.length) {
      throw new Error("rav-graph-card: 'series' is verplicht");
    }
    for (const s of config.series) {
      if (!s.entity) throw new Error("rav-graph-card: elke serie heeft een 'entity' nodig");
      if (s.transform && !TRANSFORMS[s.transform]) throw new Error(`rav-graph-card: onbekende transform '${s.transform}'`);
      if (s.curve && !CURVES.has(s.curve)) throw new Error(`rav-graph-card: onbekende curve '${s.curve}'`);
      if (s.statistic && !["mean", "min", "max"].includes(s.statistic)) {
        throw new Error(`rav-graph-card: statistic moet mean, min of max zijn`);
      }
      if (s.attribute && !s.value_key) throw new Error("rav-graph-card: een attribute-serie heeft 'value_key' nodig");
      if (s.y_axis && s.y_axis !== "left" && s.y_axis !== "right" && !config.axes?.[s.y_axis]) {
        throw new Error(`rav-graph-card: y_axis '${s.y_axis}' staat niet in 'axes'`);
      }
      if (s.from_now && !["interpolate", "hold"].includes(s.from_now)) {
        throw new Error("rav-graph-card: from_now moet interpolate of hold zijn");
      }
      if (s.fill_to && !config.series.some((o) => o.id === s.fill_to)) {
        throw new Error(`rav-graph-card: fill_to '${s.fill_to}' verwijst naar geen serie met dat id`);
      }
    }
    if (config.bucket && !["day", "week", "month"].includes(config.bucket)) {
      throw new Error("rav-graph-card: bucket moet day, week of month zijn");
    }
    const win = parseWindow(config);
    this._config = {
      height: 400,
      transition: 1,
      line_width: 0,
      unit: "W",
      precision: 0,
      header: [],
      ...config,
    };
    const c = this._config;
    this._today = win.today;
    this._winMs = win.ms;
    this._offsetMs = parseDuration(c.offset);
    this._alignDay = c.align === "day";
    this._maxBackMs = c.max_back ? parseDuration(c.max_back) : MAX_BACK_MS;
    this._maxWinMs = c.max_window ? parseDuration(c.max_window) : Math.max(MAX_BACK_MS, win.ms);
    this._viewWin = null; // zoomed width; null = the configured window
    // Explicit smooth: true/false wins; by default it depends on the visible width (see the draw loop).
    this._smooth = c.smooth;
    this._hasRight = c.series.some((s) => s.y_axis === "right");
    this._yZero = c.y_zero ?? c.series.some((s) => s.fill && s.y_axis !== "right");
    this._yZeroRight = c.y_right_zero ?? true;
    this._series = c.series.map((s, i) => {
      const period = s.period || "5minute";
      const attr = !!s.attribute;
      const shift = parseDuration(s.time_shift);
      const histAttr = !attr && !s.statistic && s.history_attribute ? s.history_attribute : null;
      return {
        ...s,
        histAttr,
        key: attr
          ? `attr:${i}`
          : s.statistic
            ? `${s.entity}|${s.statistic}|${period}`
            : histAttr
              ? `${s.entity}#${histAttr}`
              : s.entity,
        period,
        attr,
        shift,
        scale: s.scale ?? 1,
        time_key: s.time_key || "datetime",
        merge: (s.merge || []).map((m) => ({ entity: m.entity || s.entity, attribute: m.attribute || s.attribute })),
        curve: s.curve || (s.statistic ? "smooth" : "step"),
        // Forecast attributes hold each value for one interval; sensors hold their last value until now.
        extend: s.extend ?? (attr ? "interval" : "now"),
        transitionMs: (s.transition ?? (attr ? 0 : c.transition)) * 1000,
      };
    });
    this._sources = new Map();
    for (const s of this._series) {
      if (!this._sources.has(s.key)) this._sources.set(s.key, s);
    }
    this._attrSources = [...this._sources.values()].filter((x) => x.attr);
    this._fetchKeys = [...this._sources.values()].filter((x) => !x.attr).map((x) => x.key);
    this._stateIds = [
      ...new Set([...this._sources.values()].filter((x) => !x.statistic && !x.attr && !x.histAttr).map((x) => x.entity)),
    ];
    this._histAttrSources = [...this._sources.values()].filter((x) => x.histAttr);
    this._intervals = {};
    this._axes = {};
    this._data = {};
    this._lastSeen = {};
    this._loaded = false;
    this._anchor = null; // fixed right-edge time while browsing; null = live
    this._loadedFrom = null;
    this._dirty = true;
    this._build();
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const c = this._config;
    const graphH = Math.max(120, c.height - (c.title ? 40 : 0) - (c.header.length ? 52 : 0) - (c.legend ? 26 : 0));
    this.shadowRoot.innerHTML = `
      <style>
        ha-card { padding: 12px 12px 8px; box-sizing: border-box; }
        .title { font-size: 20px; font-weight: 400; color: var(--ha-card-header-color, var(--primary-text-color)); margin: 0 0 8px 4px; }
        .header { display: flex; gap: 32px; margin: 0 0 6px 4px; min-height: 46px; }
        .hv { font-size: 22px; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
        .hl { font-size: 11px; color: var(--secondary-text-color); }
        .graph { position: relative; }
        canvas { display: block; width: 100%; height: ${graphH}px; touch-action: pan-y; cursor: grab; user-select: none;
          -webkit-user-select: none; -webkit-touch-callout: none; }
        canvas.drag { cursor: grabbing; }
        .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 6px 0 0 46px; font-size: 12px; color: var(--secondary-text-color); }
        .legend span { display: inline-flex; align-items: center; gap: 6px; }
        .legend i { display: inline-block; width: 16px; height: 10px; border-radius: 2px; box-sizing: border-box; }
        .controls { position: absolute; top: 8px; right: 12px; display: flex; gap: 6px; }
        .controls button { display: none; align-items: center; justify-content: center; border: none; border-radius: 12px;
          height: 22px; padding: 0 10px; font: inherit; font-size: 12px; cursor: pointer;
          background: var(--primary-color); color: var(--text-primary-color, #fff); }
        .controls .unzoom { padding: 0 6px; font-size: 15px; line-height: 1; }
      </style>
      <ha-card>
        ${c.title ? `<div class="title"></div>` : ""}
        ${c.header.length ? `<div class="header"></div>` : ""}
        <div class="graph"><canvas></canvas><div class="controls"><button class="unzoom" title="Zoom herstellen">↺</button><button class="live" title="Naar nu">Live ▶</button></div></div>
        ${c.legend ? `<div class="legend"></div>` : ""}
      </ha-card>`;
    const legend = this.shadowRoot.querySelector(".legend");
    if (legend) {
      for (const s of this._series) {
        if (s.hidden || s.legend === false || !s.name) continue;
        const item = document.createElement("span");
        const sw = document.createElement("i");
        const lw = s.line_width ?? c.line_width;
        if (s.fill) sw.style.background = s.fill;
        if (lw > 0) {
          sw.style.height = s.fill ? "10px" : "0";
          sw.style.borderTop = `2px ${s.dash ? "dashed" : "solid"} ${s.color || "#888"}`;
        }
        item.append(sw, document.createTextNode(s.name));
        legend.append(item);
      }
    }
    if (c.title) this.shadowRoot.querySelector(".title").textContent = c.title;
    const header = this.shadowRoot.querySelector(".header");
    this._headerEls = c.header.map((h) => {
      const wrap = document.createElement("div");
      const v = document.createElement("div");
      v.className = "hv";
      v.style.color = h.color || "var(--primary-text-color)";
      const l = document.createElement("div");
      l.className = "hl";
      l.textContent = h.name || h.entity;
      wrap.append(v, l);
      header.append(wrap);
      return v;
    });
    this._canvas = this.shadowRoot.querySelector("canvas");
    this._liveBtn = this.shadowRoot.querySelector(".live");
    this._unzoomBtn = this.shadowRoot.querySelector(".unzoom");
    // Live: back to now and follow it again; the zoom stays as it is.
    this._liveBtn.addEventListener("click", () => {
      this._anchor = null;
      this._dirty = true;
    });
    // Undo zoom: back to the configured window width, keeping the right edge.
    this._unzoomBtn.addEventListener("click", () => {
      this._viewWin = null;
      if (this._anchor !== null && this._anchor >= this._liveRange(Date.now())[1]) this._anchor = null;
      this._dirty = true;
    });
    const cv = this._canvas;
    // The view is a right edge (anchor; null = live) and a width (viewWin; null = the configured window).
    const view = () => {
      const now = Date.now();
      const [ls, le] = this._liveRange(now);
      const win = this._viewWin ?? le - ls;
      return { now, liveEnd: le, baseWin: le - ls, win, tEnd: this._anchor ?? le };
    };
    const setEnd = (tEnd, v) => {
      const t = Math.max(v.now - this._maxBackMs, tEnd);
      this._anchor = t >= v.liveEnd ? null : t;
      this._dirty = true;
    };
    const pan = (dxPx) => {
      // Dragging right (dx > 0) goes back in time and freezes the view; reaching the live edge resumes live.
      const v = view();
      setEnd(v.tEnd - dxPx * (v.win / (this._pw || cv.clientWidth || 1)), v);
    };
    const zoom = (factor, clientX) => {
      // Zoom the time axis around the point under the fingers or cursor.
      const v = view();
      const r = cv.getBoundingClientRect();
      const pw = this._pw || r.width;
      const frac = Math.min(1, Math.max(0, (clientX - r.left - (this._padL ?? 46)) / pw));
      const win = Math.min(this._maxWinMs, Math.max(60000, v.win * factor));
      const tAt = v.tEnd - v.win + frac * v.win;
      this._viewWin = Math.abs(win - v.baseWin) < v.baseWin * 0.02 ? null : win;
      setEnd(tAt + (1 - frac) * win, v);
    };
    const pointers = new Map();
    const pinchDist = () => {
      const xs = [...pointers.values()].slice(0, 2);
      return { d: Math.max(1, Math.abs(xs[0] - xs[1])), mid: (xs[0] + xs[1]) / 2 };
    };
    cv.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pointers.set(e.pointerId, e.clientX);
      if (pointers.size === 2) {
        // Second finger: switch from dragging (or a pending long press) to pinching.
        clearTimeout(this._pressTimer);
        for (const id of pointers.keys()) cv.setPointerCapture?.(id);
        this._pinch = pinchDist();
        this._drag = null;
        this._hoverX = null;
        this._dirty = true;
      } else if (pointers.size === 1) {
        this._drag = { x: e.clientX, x0: e.clientX, y0: e.clientY, id: e.pointerId, moved: false };
        if (e.pointerType !== "mouse") {
          clearTimeout(this._pressTimer);
          this._pressTimer = setTimeout(() => {
            const d = this._drag;
            if (!d || d.moved || d.id !== e.pointerId || pointers.size !== 1) return;
            // Long press: freeze the view where it is and read values under the finger.
            const v = view();
            this._inspect = true;
            this._freeze = v.tEnd;
            this._drag = null;
            this._hoverX = (pointers.get(e.pointerId) ?? d.x0) - cv.getBoundingClientRect().left;
            this._dirty = true;
            cv.setPointerCapture?.(e.pointerId);
            navigator.vibrate?.(10);
          }, LONG_PRESS_MS);
        }
      }
    });
    // While inspecting, keep the page from scrolling under the finger.
    cv.addEventListener("touchmove", (e) => this._inspect && e.cancelable && e.preventDefault(), { passive: false });
    cv.addEventListener("contextmenu", (e) => this._inspect && e.preventDefault());
    cv.addEventListener("pointermove", (e) => {
      const r = cv.getBoundingClientRect();
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.clientX);
      this._dirty = true;
      if (this._inspect) {
        this._hoverX = e.clientX - r.left;
        return;
      }
      const d0 = this._drag;
      if (d0 && Math.hypot(e.clientX - d0.x0, e.clientY - d0.y0) > LONG_PRESS_SLOP_PX) clearTimeout(this._pressTimer);
      if (this._pinch && pointers.size >= 2) {
        const p = pinchDist();
        zoom(this._pinch.d / p.d, p.mid);
        this._pinch = p;
        return;
      }
      const d = this._drag;
      if (d && d.id === e.pointerId) {
        if (!d.moved) {
          const ax = Math.abs(e.clientX - d.x0);
          const ay = Math.abs(e.clientY - d.y0);
          if (ay > 10 && ay > ax) {
            this._drag = null; // vertical intent: leave it to the page
          } else if (ax > PAN_START_DRAG_PX && ax > 2 * ay) {
            d.moved = true;
            d.x = e.clientX; // start from here, no jump by the threshold distance
            cv.setPointerCapture?.(e.pointerId);
            cv.classList.add("drag");
          }
        }
        if (d.moved) {
          const dx = e.clientX - d.x;
          pan(dx);
          d.x = e.clientX;
          this._hoverX = null;
          return;
        }
      }
      this._hoverX = e.clientX - r.left;
    });
    const release = (e) => {
      clearTimeout(this._pressTimer);
      if (this._inspect) {
        // End of a long press: hide the values and let the graph move on.
        this._inspect = false;
        this._freeze = null;
        this._hoverX = null;
        this._dirty = true;
      }
      pointers.delete(e.pointerId);
      if (pointers.size < 2) this._pinch = null;
      if (pointers.size === 0) {
        this._drag = null;
        cv.classList.remove("drag");
      }
    };
    cv.addEventListener("pointerup", release);
    cv.addEventListener("pointercancel", (e) => {
      release(e);
      this._hoverX = null;
      this._dirty = true;
    });
    cv.addEventListener("pointerleave", () => {
      if (!this._drag?.moved && !this._pinch) this._hoverX = null;
      this._dirty = true;
    });
    cv.addEventListener(
      "wheel",
      (e) => {
        // Trackpad pinch (sent as ctrl+wheel) or ctrl+wheel zooms the time axis.
        if (e.ctrlKey) {
          e.preventDefault();
          zoom(Math.exp((e.deltaMode === 1 ? 16 : 1) * e.deltaY * 0.01), e.clientX);
          return;
        }
        // Horizontal trackpad swipe or shift+wheel pans; plain vertical wheel scrolls the page.
        // A gesture only starts panning once it has moved clearly sideways (summed over the gesture).
        const unit = e.deltaMode === 1 ? 16 : 1;
        const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
        const dy = (e.shiftKey ? 0 : e.deltaY) * unit;
        const t = performance.now();
        let g = this._wheelGesture;
        if (!g || t - g.t > 250) g = this._wheelGesture = { dx: 0, dy: 0, active: false };
        g.t = t;
        g.dx += dx;
        g.dy += dy;
        if (!g.active) {
          if (Math.abs(g.dx) > PAN_START_WHEEL_PX && Math.abs(g.dx) > 2 * Math.abs(g.dy)) g.active = true;
          else {
            if (Math.abs(dx) > Math.abs(dy)) e.preventDefault(); // no browser back-swipe, no pan yet
            return;
          }
        }
        if (!dx) return;
        e.preventDefault();
        pan(-dx);
      },
      { passive: false }
    );
  }

  _lang() {
    return this._hass?.locale?.language || this._hass?.language || undefined;
  }

  // Tooltip heading: the time under the cursor, with the date for windows over a day,
  // or the whole period when the values are per day, week or month (bucket).
  _hoverLabel(t, win) {
    const d = new Date(t);
    const lang = this._lang();
    const bucket = this._config.bucket;
    if (bucket === "month") return d.toLocaleDateString(lang, { month: "long", year: "numeric" });
    if (bucket === "week") {
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const end = new Date(d);
      end.setDate(end.getDate() + 6);
      const o = { day: "numeric", month: "short" };
      return `${d.toLocaleDateString(lang, o)} – ${end.toLocaleDateString(lang, { ...o, year: "numeric" })}`;
    }
    if (bucket === "day") return d.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", ...(win <= 3600000 ? { second: "2-digit" } : {}) });
    if (win <= DAY_MS) return time;
    return `${d.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" })} ${time}`;
  }

  _liveRange(now) {
    if (this._alignDay && !this._today) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      return [d.getTime(), d.getTime() + this._winMs];
    }
    if (!this._today) return [now + this._offsetMs - this._winMs, now + this._offsetMs];
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    const start = d.getTime();
    d.setDate(d.getDate() + 1);
    return [start, d.getTime()];
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const now = Date.now();
    for (const id of this._stateIds) {
      const st = hass.states[id];
      if (!st) continue;
      if (this._lastSeen[id] === st.last_updated) continue;
      const first = this._lastSeen[id] === undefined;
      this._lastSeen[id] = st.last_updated;
      if (first) continue; // current state comes with the history load
      // Browser clock: avoids skew against HA's clock.
      pushPoint(this._data[id] || (this._data[id] = []), now, num(st.state));
      this._dirty = true;
    }
    for (const src of this._histAttrSources) {
      const st = hass.states[src.entity];
      const seen = `hattr:${src.key}`;
      if (!st || this._lastSeen[seen] === st.last_updated) continue;
      const first = this._lastSeen[seen] === undefined;
      this._lastSeen[seen] = st.last_updated;
      if (first) continue; // current value comes with the history load
      pushPoint(this._data[src.key] || (this._data[src.key] = []), now, num(st.attributes?.[src.histAttr]));
      this._dirty = true;
    }
    for (const src of this._attrSources) {
      if (!hass.states[src.entity]) continue;
      const seen = `attr:${src.key}`;
      const stamp = [src.entity, ...src.merge.map((m) => m.entity)].map((e) => hass.states[e]?.last_updated).join("|");
      if (this._lastSeen[seen] === stamp) continue;
      this._lastSeen[seen] = stamp;
      this._setAttrData(src, hass);
      this._dirty = true;
    }
    this._updateHeader();
    if (!this._loaded && !this._loading) this._loadHistory();
  }

  // Series from a list in a state attribute, e.g. a price or solar forecast.
  _setAttrData(src, hass) {
    const raw = [];
    for (const [entity, attribute] of [[src.entity, src.attribute], ...src.merge.map((m) => [m.entity, m.attribute])]) {
      const list = hass.states[entity]?.attributes?.[attribute];
      if (!Array.isArray(list)) continue;
      for (const e of list) {
        const t = Date.parse(e?.[src.time_key]);
        const v = num(e?.[src.value_key]);
        if (Number.isFinite(t)) raw.push({ t: t + src.shift, v: v === null ? null : v * src.scale });
      }
    }
    raw.sort((a, b) => a.t - b.t);
    this._intervals[src.key] = raw.length > 1 ? raw[raw.length - 1].t - raw[raw.length - 2].t : 3600000;
    const pts = [];
    for (const p of raw) pushPoint(pts, p.t, p.v);
    this._data[src.key] = pts;
  }

  _updateHeader() {
    if (!this._headerEls) return;
    const c = this._config;
    c.header.forEach((h, i) => {
      const st = this._hass.states[h.entity];
      let v = st ? (h.attribute ? this._attrValueNow(st, h) : num(st.state)) : null;
      if (v !== null && h.scale != null) v *= h.scale;
      if (v !== null && h.abs) v = Math.abs(v);
      const unit = h.unit ?? c.unit;
      const text = v === null ? "–" : `${v.toFixed(h.precision ?? c.precision)}${unit ? " " + unit : ""}`;
      if (this._headerEls[i].textContent !== text) this._headerEls[i].textContent = text;
    });
  }

  // Current value from a forecast list: the last item that started at or before now.
  _attrValueNow(st, h) {
    const list = st.attributes?.[h.attribute];
    if (!Array.isArray(list)) return null;
    const now = Date.now();
    let best = null;
    let bestT = -Infinity;
    for (const e of list) {
      const t = Date.parse(e?.[h.time_key || "datetime"]);
      if (t <= now && t > bestT) {
        bestT = t;
        best = num(e?.[h.value_key]);
      }
    }
    return best;
  }

  // Fetch every source between start and end; returns { key: [{t, v}] }.
  async _fetch(start, end) {
    const out = {};
    const jobs = [];
    if (this._stateIds.length) {
      jobs.push(
        this._hass
          .callWS({
            type: "history/history_during_period",
            start_time: new Date(start).toISOString(),
            end_time: new Date(end).toISOString(),
            entity_ids: this._stateIds,
            minimal_response: true,
            no_attributes: true,
            significant_changes_only: false,
          })
          .then((res) => {
            for (const id of this._stateIds) {
              const pts = [];
              for (const r of res[id] || []) {
                const t = (r.lu ?? r.lc) * 1000;
                if (Number.isFinite(t)) pushPoint(pts, t, num(r.s));
              }
              out[id] = pts;
            }
          })
      );
    }
    if (this._histAttrSources.length) {
      const ids = [...new Set(this._histAttrSources.map((x) => x.entity))];
      jobs.push(
        this._hass
          .callWS({
            type: "history/history_during_period",
            start_time: new Date(start).toISOString(),
            end_time: new Date(end).toISOString(),
            entity_ids: ids,
            minimal_response: false,
            no_attributes: false,
            significant_changes_only: false,
          })
          .then((res) => {
            for (const src of this._histAttrSources) {
              const pts = [];
              for (const r of res[src.entity] || []) {
                const t = (r.lu ?? r.lc) * 1000;
                if (Number.isFinite(t)) pushPoint(pts, t, num(r.a?.[src.histAttr]));
              }
              out[src.key] = pts;
            }
          })
      );
    }
    const groups = new Map();
    for (const src of this._sources.values()) {
      if (!src.statistic || src.attr) continue;
      const g = groups.get(src.period) || { ids: new Set(), types: new Set(), srcs: [] };
      g.ids.add(src.entity);
      g.types.add(src.statistic);
      g.srcs.push(src);
      groups.set(src.period, g);
    }
    for (const [period, g] of groups) {
      jobs.push(
        this._hass
          .callWS({
            type: "recorder/statistics_during_period",
            start_time: new Date(start).toISOString(),
            end_time: new Date(end).toISOString(),
            statistic_ids: [...g.ids],
            period,
            types: [...g.types],
          })
          .then((res) => {
            for (const src of g.srcs) {
              const pts = [];
              for (const r of res[src.entity] || []) {
                const t = typeof r.start === "number" ? r.start : Date.parse(r.start);
                if (Number.isFinite(t)) pushPoint(pts, t, r[src.statistic] ?? null);
              }
              out[src.key] = pts;
            }
          })
      );
    }
    await Promise.all(jobs);
    return out;
  }

  async _loadHistory() {
    if (!this._hass || this._loading) return;
    this._loading = true;
    const end = Date.now();
    const start = this._liveRange(end)[0] - 60000;
    try {
      const res = await this._fetch(start, end);
      for (const key of this._fetchKeys) {
        const pts = res[key] || [];
        // Keep live points that arrived while the request was running.
        for (const p of (this._data[key] || []).filter((p) => p.t > end)) pushPoint(pts, p.t, p.v);
        this._data[key] = pts;
      }
      this._loadedFrom = start;
      this._loaded = true;
      this._statsFetchedAt = end;
      this._dirty = true;
    } catch (e) {
      console.warn("rav-graph-card: history load failed", e);
      setTimeout(() => (this._loading = false), 5000);
      return;
    }
    this._loading = false;
  }

  async _loadOlder() {
    if (!this._hass || !this._loaded || this._loadingOlder) return;
    this._loadingOlder = true;
    const end = this._loadedFrom;
    const start = end - Math.max(2 * (this._curWin || this._winMs), 30 * 60000);
    try {
      const res = await this._fetch(start, end);
      if (this._loadedFrom !== end) return; // data was reloaded meanwhile
      for (const key of this._fetchKeys) {
        const cur = this._data[key] || [];
        const firstT = cur.length ? cur[0].t : Infinity;
        const pts = (res[key] || []).filter((p) => p.t < firstT);
        const lastOld = pts[pts.length - 1];
        const rest = lastOld && cur.length && cur[0].v === lastOld.v ? cur.slice(1) : cur;
        this._data[key] = pts.concat(rest);
      }
      this._loadedFrom = start;
      this._dirty = true;
    } catch (e) {
      console.warn("rav-graph-card: older history load failed", e);
      await new Promise((r) => setTimeout(r, 5000));
    } finally {
      this._loadingOlder = false;
    }
  }

  // Long-term statistics are not pushed: poll for new 5-minute rows once a minute.
  async _refreshStats() {
    if (!this._hass || !this._loaded || this._refreshing) return;
    const statKeys = [...this._sources.values()].filter((s) => s.statistic).map((s) => s.key);
    if (!statKeys.length) return;
    this._refreshing = true;
    try {
      let from = Infinity;
      for (const k of statKeys) {
        const a = this._data[k] || [];
        from = Math.min(from, a.length ? a[a.length - 1].t : this._loadedFrom);
      }
      const now = Date.now();
      const res = await this._fetch(from, now);
      for (const k of statKeys) {
        const a = this._data[k] || (this._data[k] = []);
        const lastT = a.length ? a[a.length - 1].t : -Infinity;
        for (const p of res[k] || []) if (p.t > lastT) pushPoint(a, p.t, p.v);
      }
      this._dirty = true;
    } catch (e) {
      console.warn("rav-graph-card: statistics refresh failed", e);
    } finally {
      this._refreshing = false;
    }
  }

  connectedCallback() {
    // Back from another view or tab: hass updates were not delivered meanwhile, so the
    // data has a gap that would show as a flat line. Reload history to fill it.
    if (this._awaySince && Date.now() - this._awaySince > 5000) this._reload();
    this._awaySince = null;
    this._ro = new ResizeObserver(() => {
      this._sized = false;
      this._dirty = true;
    });
    this._ro.observe(this);
    this._io = new IntersectionObserver((es) => {
      this._onScreen = es.some((e) => e.isIntersecting);
      this._dirty = true;
    });
    this._io.observe(this);
    this._onVis = () => {
      if (document.hidden) {
        this._awaySince = Date.now();
      } else {
        if (this._awaySince && Date.now() - this._awaySince > 5000) this._reload();
        this._awaySince = null;
      }
    };
    document.addEventListener("visibilitychange", this._onVis);
    this._statTimer = setInterval(() => {
      this._refreshStats();
      if (this._hass) this._updateHeader(); // forecast-based header values move on with the clock
    }, 60000);
    this._theme = null;
    this._lastDraw = 0;
    const loop = () => {
      this._raf = requestAnimationFrame(loop);
      if (this._onScreen === false || !this._canvas) return;
      const now = Date.now();
      const live = this._anchor === null;
      const due = live && now - this._lastDraw >= (this._idleMs || 1000);
      // Scroll every frame while following now and the visible width is at most an hour (zoomed or not).
      const width = this._viewWin ?? this._curWin ?? this._winMs;
      const smooth = this._smooth ?? (!this._today && !this._alignDay && width <= 3600000);
      if ((live && smooth) || this._dirty || this._yMoving || due) {
        this._dirty = false;
        this._lastDraw = now;
        this._draw(now);
      }
    };
    this._raf = requestAnimationFrame(loop);
  }

  _reload() {
    this._loaded = false;
    this._dirty = true;
    if (this._hass) this._loadHistory();
  }

  disconnectedCallback() {
    this._awaySince = Date.now();
    cancelAnimationFrame(this._raf);
    clearInterval(this._statTimer);
    this._ro?.disconnect();
    this._io?.disconnect();
    document.removeEventListener("visibilitychange", this._onVis);
  }

  _readTheme() {
    const cs = getComputedStyle(this);
    this._theme = {
      text: cs.getPropertyValue("--secondary-text-color").trim() || "#888",
      grid: cs.getPropertyValue("--divider-color").trim() || "rgba(127,127,127,0.2)",
      card: cs.getPropertyValue("--card-background-color").trim() || "#fff",
      primary: cs.getPropertyValue("--primary-text-color").trim() || "#000",
      font: cs.fontFamily || "Roboto, sans-serif",
      at: Date.now(),
    };
  }

  _prune(now) {
    if (this._anchor !== null || this._viewWin || this._drag || !this._loaded) return; // keep history while browsing
    const cutoff = this._liveRange(now)[0] - 60000;
    if (this._loadedFrom !== null && this._loadedFrom < cutoff) this._loadedFrom = cutoff;
    for (const key of this._fetchKeys) {
      const a = this._data[key];
      if (!a || a.length < 2 || a[1].t >= cutoff) continue;
      let i = 0;
      while (i + 1 < a.length && a[i + 1].t < cutoff) i++;
      a.splice(0, i);
    }
  }

  _draw(now) {
    const canvas = this._canvas;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (!this._sized || canvas.width !== Math.round(W * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      this._sized = true;
    }
    if (!this._theme || now - this._theme.at > 5000) this._readTheme();
    if (now - (this._prunedAt || 0) > 10000) {
      this._prune(now);
      this._prunedAt = now;
    }
    const th = this._theme;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const c = this._config;
    const [liveStart, liveEnd] = this._liveRange(now);
    const win = this._viewWin ?? liveEnd - liveStart;
    const tEnd = this._anchor ?? this._freeze ?? liveEnd;
    const t0 = tEnd - win;
    const titled = c.y_title || c.y_right_title;
    const pad = { l: 46, r: this._hasRight ? 46 : 6, t: titled ? 18 : 6, b: win >= 6 * 3600000 ? 32 : 20 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    this._pw = pw;
    this._padL = pad.l;
    this._curWin = win;
    this._idleMs = Math.max(1000, Math.min(60000, (win / pw) * 0.5));

    const live = this._anchor === null && !this._viewWin;
    const showLive = this._anchor !== null;
    const showUnzoom = !!this._viewWin;
    if (this._liveShown !== showLive) {
      this._liveShown = showLive;
      this._liveBtn.style.display = showLive ? "flex" : "none";
    }
    if (this._unzoomShown !== showUnzoom) {
      this._unzoomShown = showUnzoom;
      this._unzoomBtn.style.display = showUnzoom ? "flex" : "none";
    }
    // Older history only when needed: while browsing (with half a window margin) or if the window starts before the data.
    const margin = !live ? win * 0.5 : 0;
    if (this._loaded && this._loadedFrom !== null && t0 - margin < this._loadedFrom) this._loadOlder();

    // Only the visible slice: last point at/before t0 up to the first point past the right edge.
    const series = this._series.map((s) => {
      const f = TRANSFORMS[s.transform || "none"];
      let src = this._data[s.key] || [];
      if (s.from_now && src.length) {
        // Forecast from now on: drop the past and start with the value at this moment.
        let k = 0;
        while (k < src.length && src[k].t < now) k++;
        if (k > 0 && k < src.length) {
          const a0 = src[k - 1];
          const b0 = src[k];
          const v =
            s.from_now === "hold" || a0.v === null || b0.v === null
              ? a0.v
              : a0.v + ((b0.v - a0.v) * (now - a0.t)) / (b0.t - a0.t);
          src = [{ t: now, v }, ...src.slice(k)];
        } else if (k > 0) src = [];
      }
      const lim = tEnd + s.transitionMs + 1000;
      let a = 0;
      let b = src.length;
      while (a < b) {
        const m = (a + b) >> 1;
        if (src[m].t <= t0) a = m + 1;
        else b = m;
      }
      const i0 = Math.max(0, a - 1);
      let i1 = i0;
      while (i1 < src.length && src[i1].t <= lim) i1++;
      const pts = [];
      const last = Math.min(i1, src.length - 1);
      if (last - i0 > pw * 4) {
        // Far more points than pixels (zoomed out on raw data): per pixel column keep the
        // first, lowest, highest and last point, so peaks stay visible and drawing stays cheap.
        const msPerPx = win / pw;
        let k = i0;
        while (k <= last) {
          const col = Math.floor((src[k].t - t0) / msPerPx);
          let first = src[k];
          let lo = first;
          let hi = first;
          let end = first;
          let j = k;
          while (j <= last && Math.floor((src[j].t - t0) / msPerPx) === col) {
            const q = src[j];
            if (q.v === null) break;
            if (lo.v === null || q.v < lo.v) lo = q;
            if (hi.v === null || q.v > hi.v) hi = q;
            end = q;
            j++;
          }
          if (j === k) {
            pts.push({ t: src[k].t, v: null }); // keep gaps
            k++;
            continue;
          }
          const picks = [first, lo, hi, end].filter((q, n, a) => a.indexOf(q) === n).sort((a, b) => a.t - b.t);
          for (const q of picks) pts.push({ t: q.t, v: q.v === null ? null : f(q.v) });
          k = j;
        }
      } else {
        for (let k = i0; k <= last; k++) {
          const p = src[k];
          pts.push({ t: p.t, v: p.v === null ? null : f(p.v) });
        }
      }
      // Where the last value stops: now (sensors), one interval later (forecasts) or at the point itself.
      const lastT = src.length ? src[src.length - 1].t : now;
      const end = s.extend === "now" ? Math.max(now, lastT) : s.extend === "interval" ? lastT + (this._intervals[s.key] || 0) : lastT;
      return { s, pts, end };
    });

    // Target y range per axis from visible data, eased so the axis never jumps.
    const scaleFor = (side) => {
      const ax = this._axes[side] || (this._axes[side] = { init: false });
      const custom = side !== "left" && side !== "right" ? c.axes[side] : null;
      const zero = custom ? custom.zero ?? true : side === "right" ? this._yZeroRight : this._yZero;
      const cMin = custom ? custom.min : side === "right" ? c.y_right_min : c.y_min;
      const cMax = custom ? custom.max : side === "right" ? c.y_right_max : c.y_max;
      let lo = zero ? 0 : Infinity;
      let hi = zero ? 0 : -Infinity;
      for (const { s, pts } of series) {
        if ((s.y_axis || "left") !== side) continue;
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          if (p.v === null) continue;
          if (p.t < t0 && k + 1 < pts.length && pts[k + 1].t <= t0) continue;
          if (p.t > tEnd) break;
          if (p.v < lo) lo = p.v;
          if (p.v > hi) hi = p.v;
        }
      }
      const hasData = Number.isFinite(lo);
      if (!hasData) {
        lo = 0;
        hi = 1;
      }
      if (cMin != null) lo = cMin;
      if (cMax != null) hi = cMax;
      const minSpan =
        (custom ? custom.min_span : side === "right" ? c.y_right_min_span : c.min_span) ??
        (zero && side === "left" && c.unit === "W" ? 200 : 1e-9);
      if (hi - lo < minSpan) {
        if (zero && lo < 0 && hi <= 0) lo = hi - minSpan;
        else if (zero) hi = lo + minSpan;
        else {
          const mid = (hi + lo) / 2;
          lo = mid - minSpan / 2;
          hi = mid + minSpan / 2;
        }
      }
      if (hi <= lo) hi = lo + 1;
      const tstep = niceStep((hi - lo) / 4);
      const tlo = cMin ?? Math.floor(lo / tstep) * tstep;
      const thi = cMax ?? Math.ceil(hi / tstep) * tstep;
      if (!ax.init) {
        // Jump straight to the first real range; ease only after that.
        ax.min = tlo;
        ax.max = thi;
        ax.init = hasData;
      } else {
        ax.min += (tlo - ax.min) * 0.08;
        ax.max += (thi - ax.max) * 0.08;
      }
      const eps = (thi - tlo) * 0.002;
      ax.moving = Math.abs(tlo - ax.min) > eps || Math.abs(thi - ax.max) > eps;
      if (!ax.moving) {
        ax.min = tlo;
        ax.max = thi;
      }
      const { min, max } = ax;
      const yOf = (v) => pad.t + ((max - v) / (max - min)) * ph;
      return { min, max, yOf, base: zero ? yOf(0) : pad.t + ph };
    };
    const L = scaleFor("left");
    const R = this._hasRight ? scaleFor("right") : null;
    const scales = { left: L, right: R };
    for (const name of Object.keys(c.axes || {})) scales[name] = scaleFor(name);
    this._yMoving = Object.values(this._axes).some((a) => a.moving);
    const xOf = (t) => pad.l + ((t - t0) / win) * pw;

    // Grid + axis labels (grid follows the left axis).
    ctx.font = `11px ${th.font}`;
    ctx.lineWidth = 1;
    ctx.fillStyle = th.text;
    ctx.textBaseline = "middle";
    const ticks = (ax) => {
      const step = niceStep((ax.max - ax.min) / 4);
      let dec = 0;
      while (dec < 4 && Math.abs(Math.round(step * 10 ** dec) - step * 10 ** dec) > 1e-6) dec++;
      const out = [];
      for (let v = Math.ceil(ax.min / step) * step; v <= ax.max + step * 1e-6; v += step) out.push([v, v.toFixed(dec)]);
      return out;
    };
    ctx.textAlign = "right";
    for (const [v, label] of ticks(L)) {
      const y = Math.round(L.yOf(v)) + 0.5;
      ctx.strokeStyle = th.grid;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillText(label, pad.l - 6, y);
    }
    if (R) {
      ctx.textAlign = "left";
      for (const [v, label] of ticks(R)) ctx.fillText(label, pad.l + pw + 6, R.yOf(v));
    }
    ctx.textBaseline = "alphabetic";
    if (c.y_title) {
      ctx.textAlign = "left";
      ctx.fillText(c.y_title, 2, 11);
    }
    if (c.y_right_title) {
      ctx.textAlign = "right";
      ctx.fillText(c.y_right_title, W - 2, 11);
    }
    const maxLabels = Math.max(2, Math.floor(pw / 60));
    const lang = this._lang();
    // Clock ticks up to steps of one day; wider steps become calendar ticks (days, Mondays, months).
    const xstepMin = X_STEPS_MIN.find((m) => win / 60000 / m <= maxLabels);
    const xTicks =
      xstepMin && xstepMin <= 1440 ? clockTicks(t0, tEnd, xstepMin, lang) : calendarTicks(t0, tEnd, win, maxLabels, lang);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const { t, label, sub } of xTicks) {
      const x = xOf(t);
      ctx.strokeStyle = th.grid;
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      if (x > pad.l + 16 && x < pad.l + pw - 16) {
        ctx.fillText(label, x, pad.t + ph + 5);
        if (sub && pad.b > 20) ctx.fillText(sub, x, pad.t + ph + 18);
      }
    }

    // Series, reference lines and the "now" marker for windows that reach into the future.
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.l, pad.t, pw, ph);
    ctx.clip();
    const axisOf = (s) => scales[s.y_axis || "left"] || L;
    for (const e of series) e.runs = this._runs(e.s, e.pts, e.end, t0);
    const byId = new Map(series.filter((e) => e.s.id).map((e) => [e.s.id, e]));
    const plot = { top: pad.t, bottom: pad.t + ph };
    for (const { s, runs } of series) {
      if (s.hidden) continue;
      const A = axisOf(s);
      const o = s.fill_to ? byId.get(s.fill_to) : null;
      const other = o ? { s: o.s, runs: o.runs, yOf: axisOf(o.s).yOf } : null;
      this._drawSeries(ctx, s, runs, xOf, A.yOf, A.base, other, plot);
    }
    for (const ln of c.lines || []) {
      const A = scales[ln.y_axis || "left"] || L;
      const y = Math.round(A.yOf(ln.y)) + 0.5;
      ctx.strokeStyle = ln.color || th.text;
      ctx.lineWidth = ln.width ?? 1;
      ctx.setLineDash(ln.dash ? (Array.isArray(ln.dash) ? ln.dash : [6, 4]) : []);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (tEnd > now + 60000 && now > t0) {
      const x = Math.round(xOf(now)) + 0.5;
      ctx.strokeStyle = th.text;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Zero line.
    const y0 = L.yOf(0);
    if (y0 > pad.t && y0 < pad.t + ph) {
      ctx.strokeStyle = th.text;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.l, Math.round(y0) + 0.5);
      ctx.lineTo(pad.l + pw, Math.round(y0) + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (this._hoverX != null && this._hoverX >= pad.l && this._hoverX <= pad.l + pw) {
      this._drawHover(ctx, series, this._hoverX, t0, win, pad, pw, ph, th);
    }
  }

  // Splits points into runs of numbers (null = gap) and draws each run as fill and/or line.
  // Splits points into runs of numbers (null = gap), each ending where the next gap starts or at endT.
  _runs(s, pts, endT, t0) {
    const T = s.transitionMs;
    let i = 0;
    while (i + 1 < pts.length && pts[i + 1].t <= t0) i++;
    const runs = [];
    let run = null;
    for (let k = i; k < pts.length; k++) {
      const p = pts[k];
      if (p.v === null) {
        if (run) run.end = p.t;
        run = null;
        continue;
      }
      if (!run) runs.push((run = { pts: [], end: null }));
      run.pts.push(k === i ? { t: Math.max(p.t, t0 - T - 1000), v: p.v } : p);
    }
    if (run) run.end = endT;
    return runs;
  }

  // Closed area between a series' curve and a horizontal edge (baseline, plot top or plot bottom).
  _areaPath(runs, s, xOf, yOf, edgeY) {
    const area = new Path2D();
    for (const r of runs) {
      const xa = xOf(r.pts[0].t);
      area.moveTo(xa, edgeY);
      area.lineTo(xa, yOf(r.pts[0].v));
      // Path2D cannot concatenate open subpaths, so the curve is traced again here.
      this._runPath(r, s.curve, s.transitionMs, xOf, yOf, area, true);
      area.lineTo(Math.max(xOf(r.end), xOf(r.pts[r.pts.length - 1].t)), edgeY);
      area.closePath();
    }
    return area;
  }

  // other = { s, runs, yOf } of the fill_to series; plot = { top, bottom }.
  _drawSeries(ctx, s, runs, xOf, yOf, base, other, plot) {
    if (!runs.length) return;
    if (s.fill && other) {
      // Band between this curve and the other one: (below this ∩ above other) ∪ (above this ∩ below other).
      if (other.runs.length) {
        const pairs = [
          [this._areaPath(runs, s, xOf, yOf, plot.bottom), this._areaPath(other.runs, other.s, xOf, other.yOf, plot.top)],
          [this._areaPath(runs, s, xOf, yOf, plot.top), this._areaPath(other.runs, other.s, xOf, other.yOf, plot.bottom)],
        ];
        ctx.fillStyle = s.fill;
        for (const [area, clip] of pairs) {
          ctx.save();
          ctx.clip(clip);
          ctx.fill(area);
          ctx.restore();
        }
      }
    } else if (s.fill) {
      ctx.fillStyle = s.fill;
      ctx.fill(this._areaPath(runs, s, xOf, yOf, base));
    }
    const lw = s.line_width ?? this._config.line_width;
    if (lw > 0 && s.show_line !== false) {
      const line = new Path2D();
      for (const r of runs) line.addPath(this._runPath(r, s.curve, s.transitionMs, xOf, yOf));
      ctx.strokeStyle = s.color || "#888";
      ctx.lineWidth = lw;
      ctx.lineJoin = "round";
      ctx.setLineDash(s.dash ? (Array.isArray(s.dash) ? s.dash : [6, 4]) : []);
      ctx.stroke(line);
      ctx.setLineDash([]);
    }
  }

  // Path through one run of points, ending at run.end with the last value.
  _runPath(run, curve, T, xOf, yOf, path = new Path2D(), continuing = false) {
    const p = run.pts;
    const X = p.map((q) => xOf(q.t));
    const Y = p.map((q) => yOf(q.v));
    const xEnd = xOf(run.end);
    if (continuing) path.lineTo(X[0], Y[0]);
    else path.moveTo(X[0], Y[0]);
    if (curve === "step") {
      // Hold each value, then ease to the next one over `transition` seconds.
      const xStop = Math.max(xEnd, X[X.length - 1]);
      for (let k = 1; k < p.length; k++) {
        const nextT = k + 1 < p.length ? p[k + 1].t : Infinity;
        const x0 = X[k];
        const x1 = xOf(p[k].t + Math.min(T, nextT - p[k].t));
        const xm = (x0 + x1) / 2;
        const y0 = Y[k - 1];
        const y1 = Y[k];
        path.lineTo(x0, y0);
        if (x1 > xStop) {
          // The transition is still running where the run ends (now): draw it only up to there,
          // as a live window's clip would, instead of into the future and back.
          const xAt = (u) => x0 * (1 - u) ** 3 + 3 * xm * (1 - u) * u + x1 * u ** 3;
          let lo = 0;
          let hi = 1;
          for (let n = 0; n < 30; n++) {
            const mid = (lo + hi) / 2;
            if (xAt(mid) < xStop) lo = mid;
            else hi = mid;
          }
          const u = lo;
          // First part of the cubic (x0,y0) (xm,y0) (xm,y1) (x1,y1), split at u (de Casteljau).
          const yAt = y0 + (y1 - y0) * (3 * u * u - 2 * u * u * u);
          path.bezierCurveTo(
            x0 + (xm - x0) * u,
            y0,
            x0 + 2 * u * (xm - x0) + u * u * (x0 - xm),
            y0 + (y1 - y0) * u * u,
            xStop,
            yAt
          );
          return path;
        }
        path.bezierCurveTo(xm, y0, xm, y1, x1, y1);
      }
      path.lineTo(xStop, Y[Y.length - 1]);
      return path;
    }
    if (curve === "linear" || p.length < 3) {
      for (let k = 1; k < p.length; k++) path.lineTo(X[k], Y[k]);
    } else {
      // Monotone cubic (Fritsch–Carlson): smooth, without overshooting the data.
      const n = p.length;
      const d = [];
      for (let k = 0; k < n - 1; k++) d.push((Y[k + 1] - Y[k]) / (X[k + 1] - X[k] || 1e-9));
      const m = new Array(n);
      m[0] = d[0];
      m[n - 1] = d[n - 2];
      for (let k = 1; k < n - 1; k++) m[k] = d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2;
      for (let k = 0; k < n - 1; k++) {
        if (d[k] === 0) {
          m[k] = 0;
          m[k + 1] = 0;
          continue;
        }
        const a = m[k] / d[k];
        const b = m[k + 1] / d[k];
        const h = a * a + b * b;
        if (h > 9) {
          const tau = 3 / Math.sqrt(h);
          m[k] = tau * a * d[k];
          m[k + 1] = tau * b * d[k];
        }
      }
      for (let k = 0; k < n - 1; k++) {
        const dx = (X[k + 1] - X[k]) / 3;
        path.bezierCurveTo(X[k] + dx, Y[k] + m[k] * dx, X[k + 1] - dx, Y[k + 1] - m[k + 1] * dx, X[k + 1], Y[k + 1]);
      }
    }
    if (xEnd > X[X.length - 1]) path.lineTo(xEnd, Y[Y.length - 1]);
    return path;
  }

  _drawHover(ctx, series, hx, t0, win, pad, pw, ph, th) {
    const c = this._config;
    const t = t0 + ((hx - pad.l) / pw) * win;
    ctx.strokeStyle = th.text;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(hx) + 0.5, pad.t);
    ctx.lineTo(Math.round(hx) + 0.5, pad.t + ph);
    ctx.stroke();
    const rows = [
      {
        text: this._hoverLabel(t, win),
      },
    ];
    {
      for (const { s, pts, end } of series) {
        if (t > end || s.hidden) continue;
        let v = null;
        for (let k = pts.length - 1; k >= 0; k--) {
          if (pts[k].t <= t) {
            v = pts[k].v;
            break;
          }
        }
        if (v === null) continue;
        if ((s.transform === "positive" || s.transform === "negative") && v === 0) continue;
        if (ABS_IN_TOOLTIP.has(s.transform)) v = Math.abs(v);
        const unit = s.unit ?? c.unit;
        rows.push({ text: `${s.name || s.entity}: ${v.toFixed(s.precision ?? c.precision)}${unit ? " " + unit : ""}`, color: s.color });
      }
    }
    ctx.font = `12px ${th.font}`;
    const w = Math.max(...rows.map((r) => ctx.measureText(r.text).width)) + 26;
    const h = rows.length * 17 + 8;
    let bx = hx + 10;
    if (bx + w > pad.l + pw) bx = hx - 10 - w;
    const by = pad.t + 6;
    ctx.fillStyle = th.card;
    ctx.globalAlpha = 0.92;
    ctx.fillRect(bx, by, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = th.grid;
    ctx.strokeRect(bx + 0.5, by + 0.5, w, h);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    rows.forEach((r, n) => {
      const y = by + 12 + n * 17;
      if (r.color) {
        ctx.fillStyle = r.color;
        ctx.fillRect(bx + 8, y - 4, 8, 8);
      }
      ctx.fillStyle = th.primary;
      ctx.fillText(r.text, bx + (r.color ? 20 : 8), y);
    });
  }

  getCardSize() {
    return Math.ceil((this._config?.height || 400) / 50);
  }
}

if (!customElements.get("rav-graph-card")) {
  customElements.define("rav-graph-card", RavGraphCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "rav-graph-card",
    name: "Rav graph card",
    description: "Lichte tijdgrafiek: vloeiend live meeschuiven, terugscrollen, vlakken en lijnen",
  });
}
