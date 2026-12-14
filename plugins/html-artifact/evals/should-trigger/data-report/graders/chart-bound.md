---
type: regex
target: { source: file, path: report_checkout.src.html }
pattern: '<figure\b(?=[^>]*class="chart")(?=[^>]*data-source=)'
match: contains
---
