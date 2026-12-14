# Scenario → visualization dictionary

Find the reader's question in the pattern table first. If the scenario is specific to a field, find it in that field's table below. Each row names the component to use and the reason. The markup for every component is in `components.md`.

A row tagged `· planned P<n>` names a component that PR n of the diagram stack builds. Until that PR lands, use the component after **today**.

## How to read a row

- **Scenario** is what the reader needs to get from the page, in their words.
- **Use** is the component, with the attributes that matter.
- **Why** says what the form makes obvious, or the mistake it prevents.

## Grokkable patterns

Most scenarios reduce to one of these questions. The form follows from the question, never from the data's source.

| The reader asks… | Use | Why |
|---|---|---|
| What is the one number? | `dl.stats` with one item, or a `data data-bind` inside the sentence | One number needs no axis. A chart around it hides it. |
| How do these few numbers compare? | `dl.stats` for up to five, a short `table` for more | People compare digits faster than bar lengths when there are few. |
| Which is biggest or smallest? | `figure.chart data-mark="bar"`, sorted, labelled at the bar ends | Sorted bars make rank visible without reading numbers. |
| What share of the whole is each part? | `div.bar` with up to five segments | A stacked bar keeps parts on one scale. Pies make people compare angles. |
| How did it change over time? | `figure.chart data-mark="line"` with the time on x | A line shows direction, rate and turning points at once. |
| How much accumulated over time? | `figure.chart data-mark="area"` from zero | The filled area reads as a quantity that builds up. |
| How are values spread out? | `figure.chart data-mark="bar"` over buckets the query computes | A histogram shows skew, gaps and outliers that an average hides. |
| Do two measures move together? | `figure.chart data-mark="dot"` with numeric x and y | A scatter shows correlation, clusters and outliers in one view. |
| What happened, in what order? | `ol.timeline` | Timestamps down the left make gaps and bursts visible. |
| What are the steps? | `ol.stepper` for 3–6, a numbered list for more | Numbered steps can be referred to and followed. |
| What causes what? | `ol.chain` with the defect step toned crit | A chain shows the path from trigger to impact. |
| How does a request move through the system? | `figure.flow` for a straight chain, `figure.diagram` with `text/diagram` for branches | The reader traces one path with their finger. |
| Who talks to whom, and in what order? | `text/sequence` · planned P3 — today `figure.diagram` with numbered edge labels | Lifelines put time on the vertical axis. |
| What states can it be in? | `text/graph` · planned P1 — today `figure.diagram` with `text/diagram` and event labels on edges | States as boxes and events as arrows show every allowed move. |
| What depends on what? | `text/graph` · planned P1 — today `figure.diagram` with layered grid rows | Layers by depth show what breaks when a node fails. |
| What is inside what? | `ul.mindmap` for ideas, `text/diagram` with `zone` lines · planned P4 — today `figure.diagram` with grouped grid rows | Nesting shows containment and boundaries. |
| How is it structured, top to bottom? | `ul.mindmap`, or a nested list | A tree shows parent and child without a drawing. |
| Which option should we pick? | `table` with a verdict column, `table.matrix` when criteria have weights | Options in rows and criteria in columns make trade-offs scannable. |
| What do you need me to decide? | `div.ask` with a `data-default` | The decision sits in the section it changes, with the recommendation selected. |
| What should I do next? | `ul.checklist` with owners and dates | An action without an owner and a date doesn't happen. |
| Where do I look first? | `ol.ranked` | Order states the priority without a separate column. |
| How sure are you? | `span.claim` with `data-evidence` | The reader sees which claims rest on evidence. |
| What does it look like? | `figure.mock` with numbered `ol.pins` | Real HTML beats a description of a screen. |
| What changed in the code? | `pre.diff` inside `div.annotated` | The diff is the evidence, and the notes sit beside the lines. |
| How does this parameter feel? | `form.playground` | Moving a slider teaches more than a table of values. |
| How does the answer change with my input? | `div.ask` bound to a `$param` in a `text/source` query | Every bound block re-renders, so the reader explores without a server. |
| Which of these rows matter? | `div.explorer` with `data-facets` | Facets and search let the reader slice rows themselves. |
| Where is it slow, or costly? | `figure.flame` · planned P8 — today `figure.chart data-mark="bar"` of the top frames | Width proportional to cost shows the hot path at a glance. |
| Is it inside the limit? | `figure.chart data-refs` · planned P6 — today `figure.chart data-mark="line"` with the limit as a second series | A line against its threshold answers yes or no visually. |
| Where are the hot spots in two dimensions? | `figure.chart data-mark="heat"` · planned P6 — today a `table` with toned cells | Colour intensity on a grid shows concentration. |
| Which quadrant is each item in? | `div.quadrant` · planned P7 — today a `table` with a quadrant column | Two axes sort items into four actions. |
| What is the main point? | `aside.callout` with a `data-tone` | A callout states the verdict before the detail. |

## Ten rules that make a visual grokkable

1. One figure answers one question. If the caption needs "and", split the figure.
2. The caption states the takeaway as a sentence, not the topic.
3. Sort categories by value unless their order means something, such as time or a pipeline stage.
4. Label marks directly. A legend is the fallback, and a tooltip is never the only way to read a value.
5. Use colour for meaning only, with three colours at most, and pair each colour with a shape, a dash or a label.
6. Keep diagrams to 12 nodes. Split a larger picture into a map plus a detail view per area.
7. Put the main path on the first row or column, and the exceptions below it.
8. Give every diagram a text version the reader can scan on a phone: a list, a table or a numbered legend.
9. Start bar axes at zero, state units, and say which percentile a latency number is.
10. Show the source and the time it was measured. `text/source` blocks do this for you.

## Numbers and analytics

