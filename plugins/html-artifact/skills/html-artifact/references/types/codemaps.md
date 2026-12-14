# Code maps

Three figures that the build draws from a tool's own output, so nobody copies a call graph or a lineage by hand. Each one becomes a `figure.diagram` laid out like a `text/graph`, and it keeps its `figcaption`. Write a sentence or a short list inside the figure as well. The build replaces it with the drawing, and when the build can't draw the figure, that fallback stays and the build prints a ✗ line.

Every path is relative to `--root`. The build refuses a path outside it, as it does for `pre data-src`.

## figure.calls

A call graph from CodeGraph, walked breadth first from one function.

```html
<figure class="calls" data-symbol="build" data-file="scripts/build.mjs" data-depth="2">
  <p>build lints the page, fills code, draws diagrams and inlines components.</p>
  <figcaption>What build calls, two levels down.</figcaption>
</figure>
```

| Attribute | Meaning |
|---|---|
| `data-symbol` | The function or method to start from |
| `data-file` | The file it sits in. A common name such as `build` matches several definitions, so the build needs the file to pick one |
| `data-depth` | How many calls deep to walk, from 1 to 4. The default is 2 |
| `data-direction="callers"` | Walk to the functions that call it. The default is `callees` |
| `data-project` | The folder under `--root` that holds the `.codegraph` index, for a monorepo |
| `data-json` | Saved CLI output to draw from instead of running `codegraph`, for offline builds and tests |

The build runs `codegraph callees <symbol> -f <file> -j` once per function, from `codegraph` on `PATH` or the binary in `CODEGRAPH_BIN`. It keeps calls to functions and methods, and it drops plain references and class instantiations. A box shows the function name with its file name and line under it, and clicking the box shows the full path. Siblings keep the order of their call sites, and the map stops adding boxes at 25 and says how many it left out. A recursive call, or an edge back to a box at the same level or above, is dashed. An edge that CodeGraph matched by name alone is faint, because the call may go somewhere else.

A provenance line under the figure names the commit and date of the index. When the file has a newer commit than the index, the line says the map is stale.

`data-json` holds `{ "commit", "date", "responses": [...] }`, where each response is the JSON that `codegraph callees|callers <name> -f <file> -j` printed. The build never indexes a repo. When the CLI or the `.codegraph` index is missing, the figure keeps its fallback.

## figure.lineage

dbt lineage from `target/manifest.json`, upstream on the left.

```html
<figure class="lineage" data-src="target/manifest.json" data-results="target/run_results.json"
        data-focus="model.shop.orders" data-hops="2">
  <p>orders reads stg_orders and feeds revenue_daily.</p>
  <figcaption>Where orders comes from and what reads it.</figcaption>
</figure>
```

| Attribute | Meaning |
|---|---|
| `data-src` | The manifest (v12). The default is `target/manifest.json` |
| `data-results` | Optional `run_results.json`, which splits each model's test count into passes and failures |
| `data-focus` | A `unique_id` to centre on. It gets a heavier border |
| `data-hops` | How far along the lineage counts as near the focus. Nodes further away are dimmed. The default is 2 |

Each resource type has its own look, and the legend names it. A source is a cylinder labelled `source_name.name`, a seed is shaded, a model shows its materialization, a snapshot has a dashed border and an exposure is a pill. Tests are not boxes. A model shows "4 tests", or "✓3 ✗1" with run results, and a model with a failing test gets the crit outline. Models sit in light bands by `group`, or by schema when they have no group. A manifest with more than 40 boxes needs `data-focus`, and the figure then keeps only the nodes within `data-hops` and counts the rest.

## figure.atlas

One level of a map that the atlas plugin (`/atlas`) built, with the changed groups marked.

```html
<figure class="atlas" data-src="atlas/atlas.html" data-depth="2" data-changed="git:main..HEAD">
  <p>The change touches the orders and payments groups of the API server.</p>
  <figcaption>Where this branch lands in shopfront.</figcaption>
</figure>
```

| Attribute | Meaning |
|---|---|
| `data-src` | The `atlas.html` that the atlas build wrote. The default is `atlas/atlas.html` |
| `data-depth` | Which level to draw. 1 draws the containers, and 2 draws the groups inside them, boxed by container. The default is 2 |
| `data-changed` | `git:<range>` runs `git diff --name-only <range>` under `--root`. A list of paths, split by spaces or commas, works too |
| `data-href` | Where "Open the full map" links. The default is `data-src` |

The figure follows the atlas viewer's rules. An edge between two files counts toward the two boxes that hold them, and edges between the same two boxes add up, with the count on the line. Quiet hubs and their edges are hidden. Inside one parent box, an edge under 15% of that box's strongest edge is hidden too. A level keeps 25 boxes at most, the ones with the heaviest edges.

A changed file finds its group through its own node in the map, then `index.json` beside `atlas.html`, then the path globs in `model.json`. Its group turns hot, and a hot box shows with all its edges even when it is quiet. The provenance line lists the files that no group owns. The build replaces home-directory paths with `~`, and it never copies the atlas history into the page.

## What the reader gets

- The SVG has `role="img"`, and the caption is its accessible name.
- A legend names every shape, line style and colour the figure uses, and each colour also comes with a shape, a dash or a label.
- `<details class="alt"><summary>As text</summary>` lists each box with the edges that leave it.
- Hovering or focusing a box dims everything it doesn't touch, as in a `text/graph`.

## Avoid

- A call graph deeper than 2 for a busy function. It hits the 25-box limit, so start from the function the change touches.
- Running a lineage without `data-focus` on a real project. Most manifests hold more than 40 models.
- Committing a real company's manifest or atlas as `data-json` or `data-src` in a public repo. Record a synthetic one instead.
