# Verified RA core

The relational algebra engine, written as pure TypeScript in the
[LemmaScript](https://github.com/midspiral/LemmaScript) subset. The TypeScript
is the code that ships: `../relationalAlgebra.ts` (`raToSQL`) calls
`compile.ts`. `lsc` translates the core to Dafny (`*.dfy.gen`), and the proofs
(`*.dfy`, `engine.proof.dfy`) are checked by Dafny in CI (`verify_ci.yml`).

Pipeline: `lexer.ts` → `parser.ts` → `engine.ts` (`compileProgram`, the
checker, then `finalQuery`, the translation) → `printSql.ts` (the printer).

## What is proven

| File | Proven |
|------|--------|
| `lexer.ts` | Terminates. Every string access is in bounds. Every token lies inside the input, in order and without overlap. |
| `parser.ts` | The mutually recursive descent terminates (measure: tokens left × 32 + level). Every token access is in bounds. Positions never move backwards. |
| `engine.ts` `compileProgram` | Every program it accepts gives an expression that is `valid` against the catalog, with one name per result column. |
| `engine.ts` `compileCorrect` | **For every well-formed database and every valid expression, the SQL query returns exactly the relational-algebra result: the same rows (as a set), each row once, under the user's column names.** |

Not proven: that the checker accepts every valid expression. A valid
expression it wrongly rejects gives an error, never a wrong result, but no
proof rules it out. The generated tests in `../raTestGen.ts` guard against it,
with their own model of which names may qualify each column.

The theorem covers σ, π, ρ, δ, τ, ×, ⋈, θ-joins, ⟕ ⟖ ⟗, ∪ ∩ −, ⋉ ⋊ ▷, ÷ and γ,
and assignments, which the checker inlines (their meaning is substitution).
The two semantics it relates:

- `evalRA`: the textbook definitions, with SQL's conventions for NULL.
  Conditions are three-valued, and only TRUE selects or matches.
- `evalQuery`: the SQL fragment the translation emits. It models SQL's alias
  and column-name resolution, correlated `EXISTS`, `DISTINCT`, `GROUP BY`
  and the set operations.

Comparisons, literals, scalar functions (`LOWER`, …) and aggregates are
`extern`: both semantics use the same interpretation, so the theorem holds for
every interpretation, SQLite's and PostgreSQL's alike. The one assumption made
about them is an axiom: an aggregate's value depends on the multiset of its
inputs, not their order (`aggregateIgnoresOrder`).

The database must be well-formed: table names are distinct, column names
within a table are distinct, and rows have the table's width. NULLs and
repeated rows are allowed.

## What is trusted, and how it is tested

- **The printer** (`printSql.ts`), which turns the SQL tree into text.
- **The SQL model** (`evalQuery`) compared with SQLite and PostgreSQL.
- **Reading the catalog** (`getSchema`).
- **`lsc`'s translation to Dafny, and Dafny itself.**

How they are tested:
- `endToEnd.test.ts` runs generated expressions over every operator, in every
  notation and with assignments, on both engines. It compares the rows with
  the independent reference evaluator in `../raTestGen.ts`.
- `grammar.test.ts` checks that the parser accepts exactly the language of
  `docs/ra-grammar.ebnf`.
- `../relationalAlgebra.test.ts` and `../lectureF5.test.ts` cover the
  notations and the lecture's examples.

## Working on it

Install [Dafny 4.11](https://github.com/dafny-lang/dafny/releases/tag/v4.11.0)
and put it on `PATH`, then:

```sh
npx lsc check --backend=dafny --slow                          # everything in LemmaScript-files.txt
npx lsc regen --backend=dafny src/ra-engine/core/engine.ts     # after changing the TypeScript
```

- Never edit `*.dfy.gen`.
- In `*.dfy`, add proofs only, never change generated lines; `lsc check`
  enforces this, and bans `assume` and axioms. Longer proofs go in
  `engine.proof.dfy` (`proof-files` in `lemmascript.json`).
- After a TypeScript change, use `regen`, which merges the proofs. Don't
  delete a `.dfy` and generate it afresh, or the proofs are lost.
- `engine.ts` takes about two minutes to verify. Batch mode skips files with a
  time limit over 60 s unless `--slow` is given.