| Scenario | Use | Why |
|---|---|---|
| A KPI and its change since last period | `dl.stats` with the delta in the `dd` text and a `data-tone` | The tone tells the reader good or bad before they read the number. |
| A number inside a sentence | `data data-bind` with `data-format` | The number updates with the source, so the prose never goes stale. |
| Two metrics with different units over the same time | Two `figure.chart` blocks stacked, each with its own y | Two axes on one chart let the author imply a correlation by scaling. |
| Revenue by region this quarter | `figure.chart data-mark="bar"` sorted by revenue | Sorted bars rank the regions without reading numbers. |
| Revenue by region over twelve months | `figure.chart data-mark="line" data-series="region"` | One line per region shows who grew and who stalled. |
| More than six series over time | The top five as a `figure.chart data-series`, the rest summed as "other" | Seven lines turn into a tangle nobody reads. |
| Share of traffic by browser | `div.bar` with the top four and "other" | A single stacked bar keeps shares on one scale. |
| Share that changes over time | `figure.chart data-mark="area" data-series` | Stacked areas show how the mix shifts. |
| Signup funnel, step by step | `figure.chart data-mark="bar"` in step order with conversion in the labels | Steps keep their order, and the drop between bars is the story. |
| Cohort retention by signup week | `table` with toned cells, one row per cohort | A triangle table is the standard cohort view and stays exact. |
| Retention curve for one cohort | `figure.chart data-mark="line"` with weeks on x | The curve's flattening point is the answer. |
| Before versus after a change, one metric | `dl.stats` with before, after and the change | Three numbers beat a chart for a single comparison. |
| Before versus after across many segments | `table data-sortable` with before, after and delta columns | The reader sorts by delta to find the movers. |
| Distribution of order values | `figure.chart data-mark="bar"` over buckets from `width_bucket` in SQL | The histogram shows the long tail that the mean hides. |
| Distribution compared between two groups | `figure.chart data-mark="line" data-series` over the same buckets | Overlaid outlines compare shapes without stacking. |
| Correlation between two measures across accounts | `figure.chart data-mark="dot"` | The scatter shows the relationship and the outliers. |
| Outliers the reader should investigate | `table data-sortable` filtered to the outliers, plus the scatter | The table gives the reader the ids to act on. |
| Year-over-year comparison | `figure.chart data-mark="line" data-series="year"` with month on x | Aligned months make seasonality visible. |
| Seasonality by weekday and hour | `figure.chart data-mark="heat"` · planned P6 — today a `table` of weekday by hour with toned cells | The grid shows the weekly rhythm. |
| A target and progress towards it | `div.bar` with done and remaining segments | Progress reads as a filled share of the whole. |
| Forecast against actuals | `figure.chart data-mark="line" data-series` with actual and forecast series | The gap between lines is the forecast error. |
| Uncertainty around a forecast | `figure.chart data-bands` · planned P6 — today `figure.chart data-mark="line"` with the low and high bounds as extra `data-y` columns | A band shows the range, where a single line overstates certainty. |
| Pareto: which few causes most of the effect | `figure.chart data-mark="bar"` sorted, with the cumulative share in labels | The reader sees where the 80% line falls. |
| Sparkline beside a number | `figure.chart data-mark="line"` in a small table cell, or `dl.stats` alone | A trend next to the value gives direction without a full chart. |
| Ranking that changed between two dates | `table` with rank then, rank now and the change | A slope chart is harder to label than a table at this size. |
| Composition across categories | `figure.chart data-mark="bar" data-series` | Grouped bars compare parts across categories. |
| Many metrics for one entity, such as an account health page | `dl.stats` grouped under `h3` headings | Grouped stats read like a dashboard without chart noise. |
| A dataset the reader wants to explore | `div.explorer` with `data-facets` and `data-time` | The reader filters the dataset to their own question. |
| Query results the reader will sort and copy | `table data-sortable` bound with `data-source` | Sorting, filtering and Copy CSV come built in. |
| Numbers that depend on a choice | `div.ask` feeding a `$param` in `text/source` | The page re-renders every bound block for each answer. |
| Numbers the reader filters by clicking a bar | `figure.chart` with `data-select` and a `refresh = page` source | Cross-filtering lets one chart drive the rest. |
| Live numbers on a page the reader keeps open | `text/source` with `refresh = serve` | A local server re-runs the query while the page is open. |
| Numbers from the reader's own connector | `text/source` with `from = connector` | Each viewer sees their own data on a published page. |
| A metric with a goal line | `figure.chart data-refs` · planned P6 — today `figure.chart` with the goal as a flat second series | The goal is context, not data, so it should look different. |
| Geography where location matters | A sorted `table` or `figure.chart data-mark="bar"` by region | A map of regions mostly shows land area. Use bars unless adjacency is the point. |
| Flow volumes between stages, such as a Sankey | `figure.diagram` with volumes in the edge labels, plus a `table` | A Sankey is hard to label at phone width, and the table stays exact. |

## Time, sequence and plans

| Scenario | Use | Why |
|---|---|---|
| An incident, minute by minute | `ol.timeline` with toned items | Timestamps make the detection gap visible. |
| A release history | `ol.timeline` with versions as `time` labels | The reader finds when a change shipped. |
| A quarter's plan across teams | `div.roadmap` with one lane per team | Bars placed by date show overlap and gaps. |
| A plan with a today marker | `div.roadmap` with `data-today` | The marker shows what is late at a glance. |
| A plan that hasn't been committed | `div.roadmap` bars with `data-status="planned"` | Dashed bars separate intent from commitment. |
| A gantt chart with dependencies | `div.roadmap` plus a `figure.diagram` of the dependency chain | The roadmap shows dates and the diagram shows what blocks what. |
| Milestones with owners | `ul.checklist` with owners and dates | Milestones become commitments someone ticks off. |
| A three-to-six step procedure | `ol.stepper` | Each step is a card the reader follows in order. |
| A long procedure, such as a runbook | A numbered list with `h3` headings per phase | Numbered steps can be referenced in chat during an incident. |
| A procedure someone will execute and sign off | `div.testplan` | Each step has an action, a pass condition and a tick. |
| How a request flows, end to end | `figure.flow` | A left-to-right chain is the fastest read for a linear path. |
| How a request flows with retries and fallbacks | `figure.diagram` with `text/diagram` and `..>` fallback edges | Dotted fallbacks separate the happy path from recovery. |
| What happens at each stage of a pipeline | `figure.flow` with a `small` per step | The sublabel carries the stage's volume or latency. |
| Phases of a migration | `ol.stepper` with the risky phase toned | The phase order is the plan. |
| Expand and contract migration | `ol.stepper` with expand, migrate, contract and the rollback point marked | The reader sees where rollback stops being possible. |
| A schedule of recurring jobs | `table` with job, cron, owner and last run | Times and owners are attributes, so a table fits. |
| Two timelines compared, such as staging against production | Two `ol.timeline` blocks side by side in a `table` row, or one timeline with toned sources | Interleaving shows which happened first. |
| A process with parallel tracks | `figure.diagram` with one grid row per track | Rows keep the tracks apart. |
| Lead time from commit to production | `figure.chart data-mark="bar"` of stage durations | The longest bar is where to cut time. |
| Event history of one entity, such as an order's states | `ol.timeline` with the state as the bold word | The entity's life reads top to bottom. |
| Deadlines across many projects | `table data-sortable` with due dates | Sorting by date answers "what's next". |
| A sprint or cycle summary | `dl.stats` for done and carried over, then `ul.checklist` | Numbers first, then the items. |

