# Network and trust-boundary diagram

A text diagram whose `zone` lines draw frames around groups of nodes. Use it for a VPC with its subnets,
a cluster with its namespaces, or a data flow with its trust boundaries.

```html
<figure class="diagram"><script type="text/diagram">
users = Users / browsers [external]
alb   = ALB / public subnets
web   = Web / ASG, :8080
db    = Aurora / :5432 [store]

zone vpc  = VPC / 10.0.0.0/16 [boundary] { alb app data }
zone app  = App / 10.0.11.0/24 { web }
zone data = Data / 10.0.21.0/24 { db }

| users |
| alb   |
| web   |
| db    |

users -> alb : HTTPS 443
alb -> web : HTTP 8080
web -> db : SQL 5432
</script><figcaption>Only the ALB takes traffic from outside the VPC.</figcaption></figure>
```

- `zone id = Label / sublabel [kind] { ids }` is one zone. The ids are nodes or other zones, so zones nest. Each node and zone belongs to one zone at most.
- The sublabel needs a space on each side of its slash, so a CIDR such as `10.0.0.0/16` stays whole.
- `[boundary]` marks a trust boundary. It draws dashed in the crit tone. `[external]` marks a zone you don't control, such as a cloud account or a partner network, and draws dashed and neutral. A zone with neither kind is solid.
- A zone's frame is the block of grid cells its nodes cover. Place the members of one zone in adjacent cells, and keep other nodes out of that block.

## Behaviour

- The build widens the grid gaps for every frame border, and it sizes each frame from its members.
- A zone label sits at the frame's top-left corner. It moves to the top-right corner when an edge crosses the left one. An edge that still crosses a label passes under it.
- A legend follows the figure when a `[boundary]` or `[external]` zone is present.
- An "As text" block under the figure outlines the nodes by zone and then lists every flow.

## Conventions

- Label every flow that crosses a boundary with its protocol and port, such as `HTTPS 443`. Each crossing is a place where authentication and validation must happen.
- Point arrows from the client to the thing it depends on.
- Use plain frames and the house theme. The build ships no vendor icons or palettes, because the AWS icon licence (CC BY-ND) forbids recolouring them.

## Avoid

- Nesting deeper than three levels. Split the inner zones into a second diagram.
- An edge that crosses a zone holding neither of its ends. The build reports it, so move the nodes until the line goes around the zone.
- A zone label wider than its frame. A zone one column wide fits about 23 characters of label and sublabel together, so shorten the label or widen the zone.
