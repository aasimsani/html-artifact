# Flame graphs and trace waterfalls

Two figures the build draws from performance data. `figure.flame` shows where a profile spends its
time or memory. `figure.waterfall` shows one request's spans on a shared time axis and marks its
critical path. Both render to SVG at build time, so the page reads correctly before any JS runs.

## Flame graph

```html
<figure class="flame" data-focus="render">
  <script type="text/folded">
main;handle;parse_json 40
main;handle;render_html;escape 25
main;gc 25
  </script>
  <figcaption>Rendering HTML takes a third of the request.</figcaption>
</figure>

<figure class="flame" data-src="profiles/cpu.speedscope.json" data-orient="up">
  <figcaption>The import job spends most of its time in the CSV parser.</figcaption>
</figure>
```

- The data is folded stacks inside `script type="text/folded"`: one stack a line, frames joined by `;` from the root, then a count. Identical stacks add up.
- `script type="application/json"` holds a speedscope file instead. The build reads both sampled and evented profiles, and it merges every profile in the file into one tree.
- `data-src="path"` reads either format from a file under `--root`. A file whose text starts with `{` is read as speedscope. The build refuses paths outside the root and files named like secrets, as it does for `pre data-src`.
- pprof files need a protobuf decoder, so the build does not read them. Convert one first with `go tool pprof -raw` and a folding script, or export speedscope JSON from speedscope.app.
- The default is an icicle, with the root on top. `data-orient="up"` flips it into a classic flame graph with the root at the bottom.
- `data-focus="text"` outlines every frame whose name contains the text, and the legend names it.
- Children sit in alphabetical order, so the x position carries no meaning and only the width does. A frame's width is its share of the total.
- Frames from one module share a colour. The module is the speedscope `file`, or the frame name up to its last `.`, `::`, `:` or `/`.
- A frame shows its name when three characters fit, cut with `..` when the name is longer. Every frame carries a `<title>` with its full name, value and share, so hovering shows it without JS.
- Frames narrower than 0.1px merge into one hatched "other" block at the end of their parent.
- Under the figure, a "As text" disclosure lists the top ten frames by self value and by total value.

## Trace waterfall

```html
<figure class="waterfall" data-src="traces/checkout.json">
  <figcaption>The card charge holds checkout for 56 ms.</figcaption>
</figure>
```

- The data is OTLP JSON (`resourceSpans`, as an OpenTelemetry collector's file exporter writes it) or Jaeger JSON (a trace with `spans` and `processes`, bare or inside `data`). It sits inline in `script type="application/json"` or comes from `data-src`.
- Each row is one span, labelled `service · name` in the left gutter and indented 12px a level. Rows go depth first, with children in start order.
- The axis is shared, and its ticks step by 1, 2 or 5 in µs, ms or s.
- Each service gets its own colour, and the legend lists the services when there is more than one.
- The duration sits after each bar. An error span (OTLP `status.code` 2, or a Jaeger `error` tag) gets a red outline, and its label starts with "error".
- A dark strip along the bottom of a bar marks the time that bar spends on the critical path. The build computes it as the Jaeger UI does. It walks back from the root's end, takes the child that finished last each time, and skips siblings that overlap the chosen child. A consumer span under a producer stays off the path.
- Under the figure, a "As text" disclosure lists every span with its service, start, duration and whether it is critical.

## Problems the build reports

- A folded line without a count, or JSON that is neither speedscope, OTLP nor Jaeger.
- A profile deeper than 40 frames. The build draws the top 40 rows, so trim the stacks to the part that matters.
- A trace with more than 60 spans. The build keeps the deepest level that fits in 60 rows, and each row at that level shows `+n` for the spans folded into it. Draw one subtree instead.
- A file that holds more than one trace. The build draws the first.

## Avoid

- Using a flame graph to show change over time. A flame graph sums every sample, so order in time is lost. Use a chart for a trend.
- Pasting a whole production trace. Cut it to the request the section is about, because the figure is for one reader's question.
- Reading the waterfall on a phone without scrolling. The figure keeps 12px text and scrolls sideways inside its box, so point the reader at the "As text" table on narrow screens.