## Data and databases

| Scenario | Use | Why |
|---|---|---|
| A database schema | `div.erd` with `data-pk` and `data-ref` rows | Entities and foreign keys show how the tables join. |
| A schema with cardinality | `div.erd` with `data-card` on each reference | The ends state one-to-many without prose. |
| A schema drawn with crow's-foot ends | `div.erd` crow's-foot `data-card="1..*"` · planned P2 — today `div.erd` with `data-card` labels | The four standard ends say optional and many at a glance. |
| A schema read from a live database | `from = schema` into `div.erd` · planned P2 — today `div.erd` written from `\d` output | Reading the schema avoids drift between the diagram and the database. |
| Subtypes, such as person and company under party | `div.erd` with `data-subtypes` · planned P2 — today `div.erd` with a callout naming the split | The EER circle shows disjoint or overlapping subtypes. |
| A polymorphic association | `div.erd` with the reference described in an `aside.callout` | The database enforces no key, so say so in words. |
| A schema with more than twelve tables | Several `div.erd` blocks, one per domain | One block per area keeps each readable. |
| A schema change | `pre.diff` of the migration, plus `div.erd` of the affected tables | The diff is exact and the ERD shows the join impact. |
| Columns of one table, with types and constraints | `table` with column, type, nullable, default and notes | The column list is the most common schema question. |
| A document collection with nested objects | `table` with indented field names and type badges | Indentation shows nesting without a drawing. |
| Embedded versus referenced documents | `div.erd` with references only for real links | Embedding is containment, so it shouldn't draw an edge. |
| An event schema | `table` with field, type, required and doc | A field table is the standard schema view. |
| Schema evolution across versions | `table` with one column per version and added or removed badges | The reader sees which version dropped a field. |
| Compatibility check results | `table.findings` with one row per breaking change | Each break gets a severity and a fix. |
| Table sizes and growth | `table data-sortable` with rows, bytes and growth | Sorting by growth finds the next problem table. |
| Index usage | `table data-sortable` with scans, size and last used | Unused large indexes stand out after sorting. |
| A slow query plan | `pre` with the plan, plus `ol.chain` of the costly nodes | The plan is evidence, and the chain explains it. |
| Data lineage across models | `figure.lineage` · planned P5 — today `figure.diagram` with layered grid rows | Upstream on the left and downstream on the right show the blast radius. |
| Column-level lineage for one model | `figure.lineage` · planned P5 — today a `table` with source column, transform and target column | The table stays exact when lines would tangle. |
| A medallion pipeline | `text/diagram` with `zone` lines · planned P4 — today `figure.diagram` with bronze, silver and gold rows | Zones show which layer each table belongs to. |
| A streaming topology | `figure.diagram` with topics as `[queue]` nodes | Pills for topics and boxes for processors separate data from compute. |
| Data quality test results | `table.findings`, or `dl.stats` of passed and failed | Failing checks get a row each, with the model they test. |
| Data freshness by table | `table data-sortable` with last load and SLA | Sorting by staleness finds the broken load. |
| A data contract | `dl.stats` for owner, version and SLA, then a field `table` | The header answers who to ask, and the table answers what's promised. |
| Row counts reconciled between two systems | `table` with source, target and difference | Differences are the finding, so give them a column. |
| Null rates by column | `figure.chart data-mark="bar"` sorted by null share | The worst columns rise to the top. |
| A data dictionary | `table data-sortable` with term, definition and source column | Readers search terms, so the table must filter. |
| Sample rows from a table | `div.explorer` with the rows embedded | The reader scans real values without a database client. |
| A CSV or JSON dump to triage | `div.explorer` | Facets find the pattern in the dump. |
| Partitioning or sharding layout | `table` with shard, key range and size | Ranges are attributes, so a table is exact. |
| Replication setup | `figure.diagram` with `-->` async edges and lag in labels | Dashed edges say replication is asynchronous. |
| Backup and restore plan | `ol.stepper` for restore, `table` for schedules and retention | The restore order is what matters during an incident. |

## Systems architecture and infrastructure

| Scenario | Use | Why |
|---|---|---|
| How the system fits together | `figure.diagram` with `text/diagram`, services as boxes and stores as `[store]` | Shapes separate compute, storage and queues. |
| A context view of the system and its users | `figure.diagram` with external systems as `[external]` | Dashed boxes show what you don't control. |
| One service's internals | `figure.diagram` limited to that service's components | A detail view keeps the map readable. |
| A large architecture | One map `figure.diagram` plus one detail diagram per area | Twelve nodes per figure keeps each one legible. |
| What changed in the architecture | `figure.diagram` with changed nodes marked `[hot]` | Accent colour shows the change against neutral context. |
| A broken component | `figure.diagram` with the node marked `[problem]` | The crit tone draws the eye to the failure. |
| A VPC with subnets across availability zones | `text/diagram` with `zone` lines · planned P4 — today `figure.diagram` with one column per zone and a callout listing CIDRs | Nested zones show where each node runs. |
| A trust boundary | `text/diagram` `zone` with `[boundary]` · planned P4 — today `figure.diagram` with crossing edges marked `[problem]` | Every crossing edge is a place to check authentication. |
| Kubernetes resources in a namespace | `text/diagram` with `zone` lines · planned P4 — today `figure.diagram` with ingress, service and deployment in one column | The chain from ingress to pod is the common question. |
| Network traffic path with ports | `figure.diagram` with protocol and port as edge labels | "HTTPS 443" on the arrow answers the firewall question. |
| An IP plan | `table` with VLAN, subnet, gateway and purpose | Address plans are lookup data, not a picture. |
| Firewall or security group rules | `table data-sortable` with source, destination, port and reason | Rules are rows the reviewer audits one by one. |
| DNS and certificate inventory | `table data-sortable` with name, target, expiry and owner | Sorting by expiry finds what breaks next. |
| Regions and failover | `figure.diagram` with one column per region and the failover edge as `..>` | The dotted edge shows the path that only runs during an outage. |
| A multi-tenant isolation model | `figure.diagram` with one row per tenant tier | The rows show where tenants share and where they don't. |
| Infrastructure as code change | `pre.diff` of the plan, with `div.annotated` notes | The plan diff is exact and reviewable. |
| Resource inventory with costs | `table data-sortable` with resource, owner and monthly cost | Sorting by cost finds the spend. |
| Capacity of each component | `table` with current load, limit and headroom | Headroom is the number that matters. |
| Queues and their consumers | `figure.diagram` with `[queue]` nodes and consumer counts in sublabels | The pill shape marks asynchronous hand-offs. |
| Caching layers | `figure.flow` with hit rates in the step labels | The chain shows where requests stop. |
| Build and deploy pipeline | `figure.flow` with stage durations | A straight chain is how CI runs. |
| Environments and promotion | `figure.flow` of dev, staging and production with gate labels | The gates are the edge labels. |
| Service ownership map | `table` with service, team, on-call and runbook | Ownership is lookup data. |
| Third-party dependencies | `figure.diagram` with vendors as `[external]` | Dashed boxes show what you can't fix yourself. |
| An option between two architectures | `div.variants` with a diagram per variant | Side-by-side cards compare whole designs. |
| Choosing a database or queue | `table.matrix` with weighted criteria | Weights make the trade-off explicit. |

