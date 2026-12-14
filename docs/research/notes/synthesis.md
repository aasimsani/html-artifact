# Research synthesis: technical presentation components

## Round 0 (me, direct)
- ERD notations: crow's foot (IE, most common in industry, 0/1/N only), Chen (diamonds, (min,max)), IDEF1X (identifying solid vs dashed), UML multiplicities. EER: specialization circle d/o, double line = total, ∪ circle = category.
- PlantUML @startchen (>=1.2024.5) does Chen/EER. Mermaid erDiagram = crow's foot only.
- Tools: DBML/dbdiagram (schema as code), drawDB (40k★, AGPL), ChartDB (23k★, AGPL), Azimutt (1000 tables, MIT), tbls (CI, Mermaid out), SchemaSpy (Graphviz).
- Network: Mermaid architecture-beta (groups/services/junctions, beta), nwdiag (bus bars + addresses), AWS nesting cloud→region→VPC→AZ→subnet (third-party sources), k8s icons (38 heptagons, namespace frames, ingress→svc→pod top-down), inframap/terraform graph/Cloudcraft.
- Calls: UML sequence fragments, flame graph (Gregg 2011; x not time; icicle), trace waterfall + critical path (Jaeger), static call graphs over-approximate (pyan, code2flow, madge, dependency-cruiser).
- C4 (Brown): context/container/component/code; Ilograph perspectives + contexts + walkthroughs.
- Layout engines: dagre ~81 KB gz no orthogonal routing; elkjs ~509 KB gz EPL-2.0 orthogonal+compound; Graphviz wasm 0.48–0.64 MB gz; d2-js port ~210 KB gz.
- Lineage: dbt docs = intended DAG; OpenLineage/Marquez = runtime + column facets.
- Atlas: viewer.html 66 KB, DATA injected (nodes, edges s/t/w/l), elkjs 0.9.3 from CDN, index.json = file→group, MIT (Robi Moller). CodeGraph CLI installed; a private monorepo indexed.

## Round 2 · behaviour (sonnet)
- State machines: `event [guard] / action` on arrows; initial dot, double-border final; Mermaid stateDiagram-v2 has no history. Proposal: `fsm` text syntax, layered by longest path, back-edges as arcs below, self-loop on top; transition table fallback (From/Event/Guard/Action/To).
- Event Storming colours vary by source → always a legend. Static forms that work: timeline strip of events; typed-box process chain. Choreography vs orchestration best as same services drawn twice side by side.
- API surface: all renderers are endpoint lists; no standard resource overview → proposed resource × verb matrix + ≤10-node relation graph. GraphQL Voyager interactive only.
- Retry/webhook: timeline strip on log time axis + DLQ end cap; idempotency "seen key?" diamond; Stripe idempotency post canonical.
- Release: blue/green router flip; canary stepped % with gate diamonds; expand/contract phase strip (Fowler ParallelChange) with rollback marker, contract = one-way.
- NEW themes: transition-table fallback; phase strips; legends always.

## Round 1 · atlas embedding (opus)
- DATA: nodes {id,parent,name,summary,kind,depth,files,lines,quiet?,paths?,path?,columns?}, edges {s,t,w,l}. f:<path>, t:<table> ids.
- A large private monorepo: atlas.html 16.8 MB (13,051 nodes, 79,212 edges); trimmed to groups = 175 nodes / 914 edges / 109 KB. history.repoPath leaks absolute path.
- Full viewer works in iframe srcdoc: sandbox="allow-scripts allow-forms allow-popups", no allow-same-origin; fetches of diffs/source fail silently; wheel traps scroll → click-to-activate overlay; theme via postMessage; elkjs CDN still needed.
- Static slice: rep() = first closed ancestor; aggregate; apply viewer visibility rules (quiet hubs, <15% of strongest in LCA) → 914 → 177 edges; render via existing renderDiagram with layered rows, works with a few crossing warnings; nested boxes need new layout.
- Changed files → groups via index.json then model.json globs (placeOf); a 66-file commit → 16 groups, 2 off-map.
- Theme map atlas→shell tokens done. MIT notice must travel with copied viewer.
- Recommend: slice default; trimmed embed (~175 KB) optional; link-out.

## Round 2 · a11y (sonnet)
- Today: diagram svg has no role/title/desc; no print CSS anywhere; ERD focus only on click.
- role="img" + title/desc + visible text alternative (generated from same data): ERD → entity table; sequence → ordered message list; network → outline by zone + edge table.
- Phone: scroll + visible outline under figure; scroll region needs tabindex/label.
- Print: @media print scale, break-inside avoid, light theme, unclip scroll.
- Neighbour highlight on hover/focus/Escape for all diagrams; categorical palette light+dark paired with shape/dash; skip minimap/semantic zoom/custom roving tabindex.

