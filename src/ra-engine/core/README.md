# Verified RA core

The relational algebra engine, rewritten as pure TypeScript in the
[LemmaScript](https://github.com/midspiral/LemmaScript) subset. The TypeScript
is the code that ships. `lsc` translates it to Dafny (`*.dfy.gen`), and the
proofs (`*.dfy`) are checked by Dafny in CI.

**Status: spike.** It covers base tables and σ, and is not wired into the app
yet. Everything else is still compiled by `../relationalAlgebra.ts`.

## What is proven

| File | Proven |
|------|--------|
| `lexer.ts` | Terminates. Every string access is in bounds. Every token lies inside the input, in order and without overlap. |
| `parser.ts` | The mutually recursive descent terminates (measure: tokens left × 32 + level). Every token access is in bounds. Positions never move backwards. |
| `sql.ts` `check` | Every expression it accepts is `valid` against the catalog. |
| `sql.ts` `translationCorrect` | **For every well-formed database and every valid expression, the SQL query returns exactly the relational-algebra result:** the same rows, in the same order, under the same column names. The SQL side models SQL's name resolution, so an unknown or ambiguous column cannot slip through. |

## What is trusted, and how it is tested

- **The printer** (`print.ts`), which turns the SQL tree into text. Every
  identifier is double-quoted with its exact catalog name, and every condition
  is fully parenthesised.
- **The SQL model** (`evalQuery`) compared with SQLite and PostgreSQL.
- **`lsc`'s translation to Dafny, and Dafny itself.**

`endToEnd.test.ts` runs the whole pipeline on both engines and compares the
rows with `evalRA`, the verified semantics run as plain TypeScript.
`lexer.test.ts` and `parser.test.ts` check that the new lexer and parser behave
exactly like the engine's, on generated and mutated programs. The only
intended difference is that γ follows `docs/ra-grammar.ebnf`.

## Model assumptions

- Values are whole numbers and text. NULLs are not modelled.
- The database is well-formed: table names are distinct, column names within
  a table are distinct, and rows have the table's width.
- Text compares by UTF-16 code units. SQLite's default `BINARY` collation and
  PostgreSQL's `C` collation compare by code point. The two orders differ only
  between characters outside the Basic Multilingual Plane (such as emoji) and
  U+E000–U+FFFF.
- Names match with ASCII-only case folding, as in both engines: `ANSTÄLLD`
  matches `anstÄlld` but not `anställd`.

## Working on it

Install [Dafny 4.11](https://github.com/dafny-lang/dafny/releases/tag/v4.11.0)
and put it on `PATH`, then:

```sh
npx lsc check --backend=dafny                              # every file in LemmaScript-files.txt
npx lsc regen --backend=dafny src/ra-engine/core/sql.ts    # after changing the TypeScript
```

- Never edit `*.dfy.gen`.
- In `*.dfy`, add proofs only, never change generated lines; `lsc check`
  enforces this, and bans `assume` and axioms.
- After a TypeScript change, use `regen`, which merges the proofs. Don't
  delete the `.dfy` and generate it afresh, or the proofs are lost.
- Once any function in a file carries `//@ verify`, the whole file switches to
  opt-in and unmarked functions are dropped from the model. `sql.ts` therefore
  marks none.