## Code and codebases

| Scenario | Use | Why |
|---|---|---|
| Code that exists in the repo | `pre data-src` with `data-lines` | The build copies the code, so it can't drift. |
| A code change under review | `div.annotated` with a `pre.diff` and `ol.notes` | Notes sit beside the lines they discuss. |
| Review findings | `table.findings` with one toned row per finding | Severity and file in one row make triage fast. |
| Risk by file in a large change | `ol.risk` with `--w` per file | Bar width ranks where to review first. |
| Where a change lands in the codebase | `figure.atlas data-changed` · planned P5 — today `table` of changed files grouped by module | Highlighted groups show the blast radius on the map. |
| The shape of an unfamiliar repo | `figure.atlas` · planned P5 — today `ul.mindmap` of top-level modules | A map of modules orients a new reader. |
| What a function calls | `figure.calls` · planned P5 — today `figure.diagram` with the callees in one row | The call graph shows what a change could break. |
| Who calls a function | `figure.calls` · planned P5 — today `table` of callers with file and line | Callers are the blast radius of a signature change. |
| Module dependency layers | `text/graph` · planned P1 — today `figure.diagram` with one grid row per layer | Layers show which direction imports go. |
| Circular imports | `text/graph` · planned P1 — today `figure.diagram` with the cycle edges marked `[problem]` | A cycle in the crit tone is the finding. |
| A class hierarchy | `ul.mindmap`, or a nested list | Inheritance is a tree. |
| An interface and its implementations | `table` with implementation, file and notes | The list answers "who implements this". |
| A refactor plan | `ol.stepper` with each safe step | Each step leaves the code working. |
| Code before and after a refactor | `pre.diff` | The diff is the change. |
| Dead code to delete | `ol.editor-list` with keep and delete labels | The reader triages each candidate. |
| A directory layout | `pre` with a tree listing, or `ul.mindmap` | The tree listing is what the reader will type paths from. |
| A config file explained | `pre data-src` plus a `table` of keys and meanings | The table explains each key without editing the file. |
| An algorithm's steps | `ol.stepper`, or a numbered list with code | Steps in order teach the algorithm. |
| An algorithm's complexity across inputs | `figure.chart data-mark="line"` of time against input size | The curve's shape shows the complexity class. |
| Feature flags and their state | `table data-sortable` with flag, default, owner and expiry | Sorting by expiry finds stale flags. |
| Error codes and their meanings | `table` with code, meaning and action | Lookup tables are what support teams search. |
| Lint or type errors by area | `figure.chart data-mark="bar"` sorted by count | The worst module is the top bar. |
| Test coverage by module | `figure.chart data-mark="bar"` sorted by uncovered lines | Uncovered lines say where risk sits, more than percent. |
| Code ownership | `table` with path, team and reviewers | Ownership is lookup data. |
| Tech debt inventory | `ol.editor-list` with labels for fix now, later and never | The reader triages, so the list is editable. |

## APIs, protocols and integrations

| Scenario | Use | Why |
|---|---|---|
| A request and response exchange | `text/sequence` · planned P3 — today `figure.diagram` with numbered edge labels | Lifelines put each message in time order. |
| An OAuth or login flow | `text/sequence` · planned P3 — today `ol.stepper` with actor names in bold | The order of redirects is the whole point. |
| A webhook delivery with retries | `ol.timeline` of attempts with the dead-letter step toned crit | Retry spacing is visible on the timeline. |
| Idempotency handling | `figure.diagram` with a "seen key?" branch | The branch shows why a retry doesn't double-charge. |
| An API's resources and verbs | `table` with resources as rows and verbs as columns | A resource-by-verb grid shows the whole surface at once. |
| One endpoint's contract | `table` of parameters, then `pre` with an example request and response | The example answers most questions faster than the schema. |
| Breaking changes between API versions | `table.findings` with endpoint, change and migration | Each break gets a fix for callers. |
| Rate limits per endpoint | `table` with endpoint, limit, window and burst | Limits are attributes, so a table is exact. |
| Error responses | `table` with status, code, meaning and retry advice | Callers search by status. |
| A protocol state machine, such as a TCP or payment state | `text/graph` · planned P1 — today `figure.diagram` with events on edges | States and events define the protocol. |
| A choreography between services | `figure.diagram` with events as edge labels | Each service reacts to events, so edges carry the event names. |
| Orchestration versus choreography | `div.variants` with one diagram each | The same services drawn twice show the difference. |
| A message bus with publishers and subscribers | `figure.diagram` with the bus as a `[queue]` node in the middle | Fan-out from one pill shows who listens. |
| An integration's field mapping | `table` with source field, target field and transform | Mappings are rows a reviewer checks. |
| An SDK's call order | `ol.stepper` with code in each step | The reader follows the steps to get started. |
| Pagination or cursor behaviour | `ol.stepper` of requests with the cursor values | Concrete cursors explain the contract. |
| A GraphQL schema's types | `div.erd` with one entity per type | Types and their links read like a schema. |
| Message ordering guarantees | `text/sequence` · planned P3 — today `ol.timeline` of messages per partition | Time order shows where reordering can happen. |
| Telecom or SIP call flows | `text/sequence` · planned P3 — today a numbered `table` of messages with from, to and method | Call flows are sequence diagrams with protocol messages. |
| Comparing API providers | `table.matrix` | Weighted criteria make vendor choice defensible. |