## Round 2 · codemaps prior art (sonnet)
- CodeSee acquired by GitKraken 2024-05; domain dead by 2026-12; review maps were the only "where change lands" precedent. Nobody ships it now.
- Structurizr embed:ViewKey (stable key resolved at build); Swimm stale flags; Backstage catalog graph from descriptors.
- DeepWiki complaints: LLM-inferred edges hallucinate; Mermaid failures 2.6% in CodeWiki; large Mermaid graphs unreadable.
- Lessons: derive edges from code + stamp SHA/date + stale flag; embed by stable key; diff highlight with surrounding context; small focused embeds 10–25 nodes + link-out; tie to a task.

## Repeats so far (saturation signals)
- "Generated text alternative / table from the same data" — a11y + behaviour (transition table) + ERD (table is source).
- "Mermaid breaks at scale / LLM syntax errors" — codemaps + (pending mermaid agent).
- "Small focused views + link to full" — atlas + codemaps + network (15–20 icons per view) + a11y.

## Round 2 · non-relational + lineage (sonnet)
- Collections: ERD-style card, nested rows with indent for subdocs, `{ }` / `[ { } ]` / `ref →` types; solid = embed, dashed = reference; "one of" group + discriminator badge; Compass % type stripe.
- Event schemas: tree/table for shape, per-version diff table (field × version, +/−/~ badges, compat mode + pass/fail strip). Diagrams only for producer/consumer topology.
- dbt manifest: parent_map/child_map give edges; no column lineage in manifest. Lineage DAG LR, layered, ≤40 nodes; type shape+colour; tests as ✓/✗ chip not nodes; group bands; focus + N hops.
- Column lineage view: 3 columns, accepts {from:"m.col",to:"m.col"}.
- Pipelines: medallion = zone bands; Kafka topology sub-topologies; store vs job shapes.
- Data contracts: no notation; contract card = header chips + schema table + rules.
- Reuse: field-row card, nested row group, layered DAG, version diff table.

## Round 1 · call diagrams (opus)
- Sequence subset spec with layout algorithm (CHAR 7.2, gaps, activations stack, frames, problems list); `..>` reply collides with diagram.mjs "fallback" meaning.
- CodeGraph: callees/callers -j shapes; no -d; ids not accepted → BFS via name -f filePath; filter relationships.includes('calls'); limit 20 truncates; feed into text/diagram (cap 12 nodes).
- Flame: folded + speedscope; icicle layout; <title> per rect; hatched "other".
- Trace waterfall: OTLP (BigInt nanos) + Jaeger; Jaeger critical path algorithm prototyped (proto.mjs asserts pass); darker 4px strip on critical segments.
- Telecom ladders: sequence + `@120ms`, media band, Fn labels.

## Round 2 · Mermaid at build (sonnet)
- 12.4.1, MIT, 5.7 MB IIFE / 1.66 MB gz; runs via CDN in build Chrome (no npm dep).
- CSS vars rejected by khroma; dual render light/dark works (B); sentinel rewrite (C) leaves derived colours.
- ER/sequence quality worse than own renderers (overlaps, clipping, phone scale 0.29). htmlLabels:false; strict; sanitize; fail on parse error.
- Recommend: Mermaid as optional fallback for types we don't draw (state, gantt, gitGraph, C4); own ER + sequence default.

## Repeats after round 2
- Layered DAG with type shapes + legend: lineage, call graph, network, atlas slice, fsm → one shared layered layout engine.
- Field-row card: ERD, collections, event schemas, contracts.
- Mermaid unfit for ER/sequence at scale → own renderers (codemaps + mermaid agent agree).
- Text alternative from same data (3rd time).

## Round 1 · network (opus)
- AWS deck rules: groups icon+label, nest, dashed = logical (Region/AZ), solid = network container; open arrow, right angles; numbered black callouts. Azure: single-ended client→dependency arrows, label every container, legend when style carries meaning, separate N-S/E-W.
- Icons: don't bundle (AWS CC BY-ND forbids recolour; Azure/Google limited grants). Text labels + existing shapes.
- Trust boundaries: dashed box (Threat Dragon 10 5 dash, rx 10, behind nodes); annotate every crossing flow with protocol+encryption.
- Views: L3 logical (subnet/VLAN/CIDR), IP plan = table, traffic path = numbered hops + control at each crossing.
- Syntax proposal `zone id = Label / CIDR [boundary|external] { members }` over existing grid; prototype zdiagram.mjs works with assertions; gap sizing by zone-border count; validator rejects interleaved zones; label placement avoids zone bands. Limits: edge can cross another zone label; 3 nesting levels max.

