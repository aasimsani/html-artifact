# ERD explorer

An interactive entity-relationship diagram. Entity tables sit in columns by foreign-key depth, and lines with
crow's-foot ends join each foreign key to the key it points at.

```html
<div class="erd" data-id="shop">
  <table class="entity" data-name="organizations"><caption>organizations</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="name" data-uk><td>name</td><td>text</td></tr>
  </table>
  <table class="entity" data-name="customers"><caption>customers</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="org_id" data-ref="organizations.id" data-card="1:1..*"><td>org_id</td><td>uuid</td></tr>
    <tr data-col="referrer_id" data-ref="customers.id" data-null><td>referrer_id</td><td>uuid</td></tr>
    <tr data-col="status"><td>status</td><td data-enum="active,churned">active | churned</td></tr>
  </table>
</div>
```

- `table.entity[data-name]` is one entity. Its `caption` names it, and a click on the caption focuses it.
- Every row carries `data-col`, the column name. The first cell holds the name and the last cell the type.

## Row attributes

| Attribute | Meaning |
|---|---|
| `data-pk` | The column is part of the primary key. The gutter shows **PK** |
| `data-ref="entity.column"` | The column is a foreign key, and the line runs to that row. The gutter shows FK |
| `data-ref="products.sku,region"` | A composite FK goes on its first column. Mark the other columns `data-ref-part` |
| `data-ref="posts.id\|photos.id"` with `data-poly="commentable_type"` | A polymorphic association draws a dashed line to each target, because the database enforces no key |
| `data-null` | The column is nullable. Its type gets a `?` |
| `data-uk`, `data-ix` | The column is unique, or indexed. The gutter shows UK or IX |
| `data-card="parent:child"` | The ends of the line. Each side is `1`, `0..1`, `1..*` or `0..*` |
| `data-enum="a,b,c"` on the type cell | The column is an enum. Write up to three values inline as `a \| b \| c`. For more, write the type name and add `title="a, b, c, d"` |

Without `data-card`, the row decides the ends. A NOT NULL FK gets exactly one (`||`) at the parent, and a
`data-null` FK gets zero or one (`o|`). At the child end, an FK that is unique (`data-uk`) or the whole primary
key gets zero or one, and any other FK gets zero or many (`o{`). Only the author can say one or many (`1..*`),
because no constraint states it. The legacy `data-card="1:n"` still works, and `n` means `0..*`.

## Table attributes

| Attribute | Meaning |
|---|---|
| `data-subtypes="person company"` | The table is a supertype, and the named tables are its subtypes. A circle between them says `d` (disjoint) or `o` (overlapping) |
| `data-split="disjoint total"` | The first word is `disjoint` or `overlapping`, and the second `partial` or `total`. It defaults to `disjoint partial`. A total split draws a double line from the supertype |
| `data-by="kind"` | The discriminator column, which shows under the circle |
| `data-group="Billing"` | Tables in one group share a tinted band with the group's name, and each group gets its own columns |

## Read the schema from the database

A `from = schema` source reads the tables, keys, indexes and enums, and the build fills the `div.erd` that
names it. The diagram can't drift from the database.

```html
<script type="text/source" data-id="shop">
from    = schema sqlite data/shop.sqlite
tables  = organizations, customers, orders
columns = keys
</script>
<div class="erd" data-source="shop"></div>
```

- The engines are `sqlite <path>`, `duckdb <path>`, `postgres env:URL` and `mysql env:URL`. The postgres and mysql queries have not run against a live server yet.
- `tables = a, b, c` limits the diagram to those tables. Over 12 tables, the build prints a ✗ line that suggests it.
- By default, the diagram shows key, unique, indexed and enum columns. `columns = keys` shows only the primary and foreign keys, and `columns = keys, email` adds the named columns. `columns = all` shows every column.
- The build needs the DuckDB CLI, as every source does. Add `data-group` by hand after a first build if the schema has distinct areas.

## Behaviour

- Before JS runs, the page is a responsive grid of plain tables.
- On a wide page, each table sits one column right of the tables it references, so parents read first. A column with more than six tables splits in two. Each line runs horizontally, then vertically in the gap between columns, then horizontally, and every line in one gap gets its own lane.
- Below three columns' width, as on a phone, the tables stack in one column in the same order, and the lines run in a left gutter. A wide diagram scrolls sideways inside its box.
- A legend names each end, dash and subtype mark that the diagram uses. `As text` lists every relationship in words, such as "each customers row has zero or many orders rows, and each orders row has exactly one customers row".
- A click on a caption focuses that entity. Unrelated entities dim, and its lines turn the accent colour. A second click clears the focus.
- The search box highlights rows whose column name contains the query.
- State is `{ focus, search }`, restored on reload. The review export's summary reads like `focus: customers`.

## Avoid

- A `data-ref` that names no existing `data-name` and `data-col` pair. The component skips that row and draws no line.
- More than about a dozen entities in one block. Split the diagram by domain, or use `data-group`.
