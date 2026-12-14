# Sequence diagram

A sequence diagram shows who calls whom, and in what order. Write it as text inside `figure.diagram`, and the build draws the lifelines, activation bars, numbered messages, frames and notes.

```html
<figure class="diagram"><script type="text/sequence">
user = Browser [actor]
app  = Web app
idp  = Auth server [external]
user -> app : GET /callback?code&state
app -> app : check state
app -> idp : POST /token code + verifier
alt verifier ok
  idp ..> app : access + refresh token
  app ..> user : set session, 302 /
else bad code
  idp ..> app : 400 invalid_grant
  app ..> user : 401 sign in again
end
note app : the code works once
</script><figcaption>The web app checks state before it spends the code.</figcaption></figure>
```

| Line | Meaning |
|---|---|
| `id = Label [kind]` | A participant. Participants sit left to right in the order you write them. The kinds are `actor` (a person, drawn with a stick figure), `external` (a third-party system, dashed box) and `store` (a cylinder) |
| `a -> b : label` | A call. It has a filled head and opens an activation bar on `b` |
| `a --> b : label` | An asynchronous message. It has an open head and opens no bar |
| `b ..> a : label` | A reply. It is dashed and closes the innermost bar on `b` |
| `a -> a : label` | A self-call. It loops out to the right and returns into a short nested bar |
| `@120ms a -> b : label` | A message with a time. Any time prefix adds a column of times on the left |
| `note a : text` | A note right of one lifeline. `note a c : text` spans every lifeline from `a` to `c` |
| `alt cond` … `else cond` … `end` | Alternatives. Each branch starts from the activations the `alt` began with, so both branches can reply to the same call |
| `opt cond` … `end` | A block that runs only when the condition holds |
| `loop cond` … `end` | A repeated block |
| `par` … `and` … `end` | Blocks that run at the same time |

Indentation is optional, and a line that starts with `#` is a comment.

## What the build draws

- Every message carries its number in a circle at the arrow's start, so prose can say "message 6".
- Arrows end at the edge of the activation bar. A nested bar sits 5px right of the bar it is in.
- The gap between two lifelines grows to fit the longest label between them. A label over 40 characters wraps onto more lines.
- A frame pads 12px past what it holds, and 8px more for each frame inside it.
- A legend under the diagram names each arrow kind and participant kind the diagram uses.
- The SVG has `role="img"` and takes its name from the caption. A `details.alt` element under it lists every message as "1. Browser → Web app: GET /login", with each frame as a headed group, for screen readers and phones.

## Problems the build reports

The build prints a ✗ line for each of these. It still draws the diagram, except for the last two.

- More than 6 participants, because a phone scrolls a wide diagram sideways.
- More than 30 messages.
- A label over 40 characters.
- A frame with no `end`.
- A reply from a participant with no open activation.
- A message or note that names an unknown participant, or a line the build can't read.

## Avoid

- Writing `..>` for a fallback. In `text/diagram` the dotted `..>` arrow is a fallback path, but in `text/sequence` it is a reply.
- Putting a whole system on one diagram. Split it at a boundary the reader cares about, and draw one diagram per flow.
