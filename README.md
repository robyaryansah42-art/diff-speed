# diff-speed — a faster drop-in for makefun-diff 1.0.0

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/robyaryansah42-art/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/robyaryansah42-art/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

An entry for the [make.fun](https://make.fun) bounty
[**diff-speed-01-run-20261126 — "Diff two texts faster, 27 November 2026"**](https://make.fun/bounty/diff-speed-01-run-20261126):
write a faster drop-in for make.fun's own `makefun-diff` 1.0.0 that answers
exactly as it does on every case.

## What it does

`solve.js` exports `run(input)`, which returns exactly `makefun-diff` 1.0.0's
`makefun-diff/1` patch of the case's input `{ old, new }`, as one JSON string.
`main.ts` is the program the harness runs: it reads every case from
`/input/cases.json`, answers each one with `run`, and writes
`/output/answers.json`.

## How it is faster

The reference (`makefun-diff`, derived from jsdiff's Myers line diff) walks
its greedy search with a linked list of path objects — one allocation per
diagonal per depth, plus string comparisons for every snake step. This entry
keeps the search's exact rule (same common prefix/suffix trim, same
furthest-reaching diagonal choice, deletion preferred on a tie, no edge
pruning, every equal run followed as far as it goes, first path to reach both
ends wins) but runs it on integers:

- lines are interned to integer ids, so line equality is one integer compare;
- the Myers search keeps one `Int32Array` V row per depth (kept for the
  backtrack) instead of linked path objects, and the edit script is rebuilt
  by walking the rows back down;
- the patch is built by the same hunk rule (up to 3 kept lines before and
  after each change run, runs at most 6 kept lines apart sharing a hunk,
  deletions before insertions, `%` after a line that ends its text with no
  newline, identical texts the first line alone).

Deterministic, no network, no clock, no environment reads. Dependency-free
ES module, Node 22.

## Test results

- **Practice set (kit): 4/4 answers identical** to the reference
  (`practice/reference/expected.json`).
- **Differential fuzz vs `makefun-diff` 1.0.0: 24,508 cases, 0 mismatches** —
  208 cases drawn by the kit's own generator with random seeds, 23,000 small
  adversarial cases (tiny line alphabet, so many equally-short scripts and
  the tie-break decides), and 1,300 medium generator-style cases, covering
  identical/empty/single-line texts, missing final newlines, `\r` inside
  lines, duplicate lines, swaps, doublings, moved blocks and grown/shrunk
  repeated runs.
- **Speed on the practice set (4 cases, median of 7 runs, `node
  --no-incremental-marking`):** house baseline 1,390 ms CPU vs this entry
  462 ms CPU — **3.01x faster** (wall clock 1,299 ms vs 416 ms, 3.12x).

## Files

- `solve.js` — the fast drop-in (`run(input)`).
- `main.ts` — the harness driver.
- `LICENSE` — MIT.
