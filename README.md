# html-artifact

A Claude Code plugin for **reviewable, interactive HTML documents**: RFCs, design docs, plans, code reviews, postmortems, reports, decision memos, and one-off tools such as test plans, data explorers, mind maps and comparison matrices. Pages can bind their numbers to live data, and the build draws graphs, sequence diagrams, ERDs, network maps, code maps, flame graphs and thinking frameworks from a few lines of text.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/tour-dark.webp">
  <img src="docs/screenshots/tour-light.webp" alt="The first screen of a design doc built with html-artifact. It has a headline that states the proposal, a table of contents, a callout, four headline numbers, a button that counts unanswered decisions and a Review button.">
</picture>

This is the first screen of [`examples/tour.src.html`](plugins/html-artifact/examples/tour.src.html), a design doc that uses every component except the slide deck. To try it, clone the repo and open `plugins/html-artifact/examples/tour.example.html` in a browser. The page needs no server. The [gallery](#gallery) below shows each component.

Claude writes content and plain HTML markup. A build script inlines prebuilt components, so every page comes out as one self-contained file with no network, no dependencies and no build pipeline. The file includes:

- light and dark themes, and a layout that works on a phone;
- a review kit: reviewed checkboxes, comments, text highlights that survive edits, quick labels, and delete/replace/general comments;
- **Send to Claude**, which posts the whole review back into the running session;
- data that stays current: a query runs at build time and its rows ship in the page, and the page can re-run it on a local server, in the browser with DuckDB-WASM, or through the viewer's own claude.ai connector.

## Install

```text
/plugin marketplace add aasimsani/html-artifact
/plugin install html-artifact@html-artifact
```

Claude Code leaves auto-update off for third-party marketplaces. To get new releases without reinstalling, open `/plugin`, go to **Marketplaces**, select **html-artifact** and turn on auto-update. Otherwise, run `/plugin marketplace update html-artifact` and then `/plugin update html-artifact@html-artifact`.

Ask for "an RFC for X", "review this PR as a page", "write up the outage" or "a test plan for this release", and the skill triggers. It stays out of the way for short answers and code-only requests.

## How it works

1. **Route.** The skill maps each piece of information to the simplest component for its shape: events go on a timeline, options into a comparison, a code change into an annotated diff. When the router has no row for the information, the skill looks the scenario up in `references/visualizations.md`, a dictionary of over 400 scenarios that each name a component and the reason for it.
2. **Write `<name>.src.html`** using the markup in `references/components.md`, following the per-type spine in `references/types/`.
3. **Build.** `scripts/build.mjs` lints the source, fills `pre[data-src]` code blocks from the repo, runs each data source's query, and draws every text block as SVG: diagrams, graphs, sequences, frameworks, flame graphs, trace waterfalls and code maps. It then detects which components the markup uses and inlines only those.
4. **Refine once.** The skill asks whether each section is the fastest way to understand its information. If not, it restructures the section as a Minto pyramid: the answer first, the visual before the prose, and the detail on demand.
5. **Verify.** `scripts/verify.mjs` drives the system Chrome with no npm dependency. It checks for console errors, external requests, dark mode, overflow at 400px, text under 12px, credential-shaped strings, and that text selection opens the comment helper.
6. **Iterate.** The reader comments, answers decision blocks and edits interactive blocks, then presses Send to Claude. The agent edits the source and rebuilds. Highlights re-anchor, and changed sections show a word diff.

## Components

| Family | Markup |
|---|---|
| shell | page layout, TOC, theme toggle, table style, `HA.register` for interactive state |
| review | reviewed checkboxes, comments, highlights, quick labels, tray, exports, Send to Claude, share links, version diff |
| content | `aside.callout`, `dl.stats`, `div.bar`, `span.claim`, `ol.chain`, `ol.ranked`, `ul.checklist` |
| timeline | `ol.timeline`, `ol.stepper`, `div.roadmap` |
| diagram | `figure.flow`, and `figure.diagram` with a text block: `text/diagram` on a grid, with `zone` lines for VPCs, subnets and trust boundaries; `text/graph`, laid out automatically, for state machines and dependency graphs; `text/sequence` for calls and replies with activations and frames. Every drawn diagram has a legend, neighbour highlighting, Copy SVG and an "As text" version for screen readers |
| code maps | `figure.calls` draws a call graph from the CodeGraph CLI, `figure.lineage` draws dbt lineage from `manifest.json`, and `figure.atlas` draws a slice of an /atlas map with a change marked |
| frameworks | `figure.fishbone`, `figure.cynefin`, `figure.iceberg` and `figure.storymap` from text, `div.quadrant` with presets, and `ul.mindmap data-levels` for opportunity trees and issue trees |
| perf | `figure.flame` draws a flame graph from folded stacks or speedscope JSON, and `figure.waterfall` draws a trace's spans from OTLP JSON with the critical path marked |
| mock | `figure.mock`: real HTML in a browser, phone or terminal frame, with numbered pins |
| table | `table[data-sortable]`, `table.matrix` |
| code | syntax colours, `pre[data-src]` filled from the repo, `pre.diff`, `div.annotated`, `table.findings`, `ol.risk` |
| ask | `div.ask` decision blocks, `[data-if]` consequences, an "N to answer" button |
| chart, data | `script[type="text/source"]` runs a query with the DuckDB CLI at build time. `figure.chart`, `table`, `dl.stats`, `div.explorer` and `data[data-bind]` bind to it with `data-source`, and each gets a provenance line. A `$param` takes its value from a `div.ask`, and `expect` checks the result at build time |
| live data | `refresh = serve` re-runs a source on a local server while the page is open, `refresh = page` re-runs it in DuckDB-WASM when the reader types a value or clicks a bar (`data-select`), and `from = connector` reads the viewer's own claude.ai connector on a published page. Each note says `live`, `in page` or `stale` |
| chart overlays | `figure.chart` gains `data-refs` for goal and limit lines, `data-bands` for percentile bands, `data-dashed` for forecasts, `data-events` for incident markers, and `data-mark="heat"` for heat maps |
| erd | `div.erd` draws crow's-foot ends, EER subtypes, composite and polymorphic keys, and lays tables out in columns. A `from = schema` source fills it from SQLite, DuckDB, Postgres or MySQL |
| testplan, explorer, mindmap, variants, playground, deck, editor | interactive artifact types, each with a reference in `references/types/` |

### Gallery

The first rows are crops of the tour example, except the slide. The rows after the slide come from the demo pages in [`docs/demo/`](docs/demo/), one page per feature. Click an image to see it at full size. `node docs/shots.mjs` captures them again after a component or an example changes.

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/review.webp" alt="The review drawer beside a design doc. One sentence is highlighted, and its comment shows under the paragraph and in the drawer, next to a Send to Claude button."><br><b>review</b><br>The reader comments on selected text. The drawer lists every comment and sends the review to Claude.</td>
<td width="50%" valign="top"><img src="docs/screenshots/content.webp" alt="A numbered cause chain with the defect in red, two claims tagged verified and guess, a checklist with owners and dates, and a bar split into three shares."><br><b>content</b><br><code>ol.chain</code>, <code>span.claim</code>, <code>ul.checklist</code> and <code>div.bar</code> show a cause, how sure a claim is, who does what and a share. The first screenshot has <code>aside.callout</code> and <code>dl.stats</code>.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/timeline.webp" alt="A four-step stepper, a roadmap with two lanes and a today line, and a dated timeline of three events."><br><b>timeline</b><br><code>ol.stepper</code>, <code>div.roadmap</code> and <code>ol.timeline</code> show steps, a plan across months and events in time.</td>
<td width="50%" valign="top"><img src="docs/screenshots/diagram.webp" alt="A five-box request flow, and under it a diagram with a rate limiter that points to handlers, a Redis store and a red 429 response."><br><b>diagram</b><br><code>figure.flow</code> draws a straight path. <code>figure.diagram</code> draws a text diagram on a grid, and a click on a box opens its detail.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/ask.webp" alt="Two decision blocks with radio options. Each marks one option as recommended, and a line under the first block states what that answer changes."><br><b>ask</b><br><code>div.ask</code> asks for a decision and marks the recommended answer. A <code>data-if</code> line says what the chosen answer changes.</td>
<td width="50%" valign="top"><img src="docs/screenshots/table.webp" alt="A decision matrix with a slider on each weighted column and the winning row in green, above a table with a filter box and a Copy CSV button."><br><b>table</b><br><code>table.matrix</code> scores options against weights that the reader drags. <code>table[data-sortable]</code> sorts and filters rows.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/code.webp" alt="A findings table, two risk bars, and two diffs whose changed lines carry markers F1 to F3 that match the notes under each diff."><br><b>code</b><br><code>table.findings</code>, <code>ol.risk</code> and <code>pre.diff</code> with margin notes make a code review.</td>
<td width="50%" valign="top"><img src="docs/screenshots/testplan.webp" alt="A test plan with a progress line and three steps. Each step lists an action, a pass condition and what to watch for, with status buttons and a notes box."><br><b>testplan</b><br><code>div.testplan</code> holds steps that a tester marks as pass, fail, blocked or skipped.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/explorer.webp" alt="A data explorer with checkboxes for plan and region, a search box, a small bar chart by day and a table of eight rows."><br><b>explorer</b><br><code>div.explorer</code> filters and searches a dataset that is embedded in the page.</td>
<td width="50%" valign="top"><img src="docs/screenshots/variants.webp" alt="Three cards side by side, each with pros and cons, Pick, Shortlist and Reject buttons and a notes box."><br><b>variants</b><br><code>div.variants</code> puts alternatives side by side to pick, shortlist or reject.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/mock.webp" alt="A terminal frame that shows a curl command and a 429 response. A numbered pin marks the retry-after header, and a note under the frame explains it."><br><b>mock</b><br><code>figure.mock</code> shows real HTML in a browser, phone or terminal frame, with numbered pins.</td>
<td width="50%" valign="top"><img src="docs/screenshots/erd.webp" alt="Three database tables, plans, api_keys and orgs, joined by lines with crow's-foot ends, and a legend for exactly one and zero or many."><br><b>erd</b><br><code>div.erd</code> draws a database schema with crow's-foot ends from each foreign key's nullability and uniqueness. A <code>from = schema</code> source reads it from the database.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/mindmap.webp" alt="An idea tree with three levels. Each node has buttons to mark it, add a child or a sibling, and delete it. One node is struck through."><br><b>mindmap</b><br><code>ul.mindmap</code> is an idea tree that the reader grows, marks and prunes.</td>
<td width="50%" valign="top"><img src="docs/screenshots/editor.webp" alt="A list of four tickets. Each row has must, should and later buttons and a remove button."><br><b>editor</b><br><code>ol.editor-list</code> is a list to triage, reorder and label.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/playground.webp" alt="Two sliders, a select and two buttons above a preview box that holds a dark toast message."><br><b>playground</b><br><code>form.playground</code> ties sliders to CSS variables, so the reader feels a parameter before it ships.</td>
<td width="50%" valign="top"><img src="docs/screenshots/deck.webp" alt="A slide in present mode with a large headline, a four-box flow, a slide counter that reads 2 / 4 and a progress bar."><br><b>deck</b><br><code>body.deck</code> presents each section as a slide, with speaker notes. This slide is from <code>examples/deck.src.html</code>.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/data-answers.webp" alt="A decision block asking which region the totals should show, with EU recommended, above three headline numbers and a sentence with a bound revenue figure."><br><b>data</b><br>A <code>div.ask</code> feeds a <code>$param</code>, and every block bound to the source re-renders for the chosen answer.</td>
<td width="50%" valign="top"><img src="docs/screenshots/data-filters.webp" alt="A number input for the smallest order day above a bar chart of revenue by region, with the EU bar selected and the totals below filtered to EU."><br><b>live data</b><br><code>refresh = page</code> re-runs the query in DuckDB-WASM when the reader types a value or clicks a bar.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/graph.webp" alt="A payment state machine laid out top to bottom, from a start dot through pending, authorized, retrying, captured, failed and refunded, with labelled transitions and a final state."><br><b>text/graph</b><br>The build lays out a state machine or dependency graph from a list of edges.</td>
<td width="50%" valign="top"><img src="docs/screenshots/sequence.webp" alt="A sequence diagram between a browser, a web app, an auth server and a resource API, with activation bars, an alt frame and dashed replies."><br><b>text/sequence</b><br>Calls, replies, activations and alt, loop and opt frames, drawn from text.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/zones.webp" alt="A network diagram with a dashed VPC boundary around two availability zones, each holding app and data subnets, with an ALB in front and replication between two databases."><br><b>zones</b><br><code>zone</code> lines frame VPCs, subnets and trust boundaries around the nodes of a text diagram.</td>
<td width="50%" valign="top"><img src="docs/screenshots/iceberg.webp" alt="An iceberg with the outage event above the waterline and patterns, structures and mental models in bands below it."><br><b>figure.iceberg</b><br>The visible event above the waterline, and the patterns, structures and beliefs below it.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/atlas.webp" alt="A slice of a codebase map with nested groups for the web app, the API server and the workers, and the groups a change touches outlined in the accent colour."><br><b>figure.atlas</b><br>A slice of an /atlas map, with the groups a branch's change touches marked.</td>
<td width="50%" valign="top"><img src="docs/screenshots/calls.webp" alt="A call graph that fans out from build to its callees, each box labelled with its file and line."><br><b>figure.calls</b><br>A call graph from the CodeGraph CLI, stamped with its commit and marked stale when the file has changed since.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/overlays.webp" alt="A latency chart with a shaded p50 to p99 band, a red SLO line at 500 ms, and four numbered incident markers with a legend under the chart."><br><b>chart overlays</b><br>Reference lines, percentile bands and incident markers that come from a second source.</td>
<td width="50%" valign="top"><img src="docs/screenshots/heat.webp" alt="A heat map of pages by hour of day and weekday, with a log colour scale from 1 to 412."><br><b>heat</b><br><code>data-mark="heat"</code> counts across two dimensions, and switches to a log scale when counts span two decades.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/fishbone.webp" alt="An Ishikawa diagram with six cause categories on ribs that lead to the effect, p99 checkout latency doubled every Monday."><br><b>figure.fishbone</b><br>Causes grouped by category, drawn from an indented text list.</td>
<td width="50%" valign="top"><img src="docs/screenshots/cynefin.webp" alt="A Cynefin map with problems placed in the complex, complicated, chaotic and clear domains, the confused centre, and labelled moves between domains."><br><b>figure.cynefin</b><br>Which domain each problem sits in, and how problems move between domains.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/quadrant.webp" alt="A two-by-two grid on impact and effort with quick wins, big bets, fill-ins and money pit quadrants."><br><b>div.quadrant</b><br>Items sorted into four quadrants on two named axes, with presets such as impact and effort.</td>
<td width="50%" valign="top"><img src="docs/screenshots/storymap.webp" alt="A story map with activities across the top, steps under them, and stories in release rows for the walking skeleton, release 2 and later."><br><b>figure.storymap</b><br>The backbone of a product with release slices beneath it.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/flame.webp" alt="A flame graph of checkout CPU samples, with frames matching handlebars outlined and a legend for merged thin frames."><br><b>figure.flame</b><br>A flame graph from folded stacks or speedscope JSON, with a search that outlines matching frames.</td>
<td width="50%" valign="top"><img src="docs/screenshots/waterfall.webp" alt="A trace waterfall of a checkout request with spans per service, two failed charge attempts in red, and the critical path marked."><br><b>figure.waterfall</b><br>One trace's spans from OTLP JSON, with the critical path and errors marked.</td>
</tr>
</table>

## Layout

```text
.claude-plugin/marketplace.json
plugins/html-artifact/
├── .claude-plugin/plugin.json
├── skills/html-artifact/
│   ├── SKILL.md                 # router, loop, refinement pass
│   ├── components/              # <name>.css / <name>.js, inlined by build.mjs
│   ├── references/              # components.md, visualizations.md (the scenario dictionary), types/*.md, rules/*.md
│   └── scripts/                 # build.mjs, lint.mjs, verify.mjs, cdp.mjs, receiver.mjs, listen.sh, serve.mjs,
│                                # data.mjs and schema.mjs for sources, and one renderer per drawn block:
│                                # diagram, layout, graph, sequence, erd, codemap, chart, frameworks, flame, waterfall
├── examples/                    # tour and deck: every component, as source and as built pages
├── tests/                       # node --test tests/*.test.mjs (headless Chrome)
└── evals/                       # claude plugin eval: trigger and structure checks
docs/
├── screenshots/                 # README images; shots.mjs captures them
├── demo/                        # one demo page per feature, as source and as built pages, with their data
├── plans/                       # implementation plans, with phased todos
├── proposals/                   # proposals the plans implement, such as live data components
├── research/                    # competitor survey, feature list, the technical-diagrams roundup, notes
└── briefs/                      # the briefs each agent worked from for the diagram stack
bench/                           # quality and cost comparison against other skills
```

## Tests

```bash
cd plugins/html-artifact
node --test tests/*.test.mjs          # component tests; needs Node ≥ 22 and Google Chrome
claude plugin eval . --allow-tools Write Edit Bash   # trigger evals, billed to your account
```

[`plugins/html-artifact/evals/README.md`](plugins/html-artifact/evals/README.md) gives the full eval command, explains the scores and logs every run.

## Releases

Claude Code installs a new copy of a plugin only when its `version` changes. So any PR that changes files under `plugins/html-artifact/` must also bump `version` in `.claude-plugin/plugin.json` and in `skills/html-artifact/SKILL.md`. Changes that touch only `evals/` don't need a bump. The `plugin-version` check enforces this on every PR, and you can run it locally with `scripts/check-plugin-version.sh origin/main`.

## Credits

- The diagram, timeline, checklist, matrix, code-review and redaction rules are adapted from [f-labs-io/agent-html-skills](https://github.com/f-labs-io/agent-html-skills) (MIT). The local listener for Send to Claude follows its design.
- The trigger discipline, chart rules, style bans and the headless verify pass are adapted from [dogum/html-artifacts](https://github.com/dogum/html-artifacts) (Apache-2.0).
- The annotation types, quick labels, decision blocks and share links take their ideas from [backnotprop/plannotator](https://github.com/backnotprop/plannotator) and [nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer).
- The source lint, code filled from the repo, text diagrams on a grid, mockups with pins and the "to answer" button take their ideas from the html-plan plugin in [anthropics/claude-plugins-community](https://github.com/anthropics/claude-plugins-community).
- The original methodology comes from [thariqs.github.io/html-effectiveness](https://thariqs.github.io/html-effectiveness/).