## Round 1 · ERD/EER (opus)
- Crow's foot spec (Mermaid ×0.78): ||, o|, |{, o{ as auto-start-reverse markers; circles filled with bg.
- EER: data-subtypes/data-split (d|o, total→double line)/data-by on supertype; polymorphic dashed.
- Introspection via DuckDB: SQLite FK via sqlite_query + pragma_foreign_key_list (tested, composite works); native duckdb_constraints() (tested); Postgres/MySQL scanner catalogs drop FKs → postgres_query/mysql_query passthrough (unverified).
- Layout: FK-depth layering + barycenter 8→1 crossings for 15 tables; split hub layers >6; H–V–H routing with lanes; JS sets grid-column so no-JS still a grid; <3 cols → single column.
- Readability: keys + listed columns default; PK/FK/UK/IX gutter, `?` nullable; derive ends from NOT NULL/UNIQUE.

## Repeats after round 1 complete
- Layered layout (4th: ERD prototype independently built FK-depth + barycenter, same as lineage/call/fsm).
- Legend whenever style carries meaning (Azure guide + behaviour + lineage).
- Derive from source of truth (schema introspection / CodeGraph / manifest / OTLP) — matches codemaps lesson.
- Don't ship vendor assets / heavy libs (icons licence; Mermaid 5.7 MB; elk 1.6 MB).

## Round 3 · ops visuals (sonnet)
- chart.mjs today: line/area/bar(h)/dot, 640x260, ≤6 series, one y axis, no annotations/bands/refs/2D grid.
- ONE extension (reference lines + event-marker badges w/ legend list + shaded bands) covers: incident/deploy markers, percentile fan, SLO burn-down + burn-rate thresholds (SRE workbook 14.4/6/1 verified), headroom/limit, ECDF.
- New renderers: `heat` (latency heatmap + calendar/on-call; DuckDB bins, renderer takes bucket idx; lightness ramp, zero = empty, legend max), waterfall (~60 lines), box. Skip dual axis, treemap, violin → stacked small multiples.
- Phone: numbered badges + legend list below beats inline labels (same as sequence numbering / a11y text alternative).
- NEW vs prior rounds: chart overlays + heat. Repeat: legend, text alternative, numbered callouts.

## Round 3 · product/decision frameworks (sonnet)
- untools: 26 tools; visual-worthy = Eisenhower, impact/effort (2x2), Cynefin, Ishikawa, Iceberg, issue trees, Zwicky (grid), feedback loops.
- Ishikawa: 6M/4P/4S presets; `Category: cause | cause`, indent = sub-cause; head right, ribs 3 up/3 down; phone → nested details list from same data.
- Cynefin: Mermaid has cynefin-beta (syntax to mirror); 4 domains + confused centre, cliff clear→chaotic; items as badges (cap 3 in centre); transitions as labelled arrows; phone → stacked domains + "moves to X because Y".
- Generic tree covers OST, impact map, issue tree, five whys, Minto, second-order (we already have ul.mindmap → typed levels?). Generic 2x2 covers Eisenhower, impact/effort, risk matrix. Banded grid = story map, Zwicky. Bespoke: Ishikawa, Cynefin, Wardley (no phone story), Iceberg.
- Top 5: tree, 2x2, Ishikawa, Cynefin, story map.
- Repeat: phone fallback = list/table from same data (5th time).

## Round 3 · own layered layout vs dagre (sonnet)
- layout.mjs 187 lines: DFS cycle break, longest-path, dummies, 12 barycenter sweeps w/ cluster contiguity, averaging+PAV x, spline/ortho, TB/LR.
- Crossings own/dagre: 12-node 1/2; 40-node 46/95; 25-node clusters 3/4. Faster too.
- Gaps: cluster boxes overlap across layers (fix ~40–80 lines), no nested clusters, no edge labels, no self-loops, ortho lanes missing.
- dagre 3.1.5 = 17.6 KB gz MIT (fallback). Skip elk.
SATURATED: round 3 new items = chart overlays, heat, generic tree/2x2, Ishikawa, Cynefin; everything else repeats.
