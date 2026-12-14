# Plan: technical diagrams and the scenario dictionary

The roundup is `research/roundup_technical-diagrams.html`. The user picked the dictionary plus the whole 8-PR stack, with the roundup's defaults: our own layered layout, a static atlas slice, and no Mermaid. The dictionary lists planned components too, each tagged with the PR that builds it. Each phase is test first: a failing test, the smallest code that passes it, then a cleanup.

## Decisions

- **The dictionary is a reference file, not a router.** `references/visualizations.md` maps scenarios to components, grouped by domain. The SKILL.md router keeps its short table and points at the dictionary for anything it doesn't cover, because SKILL.md loads on every page and the dictionary is long.
- **Planned rows carry `planned · P<n>`.** A test fails when a row that isn't planned names a component that `components.md` doesn't document. Each stack PR removes the tag from its rows, so the test then demands the component's docs.
- **Stack continues from `aasim/data-p5-connectors`.** No Linear ticket exists for this work, so branches follow the data stack's naming.
- **Our own layout over dagre.** A 187-line prototype drew 46 crossings on a 40-node lineage graph where dagre drew 95. The plugin keeps zero dependencies.

## Stack

| PR | Branch | Ships |
|---|---|---|
| P0 | `aasim/viz-p0-dictionary` | `references/visualizations.md`, the router link, the dictionary test, this plan and the roundup |
| P1 | `aasim/viz-p1-layout` | `layout.mjs`, `text/graph` with no grid rows, state machines, the diagram accessibility baseline |
| P2 | `aasim/viz-p2-erd` | Crow's-foot ends, EER subtypes, layered ERD placement, schema introspection into `div.erd` |
| P3 | `aasim/viz-p3-sequence` | `text/sequence` with activations, frames, notes and numbered messages |
| P4 | `aasim/viz-p4-zones` | `zone` lines and trust boundaries in `text/diagram` |
| P5 | `aasim/viz-p5-codemaps` | Call graph from CodeGraph, dbt lineage, `figure.atlas` with `data-changed` |
| P6 | `aasim/viz-p6-overlays` | Reference lines, event markers and bands on `figure.chart`, plus `data-mark="heat"` |
| P7 | `aasim/viz-p7-frameworks` | Ishikawa, Cynefin, the 2x2 quadrant, typed levels on `ul.mindmap` |
| P8 | `aasim/viz-p8-perf` | Flame graphs and trace waterfalls |
| Demo | none | One chaptered video of every feature from the data stack and this stack, recorded after P8 |

## Todos

### Phase P0 · Dictionary

- [x] 1. RED: `tests/visualizations.test.mjs` fails because the dictionary doesn't exist
- [x] 2. GREEN: write `references/visualizations.md` with the pattern table and the domain tables
- [x] 3. RED → GREEN: the test checks that every non-planned component is documented and every planned row names P1–P8
- [x] 4. GREEN: link the dictionary from SKILL.md's router and references table
- [x] 5. REFACTOR: tighten rows, run the full suite, commit, push, open the PR with the stack chain
