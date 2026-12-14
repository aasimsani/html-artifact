# Plan: live data components

The proposal is `docs/proposals/proposal_live-data-components.html`. This plan ships it as five stacked PRs, one per phase. Each phase is test first: a failing test, the smallest code that passes it, then a cleanup.

## Decisions

- **DuckDB CLI over the Node package.** The plugin ships with no `package.json`, and the plugin cache runs no install step. The build therefore runs the `duckdb` binary with `execFileSync`, finds it on `PATH` or in `DUCKDB_BIN`, and prints one install line when it's missing.
- **Build-time rendering first.** Like `diagram.mjs`, the build turns each bound block into plain HTML or SVG. A page reads correctly before any script runs, and verify checks the rendered result. The renderers are pure string functions, so P2 can inline the same code for runtime re-renders.
- **JSON snapshot over Arrow.** The page embeds `{columns, rows}` as JSON, which needs no decoder. Arrow stays an idea in the proposal's list.
- **Earlier sources are tables.** Every source can query any source declared before it by its `data-id`. This replaces the proposal's `from = source` kind and also allows joins across sources.
- **`$param` becomes `getvariable('param')`.** The build sets each value with `SET VARIABLE` and escapes it as a SQL literal, so a value never becomes SQL.

## Stack

| PR | Branch | Ships |
|---|---|---|
| P1 | `aasim/data-p1-snapshot` | Source blocks, the DuckDB runner, the snapshot, `figure.chart`, binding for `table`, `dl.stats` and `div.explorer`, a provenance line per block, skill docs and an eval case |
| P2 | `aasim/data-p2-params` | Inputs bound to `$params`, `<data data-bind>` in prose, `expect =` checks, the runtime `data.js` re-render |
| P3 | `aasim/data-p3-serve` | `html-artifact serve`, named queries over HTTP with a token, falling back to the snapshot |
| P4 | `aasim/data-p4-wasm` | `refresh = page` with lazy DuckDB-WASM over the snapshot, cross-filter between charts on one source |
| P5 | `aasim/data-p5-connectors` | `from = connector` on a published artifact, through the `mcp` capability |

## Todos

### Phase P1 · Snapshot

RED → GREEN → REFACTOR for each cycle, in order.

- [x] 1. The runner reads a CSV `file` source and the build embeds its snapshot (`tests/data.test.mjs`)
- [x] 2. `sqlite`, `duckdb`, `url`, `run` and earlier-source tables each return rows
- [x] 3. `postgres` (a temporary local cluster), `mysql` and MongoDB (Docker) return rows, and each test skips with a reason when its server can't start. The community `mongo` extension has no DuckDB 2.0.1 build, so MongoDB goes through `run`
- [x] 4. The guards work: a path outside the root, a secrets file, a literal password, a missing env var, a missing `duckdb` binary, and a result over the row cap each print a ✗ line
- [x] 5. `table`, `dl.stats` and `div.explorer` bind to a source, and each block gets its provenance line
- [x] 6. `figure.chart` draws line, area, bar and dot charts that pass verify in both themes at both widths (`tests/chart.test.mjs`)
- [x] 7. The build prints a `data from:` line
- [x] 8. `components.md`, `SKILL.md`, `types/data.md` and `rules/charts.md` describe the markup, and an eval case checks that the skill uses it
- [x] 9. The full test suite passes, and the PR carries before and after screenshots

### Phase P2 · Params, bound numbers, expect

- [x] 1. A query's `$name` takes each value of the page input with that name (`div.ask`, `select`, radio), and the snapshot holds one variant per value
- [x] 2. A source that queries a parameterised source inherits its params
- [x] 3. `expect =` fails the build with a line that names the variant, and `<data data-bind="id.col">` fills from the first row
- [x] 4. Render functions move to a pure `render.mjs` that the build and the page both run
- [x] 5. Changing an input in the page re-renders every bound block, the explorer and the sortable table included (`tests/data-live.test.mjs`)
- [x] 6. Docs, full suite, and screenshots

### Phase P3 · Local server

- [x] 1. `serve.mjs` builds the page and serves it on 127.0.0.1 behind a random token, and refuses a wrong token or a foreign Host header (`tests/serve.test.mjs`)
- [x] 2. `GET /q/<id>` runs only sources marked `refresh = serve`, re-runs the sources they read, and refuses a param value the page's inputs don't offer
- [x] 3. On the served page, `live.js` replaces the snapshot with the server's rows, on load and when an answer changes
- [x] 4. Without the server, or when a request fails, the blocks keep the snapshot and the note says it is stale
- [x] 5. Docs, full suite, and screenshots

### Phase P4 · In-page queries and cross-filter

- [x] 1. A `refresh = page` source reads only earlier sources, and its `$params` may come from open inputs (number, range, text) or a `figure.chart[data-select]`. Any other source that reads them fails the build (`tests/data-page.test.mjs`)
- [x] 2. The page lazy-loads DuckDB-WASM, loads the earlier sources' current rows, and re-runs the query when an input changes
- [x] 3. Clicking a bar, or pressing Enter on it, sets the selection, and clicking it again clears it to NULL
- [x] 4. When DuckDB-WASM can't load, the block keeps its snapshot and the note says it is stale
- [x] 5. Docs, full suite, and screenshots

### Phase P5 · Connectors

- [x] 1. `from = connector` with `server`, `tool`, `input`, `rows` and `sample` renders the saved sample, and the build prints the `capabilities` declaration (`tests/data-connector.test.mjs`)
- [x] 2. On a published page, `claude.use("mcp")` and `watchTool` replace the sample with the viewer's rows, run through the query in DuckDB-WASM
- [x] 3. Each connector error code leaves the sample with a note that names the fix, and a page outside Claude says where live rows come from
- [x] 4. Docs, full suite, and screenshots
