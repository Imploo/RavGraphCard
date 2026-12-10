# Rav Graph Card

A lightweight time graph card for [Home Assistant](https://www.home-assistant.io/), drawn on a canvas.
No chart library: plain canvas 2D, `requestAnimationFrame` and Home Assistant's own websocket API (~50 KB, no dependencies).

## Features

- **Smooth live scrolling**: short windows move every frame; a new value eases in instead of jumping.
- **Read values**: hover with the mouse, or long press on touch: the graph freezes and you can slide along it until you let go.
- **Browse and zoom**: drag or swipe to go back in time, pinch (touch/trackpad) or ctrl+wheel to zoom the time axis. Reaching the end resumes live. **Live ▶** jumps back to now and follows it again (zoom kept); **↺** restores the default zoom.
- **Data from the data provider**, no resampling in the card:
  - entity state history, then live updates through `hass`;
  - long-term statistics (5-minute or hourly mean/min/max);
  - the history of a state attribute;
  - forecast lists in an attribute (price, solar or weather forecasts), optionally merged from several attributes or entities.
- Areas and lines, step / linear / smooth (monotone) curves, dashed lines, bands between two series (`fill_to`).
- Left, right and extra hidden y-axes, reference lines, header values, legend.
- Windows: rolling (`15m`, `24h`, `7d`), `today`, day-aligned (`align: day`) or reaching into the future (`offset`).
- Long windows (`365d`) for values per day, week or month: calendar ticks, `bucket` tooltips and `max_back` to browse further back.
- Reloads the gap after the card was hidden (other view, background tab); only redraws when needed for long windows.

## Installation

### Marketplace / HACS (custom repository)

1. Add `https://github.com/Imploo/RavGraphCard` as a custom repository, category **Dashboard**.
2. Install **Rav Graph Card** and refresh the browser.

### Manual

1. Copy `rav-graph-card.js` to `/config/www/`.
2. Add a dashboard resource: URL `/local/rav-graph-card.js?v=1`, type **JavaScript module**.
3. After updating the file, bump `?v=` so browsers load the new version (`/local` is cached for 31 days).

## Examples

Live power, 15 minutes, import and export split from one P1 sensor:

```yaml
type: custom:rav-graph-card
title: Live (15 min)
window: 15m
max_window: 3h
header:
  - entity: sensor.house_consumption
    name: Consumption
    color: "#f5af00"
series:
  - entity: sensor.solar_power
    name: Solar
    transform: negate
    fill: rgba(0,102,0,0.6)
  - entity: sensor.house_consumption
    name: Consumption
    fill: rgba(245,175,0,0.6)
  - entity: sensor.grid_power
    name: Import
    transform: positive
    fill: rgba(51,153,255,0.6)
  - entity: sensor.grid_power
    name: Export
    transform: negative
    fill: rgba(51,170,51,0.6)
```

Energy price today and tomorrow (forecast attributes), tax shown as a band above the price:

```yaml
type: custom:rav-graph-card
title: Energy price
window: 48h
align: day
unit: ct
precision: 1
y_title: ct/kWh
series:
  - entity: sensor.energy_price
    name: Incl. tax
    attribute: raw_today
    time_key: start
    value_key: value_incl_tax
    merge:
      - attribute: raw_tomorrow
    fill: rgba(171,71,188,0.28)
    fill_to: excl
  - entity: sensor.energy_price
    id: excl
    name: Excl. tax
    attribute: raw_today
    time_key: start
    value_key: value
    merge:
      - attribute: raw_tomorrow
    color: "#ab47bc"
    line_width: 2
```

Voltage from long-term statistics:

```yaml
type: custom:rav-graph-card
title: Grid voltage
window: 24h
unit: V
precision: 1
y_zero: false
series:
  - entity: sensor.voltage_l1
    name: L1
    statistic: mean
    line_width: 1
```

## Options

```yaml
type: custom:rav-graph-card
title: Live (15 min)          # optional card title
window: 15m                   # 15m | 24h | 7d | today (00:00–24:00). Default 15m (legacy: minutes: 15)
height: 400                   # total card height in px
offset: 48h                   # shift the live window into the future: 72h + offset 48h = -24h … +48h
align: day                    # start the window at today 00:00 (e.g. window: 48h = today + tomorrow)
legend: true                  # legend row under the graph (series with a name; legend: false to skip one)
max_window: 3h               # how far you can zoom out (pinch / ctrl+wheel). Default 30d (or the window, if longer)
max_back: 400d               # how far you can browse back from now. Default 30d
bucket: day                   # values are per day | week | month: the tooltip shows that period
                              # instead of the time under the cursor (default: time, plus date
                              # for windows over a day)
# When ticks would be more than a day apart, they follow the calendar: days, Mondays or months.
smooth: true                  # redraw every frame; default true for windows ≤ 1h
transition: 1                 # s, ease from old to new value (curve: step). Default 1
line_width: 0                 # default line width for all series (0 = fill only)
unit: W                       # default unit for tooltip and header
precision: 0                  # default decimals for tooltip and header

# Left y-axis
y_zero: true                  # include 0 / fill down to 0. Default: true when a left series has fill
y_min: / y_max:               # fixed range instead of auto
min_span: 200                 # minimum visible range (default 200 for W with y_zero)
y_title: ct/kWh               # small label above the axis
# Right y-axis (used when a series has y_axis: right)
y_right_zero: true            # default true
y_right_min: / y_right_max: / y_right_min_span:
y_right_title: kW

axes:                         # extra hidden y-axes, e.g. a 0–100 % scale for clouds
  wolken:
    min: 0
    max: 100
    zero: true                # include 0 (default true)
    min_span:

lines:                        # horizontal reference lines
  - y: 11
    color: green
    y_axis: left              # left | right | a name from axes
    width: 1
    dash: true                # true or [dash, gap] in px

header:                       # big current values above the graph
  - entity: sensor.eigen_verbruik
    name: Eigen verbruik
    color: "#f5af00"
    abs: true                 # show absolute value
    scale: 100                # multiply (e.g. €/kWh -> ct)
    unit: ct                  # overrides card unit
    precision: 1              # overrides card precision
    attribute: forecast       # optional: take the current item from a forecast list instead of the state
    time_key: datetime        #   (same keys as attribute series below)
    value_key: electricity_price_excl_tax

series:
  - entity: sensor.p1_rest_vermogen   # required
    name: Import
    color: "#3399ff"          # line colour and tooltip swatch
    id: excl                  # name for this series, so another series can point at it (fill_to)
    fill: "rgba(51,153,255,0.6)"   # area fill down to the baseline; omit for line only
    fill_to: excl             # fill the band between this series and the series with that id
                              # (instead of down to the baseline); works with any curve/source
    show_line: false          # draw only the fill, even if line_width > 0
    hidden: true              # not drawn and not in the tooltip; only usable as a fill_to target
    line_width: 1.5           # overrides card line_width
    dash: true                # dashed line: true or [dash, gap]
    transform: positive       # none | negate | abs | positive | negative
    curve: step               # step (hold + eased transition) | linear | smooth (monotone cubic)
                              # default: smooth for statistics, step otherwise
    transition: 1             # s, overrides card transition (default 0 for attribute series)
    y_axis: left              # left | right | a name from axes
    unit: W                   # tooltip unit, overrides card unit
    precision: 0              # tooltip decimals
    extend: now               # where the last value stops: now | interval | none
                              # default: now (entity/statistic), interval (attribute)

    # Source = long-term statistics instead of state history
    statistic: mean           # mean | min | max
    period: 5minute           # 5minute | hour

    legend: false             # leave this series out of the legend

    # Source = history of a state attribute instead of the state
    history_attribute: cloud_coverage

    # Source = list in a state attribute (forecasts)
    attribute: forecast       # attribute holding a list of objects
    time_key: datetime        # timestamp field in each item (default datetime)
    value_key: electricity_price   # value field (required)
    scale: 0.00001            # multiply values
    merge:                    # append more lists to this series (same time_key/value_key)
      - attribute: raw_tomorrow               # another attribute of the same entity
      - entity: sensor.solcast_pv_forecast_forecast_tomorrow   # same attribute of another entity
    time_shift: -1d           # move in time, e.g. -1d to lay tomorrow over today
    from_now: interpolate     # only from now on, starting with the value at this moment:
                              # interpolate (between the surrounding items) | hold (previous item)
```

## License

MIT
