# Graph

A graph that the build lays out itself. Use `text/graph` for a dependency graph, a state machine, or
any diagram with more than 12 nodes. Use `text/diagram` with grid rows when you want to place each
node yourself.

```html
<figure class="diagram"><script type="text/graph">
direction = LR
cluster edge = Edge tier { web gateway }
web      = Web checkout [external]
gateway  = API gateway / auth + routing
payments = Payment service [hot] # The only writer of ledger rows.
ledger   = Ledger [store]
web -> gateway : HTTPS
gateway -> payments : authorize
payments --> ledger : append
</script><figcaption>Checkout hands every charge to the payment service.</figcaption></figure>
```

| Line | Meaning |
|---|---|
| `id = Label / sublabel [kind] # detail` | A node, as in `text/diagram`. The kinds are `hot`, `problem`, `external`, `store` and `queue` |
| `a -> b : label` | An edge, as in `text/diagram`. `->` is a call, `-->` is asynchronous and `..>` is a fallback. End the line with `[hot]` or `[problem]` to colour it |
| `direction = TB` or `direction = LR` | The flow runs top to bottom (the default) or left to right |
| `cluster id = Label { a b c }` | A labelled box around the nodes it names. A node belongs to one cluster at most, and a cluster can't hold another cluster |
| `[*] -> idle` | The initial state of a state machine, drawn as a filled dot |
| `done -> [*]` | A final state, drawn as a ringed dot |

The build places every node with a layered layout (`scripts/layout.mjs`). It reverses the edges that close a cycle, puts each node one layer below its deepest predecessor, and orders each layer to cut crossings. An edge label sits on its line between two layers, and a self-loop arcs over the top of its node. Boxes are as wide as their labels need, up to the 168px that `text/diagram` uses.

## State machines

A graph with a `[*]` line is a state machine. Its states get rounder corners, and each edge label reads `event [guard] / action`, where the guard and the action are optional.

```html
<figure class="diagram"><script type="text/graph">
pending  = Pending
retrying = Retrying / backoff 2^n s
captured = Captured
[*] -> pending
pending -> captured : capture [authorized] / append
pending -> retrying : timeout / enqueue
retrying -> retrying : tick [n < 5]
retrying -> pending : redeliver
captured -> [*]
</script><figcaption>A charge that times out waits in Retrying.</figcaption></figure>
```

## What the reader gets

- The SVG has `role="img"`, and the caption is its accessible name.
- A legend follows the picture whenever a line style, a colour or a shape carries meaning.
- `<details class="alt"><summary>As text</summary>` holds the same facts as text. A graph lists each node with the edges that leave it, such as "Edge proxy → Rate limiter (request)". A state machine shows its transition table, with the columns From, Event, Guard, Action and To. A `text/diagram` gets the same list.
- Hovering or focusing a node dims every node, edge and label it doesn't touch, and Escape clears the highlight. Every node takes keyboard focus.
- In print, the figure stays on one page and the SVG scales to the page width.

## Problems the build reports

The build prints a ✗ line for a grid row (the layout places nodes itself), a `direction` other than TB or LR, an edge or a cluster that names an unknown node, a node in two clusters, a node label over 32 characters, an edge label over 36 characters, or more than 40 nodes.

## Avoid

- Marking every edge of a cycle `[problem]` in a state machine. Cycles are normal there, so mark only the transition that is the finding.
- One graph for a whole system. Past about 25 nodes, split it into a map and one graph per cluster.
