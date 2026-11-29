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
  node budget per cube (50M nodes) — so two runs are byte-identical.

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
| this solver, 1M nodes/cube | 625,807 | 20.4 | 2.7 s |
| this solver, 10M nodes/cube | 653,831 | 20.1 | 6.6 s |
| this solver, 30M nodes/cube | 662,198 | 19.9 | 15.6 s |
| this solver, 50M nodes/cube | **670,078** | **19.7** | **25.2 s** |

Random 16–18-move scrambles (kit generator, 2 seeds × 10 cubes):
718,600 (avg 19.0 moves) and 696,408 (avg 19.6 moves), 10/10 solved each,
~24–25 s per set — well under the 60 s wall. Determinism verified: two runs
produce byte-identical outputs.

## License

MIT (LICENSE). The two-phase algorithm follows Herbert Kociemba's method
as popularised by cubejs 1.3.2 (MIT); this file is an original implementation
written for this bounty.
