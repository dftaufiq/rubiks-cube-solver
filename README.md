# Rubik's Cube Solver

Two-phase Kociemba solver for the make.fun bounty
`rubiks-cube-solver-01-run-20261129` (Node 22, single file, stdlib only).

## How it works

- Phase 1 searches (iterative deepening, pruning tables for corner twist,
  edge flip and slice position) to the subgroup `<U, D, R2, F2, L2, B2>`.
- Phase 2 finishes inside that subgroup (corner/edge permutation + slice
  permutation pruning tables).
- Unlike the house baseline (first solution ≤ 22 moves), this solver keeps
  searching for a strictly shorter solution with a fixed deterministic
  node budget per cube — so two runs are byte-identical.
- It solves each cube twice: the cube itself and its inverse (an independent
  two-phase sample), and keeps the shorter of the two solutions.

## Usage (as graded)

```
node main.ts            # reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

Local practice-set run:

```
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Local results (practice set, kit scorer)

| version | score | avg moves | wall |
|---|---|---|---|
| house baseline two-phase 1.0.0 | 564,967 | 21.8 | 1.9 s |
| this solver, 1M nodes/cube, 1 side | 625,807 | 20.4 | 2.7 s |
| this solver, 10M nodes/cube, 1 side | 653,831 | 20.1 | 6.6 s |
| this solver, 30M nodes/cube, 1 side | 662,198 | 19.9 | 15.6 s |
| this solver, 50M nodes/cube, 1 side | 670,078 | 19.7 | 25.2 s |
| this solver, 25M nodes/side, 2 sides | 686,184 | 19.0 | ~26 s CPU (40 s wall under load) |
| this solver (FINAL), 12M nodes/side, 2 sides | **671,393** | **19.3** | **13.4 s** |

Random 16–18-move scrambles (kit generator, 2 seeds × 10 cubes, final code):
719,227 (avg 19.0 moves, seed 12345) — the scored set is hidden, practice is
one sample. Determinism verified: two runs produce byte-identical outputs.
Budget chosen for timeout safety: 13 s of CPU leaves a ~4× margin under the
60 s wall even if the grader's CPU is much slower (a timeout scores 0).

## License

MIT (LICENSE). The two-phase algorithm follows Herbert Kociemba's method
as popularised by cubejs 1.3.2 (MIT); this file is an original implementation
written for this bounty.
