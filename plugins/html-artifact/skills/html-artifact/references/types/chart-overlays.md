# Chart overlays and the heat mark

A `figure.chart` with a line, area or dot mark can carry context on top of its data: reference lines for a limit or a goal, bands between two columns, dashed series, and numbered event markers from a second source. `data-mark="heat"` draws a two-dimensional grid of counts. The build draws all of them, and live pages redraw them when a source re-runs.

```html
<script type="text/source" data-id="latency">
from  = file data/checkout_latency.csv
query = select ts::timestamp as ts, p50, p95, p99 from src order by ts
</script>
<script type="text/source" data-id="incident">
from  = file data/checkout_events.csv
query = select ts::timestamp as ts, label, kind from src
</script>

<figure class="chart" data-source="latency" data-mark="line" data-x="ts" data-y="p50"
  data-bands="p50:p99; p50:p95" data-refs="SLO p99 500 ms:500:crit" data-events="incident">
  <figcaption>Checkout latency in ms. The line is the median, and the bands reach p95 and p99.</figcaption></figure>

<figure class="chart" data-source="pages" data-mark="heat" data-x="hour" data-y="weekday" data-value="pages">
  <figcaption>Pages by hour of day and weekday, this quarter.</figcaption></figure>
```

| Attribute | What it draws |
|---|---|
| `data-refs="label:value[:tone]; …"` | One dashed horizontal line per pair, labelled at the left of the plot so the label shows at the scroll origin. The tone is `crit`, `high`, `med`, `low`, `good` or `q`. The y axis grows to include every line |
| `data-bands="low:high; …"` | A fill between two columns, at most three bands. The widest band is the lightest, and each narrower band sits on top and darker. A key below the chart names each band |
| `data-dashed="col, …"` | The named series as a dashed line. The series' end label names it, so the dash never carries meaning alone |
| `data-events="source-id"` | A dashed rule and a numbered badge for each row of that source, numbered in time order. A key below the chart reads `1 · detected · 14:02` |
| `data-value="col"` | On `data-mark="heat"` only, the column that holds each cell's count |

## Events

- The events source has the columns `ts` and `label`, and an optional `kind`. Its `ts` uses the same units as the chart's `data-x`, which must hold times or numbers.
- A row with `kind = deploy` draws a short tick on the x axis and no badge. The key lists it as `deploy · v4.12 · 14:02`.
- Badges closer than 20px stack in rows, and the plot starts below the lowest row.
- An event outside the chart's x range is a build problem.
- The key below the chart is the text alternative for the markers, so write labels that read on their own.

## Heat

- Each row is one cell: `data-x`, `data-y` and `data-value`. Let DuckDB do the binning with `date_trunc`, `floor` or `width_bucket`, and send counts.
- Integer buckets fill their whole range, so an hour with no rows still keeps its column. Other values keep the query's order, so sort weekdays with `list_position`.
- A cell's colour steps in lightness from the background to `--accent`. A zero count draws nothing.
- When the counts span more than two decades, the scale is logarithmic and the colour key says `log scale`.
- Each cell must stay at least 6px wide at 640px, and the build reports a problem with the largest column count that fits.
- A `details.alt` table below the chart lists the ten biggest cells as text.
- A calendar or on-call grid works the same way, with `data-x="week"` and `data-y="weekday"` or `data-y="person"`.

## Avoid

- Averaging percentiles across buckets. Compute each bucket's percentile in SQL from that bucket's own rows.
- Two y axes. Stack two `figure.chart` blocks that share `data-x`, such as saturation above queue depth.
- A reference line for a value the reader can't act on. A limit, an SLO or a goal earns a line, and a mean does not.