## Runtime, performance and cost

| Scenario | Use | Why |
|---|---|---|
| Where CPU time goes | `figure.flame` · planned P8 — today `figure.chart data-mark="bar"` of the top ten frames | Frame width shows cost, and nesting shows the call path. |
| Where memory goes | `figure.flame` · planned P8 — today `table data-sortable` of allocation sites | Allocation stacks read like CPU stacks. |
| One request's spans across services | `figure.waterfall` · planned P8 — today `ol.timeline` with span durations | Bars on a shared axis show what ran in parallel. |
| The critical path of a trace | `figure.waterfall` · planned P8 — today `ol.chain` of the critical spans | The critical path says what to optimise. |
| Latency percentiles over time | `figure.chart data-mark="line"` with p50, p95 and p99 in `data-y` | Three lines show both typical and tail latency. |
| Latency percentiles as a band | `figure.chart data-bands` · planned P6 — today three series in one `figure.chart` | A filled fan shows spread without three loose lines. |
| Latency distribution over time | `figure.chart data-mark="heat"` · planned P6 — today `figure.chart data-mark="line"` with percentiles | A heatmap shows bimodal latency that percentiles hide. |
| A benchmark, before and after | `table` with p50, p95, p99 and change | Exact numbers are the evidence a benchmark needs. |
| A benchmark distribution compared | `figure.chart data-mark="line" data-series` of an ECDF from the query | Cumulative curves compare whole distributions honestly. |
| Throughput against latency | `figure.chart data-mark="dot"` with load on x | The knee in the curve is the capacity limit. |
| Load test results | `dl.stats` for peak throughput and error rate, then the latency chart | Headline numbers first, then the curve. |
| Utilisation against the limit | `figure.chart data-refs` · planned P6 — today `figure.chart data-mark="line"` with the limit as a series | Headroom is the distance to the line. |
| Saturation, such as queue length | A second `figure.chart` stacked under utilisation | Two panels with one time axis avoid a dual axis. |
| Queue depth against consumer lag | Two stacked `figure.chart` blocks with the same x | The units differ, so they get separate axes. |
| Cache hit rate over time | `figure.chart data-mark="line"` | The drop is the incident. |
| Cold start against warm start | `dl.stats` with both medians and counts | Two numbers need no chart. |
| Bundle size by module | `figure.chart data-mark="bar"` sorted | The largest module is the first to cut. |
| Page load timing | `figure.waterfall` · planned P8 — today `figure.chart data-mark="bar"` of phase durations | Phases on a timeline show what blocks rendering. |
| Cloud cost by service | `figure.chart data-mark="bar"` sorted by cost | The top bar is where savings live. |
| Cost change from last month to this | `table` with service, last month, this month and delta | The delta column explains the bill. |
| Cost over time by service | `figure.chart data-mark="area" data-series` | Stacked areas show which service drives growth. |
| Unit cost, such as cost per request | `dl.stats` with the unit cost and its trend | Unit cost tells the scaling story. |
| A capacity forecast | `figure.chart data-mark="line"` with actual and projected series | The crossing date is the deadline. |
| A tuning parameter's effect | `form.playground` | The reader feels the trade-off by moving the slider. |

## Reliability, incidents and operations

| Scenario | Use | Why |
|---|---|---|
| The incident summary | `dl.stats` for duration, impact and detection time, then `ol.timeline` | Numbers first, then the story. |
| Incident timeline | `ol.timeline` with detection, mitigation and recovery toned | The gaps between those points are the lessons. |
| The metric during the incident | `figure.chart data-events` · planned P6 — today `figure.chart data-mark="line"` plus an `ol.timeline` | Markers on the line tie events to their effect. |
| Root cause chain | `ol.chain` with the defect toned crit | The chain shows how a trigger became impact. |
| Contributing factors by category | `figure.fishbone` · planned P7 — today a `table` with category and factor | Categories make sure people, process and tools all get looked at. |
| Five whys | `ol.chain` | Each why is one step deeper. |
| Action items | `ul.checklist` with owners and dates | Postmortems fail when actions have no owner. |
| Impact by customer segment | `table data-sortable` with segment, users and failed requests | The reader finds who to contact. |
| SLO status across services | `table` with SLO, target, current and budget left, toned | Toned rows show who is burning budget. |
| Error budget burn-down | `figure.chart data-refs` · planned P6 — today `figure.chart data-mark="area"` of budget remaining | Budget falling below the ideal line is the alert. |
| Burn-rate alert thresholds | `table` with window, burn rate and severity | The thresholds are configuration, so a table is exact. |
| On-call load by person and week | `figure.chart data-mark="heat"` · planned P6 — today a `table` with toned cells | Hot cells show who is overloaded. |
| Pages by service over time | `figure.chart data-mark="bar" data-series` | Stacked bars show which service pages most. |
| Mean time to recover over quarters | `figure.chart data-mark="line"` | The trend is the question. |
| Alert inventory | `table data-sortable` with alert, fires per week and action rate | Noisy alerts sort to the top. |
| A runbook | Numbered steps with `pre` commands, and `aside.callout` for warnings | Numbered steps can be referenced on a call. |
| A decision tree for triage | `figure.diagram` with question nodes and labelled branches | Branches make the next check obvious. |
| Dependency health | `table` with dependency, status and last incident, toned | Toned rows show what is degraded. |
| Failure modes and effects | `table data-sortable` with mode, effect, likelihood and mitigation | Sorting by likelihood ranks the work. |
| Chaos experiment results | `table.findings` with hypothesis, result and fix | Each experiment is a finding. |
| Deploys overlaid on errors | `figure.chart data-events` · planned P6 — today `figure.chart` plus an `ol.timeline` of deploys | Markers show whether a deploy caused the spike. |
| Status across many checks | `dl.stats` with toned items | Toned tiles show red and green at a glance. |
| A degraded-mode behaviour | `figure.diagram` with the fallback path as `..>` | The dotted path is what runs when a dependency fails. |
| Blast radius of a failure | `figure.diagram` with affected nodes marked `[problem]` | The crit tone spreads from the failed node. |
| Retry and backoff timing | `ol.timeline` of attempts with delays | The spacing shows backoff growth. |

