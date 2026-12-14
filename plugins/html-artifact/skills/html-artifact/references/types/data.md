# Data report, metrics page, anything built from a query

The numbers on the page come from a query, not from your memory. Declare each source once, bind every chart, table and stat to it, and let the build run the query. The page then embeds the result and says when it ran.

## Spine

1. **Masthead.** The `h1` states what the data shows, with its key number ("EU revenue fell 18% on the 12th"). Run the query first, read the snapshot, and only then write the sentence.
2. **Sources at the top of `main`.** One `<script type="text/source">` per query, in the order later sources depend on them.
3. **One section per finding.** The chart or stats come first, then one or two sentences that say what the reader should take from them.
4. **Sources section last.** Name each source's origin. The build's `data from:` line lists them.

## Source blocks

```html
<script type="text/source" data-id="orders">
from     = postgres env:ORDERS_DB_URL
query    = select region, sum(total) as revenue from orders group by 1
max_rows = 10000
</script>
```

| `from =` | Example | Notes |
|---|---|---|
| `file` | `file data/orders.csv` | CSV, Parquet or JSON, by extension, under `--root` |
| `url` | `url https://example.org/q3.parquet` | http or https only |
| `sqlite`, `duckdb` | `sqlite data/app.db` | Attached read-only, so the query names its tables |
| `postgres`, `mysql` | `postgres env:ORDERS_DB_URL` | The connection string comes only from an environment variable |
| `mongo` | `mongo env:MONGO_URL shop.orders` | Needs DuckDB's community extension. When the installed DuckDB has none, use `run` |
| `run` | `run scripts/churn.py` | Runs the script under `--root` and reads the CSV, JSON or Parquet it prints. Use it for pandas, Polars, an API, or MongoDB |
| none | | The query reads only earlier sources |

- `query` defaults to `select * from src`. A file, URL or script is the table `src`.
- Every earlier source is a table under its `data-id`, so a source can aggregate or join earlier ones.
- `max_rows` caps the rows the page embeds, 10,000 by default. A query over the cap fails until it aggregates.
- `expect` is a SQL condition over the query's result, such as `count(*) > 0` or `sum(share) = 1`. When it is false, the build prints a ✗ line that names the source and the answer, and still embeds the rows.
- The build needs the DuckDB CLI (`brew install duckdb`), and it prints one ✗ line for each source that fails.

## Numbers in prose

Write `<data data-bind="kpis.Revenue" data-format="$,.0f"></data>` for a number inside a sentence. The build fills it from the first row of the source `kpis`, so the sentence can't drift from the chart above it.

## Answers the reader picks

A query names a page input as `$name`, and the input is the `div.ask` with `data-id="name"`, a radio group or a select with that name. The build runs the query once for each answer and embeds every result, so the page stays offline and needs no server. A source that reads an earlier source takes the earlier source's params too.

- Keep it to small choices, such as a region, a plan or a quarter. The build refuses more than 64 combinations.
- Write the `h1` about the default answer, because that is the view the reader sees first.

## A page that stays current

Add `refresh = serve` to a source when the reader should see today's rows, not the rows from the build. Then run the server instead of only the build:

```bash
node <skill-dir>/scripts/serve.mjs report.src.html --root <repo>
```

It builds the page, serves it on 127.0.0.1, and prints a `URL=` line with a token. Give the reader that URL. On load and on every changed answer, the page asks the server to re-run the source and the sources it reads, and each note under a block says `live`.

- The server runs only sources marked `refresh = serve`, and only with answers the page's inputs offer.
- The server answers only on 127.0.0.1 and only with its token, so the URL is the key. Don't paste it in a shared channel.
- Opened as a file, or after the server stops, the page keeps its snapshot and each note says `stale`.
- Mark every source the reader sees as live. A source without `refresh = serve` keeps its snapshot even when the sources it reads are live.

## Avoid

- Typing a number from a query into prose by hand. Bind it, or quote it from the snapshot you just built.
- A connection string with a password in the page. Write `env:NAME`.
- Embedding raw rows that nobody will read. Aggregate in the query, and use `div.explorer` only when the reader will filter rows.
