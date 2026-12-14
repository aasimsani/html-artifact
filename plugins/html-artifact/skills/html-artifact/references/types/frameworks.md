# Thinking frameworks

Five frameworks have their own markup. The build draws the fishbone, the Cynefin map, the iceberg and
the story map from a text block, so you never place a box by hand. The 2x2 quadrant is plain HTML.
Each figure reads correctly before any script runs.

The fishbone, the Cynefin map and the story map end with a `details.alt` "As text" version that the
build makes from the same text. A phone narrower than 560px shows that version instead of the picture.

## Ishikawa fishbone

```html
<figure class="fishbone"><script type="text/fishbone">
problem = p99 latency doubled after release
preset 6m
Method:      no canary | schema change unreviewed
  reviewer was on leave
Machine:     undersized pool
Measurement: no p99 alert
</script><figcaption>Why p99 latency doubled.</figcaption></figure>
```

- `problem = …` goes in the head on the right.
- `Category: cause | cause` adds a rib. The first three categories sit above the spine and the rest sit below it, so six fit.
- An indented line is a sub-cause of the cause on the line above it.
- `preset 6m`, `preset 4p` or `preset 4s` puts the preset's categories first and draws an empty rib for each one the text skips, so the team sees the class of cause it has not looked at. 6m is Machine, Method, Material, Manpower (or People), Measurement and Mother Nature (or Environment). 4p is Policies, Procedures, People and Plant. 4s is Surroundings, Suppliers, Systems and Skills. A heading that matches neither name adds its own rib.
- Leave the preset out to name your own categories. Twig text wraps at about 18 characters.

## Cynefin map

The lines follow Mermaid's cynefin-beta format, so text pastes across.

```html
<figure class="cynefin"><script type="text/cynefin">
complex: Search relevance | New pricing model
complicated: DB migration
clear: Rotate API keys
chaotic: Outage
confused: Bug or feature?
complex > complicated : pattern found
clear > chaotic : complacency
</script><figcaption>Where each open problem sits.</figcaption></figure>
```

- `domain: item | item` puts badges in a domain. Complex sits top left, Complicated top right, Chaotic bottom left and Clear bottom right. Each domain shows its response, such as probe → sense → respond.
- `confused:` items sit in the middle. The middle shows three items and a "+N more" count, and the text version lists every one.
- `a > b : reason` draws a labelled arrow from one domain to another. Keep the reason to 24 characters. The map draws one move per pair of domains.
- The jagged red line on the Chaotic and Clear boundary is the cliff, and a legend under the map explains it and the arrows.
- `obvious` and `simple` mean clear, and `disorder` means confused.

## 2x2 quadrant

```html
<div class="quadrant" data-x="Effort" data-y="Impact">
  <ul data-q="tl" data-name="Quick wins"><li>Cache the pricing page</li></ul>
  <ul data-q="tr" data-name="Big bets"><li>Self-serve enterprise plan</li></ul>
  <ul data-q="bl" data-name="Fill-ins"><li>Rename settings tabs</li></ul>
  <ul data-q="br" data-name="Money pit"><li>Rewrite the billing engine</li></ul>
</div>
```

- `data-q="tl|tr|bl|br"` places a list in the top-left, top-right, bottom-left or bottom-right cell, whatever its order in the markup. A screen reader reads the lists in markup order, so write the most important one first.
- `data-name` titles a list. `data-x` labels the bottom axis and `data-y` labels the left axis, and both point toward "more".
- `data-preset="eisenhower"` names the cells Do, Schedule, Delegate and Delete and labels the axes by urgency and importance. `data-preset="impact-effort"` names them Quick wins, Big bets, Fill-ins and Money pit on Effort and Impact axes. A `data-name` or a `data-x` still overrides the preset.
- The grid keeps two columns on a phone, so keep items short.

## Iceberg

```html
<figure class="iceberg"><script type="text/iceberg">
events: Checkout failed for 40 minutes
patterns: Errors spike every Monday | Retries double the load
structures: Batch jobs share the checkout database
mental models: Batch work is free because it runs at night
</script><figcaption>Why checkout keeps failing.</figcaption></figure>
```

- Events sit above the waterline. Patterns, structures and mental models sit below it, and each band is wider than the one above it.
- A layer the text skips keeps its band and its question, so the gap shows.
- On a phone the bands stack at full width.

## Story map

```html
<figure class="storymap"><script type="text/storymap">
Find a product: Search | Browse
Buy: Cart | Pay
--- Walking skeleton
Search: Keyword search
Cart: Add to cart
Pay: Card only
--- Release 2
Search: Filters | Sort by price
</script><figcaption>What ships in each release.</figcaption></figure>
```

- The lines before the first `---` are the backbone. `Activity: step | step` adds an activity and its steps as columns.
- `--- Name` starts a release slice. Inside a slice, `Step: story | story` puts stories under a step.
- A wide screen shows a table with one row per release. A phone shows one list per activity, and each story carries its release name.

## Avoid

- More than six fishbone categories. Merge the small ones, because a seventh rib has no room.
- A Cynefin move in both directions between the same two domains. Keep the one the page argues for.
- A quadrant item longer than a short phrase, because a phone gives each cell half the screen.