## Security and compliance

| Scenario | Use | Why |
|---|---|---|
| A threat model | `figure.diagram` with trust boundaries, then `table.findings` of threats | The diagram locates each threat on a flow. |
| Trust boundaries in a data flow | `text/diagram` `zone` with `[boundary]` · planned P4 — today `figure.diagram` with crossing edges marked `[problem]` | Crossings are where authentication and validation must happen. |
| STRIDE threats by component | `table` with component and one column per STRIDE letter | The grid shows which threat classes have no mitigation. |
| Vulnerabilities by severity | `dl.stats` by severity, then `table.findings` | Counts first, then the list to fix. |
| Dependency vulnerabilities | `table data-sortable` with package, severity, fixed version | Sorting by severity ranks the upgrades. |
| An authentication flow | `text/sequence` · planned P3 — today `ol.stepper` with actors in bold | The order of token exchanges is the security argument. |
| Permissions by role | `table` with roles as columns and actions as rows | A grid shows over-granted roles. |
| Who can access what data | `table` with data class, roles and justification | Auditors read rows. |
| Secrets and their rotation | `table data-sortable` with secret, owner and last rotated | Sorting by age finds stale secrets. |
| A compliance control checklist | `div.testplan`, or `ul.checklist` with evidence links | Each control needs evidence and a tick. |
| Audit log for a sensitive change | `ol.timeline` | Who did what and when is the audit question. |
| Attack path through the system | `ol.chain` with each hop | The chain shows the steps an attacker takes. |
| Risk register | `table data-sortable` with likelihood, impact and owner | Sorting by score ranks the risks. |
| Risk by likelihood and impact | `div.quadrant` · planned P7 — today a `table` with likelihood and impact columns | The quadrant groups risks into accept, mitigate or avoid. |
| Pen test findings | `table.findings` | Each finding has a severity and an owner. |

## Delivery, releases and migrations

| Scenario | Use | Why |
|---|---|---|
| A release plan | `div.roadmap` for dates, `ul.checklist` for gates | Dates and gates are different questions. |
| A canary rollout | `ol.stepper` with traffic percentages and the gate per step | The steps are the plan, and gates stop it. |
| Blue-green switch | `figure.diagram` with the router's edge marked `[hot]` | The accent edge shows where traffic goes now. |
| Feature flag rollout by cohort | `table` with cohort, percentage and date | The rollout schedule is lookup data. |
| Release notes | `h3` per area with bullets | Readers scan by area. |
| A data migration | `ol.stepper` with the point of no return toned crit | Everyone sees where rollback stops. |
| A database migration with backfill progress | `div.bar` of done and remaining | Progress is a share of the whole. |
| Migration status across services | `table` with service and state, toned | The table shows who is still on the old path. |
| Go or no-go criteria | `div.testplan`, or `ul.checklist` | Each criterion gets a tick and an owner. |
| Rollback plan | `ol.stepper` | The order matters under pressure. |
| Deprecation timeline | `div.roadmap` with announce, warn and remove bars | Callers see how long they have. |
| Callers still on a deprecated API | `table data-sortable` with caller, volume and owner | The top caller is the next conversation. |
| Version support matrix | `table` with versions as columns and features as rows | The grid answers "does version X support Y". |
| Branching and merge flow | `figure.diagram` with one row per branch | Rows separate the branches. |
| Stacked PRs | `ol.stepper` with each PR and its link | The order is the merge order. |
| A cutover weekend | `ol.timeline` with planned times | The timeline is the run sheet. |
| Environment parity | `table` with setting and one column per environment | Differences stand out across a row. |
| Dependency upgrade impact | `table.findings` with each break and fix | Each break is a finding. |
| What shipped this cycle | Three lists under shipped, in flight and blocked | Status groups answer the manager's question. |
| DORA metrics | `dl.stats` with the four metrics and trends | Four numbers summarise delivery health. |

## Testing and quality

| Scenario | Use | Why |
|---|---|---|
| A manual test plan | `div.testplan` | Each step has an action, a pass condition and a tick. |
| A QA sign-off | `div.testplan` with flows per area | The export reports what passed. |
| Test results summary | `dl.stats` for passed, failed and skipped | Three numbers say whether to ship. |
| Failing tests | `table.findings` with test, error and owner | Each failure gets an owner. |
| Flaky tests over time | `table data-sortable` with test and flake rate | The flakiest test is the top row. |
| Test pyramid balance | `div.bar` of unit, integration and end-to-end counts | The proportions show an inverted pyramid. |
| Coverage gaps by risk | `ol.ranked` of risky untested paths | Priority order says what to test first. |
| Bug counts by area over time | `figure.chart data-mark="bar" data-series` | The stacked bars show where bugs concentrate. |
| A test matrix across browsers or platforms | `table` with platforms as columns and toned cells | The grid shows the failing combination. |
| Acceptance criteria for a story | `ul.checklist` | Each criterion is ticked during review. |
| A bug reproduction | `ol.stepper` with expected and actual | Numbered steps can be followed exactly. |
| A visual regression | `figure.mock` before and after, or screenshots in a `table` | Side by side shows the change. |

## Product and UX

