#!/usr/bin/env bash
# One week of orders, two regions. EU dips on the 12th.
mkdir -p data
{
  echo "day,region,orders,revenue"
  for d in 08 09 10 11 12 13 14; do
    eu=$([ "$d" = 12 ] && echo 980 || echo $((1180 + 10#$d * 7)))
    echo "2026-12-$d,EU,$((eu / 20)),$eu"
    echo "2026-12-$d,US,$((90 + 10#$d)),$((1900 + 10#$d * 11))"
  done
} > data/orders.csv