| Scenario | Use | Why |
|---|---|---|
| A screen design | `figure.mock data-frame="browser"` with `ol.pins` | Real HTML with pins explains each element. |
| A mobile screen | `figure.mock data-frame="phone"` | The phone frame sets the real width. |
| A CLI's output | `figure.mock data-frame="terminal"` | Terminal colours and line breaks match what users see. |
| A user flow across screens | `figure.flow` with screen names, plus a `figure.mock` per key screen | The flow shows order and the mocks show content. |
| A user journey with emotions and pain points | `table` with stage, action, feeling and pain | Rows per stage keep the journey scannable. |
| Funnel drop-off | `figure.chart data-mark="bar"` in step order | The biggest drop is the design problem. |
| Feature adoption over time | `figure.chart data-mark="line"` | The curve shows whether adoption stalled. |
| Feature usage by segment | `figure.chart data-mark="bar" data-series` | Segments compare side by side. |
| User research findings | `table` with finding, evidence and frequency | Frequency ranks the findings. |
| Quotes from interviews | `blockquote` per quote, grouped under the finding | Quotes are the evidence, so they sit under the claim. |
| A persona | `dl.stats` for facts, then bullets for goals and pains | A short card beats a decorated poster. |
| A story map with releases | `div.storymap` · planned P7 — today a `table` with activities as columns and releases as rows | The backbone and release slices show the walking skeleton. |
| An opportunity solution tree | `ul.mindmap data-levels` · planned P7 — today `ul.mindmap` | Outcome, opportunities and solutions are levels of one tree. |
| An impact map | `ul.mindmap data-levels` · planned P7 — today `ul.mindmap` with why, who, how and what | Each level answers one question. |
| Feature prioritisation by value and effort | `div.quadrant` · planned P7 — today `table.matrix` | Quick wins land in one corner. |
| RICE or weighted scoring | `table.matrix` with weights | Readers adjust weights and see the winner change. |
| A feature comparison with competitors | `table` with features as rows and products as columns | Checkmarks across a row show gaps. |
| Pricing tiers | `table` with tiers as columns | Buyers compare across a row. |
| Design alternatives | `div.variants` | Readers pick, shortlist and compare. |
| Copy or naming options | `ol.editor-list` with labels | The reader triages the candidates. |
| An animation or interaction parameter | `form.playground` | Motion is felt, not described. |
| Accessibility audit results | `table.findings` with WCAG criterion and severity | Each issue gets a criterion and a fix. |
| Information architecture | `ul.mindmap` | A site map is a tree. |
| A product launch plan | `div.roadmap` plus `ul.checklist` | Dates and tasks are separate views. |
| A product spec's open questions | `div.ask` per question | Each question becomes a decision with a default. |

## Strategy, decisions and prioritisation

| Scenario | Use | Why |
|---|---|---|
| A recommendation with alternatives | `aside.callout` with the verdict, then a comparison `table` | The answer comes first and the evidence follows. |
| Options with weighted criteria | `table.matrix` | Weights make the reasoning auditable. |
| Three or four full alternatives | `div.variants` | Each option gets pros and cons on its own card. |
| A decision the reader must make | `div.ask` with `data-default` and `data-if` consequences | The reader sees what each choice changes. |
| A reversible versus irreversible decision | `div.ask` with a `data-tone` on the irreversible option | The tone warns before the click. |
| Urgent versus important tasks | `div.quadrant` · planned P7 — today a `table` with do, schedule, delegate and drop groups | Eisenhower quadrants turn into actions. |
| Impact versus effort | `div.quadrant` · planned P7 — today `table.matrix` with impact and effort | Quick wins and money pits separate. |
| A problem's domain, such as clear, complicated, complex or chaotic | `figure.cynefin` · planned P7 — today a `table` with domain, items and response | The domain decides the approach, so name it first. |
| Moves between Cynefin domains | `figure.cynefin` · planned P7 — today an `ol.chain` of "moves to X because Y" steps | Arrows between domains show the drift. |
| A strategy's evolution, such as a Wardley map | A `table` with component, evolution stage, visibility and dependencies | Free-placement maps don't survive phone width. |
| Goals, initiatives and metrics | `ul.mindmap data-levels` · planned P7 — today `ul.mindmap` | The tree links each initiative to a goal. |
| OKR status | `table` with objective, key result, target, current and tone | Toned rows show which results are off track. |
| Pros and cons of one option | Two `ul` lists, or `div.variants` with one variant | Two short lists are enough. |
| A SWOT analysis | `table` with two rows and two columns | Four boxes in a grid read in any order. |
| Second-order effects | `ul.mindmap` with effects by order | Each level is the next consequence. |
| Inversion: how this could fail | `table` with failure mode and prevention | Each way to fail gets a guard. |
| A pre-mortem | `table data-sortable` with risk, likelihood and mitigation | Sorting by likelihood ranks the mitigations. |
| Scenario planning | `div.variants` with one scenario each | Scenarios are whole alternatives. |
| Build versus buy | `table.matrix` | Weighted criteria keep the debate concrete. |
| A budget allocation | `div.bar` of the split, then a `table` | The bar shows the proportions, and the table gives exact amounts. |
| Headcount plan | `table` with team, now and planned | Plans are numbers per team. |
| Market sizing | `ol.chain` of the estimate's factors | Each factor is a multiplication step. |
| Competitive positioning on two axes | `div.quadrant` · planned P7 — today `figure.chart data-mark="dot"` with labelled points | Two axes place competitors. |
| A decision log | `table` with date, decision, owner and link | Readers search past decisions by date. |
| An argument structured top-down | Minto pyramid as `h2` answer, then grouped `h3` points | The structure is the argument. |

## Problem solving and root cause

| Scenario | Use | Why |
|---|---|---|
| Cause and effect with categories | `figure.fishbone` · planned P7 — today a `table` with 6M categories as rows | Categories make sure no class of cause is skipped. |
| A single causal chain | `ol.chain` | One trigger to one impact reads top to bottom. |
| Five whys | `ol.chain` with "why" in each step | Each step goes one level deeper. |
| An issue tree | `ul.mindmap` | The tree breaks a problem into disjoint parts. |
| A hypothesis tree with evidence | `ul.mindmap` with tones for confirmed and ruled out | Tones show which branches are closed. |
| Ruling out suspects in a debug session | `table` with suspect, evidence and verdict | Each suspect gets a verdict. |
| An iceberg: events, patterns, structures and mental models | `figure.iceberg` · planned P7 — today four stacked `aside.callout` blocks | Layers below the waterline explain the visible events. |
| A feedback loop | `figure.diagram` with the loop's edges and a sign on each | The loop shows reinforcing or balancing behaviour. |
| Abstraction laddering | A numbered list from concrete to abstract | Order is the ladder. |
| A conflict between two needs | `table` with need, want and assumption per side | The table exposes the shared goal. |
| A morphological or Zwicky box | `table` with dimensions as columns | Each row is one combination. |
| A bisect result | `ol.timeline` of commits with good and bad toned | The first bad commit is the answer. |
| Log patterns behind an error | `div.explorer` with the log lines | Facets find the common field. |
| A regression across versions | `table` with version and result, toned | The first red row is where it broke. |
| A comparison of two runs | `table` with metric, run A, run B and difference | The difference column is the finding. |

## Machine learning, AI and experiments

| Scenario | Use | Why |
|---|---|---|
| A/B test result | `dl.stats` with lift, confidence interval and sample size | Three numbers decide the test. |
| A/B test over time | `figure.chart data-mark="line" data-series="variant"` | The lines show whether the effect is stable. |
| Many experiments summarised | `table data-sortable` with lift and significance, toned | Sorting by lift finds the winners. |
| Model evaluation metrics | `table` with metric, baseline, candidate and change | The change column is the decision. |
| Eval scores across models | `figure.chart data-mark="bar" data-series` | Grouped bars compare models per task. |
| Eval scores across many tasks | `table data-sortable` with toned cells | Sorting shows where a model regresses. |
| A confusion matrix | `table` with actual as rows and predicted as columns, toned | The diagonal is correct, and toned off-diagonals are the errors. |
| Precision against recall | `figure.chart data-mark="line"` | The curve shows the trade-off at each threshold. |
| A threshold choice | `form.playground`, or `div.ask` bound to a `$param` | The reader sees the trade-off move. |
| Training loss over steps | `figure.chart data-mark="line"` with train and validation series | The gap shows overfitting. |
| Feature importance | `figure.chart data-mark="bar"` sorted | The top features explain the model. |
| Data drift between periods | `table` with feature, old and new distribution summary | The biggest shift is the suspect. |
| Prompt variants compared | `div.variants` with outputs | Readers compare whole outputs side by side. |
| LLM outputs to grade | `ol.editor-list` with pass and fail labels | Graders label each output. |
| Failure cases to review | `div.explorer` with the cases | Facets find the failure pattern. |
| An agent's tool calls | `ol.timeline` of calls and results | The order explains the agent's reasoning. |
| A RAG pipeline | `figure.flow` of retrieve, rank and generate | The chain shows where quality is lost. |
| Token usage and cost by model | `table data-sortable` | Sorting by cost finds the spend. |
| Latency by model and prompt size | `figure.chart data-mark="dot"` | The scatter shows how latency scales. |
| An experiment design | `table` with variant, change, metric and sample | The design is a list of attributes. |

## Teams, ownership and process

| Scenario | Use | Why |
|---|---|---|
| Who owns what | `table` with area, owner and backup | Lookup data belongs in a table. |
| Responsibilities by role (RACI) | `table` with tasks as rows and roles as columns | The grid shows gaps and overlaps. |
| An org structure | `ul.mindmap`, or a nested list | Reporting lines are a tree. |
| Team topology and interactions | `figure.diagram` with teams as nodes and interaction modes as edge labels | Edges name collaboration, service or facilitation. |
| A meeting's decisions and actions | `div.ask` for open questions, `ul.checklist` for actions | Decisions and actions are different outputs. |
| A process with hand-offs | `figure.diagram` with one row per team | Rows show where work crosses teams. |
| Onboarding steps | `ul.checklist` | New people tick the steps off. |
| Hiring pipeline | `figure.chart data-mark="bar"` in stage order | The drop between stages is the bottleneck. |
| Team capacity across sprints | `table` with person and sprint columns | The grid shows who is over-allocated. |
| Skill matrix | `table` with people as rows and skills as columns, toned | Gaps show where to hire or train. |
| A retrospective | Three lists for went well, didn't, and try next, then `ul.checklist` | The checklist turns the retro into action. |
| Survey results | `figure.chart data-mark="bar"` per question, sorted | Sorted bars rank agreement. |
| Communication plan | `table` with audience, message, channel and date | The plan is a set of rows. |
| Escalation path | `ol.stepper` with who to call at each step | The order is the policy. |
| Working agreements | A numbered list | People refer to agreements by number. |

## Writing, review and communication

| Scenario | Use | Why |
|---|---|---|
| The verdict of a document | `h1` stating the answer, and an `aside.callout` if there's a caveat | Readers who stop after the first screen still get it. |
| A key warning | `aside.callout data-tone="crit"` | The tone marks it as a stop. |
| A claim with uncertain evidence | `span.claim` with `data-evidence` | Readers see which claims to double-check. |
| Supporting detail most readers skip | `<details>` | Disclosure keeps the first screen short. |
| A glossary | `table` with term and definition | Readers search terms. |
| An FAQ | `h3` per question with a short answer | Questions as headings make the TOC an index. |
| Sources and citations | A list with file and line, commit or link | Every claim traces back. |
| A talk | `body.deck` with `section.slide` and `aside.notes` | Slides and notes ship as one page. |
| A one-slide summary | `body.deck` with one `section.slide` | One slide forces one message. |
| A status update for leadership | Shipped, in flight and blocked lists, then asks | The asks are separate so they get answered. |
| Feedback on a draft | The review kit's comments, with no extra markup | Every built page is already reviewable. |
| A comparison of two documents | `pre.diff` | The diff shows the exact change. |

## Common mistakes

| Scenario | Use instead | Why |
|---|---|---|
| A pie chart of shares | `div.bar` with up to five segments | People compare lengths more accurately than angles. |
| A 3D chart | A flat `figure.chart` | Depth distorts the values. |
| A dual-axis chart | Two stacked `figure.chart` blocks | Two axes let the scale invent a correlation. |
| A line chart of categories with no order | `figure.chart data-mark="bar"` | A line implies continuity that categories don't have. |
| A diagram with twenty nodes | A map `figure.diagram` plus detail diagrams | Nobody follows twenty boxes. |
| A table of three numbers | `dl.stats` | A table adds borders around almost nothing. |
| A chart of numbers that need to be exact | A `table` | Charts show shape, and tables show values. |
| A word cloud | `figure.chart data-mark="bar"` of term counts | Word size is hard to compare, and long words look bigger. |
| A radar chart | `table.matrix`, or grouped bars | Area depends on axis order and exaggerates differences. |
| A rainbow colour scale | A single-hue `figure.chart` or toned `table` cells | Rainbow scales create false boundaries. |
| A gauge or speedometer | `dl.stats` with a tone | A gauge spends space to show one number. |
| A screenshot of a chart | `figure.chart` with a `text/source` | The page can re-run the query and the reader can read the values. |
| A screenshot of code | `pre data-src` | Code text is searchable and copyable. |
| A flowchart for a straight sequence | `ol.stepper` or `figure.flow` | A straight line needs no boxes and arrows. |
| An architecture diagram without a caption | `figure.diagram` with a `figcaption` stating the takeaway | The caption is the picture's accessible name and its point. |
| Colour as the only signal | Tones paired with labels, dashes or shapes | Readers with colour blindness, or printing in greyscale, lose the meaning. |
